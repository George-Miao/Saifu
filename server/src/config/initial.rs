use std::collections::BTreeMap;

use jiff::{Timestamp, tz::TimeZone};
use serde_json::Value;

use super::{Env, fingerprint};
use crate::{
    banks, budget,
    store::{Statement, Store, Value::Text, sql},
};

// Declarations add initial records. Replaying the same environment must not
// recreate deleted rules, unpause bills, or reset limits edited in the app.
#[derive(Default)]
pub(crate) struct Initial(BTreeMap<String, Vec<Statement>>);

impl Initial {
    pub(super) fn parse(env: &mut Env, zone: &TimeZone) -> Result<Self, String> {
        let mut initial = Self::default();
        initial.add(env, "SAIFU_CATEGORIES", budget::catalog::seed)?;
        initial.add(env, "SAIFU_BUDGETS", budget::seed)?;
        initial.add(env, "SAIFU_RULES", banks::rules::seed)?;
        let today = Timestamp::now().to_zoned(zone.clone()).date().to_string();
        initial.add(env, "SAIFU_SCHEDULES", |item| {
            budget::schedules::seed(item, &today)
        })?;
        Ok(initial)
    }

    fn add(
        &mut self,
        env: &mut Env,
        key: &str,
        prepare: impl Fn(Value) -> Option<Vec<Statement>>,
    ) -> Result<(), String> {
        for (index, item) in env.json::<Vec<Value>>(key)?.into_iter().enumerate() {
            let id = fingerprint(format!("{key}:{item}").as_bytes());
            let writes =
                prepare(item).ok_or_else(|| format!("Invalid item {} in {key}", index + 1))?;
            self.0.insert(id, writes);
        }
        Ok(())
    }

    pub(crate) async fn apply(mut self, db: &Store) -> Result<(), &'static str> {
        if self.0.is_empty() {
            return Ok(());
        }
        let previous = db
            .query(sql!("config/fingerprints", []))
            .await
            .map_err(|_| "Could not load startup configuration")?;
        for mut row in previous {
            self.0.remove(&row.text());
        }
        let mut changes = Vec::new();
        for (id, writes) in self.0 {
            changes.push(sql!("config/initialize", [Text(id)],));
            changes.extend(writes);
        }
        if !changes.is_empty() {
            db.run(changes)
                .await
                .map_err(|_| "Could not apply initial categories, budgets, rules or schedules")?;
        }
        Ok(())
    }
}
