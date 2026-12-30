use crate::analyze_trace::types::EmittedImport;
use std::{collections::HashMap, path::Path};

/// The modules that a declaration file refers to with `import("…")` over and over again.
///
/// The compiler writes that for types that weren't imported in the source file. It has to work out each of them, which is
/// slow, and they make the file large. An `import type` in the source file avoids both.
pub fn find_emitted_imports(declaration_file: &Path, threshold: usize) -> Vec<EmittedImport> {
    // it isn't there if this is another computer than the one that made the trace, or if it was cleaned up
    let Ok(text) = std::fs::read(declaration_file) else {
        return Vec::new();
    };
    count_imports(&String::from_utf8_lossy(&text), threshold)
}

fn count_imports(text: &str, threshold: usize) -> Vec<EmittedImport> {
    const IMPORT: &str = "import(";
    let mut counts: HashMap<&str, usize> = HashMap::new();
    let mut rest = text;
    while let Some(next) = rest.find(['"', '\'', '`', '/', 'i']) {
        let from_here = &rest[next..];
        let length = match from_here.as_bytes()[0] {
            b'i' if from_here.starts_with(IMPORT) => {
                let argument = &from_here[IMPORT.len()..];
                let length = string_length(argument);
                if length > 2 {
                    *counts.entry(&argument[1..length - 1]).or_default() += 1;
                }
                IMPORT.len() + length
            }
            b'/' if from_here.starts_with("//") => from_here.find('\n').unwrap_or(from_here.len()),
            b'/' if from_here.starts_with("/*") => from_here
                .find("*/")
                .map_or(from_here.len(), |end| end + "*/".len()),
            b'"' | b'\'' => string_length(from_here),
            // What's in a template can be code again. That's rare, and the text around it isn't likely to have an import.
            _ => 1,
        };
        rest = &from_here[length..];
    }

    let mut imports: Vec<EmittedImport> = counts
        .into_iter()
        .filter(|(_, count)| *count >= threshold)
        .map(|(name, count)| EmittedImport {
            name: name.to_string(),
            count,
        })
        .collect();
    imports.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.name.cmp(&b.name)));
    imports
}

/// Of the string that this starts with, along with its quotes. 0 if it's something else.
fn string_length(text: &str) -> usize {
    let bytes = text.as_bytes();
    let Some(quote @ (b'"' | b'\'')) = bytes.first() else {
        return 0;
    };
    let mut index = 1;
    while index < bytes.len() {
        match bytes[index] {
            b'\\' => index += 2,
            byte if byte == *quote => return index + 1,
            _ => index += 1,
        }
    }
    text.len()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_the_imports_of_a_declaration_file() {
        let text = r#"
            // import("comment") isn't one
            /** and {@link import("comment")} isn't either */
            import { a } from "./a";
            export declare const b: import("./b.js").B;
            export declare const c: Map<import("./b.js").B, import('./c "quoted".js').C>;
            export declare const d: "import('./d')" | "\"import('./d')" | `${import("./b.js").B}`;
            export declare const reimport: string;
            /* not closed import("./b.js")"#;
        let found = |threshold| -> Vec<(String, usize)> {
            count_imports(text, threshold)
                .into_iter()
                .map(|import| (import.name, import.count))
                .collect()
        };
        let b = ("./b.js".to_string(), 3);
        assert_eq!(found(1), [b.clone(), ("./c \"quoted\".js".to_string(), 1)]);
        assert_eq!(found(3), [b]);
        assert_eq!(found(4), []);
        assert_eq!(count_imports(r#"import("cut o"#, 1).len(), 1);
        assert!(count_imports("import(", 1).is_empty());
        assert!(count_imports("", 1).is_empty());
    }
}
