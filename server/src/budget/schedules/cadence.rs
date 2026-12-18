use time::macros::format_description;
use time::{Date, Duration, Month};

pub(super) fn date(day: &str) -> Date {
    Date::parse(day, format_description!("[year]-[month]-[day]")).expect("validated ledger date")
}

#[derive(Clone, Copy)]
pub(super) enum Cadence {
    Days(i32),
    Months(i32),
}

const FREQUENCIES: [(&str, Cadence); 5] = [
    ("weekly", Cadence::Days(7)),
    ("biweekly", Cadence::Days(14)),
    ("monthly", Cadence::Months(1)),
    ("quarterly", Cadence::Months(3)),
    ("yearly", Cadence::Months(12)),
];

fn month(day: Date) -> i32 {
    day.year() * 12 + day.month() as i32 - 1
}

impl Cadence {
    pub(super) fn parse(frequency: &str) -> Option<Self> {
        FREQUENCIES
            .into_iter()
            .find_map(|(name, cadence)| (name == frequency).then_some(cadence))
    }

    fn index(self, anchor: Date, day: Date) -> i32 {
        match self {
            Self::Days(step) => (day.to_julian_day() - anchor.to_julian_day()).div_euclid(step),
            Self::Months(step) => (month(day) - month(anchor)).div_euclid(step),
        }
    }

    // Always clamp the original day, not a previous short month's result.
    fn at(self, anchor: Date, index: i32) -> Option<Date> {
        match self {
            Self::Days(step) => anchor.checked_add(Duration::days(i64::from(index * step))),
            Self::Months(step) => {
                let target = month(anchor) + index * step;
                let year = target.div_euclid(12);
                let month = Month::try_from((target.rem_euclid(12) + 1) as u8).ok()?;
                Date::from_calendar_date(year, month, anchor.day().min(month.length(year))).ok()
            }
        }
    }

    pub(super) fn dates(self, anchor: Date, start: Date, end: Date) -> impl Iterator<Item = Date> {
        let first = self.index(anchor, start).max(0);
        let last = self.index(anchor, end);
        (first..=last)
            .filter_map(move |index| self.at(anchor, index))
            .filter(move |day| (start..=end).contains(day))
    }

    pub(super) fn infer(earlier: Date, later: Date) -> Option<(&'static str, Date)> {
        FREQUENCIES.into_iter().find_map(|(name, cadence)| {
            let next = if cadence.at(earlier, 1) == Some(later) {
                cadence.at(earlier, 2)?
            } else if cadence.at(later, -1) == Some(earlier) {
                // The first observation may itself be a clamped February payment.
                cadence.at(later, 1)?
            } else {
                return None;
            };
            Some((name, next))
        })
    }
}
