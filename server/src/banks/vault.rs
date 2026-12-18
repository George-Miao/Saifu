use base64::{Engine, engine::general_purpose::STANDARD};
use chacha20poly1305::aead::{Aead, AeadCore, OsRng, Payload};
use chacha20poly1305::{KeyInit, XChaCha20Poly1305, XNonce};

use super::Error;

pub(super) struct Vault(XChaCha20Poly1305);

impl Vault {
    #[cfg(test)]
    pub(super) fn test() -> Self {
        Self::new(&STANDARD.encode([19; 32])).unwrap()
    }

    pub fn new(key: &str) -> Result<Self, &'static str> {
        let invalid = "SAIFU_BANK_KEY must be a base64-encoded 32-byte deployment key";
        let decoded = STANDARD.decode(key).map_err(|_| invalid)?;
        Ok(Self(
            XChaCha20Poly1305::new_from_slice(&decoded).map_err(|_| invalid)?,
        ))
    }

    pub fn seal(&self, id: &str, access: &str) -> Result<String, Error> {
        let nonce = XChaCha20Poly1305::generate_nonce(&mut OsRng);
        let ciphertext = self
            .0
            .encrypt(
                &nonce,
                Payload {
                    msg: access.as_bytes(),
                    aad: id.as_bytes(),
                },
            )
            .map_err(|_| Error::Key)?;
        Ok(STANDARD.encode([nonce.as_slice(), &ciphertext].concat()))
    }

    pub fn open(&self, id: &str, value: &str) -> Result<String, Error> {
        let payload = STANDARD.decode(value).map_err(|_| Error::Key)?;
        let (nonce, ciphertext) = payload.split_first_chunk::<24>().ok_or(Error::Key)?;
        let access = self
            .0
            .decrypt(
                <&XNonce>::from(nonce),
                Payload {
                    msg: ciphertext,
                    aad: id.as_bytes(),
                },
            )
            .map_err(|_| Error::Key)?;
        String::from_utf8(access).map_err(|_| Error::Key)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn encrypted_access_belongs_to_one_connection() {
        let vault = Vault::new(&STANDARD.encode([19; 32])).unwrap();
        let value = vault.seal("one", "example").unwrap();
        assert_eq!(vault.open("one", &value).unwrap(), "example");
        assert!(vault.open("two", &value).is_err());
        assert!(
            Vault::new(&STANDARD.encode([0; 32]))
                .unwrap()
                .open("one", &value)
                .is_err()
        );
    }
}
