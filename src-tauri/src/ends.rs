//! The day on which the subscription of an account ends, as a person entered it in the window. The Hub does not know
//! it, and nobody is told: the days lie in a file of their own beside the settings. A version of this app that does not
//! know the file leaves it alone, where it would drop an unknown field of the settings.

use crate::file;
use chrono::{Datelike, Months, NaiveDate};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::io::ErrorKind;
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
struct End {
    end: NaiveDate,
    /// The day of the month as entered: after the 31st of January and the 28th of February comes the 31st of March.
    day: u32,
}

impl End {
    fn on(end: NaiveDate) -> Self {
        Self { end, day: end.day() }
    }

    fn month_later(self) -> Option<Self> {
        let first = self.end.with_day(1)?.checked_add_months(Months::new(1))?;
        let end = (1..=self.day).rev().find_map(|day| first.with_day(day))?;
        Some(Self { end, day: self.day })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Change {
    Set(NaiveDate),
    /// Paid for another month.
    Extend,
    Clear,
}

/// By `HubAccount::own_id`.
type Kept = BTreeMap<String, End>;
pub type Ends = BTreeMap<String, NaiveDate>;

fn load(path: &Path) -> Result<Kept, String> {
    match fs::read_to_string(path) {
        Ok(text) => serde_json::from_str(&text).map_err(|_| "err:ends:unreadable".to_string()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(Kept::new()),
        Err(_) => Err("err:ends:unreadable".to_string()),
    }
}

fn shown(kept: Kept) -> Ends {
    kept.into_iter().map(|(id, end)| (id, end.end)).collect()
}

pub fn read(path: &Path) -> Result<Ends, String> {
    load(path).map(shown)
}

/// Accounts that are gone keep their day, for the case that they come back. It goes a year after it has passed.
pub fn change(path: &Path, own_id: &str, change: Change, today: NaiveDate) -> Result<Ends, String> {
    let mut kept = load(path)?;
    match change {
        Change::Set(end) => {
            kept.insert(own_id.to_string(), End::on(end));
        }
        Change::Extend => {
            if let Some(end) = kept.get_mut(own_id) {
                *end = end.month_later().unwrap_or(*end);
            }
        }
        Change::Clear => {
            kept.remove(own_id);
        }
    }
    let oldest = today.checked_sub_months(Months::new(12)).unwrap_or(NaiveDate::MIN);
    kept.retain(|_, end| end.end >= oldest);
    let failed = |_| "err:ends:not_written".to_string();
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder).map_err(failed)?;
    }
    file::replace(path, &serde_json::to_string_pretty(&kept).unwrap_or_default()).map_err(failed)?;
    Ok(shown(kept))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn day(text: &str) -> NaiveDate {
        text.parse().unwrap()
    }

    /// A settings folder that does not exist yet, as on a new computer.
    struct Folder(PathBuf);
    impl Folder {
        fn new(name: &str) -> Self {
            Self(std::env::temp_dir().join(format!("opencodex-bar-ends-{}-{name}", std::process::id())))
        }
        fn file(&self) -> PathBuf {
            self.0.join("ends.json")
        }
        fn make(&self, id: &str, change: Change) -> Ends {
            super::change(&self.file(), id, change, day("2026-12-28")).unwrap()
        }
    }
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn a_day_is_kept_for_its_account_alone_until_it_is_cleared() {
        let at = Folder::new("kept");
        assert_eq!(read(&at.file()), Ok(Ends::new()));
        at.make("a", Change::Set(day("2027-01-27")));
        at.make("b", Change::Set(day("2027-01-05")));
        assert_eq!(read(&at.file()).unwrap(), Ends::from([("a".into(), day("2027-01-27")), ("b".into(), day("2027-01-05"))]));
        assert_eq!(at.make("a", Change::Clear), Ends::from([("b".into(), day("2027-01-05"))]));
        assert_eq!(at.make("c", Change::Extend).len(), 1, "an account without a day gets none");
    }

    #[test]
    fn a_month_more_ends_on_the_same_day_or_on_the_last_one_of_a_shorter_month() {
        let at = Folder::new("month");
        at.make("a", Change::Set(day("2027-12-31")));
        let ends: Vec<String> = (0..4).map(|_| at.make("a", Change::Extend)["a"].to_string()).collect();
        assert_eq!(ends, ["2028-01-31", "2028-02-29", "2028-03-31", "2028-04-30"]);
    }

    #[test]
    fn a_day_long_past_goes_and_a_recent_one_stays() {
        let at = Folder::new("past");
        at.make("gone", Change::Set(day("2026-01-10")));
        fs::write(at.file(), fs::read_to_string(at.file()).unwrap().replace("2026-01-10", "2025-12-27")).unwrap();
        let ends = at.make("late", Change::Set(day("2026-01-10")));
        assert_eq!(ends.into_keys().collect::<Vec<_>>(), ["late"]);
    }

    #[test]
    fn a_file_that_cannot_be_read_is_not_written_over() {
        let at = Folder::new("broken");
        at.make("a", Change::Set(day("2027-01-27")));
        fs::write(at.file(), "{ broken").unwrap();
        assert_eq!(change(&at.file(), "a", Change::Extend, day("2026-12-28")), Err("err:ends:unreadable".into()));
        assert_eq!(fs::read_to_string(at.file()).unwrap(), "{ broken");
    }

    #[cfg(unix)]
    #[test]
    fn only_this_person_can_read_the_file() {
        use std::os::unix::fs::PermissionsExt;
        let at = Folder::new("mode");
        at.make("a", Change::Set(day("2027-01-27")));
        assert_eq!(fs::metadata(at.file()).unwrap().permissions().mode() & 0o777, 0o600);
    }
}
