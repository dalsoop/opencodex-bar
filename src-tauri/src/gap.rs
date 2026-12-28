//! Readings that fail for a while: when to read again, and from when on that is worth a line.

use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant};

/// What the window says about a reading that failed.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Trouble {
    /// It does not go away by waiting: no key, a refused one, an answer that cannot be read.
    Error,
    /// No accounts for a while. What the programs get meanwhile is not known.
    Late,
    /// OpenCodex itself does not run.
    Off,
}

/// From when on a gap is said: this long without an answer, but never at the first readings that fail. A Mac that was
/// asleep, or that reads every five minutes, has an old answer then.
const LATE: Duration = Duration::from_secs(180);
const FAILING: Duration = Duration::from_secs(60);
/// OpenCodex is back from a restart sooner than this.
const OFF: Duration = Duration::from_secs(60);

/// `Instant` stands still while a Mac sleeps, so a night with the lid closed is no gap.
#[derive(Default)]
pub struct Gap {
    answered: Option<Instant>,
    since: Option<Instant>,
    off_since: Option<Instant>,
}

impl Gap {
    pub fn ended(&mut self, now: Instant) {
        *self = Gap { answered: Some(now), ..Gap::default() };
    }

    /// `off`: OpenCodex itself was asked then and does not run.
    pub fn missed(&mut self, now: Instant, off: bool) {
        self.since.get_or_insert(now);
        self.off_since = off.then(|| self.off_since.unwrap_or(now));
    }

    /// The wait before the next reading while they fail: 5, 10, 20, then every 30 seconds.
    pub fn wait(&self, now: Instant) -> Option<Duration> {
        let failing = now.duration_since(self.since?).as_secs();
        Some(Duration::from_secs(match failing {
            0..=4 => 5,
            5..=14 => 10,
            15..=34 => 20,
            _ => 30,
        }))
    }

    pub fn trouble(&self, now: Instant) -> Option<Trouble> {
        let past = |from: Option<Instant>, limit: Duration| from.is_some_and(|from| now.duration_since(from) >= limit);
        if past(self.off_since, OFF) {
            Some(Trouble::Off)
        } else if past(self.since, FAILING) && (self.answered.is_none() || past(self.answered, LATE)) {
            Some(Trouble::Late)
        } else {
            None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Reads every `every` seconds from an answer at 0 on, failing in between `from..to`, until `end`.
    /// Gives the times of the readings that failed and what was said from when on.
    fn run(every: u64, away: std::ops::Range<u64>, off: bool, end: u64) -> (Vec<u64>, Vec<(u64, Option<Trouble>)>) {
        let start = Instant::now();
        let (mut gap, mut at) = (Gap::default(), 0);
        let (mut failed, mut said) = (vec![], vec![(0, None)]);
        while at <= end {
            let now = start + Duration::from_secs(at);
            if away.contains(&at) {
                gap.missed(now, off);
                failed.push(at);
            } else {
                gap.ended(now);
            }
            let trouble = gap.trouble(now);
            if said.last().unwrap().1 != trouble {
                said.push((at, trouble));
            }
            at += gap.wait(now).map_or(every, |wait| wait.as_secs().min(every));
        }
        (failed, said)
    }

    #[test]
    fn one_miss_is_read_again_after_five_seconds_and_says_nothing() {
        assert_eq!(run(60, 60..61, false, 300), (vec![60], vec![(0, None)]));
        assert_eq!(run(60, 60..61, true, 300), (vec![60], vec![(0, None)]));
    }

    #[test]
    fn a_gap_of_forty_seconds_says_nothing() {
        assert_eq!(run(60, 60..100, false, 300), (vec![60, 65, 75, 95], vec![(0, None)]));
    }

    #[test]
    fn after_three_minutes_it_is_said_and_goes_with_the_first_answer() {
        let (failed, said) = run(60, 60..300, false, 400);
        assert_eq!(failed, [60, 65, 75, 95, 125, 155, 185, 215, 245, 275]);
        assert_eq!(said, [(0, None), (185, Some(Trouble::Late)), (305, None)]);
    }

    #[test]
    fn with_rare_readings_the_first_miss_says_nothing_either() {
        let (_, said) = run(300, 300..500, false, 600);
        assert_eq!(said, [(0, None), (365, Some(Trouble::Late)), (515, None)]);
    }

    #[test]
    fn opencodex_that_does_not_run_is_said_after_a_minute_and_never_for_a_restart() {
        let (_, said) = run(60, 60..200, true, 300);
        assert_eq!(said, [(0, None), (125, Some(Trouble::Off)), (215, None)]);
        assert_eq!(run(60, 60..100, true, 300).1, [(0, None)]);
    }

    #[test]
    fn opencodex_that_runs_again_is_no_longer_said_to_be_off() {
        let start = Instant::now();
        let at = |s| start + Duration::from_secs(s);
        let mut gap = Gap::default();
        gap.ended(at(0));
        for (s, off, said) in [(60, true, None), (125, true, Some(Trouble::Off)), (155, false, None), (185, false, Some(Trouble::Late))] {
            gap.missed(at(s), off);
            assert_eq!(gap.trouble(at(s)), said, "at {s}");
        }
    }

    #[test]
    fn without_any_answer_yet_it_is_said_after_a_minute() {
        let start = Instant::now();
        let mut gap = Gap::default();
        gap.missed(start, false);
        assert_eq!(gap.trouble(start + Duration::from_secs(59)), None);
        assert_eq!(gap.trouble(start + Duration::from_secs(60)), Some(Trouble::Late));
    }
}
