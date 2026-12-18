use compio_simplefin::Token;
use uuid::Uuid;

use super::{Error, Vault};
use crate::{
    config::fingerprint,
    store::{
        Store,
        Value::{Null, Text},
        sql,
    },
};

pub(crate) struct SetupToken {
    pub fingerprint: String,
    token: Token,
}

impl SetupToken {
    pub(crate) fn parse(value: &str) -> Result<Self, compio_simplefin::Error> {
        let value = value.trim_ascii();
        let token = Token::parse(value)?;
        Ok(Self {
            fingerprint: fingerprint(value.as_bytes()),
            token,
        })
    }
}

// Store the reservation before crossing the network. A crash after sending the
// claim is ambiguous and must never cause a one-use token to be sent again.
struct Reservation {
    id: String,
    fingerprint: String,
}

impl Reservation {
    async fn begin(
        db: &Store,
        slot: Option<&str>,
        id: Option<String>,
        fingerprint: String,
    ) -> Result<Option<Self>, Error> {
        let id = match (slot, id) {
            (Some(slot), _) => db
                .query(sql!("banks/provision/by_slot", [Text(slot.into())],))
                .await?
                .pop()
                .map(|mut row| row.text()),
            (None, Some(id)) => {
                if db
                    .query(sql!("banks/provision/existing", [Text(id.clone())],))
                    .await?
                    .is_empty()
                {
                    return Err(Error::Inactive);
                }
                Some(id)
            }
            (None, None) => None,
        }
        .unwrap_or_else(|| Uuid::new_v4().to_string());
        let result = db
            .query(sql!(
                "banks/provision/reserve",
                [
                    Text(fingerprint.clone()),
                    slot.map_or(Null, |name| Text(name.into())),
                    Text(id.clone()),
                ],
            ))
            .await?;
        if result.is_empty() {
            if slot.is_some()
                && !db
                    .query(sql!("banks/provision/complete", [Text(fingerprint)]))
                    .await?
                    .is_empty()
            {
                return Ok(None);
            }
            return Err(Error::Invalid(
                "This setup token has already been tried. Use a new token from SimpleFIN Bridge.",
            ));
        }
        Ok(Some(Self { id, fingerprint }))
    }

    async fn save(self, db: &Store, vault: &Vault, access: &str) -> Result<String, Error> {
        let encrypted = vault.seal(&self.id, access)?;
        db.run(vec![
            sql!(
                "banks/provision/connect",
                [Text(self.id.clone()), Text(encrypted)],
            ),
            sql!("banks/clear_issue", [Text(self.id.clone())],),
            sql!("banks/provision/finish", [Text(self.fingerprint)],),
        ])
        .await?;
        Ok(self.id)
    }
}

pub(super) async fn connect(
    db: &Store,
    vault: &Vault,
    slot: Option<&str>,
    id: Option<String>,
    token: SetupToken,
) -> Result<Option<String>, Error> {
    let Some(reservation) = Reservation::begin(db, slot, id, token.fingerprint).await? else {
        return Ok(None);
    };
    let access = token.token.claim().await.map_err(Error::Provider)?;
    reservation.save(db, vault, &access).await.map(Some)
}

#[cfg(test)]
mod tests;
