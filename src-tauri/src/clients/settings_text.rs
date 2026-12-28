//! Reads and writes single text values in the settings of Claude Code (JSON) and Codex (TOML), and leaves every other
//! byte of the file as it is. A file that cannot be changed that way is refused.

use super::Values;
use serde::de::{Deserialize, Deserializer, MapAccess, Visitor};
use serde_json::value::RawValue;
use serde_json::Value;
use std::ops::Range;

const REFUSED: &str = "err:client:unreadable";

fn refused<T>(_: T) -> String {
    REFUSED.to_string()
}

/// The entries of one JSON object as they stand in the text.
struct Raw<'a>(Vec<(String, &'a RawValue)>);

impl<'de> Deserialize<'de> for Raw<'de> {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct Entries;
        impl<'de> Visitor<'de> for Entries {
            type Value = Raw<'de>;
            fn expecting(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
                f.write_str("an object")
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                let mut found = Vec::new();
                while let Some(entry) = map.next_entry()? {
                    found.push(entry);
                }
                Ok(Raw(found))
            }
        }
        deserializer.deserialize_map(Entries)
    }
}

struct Entry {
    key: String,
    /// Where the key begins.
    from: usize,
    value: Range<usize>,
}

/// The entries of the object at `at`. A key that stands twice would make a change ambiguous.
fn entries(text: &str, at: Range<usize>) -> Result<Vec<Entry>, String> {
    let Raw(found) = serde_json::from_str(&text[at.clone()]).map_err(refused)?;
    let mut end = at.start;
    let mut out: Vec<Entry> = Vec::new();
    for (key, raw) in found {
        if out.iter().any(|e| e.key == key) {
            return Err(REFUSED.into());
        }
        let start = raw.get().as_ptr() as usize - text.as_ptr() as usize;
        let from = end + text[end..].find('"').ok_or(REFUSED)?;
        end = start + raw.get().len();
        out.push(Entry { key, from, value: start..end });
    }
    Ok(out)
}

/// The white space before a key: a line break and its indentation, or nothing in a compact file.
fn lead(text: &str, from: usize) -> &str {
    &text[text[..from].trim_end().len()..from]
}

/// Sets `key` of the object at `at` to `raw`, or takes it out.
fn edit(text: &str, at: Range<usize>, key: &str, raw: Option<&str>) -> Result<String, String> {
    let all = entries(text, at.clone())?;
    let found = all.iter().position(|e| e.key == key);
    let (span, new) = match (found, raw) {
        (None, None) => return Ok(text.to_string()),
        (Some(i), Some(raw)) => (all[i].value.clone(), raw.to_string()),
        (None, Some(raw)) => match all.last() {
            Some(last) => (last.value.end..last.value.end, format!(",{}{}: {raw}", lead(text, last.from), quoted(key))),
            None => {
                let inside = at.start + text[at].find('{').ok_or(REFUSED)? + 1;
                (inside..inside, format!("{}: {raw}", quoted(key)))
            }
        },
        (Some(i), None) if i + 1 < all.len() => (all[i].from..all[i + 1].from, String::new()),
        (Some(0), None) => (all[0].from..all[0].value.end, String::new()),
        (Some(i), None) => (all[i - 1].value.end..all[i].value.end, String::new()),
    };
    Ok([&text[..span.start], &new, &text[span.end..]].concat())
}

fn quoted(text: &str) -> String {
    Value::from(text).to_string()
}

fn put(text: &str, path: &str, value: Option<&str>) -> Result<String, String> {
    let raw = value.map(quoted);
    let Some((object, key)) = path.split_once('.') else {
        return edit(text, 0..text.len(), path, raw.as_deref());
    };
    let root = entries(text, 0..text.len())?;
    let Some(outer) = root.iter().find(|e| e.key == object) else {
        let Some(raw) = raw else { return Ok(text.to_string()) };
        let around = root.last().map_or("", |e| lead(text, e.from));
        let inside = format!("{around}{}", around.trim_start_matches(['\r', '\n']));
        let new = format!("{{{inside}{}: {raw}{around}}}", quoted(key));
        return edit(text, 0..text.len(), object, Some(&new));
    };
    let changed = edit(text, outer.value.clone(), key, raw.as_deref())?;
    let emptied = entries(&changed, 0..changed.len())?.iter().any(|e| {
        e.key == object && raw.is_none() && entries(&changed, e.value.clone()).is_ok_and(|inner| inner.is_empty())
    });
    if emptied { edit(&changed, 0..changed.len(), object, None) } else { Ok(changed) }
}

fn json(text: &str) -> &str {
    if text.trim().is_empty() { "{}\n" } else { text }
}

pub fn read_json(text: &str, paths: &[&str]) -> Result<Values, String> {
    let text = json(text);
    entries(text, 0..text.len())?;
    let all: Value = serde_json::from_str(text).map_err(refused)?;
    let read = |path: &&str| {
        let value = path.split('.').try_fold(&all, |at, key| at.get(key));
        match value {
            None | Some(Value::Null) => Ok((path.to_string(), None)),
            Some(Value::String(s)) => Ok((path.to_string(), Some(s.clone()))),
            Some(_) => Err(REFUSED.to_string()),
        }
    };
    paths.iter().map(read).collect()
}

pub fn write_json(text: &str, values: &Values) -> Result<String, String> {
    let text = json(text);
    let mut changed = text.to_string();
    for (path, value) in values {
        changed = put(&changed, path, value.as_deref())?;
    }
    let paths: Vec<&str> = values.keys().map(String::as_str).collect();
    let rest = |text: &str| -> Result<Value, String> {
        let mut text = text.to_string();
        for path in &paths {
            text = put(&text, path, None)?;
        }
        serde_json::from_str(&text).map_err(refused)
    };
    let same = read_json(&changed, &paths)? == *values && rest(&changed)? == rest(text)?;
    if same { Ok(changed) } else { Err(REFUSED.into()) }
}

fn table(text: &str) -> Result<toml::Table, String> {
    text.parse().map_err(refused)
}

pub fn read_toml(text: &str, keys: &[&str]) -> Result<Values, String> {
    let all = table(text)?;
    let read = |key: &&str| match all.get(*key) {
        None => Ok((key.to_string(), None)),
        Some(toml::Value::String(s)) => Ok((key.to_string(), Some(s.clone()))),
        Some(_) => Err(REFUSED.to_string()),
    };
    keys.iter().map(read).collect()
}

/// Codex's keys of the root stand each on one line before the first table; anything else is refused by the check at the end.
pub fn write_toml(text: &str, values: &Values) -> Result<String, String> {
    let ending = if text.contains("\r\n") { "\r\n" } else { "\n" };
    let mut lines: Vec<String> = text.split_inclusive('\n').map(str::to_string).collect();
    for (key, value) in values {
        let sets = |line: &String| line.trim_start().strip_prefix(key.as_str()).is_some_and(|rest| rest.trim_start().starts_with('='));
        let root = lines.iter().position(|l| l.trim_start().starts_with('[')).unwrap_or(lines.len());
        let at = lines[..root].iter().position(sets);
        let new = value.as_ref().map(|v| format!("{key} = {}", quoted(v)));
        match (at, new) {
            // A comment behind the value would be lost with the line.
            (Some(i), _) if lines[i].contains('#') => return Err(REFUSED.into()),
            (Some(i), Some(new)) => lines[i] = new + if lines[i].ends_with('\n') { ending } else { "" },
            (Some(i), None) => drop(lines.remove(i)),
            (None, Some(new)) => lines.insert(0, new + ending),
            (None, None) => {}
        }
    }
    let changed = lines.concat();
    let keys: Vec<&str> = values.keys().map(String::as_str).collect();
    let rest = |text: &str| -> Result<toml::Table, String> {
        let mut all = table(text)?;
        all.retain(|key, _| !values.contains_key(key));
        Ok(all)
    };
    let same = read_toml(&changed, &keys)? == *values && rest(&changed)? == rest(text)?;
    if same { Ok(changed) } else { Err(REFUSED.into()) }
}
