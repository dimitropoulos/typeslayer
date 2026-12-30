use std::io::{self, Read};

/// Goes through a JSON array without keeping all of it in memory. Traces and types can be hundreds of megabytes.
///
/// It only finds out where the items are, the caller parses them. An item has to be an object, which they are in the files
/// of the compiler.
pub struct JsonArray<R> {
    reader: R,
    buffer: Vec<u8>,
    /// what's between these in the buffer isn't used yet
    start: usize,
    end: usize,
    /// where the buffer starts in the file
    offset: u64,
    is_open: bool,
    is_done: bool,
}

#[derive(Debug, PartialEq)]
pub enum Item<'a> {
    /// with where it starts in the file
    Object(u64, &'a [u8]),
    /// The end of the array
    End,
    /// The file stops before the array does, like when the compiler was killed or ran out of memory
    CutOff,
}

const CHUNK: usize = 256 * 1024;

impl<R: Read> JsonArray<R> {
    pub fn new(reader: R) -> Self {
        Self {
            reader,
            buffer: vec![0; CHUNK],
            start: 0,
            end: 0,
            offset: 0,
            is_open: false,
            is_done: false,
        }
    }

    /// Reads more, and keeps what isn't used yet. `false` at the end of the file.
    fn fill(&mut self) -> io::Result<bool> {
        if self.start > 0 {
            self.buffer.copy_within(self.start..self.end, 0);
            self.offset += self.start as u64;
            self.end -= self.start;
            self.start = 0;
        }
        if self.end == self.buffer.len() {
            self.buffer.resize(self.buffer.len() * 2, 0);
        }
        loop {
            match self.reader.read(&mut self.buffer[self.end..]) {
                Ok(length) => {
                    self.end += length;
                    return Ok(length > 0);
                }
                Err(e) if e.kind() == io::ErrorKind::Interrupted => {}
                Err(e) => return Err(e),
            }
        }
    }

    pub fn next_item(&mut self) -> Result<Item<'_>, String> {
        let failed = |e: io::Error| format!("could not be read: {e}");
        if self.is_done {
            return Ok(Item::End);
        }

        // what's between the items
        loop {
            while self.start < self.end {
                match self.buffer[self.start] {
                    b' ' | b'\n' | b'\r' | b'\t' => {}
                    b'[' if !self.is_open => self.is_open = true,
                    b',' if self.is_open => {}
                    b']' if self.is_open => {
                        self.is_done = true;
                        return Ok(Item::End);
                    }
                    b'{' if self.is_open => break,
                    byte => {
                        let at = self.offset + self.start as u64;
                        let expected = if self.is_open {
                            "an object"
                        } else {
                            "an array"
                        };
                        return Err(format!(
                            "has {:?} at position {at}, and not {expected}",
                            byte as char
                        ));
                    }
                }
                self.start += 1;
            }
            if self.start < self.end {
                break;
            }
            if !self.fill().map_err(failed)? {
                self.is_done = true;
                return Ok(Item::CutOff);
            }
        }

        let mut length = 0;
        let mut depth = 0;
        let mut in_string = false;
        loop {
            while self.start + length < self.end {
                let byte = self.buffer[self.start + length];
                length += 1;
                if in_string {
                    match byte {
                        // whatever is next, it doesn't end the string
                        b'\\' => length += 1,
                        b'"' => in_string = false,
                        _ => {}
                    }
                    continue;
                }
                match byte {
                    b'"' => in_string = true,
                    b'{' | b'[' => depth += 1,
                    b'}' | b']' => depth -= 1,
                    _ => {}
                }
                if depth == 0 {
                    let start = self.start;
                    self.start += length;
                    return Ok(Item::Object(
                        self.offset + start as u64,
                        &self.buffer[start..start + length],
                    ));
                }
            }
            if !self.fill().map_err(failed)? {
                self.is_done = true;
                return Ok(Item::CutOff);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Gives a few bytes at a time
    struct Slow<'a>(&'a [u8]);

    impl Read for Slow<'_> {
        fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
            let length = self.0.len().min(buffer.len()).min(3);
            buffer[..length].copy_from_slice(&self.0[..length]);
            self.0 = &self.0[length..];
            Ok(length)
        }
    }

    /// The items, and whether it's all of them
    fn read(json: &str) -> Result<(Vec<String>, bool), String> {
        let mut array = JsonArray::new(Slow(json.as_bytes()));
        let mut items = vec![];
        loop {
            match array.next_item()? {
                Item::Object(offset, item) => {
                    let item = String::from_utf8(item.to_vec()).unwrap();
                    assert!(json[offset as usize..].starts_with(&item));
                    items.push(item);
                }
                Item::End => return Ok((items, true)),
                Item::CutOff => return Ok((items, false)),
            }
        }
    }

    #[test]
    fn finds_the_items() {
        let tricky = r#"{"a":"}]\"\\","b":[{},{"c":"é\\\""}]}"#;
        for (json, count) in [
            ("[]".to_string(), 0),
            (" [\n] \n".to_string(), 0),
            (format!("[{tricky}]"), 1),
            (format!("[{tricky},\n{tricky}\n]\n"), 2),
            (format!("[\n  {tricky} ,\r\n  {tricky}, {tricky}]"), 3),
        ] {
            assert_eq!(
                read(&json).unwrap(),
                (vec![tricky.to_string(); count], true)
            );
        }
    }

    #[test]
    fn stops_where_the_file_was_cut_off() {
        let json = r#"[{"a":"\"b"},{"a":{"c":1}}]"#;
        for length in 0..json.len() {
            let (items, is_complete) = read(&json[..length]).unwrap();
            assert!(!is_complete);
            let expected = usize::from(length >= 12) + usize::from(length >= 26);
            assert_eq!(items.len(), expected, "{length}");
        }
    }

    #[test]
    fn rejects_what_is_not_an_array_of_objects() {
        for json in ["{}", "[1]", "null", "[{}] x"] {
            assert_eq!(read(json).is_err(), json != "[{}] x", "{json}");
        }
    }

    #[test]
    fn handles_items_that_are_larger_than_the_buffer() {
        let large = format!(r#"{{"a":"{}"}}"#, "x".repeat(3 * CHUNK));
        let json = format!("[{large},{large}]");
        let mut array = JsonArray::new(json.as_bytes());
        for offset in [1, large.len() as u64 + 2] {
            assert_eq!(
                array.next_item().unwrap(),
                Item::Object(offset, large.as_bytes())
            );
        }
        assert_eq!(array.next_item().unwrap(), Item::End);
    }
}
