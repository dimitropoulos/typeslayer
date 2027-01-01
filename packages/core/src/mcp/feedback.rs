//! Lets the agent tell the makers of TypeSlayer how it went. Nothing leaves this computer before the user has seen
//! exactly what it is and agreed to it.

use super::{
    bench::{Metrics, Run},
    report::count,
};
use crate::{
    analyze_trace::analyze_trace,
    app_data::AppData,
    bug_report::{self, BugReportFile, DESCRIPTION, PRIVACY, REPORT, STDERR},
    feedback::{Feedback, MAX_REPORT_BYTES, MAX_TEXT_LENGTH, Outcome},
    file_reasons::FILE_REASONS_FILENAME,
    type_graph::{TYPE_GRAPH_FILENAME, TypeGraph},
    utils::OUTPUTS_DIRECTORY,
    validate::{trace_json::TRACE_JSON_FILENAME, types_json::TYPES_JSON_FILENAME},
};
use rmcp::model::{
    ElicitRequest, ElicitRequestParams, ElicitResult, ElicitationAction, ElicitationSchema,
    InputRequest, InputRequiredResult, InputResponses,
};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    fmt::Write,
    path::{Path, PathBuf},
    sync::Arc,
};

#[derive(Debug, Default, Deserialize, Serialize, JsonSchema)]
pub struct FeedbackParameters {
    /// What the user wanted to get done, in one sentence. For example: "Find out why completions in a form take 8 seconds".
    pub goal: Option<String>,
    /// Whether they got that
    pub outcome: Option<Outcome>,
    /// The most useful part. What went wrong or cost you time: which tool, what you gave it, what you expected and what you got instead, how often you tried. Also advice that turned out to be wrong, numbers that didn't match, and errors, word for word.
    pub did_not_work: Option<String>,
    /// What you had to find out in another way, and what was hard to understand in a report, a description or a guide
    pub missing: Option<String>,
    /// What would have helped, as concretely as possible
    pub suggestion: Option<String>,
    /// What led you to the fix: which tool, number or guide. With the result, like "the check went from 6.1 to 2.3 seconds".
    pub worked: Option<String>,
    /// How to reach the user, like an email address. Only if they want an answer and gave it to you for this.
    pub contact: Option<String>,
    /// Send a bug report as well: a zip file that lets the makers of TypeSlayer see what you saw. It's worth it when TypeSlayer itself did something wrong. The user gets to see what's in it.
    pub attach_bug_report: Option<bool>,
    /// Only if an earlier call asked for it: the code that it gave you, after the user said yes. Leave out everything else then.
    pub confirmation: Option<String>,
}

#[derive(Debug, Default, Deserialize, Serialize, JsonSchema)]
pub struct BugReportParameters {
    /// What went wrong: what you did, what you expected, and what happened instead
    description: Option<String>,
}

/// What the user can add when they're asked
#[derive(Debug, Default, Deserialize, JsonSchema)]
#[serde(default)]
struct Approval {
    /// Your email address, if you'd like an answer
    #[schemars(title = "Contact (optional)")]
    contact: Option<String>,
}

/// Something that waits for the user
#[derive(Clone)]
pub struct Draft {
    pub code: String,
    pub feedback: Feedback,
    pub report: Option<BugReport>,
}

pub enum Answer {
    Yes(Box<Draft>),
    No,
}

pub const DECLINED: &str = "The user doesn't want to send it, so nothing was sent. That's fine: don't ask again, and don't try it in another way.";

impl FeedbackParameters {
    pub fn confirmation(&self) -> Option<&str> {
        self.confirmation.as_deref().map(str::trim)
    }

    pub fn wants_bug_report(&self) -> bool {
        self.attach_bug_report == Some(true)
    }

    pub fn into_feedback(self) -> Result<Feedback, String> {
        let home = dirs::home_dir().map(|home| home.to_string_lossy().into_owned());
        let clean = |name: &str, text: Option<String>| {
            let mut text = text.unwrap_or_default().trim().to_string();
            // it has the name of the user in it, and that doesn't help anybody
            if let Some(home) = home.as_deref().filter(|home| home.len() > 1) {
                text = text.replace(home, "~");
            }
            let length = text.encode_utf16().count();
            if length > MAX_TEXT_LENGTH {
                return Err(format!(
                    "`{name}` has {} letters, and {} is the most. Only say what matters.",
                    count(length as u64),
                    count(MAX_TEXT_LENGTH as u64)
                ));
            }
            Ok(text)
        };
        let feedback = Feedback {
            outcome: self
                .outcome
                .ok_or("Say what the `outcome` was: `solved`, `partly` or `not_solved`.")?,
            goal: clean("goal", self.goal)?,
            did_not_work: clean("did_not_work", self.did_not_work)?,
            missing: clean("missing", self.missing)?,
            suggestion: clean("suggestion", self.suggestion)?,
            worked: clean("worked", self.worked)?,
            contact: clean("contact", self.contact)?,
            ..Feedback::default()
        };
        if feedback.goal.is_empty() {
            return Err("Say what the user wanted to get done in `goal`, because the rest is hard to understand without it.".to_string());
        }
        let has_something = [
            &feedback.did_not_work,
            &feedback.missing,
            &feedback.suggestion,
            &feedback.worked,
        ]
        .iter()
        .any(|text| !text.is_empty());
        if !has_something {
            return Err("There's no feedback in it yet. Fill in at least one of `did_not_work`, `missing`, `suggestion` and `worked`.".to_string());
        }
        Ok(feedback)
    }
}

impl BugReportParameters {
    pub fn description(self) -> String {
        self.description
            .filter(|text| !text.trim().is_empty())
            .unwrap_or_else(|| "(nothing)".to_string())
    }
}

/// The size of the project, for the feedback
pub fn describe_benchmark(metrics: &Metrics, benchmarks: usize) -> String {
    format!(
        "{} files, {} types, {:.1} s to check, benchmarks: {benchmarks}",
        count(metrics.files),
        count(metrics.types),
        metrics.check,
    )
}

const APPROVAL_KEY: &str = "approval";

impl Draft {
    /// Only after the user has seen the preview, and agreed to it
    pub async fn send(&self, address: &str) -> Result<String, String> {
        let report = match &self.report {
            Some(report) => Some(tokio::fs::read(&report.path).await.map_err(|e| {
                format!("The bug report isn't there anymore ({e}). Nothing was sent.")
            })?),
            None => None,
        };
        let had_report = report.is_some();
        let receipt = crate::feedback::send(address, &self.feedback, report).await?;
        if let Some(report) = &self.report {
            let _ = tokio::fs::remove_file(&report.path).await;
        }
        let without = if had_report && !receipt.has_report {
            " There was no space for the bug report, so only the text arrived."
        } else {
            ""
        };
        Ok(format!(
            "It's sent, thank you! Its number is {}.{without} There's no need to do anything else.",
            receipt.id
        ))
    }

    /// What the user has to know to decide
    pub fn preview(&self) -> String {
        let mut text = format!("{}\n", self.feedback);
        if let Some(report) = &self.report {
            let _ = write!(
                text,
                "\nWith a bug report of {}: {}\n{}\n",
                report.size(),
                report.path.display(),
                report.contents
            );
        }
        text
    }

    pub fn question(&self) -> ElicitRequestParams {
        ElicitRequestParams::FormElicitationParams {
            meta: None,
            message: format!(
                "Send this to the makers of TypeSlayer? Nothing else is sent.\n\n{}",
                self.preview()
            ),
            requested_schema: ElicitationSchema::from_type::<Approval>()
                .expect("a form with only a text in it"),
        }
    }

    /// Newer clients get the question as a result, and then they call the tool again with the answer.
    pub fn ask_with_result(&self) -> InputRequiredResult {
        let question = InputRequest::Elicitation(ElicitRequest::new(self.question()));
        let questions = BTreeMap::from([(APPROVAL_KEY.to_string(), question)]);
        InputRequiredResult::new(Some(questions), Some(self.code.clone()))
    }

    /// For the clients that can't ask the user anything
    pub fn ask_agent(&self) -> String {
        format!(
            "Nothing is sent yet. The user has to agree to it first, and they can't see this. So show them all of the text between the lines, and ask whether you may send it to the makers of TypeSlayer. Only if they say yes, call `feedback` again with `confirmation: \"{}\"` and nothing else. If they want to change something, call it with the new texts instead. If they say no, leave it at that.\n\n---\n{}---",
            self.code,
            self.preview()
        )
    }

    pub fn answer(mut self, result: ElicitResult) -> Answer {
        if result.action != ElicitationAction::Accept {
            return Answer::No;
        }
        let approval: Approval = result
            .content
            .and_then(|content| serde_json::from_value(content).ok())
            .unwrap_or_default();
        if let Some(contact) = approval.contact
            && !contact.trim().is_empty()
        {
            self.feedback.contact = contact.trim().chars().take(MAX_TEXT_LENGTH / 2).collect();
        }
        Answer::Yes(Box::new(self))
    }

    /// It only counts when it's clearly a yes
    pub fn answer_from_retry(self, mut responses: InputResponses) -> Answer {
        let result = responses
            .remove(APPROVAL_KEY)
            .and_then(|answer| serde_json::from_value(answer).ok());
        result.map_or(Answer::No, |result| self.answer(result))
    }
}

/// What there is to look into
#[derive(Clone, Default)]
pub struct Evidence {
    /// the last benchmark that worked
    pub run: Option<Arc<Run>>,
    pub report: String,
    /// if the very last one didn't work: why, and in which project
    pub failure: Option<Failure>,
}

#[derive(Clone, Deserialize, Serialize)]
pub struct Failure {
    pub root: PathBuf,
    pub tsconfig: PathBuf,
    pub message: String,
}

#[derive(Clone)]
pub struct BugReport {
    pub path: PathBuf,
    pub bytes: u64,
    /// every file and what it is
    pub contents: String,
}

impl BugReport {
    /// These take a while. `workspace` is for the files on their way into the zip.
    pub async fn create(
        base: &AppData,
        evidence: Evidence,
        description: String,
        workspace: &Path,
        path: PathBuf,
    ) -> Result<Self, String> {
        let _ = tokio::fs::remove_dir_all(workspace).await;
        let mut app = prepare(base, evidence.run.clone(), workspace).await?;
        // the benchmark that worked can be of another project than the one that didn't
        if let Some(Failure { root, tsconfig, .. }) = &evidence.failure {
            app.project_root = root.clone();
            app.selected_tsconfig = Some(tsconfig.clone());
            app.update_typeslayer_config_toml().await;
        }
        let workspace = workspace.to_path_buf();
        tokio::task::spawn_blocking(move || {
            let mut texts = vec![(DESCRIPTION, description.as_str())];
            if !evidence.report.is_empty() {
                texts.push((REPORT, evidence.report.as_str()));
            }
            if let Some(failure) = &evidence.failure {
                texts.push((STDERR, failure.message.as_str()));
            }
            let files = bug_report::files(&app);
            let file = std::fs::File::create(&path)
                .map_err(|e| format!("Could not create {}: {e}", path.display()))?;
            let file = bug_report::write_zip(file, &texts, &files)?;
            let bytes = file.metadata().map_err(|e| e.to_string())?.len();
            let _ = std::fs::remove_dir_all(&workspace);
            Ok(Self {
                contents: explain(&texts, &files),
                path,
                bytes,
            })
        })
        .await
        .map_err(|e| e.to_string())?
    }

    /// An error if it's too large to send
    pub async fn check_size(&self) -> Result<(), String> {
        if self.bytes <= MAX_REPORT_BYTES as u64 {
            return Ok(());
        }
        let _ = tokio::fs::remove_file(&self.path).await;
        Err(format!(
            "The bug report would be {}, and that's too large to send. Send the feedback without `attach_bug_report`. If the bug report matters, make one with `bug_report`, and the user can share it in another way.",
            self.size()
        ))
    }

    pub fn size(&self) -> String {
        match self.bytes {
            bytes @ ..1_000_000 => format!("{:.0} kB", bytes as f64 / 1e3),
            bytes => format!("{:.1} MB", bytes as f64 / 1e6),
        }
    }
}

fn explain(texts: &[(&str, &str)], files: &[BugReportFile]) -> String {
    let mut lines = String::new();
    let names = texts.iter().map(|(name, _)| *name);
    for name in names.chain(files.iter().map(|file| file.name.as_str())) {
        let _ = writeln!(lines, "- `{name}`: {}", bug_report::describe(name));
    }
    lines + PRIVACY
}

/// Writes everything that the app needs to show this benchmark into a data directory of its own
pub async fn prepare(
    base: &AppData,
    run: Option<Arc<Run>>,
    data_dir: &Path,
) -> Result<AppData, String> {
    let outputs_dir = data_dir.join(OUTPUTS_DIRECTORY);
    let mut app = base.clone();
    app.data_dir = data_dir.to_path_buf();
    app.outputs_dir = outputs_dir.clone();
    tokio::fs::create_dir_all(&outputs_dir)
        .await
        .map_err(|e| format!("Could not create {}: {e}", outputs_dir.display()))?;

    if let Some(run) = run {
        app.project_root = run.project.root.clone();
        app.selected_tsconfig = Some(run.project.tsconfig.clone());
        let findings_limit = app.settings.findings_limit;
        tokio::task::spawn_blocking(move || {
            let fail = |e: std::io::Error| format!("Could not prepare the files: {e}");
            for filename in [TYPES_JSON_FILENAME, TRACE_JSON_FILENAME] {
                std::fs::copy(run.outputs_dir.join(filename), outputs_dir.join(filename))
                    .map_err(fail)?;
            }
            // the app can do without this one
            let _ = std::fs::copy(
                run.outputs_dir.join(FILE_REASONS_FILENAME),
                outputs_dir.join(FILE_REASONS_FILENAME),
            );
            analyze_trace(&outputs_dir.to_string_lossy(), None)?;
            let graph = TypeGraph::from_types(&run.types, findings_limit);
            let graph = serde_json::to_vec(&graph).map_err(|e| e.to_string())?;
            std::fs::write(outputs_dir.join(TYPE_GRAPH_FILENAME), graph).map_err(fail)
        })
        .await
        .map_err(|e| e.to_string())??;
    }
    app.claim_outputs()?;
    // this has the version in it too, and without that the app would clear the outputs
    app.update_typeslayer_config_toml().await;
    Ok(app)
}
