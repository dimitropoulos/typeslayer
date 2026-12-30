//! What `check` finds, and how it's saved to compare with later

use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, path::Path};
use typeslayer_core::{
    analyze_trace::DepthLimitKind,
    mcp::{bench::Metrics, report::count},
};

/// For when the files of another version can't be read anymore
const FORMAT: u32 = 1;

/// The names of the limits are the names of the events in the trace, without this
const SUFFIX: &str = "_DepthLimit";

pub fn name_of(kind: DepthLimitKind) -> String {
    let name = kind.event_name();
    name.strip_suffix(SUFFIX).unwrap_or(&name).to_string()
}

pub fn kind_of(limit: &str) -> Option<DepthLimitKind> {
    DepthLimitKind::from_event_name(&format!("{limit}{SUFFIX}"))
}

/// The same limit at the same place
#[derive(Debug, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Hit {
    pub limit: String,
    /// Relative to the working directory, if it's in there
    pub path: Option<String>,
    pub line: Option<usize>,
    pub character: Option<usize>,
    /// If the compiler doesn't say a line, then it's in one of these, or in the one after it if that's a comment
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub candidates: Vec<usize>,
    pub times: usize,
    /// It's a normal part of comparing types, or someone said that it's fine
    pub allowed: bool,
    /// It wasn't there in the baseline. `None` without one
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub new: Option<bool>,
    /// The compiler gave up, and that isn't allowed here
    pub fails: bool,
    /// What it was about, for the worst one of these
    pub details: serde_json::Map<String, serde_json::Value>,
}

impl Hit {
    pub fn place(&self) -> String {
        match (&self.path, self.line, self.character) {
            (Some(path), Some(line), Some(character)) => format!("{path}:{line}:{character}"),
            (Some(path), ..) => match self.candidates[..] {
                [line] => format!("{path}:{line}"),
                _ => format!("somewhere in {path}"),
            },
            _ => "somewhere".to_string(),
        }
    }

    /// The best guess, if there is one
    pub fn likely_line(&self) -> Option<usize> {
        match self.candidates[..] {
            [line] => self.line.or(Some(line)),
            _ => self.line,
        }
    }

    /// Like `size: 1,000,000`
    pub fn numbers(&self) -> String {
        let numbers: Vec<String> = self
            .details
            .iter()
            // those are only known to whoever has the types
            .filter(|(name, _)| !name.to_lowercase().ends_with("id"))
            .filter_map(|(name, value)| Some(format!("{name}: {}", count(value.as_u64()?))))
            .collect();
        numbers.join(", ")
    }
}

/// One project
#[derive(Debug, Default, Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Checked {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tsconfig: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub type_errors: Option<usize>,
    /// Not there if it's about a trace that someone else made
    #[serde(skip_serializing_if = "Option::is_none")]
    pub metrics: Option<Metrics>,
    pub limits: Vec<Hit>,
    pub warnings: Vec<String>,
    /// How many types there are from every file of the project, and from every package
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub types_by_origin: BTreeMap<String, u64>,
}

impl Checked {
    pub fn failures(&self) -> impl Iterator<Item = &Hit> {
        self.limits.iter().filter(|hit| hit.fails)
    }
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Results {
    pub format: u32,
    /// The version of TypeSlayer
    pub version: String,
    pub ok: bool,
    pub projects: Vec<Checked>,
}

impl Results {
    pub fn new(projects: Vec<Checked>) -> Self {
        Self {
            format: FORMAT,
            version: env!("CARGO_PKG_VERSION").to_string(),
            ok: true,
            projects,
        }
    }

    /// `None` with a reason if there's nothing to compare with. That's not an error: a CI starts without anything, and what
    /// it saves can be gone after a while.
    pub fn read(path: &Path) -> Result<Self, String> {
        let shown = path.display();
        let json = std::fs::read_to_string(path).map_err(|e| match e.kind() {
            std::io::ErrorKind::NotFound => format!("There's no baseline yet at {shown}."),
            _ => format!("The baseline at {shown} can't be read: {e}."),
        })?;
        #[derive(Deserialize)]
        struct Version {
            format: u32,
        }
        match serde_json::from_str(&json) {
            Ok(Version { format: FORMAT }) => serde_json::from_str(&json)
                .map_err(|e| format!("The baseline at {shown} isn't valid: {e}.")),
            _ => Err(format!(
                "The baseline at {shown} isn't from `check --save`, or it's from another version of TypeSlayer."
            )),
        }
    }

    pub fn write(&self, path: &Path) -> Result<(), String> {
        let json = serde_json::to_string_pretty(self).map_err(|e| e.to_string())?;
        write_file(path, &(json + "\n"))
    }

    pub fn of(&self, tsconfig: Option<&str>) -> Option<&Checked> {
        self.projects
            .iter()
            .find(|checked| checked.tsconfig.as_deref() == tsconfig)
    }
}

pub fn write_file(path: &Path, contents: &str) -> Result<(), String> {
    if let Some(directory) = path.parent() {
        let _ = std::fs::create_dir_all(directory);
    }
    std::fs::write(path, contents).map_err(|e| format!("Could not write {}: {e}", path.display()))
}
