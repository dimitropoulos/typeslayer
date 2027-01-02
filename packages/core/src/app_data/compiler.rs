use crate::app_data::{
    AppData,
    command::{PackageManager, TSCCommand},
};
use regex::Regex;
use serde::Deserialize;
use std::{
    borrow::Cow,
    collections::HashMap,
    fmt::Display,
    path::{Path, PathBuf},
    process::Stdio,
    sync::OnceLock,
    time::Duration,
};
use tracing::{debug, warn};

/// The compiler is normally here
const PACKAGE: &str = "typescript";
/// Tools like typescript-eslint need the API of TypeScript 6. For projects that have those, the TypeScript team recommends to
/// have 6 as `typescript`, and to install the new one with this name:
/// https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/
const PACKAGE_NEXT_TO_6: &str = "@typescript/native";
/// What's really installed as `typescript` then. It only has the API, and a `tsc6`.
const ONLY_6: &str = "@typescript/typescript6";

/// Where TypeSlayer's own compiler is, for projects that have an older one. The npm packages depend on `typescript`, and they say
/// with this where it ended up.
const OWN_COMPILER: &str = "TYPESLAYER_TYPESCRIPT";

pub fn own_compiler() -> Option<PathBuf> {
    std::env::var_os(OWN_COMPILER)
        .map(PathBuf::from)
        .filter(|package| package.join("package.json").is_file())
}

/// Like `TypeScript 7.1.2`
pub fn own_compiler_version() -> Option<String> {
    let package_json = std::fs::read(own_compiler()?.join("package.json")).ok()?;
    let PackageVersion { version } = serde_json::from_slice(&package_json).ok()?;
    Some(format!("TypeScript {version}"))
}

/// Which compiler to use for a project
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Compiler {
    /// one that's installed in the project
    Package(Cow<'static, str>),
    /// the one that comes with TypeSlayer
    Own,
}

/// What to `--eval` with Node.js to run the compiler. This ends up between double quotes in a shell, which can be
/// `cmd` too, so it only uses characters that aren't special in either.
///
/// `package.json` is the only file that can be resolved, because the `exports` don't have the script that starts the
/// compiler. It's also an ES module, which `require` doesn't work for in every version of Node.js.
pub fn launch_script(compiler: Compiler) -> String {
    match compiler {
        Compiler::Package(package) => format!(
            "import(new URL('lib/tsc.js',require('url').pathToFileURL(require.resolve('{package}/package.json'))))"
        ),
        // the path isn't in here, because there can be anything in that
        Compiler::Own => format!(
            "import(require('url').pathToFileURL(process.env.{OWN_COMPILER}+'/lib/tsc.js'))"
        ),
    }
}

/// By default the files are divided over 4 checkers that each make their own version of any type that they come across.
/// That's faster but it counts types double and makes the timings depend on what else is going on.
///
/// `composite` is off because it can't be combined with the `--incremental false` that's in the default extra flags. It
/// doesn't affect the type checking.
pub const DEFAULT_FLAGS: &[&str] = &["--checkers", "1", "--composite", "false"];

/// The same for a version that's written in JavaScript. It never has more than one checker.
pub const OLD_DEFAULT_FLAGS: &[&str] = &["--composite", "false"];

/// What a version that's written in JavaScript can use, in MB. With the default of Node.js, large projects don't fit.
pub const OLD_MEMORY: &str = "--max-old-space-size=12288";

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

#[derive(Deserialize)]
struct PackageVersion {
    version: String,
}

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct PackageJson {
    name: String,
    dependencies: HashMap<String, String>,
    dev_dependencies: HashMap<String, String>,
}

fn read_package_json(path: &Path) -> Option<PackageJson> {
    serde_json::from_slice(&std::fs::read(path).ok()?).ok()
}

/// Find the version of TypeScript the way that Node.js would, looking for it in the `node_modules` of every parent directory
fn find_installed_version(project_root: &Path, package: &str) -> Option<TypeScriptVersion> {
    let package_json = std::fs::read(find_installed(project_root, package)?).ok()?;
    let PackageVersion { version } = serde_json::from_slice(&package_json).ok()?;
    TypeScriptVersion::parse(&version)
}

/// Its `package.json`
fn find_installed(project_root: &Path, package: &str) -> Option<PathBuf> {
    // Node.js doesn't look at the symlinks that it took to get there
    let project_root = std::fs::canonicalize(project_root).ok()?;
    project_root
        .ancestors()
        .map(|dir| dir.join("node_modules").join(package).join("package.json"))
        .find(|path| path.is_file())
}

/// The names that the new compiler can have next to 6: the recommended one, and what a project itself has as an alias, like
/// `"typescript-7": "npm:typescript@7.0.2"`
fn packages_next_to_6(project_root: &Path) -> Vec<Cow<'static, str>> {
    let project_root = std::fs::canonicalize(project_root).unwrap_or(project_root.to_path_buf());
    let mut aliases: Vec<String> = project_root
        .ancestors()
        .filter_map(|dir| read_package_json(&dir.join("package.json")))
        .flat_map(|package| {
            package
                .dependencies
                .into_iter()
                .chain(package.dev_dependencies)
        })
        .filter(|(name, version)| version.starts_with("npm:typescript@") && name != PACKAGE)
        .map(|(name, _)| name)
        // it ends up in the command for a shell
        .filter(|name| {
            name.chars()
                .all(|c| c.is_ascii_alphanumeric() || "@/._-".contains(c))
        })
        .collect();
    aliases.sort();
    [Cow::Borrowed(PACKAGE_NEXT_TO_6)]
        .into_iter()
        .chain(aliases.into_iter().map(Cow::Owned))
        .collect()
}

/// The one with the `tsc` that the scripts of the project use, no matter how old that is
fn own_package(project_root: &Path) -> Cow<'static, str> {
    let is_only_6 = find_installed(project_root, PACKAGE)
        .and_then(|path| read_package_json(&path))
        .is_some_and(|package| package.name == ONLY_6);
    packages_next_to_6(project_root)
        .into_iter()
        .filter(|_| is_only_6)
        .find(|package| {
            find_installed_version(project_root, package).is_some_and(|version| version.major >= 7)
        })
        .unwrap_or(Cow::Borrowed(PACKAGE))
}

/// Which package of the project has the compiler that TypeSlayer can use
fn compiler_package(project_root: &Path) -> Cow<'static, str> {
    let is_new_enough = |package: &str| {
        find_installed_version(project_root, package).is_some_and(|version| version.check().is_ok())
    };
    let next_to_6 = if uses_yarn_pnp(project_root) {
        // there's no node_modules to look in
        project_root
            .ancestors()
            .any(|dir| {
                std::fs::read_to_string(dir.join("package.json"))
                    .is_ok_and(|json| json.contains(&format!("\"{PACKAGE_NEXT_TO_6}\"")))
            })
            .then_some(Cow::Borrowed(PACKAGE_NEXT_TO_6))
    } else if is_new_enough(PACKAGE) {
        None
    } else {
        packages_next_to_6(project_root)
            .into_iter()
            .find(|package| is_new_enough(package))
    };
    next_to_6.unwrap_or(Cow::Borrowed(PACKAGE))
}

/// `own` is the compiler that comes with TypeSlayer
pub fn find_compiler(project_root: &Path, own: Option<&Path>) -> Compiler {
    let package = compiler_package(project_root);
    let is_usable = match find_installed_version(project_root, &package) {
        Some(version) => version.check().is_ok(),
        // Some projects only have another compiler. If nothing is installed at all, then the compiler couldn't find any of the
        // dependencies either, so it's better to say that.
        None => uses_yarn_pnp(project_root) || !has_dependencies(project_root),
    };
    if !is_usable && own.is_some() {
        Compiler::Own
    } else {
        Compiler::Package(package)
    }
}

fn has_dependencies(project_root: &Path) -> bool {
    std::fs::canonicalize(project_root).is_ok_and(|project_root| {
        project_root
            .ancestors()
            .any(|dir| dir.join("node_modules").is_dir())
    })
}

pub fn uses_yarn_pnp(project_root: &Path) -> bool {
    let project_root: PathBuf =
        std::fs::canonicalize(project_root).unwrap_or(project_root.to_path_buf());
    project_root
        .ancestors()
        .any(|dir| dir.join(".pnp.cjs").exists() || dir.join(".pnp.js").exists())
}

impl AppData {
    pub fn compiler(&self) -> Compiler {
        match self.project_compiler {
            true => Compiler::Package(own_package(&self.project_root)),
            false => find_compiler(&self.project_root, own_compiler().as_deref()),
        }
    }

    /// What to know about it if TypeSlayer uses its own compiler, because the one of the project is too old or isn't there
    pub fn compiler_note(&self) -> Option<String> {
        if self.compiler() != Compiler::Own {
            return None;
        }
        let own = own_compiler_version()?;
        let Some(version) = self.typescript_version_of_project() else {
            return Some(format!(
                "This project doesn't have the `typescript` package, so this uses the {own} that comes with TypeSlayer, and nothing in the project changes. It can report other errors than the compiler that the project has."
            ));
        };
        if self.is_in_go() {
            return Some(format!(
                "This project has TypeScript {version}, and the trace of that doesn't say enough. So this uses the {own} that comes with TypeSlayer, and nothing in the project changes. The project's own version is slower than what you see here: in two large repositories, updating from 7.0 to 7.1 took 24% and 40% off the time. Both have `declaration` on, and that's where most of it was. So update first."
            ));
        }
        Some(format!(
            "This project has TypeScript {version}, and the trace of that doesn't say enough. So this uses the {own} that comes with TypeSlayer, and nothing in the project changes. What makes the types slow is mostly the same in both. But 7 is often 5 to 9 times as fast, so upgrading can be the largest improvement that this project can get. It can report other errors, so check those with the project's own version."
        ))
    }

    /// Fails if the project has a version of TypeScript that's too old, and there's no other
    pub async fn check_typescript_version(&self) -> Result<(), String> {
        let Compiler::Package(package) = self.compiler() else {
            return Ok(());
        };
        if self.project_compiler {
            return Ok(());
        }
        let version = if matches!(self.package_manager, PackageManager::Yarn)
            && uses_yarn_pnp(&self.project_root)
        {
            // there's no node_modules to look in, only Yarn knows
            self.ask_for_version(&package).await
        } else {
            find_installed_version(&self.project_root, &package)
        };
        debug!("[check_typescript_version] found {version:?} of {package}");

        // If it's not there, Node.js is going to say so. It's the one that knows where it should have been.
        version.map_or(Ok(()), TypeScriptVersion::check)
    }

    /// The one that the project has, like `7.1`. `None` if it isn't in a `node_modules`
    pub fn typescript_version(&self) -> Option<String> {
        let package = compiler_package(&self.project_root);
        find_installed_version(&self.project_root, &package).map(|version| version.to_string())
    }

    /// The one that its own scripts use, no matter which one TypeSlayer uses
    pub fn typescript_version_of_project(&self) -> Option<String> {
        self.own_version().map(|version| version.to_string())
    }

    fn own_version(&self) -> Option<TypeScriptVersion> {
        find_installed_version(&self.project_root, &own_package(&self.project_root))
    }

    /// If that's not known, then it's most likely not an old one
    pub(super) fn is_for_before_6(&self) -> bool {
        self.own_version().is_some_and(|version| version.major < 6)
    }

    /// How many times as long it takes with the version of the project, about. In 20 projects, TypeScript 5 and 6 took 5 to 9
    /// times as long as 7.
    pub fn is_slower_by(&self) -> f64 {
        let is_old = self.own_version().is_some_and(|version| version.major < 7);
        if is_old && self.compiler() == Compiler::Own {
            5.0
        } else {
            1.0
        }
    }

    /// If the version that the project itself uses isn't one that's written in JavaScript
    pub(super) fn is_in_go(&self) -> bool {
        self.own_version().is_some_and(|version| version.major >= 7)
    }

    async fn ask_for_version(&self, package: &str) -> Option<TypeScriptVersion> {
        let script = format!(
            r#""console.log('installed-version='+require('{package}/package.json').version)""#
        );
        let command = [self.node_command(), vec!["--eval", &script]].concat();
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

/// macOS turns `--` into a dash while someone types, which the compiler takes for the name of a file
pub fn fix_dashes(flags: &str) -> String {
    static REGEX: OnceLock<Regex> = OnceLock::new();
    REGEX
        .get_or_init(|| Regex::new(r"(^|\s)[—–]-?").unwrap())
        .replace_all(flags, "$1--")
        .into_owned()
}

/// Flags that only some projects need, and the error that the compiler has without them
const FLAGS_FOR_ERRORS: &[(&str, &str)] = &[
    // Some settings need `declaration` or `composite`. A project that has `composite` doesn't need `declaration`, but it
    // does if `composite` is turned off by our flags.
    ("error TS5069: ", "--declaration"),
    // For content mappers, which is how the compiler reads Vue, Svelte and so on. They're packages of the project that the
    // tsconfig asks for, just like the compiler is one.
    ("error TS18068: ", "--runExternalCode"),
];

/// What to try it again with, if it's not one of these `flags` already
pub fn missing_flag(stdout: &str, flags: &str) -> Option<&'static str> {
    FLAGS_FOR_ERRORS
        .iter()
        .find(|(error, flag)| stdout.contains(error) && !flags.contains(flag))
        .map(|(_, flag)| *flag)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::utils::tests::TempDir;

    fn version(major: u32, minor: u32) -> Option<TypeScriptVersion> {
        Some(TypeScriptVersion { major, minor })
    }

    fn install(dir: &Path, package: &str, version: &str) {
        let package_dir = dir.join("node_modules").join(package);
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
        assert_eq!(find_installed_version(&project, PACKAGE), None);

        // hoisted to the root of a monorepo
        install(dir.path(), PACKAGE, "7.1.2");
        assert_eq!(find_installed_version(&project, PACKAGE), version(7, 1));

        install(&project, PACKAGE, "5.9.3");
        assert_eq!(find_installed_version(&project, PACKAGE), version(5, 9));
    }

    #[test]
    fn finds_the_compiler_under_another_name() {
        let dir = TempDir::new();
        install(dir.path(), PACKAGE, "6.0.2");
        install(dir.path(), "typescript-7", "7.0.2");
        std::fs::write(
            dir.path().join("package.json"),
            r#"{ "devDependencies": { "typescript-7": "npm:typescript@7.0.2", "typescript": "npm:@typescript/typescript6@6.0.2" } }"#,
        )
        .unwrap();
        // it only is the one of the project if the other one has no `tsc`
        assert_eq!(own_package(dir.path()), PACKAGE);
        let only_6 = format!(r#"{{ "name": "{ONLY_6}", "version": "6.0.2" }}"#);
        let package_json = find_installed(dir.path(), PACKAGE).unwrap();
        std::fs::write(package_json, only_6).unwrap();
        assert_eq!(own_package(dir.path()), "typescript-7");

        assert_eq!(compiler_package(dir.path()), PACKAGE);
        install(dir.path(), "typescript-7", "7.1.2");
        assert_eq!(compiler_package(dir.path()), "typescript-7");
    }

    #[test]
    fn leaves_out_names_that_a_shell_would_run() {
        let dir = TempDir::new();
        std::fs::write(
            dir.path().join("package.json"),
            r#"{ "dependencies": { "a$(touch b)": "npm:typescript@7.1.2", "a'b": "npm:typescript@7.1.2", "@a/ts-7": "npm:typescript@7.1.2" } }"#,
        )
        .unwrap();
        assert_eq!(
            packages_next_to_6(dir.path()),
            [PACKAGE_NEXT_TO_6, "@a/ts-7"]
        );
    }

    #[test]
    fn brings_its_own_compiler_for_older_projects() {
        let dir = TempDir::new();
        let own = Some(Path::new("/own/typescript"));
        // nobody has installed anything yet, and that's what it has to say
        assert_eq!(
            find_compiler(dir.path(), own),
            Compiler::Package(PACKAGE.into())
        );
        // it has dependencies, but another compiler
        install(dir.path(), "another-compiler", "1.0.0");
        assert_eq!(find_compiler(dir.path(), own), Compiler::Own);
        assert_eq!(
            find_compiler(dir.path(), None),
            Compiler::Package(PACKAGE.into())
        );
        install(dir.path(), PACKAGE, "5.9.3");
        assert_eq!(find_compiler(dir.path(), own), Compiler::Own);
        assert_eq!(
            find_compiler(dir.path(), None),
            Compiler::Package(PACKAGE.into())
        );
        install(dir.path(), PACKAGE_NEXT_TO_6, "7.1.2");
        assert_eq!(
            find_compiler(dir.path(), own),
            Compiler::Package(PACKAGE_NEXT_TO_6.into())
        );
        install(dir.path(), PACKAGE, "7.1.2");
        assert_eq!(
            find_compiler(dir.path(), own),
            Compiler::Package(PACKAGE.into())
        );
    }

    #[test]
    fn finds_the_new_compiler_next_to_the_old_one() {
        let dir = TempDir::new();
        assert_eq!(compiler_package(dir.path()), PACKAGE);
        install(dir.path(), PACKAGE, "6.0.2");
        assert_eq!(compiler_package(dir.path()), PACKAGE);
        install(dir.path(), PACKAGE_NEXT_TO_6, "7.0.2");
        assert_eq!(compiler_package(dir.path()), PACKAGE);
        install(dir.path(), PACKAGE_NEXT_TO_6, "7.1.2");
        assert_eq!(compiler_package(dir.path()), PACKAGE_NEXT_TO_6);
        let compiler = find_compiler(dir.path(), None);
        assert!(launch_script(compiler).contains("'@typescript/native/package.json'"));
        install(dir.path(), PACKAGE, "7.1.2");
        assert_eq!(compiler_package(dir.path()), PACKAGE);

        // without a node_modules
        let dir = TempDir::new();
        std::fs::write(dir.path().join(".pnp.cjs"), "").unwrap();
        std::fs::write(dir.path().join("package.json"), "{}").unwrap();
        assert_eq!(compiler_package(dir.path()), PACKAGE);
        std::fs::write(
            dir.path().join("package.json"),
            r#"{ "devDependencies": { "@typescript/native": "npm:typescript@^7.1.0" } }"#,
        )
        .unwrap();
        assert_eq!(compiler_package(dir.path()), PACKAGE_NEXT_TO_6);
    }

    #[test]
    fn repairs_dashes_from_macos() {
        assert_eq!(
            fix_dashes("—noEmit --incremental false —noErrorTruncation —-project ./a—b.json"),
            "--noEmit --incremental false --noErrorTruncation --project ./a—b.json"
        );
        assert_eq!(fix_dashes("--noEmit -b"), "--noEmit -b");
    }

    #[test]
    fn knows_which_flag_is_missing() {
        let mappers = "tsconfig.json(4,3): error TS18068: Content mappers require the '--runExternalCode' command line flag to be enabled.\n";
        assert_eq!(missing_flag(mappers, ""), Some("--runExternalCode"));
        // somebody decided that already
        assert_eq!(missing_flag(mappers, "--runExternalCode false"), None);
        assert_eq!(
            missing_flag("error TS5069: Option", "--runExternalCode"),
            Some("--declaration")
        );
        assert_eq!(missing_flag("src/a.ts(1,1): error TS2322: Type", ""), None);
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
        for compiler in [Compiler::Package(PACKAGE.into()), Compiler::Own] {
            let script = launch_script(compiler);
            assert!(!script.contains(['"', '$', '`', '\\', '!', '%', '&', '|', '<', '>', '^']));
            // the frontend starts a new line for every flag
            assert!(!script.contains(" --"));
        }
    }
}
