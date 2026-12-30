pub mod event_analyze_trace_fail;
pub mod event_analyze_trace_success;
pub mod event_app_started_fail;
pub mod event_app_started_success;
pub mod event_generate_trace_fail;
pub mod event_generate_trace_success;
pub mod event_mcp_tool_call_fail;
pub mod event_mcp_tool_call_success;
pub mod event_type_graph_fail;
pub mod event_type_graph_success;
pub mod metadata;

use crate::{analytics::metadata::EventMetadata, app_data::AppData};
use tracing::{debug, warn};

pub const ANALYTICS_EVENTS_FILENAME: &str = "events.ndjson";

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

        if !app_data
            .settings
            .analytics_consent
            .iter()
            .any(|id| id == Self::event_id())
        {
            debug!("[analytics] skipping {} (no consent)", Self::event_id());
            return;
        }

        send_event::<Self>(event);
    }
}

pub fn send_event<T: TypeSlayerEvent + serde::Serialize + std::fmt::Debug + Send + 'static>(
    event: T,
) {
    debug!("[analytics] sending event: {:?}", event);
    tokio::spawn(async move {
        let client = reqwest::Client::new();
        let res = client
            .post("https://typeslayer-analytics.typeslayer.workers.dev/collect")
            .json(&event)
            .send()
            .await;

        match res {
            Ok(response) => {
                if !response.status().is_success() {
                    eprintln!(
                        "Failed to send analytics event '{}': HTTP {}",
                        T::event_id(),
                        response.status()
                    );
                }
            }
            Err(e) => {
                eprintln!("Failed to send analytics event '{}': {}", T::event_id(), e);
            }
        }
    });
}
