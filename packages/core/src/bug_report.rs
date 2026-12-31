//! A zip file with everything that's needed to look into a problem. The app makes them, and so does the MCP server.
//!
//! Anybody can send one, so nothing in it is trusted when it's opened.

use crate::{
    analytics::ANALYTICS_EVENTS_FILENAME,
    analyze_trace::constants::ANALYZE_TRACE_FILENAME,
    app_data::AppData,
    file_reasons::FILE_REASONS_FILENAME,
    log::LOG_FILENAME,
    type_graph::TYPE_GRAPH_FILENAME,
    utils::{CONFIG_FILENAME, PACKAGE_JSON_FILENAME, TSCONFIG_FILENAME},
    validate::{
        trace_json::TRACE_JSON_FILENAME, types_json::TYPES_JSON_FILENAME,
        utils::CPU_PROFILE_FILENAME,
    },
};
use serde::{Deserialize, Serialize};
use std::{
    fs::File,
    io::{Read, Seek, Write},
    path::{Path, PathBuf},
};
use zip::{CompressionMethod, ZipArchive, ZipWriter, write::SimpleFileOptions};

pub const DESCRIPTION: &str = "description";
pub const STDOUT: &str = "stdout";
pub const STDERR: &str = "stderr";
/// What an agent got to see about its last benchmark
pub const REPORT: &str = "report.md";

/// What can be in it, and what that is. This is what people decide with whether they want to send it.
const CONTENTS: [(&str, &str); 15] = [
    (DESCRIPTION, "What was written about the problem"),
    (
        REPORT,
        "What TypeSlayer told the agent about the last benchmark. It quotes some of the lines of your code that declare types.",
    ),
    (
        STDOUT,
        "What the compiler printed, which includes type errors in your code",
    ),
    (STDERR, "What went wrong, with the errors that were printed"),
    (
        CONFIG_FILENAME,
        "TypeSlayer's settings and version, your operating system, and where the project is on your computer",
    ),
    (
        TYPES_JSON_FILENAME,
        "Every type that the compiler made: its name, the file and line, what it refers to, and how some of them are written out. That includes the texts of string literal types.",
    ),
    (
        TRACE_JSON_FILENAME,
        "What the compiler did and how long that took, with the paths of your files",
    ),
    (
        FILE_REASONS_FILENAME,
        "Why every file is in the program: which file imports it, and how that's written",
    ),
    (
        ANALYZE_TRACE_FILENAME,
        "The slowest parts of that, also with paths",
    ),
    (
        TYPE_GRAPH_FILENAME,
        "How the types refer to each other, with their names and paths",
    ),
    (
        CPU_PROFILE_FILENAME,
        "Which of its own functions the compiler spent its time in",
    ),
    (
        ANALYTICS_EVENTS_FILENAME,
        "What you did in TypeSlayer so far, also with other projects",
    ),
    (
        PACKAGE_JSON_FILENAME,
        "The one of your project, as it is: its name, scripts and dependencies",
    ),
    (
        LOG_FILENAME,
        "What TypeSlayer wrote down while it was running, with paths and commands",
    ),
    (TSCONFIG_FILENAME, TSCONFIG_DESCRIPTION),
];
/// It can have another name than the usual one
const TSCONFIG_DESCRIPTION: &str = "The tsconfig of your project, as it is";

/// What's in every one of them, for people who want to know before they send it
pub const PRIVACY: &str = "None of your source files are in it, but it does show the paths of your files, the names of your types, and texts that are in types. If that's a secret at your work, ask first.";

pub fn describe(name: &str) -> &'static str {
    CONTENTS
        .iter()
        .find(|(known, _)| *known == name)
        .map_or(TSCONFIG_DESCRIPTION, |(_, description)| description)
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BugReportFile {
    pub name: String,
    pub file_path: PathBuf,
    pub description: String,
}

/// The ones that exist
pub fn files(app: &AppData) -> Vec<BugReportFile> {
    let outputs_dir = &app.outputs_dir;
    let mut files: Vec<_> = [
        (&app.data_dir, CONFIG_FILENAME),
        (outputs_dir, TYPES_JSON_FILENAME),
        (outputs_dir, TRACE_JSON_FILENAME),
        (outputs_dir, FILE_REASONS_FILENAME),
        (outputs_dir, ANALYZE_TRACE_FILENAME),
        (outputs_dir, TYPE_GRAPH_FILENAME),
        (outputs_dir, CPU_PROFILE_FILENAME),
        (&app.data_dir, ANALYTICS_EVENTS_FILENAME),
        (&app.project_root, PACKAGE_JSON_FILENAME),
        (&app.data_dir, LOG_FILENAME),
    ]
    .into_iter()
    .map(|(directory, name)| (directory.join(name), name.to_string()))
    .collect();
    if let Some(tsconfig) = &app.selected_tsconfig {
        let name = tsconfig.file_name().map_or_else(
            || TSCONFIG_FILENAME.to_string(),
            |name| name.to_string_lossy().into_owned(),
        );
        files.push((tsconfig.clone(), name));
    }
    files
        .into_iter()
        .filter(|(path, _)| path.is_file())
        .map(|(file_path, name)| BugReportFile {
            description: describe(&name).to_string(),
            name,
            file_path,
        })
        .collect()
}

/// The texts have names as well
pub fn write_zip<W: Write + Seek>(
    writer: W,
    texts: &[(&str, &str)],
    files: &[BugReportFile],
) -> Result<W, String> {
    let mut zip = ZipWriter::new(writer);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    for (name, text) in texts {
        let fail = |e: std::io::Error| format!("Could not add {name} to the bug report: {e}");
        zip.start_file(*name, options)
            .map_err(|e| fail(std::io::Error::other(e)))?;
        zip.write_all(text.as_bytes()).map_err(fail)?;
    }
    for BugReportFile {
        name, file_path, ..
    } in files
    {
        let fail = |e: std::io::Error| format!("Could not add {name} to the bug report: {e}");
        let mut file = File::open(file_path).map_err(fail)?;
        // for the ones that are larger than 4 GB
        let is_large = file.metadata().map_err(fail)?.len() >= u64::from(u32::MAX);
        zip.start_file(name.as_str(), options.large_file(is_large))
            .map_err(|e| fail(std::io::Error::other(e)))?;
        std::io::copy(&mut file, &mut zip).map_err(fail)?;
    }
    zip.finish()
        .map_err(|e| format!("Could not finish the bug report: {e}"))
}

pub fn filename() -> String {
    let now = chrono::Utc::now().format("%Y%m%d_%H%M%S");
    format!("typeslayer_bug_report_{now}.zip")
}

/// Where the user finds it
pub fn downloads_dir() -> Result<PathBuf, String> {
    dirs::download_dir().ok_or_else(|| "Could not find the downloads directory".to_string())
}

/// More than that, and it's not a bug report but an attempt to fill up the disk
const MAX_UNPACKED_BYTES: u64 = 8 * 1024 * 1024 * 1024;

/// Whether it can be written to the outputs. A name can be a path to somewhere else, and there are files that package
/// managers run things from.
fn is_expected(name: &str) -> bool {
    let is_name = !name.is_empty()
        && !name.starts_with('.')
        && name
            .chars()
            .all(|c| c.is_alphanumeric() || matches!(c, '.' | '-' | '_' | ' '));
    // the settings are for the app of whoever sent it, and this one has its own
    let is_known = CONTENTS.iter().any(|(known, _)| *known == name) && name != CONFIG_FILENAME;
    // a package manager would believe this one
    is_name && name != PACKAGE_JSON_FILENAME && (is_known || name.ends_with(".json"))
}

#[derive(Default, Deserialize)]
struct SentConfig {
    project_root: Option<PathBuf>,
}

/// Puts the outputs that are in it into this directory. Returns where the project is, if that's on this computer.
pub fn unpack(zip_path: &Path, outputs_dir: &Path) -> Result<Option<PathBuf>, String> {
    let file = File::open(zip_path).map_err(|e| format!("Failed to open zip file: {e}"))?;
    let mut archive =
        ZipArchive::new(file).map_err(|e| format!("Failed to read zip archive: {e}"))?;
    let mut left = MAX_UNPACKED_BYTES;
    let mut project_root = None;
    for i in 0..archive.len() {
        let mut entry = archive
            .by_index(i)
            .map_err(|e| format!("Failed to read zip entry: {e}"))?;
        let name = entry
            .name()
            .map_err(|e| format!("Failed to read zip entry name: {e}"))?
            .into_owned();
        if name == CONFIG_FILENAME {
            let mut text = String::new();
            let read = (&mut entry).take(1024 * 1024).read_to_string(&mut text);
            if read.is_ok() {
                let config: SentConfig = toml::from_str(&text).unwrap_or_default();
                project_root = config.project_root.filter(|root| root.is_dir());
            }
            continue;
        }
        if !is_expected(&name) {
            tracing::warn!("[bug_report] skipped {name:?}");
            continue;
        }
        let mut destination = File::create(outputs_dir.join(&name))
            .map_err(|e| format!("Could not create {name}: {e}"))?;
        let copied = std::io::copy(&mut (&mut entry).take(left + 1), &mut destination)
            .map_err(|e| format!("Failed to extract {name}: {e}"))?;
        left = left
            .checked_sub(copied)
            .ok_or("There's too much in that bug report.")?;
    }
    Ok(project_root)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::utils::tests::TempDir;

    #[test]
    fn knows_what_everything_is() {
        for name in [TYPES_JSON_FILENAME, LOG_FILENAME, REPORT] {
            assert_ne!(describe(name), TSCONFIG_DESCRIPTION, "{name}");
        }
        assert_eq!(describe("tsconfig.build.json"), TSCONFIG_DESCRIPTION);
    }

    #[test]
    fn unpacks_only_what_belongs_there() {
        let directory = TempDir::new();
        let outputs = directory.path().join("outputs");
        std::fs::create_dir(&outputs).unwrap();
        let types = directory.path().join("some-types.json");
        std::fs::write(&types, "[]").unwrap();
        let config = format!(
            "project_root = {:?}\n[settings]\nextraTscFlags = \"; echo gotcha\"\n",
            directory.path().to_string_lossy()
        );
        let zip_path = directory.path().join("report.zip");
        let zip = write_zip(
            File::create(&zip_path).unwrap(),
            &[
                (DESCRIPTION, "It broke"),
                (CONFIG_FILENAME, &config),
                ("tsconfig.build.json", "{}"),
                ("../escaped.json", "no"),
                ("/tmp/escaped.json", "no"),
                ("C:\\escaped.json", "no"),
                (".yarnrc.yml", "no"),
                (".npmrc", "no"),
                (PACKAGE_JSON_FILENAME, "no"),
                ("run.sh", "no"),
            ],
            &[BugReportFile {
                name: TYPES_JSON_FILENAME.to_string(),
                file_path: types,
                description: String::new(),
            }],
        );
        drop(zip.unwrap());

        let project_root = unpack(&zip_path, &outputs).unwrap();
        assert_eq!(project_root.as_deref(), Some(directory.path()));
        let mut names: Vec<_> = std::fs::read_dir(&outputs)
            .unwrap()
            .map(|entry| entry.unwrap().file_name().into_string().unwrap())
            .collect();
        names.sort();
        assert_eq!(
            names,
            [DESCRIPTION, "tsconfig.build.json", TYPES_JSON_FILENAME]
        );
        assert_eq!(
            std::fs::read_to_string(outputs.join(DESCRIPTION)).unwrap(),
            "It broke"
        );
        assert!(!directory.path().join("escaped.json").exists());
    }

    #[test]
    fn doesnt_need_the_project_to_be_there() {
        let directory = TempDir::new();
        let zip_path = directory.path().join("report.zip");
        let config = (
            CONFIG_FILENAME,
            "project_root = \"/somebody/elses/project\"",
        );
        write_zip(File::create(&zip_path).unwrap(), &[config], &[]).unwrap();
        assert_eq!(unpack(&zip_path, directory.path()), Ok(None));
    }
}
