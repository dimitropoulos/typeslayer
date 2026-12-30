//! What an agent has to know about types and traces to do this well.
//!
//! It's one skill, in `skills` at the root of the repository, so that it can be installed without the MCP server as
//! well. The server has it in three ways, because clients don't all support the same: as a skill (that's an extension of
//! MCP, SEP-2640), as resources, and with the `guide` tool.

use rmcp::model::{
    Resource, ResourceContents, Skill, SkillFrontmatter, SkillResource, SkillResources,
};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};

const NAME: &str = "type-performance";

macro_rules! skill_file {
    ($path:literal) => {
        (
            $path,
            include_str!(concat!("../../../../../skills/type-performance/", $path)),
        )
    };
}

const FILES: [(&str, &str); 5] = [
    skill_file!("SKILL.md"),
    skill_file!("references/fixes.md"),
    skill_file!("references/types.md"),
    skill_file!("references/trace.md"),
    skill_file!("references/queries.md"),
];

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize, JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum Topic {
    /// Why type checking gets slow, how to work, and which tool answers what
    #[default]
    Overview,
    /// Which changes make types faster, with measurements, and which don't
    Fixes,
    /// What a type is to the compiler, how they refer to each other, and what stands out
    Types,
    /// What the events, times and limits in a trace mean
    Trace,
    /// SQL for the `query` tool
    Queries,
}

impl Topic {
    /// For somebody who can only call tools
    pub fn text(self) -> String {
        let (_, text) = FILES[self as usize];
        let text = match text.strip_prefix("---\n") {
            Some(rest) => rest.split_once("\n---\n").map_or(rest, |(_, text)| text),
            None => text,
        };
        let mut text = text.trim().to_string();
        for topic in ["fixes", "types", "trace", "queries"] {
            text = text.replace(
                &format!("](references/{topic}.md)"),
                &format!("] (`guide` with `topic: \"{topic}\"`)"),
            );
        }
        text
    }
}

fn uri(path: &str) -> String {
    format!("skill://{NAME}/{path}")
}

/// The one line that starts with this, between the lines with `---`
fn frontmatter(key: &str) -> &'static str {
    let (_, text) = FILES[0];
    text.lines()
        .skip(1)
        .take_while(|line| *line != "---")
        .find_map(|line| line.strip_prefix(key)?.strip_prefix(": "))
        .unwrap_or_default()
}

pub fn skill() -> Skill {
    let files = FILES
        .iter()
        .map(|(path, text)| SkillResource::from_bytes(uri(path), text.as_bytes()))
        .collect();
    Skill::new(
        uri("SKILL.md"),
        SkillFrontmatter::new(NAME, frontmatter("description")),
        SkillResources::Files(files),
    )
}

pub fn resources() -> Vec<Resource> {
    FILES
        .iter()
        .map(|(path, text)| {
            let title = text
                .lines()
                .find_map(|line| line.strip_prefix("# "))
                .unwrap_or(path);
            Resource::new(uri(path), *path)
                .with_title(title)
                .with_mime_type("text/markdown")
                .with_size(text.len() as u64)
        })
        .collect()
}

pub fn read(requested: &str) -> Option<ResourceContents> {
    let (path, text) = FILES.iter().find(|(path, _)| uri(path) == requested)?;
    Some(ResourceContents::text(*text, uri(path)).with_mime_type("text/markdown"))
}

#[cfg(test)]
pub mod tests {
    use super::*;

    /// All of them, to try them out on a benchmark
    pub fn queries() -> Vec<&'static str> {
        let (_, text) = FILES[Topic::Queries as usize];
        text.split("```sql\n")
            .skip(1)
            .map(|rest| rest.split("```").next().unwrap())
            .collect()
    }

    #[test]
    fn is_a_valid_skill() {
        assert_eq!(frontmatter("name"), NAME);
        let description = frontmatter("description");
        assert!((100..=1024).contains(&description.len()));
        assert!(!description.contains(": "), "that would need quotes");
        skill().validate().unwrap();
        for resource in resources() {
            assert!(read(&resource.uri).is_some(), "{}", resource.uri);
        }
        assert!(read("skill://type-performance/../secret").is_none());
    }

    #[test]
    fn has_everything_that_it_refers_to() {
        for (path, text) in FILES {
            for link in text.split("](").skip(1) {
                let link = link.split(')').next().unwrap();
                assert!(
                    FILES.iter().any(|(path, _)| *path == link),
                    "{path}: {link}"
                );
            }
        }
        let overview = Topic::Overview.text();
        assert!(overview.starts_with("# "), "{overview}");
        assert!(!overview.contains("references/"), "{overview}");
        for (topic, start) in [
            (Topic::Fixes, "# What makes types faster"),
            (Topic::Types, "# How to read types"),
            (Topic::Trace, "# How to read a trace"),
            (Topic::Queries, "# Queries"),
        ] {
            assert!(topic.text().starts_with(start), "{topic:?}");
        }
    }
}
