use regex::Regex;
use serde::Serialize;
use std::{collections::HashMap, path::Path};

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Place {
    pub path: String,
    /// starts at 1
    pub line: usize,
}

/// Some lines of a file
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Excerpt {
    /// starts at 1
    pub first_line: usize,
    pub lines: Vec<String>,
}

struct SourceFile {
    text: String,
    /// where every line but the first one starts
    line_starts: Vec<usize>,
}

/// If the compiler reads this with a content mapper, like `.vue` and `.svelte`. Then its positions and lines are about the
/// TypeScript that the mapper made, and that's nowhere to be found.
pub fn is_mapped(path: &str) -> bool {
    let extension = Path::new(path).extension().unwrap_or_default();
    !matches!(
        extension.to_string_lossy().to_lowercase().as_str(),
        "ts" | "tsx" | "mts" | "cts" | "js" | "jsx" | "mjs" | "cjs" | "json" | ""
    )
}

/// The text of source files, to go from the positions in a trace to lines
#[derive(Default)]
pub struct SourceFiles(HashMap<String, Option<SourceFile>>);

impl SourceFiles {
    fn file(&mut self, path: &str) -> Option<&SourceFile> {
        if !self.0.contains_key(path) {
            let file = std::fs::read(path).ok().map(|bytes| {
                let text = String::from_utf8_lossy(&bytes).into_owned();
                let line_starts = text.match_indices('\n').map(|(i, _)| i + 1).collect();
                SourceFile { text, line_starts }
            });
            self.0.insert(path.to_string(), file);
        }
        self.0.get(path)?.as_ref()
    }

    pub fn get(&mut self, path: &str) -> Option<&str> {
        self.file(path).map(|file| file.text.as_str())
    }

    /// `position` is a number of UTF-8 bytes. It's where the previous token ended, so there can be comments first.
    pub fn line_at(&mut self, path: &str, position: usize) -> Option<usize> {
        if is_mapped(path) {
            return None;
        }
        let text = self.get(path)?;
        let start = skip_trivia(text, position)?;
        self.line_of(path, start)
    }

    pub fn line_of(&mut self, path: &str, position: usize) -> Option<usize> {
        if is_mapped(path) {
            return None;
        }
        self.line_in_text(path, position)
    }

    /// Where this text is for the first time
    pub fn line_with(&mut self, path: &str, text: &str) -> Option<usize> {
        let position = self.get(path)?.find(text)?;
        self.line_in_text(path, position)
    }

    /// The line and character of the declaration with this name, if there's only one. For files that are [mapped](is_mapped).
    pub fn declaration_of(&mut self, path: &str, name: &str) -> Option<(usize, usize)> {
        let regex = format!(
            r"\b(?:interface|type|class|enum|namespace|function|const|let|var)\s+{}(?:[^\w$]|$)",
            regex::escape(name)
        );
        let regex = Regex::new(&regex).ok()?;
        let mut found = regex.find_iter(self.get(path)?);
        let position = found.next()?.start();
        if found.next().is_some() {
            return None;
        }
        self.line_and_character_in_text(path, position)
    }

    fn line_in_text(&mut self, path: &str, position: usize) -> Option<usize> {
        let file = self.file(path)?;
        if position > file.text.len() {
            return None;
        }
        Some(file.line_starts.partition_point(|start| *start <= position) + 1)
    }

    /// The line and character of a position, which both start at 1
    pub fn line_and_character(&mut self, path: &str, position: usize) -> Option<(usize, usize)> {
        if is_mapped(path) {
            return None;
        }
        self.line_and_character_in_text(path, position)
    }

    fn line_and_character_in_text(
        &mut self,
        path: &str,
        position: usize,
    ) -> Option<(usize, usize)> {
        let file = self.file(path)?;
        let before = file.text.get(..position)?;
        let line_start = before.rfind('\n').map_or(0, |newline| newline + 1);
        let line = file.line_starts.partition_point(|start| *start <= position) + 1;
        // in UTF-16, because that's what editors count in
        let character = before[line_start..].encode_utf16().count() + 1;
        Some((line, character))
    }

    /// Where the code of something starts. The position of it can have comments first, like in [`Self::line_at`].
    pub fn start_of_code(&mut self, path: &str, position: usize) -> Option<(usize, usize)> {
        if is_mapped(path) {
            return None;
        }
        let start = skip_trivia(self.get(path)?, position)?;
        self.line_and_character(path, start)
    }

    /// The line, and up to this many before and after it
    pub fn excerpt(&mut self, place: &Place, around: usize) -> Option<Excerpt> {
        // generated code can be on a single line
        const MAX: usize = 400;
        if is_mapped(&place.path) || place.line == 0 {
            return None;
        }
        let first = place.line.saturating_sub(around + 1);
        let lines: Vec<String> = self
            .get(&place.path)?
            .lines()
            .skip(first)
            .take(place.line - first + around)
            .map(|line| match line.char_indices().nth(MAX) {
                Some((end, _)) => format!("{}…", &line[..end]),
                None => line.to_string(),
            })
            .collect();
        // it was changed since then, and it's shorter now
        (first + lines.len() >= place.line).then_some(Excerpt {
            first_line: first + 1,
            lines,
        })
    }

    /// The code on a line, shortened to something that's nice to read
    pub fn line(&mut self, place: &Place) -> Option<String> {
        const MAX: usize = 140;
        let line = self
            .get(&place.path)?
            .lines()
            .nth(place.line.checked_sub(1)?)?;
        let line = line.trim();
        if line.is_empty() {
            return None;
        }
        Some(match line.char_indices().nth(MAX) {
            Some((end, _)) => format!("{}…", &line[..end]),
            None => line.to_string(),
        })
    }
}

fn skip_trivia(text: &str, position: usize) -> Option<usize> {
    let mut position = position;
    loop {
        let rest = text.get(position..)?;
        let trimmed = rest.trim_start();
        position += rest.len() - trimmed.len();
        let comment = if trimmed.starts_with("//") {
            trimmed.find('\n')
        } else if trimmed.starts_with("/*") {
            trimmed.find("*/").map(|end| end + 2)
        } else {
            None
        };
        match comment {
            Some(length) => position += length,
            None => return Some(position),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::utils::tests::TempDir;

    #[test]
    fn takes_an_excerpt() {
        let dir = TempDir::new();
        let path = dir.path().join("a.ts").to_string_lossy().into_owned();
        std::fs::write(&path, "one\ntwo\nthree\nfour\n").unwrap();
        let mut files = SourceFiles::default();
        let mut excerpt = |line: usize| {
            let path = path.clone();
            let excerpt = files.excerpt(&Place { path, line }, 1)?;
            Some((excerpt.first_line, excerpt.lines.join(" ")))
        };
        assert_eq!(excerpt(1), Some((1, "one two".to_string())));
        assert_eq!(excerpt(3), Some((2, "two three four".to_string())));
        assert_eq!(excerpt(4), Some((3, "three four".to_string())));
        assert_eq!(excerpt(0), None);
        assert_eq!(excerpt(5), None);
    }
}
