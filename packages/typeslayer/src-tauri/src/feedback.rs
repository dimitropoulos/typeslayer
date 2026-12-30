//! Sends feedback to `packages/feedback`, where the makers of TypeSlayer read it. That only happens when somebody
//! chooses to, for exactly what they've seen.

use serde::{Deserialize, Serialize};
use std::{fmt, time::Duration};

const ADDRESS: &str = "https://feedback.typeslayer.dev";
/// To try it out with `pnpm --filter @typeslayer/feedback worker:dev`
const ADDRESS_VARIABLE: &str = "TYPESLAYER_FEEDBACK_ADDRESS";

/// These two are the same in `packages/feedback/shared.ts`
pub const MAX_TEXT_LENGTH: usize = 4_000;
pub const MAX_REPORT_BYTES: usize = 24 * 1024 * 1024;

pub const SUPPORT_EMAIL: &str = "typeslayer@dimitrimitropoulos.com";
pub const FROM_THE_APP: &str = "the app";

pub fn address() -> String {
    std::env::var(ADDRESS_VARIABLE).unwrap_or_else(|_| ADDRESS.to_string())
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Outcome {
    /// The user got what they wanted
    Solved,
    /// It got better, or a part of it worked
    Partly,
    NotSolved,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Feedback {
    pub outcome: Outcome,
    pub goal: String,
    pub worked: String,
    pub did_not_work: String,
    pub missing: String,
    pub suggestion: String,
    pub contact: String,
    pub benchmark: String,
    pub version: String,
    pub platform: String,
    pub client: String,
}

impl Default for Feedback {
    fn default() -> Self {
        Self {
            outcome: Outcome::NotSolved,
            goal: String::new(),
            worked: String::new(),
            did_not_work: String::new(),
            missing: String::new(),
            suggestion: String::new(),
            contact: String::new(),
            benchmark: String::new(),
            version: String::new(),
            platform: String::new(),
            client: String::new(),
        }
    }
}

/// Everything that's sent, for the user to read
impl fmt::Display for Feedback {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let outcome = match self.outcome {
            Outcome::Solved => "solved",
            Outcome::Partly => "partly solved",
            Outcome::NotSolved => "not solved",
        };
        let version = format!("TypeSlayer {} on {}", self.version, self.platform);
        let lines = [
            ("Goal", self.goal.as_str()),
            ("Outcome", outcome),
            ("What didn't work", &self.did_not_work),
            ("What was missing or confusing", &self.missing),
            ("Suggestion", &self.suggestion),
            ("What worked", &self.worked),
            ("Contact", &self.contact),
            ("Benchmark", &self.benchmark),
            ("Sent from", &self.client),
            ("Version", &version),
        ];
        let lines: Vec<_> = lines
            .iter()
            .filter(|(_, text)| !text.is_empty())
            .map(|(title, text)| format!("{title}: {text}"))
            .collect();
        f.write_str(&lines.join("\n"))
    }
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Receipt {
    pub id: String,
    /// It can be that there's no space for it
    pub has_report: bool,
}

pub async fn send(
    address: &str,
    feedback: &Feedback,
    report: Option<Vec<u8>>,
) -> Result<Receipt, String> {
    let json = serde_json::to_string(feedback).map_err(|e| e.to_string())?;
    let mut form = reqwest::multipart::Form::new().text("feedback", json);
    if let Some(report) = report {
        if report.len() > MAX_REPORT_BYTES {
            return Err(format!(
                "The bug report is {:.0} MB, and that's too large to send. Leave it out, or email it to {SUPPORT_EMAIL}.",
                report.len() as f64 / 1e6
            ));
        }
        let part = reqwest::multipart::Part::bytes(report).file_name("report.zip");
        form = form.part("report", part);
    }
    let response = reqwest::Client::new()
        .post(address)
        .multipart(form)
        .timeout(Duration::from_secs(120))
        .send()
        .await
        // the rest of it is about certificates and sockets
        .map_err(|e| {
            let reason = if e.is_timeout() { "It took too long" } else { "There's no connection" };
            format!("The feedback couldn't be sent. {reason}. It can also be emailed to {SUPPORT_EMAIL}.")
        })?;
    let status = response.status();
    if !status.is_success() {
        #[derive(Deserialize)]
        struct Refusal {
            error: String,
        }
        let reason = match response.json().await {
            Ok(Refusal { error }) => error,
            Err(_) => format!("The server answered with {}.", status.as_u16()),
        };
        return Err(format!("The feedback wasn't accepted. {reason}"));
    }
    response
        .json()
        .await
        .map_err(|_| "The feedback was sent, but the answer wasn't clear.".to_string())
}
