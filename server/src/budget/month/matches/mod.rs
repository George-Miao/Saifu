use std::collections::HashMap;

use jiff::{ToSpan, civil::Date};
use serde::Serialize;

use super::{Bank, Entry};
use crate::budget::schedules;
use crate::config::Options;

mod actions;
pub(super) use actions::{choose, undo};

#[cfg(test)]
mod tests;

#[derive(Serialize)]
pub(super) struct Candidate {
    pub(super) id: String,
    name: String,
    date: String,

    #[serde(skip_serializing_if = "Option::is_none")]
    account: Option<String>,
}

impl From<&Entry> for Candidate {
    fn from(e: &Entry) -> Self {
        Self {
            id: e.id.clone(),
            name: e
                .bank
                .as_ref()
                .and_then(|bank| bank.nickname.as_ref())
                .unwrap_or(&e.name)
                .clone(),
            date: e.date.clone(),
            account: e.bank.as_ref().map(|b| b.account.clone()),
        }
    }
}

// Expense rules leave automatic bill and transfer pairing enabled.
// Explicit non-expense types and manual classifications take priority.
struct Node {
    index: usize,
    date: Date,
    merchant: String,
}

impl Node {
    fn new(index: usize, entry: &Entry) -> Self {
        // A custom rule is relative to the due date, even after recording a
        // payment. Unconfigured bills retain their original paid-date check.
        let (date, merchant) = if entry.matching.is_some() {
            (
                entry.due_date.as_ref().unwrap_or(&entry.date),
                String::new(),
            )
        } else {
            (&entry.date, schedules::merchant(&entry.name))
        };
        Self {
            index,
            date: date.parse().expect("validated ledger date"),
            merchant,
        }
    }

    fn near(&self, other: &Self, days: i64) -> bool {
        self.date.duration_until(other.date).as_secs().abs() <= days * 86_400
    }

    fn merchant_matches(&self, other: &Self) -> bool {
        !self.merchant.is_empty() && self.merchant == other.merchant
    }

    fn payment(&self, card: bool) -> bool {
        self.merchant.split_whitespace().any(|word| {
            matches!(word, "transfer" | "xfer" | "trnsfr")
                || (card && matches!(word, "payment" | "autopay" | "pmt"))
        }) || [
            "card payment",
            "card pmt",
            "cc payment",
            "payment thank you",
        ]
        .iter()
        .any(|phrase| self.merchant.contains(phrase))
    }
}

fn eligible(bank: &Bank) -> bool {
    bank.automatic && !bank.ignored
}

fn hold(entry: &mut Entry) {
    entry.kind = "hold".into();
    entry.category.clear();
    entry.bank.as_mut().unwrap().by_rule = false;
}

#[derive(Default)]
struct Targets {
    fixed: HashMap<i64, Vec<Node>>,
    variable: Vec<Node>,
    days: i64,
}

impl Targets {
    fn new(entries: &[Entry], today: &str, days: i64) -> Self {
        let mut targets = Self::default();
        for (index, entry) in entries.iter().enumerate() {
            let target = match &entry.bank {
                Some(bank) => eligible(bank) && bank.credit && entry.date.as_str() <= today,
                None => entry.kind == "bill" || entry.due_date.is_some(),
            };
            if !target {
                continue;
            }
            let node = Node::new(index, entry);
            let amount = if let Some(rule) = &entry.matching {
                if rule.amounts.start() != rule.amounts.end() {
                    targets.days = targets.days.max(rule.days.unwrap_or(days));
                    targets.variable.push(node);
                    continue;
                }
                *rule.amounts.start()
            } else {
                entry.amount
            };
            targets.fixed.entry(amount).or_default().push(node);
        }
        targets.variable.sort_unstable_by_key(|node| node.date);
        targets
    }

    // Only variable-amount occurrences near this posting can be candidates.
    // Exact bills and transfers stay in the amount index.
    fn nearby(&self, date: Date) -> &[Node] {
        if self.variable.is_empty() {
            return &[];
        }
        let margin = self.days.days();
        let start = date.saturating_sub(margin);
        let end = date.saturating_add(margin);
        let first = self.variable.partition_point(|node| node.date < start);
        let last = self.variable.partition_point(|node| node.date <= end);
        &self.variable[first..last]
    }
}

fn pairs(entries: &mut [Entry], today: &str, days: i64) -> Vec<(usize, usize)> {
    let targets = Targets::new(entries, today, days);
    let mut pairs = Vec::new();
    for index in 0..entries.len() {
        let entry = &entries[index];
        let Some(debit) = &entry.bank else { continue };
        if debit.credit || !eligible(debit) || entry.date.as_str() > today {
            continue;
        }
        let fixed = targets
            .fixed
            .get(&entry.amount)
            .map(Vec::as_slice)
            .unwrap_or_default();
        if fixed.is_empty() && targets.variable.is_empty() {
            continue;
        }
        let date = entry.date.parse().expect("validated ledger date");
        let nearby = targets.nearby(date);
        if fixed.is_empty() && nearby.is_empty() {
            continue;
        }
        let source = Node {
            index,
            date,
            merchant: schedules::merchant(&entry.name),
        };
        let offset = pairs.len();
        for node in fixed.iter().chain(nearby) {
            let target = &entries[node.index];
            let window = target
                .matching
                .as_ref()
                .and_then(|rule| rule.days)
                .unwrap_or(days);
            if !source.near(node, window) {
                continue;
            }
            // Corrections and account selection changes can invalidate a manual
            // link. Do not silently move that choice to a different counterpart.
            if debit.choice.as_ref().is_some_and(|id| id != &target.id) {
                continue;
            }
            if let Some(credit) = &target.bank {
                if credit.choice.as_ref().is_some_and(|id| id != &entry.id) {
                    continue;
                }
                if debit.account_id == credit.account_id
                    || !(source.payment(debit.card) || node.payment(credit.card))
                {
                    continue;
                }
            } else {
                if let Some(rule) = &target.matching {
                    if rule.linked.as_ref().is_some_and(|id| id != &entry.id)
                        || !rule.accepts(entry.amount, &source.merchant)
                    {
                        continue;
                    }
                } else if !source.merchant_matches(node) {
                    continue;
                }
                // A bill manually recorded before the bank refresh already contributes
                // to cash flow. Do not post it twice or consume a second reservation.
                if target.due_date.is_some() {
                    if debit.choice.is_some() {
                        continue;
                    }
                    if target.matching.is_none() {
                        pairs.truncate(offset);
                        hold(&mut entries[index]);
                        break;
                    }
                }
            }
            pairs.push((index, node.index));
        }
    }
    pairs
}

pub(super) fn resolve(entries: &mut Vec<Entry>, today: &str, options: Options) {
    let mut edges = pairs(entries, today, options.match_days);
    if edges.is_empty() {
        return;
    }
    // Remove explicitly picked endpoints from competing edges before counting.
    // A match must be unique from both sides, independent of import order.
    let mut fixed = vec![None; entries.len()];
    for &(debit, other) in &edges {
        let bank = entries[debit].bank.as_ref().unwrap();
        if bank.choice.as_ref() == Some(&entries[other].id) {
            fixed[debit] = Some(other);
            fixed[other] = Some(debit);
        }
    }
    let mut degree = vec![0usize; entries.len()];
    edges.retain(|&(debit, other)| {
        if fixed[debit].is_some_and(|i| i != other) || fixed[other].is_some_and(|i| i != debit) {
            return false;
        }
        degree[debit] += 1;
        degree[other] += 1;
        true
    });
    let mut settled = Vec::new();
    for (debit, other) in edges {
        let [charge, target] = entries
            .get_disjoint_mut([debit, other])
            .expect("debit and counterpart are distinct");
        let unique = fixed[debit].is_some()
            || (options.auto_match && degree[debit] == 1 && degree[other] == 1);
        // A broad rule on a manually paid bill must not hide several unrelated
        // charges. Only a unique duplicate can go on hold.
        if target.due_date.is_some() {
            if unique {
                hold(charge);
            }
            continue;
        }
        let transfer = target.bank.is_some();
        let counterpart = Candidate::from(&*target);
        let original = transfer.then(|| Candidate::from(&*charge));
        let bank = charge.bank.as_mut().unwrap();
        if !unique {
            bank.candidates.push(counterpart);
            if let Some(credit) = target.bank.as_mut() {
                credit.candidates.push(original.unwrap());
            } else {
                target.possible_payment = true;
            }
            continue;
        }
        bank.matched = Some(counterpart);
        bank.by_rule = false;
        if let Some(credit) = target.bank.as_mut() {
            credit.matched = original;
            charge.kind = "transfer".into();
            target.kind = "transfer".into();
            charge.category.clear();
        } else {
            charge.due_date = Some(std::mem::take(&mut target.date));
            charge.category = std::mem::take(&mut target.category);
            charge.frequency = target.frequency.take();
            settled.push(other);
        }
    }
    // Only the bank row survives, carrying both its posting and allocation dates.
    settled.sort_unstable();
    for index in settled.into_iter().rev() {
        entries.swap_remove(index);
    }
}
