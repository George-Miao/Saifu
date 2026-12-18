use std::collections::{BTreeMap, BTreeSet};

use super::{Choice, Error};
use crate::{
    banks::typing,
    config::fingerprint,
    store::{
        Statement, Store,
        Value::{Integer, Null, Text},
        sql,
    },
};

pub(super) enum Source<'a> {
    Startup,
    Connection(&'a str),
}

// The worker serializes discovery and selection. Plan every change before committing
// any of them, then request one refresh if imports started for at least one account.
pub(super) async fn save(
    db: &Store,
    source: Source<'_>,
    choices: BTreeMap<String, Choice>,
) -> Result<bool, Error> {
    let mut replacements = BTreeSet::new();
    for choice in choices.values() {
        if !choice.valid() {
            return Err(Error::Invalid("Choose an account type."));
        }
        if let Some(old) = &choice.replace
            && (choices.contains_key(old) || !replacements.insert(old))
        {
            return Err(Error::Invalid("Use each missing account only once."));
        }
    }

    let scope = match source {
        Source::Startup => Null,
        Source::Connection(connection) => Text(connection.into()),
    };
    let mut accounts: BTreeMap<_, _> = db
        .query(sql!("banks/selection/choices", [scope],))
        .await?
        .into_iter()
        .map(|mut row| (row.text(), row))
        .collect();
    let mut changes = Vec::new();
    let mut schedules = BTreeMap::new();
    for (id, choice) in choices {
        // A replacement consumes the discovered ID. Its receipt makes startup replay safe.
        let mut receipt = None;
        if let (Source::Startup, Some(old)) = (&source, &choice.replace) {
            let key = fingerprint(format!("replace:{id}:{old}").as_bytes());
            if !db
                .query(sql!("config/initialized", [Text(key.clone())],))
                .await?
                .is_empty()
            {
                continue;
            }
            receipt = Some(key);
        }
        let mut account = accounts.remove(&id).ok_or(Error::Invalid(
            "Select accounts from this connection. Reload if the list has changed.",
        ))?;
        let connection = account.text();
        let previous = account.number() != 0;
        let kind = account.optional();
        if account.number() == 0 {
            // A disconnect takes precedence over startup selections.
            match source {
                Source::Startup => continue,
                Source::Connection(_) => return Err(Error::Inactive),
            }
        }
        if let Some(key) = receipt {
            changes.push(sql!("config/initialize", [Text(key)],));
        }
        if let Some(old) = choice.replace {
            replace(db, &mut changes, id, old, choice.kind).await?;
        } else {
            if previous == choice.selected && kind.as_ref() == Some(&choice.kind) {
                continue;
            }
            if kind.is_none() {
                changes.push(typing::confirm(&id));
            }
            changes.push(sql!(
                "banks/selection/select",
                [Text(choice.kind), Integer(choice.selected.into()), Text(id)],
            ));
        }
        if previous != choice.selected {
            *schedules.entry(connection).or_insert(false) |= choice.selected;
        }
    }
    let mut refresh = false;
    for (connection, start) in schedules {
        refresh |= start;
        let statement = if start {
            sql!("banks/selection/restart_history")
        } else {
            sql!("banks/selection/stop_history")
        };
        changes.push(sql!(statement, [Text(connection)]));
    }
    if !changes.is_empty() {
        db.run(changes).await?;
    }
    Ok(refresh)
}

async fn replace(
    db: &Store,
    changes: &mut Vec<Statement>,
    id: String,
    old: String,
    kind: String,
) -> Result<(), Error> {
    let mut account = db
        .query(sql!(
            "banks/selection/replacement",
            [Text(id.clone()), Text(old.clone())],
        ))
        .await?
        .pop()
        .ok_or(Error::Invalid(
            "Choose an unused feed and a missing account from the same connection.",
        ))?;
    // Move the newly discovered upstream identity, not the owner's historical rows.
    changes.push(typing::confirm(&old));
    changes.push(sql!("banks/selection/remove_replacement", [Text(id)]));
    changes.push(sql!(
        "banks/selection/relink",
        [
            Text(account.text()),
            Text(account.text()),
            Text(account.text()),
            Integer(account.number()),
            Integer(account.number()),
            Text(kind),
            Text(old),
        ],
    ));
    Ok(())
}
