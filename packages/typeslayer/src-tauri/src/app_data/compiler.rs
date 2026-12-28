use crate::app_data::{
    AppData,
    command::{PackageManager, TSCCommand},
};
use regex::Regex;
use serde::Deserialize;
use std::{
    fmt::Display,
    path::{Path, PathBuf},
    process::Stdio,
    sync::OnceLock,
    time::Duration,
};
use tracing::{debug, warn};

/// What to `--eval` with Node.js to run the compiler. This ends up between double quotes in a shell, which can be
/// `cmd` too, so it only uses characters that aren't special in either.
///
/// `package.json` is the only file that can be resolved, because the `exports` don't have the script that starts the
/// compiler. It's also an ES module, which `require` doesn't work for in every version of Node.js.
pub const LAUNCH_SCRIPT: &str = "import(new URL('lib/tsc.js',require('url').pathToFileURL(require.resolve('typescript/package.json'))))";

/// By default the files are divided over 4 checkers that each make their own version of any type that they come across.
/// That's faster but it counts types double and makes the timings depend on what else is going on.
///
/// `composite` is off because it can't be combined with the `--incremental false` that's in the default extra flags. It
/// doesn't affect the type checking.
pub const DEFAULT_FLAGS: &[&str] = &["--checkers", "1", "--composite", "false"];

/// How long to wait for the package manager to tell the version of TypeScript
const VERSION_TIMEOUT: Duration = Duration::from_secs(30);

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
struct TypeScriptVersion {
    major: u32,
    minor: u32,
}

/// The first version with the trace events and types that TypeSlayer is made for
const MINIMUM_VERSION: TypeScriptVersion = TypeScriptVersion { major: 7, minor: 1 };

impl TypeScriptVersion {
    /// This counts the previews of a version as that version
    fn parse(version: &str) -> Option<Self> {
        let mut parts = version.split('.');
        Some(Self {
            major: parts.next()?.parse().ok()?,
            minor: parts.next()?.parse().ok()?,
        })
    }

    fn check(self) -> Result<(), String> {
        if self >= MINIMUM_VERSION {
            return Ok(());
        }
        // the frontend looks for the start of this
        Err(format!(
            "TypeSlayer needs TypeScript {MINIMUM_VERSION} or later, and this project has {self}."
        ))
    }
}

impl Display for TypeScriptVersion {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}.{}", self.major, self.minor)
    }
}

/// Find the version of TypeScript the way that Node.js would, looking for it in the `node_modules` of every parent directory
fn find_installed_version(project_root: &Path) -> Option<TypeScriptVersion> {
    #[derive(Deserialize)]
    struct PackageVersion {
        version: String,
    }

    // Node.js doesn't look at the symlinks that it took to get there
    let project_root = std::fs::canonicalize(project_root).ok()?;
    let package_json = project_root
        .ancestors()
        .map(|dir| dir.join("node_modules/typescript/package.json"))
        .find_map(|path| std::fs::read(path).ok())?;
    let PackageVersion { version } = serde_json::from_slice(&package_json).ok()?;
    TypeScriptVersion::parse(&version)
}

pub fn uses_yarn_pnp(project_root: &Path) -> bool {
    let project_root: PathBuf =
        std::fs::canonicalize(project_root).unwrap_or(project_root.to_path_buf());
    project_root
        .ancestors()
        .any(|dir| dir.join(".pnp.cjs").exists() || dir.join(".pnp.js").exists())
}

impl AppData {
    /// Fails if the project has a version of TypeScript that's too old
    pub async fn check_typescript_version(&self) -> Result<(), String> {
        let version = if matches!(self.package_manager, PackageManager::Yarn)
            && uses_yarn_pnp(&self.project_root)
        {
            // there's no node_modules to look in, only Yarn knows
            self.ask_for_version().await
        } else {
            find_installed_version(&self.project_root)
        };
        debug!("[check_typescript_version] found {version:?}");

        // If it's not there, Node.js is going to say so. It's the one that knows where it should have been.
        version.map_or(Ok(()), TypeScriptVersion::check)
    }

    async fn ask_for_version(&self) -> Option<TypeScriptVersion> {
        let script =
            r#""console.log('installed-version='+require('typescript/package.json').version)""#;
        let command = [self.node_command(), vec!["--eval", script]].concat();
        let mut process = TSCCommand::new(command.join(" ")).into_process(&self.project_root);
        process.stdin(Stdio::null()).kill_on_drop(true);

        let output = match tokio::time::timeout(VERSION_TIMEOUT, process.output()).await {
            Ok(Ok(output)) => output,
            Ok(Err(e)) => {
                warn!("[ask_for_version] could not get the version of TypeScript: {e}");
                return None;
            }
            Err(_) => {
                warn!("[ask_for_version] took too long to get the version of TypeScript");
                return None;
            }
        };
        parse_version_output(&String::from_utf8_lossy(&output.stdout))
    }
}

/// There can be other output too, depending on the package manager
fn parse_version_output(stdout: &str) -> Option<TypeScriptVersion> {
    static REGEX: OnceLock<Regex> = OnceLock::new();
    let captures = REGEX
        .get_or_init(|| Regex::new(r"installed-version=(\d+\.\d+)\.").unwrap())
        .captures(stdout)?;
    TypeScriptVersion::parse(captures.get(1)?.as_str())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::utils::tests::TempDir;

    fn version(major: u32, minor: u32) -> Option<TypeScriptVersion> {
        Some(TypeScriptVersion { major, minor })
    }

    fn install(dir: &Path, version: &str) {
        let package_dir = dir.join("node_modules/typescript");
        std::fs::create_dir_all(&package_dir).unwrap();
        std::fs::write(
            package_dir.join("package.json"),
            format!(r#"{{ "name": "typescript", "version": "{version}" }}"#),
        )
        .unwrap();
    }

    #[test]
    fn needs_at_least_7_1() {
        for (version, is_supported) in [
            ("4.9.5", false),
            ("5.9.3", false),
            ("6.0.3", false),
            ("7.0.2", false),
            ("7.1.0-beta", true),
            ("7.1.2", true),
            ("7.2.0-dev.20261224.1", true),
            ("7.10.0", true),
            ("8.0.1", true),
            ("10.0.0", true),
        ] {
            let result = TypeScriptVersion::parse(version).unwrap().check();
            assert_eq!(result.is_ok(), is_supported, "{version}");
        }
        assert_eq!(
            TypeScriptVersion::parse("5.9.3").unwrap().check(),
            Err("TypeSlayer needs TypeScript 7.1 or later, and this project has 5.9.".to_string())
        );
    }

    #[test]
    fn finds_the_closest_installed_version() {
        let dir = TempDir::new();
        let project = dir.path().join("packages").join("app");
        std::fs::create_dir_all(&project).unwrap();
        assert_eq!(find_installed_version(&project), None);

        // hoisted to the root of a monorepo
        install(dir.path(), "7.1.2");
        assert_eq!(find_installed_version(&project), version(7, 1));

        install(&project, "5.9.3");
        assert_eq!(find_installed_version(&project), version(5, 9));
    }

    #[test]
    fn detects_yarn_pnp() {
        let dir = TempDir::new();
        let project = dir.path().join("app");
        std::fs::create_dir_all(&project).unwrap();
        assert!(!uses_yarn_pnp(&project));
        std::fs::write(dir.path().join(".pnp.cjs"), "").unwrap();
        assert!(uses_yarn_pnp(&project));
    }

    #[test]
    fn finds_the_version_in_between_other_output() {
        let yarn_1 = "yarn node v1.22.22\n$ node --eval console.log('installed-version='+require('typescript/package.json').version)\ninstalled-version=7.1.2\nDone in 0.05s.\n";
        assert_eq!(parse_version_output(yarn_1), version(7, 1));
        assert_eq!(
            parse_version_output("installed-version=5.9.3\n"),
            version(5, 9)
        );
        assert_eq!(parse_version_output("Error: Cannot find module"), None);
    }

    #[test]
    fn the_launch_script_is_safe_between_double_quotes() {
        assert!(!LAUNCH_SCRIPT.contains(['"', '$', '`', '\\', '!', '%', '&', '|', '<', '>', '^']));
        // the frontend starts a new line for every flag
        assert!(!LAUNCH_SCRIPT.contains(" --"));
    }
}
