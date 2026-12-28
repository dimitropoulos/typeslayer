use std::{fmt::Display, path::Path};

use serde::{Deserialize, Serialize};
use tokio::process::Command;
use ts_rs::TS;

pub struct TSCCommand {
    pub shell: &'static str,     // The shell, e.g. `sh` or `cmd`
    pub shell_arg: &'static str, // A arg for the shell like `-c` or `/c`.
    pub command: String,
}

impl TSCCommand {
    pub fn new(command: String) -> Self {
        let (shell, shell_arg) = if cfg!(target_os = "windows") {
            ("cmd", "/c")
        } else {
            ("sh", "-c")
        };

        Self {
            shell,
            shell_arg,
            command,
        }
    }

    pub fn into_process(self, cwd: &Path) -> Command {
        let mut cmd = Command::new(self.shell);
        cmd.arg(self.shell_arg);

        // raw_arg makes sure a command like `npx tsc --project "foo bar"` is interpreted by the shell.
        // The default with `.arg`, on Windows, is more like `npx tsc --project "\"foo bar\""` but shell quoting is more complicated.
        #[cfg(target_os = "windows")]
        {
            cmd.raw_arg(format!("\"{}\"", self.command));
            // Set CREATE_NO_WINDOW https://learn.microsoft.com/en-us/windows/win32/procthread/process-creation-flags
            cmd.creation_flags(0x08000000);
        }

        #[cfg(not(target_os = "windows"))]
        cmd.arg(self.command);

        cmd.current_dir(cwd);

        cmd
    }
}

impl Display for TSCCommand {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.command)
    }
}

#[derive(Clone, Debug, Deserialize, Serialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export)]
pub enum PackageManager {
    Bun,
    NPM,
    PNPM,
    Yarn,
}

// The format of a package.json file with only what we care about.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PackageJSON {
    pub package_manager: Option<String>,
}
