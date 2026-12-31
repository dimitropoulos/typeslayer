//! Lets an agent ask anything about a trace and its types, in SQL.
//!
//! That's also how Perfetto does it, which is the closest thing to a standard for traces like these. It's SQLite as well.

use super::{
    bench::Run,
    findings::kind_of,
    report::{Paths, count, is_standard_library, package_of},
    slices,
};
use crate::{file_reasons::FileGraph, source_files::SourceFiles};
use rusqlite::{
    Connection, ErrorCode,
    hooks::{AuthAction, AuthContext, Authorization},
    limits::Limit,
    params,
    types::ValueRef,
};
use std::{
    fmt::Write,
    sync::Mutex,
    time::{Duration, Instant},
};

const TIMEOUT: Duration = Duration::from_secs(15);
const MAX_ROWS: usize = 200;
/// of a result
const MAX_LENGTH: usize = 40_000;
/// of one value in it
const MAX_VALUE: usize = 1_000;
/// Types can be megabytes when they're written out
const MAX_DISPLAY: usize = 4_000;

const SCHEMA: &str = "\
CREATE TABLE slice (id INTEGER PRIMARY KEY, parent_id INTEGER, depth INTEGER, name TEXT, category TEXT, start_ms REAL, dur_ms REAL, self_ms REAL, path TEXT, line INTEGER, end_line INTEGER, source_id INTEGER, target_id INTEGER, type_id INTEGER, args TEXT);
CREATE TABLE type (id INTEGER PRIMARY KEY, name TEXT, kind TEXT, display TEXT, display_bytes INTEGER, path TEXT, line INTEGER, end_line INTEGER, package TEXT, union_members INTEGER, intersection_members INTEGER, type_arguments INTEGER, alias_type_arguments INTEGER);
CREATE TABLE relation (source_id INTEGER, target_id INTEGER, kind TEXT);
CREATE TABLE file (path TEXT, package TEXT, check_ms REAL);
CREATE TABLE import (importer TEXT, path TEXT, kind TEXT, text TEXT);";

const INDEXES: &str = "\
CREATE INDEX slice_parent ON slice (parent_id);
CREATE INDEX slice_name ON slice (name);
CREATE INDEX type_name ON type (name);
CREATE INDEX type_path ON type (path, line);
CREATE INDEX relation_source ON relation (source_id);
CREATE INDEX relation_target ON relation (target_id);
CREATE INDEX import_path ON import (path);
CREATE INDEX import_importer ON import (importer);
ANALYZE;";

#[derive(Debug)]
pub struct Database(Mutex<Connection>);

fn shorten(text: &str, max: usize) -> &str {
    text.char_indices()
        .nth(max)
        .map_or(text, |(end, _)| &text[..end])
}

/// `None` for the project's own code
fn package(path: &str) -> Option<&str> {
    if is_standard_library(path) {
        return Some("(standard library)");
    }
    package_of(path)
}

pub fn query(run: &Run, sql: &str, paths: &Paths) -> Result<String, String> {
    run.database
        .get_or_init(|| Database::new(run, paths))
        .as_ref()
        .map_err(String::clone)?
        .query(sql)
}

impl Database {
    pub fn new(run: &Run, paths: &Paths) -> Result<Self, String> {
        Self::fill(run, paths).map_err(|e| format!("Couldn't load the trace. {e}"))
    }

    fn fill(run: &Run, paths: &Paths) -> Result<Self, String> {
        let slices = slices::build(&slices::read_trace(run)?)?;
        Self::load(run, &slices, paths).map_err(|e| e.to_string())
    }

    fn load(run: &Run, slices: &[slices::Slice], paths: &Paths) -> rusqlite::Result<Self> {
        let mut connection = Connection::open_in_memory()?;
        connection.execute_batch(SCHEMA)?;
        let transaction = connection.transaction()?;
        {
            let mut in_children = vec![0.0; slices.len()];
            for slice in slices {
                if let Some(parent) = slice.parent {
                    in_children[parent] += slice.ms();
                }
            }
            let beginning = slices.iter().map(|s| s.start).fold(f64::INFINITY, f64::min);
            let mut sources = SourceFiles::default();
            let mut insert = transaction.prepare(
                "INSERT INTO slice VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            )?;
            for (index, slice) in slices.iter().enumerate() {
                let event = serde_json::to_value(&slice.event).unwrap_or_default();
                let arguments = &event["args"];
                let id = |name: &str| arguments[name].as_i64();
                let place = slice.place(&mut sources);
                let line = place.as_ref().map(|(place, _)| place.line);
                insert.execute(params![
                    // from 1, like everything in SQLite
                    index + 1,
                    slice.parent.map(|parent| parent + 1),
                    slice.depth,
                    slice.event.name(),
                    slice.event.cat(),
                    (slice.start - beginning) / 1000.0,
                    slice.ms(),
                    (slice.ms() - in_children[index]).max(0.0),
                    place.as_ref().map(|(place, _)| paths.show(&place.path)),
                    line.filter(|line| *line > 0),
                    place.as_ref().and_then(|(_, end)| *end),
                    id("sourceId"),
                    id("targetId"),
                    id("typeId").or(id("id")),
                    (!arguments.is_null()).then(|| arguments.to_string()),
                ])?;
            }

            let mut insert = transaction
                .prepare("INSERT INTO type VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")?;
            let mut relate = transaction.prepare("INSERT INTO relation VALUES (?, ?, ?)")?;
            let length = |ids: &Option<Vec<usize>>| ids.as_ref().map(Vec::len);
            for t in run.types.iter().skip(1) {
                let location = t
                    .first_declaration
                    .as_ref()
                    .or(t.reference_location.as_ref())
                    .or(t.destructuring_pattern.as_ref());
                let name = t.symbol_name.clone();
                insert.execute(params![
                    t.id,
                    name.or_else(|| t.intrinsic_name.as_ref().map(ToString::to_string)),
                    kind_of(&t.flags),
                    t.display.as_deref().map(|text| shorten(text, MAX_DISPLAY)),
                    t.display.as_ref().map(String::len),
                    location.map(|location| paths.show(&location.path)),
                    location.map(|location| location.start.line),
                    location.map(|location| location.end.line),
                    location.and_then(|location| package(&location.path)),
                    length(&t.union_types),
                    length(&t.intersection_types),
                    length(&t.type_arguments),
                    length(&t.alias_type_arguments),
                ])?;
                for relation in t.get_relationships() {
                    let kind = serde_plain::to_string(&relation.kind).unwrap_or_default();
                    relate.execute(params![relation.source, relation.target, kind])?;
                }
            }

            let mut insert = transaction.prepare("INSERT INTO file VALUES (?, ?, ?)")?;
            for file in &run.insights.files {
                insert.execute(params![
                    paths.show(&file.path),
                    package(&file.path),
                    file.ms
                ])?;
            }

            let mut insert = transaction.prepare("INSERT INTO import VALUES (?, ?, ?, ?)")?;
            for file in run.file_graph().map_or(&[][..], FileGraph::files) {
                for reason in &file.reasons {
                    insert.execute(params![
                        reason.from.as_ref().map(|from| paths.show(from)),
                        paths.show(&file.path),
                        serde_plain::to_string(&reason.kind).unwrap_or_default(),
                        reason.text,
                    ])?;
                }
            }
        }
        transaction.commit()?;
        connection.execute_batch(INDEXES)?;

        // from here on it can only be read, and nothing outside of it can be reached
        connection.set_limit(Limit::SQLITE_LIMIT_LENGTH, 10_000_000)?;
        connection.authorizer(Some(|context: AuthContext<'_>| match context.action {
            AuthAction::Select | AuthAction::Read { .. } | AuthAction::Recursive => {
                Authorization::Allow
            }
            AuthAction::Function { function_name }
                if !function_name.eq_ignore_ascii_case("load_extension") =>
            {
                Authorization::Allow
            }
            AuthAction::Pragma {
                pragma_name: "table_info" | "table_xinfo" | "table_list",
                ..
            } => Authorization::Allow,
            _ => Authorization::Deny,
        }))?;
        Ok(Self(Mutex::new(connection)))
    }

    /// The rows as a table
    pub fn query(&self, sql: &str) -> Result<String, String> {
        self.query_until(sql, Instant::now() + TIMEOUT)
    }

    fn query_until(&self, sql: &str, deadline: Instant) -> Result<String, String> {
        // a query that went wrong doesn't break anything for the next one
        let mut connection = match self.0.lock() {
            Ok(connection) => connection,
            Err(poisoned) => poisoned.into_inner(),
        };
        connection
            .progress_handler(10_000, Some(move || Instant::now() >= deadline))
            .map_err(|e| e.to_string())?;
        select(&connection, sql).map_err(|e| {
            let hint = match e.sqlite_error_code() {
                Some(ErrorCode::OperationInterrupted) => {
                    return format!(
                        "The query took too long. It was stopped after {} seconds. Filter earlier, or join on ids: `relation.source_id`, `relation.target_id` and `slice.parent_id` have an index.",
                        TIMEOUT.as_secs()
                    );
                }
                Some(ErrorCode::AuthorizationForStatementDenied) => {
                    "Only `SELECT` works here.".to_string()
                }
                _ => format!("These are the tables:\n\n{SCHEMA}"),
            };
            format!("The query didn't work. {e}\n\n{hint}")
        })
    }
}

fn select(connection: &Connection, sql: &str) -> rusqlite::Result<String> {
    let mut statement = connection.prepare(sql)?;
    let names: Vec<String> = statement
        .column_names()
        .map(|name| name.replace('|', "\\|"))
        .collect();
    let mut out = format!(
        "| {} |\n|{}\n",
        names.join(" | "),
        "---|".repeat(names.len())
    );
    let mut rows = statement.query([])?;
    let mut shown = 0;
    while let Some(row) = rows.next()? {
        if shown == MAX_ROWS || out.len() > MAX_LENGTH {
            let _ = write!(
                out,
                "\nThere are more rows, these are the first {shown}. Add a `LIMIT` and an `OFFSET`, select fewer columns, or let the query count or group them."
            );
            return Ok(out);
        }
        out.push('|');
        for index in 0..names.len() {
            let value = match row.get_ref(index)? {
                ValueRef::Null => String::new(),
                ValueRef::Integer(n) => n.to_string(),
                ValueRef::Real(n) => ((n * 1000.0).round() / 1000.0).to_string(),
                ValueRef::Text(text) => {
                    let text = String::from_utf8_lossy(text);
                    let shortened = shorten(&text, MAX_VALUE);
                    let mut value = shortened.replace('|', "\\|").replace(['\n', '\r'], " ");
                    if shortened.len() < text.len() {
                        value.push('…');
                    }
                    value
                }
                ValueRef::Blob(bytes) => format!("({} bytes)", bytes.len()),
            };
            let _ = write!(out, " {value} |");
        }
        out.push('\n');
        shown += 1;
    }
    let _ = write!(
        out,
        "\n{} row{}",
        count(shown as u64),
        if shown == 1 { "" } else { "s" }
    );
    Ok(out)
}
