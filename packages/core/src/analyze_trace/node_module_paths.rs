use crate::analyze_trace::types::NodeModulePaths;
use crate::validate::trace_json::TraceEvent;
use indexmap::IndexMap;
use regex::Regex;
use std::{collections::BTreeSet, sync::OnceLock};

fn package_name_regex() -> &'static Regex {
    static REGEX: OnceLock<Regex> = OnceLock::new();
    REGEX.get_or_init(|| {
        // Match node_modules/(package-name) or node_modules/@scope/package-name
        Regex::new(r"node_modules/((?:@[^/]+/)?[^/]+)").unwrap()
    })
}

/// Collects where the packages are, from the paths of the files in them
#[derive(Default)]
pub struct NodeModulePathsBuilder(IndexMap<String, BTreeSet<String>>);

impl NodeModulePathsBuilder {
    pub fn add(&mut self, path: &str) {
        for captures in package_name_regex().captures_iter(path) {
            let (Some(whole), Some(name)) = (captures.get(0), captures.get(1)) else {
                continue;
            };
            // the folder where pnpm keeps them all isn't a package
            if name.as_str().starts_with('.') {
                continue;
            }
            let package_path = &path[..whole.end()];
            if let Some(paths) = self.0.get_mut(name.as_str()) {
                // a package has a lot of files, so it's usually there already
                if !paths.contains(package_path) {
                    paths.insert(package_path.to_string());
                }
            } else {
                let paths = BTreeSet::from([package_path.to_string()]);
                self.0.insert(name.as_str().to_string(), paths);
            }
        }
    }

    pub fn build(self) -> NodeModulePaths {
        self.0
            .into_iter()
            .map(|(name, paths)| (name, paths.into_iter().collect()))
            .collect()
    }
}

pub fn get_node_module_paths(trace_json: &[TraceEvent]) -> NodeModulePaths {
    let mut paths = NodeModulePathsBuilder::default();
    for event in trace_json {
        // `findSourceFile` is only there for the files that took a while, `createSourceFile` is there for all of them
        match event {
            TraceEvent::FindSourceFile { args, .. } => paths.add(&args.file_name),
            TraceEvent::CreateSourceFile { args, .. } => paths.add(&args.path),
            _ => {}
        }
    }
    paths.build()
}
