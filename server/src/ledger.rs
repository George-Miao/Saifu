use jiff::{Timestamp, tz::TimeZone};

use crate::store::Store;

#[derive(Clone)]
pub(crate) struct Ledger {
    pub db: Store,
    pub zone: TimeZone,
    pub options: crate::config::Options,
}

impl Ledger {
    pub fn today(&self) -> String {
        Timestamp::now()
            .to_zoned(self.zone.clone())
            .date()
            .to_string()
    }
}
