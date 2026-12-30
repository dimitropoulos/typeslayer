use crate::{
    analyze_trace::{
        emitted_imports::find_emitted_imports,
        types::{EventSpan, EventSpanEvent, HotSpot},
    },
    source_files::SourceFiles,
    validate::trace_json::TraceEvent,
};
use std::path::{Path, PathBuf};

/// `import_threshold` is how often a declaration file has to import something to be worth mentioning
pub fn get_hotspots(
    mut span: EventSpan,
    import_threshold: usize,
    sources: &mut SourceFiles,
) -> Vec<HotSpot> {
    // slow to fast
    span.children
        .sort_by(|a, b| b.duration.total_cmp(&a.duration));
    let children = std::mem::take(&mut span.children)
        .into_iter()
        .flat_map(|child| get_hotspots(child, import_threshold, sources))
        .collect();
    match make_hot_spot(&span, import_threshold, sources) {
        Some(hot_spot) => vec![HotSpot {
            children,
            ..hot_spot
        }],
        None => children,
    }
}

fn make_hot_spot(
    span: &EventSpan,
    import_threshold: usize,
    sources: &mut SourceFiles,
) -> Option<HotSpot> {
    let EventSpanEvent::TraceEvent(event) = &span.event else {
        return None;
    };
    let hot_spot = |description: String| HotSpot {
        description,
        start: span.start,
        end: span.end,
        duration: span.duration,
        path: None,
        types: None,
        checker_id: None,
        start_line: None,
        start_char: None,
        start_offset: None,
        end_line: None,
        end_char: None,
        end_offset: None,
        emitted_imports: Vec::new(),
        children: Vec::new(),
    };

    Some(match event {
        TraceEvent::CheckSourceFile { args, .. } => HotSpot {
            path: Some(PathBuf::from(&args.path)),
            ..hot_spot(format!("Check file {}", args.path))
        },
        TraceEvent::StructuredTypeRelatedTo { args, .. } => HotSpot {
            types: Some(vec![args.source_id, args.target_id]),
            checker_id: Some(args.checker_id),
            ..hot_spot(format!(
                "Compare types {} and {}",
                args.source_id, args.target_id
            ))
        },
        TraceEvent::GetVariancesWorker { args, .. } => HotSpot {
            types: Some(vec![args.id]),
            checker_id: Some(args.checker_id),
            ..hot_spot(format!("Determine variance of type {}", args.id))
        },
        TraceEvent::CheckExpression { args, .. }
        | TraceEvent::CheckVariableDeclaration { args, .. }
        | TraceEvent::CheckDeferredNode { args, .. } => {
            let (start, end) = (args.pos as usize, args.end as usize);
            let start_place = sources.start_of_code(&args.path, start);
            let end_place = sources.line_and_character(&args.path, end);
            HotSpot {
                path: Some(PathBuf::from(&args.path)),
                start_line: start_place.map(|(line, _)| line),
                start_char: start_place.map(|(_, character)| character),
                start_offset: start_place.is_none().then_some(start),
                end_line: end_place.map(|(line, _)| line),
                end_char: end_place.map(|(_, character)| character),
                end_offset: end_place.is_none().then_some(end),
                ..hot_spot(event.name().to_string())
            }
        }
        TraceEvent::EmitDeclarationFileOrBundle { args, .. } => {
            let path = Path::new(&args.declaration_file_path);
            let emitted_imports = find_emitted_imports(path, import_threshold);
            // without those, there's nothing to do about it
            if emitted_imports.is_empty() {
                return None;
            }
            HotSpot {
                path: Some(path.to_path_buf()),
                emitted_imports,
                ..hot_spot("Emit declarations file".to_string())
            }
        }
        _ => return None,
    })
}
