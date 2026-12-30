import { openUrl } from "@tauri-apps/plugin-opener";
import {
  extractPackageName,
  type ResolvedType,
  relativizePath,
} from "@typeslayer/validate";
import { type MouseEvent, useCallback, useEffect, useState } from "react";

export const createOpenHandler =
  (url: string) => async (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    try {
      await openUrl(url);
    } catch (error) {
      console.error("Failed to open external link", error);
    }
  };

export const stripPackageJson = (path: string): string => {
  if (path.endsWith("/package.json")) {
    return path.slice(0, -"/package.json".length);
  }
  return path;
};

/** The last part of a path */
export const fileName = (path: string) =>
  path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;

export const friendlyPath = (
  absolutePath: string | undefined,
  projectRoot: string | undefined,
  relativePaths: boolean | undefined,
) => {
  if (!absolutePath) {
    console.error("missing path", {
      fullPath: absolutePath,
      projectRoot,
      relativePaths,
    });
    return "[Missing Path]";
  }

  if (!relativePaths || !projectRoot) {
    return absolutePath;
  }

  // projectRoot is a file path (package.json), get its directory
  const projectDir = stripPackageJson(projectRoot);

  if (absolutePath.startsWith(`${projectDir}/`)) {
    // remove the project directory from the path and return relative path
    const relativePath = absolutePath.slice(projectDir.length + 1);
    return `./${relativePath}`;
  }
  if (absolutePath === projectDir) {
    return ".";
  }

  const packageName = extractPackageName(absolutePath);
  if (packageName && packageName !== absolutePath) {
    const splitVersionIndex = packageName.indexOf(
      "@",
      packageName.startsWith("@") ? 1 : 0,
    );
    if (splitVersionIndex === -1) {
      // no version found, just return the package name
      return packageName;
    }

    const withoutVersion = packageName.slice(0, splitVersionIndex);

    const locationOfWithoutVersion = absolutePath.lastIndexOf(withoutVersion);
    if (locationOfWithoutVersion === -1) {
      // the package name without version is not found in the absolute path
      return packageName;
    }
    const pathAfterPackageName = absolutePath.slice(
      locationOfWithoutVersion + withoutVersion.length,
    );
    return `${packageName}${pathAfterPackageName}`;
  }

  return relativizePath(projectRoot, absolutePath);
};

export const serverBaseUrl = "http://127.0.0.1:4765";

export const formatBytesSize = (
  bytes: number,
  space: boolean = true,
): string => {
  const s = space ? " " : "";

  const kibibyte = 1024;
  if (bytes < kibibyte) {
    return `${bytes}${s}B`;
  }

  const mebibyte = kibibyte * 1024;
  if (bytes < mebibyte) {
    const kib = (bytes / kibibyte).toFixed(1);
    return `${kib}${s}KiB`;
  }

  const gibibyte = mebibyte * 1024;
  if (bytes < gibibyte) {
    const mib = (bytes / mebibyte).toFixed(1);
    return `${mib}${s}MiB`;
  }

  const gib = (bytes / gibibyte).toFixed(1);
  return `${gib}${s}GiB`;
};

/** everything in a trace is in microseconds */
export const formatMicroseconds = (microseconds: number) =>
  `${Math.round(microseconds / 1000).toLocaleString()}ms`;

/** For longer times, also in microseconds */
export const formatElapsed = (microseconds: number) => {
  const seconds = microseconds / 1_000_000;
  return seconds < 60
    ? `${seconds.toFixed(seconds < 10 ? 2 : 1)} s`
    : `${Math.floor(seconds / 60)} min ${Math.round(seconds % 60)} s`;
};

/** `1.16M`, for where there's no room for all of it */
export const compactNumber = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumSignificantDigits: 3,
});

export const extractPath = (resolvedType: ResolvedType) => {
  if (resolvedType.firstDeclaration?.path) {
    return resolvedType.firstDeclaration.path;
  }
  if (resolvedType.referenceLocation?.path) {
    return resolvedType.referenceLocation.path;
  }
  if (resolvedType.destructuringPattern?.path) {
    return resolvedType.destructuringPattern.path;
  }
  return undefined;
};

export const stripAnsi = (text: string): string => {
  const esc = String.fromCharCode(27);
  return text.replace(new RegExp(`${esc}\\[[\\d;]*m`, "g"), "");
};

export const processTscExample = ({
  tscExample,
  projectRoot,
}: {
  tscExample: string | undefined;
  projectRoot: string | undefined;
}): string => {
  if (!tscExample) {
    return "<error>";
  }
  if (!projectRoot) {
    return tscExample;
  }

  const example = tscExample.replace(/ --[^\s]+/g, match => ` \\\n  ${match}`);
  return [`${stripPackageJson(projectRoot)}`, `$ ${example}`].join("\n");
};

export const detectPlatformSlash = () => {
  const platform = window.navigator.platform.toLowerCase();
  return platform.includes("win") ? "\\" : "/";
};

/**
 * Generates a random integer between min (inclusive) and max (inclusive)
 */
export const randBetween = (min: number, max: number) => {
  return Math.floor(Math.random() * (max - min + 1)) + min;
};

const KONAMI_CODE = [38, 38, 40, 40, 37, 39, 37, 39, 66, 65];
export function useKonami(action: () => void, { code = KONAMI_CODE } = {}) {
  const [input, setInput] = useState<number[]>([]);

  const onKeyUp = useCallback(
    (e: KeyboardEvent) => {
      const newInput = input;
      newInput.push(e.keyCode);
      newInput.splice(-code.length - 1, input.length - code.length);

      setInput(newInput);

      if (newInput.join("").includes(code.join(""))) {
        action();
      }
    },
    [input, code, action],
  );

  useEffect(() => {
    document.addEventListener("keyup", onKeyUp);
    return () => {
      document.removeEventListener("keyup", onKeyUp);
    };
  }, [onKeyUp]);
}
