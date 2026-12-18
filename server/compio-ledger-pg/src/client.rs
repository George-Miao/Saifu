use std::sync::Arc;

use compio_postgres::{Connection, ReuseState, WireTransport};
use futures_channel::{mpsc, oneshot};
use futures_util::lock::Mutex;
use futures_util::{SinkExt, StreamExt};

use crate::query::{Command, Results};
use crate::{Error, Statement, Value, connect};

struct Request {
    command: Command,
    reply: oneshot::Sender<Result<Results, compio_postgres::Error>>,
}

/// A shareable handle. The connection itself never leaves its Compio worker.
#[derive(Clone)]
pub struct Client {
    // Each mpsc sender reserves a slot. Share one to bound the queue across clones.
    requests: Arc<Mutex<mpsc::Sender<Request>>>,
}

impl Client {
    /// Connect on the current Compio runtime using SCRAM. Use `sslmode=verify-full`
    /// and `sslrootcert=/path/to/ca.pem` for TLS. Bare URLs and `sslmode=disable`
    /// use plaintext TCP and are only appropriate on trusted networks.
    pub async fn connect(url: &str) -> Result<Self, Error> {
        connect::open(url).await.map_err(Error)
    }

    pub(super) fn start(mut connection: Connection<impl WireTransport>) -> Self {
        let (sender, mut requests) = mpsc::channel::<Request>(32);
        compio::runtime::spawn(async move {
            while let Some(Request { command, reply }) = requests.next().await {
                if reply.is_canceled() {
                    continue;
                }
                // Once started, finish the transaction even if the caller goes away.
                let result = command.execute(&mut connection).await;
                let _ = reply.send(result);
                if connection.reuse_state() != ReuseState::ProtocolIdle {
                    break;
                }
            }
            drop(requests);
            let _ = connection.close().await;
        })
        .detach();
        Self {
            requests: Arc::new(Mutex::new(sender)),
        }
    }

    /// Commit all statements together, returning rows and columns in statement order.
    pub async fn run(&self, statements: Vec<Statement>) -> Result<Vec<Vec<Vec<Value>>>, Error> {
        self.request(Command::Run(statements)).await
    }

    /// Execute a migration script in one transaction. The script must not manage transactions.
    pub async fn batch(&self, sql: &'static str) -> Result<(), Error> {
        self.request(Command::Batch(sql)).await?;
        Ok(())
    }

    async fn request(&self, command: Command) -> Result<Results, Error> {
        let (reply, result) = oneshot::channel();
        self.requests
            .lock()
            .await
            .feed(Request { command, reply })
            .await
            .map_err(|_| Error(compio_postgres::Error::Broken))?;
        result
            .await
            .map_err(|_| Error(compio_postgres::Error::Broken))?
            .map_err(Error)
    }
}
