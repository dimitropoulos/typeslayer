use std::{
    process::{ExitStatus, Stdio},
    sync::Arc,
};

use tokio::{
    io::{AsyncRead, AsyncReadExt},
    process::Command,
    select,
    sync::Notify,
};

#[derive(Clone)]
pub struct ProcessController {
    cancel: Arc<Notify>,
    kills_descendants: bool,
}

/// Stops a process along with everything that it started, unless it's disarmed first.
/// The compiler is several processes deep: there's a shell, maybe a package manager, and Node.js.
struct KillTreeOnDrop(Option<u32>);

impl KillTreeOnDrop {
    fn disarm(&mut self) {
        self.0 = None;
    }
}

impl Drop for KillTreeOnDrop {
    fn drop(&mut self) {
        let Some(pid) = self.0 else { return };
        #[cfg(unix)]
        // SAFETY: this only sends a signal, to the group that `process_group(0)` made for this process
        unsafe {
            libc::killpg(pid as libc::pid_t, libc::SIGKILL);
        }
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let _ = std::process::Command::new("taskkill")
                .args(["/T", "/F", "/PID", &pid.to_string()])
                .creation_flags(0x08000000)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .status();
        }
    }
}

impl Default for ProcessController {
    fn default() -> Self {
        Self::new()
    }
}

pub struct CommandOutput {
    pub status: ExitStatus,
    pub stdout: String,
    pub stderr: String,
}

async fn read_to_string(mut reader: impl AsyncRead + Unpin) -> Result<String, String> {
    let mut output = Vec::new();
    reader
        .read_to_end(&mut output)
        .await
        .map_err(|e| e.to_string())?;
    Ok(String::from_utf8_lossy(&output).to_string())
}

impl ProcessController {
    pub fn new() -> Self {
        Self {
            cancel: Arc::new(Notify::new()),
            kills_descendants: false,
        }
    }

    /// A command that isn't waited for anymore, for example because the future was dropped, is stopped along with all of
    /// the processes that it started.
    pub fn that_kills_descendants() -> Self {
        Self {
            kills_descendants: true,
            ..Self::new()
        }
    }

    pub async fn run_command(&self, mut cmd: Command) -> Result<Option<CommandOutput>, String> {
        #[cfg(unix)]
        if self.kills_descendants {
            cmd.process_group(0);
        }

        let mut child = cmd
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("Failed to execute command: {e}"))?;

        let mut kill_on_drop = KillTreeOnDrop(child.id().filter(|_| self.kills_descendants));

        let stdout = child.stdout.take().expect("stdout to have been set");
        let stderr = child.stderr.take().expect("stderr to have been set");

        // The output has to be read while the process is running. There's only so much that fits in a pipe, and when
        // it's full the process waits until someone makes room.
        let finished = async {
            let (status, stdout, stderr) =
                tokio::join!(child.wait(), read_to_string(stdout), read_to_string(stderr));
            Ok::<_, String>(CommandOutput {
                status: status.map_err(|e| e.to_string())?,
                stdout: stdout?,
                stderr: stderr?,
            })
        };

        select! {
            result = finished => {
                kill_on_drop.disarm();
                result.map(Some)
            }
            _ = self.cancel.notified() => {
                child.kill().await.map_err(|e| e.to_string())?;
                Ok(None)
            }
        }
    }

    pub fn request_cancel(&self) -> Result<(), String> {
        self.cancel.notify_waiters();

        Ok(())
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::time::Duration;

    #[tokio::test]
    async fn finishes_when_there_is_more_output_than_fits_in_a_pipe() {
        let mut cmd = Command::new("sh");
        cmd.args(["-c", "head -c 300000 /dev/zero | tr '\\0' x"]);
        cmd.kill_on_drop(true);
        let controller = ProcessController::new();
        let output = tokio::time::timeout(Duration::from_secs(5), controller.run_command(cmd))
            .await
            .expect("not to time out")
            .unwrap()
            .expect("not to be canceled");
        assert!(output.status.success());
        assert_eq!(output.stdout.len(), 300_000);
        assert_eq!(output.stderr, "");
    }

    #[tokio::test]
    async fn stops_everything_that_was_started() {
        let dir = crate::utils::tests::TempDir::new();
        let marker = dir.path().join("marker");
        let mut cmd = Command::new("sh");
        // the second shell is the one that has to be stopped
        cmd.args(["-c", "sh -c 'sleep 1; touch \"$0\"' \"$0\"; true"]);
        cmd.arg(&marker);
        let controller = ProcessController::that_kills_descendants();
        let run = controller.run_command(cmd);
        assert!(
            tokio::time::timeout(Duration::from_millis(300), run)
                .await
                .is_err()
        );
        tokio::time::sleep(Duration::from_millis(1200)).await;
        assert!(!marker.exists());
    }

    #[tokio::test]
    async fn can_be_canceled() {
        let mut cmd = Command::new("sleep");
        cmd.arg("30");
        let controller = ProcessController::new();
        let (result, _) = tokio::time::timeout(Duration::from_secs(5), async {
            tokio::join!(controller.run_command(cmd), async {
                tokio::time::sleep(Duration::from_millis(100)).await;
                controller.request_cancel()
            })
        })
        .await
        .expect("not to time out");
        assert!(result.unwrap().is_none());
    }
}
