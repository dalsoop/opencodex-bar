//! The day that a person entered in the window for the subscription of an account: the day it was paid, from which the
//! next payment follows month after month, or the day on which it ends. The Hub does not know either, and nobody is
//! told: the days lie in a file of their own beside the settings. A version of this app that does not know the file
//! leaves it alone, where it would drop an unknown field of the settings.

use crate::file;
use chrono::{Datelike, Months, NaiveDate};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::io::ErrorKind;
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
struct Kept {
    /// Of a paid plan the first payment after `paid`: 0.2.15 to 0.2.19 know no `paid`, need the other two and show an end.
    end: NaiveDate,
    day: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    paid: Option<NaiveDate>,
}

/// The first payment after `paid` that is not over on `today`: on the same day of a month, or on the last one of a shorter month.
fn next_payment(paid: NaiveDate, today: NaiveDate) -> Option<NaiveDate> {
    (1..).map_while(|months| paid.checked_add_months(Months::new(months))).find(|day| *day >= today)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase", tag = "kind")]
pub enum PlanDate {
    Payment { paid: NaiveDate, next: NaiveDate },
    End { end: NaiveDate },
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Change {
    /// The day of the payment.
    Payment(NaiveDate),
    End(NaiveDate),
    Clear,
}

/// By `HubAccount::own_id`.
type File = BTreeMap<String, Kept>;
pub type PlanDates = BTreeMap<String, PlanDate>;

fn load(path: &Path) -> Result<File, String> {
    match fs::read_to_string(path) {
        Ok(text) => serde_json::from_str(&text).map_err(|_| "err:plan_dates:unreadable".to_string()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(File::new()),
        Err(_) => Err("err:plan_dates:unreadable".to_string()),
    }
}

fn shown(kept: File, today: NaiveDate) -> PlanDates {
    let date = |kept: Kept| match kept.paid {
        Some(paid) => next_payment(paid, today).map(|next| PlanDate::Payment { paid, next }),
        None => Some(PlanDate::End { end: kept.end }),
    };
    kept.into_iter().filter_map(|(id, kept)| Some((id, date(kept)?))).collect()
}

pub fn read(path: &Path, today: NaiveDate) -> Result<PlanDates, String> {
    load(path).map(|kept| shown(kept, today))
}

/// Accounts that are gone keep their day, for the case that they come back. An end goes a year after it has passed.
pub fn change(path: &Path, own_id: &str, change: Change, today: NaiveDate) -> Result<PlanDates, String> {
    let failed = || "err:plan_dates:not_written".to_string();
    let mut kept = load(path)?;
    let entered = match change {
        Change::Payment(paid) => Some(Kept { end: next_payment(paid, paid).ok_or_else(failed)?, day: paid.day(), paid: Some(paid) }),
        Change::End(end) => Some(Kept { end, day: end.day(), paid: None }),
        Change::Clear => None,
    };
    match entered {
        Some(date) => kept.insert(own_id.to_string(), date),
        None => kept.remove(own_id),
    };
    let oldest = today.checked_sub_months(Months::new(12)).unwrap_or(NaiveDate::MIN);
    kept.retain(|_, date| date.paid.is_some() || date.end >= oldest);
    if let Some(folder) = path.parent() {
        fs::create_dir_all(folder).map_err(|_| failed())?;
    }
    file::replace(path, &serde_json::to_string_pretty(&kept).unwrap_or_default()).map_err(|_| failed())?;
    Ok(shown(kept, today))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn day(text: &str) -> NaiveDate {
        text.parse().unwrap()
    }

    fn payment(paid: &str, next: &str) -> PlanDate {
        PlanDate::Payment { paid: day(paid), next: day(next) }
    }

    fn end(end: &str) -> PlanDate {
        PlanDate::End { end: day(end) }
    }

    /// A settings folder that does not exist yet, as on a new computer.
    struct Folder(PathBuf);
    impl Folder {
        fn new(name: &str) -> Self {
            Self(std::env::temp_dir().join(format!("opencodex-bar-plan-dates-{}-{name}", std::process::id())))
        }
        fn file(&self) -> PathBuf {
            self.0.join("ends.json")
        }
        fn make(&self, id: &str, change: Change) -> PlanDates {
            super::change(&self.file(), id, change, day("2026-12-28")).unwrap()
        }
        fn written(&self) -> serde_json::Value {
            serde_json::from_str(&fs::read_to_string(self.file()).unwrap()).unwrap()
        }
    }
    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn an_account_has_one_day_of_one_kind_until_it_is_cleared() {
        let at = Folder::new("kept");
        assert_eq!(read(&at.file(), day("2026-12-28")), Ok(PlanDates::new()));
        at.make("a", Change::Payment(day("2026-12-28")));
        at.make("b", Change::End(day("2027-01-05")));
        let both = PlanDates::from([("a".into(), payment("2026-12-28", "2027-01-28")), ("b".into(), end("2027-01-05"))]);
        assert_eq!(read(&at.file(), day("2026-12-28")), Ok(both));
        assert_eq!(at.make("a", Change::End(day("2027-01-28")))["a"], end("2027-01-28"));
        assert_eq!(at.make("a", Change::Payment(day("2026-12-01")))["a"], payment("2026-12-01", "2027-01-01"));
        assert_eq!(at.make("a", Change::Clear), PlanDates::from([("b".into(), end("2027-01-05"))]));
    }

    #[test]
    fn the_window_and_the_app_mean_the_same_words() {
        use serde_json::{from_value, json, to_value};
        let wishes = [json!({"payment": "2026-12-28"}), json!({"end": "2027-01-27"}), json!("clear")].map(|wish| from_value::<Change>(wish).unwrap());
        assert_eq!(wishes, [Change::Payment(day("2026-12-28")), Change::End(day("2027-01-27")), Change::Clear]);
        assert_eq!(to_value(payment("2026-12-28", "2027-01-28")).unwrap(), json!({"kind": "payment", "paid": "2026-12-28", "next": "2027-01-28"}));
        assert_eq!(to_value(end("2027-01-27")).unwrap(), json!({"kind": "end", "end": "2027-01-27"}));
    }

    #[test]
    fn a_payment_goes_on_by_itself_the_day_after_and_an_end_stays() {
        let at = Folder::new("rolls");
        at.make("paid", Change::Payment(day("2026-12-28")));
        at.make("ends", Change::End(day("2026-12-28")));
        for (today, next) in [("2027-01-27", "2027-01-28"), ("2027-01-28", "2027-01-28"), ("2027-01-29", "2027-02-28"), ("2029-06-30", "2029-07-28")] {
            let dates = read(&at.file(), day(today)).unwrap();
            assert_eq!((dates["paid"], dates["ends"]), (payment("2026-12-28", next), end("2026-12-28")));
        }
    }

    #[test]
    fn a_shorter_month_pays_on_its_last_day_and_the_next_one_on_the_day_entered() {
        let next = |paid: &str, on: [&str; 3]| on.map(|today| next_payment(day(paid), day(today)).unwrap().to_string());
        assert_eq!(next("2027-01-31", ["2027-02-01", "2027-03-01", "2027-04-01"]), ["2027-02-28", "2027-03-31", "2027-04-30"]);
        assert_eq!(next("2028-01-31", ["2028-01-31", "2028-02-29", "2028-03-01"]), ["2028-02-29", "2028-02-29", "2028-03-31"]);
        assert_eq!(next("2028-01-30", ["2028-02-01", "2028-03-01", "2029-02-01"]), ["2028-02-29", "2028-03-30", "2029-02-28"]);
        assert_eq!(next("2028-02-29", ["2028-02-29", "2029-02-01", "2029-03-01"]), ["2028-03-29", "2029-02-28", "2029-03-29"]);
        assert_eq!(next("2027-02-28", ["2027-02-28", "2027-03-29", "2028-02-01"]), ["2027-03-28", "2027-04-28", "2028-02-28"]);
    }

    #[test]
    fn a_day_of_an_older_version_stays_an_end_and_an_older_version_reads_a_payment() {
        let at = Folder::new("older");
        fs::create_dir_all(&at.0).unwrap();
        fs::write(at.file(), r#"{"a":{"end":"2027-02-28","day":31}}"#).unwrap();
        let dates = at.make("new", Change::Payment(day("2027-01-31")));
        assert_eq!(dates["a"], end("2027-02-28"));
        assert_eq!(at.written(), serde_json::json!({"a": {"end": "2027-02-28", "day": 31}, "new": {"end": "2027-02-28", "day": 31, "paid": "2027-01-31"}}));
    }

    #[test]
    fn an_end_long_past_goes_and_a_payment_as_old_stays() {
        let at = Folder::new("past");
        fs::create_dir_all(&at.0).unwrap();
        fs::write(at.file(), r#"{"gone":{"end":"2025-12-27","day":27},"late":{"end":"2025-12-28","day":28},"paid":{"end":"2025-12-27","day":27,"paid":"2025-11-27"}}"#).unwrap();
        at.make("new", Change::Clear);
        assert_eq!(at.written().as_object().unwrap().keys().collect::<Vec<_>>(), ["late", "paid"]);
    }

    #[test]
    fn a_file_that_cannot_be_read_is_not_written_over() {
        let at = Folder::new("broken");
        at.make("a", Change::Payment(day("2026-12-28")));
        fs::write(at.file(), "{ broken").unwrap();
        assert_eq!(change(&at.file(), "a", Change::Clear, day("2026-12-28")), Err("err:plan_dates:unreadable".into()));
        assert_eq!(fs::read_to_string(at.file()).unwrap(), "{ broken");
    }

    #[cfg(unix)]
    #[test]
    fn only_this_person_can_read_the_file() {
        use std::os::unix::fs::PermissionsExt;
        let at = Folder::new("mode");
        at.make("a", Change::Payment(day("2026-12-28")));
        assert_eq!(fs::metadata(at.file()).unwrap().permissions().mode() & 0o777, 0o600);
    }
}
