pub mod event_analyze_trace_fail;
pub mod event_analyze_trace_success;
pub mod event_app_started_fail;
pub mod event_app_started_success;
pub mod event_cli_command_fail;
pub mod event_cli_command_success;
pub mod event_generate_trace_fail;
pub mod event_generate_trace_success;
pub mod event_mcp_tool_call_fail;
pub mod event_mcp_tool_call_success;
pub mod event_type_graph_fail;
pub mod event_type_graph_success;
pub mod metadata;

use crate::{analytics::metadata::EventMetadata, app_data::AppData};
use event_analyze_trace_fail::EventAnalyzeTraceFail;
use event_analyze_trace_success::EventAnalyzeTraceSuccess;
use event_app_started_fail::EventAppStartedFail;
use event_app_started_success::EventAppStartedSuccess;
use event_cli_command_fail::EventCliCommandFail;
use event_cli_command_success::EventCliCommandSuccess;
use event_generate_trace_fail::EventGenerateTraceFail;
use event_generate_trace_success::EventGenerateTraceSuccess;
use event_mcp_tool_call_fail::EventMcpToolCallFail;
use event_mcp_tool_call_success::EventMcpToolCallSuccess;
use event_type_graph_fail::EventTypeGraphFail;
use event_type_graph_success::EventTypeGraphSuccess;
use std::{future::Future, time::Duration};
use tracing::{debug, warn};

pub const ANALYTICS_EVENTS_FILENAME: &str = "events.ndjson";

/// The command line has to wait until it's sent, because then the program is over. Without a network, that's all it waits.
const MAX_WAIT: Duration = Duration::from_secs(2);

/// Every kind of event. All of them are on, until someone turns them off.
pub fn all_events() -> Vec<String> {
    [
        EventAppStartedFail::event_id(),
        EventAppStartedSuccess::event_id(),
        EventGenerateTraceFail::event_id(),
        EventGenerateTraceSuccess::event_id(),
        EventAnalyzeTraceFail::event_id(),
        EventAnalyzeTraceSuccess::event_id(),
        EventTypeGraphFail::event_id(),
        EventTypeGraphSuccess::event_id(),
        EventMcpToolCallFail::event_id(),
        EventMcpToolCallSuccess::event_id(),
        EventCliCommandFail::event_id(),
        EventCliCommandSuccess::event_id(),
    ]
    .map(ToString::to_string)
    .to_vec()
}

/// What's on, for settings that were saved when there were fewer events. The ones that are new since then are on too, unless
/// someone turned off everything.
///
/// `known` is what there was to turn off at that time. It wasn't saved until version 0.4.0.
pub fn with_new_events(mut enabled: Vec<String>, known: Option<Vec<String>>) -> Vec<String> {
    if enabled.is_empty() {
        return enabled;
    }
    let is_known = |event: &String| match &known {
        Some(known) => known.contains(event),
        None => {
            // these came later than the others, both of a kind at the same time
            ["mcp_tool_call_", "cli_command_"]
                .into_iter()
                .find(|kind| event.starts_with(kind))
                .is_none_or(|kind| enabled.iter().any(|other| other.starts_with(kind)))
        }
    };
    let new: Vec<String> = all_events()
        .into_iter()
        .filter(|event| !enabled.contains(event) && !is_known(event))
        .collect();
    enabled.extend(new);
    enabled
}

#[allow(async_fn_in_trait)]
pub trait TypeSlayerEvent: Sized + serde::Serialize + std::fmt::Debug + Send + 'static {
    type Args;

    fn event_id() -> &'static str;
    fn example() -> Self;
    fn description() -> &'static str;
    async fn create(app_data: &AppData, args: Self::Args) -> Self;
    async fn send(app_data: &AppData, args: Self::Args) {
        let logs_location = app_data.data_dir.join(ANALYTICS_EVENTS_FILENAME);
        let event = Self::create(app_data, args).await;

        {
            // write logs to the local file before checking consent because the consent is for sending the files off of the computer over the network - but we can (and should) still keep a local-only log for debugging.
            use std::io::Write;
            let json = serde_json::to_string(&event).expect("failed to serialize analytics event");
            let written = std::fs::OpenOptions::new()
                .create(true)
                .append(true)
                .open(&logs_location)
                .and_then(|mut file| writeln!(file, "{json}"));
            // this is no reason to stop, and an agent may run the MCP server where it can't write
            if let Err(e) = written {
                warn!(
                    "[analytics] could not write to {}: {e}",
                    logs_location.display()
                );
            }
        }

        if !may_send(app_data, Self::event_id()) || is_development(app_data) {
            debug!("[analytics] skipping {} (no consent)", Self::event_id());
            return;
        }

        if app_data.mode.is_command_line() {
            if tokio::time::timeout(MAX_WAIT, post(event)).await.is_err() {
                debug!("[analytics] sending took too long");
            }
        } else {
            tokio::spawn(post(event));
        }
    }
}

/// On the command line it's only about the commands. The other events have the path of the project, and that can be anybody's
/// who has a CI.
fn may_send(app_data: &AppData, event_id: &str) -> bool {
    let is_about_command_line = event_id.starts_with("cli_command_");
    app_data.mode.is_command_line() == is_about_command_line
        && app_data
            .settings
            .analytics_consent
            .iter()
            .any(|id| id == event_id)
}

/// Tests and CI run the command line a lot, and that's nobody who uses it
fn is_development(app_data: &AppData) -> bool {
    cfg!(debug_assertions) && app_data.mode.is_command_line()
}

/// Whether anything can be sent from the command line at all
pub fn sends_commands(app_data: &AppData) -> bool {
    !is_development(app_data)
        && (may_send(app_data, EventCliCommandSuccess::event_id())
            || may_send(app_data, EventCliCommandFail::event_id()))
}

fn post<T: TypeSlayerEvent>(event: T) -> impl Future<Output = ()> + Send + 'static {
    debug!("[analytics] sending event: {:?}", event);
    let request = reqwest::Client::new()
        .post("https://typeslayer-analytics.typeslayer.workers.dev/collect")
        .json(&event);
    async move {
        // nobody who uses TypeSlayer has to care about this
        match request.send().await {
            Ok(response) if response.status().is_success() => {}
            Ok(response) => warn!(
                "[analytics] could not send '{}': HTTP {}",
                T::event_id(),
                response.status()
            ),
            Err(e) => warn!("[analytics] could not send '{}': {e}", T::event_id()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{app_data::AppMode, generate::tests::app_data, utils::tests::TempDir};

    #[test]
    fn sends_only_the_commands_from_the_command_line() {
        let dir = TempDir::new();
        let mut app = app_data(dir.path(), dir.path());
        for (mode, expected) in [
            (AppMode::GUI, [true, true, false]),
            (AppMode::MCP, [true, true, false]),
            (AppMode::CLI, [false, false, true]),
            (AppMode::CI, [false, false, true]),
        ] {
            app.mode = mode;
            let events = [
                EventAppStartedSuccess::event_id(),
                EventGenerateTraceFail::event_id(),
                EventCliCommandSuccess::event_id(),
            ];
            assert_eq!(events.map(|event| may_send(&app, event)), expected);
        }
        // these are built for development
        assert!(!sends_commands(&app));
        app.settings.analytics_consent.clear();
        assert!(!may_send(&app, EventCliCommandSuccess::event_id()));
    }

    #[test]
    fn new_events_are_on() {
        let events =
            |names: &[&str]| -> Vec<String> { names.iter().map(ToString::to_string).collect() };
        let sorted = |mut events: Vec<String>| {
            events.sort();
            events
        };
        let without = |names: &[&str]| -> Vec<String> {
            let mut events = all_events();
            events.retain(|event| !names.iter().any(|name| event.starts_with(name)));
            events
        };

        // from before MCP tool calls were recorded
        let old = without(&["mcp_", "cli_"]);
        assert_eq!(sorted(with_new_events(old, None)), sorted(all_events()));
        // someone turned off one that was there already
        let old = without(&["mcp_", "cli_", "type_graph_success"]);
        let expected = without(&["type_graph_success"]);
        assert_eq!(sorted(with_new_events(old, None)), sorted(expected));
        let old = without(&["mcp_tool_call_success", "cli_"]);
        let expected = without(&["mcp_tool_call_success"]);
        assert_eq!(sorted(with_new_events(old, None)), sorted(expected));
        // now it's known what there was to turn off
        let saved = without(&["mcp_", "cli_"]);
        assert_eq!(with_new_events(saved.clone(), Some(all_events())), saved);
        let known = without(&["cli_"]);
        let expected = without(&["mcp_"]);
        assert_eq!(
            sorted(with_new_events(saved, Some(known))),
            sorted(expected)
        );
        // everything is off, so it stays like that
        assert_eq!(with_new_events(events(&[]), None), events(&[]));
        assert_eq!(
            with_new_events(events(&[]), Some(events(&["a"]))),
            events(&[])
        );
    }
}
