//! What keeps a project from being checked, and how to get past it, so that an agent can do that and go on.
//!
//! These are the reasons why generating a trace failed for people. There are two sorts: most of these stop the compiler
//! before it checks anything, but with some it goes on without a part of the project, and then the benchmark is wrong.

use crate::app_data::compiler::uses_yarn_pnp;
use regex::Regex;
use std::{collections::BTreeSet, path::Path, sync::OnceLock};

pub const TOO_OLD: &str = "\
The TypeScript of this project is too old. TypeSlayer brings its own TypeScript 7 for that, but only if it was started with `npx -y typeslayer` or `npx @typeslayer/cli`. Without that, the project itself needs a newer one. Tell the user this, and ask before you upgrade it for them. TypeScript 7 is a rewrite of the compiler that's about 10 times as fast, so upgrading may be all that's needed. If they agree:
1. See what has to change, without changing the project: run `npx -y -p typescript@latest tsc --noEmit -p <tsconfig>`. Fix the settings that it doesn't accept first, because it doesn't check anything before that.
2. If tools in the project import `typescript` themselves (typescript-eslint, ts-jest, vue-tsc, Angular, …), keep version 6 for those, next to 7. That's what the TypeScript team recommends, and TypeSlayer finds it. In `devDependencies`: `\"typescript\": \"npm:@typescript/typescript6@^6.0.2\"` and `\"@typescript/native\": \"npm:typescript@^7.1.0\"`. If there are no such tools, upgrade `typescript` itself.
3. In a monorepo, do that everywhere that has a version of `typescript` (every package.json, or the catalog). Then install, and run `benchmark` again.
If they don't want it in the project yet, do it in a separate git worktree. What makes the types slow there is mostly the same in the older version.";

const YARN_PNP: &str = "\
This project uses Yarn's Plug'n'Play, and TypeScript 7 doesn't support that yet (https://github.com/microsoft/TypeScript/issues/63769), so it can't find any packages. Installing them again doesn't help.
Put `nodeLinker: node-modules` in `.yarnrc.yml` and run `yarn install`. To keep the project as it is, do that in a separate git worktree.";

/// What to do if the compiler can't find packages because of how Yarn installed them. The first line is a summary.
pub fn yarn_pnp_problem(output: &str, project_root: &Path) -> Option<&'static str> {
    static REGEX: OnceLock<Regex> = OnceLock::new();
    // an import of a file that's missing has nothing to do with it
    let misses_packages = REGEX
        .get_or_init(|| {
            Regex::new(r"error TS(?:2307: Cannot find module '[^'./#]|2688: )").unwrap()
        })
        .is_match(output);
    (misses_packages && uses_yarn_pnp(project_root)).then_some(YARN_PNP)
}

const TEMPORARY_TSCONFIG: &str = "To benchmark it without changing the project's configuration, make a `tsconfig.typeslayer.json` next to this tsconfig with only `{ \"extends\": \"./<name of this tsconfig>\" }`, and pass that as `project`. `references` aren't inherited, so then it checks the source of the other projects too. Delete that file when you're done.";

struct Problem {
    codes: &'static [u32],
    /// one sentence, because this ends up in the analytics and in lists
    summary: &'static str,
    advice: &'static str,
}

/// The compiler doesn't check anything with these
const BLOCKERS: &[Problem] = &[
    Problem {
        codes: &[5102, 5108],
        summary: "The tsconfig has settings that TypeScript 7 doesn't have anymore.",
        // comes with what to do about each of them
        advice: "If a setting comes from a config that this one `extends`, change it there, or set it to `null` in this one. Some defaults are different too: `types` is empty now, so if globals of Node.js or a test framework are missing after this, list them (like `\"types\": [\"node\"]`).",
    },
    Problem {
        codes: &[5110, 5095, 5098, 5070, 5071],
        summary: "The `module` and `moduleResolution` in the tsconfig don't fit together.",
        advice: "If a bundler or a framework handles the imports, use `\"module\": \"preserve\"` with `\"moduleResolution\": \"bundler\"`. If Node.js runs the output, use `nodenext` for both.",
    },
    Problem {
        codes: &[5090],
        summary: "The `paths` in the tsconfig have to be relative.",
        advice: "Put `./` in front of them. They start from the directory of the tsconfig that they're in.",
    },
    Problem {
        codes: &[6306, 6310, 6307],
        summary: "The `references` to other projects aren't set up right.",
        advice: "Every project in `references` needs `\"composite\": true`, can't have `noEmit`, and has to include all of its files. Fixing that is up to the user.",
    },
    Problem {
        codes: &[6059],
        summary: "There are files outside of the `rootDir` in the tsconfig.",
        advice: "Only the output needs `rootDir`. Make a `tsconfig.typeslayer.json` next to this tsconfig with `{ \"extends\": \"./<name of this tsconfig>\", \"compilerOptions\": { \"rootDir\": null } }`, pass that as `project`, and delete it when you're done.",
    },
    Problem {
        codes: &[2688],
        summary: "Type packages from `types` in the tsconfig aren't installed.",
        advice: "Install the dependencies. If that doesn't help, add the package that it's from: `node` is in `@types/node`, `jest` in `@types/jest`, and `vite/client` in `vite`. If the project doesn't use it anymore, remove it from `types`.",
    },
    Problem {
        codes: &[6053],
        summary: "Files that the project needs don't exist.",
        advice: "They may be generated: look for a script that makes them. If not, remove them from the tsconfig or the `/// <reference>`.",
    },
];

/// The compiler goes on with these, but without a part of the project
const INCOMPLETE: &[Problem] = &[
    Problem {
        codes: &[5083, 6053],
        summary: "A config that the tsconfig `extends` doesn't exist, so all of its settings are missing.",
        advice: "Install the dependencies, or generate it if it's from a framework.",
    },
    Problem {
        codes: &[6305],
        summary: "The projects in `references` haven't been built, so their types are missing.",
        advice: "Build them with the project's own script or with `tsc --build`.",
    },
    Problem {
        codes: &[2307],
        summary: "Some imports weren't found, so everything from those is `any` and costs nothing.",
        advice: "Install the dependencies, and run what generates code (look at the scripts in package.json).",
    },
];

/// Files that aren't in git, and what makes them
const GENERATED: &[(&str, &str)] = &[
    (
        "next-env.d.ts",
        "`npx next typegen` (or start `next dev` once, if it's an older version)",
    ),
    (".next/", "`npx next typegen`"),
    (".nuxt/", "`npx nuxt prepare`"),
    (".svelte-kit/", "`npx svelte-kit sync`"),
    (".astro/", "`npx astro sync`"),
    (".react-router/", "`npx react-router typegen`"),
    (".wxt/", "`npx wxt prepare`"),
];

fn codes_in(output: &str) -> BTreeSet<u32> {
    static REGEX: OnceLock<Regex> = OnceLock::new();
    REGEX
        .get_or_init(|| Regex::new(r"error TS(\d+): ").unwrap())
        .captures_iter(output)
        .filter_map(|captures| captures[1].parse().ok())
        .collect()
}

fn how_to_replace(option: &str) -> Option<&'static str> {
    Some(match option {
        "target" => {
            "use `es2015` or later. If something really needs ES5, that's for a bundler or Babel to make."
        }
        "moduleResolution" => {
            "use `bundler` if a bundler or a framework handles the imports, or `nodenext` (for `module` too) if Node.js runs the output."
        }
        "baseUrl" => {
            "remove it. The `paths` start from the tsconfig instead, so put what was in `baseUrl` in front of them, like `./src/*`. If there are imports that need it (like `components/button`), add `\"*\": [\"./<the old baseUrl>/*\"]` to `paths`."
        }
        "module" => "use `esnext` or `preserve`. Another format is for a bundler to make.",
        "outFile" => "remove it. Making one file out of everything is for a bundler.",
        "esModuleInterop" | "allowSyntheticDefaultImports" => {
            "remove it, it's always on now. An `import * as x` of a CommonJS module that's a function or a class has to become `import x`."
        }
        "alwaysStrict" => "remove it, it's always on now.",
        "downlevelIteration" => "remove it, it only did something for ES5.",
        _ => return None,
    })
}

fn replacements(output: &str) -> Vec<String> {
    static REGEX: OnceLock<Regex> = OnceLock::new();
    let options: BTreeSet<String> = REGEX
        .get_or_init(|| Regex::new(r"Option '(\w+)(?:=[^']*)?' has been removed").unwrap())
        .captures_iter(output)
        .map(|captures| captures[1].to_string())
        .collect();
    options
        .iter()
        .filter_map(|option| Some(format!("- `{option}`: {}", how_to_replace(option)?)))
        .collect()
}

/// What makes the files that are missing, if they're from a framework
fn generators(output: &str) -> Option<String> {
    let output = output.replace('\\', "/");
    let commands: Vec<&str> = GENERATED
        .iter()
        .filter(|(file, _)| output.contains(file))
        .map(|(_, command)| *command)
        .take(1)
        .collect();
    (!commands.is_empty()).then(|| format!("This one is made by {}.", commands.join(" and ")))
}

/// Syntax errors in the code. The ones in a tsconfig are something else.
fn syntax_errors(output: &str) -> Option<&'static str> {
    static REGEX: OnceLock<Regex> = OnceLock::new();
    let is_syntax_error = REGEX
        .get_or_init(|| {
            Regex::new(r"(?m)^\S.*\.[cm]?[jt]sx?\(\d+,\d+\): error TS1\d{3}: ").unwrap()
        })
        .is_match(output);
    if !is_syntax_error {
        None
    } else if output.contains("error TS1185: ") {
        Some(
            "There are merge conflicts in the code. The compiler doesn't check anything until those are resolved. That's up to the user.",
        )
    } else {
        Some(
            "There are syntax errors in the code. The compiler doesn't check anything until those are fixed. If these files aren't meant to be compiled (like templates or fixtures), put them in `exclude` in the tsconfig.",
        )
    }
}

/// What to do when the compiler stopped before it checked anything. The first line is a summary.
pub fn how_to_unblock(output: &str) -> Option<String> {
    if let Some(advice) = syntax_errors(output) {
        return Some(advice.to_string());
    }
    let codes = codes_in(output);
    let found: Vec<&Problem> = BLOCKERS
        .iter()
        .filter(|problem| problem.codes.iter().any(|code| codes.contains(code)))
        .collect();
    if found.is_empty() {
        return None;
    }

    let summaries: Vec<&str> = found.iter().map(|problem| problem.summary).collect();
    let mut lines = vec![format!(
        "{} The compiler doesn't check anything until that's fixed.",
        summaries.join(" ")
    )];
    for problem in &found {
        if problem.codes.contains(&5102) {
            lines.extend(replacements(output));
        }
        if problem.codes.contains(&6053)
            && let Some(generators) = generators(output)
        {
            lines.push(generators);
        }
        lines.push(problem.advice.to_string());
        if problem.codes.contains(&6306) {
            lines.push(TEMPORARY_TSCONFIG.to_string());
        }
    }
    lines.push("Then call `benchmark` again.".to_string());
    Some(lines.join("\n"))
}

/// Imports of packages that weren't found
fn missing_modules(errors: &[String]) -> Vec<String> {
    static REGEX: OnceLock<Regex> = OnceLock::new();
    let regex =
        REGEX.get_or_init(|| Regex::new(r"error TS2307: Cannot find module '([^']+)'").unwrap());
    let modules: BTreeSet<String> = errors
        .iter()
        .filter_map(|error| Some(regex.captures(error)?[1].to_string()))
        .collect();
    modules.into_iter().collect()
}

/// Why a benchmark that worked isn't one of the whole project
pub fn what_is_missing(errors: &[String], project_root: &Path) -> Option<String> {
    const MAX_MODULES: usize = 8;
    let output = errors.join("\n");
    let codes = codes_in(&output);
    let yarn_pnp = yarn_pnp_problem(&output, project_root);
    let found: Vec<&Problem> = INCOMPLETE
        .iter()
        .filter(|problem| problem.codes.iter().any(|code| codes.contains(code)))
        .collect();
    if found.is_empty() {
        return None;
    }

    let mut lines =
        vec!["**The compiler couldn't find all of the project, so this can be faster than it really is:**".to_string()];
    for problem in found {
        let advice = match yarn_pnp {
            Some(yarn_pnp) if problem.codes.contains(&2307) => yarn_pnp,
            _ => problem.advice,
        };
        let mut line = format!("- {} {}", problem.summary, advice.replace('\n', " "));
        if problem.codes.contains(&5083)
            && let Some(generators) = generators(&output)
        {
            line += &format!(" {generators}");
        }
        if problem.codes.contains(&6305) {
            line += &format!(" {TEMPORARY_TSCONFIG}");
        }
        if problem.codes.contains(&2307) {
            let modules = missing_modules(errors);
            let names: Vec<String> = modules
                .iter()
                .take(MAX_MODULES)
                .map(|name| format!("`{name}`"))
                .collect();
            line += &format!(" Not found: {}", names.join(", "));
            line += &match modules.len().saturating_sub(MAX_MODULES) {
                0 => ".".to_string(),
                more => format!(", and {more} more."),
            };
        }
        lines.push(line);
    }
    lines.push(
        "\nFix that first if you can, and then call `benchmark` with `new_baseline: true`."
            .to_string(),
    );
    Some(lines.join("\n"))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::utils::tests::TempDir;

    fn errors(errors: &[&str]) -> Vec<String> {
        errors.iter().map(|error| error.to_string()).collect()
    }

    #[test]
    fn says_what_to_do_about_what_blocks_the_compiler() {
        for (output, expected) in [
            (
                "tsconfig.json(5,13): error TS5108: Option 'target=ES5' has been removed. Please remove it from your configuration.\ntsconfig.json(7,3): error TS5102: Option 'baseUrl' has been removed. Please remove it from your configuration.",
                &[
                    "TypeScript 7 doesn't have anymore",
                    "- `baseUrl`: remove it",
                    "- `target`: use `es2015`",
                ][..],
            ),
            (
                "tsconfig.json(5,13): error TS5110: Option 'module' must be set to 'NodeNext' when option 'moduleResolution' is set to 'NodeNext'.",
                &["don't fit together"],
            ),
            (
                "tsconfig.json(10,3): error TS6306: Referenced project '/a/lib' must have setting \"composite\": true.",
                &["`references` to other projects", "tsconfig.typeslayer.json"],
            ),
            (
                "error TS6059: File '/a/lib/a.ts' is not under 'rootDir' '/a/app'.",
                &["outside of the `rootDir`", "\"rootDir\": null"],
            ),
            (
                "error TS2688: Cannot find type definition file for 'vite/client'.",
                &["aren't installed", "in `vite`"],
            ),
            (
                "error TS6053: File '/a/next-env.d.ts' not found.",
                &["don't exist", "next typegen"],
            ),
            (
                "src/a.tsx(1,12): error TS1136: Property assignment expected.",
                &["syntax errors in the code"],
            ),
            (
                "src/a.ts(1,1): error TS1185: Merge conflict marker encountered.",
                &["merge conflicts"],
            ),
        ] {
            let advice = how_to_unblock(output).unwrap();
            for part in expected {
                assert!(advice.contains(part), "{output}: {advice}");
            }
        }

        // more than one at a time
        let both = how_to_unblock("error TS2688: Cannot find type definition file for 'node'.\ntsconfig.json(1,1): error TS5090: Non-relative paths are not allowed.").unwrap();
        let summary = both.lines().next().unwrap();
        assert!(summary.contains("have to be relative") && summary.contains("aren't installed"));

        // it's the tsconfig that isn't valid, not the code
        assert_eq!(
            how_to_unblock("tsconfig.json(2,1): error TS1005: '}' expected."),
            None
        );
        assert_eq!(how_to_unblock("a.ts(1,1): error TS2322: Type"), None);
    }

    #[test]
    fn notices_that_a_part_of_the_project_is_missing() {
        assert_eq!(
            what_is_missing(&errors(&["a.ts(1,1): error TS2322: Type"]), Path::new("/")),
            None
        );

        let missing = what_is_missing(&errors(&[
            "error TS5083: Cannot read file 'C:\\a\\.nuxt\\tsconfig.json'.",
            "a.ts(1,1): error TS2307: Cannot find module 'zod' or its corresponding type declarations.",
            "b.ts(1,1): error TS2307: Cannot find module 'zod' or its corresponding type declarations.",
            "a.ts(2,1): error TS2307: Cannot find module './generated' or its corresponding type declarations.",
        ]), Path::new("/"))
        .unwrap();
        for part in [
            "all of its settings are missing",
            "nuxt prepare",
            "Not found: `./generated`, `zod`.",
            "new_baseline",
        ] {
            assert!(missing.contains(part), "{part}: {missing}");
        }

        let not_built = what_is_missing(&errors(&[
            "error TS6305: Output file '/a/dist/a.d.ts' has not been built from source file '/a/a.ts'.",
        ]), Path::new("/"))
        .unwrap();
        assert!(
            not_built.contains("tsc --build") && not_built.contains("tsconfig.typeslayer.json")
        );
    }

    #[test]
    fn knows_that_yarn_pnp_is_the_reason() {
        let project = TempDir::new();
        let package = "a.ts(1,1): error TS2307: Cannot find module 'zod' or its corresponding type declarations.";
        let types = "error TS2688: Cannot find type definition file for 'node'.";
        let file = "a.ts(1,1): error TS2307: Cannot find module './b' or its corresponding type declarations.";
        assert_eq!(yarn_pnp_problem(package, project.path()), None);

        std::fs::write(project.path().join(".pnp.cjs"), "").unwrap();
        assert_eq!(yarn_pnp_problem(package, project.path()), Some(YARN_PNP));
        assert_eq!(yarn_pnp_problem(types, project.path()), Some(YARN_PNP));
        assert_eq!(yarn_pnp_problem(file, project.path()), None);

        let missing = what_is_missing(&errors(&[package]), project.path()).unwrap();
        assert!(missing.contains("nodeLinker"), "{missing}");
        assert!(!missing.contains("Install the dependencies"), "{missing}");
    }
}
