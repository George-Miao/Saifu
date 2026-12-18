use crate::store::{
    Statement,
    Value::{Null, Text},
    sql,
};

#[derive(Default)]
enum Hint {
    #[default]
    Missing,
    Known(&'static str),
    Conflicting,
}

impl Hint {
    fn add(&mut self, kind: &'static str) {
        match self {
            Self::Missing => *self = Self::Known(kind),
            Self::Known(previous) if *previous != kind => *self = Self::Conflicting,
            _ => {}
        }
    }

    // Match whole words, not substrings, institutions, card networks or balance signs.
    fn scan(&mut self, lower: &str) {
        // Ignore number masks for shorthand labels, but not other words like "Credit Union".
        match lower.trim_matches(|c: char| !c.is_alphabetic()) {
            "check" => return self.add("checking"),
            "credit" => return self.add("credit"),
            _ => {}
        }
        let mut before = "";
        let mut previous = "";
        let words = lower
            .split(|c: char| !c.is_alphanumeric())
            .filter(|part| !part.is_empty());
        for word in words {
            match (before, previous, word) {
                (_, _, "checking" | "chequing" | "chk" | "chkg")
                | (_, "current", "account")
                | (_, "share", "draft") => self.add("checking"),
                (_, _, "savings" | "saving" | "hysa" | "svgs")
                | ("certificate", "of", "deposit")
                | ("money", "market", "account") => self.add("savings"),
                (_, "credit", "card") | (_, _, "creditcard") => self.add("credit"),
                (_, _, "loan" | "loans" | "mortgage" | "heloc") | ("line", "of", "credit") => {
                    self.add("loan")
                }
                (
                    _,
                    _,
                    "brokerage" | "investment" | "investments" | "retirement" | "ira" | "401k"
                    | "403b" | "457b",
                )
                | (_, "401", "k")
                | (_, "403" | "457", "b")
                | (_, "mutual", "fund") => self.add("investment"),
                _ => {}
            }
            before = previous;
            previous = word;
        }
    }
}

pub(super) fn from_name(name: &str) -> Option<&'static str> {
    let mut hint = Hint::Missing;
    if name.bytes().any(|byte| byte.is_ascii_uppercase()) {
        hint.scan(&name.to_ascii_lowercase());
    } else {
        hint.scan(name);
    }
    match hint {
        Hint::Known(kind) => Some(kind),
        Hint::Missing | Hint::Conflicting => None,
    }
}

// Only normalized hints leave the importer. A later feed without labels does
// not erase a known type. Conflicting provider labels require an owner choice.
pub(super) fn provider(account: &str, labels: Vec<String>) -> Option<Statement> {
    let mut hint = Hint::Missing;
    for mut label in labels {
        label.make_ascii_lowercase();
        match label.trim() {
            "cc" | "card credit" => hint.add("credit"),
            "money market" | "money_market" | "money-market" | "cd" => hint.add("savings"),
            "lineofcredit" => hint.add("loan"),
            value => hint.scan(value),
        }
    }
    let kind = match hint {
        Hint::Missing => return None,
        Hint::Known(kind) => Text(kind.into()),
        Hint::Conflicting => Null,
    };
    Some(sql!("banks/typing/provider", [Text(account.into()), kind],))
}

pub(super) fn confirm(account: &str) -> Statement {
    sql!("banks/typing/manual", [Text(account.into())],)
}

#[cfg(test)]
mod tests {
    use super::from_name;

    #[test]
    fn unmistakable_names_ignore_case_punctuation_and_suffixes() {
        for (name, expected) in [
            ("Check (1234)", "checking"),
            ("Credit (5678)", "credit"),
            ("Saving (9012)", "savings"),
            ("CREDIT ••4567", "credit"),
            ("Line of Credit (1234)", "loan"),
            ("Free CHECKING *9812", "checking"),
            ("Everyday Chequing", "checking"),
            ("Credit Union High-Yield Savings", "savings"),
            ("HYSA (joint)", "savings"),
            ("Travel credit-card ending 9234", "credit"),
            ("Auto Loan", "loan"),
            ("Home equity line of credit", "loan"),
            ("Roth IRA - Brokerage", "investment"),
            ("Employer 401(k)", "investment"),
        ] {
            assert_eq!(from_name(name), Some(expected), "{name}");
        }
    }

    #[test]
    fn ambiguous_or_incidental_words_do_not_assign_an_account_type() {
        for name in [
            "",
            "Primary",
            "Visa",
            "Platinum Debit Card",
            "Credit Union",
            "Credit Union (1234)",
            "Check Deposit",
            "Credit Builder",
            "Checking / Savings",
            "IRA Loan",
            "Iraqi dinar",
            "Prechecking",
            "Money Market",
        ] {
            assert_eq!(from_name(name), None, "{name}");
        }
    }
}
