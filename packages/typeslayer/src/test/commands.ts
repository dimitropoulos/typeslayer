import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dirname, "../..");

const readAll = (directory: string, extensions: string[]) =>
  readdirSync(directory, { recursive: true, encoding: "utf8" })
    .filter(
      path =>
        extensions.some(extension => path.endsWith(extension)) &&
        !path.includes(".test.") &&
        !/^test[\\/]/.test(path),
    )
    .map(path => readFileSync(join(directory, path), "utf8"));

/** At commas, but not at the ones that are inside of a type */
const splitArguments = (text: string) => {
  const parts = [""];
  let depth = 0;
  for (const letter of text) {
    if ("<([{".includes(letter)) {
      depth++;
    } else if (">)]}".includes(letter)) {
      depth--;
    }
    if (letter === "," && depth === 0) {
      parts.push("");
    } else {
      parts[parts.length - 1] += letter;
    }
  }
  return parts.map(part => part.trim()).filter(Boolean);
};

const toCamelCase = (name: string) =>
  name.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());

/** Tauri fills these in on its own */
const INJECTED = /^(tauri::)?(State|AppHandle|WebviewWindow|Window|Webview)\b/;

export interface Command {
  required: string[];
  optional: string[];
}

/** What the Rust side has for the interface, from its code */
export const readCommands = () => {
  const source = join(root, "src-tauri/src");
  const commands = new Map<string, Command>();
  for (const code of readAll(join(source, "commands"), [".rs"])) {
    for (const [, name, args] of code.matchAll(
      /#\[tauri::command\][^{]*?\bfn (\w+)\s*(?:<[^(]*>)?\(([\s\S]*?)\)\s*(?:->|\{)/g,
    )) {
      const command: Command = { required: [], optional: [] };
      for (const argument of splitArguments(args)) {
        const [, key, type] = /^(?:mut )?(\w+):\s*([\s\S]+)$/.exec(
          argument,
        ) ?? ["", argument, ""];
        if (!INJECTED.test(type)) {
          const kind = type.startsWith("Option<") ? "optional" : "required";
          command[kind].push(toCamelCase(key));
        }
      }
      commands.set(name, command);
    }
  }

  const [, handlers] =
    /generate_handler!\[([\s\S]*?)\]/.exec(
      readFileSync(join(source, "lib.rs"), "utf8"),
    ) ?? [];
  const registered = [...(handlers ?? "").matchAll(/::(\w+)\s*(?:,|$)/gm)].map(
    ([, name]) => name,
  );
  return { commands, registered };
};

/** Every command that the interface runs */
export const readInvoked = () =>
  new Set(
    readAll(join(root, "src"), [".ts", ".tsx"]).flatMap(code =>
      [...code.matchAll(/\binvoke(?:<[^(]*>)?\(\s*"(\w+)"/g)].map(
        ([, name]) => name,
      ),
    ),
  );
