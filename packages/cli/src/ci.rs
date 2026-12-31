//! What there is to know about where this runs: the repository, and the CI if it's in one

use serde_json::Value;
use std::{
    env,
    path::{Path, PathBuf},
};

/// It's only set if there's something in it
pub fn variable(name: &str) -> Option<String> {
    env::var(name).ok().filter(|value| !value.is_empty())
}

/// Which CI this runs in, if it does. Every one of them sets a variable of its own, and nearly all of them `CI`.
pub fn provider() -> Option<&'static str> {
    provider_from(|name| variable(name).filter(|value| value != "false"))
}

fn provider_from(variable: impl Fn(&str) -> Option<String>) -> Option<&'static str> {
    [
        // from `action.yml`, if it's for the app
        ("TYPESLAYER_GITHUB_APP", "GitHub App"),
        ("GITHUB_ACTIONS", "GitHub Actions"),
        ("GITLAB_CI", "GitLab CI"),
        ("CIRCLECI", "CircleCI"),
        ("BUILDKITE", "Buildkite"),
        ("JENKINS_URL", "Jenkins"),
        ("TF_BUILD", "Azure Pipelines"),
        ("BITBUCKET_BUILD_NUMBER", "Bitbucket Pipelines"),
        ("TEAMCITY_VERSION", "TeamCity"),
        ("CODEBUILD_BUILD_ID", "AWS CodeBuild"),
        ("TRAVIS", "Travis CI"),
        ("DRONE", "Drone"),
        ("VERCEL", "Vercel"),
        ("NETLIFY", "Netlify"),
        ("WORKERS_CI", "Cloudflare Workers Builds"),
        ("CF_PAGES", "Cloudflare Pages"),
        ("CI", "another one"),
    ]
    .into_iter()
    .find(|(name, _)| variable(name).is_some())
    .map(|(_, provider)| provider)
}

/// The directory that the paths in a pull request are relative to
pub fn repository_root(working_directory: &Path) -> PathBuf {
    working_directory
        .ancestors()
        .find(|directory| directory.join(".git").exists())
        .unwrap_or(working_directory)
        .to_path_buf()
}

/// What GitHub knows about why this runs
pub fn github_event() -> Option<Value> {
    let path = variable("GITHUB_EVENT_PATH")?;
    serde_json::from_str(&std::fs::read_to_string(path).ok()?).ok()
}

/// Makes links to the code, for a report
#[derive(Default)]
pub struct Links {
    /// Everything up to the path of a file. Empty if there's nowhere to link to
    prefix: String,
    /// Whether a link on a line of its own turns into the code
    shows_code: bool,
}

impl Links {
    pub fn from_environment() -> Self {
        let github = github_files();
        Self {
            shows_code: github.is_some(),
            prefix: github.or_else(gitlab_files).unwrap_or_default(),
        }
    }

    #[cfg(test)]
    pub fn to(prefix: &str) -> Self {
        Self {
            prefix: prefix.to_string(),
            shows_code: true,
        }
    }

    /// Like [`Self::file`] for a few lines, if it's worth to put it on a line of its own
    pub fn code(&self, path: &str, first: usize, last: usize) -> Option<String> {
        let mut url = self.file(path, Some(first)).filter(|_| self.shows_code)?;
        if last > first {
            url += &format!("-L{last}");
        }
        Some(url)
    }

    /// `path` is relative to the root of the repository
    pub fn file(&self, path: &str, line: Option<usize>) -> Option<String> {
        // on Windows, one that starts with a slash isn't absolute
        let is_outside =
            Path::new(path).is_absolute() || path.starts_with('/') || path.starts_with("..");
        if self.prefix.is_empty() || is_outside {
            return None;
        }
        let mut url = self.prefix.clone();
        for byte in path.bytes() {
            match byte {
                b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'/' | b'-' | b'_' | b'.' | b'~' => {
                    url.push(char::from(byte));
                }
                _ => url += &format!("%{byte:02X}"),
            }
        }
        if let Some(line) = line {
            url += &format!("#L{line}");
        }
        Some(url)
    }
}

fn github_files() -> Option<String> {
    let server = variable("GITHUB_SERVER_URL")?;
    let repository = variable("GITHUB_REPOSITORY")?;
    // In a pull request, GITHUB_SHA is a merge that nobody has seen, and that's gone after a while.
    let head = github_event()
        .and_then(|event| Some(event["pull_request"]["head"]["sha"].as_str()?.to_string()));
    let commit = head.or_else(|| variable("GITHUB_SHA"))?;
    Some(format!("{server}/{repository}/blob/{commit}/"))
}

fn gitlab_files() -> Option<String> {
    let project = variable("CI_PROJECT_URL")?;
    let commit = variable("CI_COMMIT_SHA")?;
    Some(format!("{project}/-/blob/{commit}/"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn knows_which_ci_it_is() {
        let of = |names: &[&str]| {
            provider_from(|name| names.contains(&name).then(|| "true".to_string()))
        };
        assert_eq!(of(&["CI", "GITHUB_ACTIONS"]), Some("GitHub Actions"));
        assert_eq!(
            of(&["CI", "GITHUB_ACTIONS", "TYPESLAYER_GITHUB_APP"]),
            Some("GitHub App")
        );
        assert_eq!(of(&["CI"]), Some("another one"));
        assert_eq!(of(&[]), None);
    }

    #[test]
    fn links_to_files_of_the_repository() {
        let links = Links::to("https://example.com/blob/1/");
        assert_eq!(
            links.file("src/[id] a.ts", Some(3)).unwrap(),
            "https://example.com/blob/1/src/%5Bid%5D%20a.ts#L3"
        );
        assert_eq!(links.file("../elsewhere.ts", None), None);
        assert_eq!(links.file("/elsewhere.ts", None), None);
        assert_eq!(Links::default().file("src/a.ts", None), None);
    }
}
