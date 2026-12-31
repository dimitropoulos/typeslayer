//! Which commands are used, and if they work. Nothing about whose project it is.

use crate::{Done, base, ci};
use std::{fs::OpenOptions, time::Duration};
use typeslayer_core::{
    analytics::{
        TypeSlayerEvent,
        event_cli_command_fail::{EventCliCommandFail, EventCliCommandFailArgs},
        event_cli_command_success::{EventCliCommandSuccess, EventCliCommandSuccessData},
        sends_commands,
    },
    app_data::AppData,
};

const NOTICE: &str = "\nTypeSlayer sends anonymous statistics: which command it was, how long it took, and numbers like how many types there are. No code, names or paths. Turn it off with --disable-analytics or TYPESLAYER_DISABLE_ANALYTICS=true. More at https://typeslayer.dev/docs/data-tracking";

/// Says it once. In CI that's every time, because there everything is new.
fn explain(base: &AppData) {
    let marker = base.data_dir.join("cli-analytics-notice");
    let is_first = OpenOptions::new().write(true).create_new(true).open(marker);
    let was_there = is_first.is_err_and(|e| e.kind() == std::io::ErrorKind::AlreadyExists);
    if !was_there {
        eprintln!("{NOTICE}");
    }
}

/// This never makes a command fail
pub async fn record(command: &str, duration: Duration, result: &Result<Done, String>) {
    let Ok(base) = base().await else {
        return;
    };
    if sends_commands(&base) {
        explain(&base);
    }
    let command = command.to_string();
    let duration = duration.as_millis() as u64;
    let ci = ci::provider().map(ToString::to_string);
    match result {
        Ok(done) => {
            let data = EventCliCommandSuccessData {
                command,
                duration,
                ci,
                benchmark: done.benchmark.clone(),
                check: done.check.clone(),
            };
            EventCliCommandSuccess::send(&base, data).await;
        }
        Err(message) => {
            let data = EventCliCommandFailArgs {
                command,
                duration,
                ci,
                message: message.clone(),
            };
            EventCliCommandFail::send(&base, data).await;
        }
    }
}
