//! Why files are in the program, and what they bring along

use super::{
    bench::Run,
    report::{Paths, count, duration, is_standard_library, package_of, percent},
};
use crate::{
    file_reasons::{FileGraph, ReasonKind, Step, place_of},
    source_files::SourceFiles,
};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    fmt::Write,
    path::Path,
};

const DEFAULT_LIMIT: usize = 15;
const MAX_LIMIT: usize = 200;

const UNKNOWN: &str =
    "It's not known why the files of this benchmark are there. Call `benchmark` again to find out.";

/// What some files are, in numbers
#[derive(Clone, Copy, Default)]
struct Size {
    files: usize,
    types: usize,
    ms: f64,
}

impl std::ops::AddAssign for Size {
    fn add_assign(&mut self, other: Self) {
        self.files += other.files;
        self.types += other.types;
        self.ms += other.ms;
    }
}

struct Files<'a> {
    run: &'a Run,
    graph: &'a FileGraph,
    sizes: Vec<Size>,
    all: Size,
    paths: &'a Paths,
    sources: SourceFiles,
    limit: usize,
}

fn files_of(n: usize) -> String {
    match n {
        1 => "1 file".to_string(),
        n => format!("{} files", count(n as u64)),
    }
}

/// Of the package that a file is from. All of TypeScript's own are one.
fn origin_of(path: &str) -> Option<&str> {
    if is_standard_library(path) {
        return Some("TypeScript itself");
    }
    package_of(path)
}

impl<'a> Files<'a> {
    fn new(run: &'a Run, paths: &'a Paths, limit: Option<usize>) -> Result<Self, String> {
        let graph = run.file_graph().ok_or(UNKNOWN)?;
        // the paths of the types are in lowercase, unless the file was checked
        let mut types: HashMap<String, usize> = HashMap::new();
        for location in run
            .types
            .iter()
            .filter_map(|t| t.first_declaration.as_ref())
        {
            *types.entry(location.path.to_lowercase()).or_default() += 1;
        }
        let ms: HashMap<&str, f64> = run
            .insights
            .files
            .iter()
            .map(|file| (file.path.as_str(), file.ms))
            .collect();
        let sizes: Vec<Size> = graph
            .files()
            .iter()
            .map(|file| Size {
                files: 1,
                types: types.get(&file.path.to_lowercase()).copied().unwrap_or(0),
                ms: ms.get(file.path.as_str()).copied().unwrap_or(0.0),
            })
            .collect();
        let mut all = Size::default();
        for size in &sizes {
            all += *size;
        }
        Ok(Self {
            run,
            graph,
            sizes,
            all,
            paths,
            sources: SourceFiles::default(),
            limit: limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT),
        })
    }

    fn show(&self, index: usize) -> String {
        self.paths.show(&self.graph.files()[index].path)
    }

    fn describe(&self, size: Size) -> String {
        let mut text = format!(
            "{} ({})",
            files_of(size.files),
            percent(size.files as f64, self.all.files as f64)
        );
        if size.types > 0 {
            let _ = write!(text, ", {} types", count(size.types as u64));
        }
        if size.ms >= 1.0 {
            let _ = write!(text, ", {} to check", duration(size.ms));
        }
        text
    }

    fn sum(&self, indexes: &[usize]) -> Size {
        let mut sum = Size::default();
        for index in indexes {
            sum += self.sizes[*index];
        }
        sum
    }

    /// Why the first file of a way is there
    fn tsconfig_reason(kind: ReasonKind, text: Option<&str>) -> String {
        let text = text.unwrap_or_default();
        match kind {
            ReasonKind::Include => format!("matches `{text}` in the `include` of the tsconfig"),
            ReasonKind::Files => "is in the `files` of the tsconfig".to_string(),
            ReasonKind::Lib => format!("is `{text}` in the `lib` of the tsconfig"),
            ReasonKind::DefaultLib => {
                "is there by default, because the tsconfig has no `lib`".to_string()
            }
            ReasonKind::Types => format!("is `{text}` in the `types` of the tsconfig"),
            ReasonKind::AutomaticTypes => {
                format!(
                    "is there because of the `*` in the `types` of the tsconfig, like everything in `@types` (`{text}`)"
                )
            }
            _ => "is one of the files that the compiler was started with".to_string(),
        }
    }

    fn how(kind: ReasonKind, text: Option<&str>) -> String {
        let text = text.unwrap_or_default();
        match kind {
            ReasonKind::Import => format!("imports `{text}`"),
            ReasonKind::Reference => format!("has a `/// <reference path=\"{text}\" />`"),
            ReasonKind::TypeReference => format!("has a `/// <reference types=\"{text}\" />`"),
            ReasonKind::LibReference => format!("has a `/// <reference lib=\"{text}\" />`"),
            ReasonKind::AutomaticImport => {
                format!("needs `{text}`, because of `jsx` or `importHelpers` in the tsconfig")
            }
            _ => "asks for it".to_string(),
        }
    }

    /// The shortest way to a file, one step per line
    fn write_way(&mut self, out: &mut String, target: usize) {
        let way = self.graph.way_to(target, &mut self.sources);
        for (depth, step) in way.iter().enumerate() {
            let Step {
                path, kind, text, ..
            } = step;
            let path = self.paths.show(path);
            let indent = "  ".repeat(depth);
            if depth == 0 {
                let reason = Self::tsconfig_reason(*kind, text.as_deref());
                let _ = writeln!(out, "- `{path}` {reason}");
            }
            let Some(next) = way.get(depth + 1) else {
                if depth > 0 {
                    let _ = writeln!(out, "{indent}- `{path}`");
                }
                break;
            };
            let how = Self::how(next.kind, next.text.as_deref());
            let line = next.line.map_or(String::new(), |line| format!(":{line}"));
            if depth == 0 {
                let _ = writeln!(out, "  - `{path}{line}` {how}");
            } else {
                let _ = writeln!(out, "{indent}  - `{path}{line}` {how}");
            }
        }
        let needed: Vec<String> = way[..way.len() - 1]
            .iter()
            .filter(|step| step.is_only_way)
            .map(|step| format!("`{}`", self.paths.show(&step.path)))
            .collect();
        match needed.as_slice() {
            [] if way.len() > 1 => {
                let _ = writeln!(
                    out,
                    "\nThere are other ways to it that have nothing in common with this one, so removing one import isn't enough."
                );
            }
            [] => {}
            _ => {
                let _ = writeln!(
                    out,
                    "\nEvery way to it goes through {}. If one of those doesn't need the next step anymore, it's gone.",
                    needed.join(", ")
                );
            }
        }
    }

    /// The packages in there, largest first
    fn write_parts(&self, out: &mut String, indexes: &[usize]) {
        let mut parts: BTreeMap<&str, Size> = BTreeMap::new();
        for index in indexes {
            let origin = origin_of(&self.graph.files()[*index].path);
            *parts
                .entry(origin.unwrap_or("not from a package"))
                .or_default() += self.sizes[*index];
        }
        let mut parts: Vec<_> = parts.into_iter().collect();
        parts.sort_by(|a, b| b.1.files.cmp(&a.1.files));
        for (name, size) in parts.iter().take(self.limit) {
            let _ = writeln!(out, "- {name}: {}", self.describe(*size));
        }
        if parts.len() > self.limit {
            let _ = writeln!(out, "- … {} more", parts.len() - self.limit);
        }
    }

    fn write_importers(&mut self, out: &mut String, targets: &HashSet<usize>) {
        let distances = self.graph.distances();
        let mut importers: Vec<(usize, String, String)> = Vec::new();
        let mut inside = 0;
        for target in targets {
            for reason in &self.graph.files()[*target].reasons {
                let Some(from) = &reason.from else { continue };
                let index = self.graph.find(from);
                if targets.len() > 1 && index.is_some_and(|index| targets.contains(&index)) {
                    inside += 1;
                    continue;
                }
                let line = place_of(reason, &mut self.sources)
                    .map_or(String::new(), |place| format!(":{}", place.line));
                importers.push((
                    index.map_or(usize::MAX, |index| distances[index]),
                    format!("{}{line}", self.paths.show(from)),
                    Self::how(reason.kind, reason.text.as_deref()),
                ));
            }
        }
        // the ones that are the closest to the tsconfig first
        importers.sort();
        importers.dedup();
        if importers.is_empty() {
            return;
        }
        let what = if targets.len() > 1 {
            "Imported from outside of it"
        } else {
            "Everything that asks for it"
        };
        let _ = writeln!(out, "\n## {what} ({})\n", count(importers.len() as u64));
        for (_, path, how) in importers.iter().take(self.limit) {
            let _ = writeln!(out, "- `{path}` {how}");
        }
        if importers.len() > self.limit {
            let _ = writeln!(
                out,
                "- … {} more",
                count((importers.len() - self.limit) as u64)
            );
        }
        if inside > 0 {
            let _ = writeln!(
                out,
                "\nIts own files also import each other {} times.",
                count(inside)
            );
        }
    }

    fn overview(&mut self) -> String {
        let mut out = format!(
            "# The {} of benchmark {}\n\n",
            files_of(self.all.files),
            self.run.number
        );

        let mut kinds: BTreeMap<String, usize> = BTreeMap::new();
        let mut asked = 0;
        for file in self.graph.files() {
            match file.reasons.iter().find(|reason| reason.from.is_none()) {
                Some(reason) => {
                    // every library has a name of its own
                    let kind = match reason.kind {
                        ReasonKind::Lib | ReasonKind::DefaultLib => {
                            "are in the `lib` of the tsconfig, or there by default".to_string()
                        }
                        ReasonKind::Types | ReasonKind::AutomaticTypes => {
                            "are there because of `types` in the tsconfig".to_string()
                        }
                        kind => match (kind, reason.text.as_deref()) {
                            (ReasonKind::Include, Some(text)) => {
                                format!("match `{text}` in the `include` of the tsconfig")
                            }
                            (ReasonKind::Files, _) => {
                                "are in the `files` of the tsconfig".to_string()
                            }
                            _ => "are what the compiler was started with".to_string(),
                        },
                    };
                    *kinds.entry(kind).or_default() += 1;
                }
                None => asked += 1,
            }
        }
        let mut kinds: Vec<_> = kinds.into_iter().collect();
        kinds.sort_by_key(|(_, files)| std::cmp::Reverse(*files));
        for (kind, files) in kinds {
            let _ = writeln!(out, "- {} {kind}", count(files as u64));
        }
        let _ = writeln!(
            out,
            "- {} are only there because another file asks for them",
            count(asked)
        );

        // what each package costs, with everything that only it needs
        let mut packages: BTreeMap<&str, Vec<usize>> = BTreeMap::new();
        for (index, file) in self.graph.files().iter().enumerate() {
            if let Some(package) =
                package_of(&file.path).filter(|_| !is_standard_library(&file.path))
            {
                packages.entry(package).or_default().push(index);
            }
        }
        let mut costs: Vec<(&str, usize, Size)> = packages
            .iter()
            .map(|(package, own)| {
                let own: HashSet<usize> = own.iter().copied().collect();
                let gone = self.graph.without(|index| own.contains(&index));
                (*package, own.len(), self.sum(&gone))
            })
            .collect();
        costs.sort_by_key(|(name, _, size)| (std::cmp::Reverse(size.files), *name));
        if !costs.is_empty() {
            let _ = writeln!(
                out,
                "\n## What would be gone without a package\n\nThat's the package, and everything that's only there because of it. Use one of these names as `target` to see where it's imported.\n"
            );
            for (package, own, size) in costs.iter().take(self.limit) {
                let _ = write!(out, "- `{package}`: {}", self.describe(*size));
                if size.files > *own {
                    let _ = write!(out, ". {} of those are its own", count(*own as u64));
                }
                out.push('\n');
            }
            if costs.len() > self.limit {
                let _ = writeln!(out, "- … {} more packages", costs.len() - self.limit);
            }
        }

        let totals = self.graph.totals(&self.sizes);
        let mut files: Vec<usize> = (0..totals.len())
            .filter(|index| {
                totals[*index].files > 1 && origin_of(&self.graph.files()[*index].path).is_none()
            })
            .collect();
        files.sort_by_key(|index| (std::cmp::Reverse(totals[*index].files), *index));
        if !files.is_empty() {
            let _ = writeln!(
                out,
                "\n## The files that bring the most others along\n\nNothing else imports those, so they would be gone without this file.\n"
            );
            for index in files.iter().take(self.limit) {
                let mut others = totals[*index];
                others.files -= 1;
                others.types -= self.sizes[*index].types;
                others.ms -= self.sizes[*index].ms;
                let _ = writeln!(out, "- `{}`: {}", self.show(*index), self.describe(others));
            }
            if files.len() > self.limit {
                let _ = writeln!(out, "- … {} more files", files.len() - self.limit);
            }
        }
        out
    }

    fn file(&mut self, index: usize) -> String {
        let mut out = format!(
            "# Why `{}` is in benchmark {}\n\n",
            self.show(index),
            self.run.number
        );
        self.write_way(&mut out, index);
        let targets = HashSet::from([index]);
        self.write_importers(&mut out, &targets);
        self.write_gone(&mut out, &targets, "this file");

        let imports: Vec<usize> = self.graph.imports_of(index).collect();
        if !imports.is_empty() {
            let _ = writeln!(
                out,
                "\n## What it asks for ({})\n",
                count(imports.len() as u64)
            );
            let totals = self.graph.totals(&self.sizes);
            let mut imports = imports;
            imports.sort_by_key(|index| (std::cmp::Reverse(totals[*index].files), *index));
            for import in imports.iter().take(self.limit) {
                let _ = write!(out, "- `{}`", self.show(*import));
                if totals[*import].files > 1 {
                    let _ = write!(
                        out,
                        ", which brings along {}",
                        files_of(totals[*import].files - 1)
                    );
                }
                out.push('\n');
            }
            if imports.len() > self.limit {
                let _ = writeln!(out, "- … {} more", imports.len() - self.limit);
            }
        }
        out
    }

    fn write_gone(&self, out: &mut String, targets: &HashSet<usize>, what: &str) {
        let gone = self.graph.without(|index| targets.contains(&index));
        let _ = writeln!(out, "\n## What would be gone without {what}\n");
        if gone.len() == targets.len() {
            let _ = writeln!(
                out,
                "Only {}: {}. Everything that it imports is there for another reason too.",
                if targets.len() == 1 {
                    "itself"
                } else {
                    "its own files"
                },
                self.describe(self.sum(&gone))
            );
            return;
        }
        let _ = writeln!(out, "{}:\n", self.describe(self.sum(&gone)));
        self.write_parts(out, &gone);
    }

    /// A package or a directory
    fn group(&mut self, name: &str, targets: Vec<usize>) -> String {
        let mut out = format!("# Why `{name}` is in benchmark {}\n\n", self.run.number);
        let own = self.sum(&targets);
        let _ = writeln!(
            out,
            "It's {}. The shortest way to it:\n",
            self.describe(own)
        );
        let closest = targets
            .iter()
            .map(|index| {
                (
                    self.graph.way_to(*index, &mut SourceFiles::default()).len(),
                    *index,
                )
            })
            .min();
        if let Some((_, index)) = closest {
            self.write_way(&mut out, index);
        }
        let targets: HashSet<usize> = targets.into_iter().collect();
        self.write_importers(&mut out, &targets);
        self.write_gone(&mut out, &targets, &format!("`{name}`"));
        out
    }

    fn find(&mut self, target: &str) -> Result<String, String> {
        let target = target.trim().trim_matches('`').trim_end_matches('/');
        let given = target.replace('\\', "/");
        let given = given.strip_prefix("./").unwrap_or(&given);
        let bases = [&self.paths.0, &self.run.project.root];
        let candidates: Vec<String> = bases
            .iter()
            .map(|base| {
                let path = base
                    .join(given)
                    .components()
                    .collect::<std::path::PathBuf>();
                path.to_string_lossy().replace('\\', "/")
            })
            .collect();
        if let Some(index) = candidates.iter().find_map(|path| self.graph.find(path)) {
            return Ok(self.file(index));
        }

        let indexes_with = |is_in: &dyn Fn(&str) -> bool| -> Vec<usize> {
            let files = self.graph.files().iter().enumerate();
            files
                .filter(|(_, file)| is_in(&file.path))
                .map(|(index, _)| index)
                .collect()
        };
        let package = indexes_with(&|path| package_of(path) == Some(given));
        if !package.is_empty() {
            return Ok(self.group(given, package));
        }
        let directory = indexes_with(&|path| {
            candidates
                .iter()
                .any(|directory| Path::new(path).starts_with(directory))
        });
        if !directory.is_empty() {
            return Ok(self.group(given, directory));
        }

        // the end of a path is enough, if there's only one like that
        let ending = format!("/{given}");
        let similar = indexes_with(&|path| path.ends_with(&ending));
        if let [only] = similar.as_slice() {
            return Ok(self.file(*only));
        }
        let lowercase = given.to_lowercase();
        let similar = if similar.is_empty() {
            indexes_with(&|path| path.to_lowercase().contains(&lowercase))
        } else {
            similar
        };
        if similar.is_empty() {
            return Err(format!(
                "Nothing in benchmark {} is called `{given}`, so the compiler didn't need it. `target` is the path of a file or directory, or the name of a package.",
                self.run.number
            ));
        }
        let names: Vec<String> = similar
            .iter()
            .take(20)
            .map(|index| format!("- {}", self.show(*index)))
            .collect();
        Err(format!(
            "There's no file, directory or package `{given}`, but there are {} with that in their path:\n{}",
            files_of(similar.len()),
            names.join("\n")
        ))
    }
}

pub fn files(
    run: &Run,
    target: Option<&str>,
    limit: Option<usize>,
    paths: &Paths,
) -> Result<String, String> {
    let mut files = Files::new(run, paths, limit)?;
    match target.filter(|target| !target.trim().is_empty()) {
        Some(target) => files.find(target),
        None => Ok(files.overview()),
    }
}

/// For the report about a single file: why it's there, in a few lines. Nothing if that's not known.
pub fn write_reason(out: &mut String, run: &Run, path: &str, paths: &Paths) {
    let Ok(mut files) = Files::new(run, paths, None) else {
        return;
    };
    let Some(index) = files.graph.find(path) else {
        return;
    };
    let _ = writeln!(out, "\nWhy it's there:");
    files.write_way(out, index);
    let gone = files.graph.without(|other| other == index);
    if gone.len() > 1 {
        let others: Vec<usize> = gone.into_iter().filter(|other| *other != index).collect();
        let _ = writeln!(
            out,
            "\n{} are only there because of this one. `files` shows which.",
            files.describe(files.sum(&others))
        );
    }
}
