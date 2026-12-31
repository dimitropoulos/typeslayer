//! The `*.tsbuildinfo` files, where the compiler remembers what it checked already. With those it does less than it would
//! have to, and then a trace of it doesn't show everything.

use std::{
    fs, io,
    path::{Path, PathBuf},
};

const EXTENSION: &str = "tsbuildinfo";
const MAX_DEPTH: usize = 12;

/// All of them in this directory, but not those of the dependencies
pub fn find_build_info(directory: &Path) -> Vec<PathBuf> {
    let mut found = Vec::new();
    find(directory, MAX_DEPTH, &mut found);
    found.sort();
    found
}

fn find(directory: &Path, depth: usize, found: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(directory) else {
        return;
    };
    for entry in entries.flatten() {
        // that's not where a link goes to, so this stays inside of the directory
        let Ok(kind) = entry.file_type() else {
            continue;
        };
        let path = entry.path();
        if kind.is_file() && path.extension().is_some_and(|e| e == EXTENSION) {
            found.push(path);
        } else if kind.is_dir()
            && depth > 0
            && entry.file_name() != "node_modules"
            && entry.file_name() != ".git"
        {
            find(&path, depth - 1, found);
        }
    }
}

/// How many there were
pub fn delete_build_info(directory: &Path) -> io::Result<usize> {
    let files = find_build_info(directory);
    for file in &files {
        fs::remove_file(file)?;
    }
    Ok(files.len())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::utils::tests::TempDir;

    #[test]
    fn only_deletes_the_files_of_the_project() {
        let project = TempDir::new();
        let path = |file: &str| project.path().join(file);
        for file in [
            "tsconfig.tsbuildinfo",
            "dist/deep/app.tsbuildinfo",
            "src/tsbuildinfo.ts",
            "node_modules/a/tsconfig.tsbuildinfo",
        ] {
            fs::create_dir_all(path(file).parent().unwrap()).unwrap();
            fs::write(path(file), "").unwrap();
        }
        assert_eq!(delete_build_info(project.path()).unwrap(), 2);
        assert!(!path("tsconfig.tsbuildinfo").exists());
        assert!(!path("dist/deep/app.tsbuildinfo").exists());
        assert!(path("src/tsbuildinfo.ts").exists());
        assert!(path("node_modules/a/tsconfig.tsbuildinfo").exists());
        assert_eq!(delete_build_info(project.path()).unwrap(), 0);
    }
}
