use std::collections::BTreeMap;
use std::collections::btree_map::Entry;

use time::{Date, Duration};

use super::cadence::{Cadence, date};
use super::{Bill, Schedule, merchant, name};
use crate::store::{Row, Statement, Value::Text, sql};

pub(super) fn history(today: Date) -> Statement {
    // Keep enough history for a yearly pair, and bound busy ledgers by row count.
    let since = today - Duration::days(2 * 366);
    sql!(
        "budget/schedules/suggestions",
        [Text(since.to_string()), Text(today.to_string())],
    )
}

struct Sample {
    label: String,
    category: String,
    latest: Date,
    previous: Option<Date>,
}

pub(super) fn detect(
    schedules: &[Schedule],
    history: Vec<Row>,
    dismissed: Vec<Row>,
    today: Date,
    days: i64,
) -> Vec<Bill> {
    // Consider only the two most recent distinct payment days for a merchant and
    // amount. Same-day duplicates provide no evidence of a recurring expense.
    let mut samples = BTreeMap::new();
    for mut row in history {
        let label = row.text();
        let amount = row.number();
        let category = row.text();
        let posted = date(&row.text());
        match samples.entry((label.trim().to_lowercase(), amount)) {
            Entry::Vacant(entry) => {
                entry.insert(Sample {
                    label,
                    category,
                    latest: posted,
                    previous: None,
                });
            }
            Entry::Occupied(entry) => {
                let sample = entry.into_mut();
                if sample.previous.is_none() {
                    if sample.category.is_empty() {
                        sample.category = category;
                    }
                    if posted < sample.latest {
                        sample.previous = Some(posted);
                    }
                }
            }
        }
    }
    for mut row in dismissed {
        samples.remove(&(row.text(), row.number()));
    }
    let mut rules = Vec::new();
    for schedule in schedules {
        let bill = &schedule.bill;
        samples.remove(&(bill.name.to_lowercase(), bill.amount));
        if schedule.status == "active"
            && let Some(rule) = bill.matching.rule(&bill.name, bill.amount, None)
        {
            let cadence = Cadence::parse(&bill.frequency).expect("validated schedule frequency");
            rules.push((rule, cadence, date(&bill.start)));
        }
    }
    samples
        .into_iter()
        .filter_map(|((_, amount), sample)| {
            let (frequency, start) = Cadence::infer(sample.previous?, sample.latest)?;
            if start < today {
                return None;
            }
            if !rules.is_empty() {
                let label = merchant(&sample.label);
                if rules.iter().any(|(rule, cadence, anchor)| {
                    let margin = Duration::days(rule.days.unwrap_or(days));
                    rule.accepts(amount, &label)
                        && cadence
                            .dates(*anchor, start - margin, start + margin)
                            .next()
                            .is_some()
                }) {
                    return None;
                }
            }
            Some(Bill {
                matching: Default::default(),
                name: name(&sample.label).ok()?,
                amount,
                category: sample.category,
                emoji: None,
                start: start.to_string(),
                frequency: frequency.into(),
            })
        })
        .collect()
}
