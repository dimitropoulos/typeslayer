//! The start of an output file, for the app to show. The files can be hundreds of megabytes, so nothing here reads or parses
//! all of one.

use std::{io, path::Path};

use tokio::{
    fs::File,
    io::{AsyncReadExt, AsyncSeekExt},
};

pub const MAX_SIZE: usize = 100 * 1024;

/// If all of that is a single line, it's formatted. The file itself stays as it is.
pub async fn read_preview(path: &Path) -> io::Result<String> {
    let mut start = Vec::with_capacity(MAX_SIZE);
    File::open(path)
        .await?
        .take(MAX_SIZE as u64)
        .read_to_end(&mut start)
        .await?;
    let text = match String::from_utf8(start) {
        Ok(text) => text,
        // it can end in the middle of a character
        Err(error) if error.utf8_error().error_len().is_none() => {
            let end = error.utf8_error().valid_up_to();
            String::from_utf8_lossy(&error.as_bytes()[..end]).into_owned()
        }
        Err(error) => return Err(io::Error::new(io::ErrorKind::InvalidData, error)),
    };
    Ok(if text.trim_end().contains('\n') {
        text
    } else {
        format_start(&text, MAX_SIZE)
    })
}

/// The last lines, for files that get longer while they're used
pub async fn read_end(path: &Path) -> io::Result<String> {
    let mut file = File::open(path).await?;
    let skipped = file.metadata().await?.len().saturating_sub(MAX_SIZE as u64);
    file.seek(io::SeekFrom::Start(skipped)).await?;
    let mut end = Vec::with_capacity(MAX_SIZE);
    file.take(MAX_SIZE as u64).read_to_end(&mut end).await?;
    let text = String::from_utf8_lossy(&end);
    Ok(match text.split_once('\n') {
        // it starts somewhere in the middle of that line
        Some((_, others)) if skipped > 0 => others.to_string(),
        _ => text.into_owned(),
    })
}

/// Formats JSON that can stop anywhere, up to about this size.
fn format_start(json: &str, max_size: usize) -> String {
    let mut formatted = String::with_capacity(max_size + 256);
    let mut depth = 0_usize;
    let mut is_in_string = false;
    let mut is_escaped = false;
    let mut characters = json.chars().peekable();
    let break_line = |formatted: &mut String, depth: usize| {
        formatted.push('\n');
        formatted.extend(std::iter::repeat_n("  ", depth));
    };

    while let Some(character) = characters.next() {
        if formatted.len() >= max_size {
            break;
        }
        if is_in_string {
            formatted.push(character);
            is_in_string = is_escaped || character != '"';
            is_escaped = !is_escaped && character == '\\';
            continue;
        }
        match character {
            '{' | '[' => {
                formatted.push(character);
                while characters
                    .next_if(|next| next.is_ascii_whitespace())
                    .is_some()
                {}
                if let Some(end) = characters.next_if(|next| matches!(next, '}' | ']')) {
                    formatted.push(end);
                } else {
                    depth += 1;
                    break_line(&mut formatted, depth);
                }
            }
            '}' | ']' => {
                depth = depth.saturating_sub(1);
                break_line(&mut formatted, depth);
                formatted.push(character);
            }
            ',' => {
                formatted.push(character);
                break_line(&mut formatted, depth);
            }
            ':' => formatted.push_str(": "),
            character if character.is_ascii_whitespace() => {}
            character => {
                is_in_string = character == '"';
                formatted.push(character);
            }
        }
    }
    formatted
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::utils::tests::TempDir;

    #[test]
    fn formats_like_serde_does() {
        let value = serde_json::json!({
            "nodes": [{ "id": 1, "url": "a:b,{[\"\\", "children": [2, 3], "none": [], "empty": {} }],
            "ünïcode": -1.5e3,
            "yes": true,
            "nothing": null,
        });
        assert_eq!(
            format_start(&value.to_string(), MAX_SIZE),
            serde_json::to_string_pretty(&value).unwrap()
        );
    }

    #[test]
    fn formats_what_was_cut_off() {
        assert_eq!(
            format_start(r#"{"a":[1,{"b":"c, d"#, MAX_SIZE),
            "{\n  \"a\": [\n    1,\n    {\n      \"b\": \"c, d"
        );
        // it can only be longer by the start of one line
        let long = format_start(&"[".repeat(5000), 1000);
        assert!((1000..1100).contains(&long.len()), "{}", long.len());
    }

    #[tokio::test]
    async fn only_formats_a_single_line() {
        let dir = TempDir::new();
        let path = dir.path().join("a.json");

        std::fs::write(&path, "[\n{\"a\":1},\n{\"b\":2}\n]").unwrap();
        assert_eq!(
            read_preview(&path).await.unwrap(),
            "[\n{\"a\":1},\n{\"b\":2}\n]"
        );

        std::fs::write(&path, "[{\"a\":1}]\n").unwrap();
        assert_eq!(
            read_preview(&path).await.unwrap(),
            "[\n  {\n    \"a\": 1\n  }\n]"
        );
    }

    #[tokio::test]
    async fn reads_the_start_of_a_large_file() {
        let dir = TempDir::new();
        let path = dir.path().join("a.json");
        // the limit is in the middle of one of these
        std::fs::write(&path, format!("[\n\"{}\"]", "€".repeat(MAX_SIZE))).unwrap();
        let preview = read_preview(&path).await.unwrap();
        assert!(preview.len() > MAX_SIZE - 3 && preview.len() < MAX_SIZE);
        assert!(preview.ends_with('€'));
    }

    #[tokio::test]
    async fn reads_the_end_of_a_log() {
        let dir = TempDir::new();
        let path = dir.path().join("a.log");
        std::fs::write(&path, "one\ntwo\n").unwrap();
        assert_eq!(read_end(&path).await.unwrap(), "one\ntwo\n");

        let line = "€".repeat(10);
        std::fs::write(&path, format!("{line}\n").repeat(MAX_SIZE)).unwrap();
        let end = read_end(&path).await.unwrap();
        assert!(end.len() > MAX_SIZE - 40 && end.len() < MAX_SIZE);
        assert!(end.lines().all(|other| other == line));
    }
}
