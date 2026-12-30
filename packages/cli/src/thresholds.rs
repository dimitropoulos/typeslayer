//! What's still fine for the types of a project. It's in `typeslayer.toml` in the repository, or in the options of `check`.

use crate::{
    ci::repository_root,
    compare::{MAX_INCREASE, Max, MaxIncrease, Metric, parse_percent},
};
use serde::Deserialize;
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
};
use typeslayer_core::utils::CONFIG_FILENAME;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct File {
    #[serde(default)]
    check: Section,
}

#[derive(Debug, Default, Clone, Deserialize)]
#[serde(rename_all = "kebab-case", deny_unknown_fields, default)]
struct Section {
    allow: Vec<String>,
    strict: Option<bool>,
    only_new: Option<bool>,
    max_increase: BTreeMap<String, Amount>,
    max: BTreeMap<String, Amount>,
    /// By the path of its tsconfig, or of the directory with it
    projects: BTreeMap<String, Section>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(untagged)]
enum Amount {
    /// `false` is for no threshold at all
    Unlimited(bool),
    Number(f64),
    Text(String),
}

/// What counts for one project
#[derive(Debug, Clone, PartialEq)]
pub struct Thresholds {
    pub allow: Vec<String>,
    pub strict: bool,
    pub only_new: bool,
    pub max_increase: Vec<MaxIncrease>,
    pub max: Vec<Max>,
}

impl Default for Thresholds {
    fn default() -> Self {
        Self {
            allow: Vec::new(),
            strict: false,
            // it's not the fault of this change
            only_new: true,
            max_increase: MAX_INCREASE.to_vec(),
            max: Vec::new(),
        }
    }
}

impl Thresholds {
    /// The last one counts
    pub fn set_max_increase(&mut self, max: MaxIncrease) {
        self.max_increase.retain(|old| old.metric != max.metric);
        self.max_increase.push(max);
    }

    pub fn set_max(&mut self, max: Max) {
        self.max.retain(|old| old.metric != max.metric);
        self.max.push(max);
    }

    fn apply(&mut self, section: &Section, limits: &[&str]) -> Result<(), String> {
        for limit in &section.allow {
            if !limits.contains(&limit.as_str()) {
                return Err(format!(
                    "there's no limit `{limit}`, only {}",
                    limits.join(", ")
                ));
            }
            self.allow.push(limit.clone());
        }
        self.strict = section.strict.unwrap_or(self.strict);
        self.only_new = section.only_new.unwrap_or(self.only_new);
        for (name, amount) in &section.max_increase {
            let metric: Metric = name.parse()?;
            let percent = match amount {
                Amount::Unlimited(false) => {
                    self.max_increase.retain(|old| old.metric != metric);
                    continue;
                }
                Amount::Unlimited(true) => {
                    return Err(format!("`{name}` has to be a percentage or `false`"));
                }
                Amount::Number(percent) => parse_percent(&percent.to_string())?,
                Amount::Text(text) => parse_percent(text)?,
            };
            self.set_max_increase(MaxIncrease { metric, percent });
        }
        for (name, amount) in &section.max {
            let metric: Metric = name.parse()?;
            match amount {
                Amount::Unlimited(false) => self.max.retain(|old| old.metric != metric),
                Amount::Number(amount) if amount.is_finite() && *amount >= 0.0 => {
                    self.set_max(Max {
                        metric,
                        amount: *amount,
                    });
                }
                _ => {
                    return Err(format!(
                        "`max.{name}` has to be a number{} or `false`",
                        metric.unit()
                    ));
                }
            }
        }
        Ok(())
    }
}

/// `typeslayer.toml`, or nothing if there isn't one
#[derive(Debug, Default)]
pub struct Configuration {
    path: Option<PathBuf>,
    section: Section,
}

impl Configuration {
    /// The closest one, up to the root of the repository
    pub fn find(working_directory: &Path, limits: &[&str]) -> Result<Self, String> {
        let root = repository_root(working_directory);
        let path = working_directory
            .ancestors()
            .take_while(|directory| directory.starts_with(&root))
            .map(|directory| directory.join(CONFIG_FILENAME))
            .find(|path| path.is_file());
        let Some(path) = path else {
            return Ok(Self::default());
        };
        let text = std::fs::read_to_string(&path)
            .map_err(|e| format!("{} can't be read: {e}.", path.display()))?;
        Self::parse(&text, path.clone(), limits)
            .map_err(|e| format!("There's something wrong in {}: {e}", path.display()))
    }

    fn parse(text: &str, path: PathBuf, limits: &[&str]) -> Result<Self, String> {
        let File { check: section } = toml::from_str(text).map_err(|e| e.to_string())?;
        // everything that's wrong should be found right away, also if it's about another project
        let mut all = Thresholds::default();
        all.apply(&section, limits)?;
        for (project, section) in &section.projects {
            if !section.projects.is_empty() {
                return Err(format!("`{project}` can't have projects of its own"));
            }
            if !path.with_file_name(project).exists() {
                return Err(format!("there's no project at `{project}`"));
            }
            all.clone().apply(section, limits)?;
        }
        Ok(Self {
            path: Some(path),
            section,
        })
    }

    /// Without what's in the options. `tsconfig` is an absolute path.
    pub fn of(&self, tsconfig: Option<&Path>, limits: &[&str]) -> Result<Thresholds, String> {
        let mut thresholds = Thresholds::default();
        thresholds.apply(&self.section, limits)?;
        let relative = self
            .path
            .as_deref()
            .and_then(Path::parent)
            .zip(tsconfig)
            .and_then(|(directory, tsconfig)| tsconfig.strip_prefix(directory).ok());
        if let Some(tsconfig) = relative {
            // `Path` doesn't care about a `/` at the end
            let of = |path: &Path| {
                self.section
                    .projects
                    .iter()
                    .find(|(project, _)| {
                        Path::new(project.trim_start_matches("./")) == path
                            || (project.as_str() == "." && path == Path::new(""))
                    })
                    .map(|(_, section)| section)
            };
            // the one about exactly this file counts the most
            for section in [tsconfig.parent().and_then(of), of(tsconfig)]
                .into_iter()
                .flatten()
            {
                thresholds.apply(section, limits)?;
            }
        }
        Ok(thresholds)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use typeslayer_core::utils::tests::TempDir;

    const LIMITS: [&str; 2] = ["removeSubtypes", "instantiateType"];

    fn parse(text: &str) -> Result<Configuration, String> {
        let dir = TempDir::new();
        std::fs::create_dir_all(dir.path().join("packages/a")).unwrap();
        std::fs::write(dir.path().join("packages/a/tsconfig.json"), "{}").unwrap();
        Configuration::parse(text, dir.path().join(CONFIG_FILENAME), &LIMITS)
    }

    fn percents(thresholds: &Thresholds) -> Vec<(Metric, f64)> {
        let max = thresholds.max_increase.iter();
        max.map(|max| (max.metric, max.percent)).collect()
    }

    #[test]
    fn each_project_can_have_its_own() {
        let configuration = parse(
            r#"
            [check]
            allow = ["removeSubtypes"]
            [check.max-increase]
            instantiations = "20%"
            types = false
            check-time = 50
            [check.max]
            instantiations = 5_000_000
            [check.projects."packages/a/"]
            strict = true
            max.instantiations = false
            [check.projects."./packages/a/tsconfig.json"]
            max-increase.instantiations = 30
            "#,
        )
        .unwrap();
        let root = configuration.path.clone().unwrap();
        let of = |path: &str| {
            let tsconfig = root.with_file_name(path);
            configuration.of(Some(&tsconfig), &LIMITS).unwrap()
        };
        let other = of("packages/b/tsconfig.json");
        assert_eq!(
            percents(&other),
            [(Metric::CheckTime, 50.0), (Metric::Instantiations, 20.0)]
        );
        assert_eq!(other.max.len(), 1);
        assert!(!other.strict);
        assert_eq!(other.allow, ["removeSubtypes"]);

        let a = of("packages/a/tsconfig.json");
        assert_eq!(
            percents(&a),
            [(Metric::CheckTime, 50.0), (Metric::Instantiations, 30.0)]
        );
        assert!(a.max.is_empty());
        assert!(a.strict);
        // only the one of the directory is about this
        let build = of("packages/a/tsconfig.build.json");
        assert!(percents(&build).contains(&(Metric::Instantiations, 20.0)));
        assert!(build.strict);
    }

    #[test]
    fn has_thresholds_without_a_file() {
        let thresholds = Configuration::default().of(None, &LIMITS).unwrap();
        assert_eq!(thresholds, Thresholds::default());
        assert_eq!(
            percents(&thresholds),
            [(Metric::Instantiations, 10.0), (Metric::Types, 10.0)]
        );
    }

    #[test]
    fn says_what_is_wrong() {
        for (text, message) in [
            ("[chekc]", "chekc"),
            ("[check]\nmax-increases = 1", "max-increases"),
            ("[check]\nallow = [\"nothing\"]", "only removeSubtypes"),
            ("[check.max-increase]\nfiles = 1", "only instantiations"),
            ("[check.max-increase]\ntypes = \"lots\"", "`lots`"),
            ("[check.max-increase]\ntypes = true", "`false`"),
            ("[check.max]\nmemory = \"2 GB\"", "MB"),
            ("[check.projects.\"packages/c\"]", "packages/c"),
        ] {
            let error = parse(text).unwrap_err();
            assert!(error.contains(message), "{text}: {error}");
        }
    }
}
