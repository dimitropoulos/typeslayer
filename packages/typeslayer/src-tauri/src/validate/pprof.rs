//! TypeScript 7+ (the native compiler) isn't a Node.js program, so there's no V8 to make a `.cpuprofile`. What it has
//! instead is `--pprofDir`, which writes a CPU profile in Go's format: https://github.com/google/pprof/blob/main/proto/profile.proto
//!
//! This converts that to a `.cpuprofile`, so that everything that works with those doesn't have to know the difference.

use flate2::read::MultiGzDecoder;
use serde_json::{Value, json};
use std::{
    collections::{BTreeMap, HashMap},
    fs,
    io::Read,
    path::{Path, PathBuf},
};

/// The profiler puts the process id in front of this
const CPU_PROFILE_SUFFIX: &str = "-cpuprofile.pb.gz";

pub fn find_cpu_pprof(dir: &Path) -> Result<PathBuf, String> {
    fs::read_dir(dir)
        .map_err(|e| format!("Could not read dir {dir:?}: {e}"))?
        .flatten()
        .map(|entry| entry.path())
        .find(|path| path.to_string_lossy().ends_with(CPU_PROFILE_SUFFIX))
        .ok_or_else(|| format!("There's no *{CPU_PROFILE_SUFFIX} in {dir:?}"))
}

enum Field<'a> {
    Varint(u64),
    Bytes(&'a [u8]),
}

/// Reads the fields of a protobuf message
struct Message<'a>(&'a [u8]);

impl<'a> Message<'a> {
    fn varint(&mut self) -> Result<u64, String> {
        let mut value = 0u64;
        for shift in (0..64).step_by(7) {
            let (byte, rest) = self.0.split_first().ok_or("unexpected end of data")?;
            self.0 = rest;
            value |= u64::from(byte & 0x7f) << shift;
            if byte & 0x80 == 0 {
                return Ok(value);
            }
        }
        Err("malformed number".to_string())
    }

    fn bytes(&mut self, len: u64) -> Result<&'a [u8], String> {
        let (bytes, rest) = usize::try_from(len)
            .ok()
            .and_then(|len| self.0.split_at_checked(len))
            .ok_or("unexpected end of data")?;
        self.0 = rest;
        Ok(bytes)
    }

    fn next_field(&mut self) -> Result<Option<(u64, Field<'a>)>, String> {
        while !self.0.is_empty() {
            let tag = self.varint()?;
            let field = match tag & 7 {
                0 => Field::Varint(self.varint()?),
                2 => {
                    let len = self.varint()?;
                    Field::Bytes(self.bytes(len)?)
                }
                // fixed size numbers, which profiles don't have
                1 => {
                    self.bytes(8)?;
                    continue;
                }
                5 => {
                    self.bytes(4)?;
                    continue;
                }
                wire_type => return Err(format!("unsupported wire type {wire_type}")),
            };
            return Ok(Some((tag >> 3, field)));
        }
        Ok(None)
    }
}

/// A repeated number is either one field with all of them, or a field for each.
fn push_numbers(numbers: &mut Vec<u64>, field: Field) -> Result<(), String> {
    match field {
        Field::Varint(number) => numbers.push(number),
        Field::Bytes(bytes) => {
            let mut packed = Message(bytes);
            while !packed.0.is_empty() {
                numbers.push(packed.varint()?);
            }
        }
    }
    Ok(())
}

#[derive(Default)]
struct Function {
    name: usize,
    filename: usize,
    start_line: u64,
}

#[derive(Default)]
struct Profile<'a> {
    /// indices into `strings`, of the type and unit of each of the values in a sample
    value_types: Vec<(usize, usize)>,
    /// location ids, starting at the innermost, and values
    samples: Vec<(Vec<u64>, Vec<u64>)>,
    /// by location id, function ids, starting at the innermost. More than one if they've been inlined.
    locations: HashMap<u64, Vec<u64>>,
    functions: HashMap<u64, Function>,
    strings: Vec<&'a [u8]>,
    time_nanos: u64,
}

impl<'a> Profile<'a> {
    fn parse(data: &'a [u8]) -> Result<Self, String> {
        let mut profile = Profile::default();
        let mut message = Message(data);
        while let Some(field) = message.next_field()? {
            match field {
                (1, Field::Bytes(bytes)) => {
                    let mut value_type = (0, 0);
                    let mut message = Message(bytes);
                    while let Some(field) = message.next_field()? {
                        match field {
                            (1, Field::Varint(index)) => value_type.0 = index as usize,
                            (2, Field::Varint(index)) => value_type.1 = index as usize,
                            _ => {}
                        }
                    }
                    profile.value_types.push(value_type);
                }
                (2, Field::Bytes(bytes)) => {
                    let mut location_ids = Vec::new();
                    let mut values = Vec::new();
                    let mut message = Message(bytes);
                    while let Some((number, field)) = message.next_field()? {
                        match number {
                            1 => push_numbers(&mut location_ids, field)?,
                            2 => push_numbers(&mut values, field)?,
                            _ => {}
                        }
                    }
                    profile.samples.push((location_ids, values));
                }
                (4, Field::Bytes(bytes)) => {
                    let mut id = 0;
                    let mut function_ids = Vec::new();
                    let mut message = Message(bytes);
                    while let Some(field) = message.next_field()? {
                        match field {
                            (1, Field::Varint(value)) => id = value,
                            (4, Field::Bytes(line)) => {
                                let mut message = Message(line);
                                while let Some(field) = message.next_field()? {
                                    if let (1, Field::Varint(value)) = field {
                                        function_ids.push(value);
                                    }
                                }
                            }
                            _ => {}
                        }
                    }
                    profile.locations.insert(id, function_ids);
                }
                (5, Field::Bytes(bytes)) => {
                    let mut id = 0;
                    let mut function = Function::default();
                    let mut message = Message(bytes);
                    while let Some(field) = message.next_field()? {
                        match field {
                            (1, Field::Varint(value)) => id = value,
                            (2, Field::Varint(value)) => function.name = value as usize,
                            (4, Field::Varint(value)) => function.filename = value as usize,
                            (5, Field::Varint(value)) => function.start_line = value,
                            _ => {}
                        }
                    }
                    profile.functions.insert(id, function);
                }
                (6, Field::Bytes(bytes)) => profile.strings.push(bytes),
                (9, Field::Varint(value)) => profile.time_nanos = value,
                _ => {}
            }
        }
        Ok(profile)
    }

    fn string(&self, index: usize) -> String {
        self.strings
            .get(index)
            .map(|bytes| String::from_utf8_lossy(bytes).into_owned())
            .unwrap_or_default()
    }

    /// Which of the values in a sample is the CPU time, in nanoseconds
    fn cpu_time_index(&self) -> Result<usize, String> {
        self.value_types
            .iter()
            .position(|(kind, unit)| {
                self.string(*kind) == "cpu" && self.string(*unit) == "nanoseconds"
            })
            .ok_or_else(|| "it doesn't have CPU times".to_string())
    }
}

#[derive(Default)]
struct Node {
    /// how many samples had this as the innermost function
    hits: u64,
    self_nanos: u64,
    /// by function id
    children: BTreeMap<u64, usize>,
}

const ROOT: usize = 0;

/// Convert a (gzipped) pprof CPU profile to the JSON of a `.cpuprofile`.
///
/// A pprof profile adds up the samples that have the same stack, over all threads, and doesn't have when they were
/// taken. So the result has the right functions and durations, but the order isn't the order in which things
/// happened, and in total it's CPU time, which is more than the time that has passed if there were several threads.
pub fn pprof_to_cpuprofile(gzipped: &[u8]) -> Result<String, String> {
    let mut data = Vec::new();
    MultiGzDecoder::new(gzipped)
        .read_to_end(&mut data)
        .map_err(|e| format!("Failed to decompress the CPU profile: {e}"))?;
    let invalid = |e: String| format!("Failed to read the CPU profile: {e}");
    let profile = Profile::parse(&data).map_err(invalid)?;
    let cpu_time_index = profile.cpu_time_index().map_err(invalid)?;

    let mut nodes = vec![Node::default()];
    let mut function_of_node: Vec<Option<&Function>> = vec![None];
    for (location_ids, values) in &profile.samples {
        let mut current = ROOT;
        for location_id in location_ids.iter().rev() {
            let function_ids = profile.locations.get(location_id);
            for function_id in function_ids.into_iter().flatten().rev() {
                let next_index = nodes.len();
                let child = *nodes[current]
                    .children
                    .entry(*function_id)
                    .or_insert(next_index);
                if child == next_index {
                    nodes.push(Node::default());
                    function_of_node.push(profile.functions.get(function_id));
                }
                current = child;
            }
        }
        nodes[current].hits += 1;
        nodes[current].self_nanos += values.get(cpu_time_index).copied().unwrap_or_default();
    }

    // Walk the tree, so that everything with a common caller is next to each other.
    let mut samples: Vec<usize> = Vec::new();
    // how long it took from the previous sample to this one
    let mut time_deltas: Vec<u64> = vec![0];
    let mut remaining = vec![ROOT];
    while let Some(index) = remaining.pop() {
        let node = &nodes[index];
        if node.self_nanos > 0 {
            samples.push(index + 1);
            time_deltas.push(node.self_nanos / 1000);
        }
        remaining.extend(node.children.values().rev());
    }
    // a sample lasts until the next one, so the last one needs something after it
    samples.push(ROOT + 1);

    let start_time = profile.time_nanos / 1000;
    let end_time = start_time + time_deltas.iter().sum::<u64>();

    let nodes: Vec<Value> = nodes
        .iter()
        .zip(function_of_node)
        .enumerate()
        .map(|(index, (node, function))| {
            let (name, url, line) = match function {
                _ if index == ROOT => ("(root)".to_string(), String::new(), -1),
                Some(function) => (
                    profile.string(function.name),
                    profile.string(function.filename),
                    function.start_line as i64 - 1,
                ),
                None => ("(unknown)".to_string(), String::new(), -1),
            };
            json!({
                "id": index + 1,
                "callFrame": {
                    "functionName": name,
                    "scriptId": "0",
                    "url": url,
                    "lineNumber": line,
                    "columnNumber": -1,
                },
                "hitCount": node.hits,
                "children": node.children.values().map(|child| child + 1).collect::<Vec<_>>(),
            })
        })
        .collect();

    Ok(json!({
        "nodes": nodes,
        "startTime": start_time,
        "endTime": end_time,
        "samples": samples,
        "timeDeltas": time_deltas,
    })
    .to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::{Compression, write::GzEncoder};
    use std::io::Write;

    fn varint(mut value: u64) -> Vec<u8> {
        let mut bytes = Vec::new();
        while value >= 0x80 {
            bytes.push(value as u8 | 0x80);
            value >>= 7;
        }
        bytes.push(value as u8);
        bytes
    }

    fn number(field: u64, value: u64) -> Vec<u8> {
        [varint(field << 3), varint(value)].concat()
    }

    fn bytes(field: u64, value: &[u8]) -> Vec<u8> {
        [
            varint(field << 3 | 2),
            varint(value.len() as u64),
            value.to_vec(),
        ]
        .concat()
    }

    fn sample(location_ids: &[u64], count: u64, nanos: u64) -> Vec<u8> {
        let packed: Vec<u8> = location_ids.iter().flat_map(|id| varint(*id)).collect();
        // one packed and the other not, because both are allowed
        bytes(
            2,
            &[bytes(1, &packed), number(2, count), number(2, nanos)].concat(),
        )
    }

    fn location(id: u64, function_ids: &[u64]) -> Vec<u8> {
        let lines: Vec<u8> = function_ids
            .iter()
            .flat_map(|id| bytes(4, &[number(1, *id), number(2, 7)].concat()))
            .collect();
        bytes(4, &[number(1, id), lines].concat())
    }

    fn function(id: u64, name: u64) -> Vec<u8> {
        bytes(
            5,
            &[number(1, id), number(2, name), number(4, 9), number(5, 300)].concat(),
        )
    }

    fn gzip(data: &[u8]) -> Vec<u8> {
        let mut encoder = GzEncoder::new(Vec::new(), Compression::fast());
        encoder.write_all(data).unwrap();
        encoder.finish().unwrap()
    }

    fn strings(strings: &[&str]) -> Vec<u8> {
        strings
            .iter()
            .flat_map(|string| bytes(6, string.as_bytes()))
            .collect()
    }

    #[test]
    fn converts_stacks_to_a_tree() {
        let profile = [
            bytes(1, &[number(1, 1), number(2, 2)].concat()),
            bytes(1, &[number(1, 3), number(2, 4)].concat()),
            // main > check > relate (inlined into check)
            sample(&[2, 1], 2, 20_000_000),
            // main > check
            sample(&[3, 1], 1, 10_000_000),
            // main > emit
            sample(&[4, 1], 1, 5_000_000),
            // the same stack again
            sample(&[3, 1], 1, 10_000_000),
            location(1, &[1]),
            location(2, &[3, 2]),
            location(3, &[2]),
            location(4, &[4]),
            function(1, 5),
            function(2, 6),
            function(3, 7),
            function(4, 8),
            strings(&[
                "",
                "samples",
                "count",
                "cpu",
                "nanoseconds",
                "main",
                "check",
                "relate",
                "emit",
                "checker.go",
            ]),
            number(9, 1_000_000),
        ]
        .concat();

        let converted: Value =
            serde_json::from_str(&pprof_to_cpuprofile(&gzip(&profile)).unwrap()).unwrap();

        let nodes = converted["nodes"].as_array().unwrap();
        let name_of = |id: &Value| {
            let node = nodes.iter().find(|node| node["id"] == *id).unwrap();
            node["callFrame"]["functionName"].as_str().unwrap()
        };
        let children: Vec<_> = nodes
            .iter()
            .map(|node| {
                let children = node["children"].as_array().unwrap();
                (
                    name_of(&node["id"]),
                    node["hitCount"].as_u64().unwrap(),
                    children.iter().map(name_of).collect::<Vec<_>>(),
                )
            })
            .collect();
        assert_eq!(
            children,
            vec![
                ("(root)", 0, vec!["main"]),
                ("main", 0, vec!["check", "emit"]),
                ("check", 2, vec!["relate"]),
                ("relate", 1, vec![]),
                ("emit", 1, vec![]),
            ]
        );
        assert_eq!(nodes[1]["callFrame"]["url"], "checker.go");
        assert_eq!(nodes[1]["callFrame"]["lineNumber"], 299);

        // each sample lasts until the next one
        let samples = converted["samples"].as_array().unwrap();
        let time_deltas = converted["timeDeltas"].as_array().unwrap();
        assert_eq!(samples.len(), time_deltas.len());
        let durations: Vec<_> = samples
            .iter()
            .zip(time_deltas.iter().skip(1))
            .map(|(id, delta)| (name_of(id), delta.as_u64().unwrap()))
            .collect();
        assert_eq!(
            durations,
            vec![("check", 20_000), ("relate", 20_000), ("emit", 5_000)]
        );
        assert_eq!(converted["startTime"], 1_000);
        assert_eq!(converted["endTime"], 46_000);
    }

    #[test]
    fn rejects_other_data() {
        let error = pprof_to_cpuprofile(b"{}").unwrap_err();
        assert!(error.contains("decompress"), "{error}");

        let error = pprof_to_cpuprofile(&gzip(&[0x12, 0xff, 0x01])).unwrap_err();
        assert!(error.contains("unexpected end of data"), "{error}");

        // a memory profile
        let memory = [
            bytes(1, &[number(1, 1), number(2, 2)].concat()),
            strings(&["", "inuse_space", "bytes"]),
        ]
        .concat();
        let error = pprof_to_cpuprofile(&gzip(&memory)).unwrap_err();
        assert!(error.contains("CPU times"), "{error}");
    }
}
