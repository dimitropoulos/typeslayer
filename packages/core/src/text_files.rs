//! The files next to the outputs that people can read in the app: the settings, the project's own ones, and what TypeSlayer
//! wrote down

use crate::{
    analytics::ANALYTICS_EVENTS_FILENAME,
    app_data::AppData,
    log::LOG_FILENAME,
    preview::{MAX_SIZE, read_end, read_preview},
    utils::{CONFIG_FILENAME, PACKAGE_JSON_FILENAME, TSCONFIG_FILENAME},
};
use serde::{Deserialize, Serialize};
use std::{io, path::PathBuf};

/// What it's called in the address of its page
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum TextFileId {
    PackageJson,
    TsconfigJson,
    TypeslayerToml,
    EventsNdjson,
    TypeslayerLog,
}

impl TextFileId {
    pub const ALL: [Self; 5] = [
        Self::PackageJson,
        Self::TsconfigJson,
        Self::TypeslayerToml,
        Self::EventsNdjson,
        Self::TypeslayerLog,
    ];

    /// The newest is at the end of these
    fn is_log(self) -> bool {
        matches!(self, Self::EventsNdjson | Self::TypeslayerLog)
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextFile {
    pub id: TextFileId,
    pub name: String,
    /// `None` if the project has no tsconfig
    pub path: Option<PathBuf>,
    /// `None` if it isn't there
    pub size: Option<u64>,
}

impl TextFile {
    pub fn new(app: &AppData, id: TextFileId) -> Self {
        let (path, name) = match id {
            TextFileId::PackageJson => (
                Some(app.project_root.join(PACKAGE_JSON_FILENAME)),
                PACKAGE_JSON_FILENAME,
            ),
            TextFileId::TsconfigJson => (app.selected_tsconfig.clone(), TSCONFIG_FILENAME),
            TextFileId::TypeslayerToml => {
                (Some(app.data_dir.join(CONFIG_FILENAME)), CONFIG_FILENAME)
            }
            TextFileId::EventsNdjson => (
                Some(app.data_dir.join(ANALYTICS_EVENTS_FILENAME)),
                ANALYTICS_EVENTS_FILENAME,
            ),
            TextFileId::TypeslayerLog => (Some(app.data_dir.join(LOG_FILENAME)), LOG_FILENAME),
        };
        Self {
            id,
            // a tsconfig can have another one
            name: path
                .as_ref()
                .and_then(|path| path.file_name())
                .map_or_else(|| name.to_string(), |name| name.to_string_lossy().into()),
            size: path
                .as_ref()
                .and_then(|path| path.metadata().ok())
                .filter(|metadata| metadata.is_file())
                .map(|metadata| metadata.len()),
            path,
        }
    }

    pub async fn read(&self) -> io::Result<TextFileContents> {
        let path = self.path.as_ref().ok_or(io::ErrorKind::NotFound)?;
        let text = if self.id == TextFileId::TypeslayerToml {
            // that's edited, so it can't be only a part of it
            tokio::fs::read_to_string(path).await?
        } else if self.id.is_log() {
            read_end(path).await?
        } else {
            read_preview(path).await?
        };
        Ok(TextFileContents {
            text,
            part: match self.size {
                Some(size) if size > MAX_SIZE as u64 && self.id != TextFileId::TypeslayerToml => {
                    if self.id.is_log() {
                        Part::End
                    } else {
                        Part::Start
                    }
                }
                _ => Part::All,
            },
        })
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Part {
    All,
    Start,
    End,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct TextFileContents {
    pub text: String,
    pub part: Part,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{generate::tests::app_data, utils::tests::TempDir};

    #[tokio::test]
    async fn reads_what_is_there() {
        let directory = TempDir::new();
        let mut app = app_data(directory.path(), &directory.path().join("data"));
        std::fs::create_dir(&app.data_dir).unwrap();
        std::fs::write(directory.path().join("package.json"), "{\n}\n").unwrap();
        std::fs::write(
            app.data_dir.join(LOG_FILENAME),
            "started\n".repeat(MAX_SIZE),
        )
        .unwrap();

        let file = TextFile::new(&app, TextFileId::PackageJson);
        assert_eq!(file.size, Some(4));
        let contents = file.read().await.unwrap();
        assert_eq!(
            (contents.text.as_str(), contents.part),
            ("{\n}\n", Part::All)
        );

        let log = TextFile::new(&app, TextFileId::TypeslayerLog);
        assert_eq!(log.read().await.unwrap().part, Part::End);

        let events = TextFile::new(&app, TextFileId::EventsNdjson);
        assert_eq!(events.size, None);
        assert!(events.read().await.is_err());

        app.selected_tsconfig = Some(directory.path().join("tsconfig.build.json"));
        let tsconfig = TextFile::new(&app, TextFileId::TsconfigJson);
        assert_eq!(tsconfig.name, "tsconfig.build.json");
        app.selected_tsconfig = None;
        let tsconfig = TextFile::new(&app, TextFileId::TsconfigJson);
        assert_eq!(
            (tsconfig.name.as_str(), tsconfig.path),
            ("tsconfig.json", None)
        );
    }

    /// Everything in a bug report can be read in the app. The outputs have their own pages there.
    #[test]
    fn has_the_files_of_a_bug_report() {
        let directory = TempDir::new();
        let app = app_data(directory.path(), directory.path());
        std::fs::create_dir(&app.outputs_dir).unwrap();
        let texts = TextFileId::ALL.map(|id| TextFile::new(&app, id).path.unwrap());
        for path in &texts {
            std::fs::write(path, "").unwrap();
        }
        let mut reported: Vec<_> = crate::bug_report::files(&app)
            .into_iter()
            .map(|file| file.file_path)
            .collect();
        let mut texts = texts.to_vec();
        reported.sort();
        texts.sort();
        assert_eq!(reported, texts);
    }
}
