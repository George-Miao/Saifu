use std::env;

use compio_ledger_pg::Value::{Integer, Null, Text};
use compio_ledger_pg::{Client, Error, Statement, Value};

fn statement(sql: &'static str, params: Vec<Value>) -> Statement {
    Statement { sql, params }
}

fn send<T: Send>(future: T) -> T {
    future
}

#[compio::test]
#[ignore = "set LEDGER_PG_TEST_URL to a disposable PostgreSQL 19+ database with SCRAM"]
async fn transactions_share_one_session_and_recover_after_errors() -> Result<(), Error> {
    fn shared<T: Send + Sync>() {}
    shared::<Client>();
    shared::<Error>();

    let url = env::var("LEDGER_PG_TEST_URL").unwrap();
    let client = Client::connect(&url).await?;
    let version = if url::Url::parse(&url)
        .unwrap()
        .query_pairs()
        .any(|(key, _)| key == "sslrootcert")
    {
        Text("TLSv1.3".into())
    } else {
        Null
    };
    assert_eq!(
        client
            .run(vec![statement(
                include_str!("../../../sql/tests/postgres/tls_session.sql"),
                vec![],
            )])
            .await?,
        vec![vec![vec![version]]]
    );
    client
        .batch(include_str!("../../../sql/tests/postgres/tables.sql"))
        .await?;

    let other = client.clone();
    let label = "O'Brien; $1 – 東京";
    let rows = send(other.run(vec![
        statement(
            include_str!("../../../sql/tests/postgres/insert_parents.sql"),
            vec![
                Integer(i64::MIN),
                Text(label.into()),
                Integer(i64::MAX),
                Null,
            ],
        ),
        statement(
            include_str!("../../../sql/tests/postgres/parents.sql"),
            vec![],
        ),
        statement(
            include_str!("../../../sql/tests/postgres/parameters.sql"),
            vec![Integer(-9), Text(String::new()), Null],
        ),
    ]))
    .await?;
    assert_eq!(
        rows,
        vec![
            vec![],
            vec![
                vec![Text(label.into()), Integer(i64::MIN)],
                vec![Null, Integer(i64::MAX)],
            ],
            vec![vec![Integer(-9), Text(String::new()), Null]],
        ]
    );

    let error = client
        .run(vec![
            statement(
                include_str!("../../../sql/tests/postgres/rollback_parent.sql"),
                vec![],
            ),
            statement(
                include_str!("../../../sql/tests/postgres/orphan.sql"),
                vec![Integer(2)],
            ),
        ])
        .await
        .unwrap_err();
    assert!(error.is_foreign_key());

    let error = client
        .run(vec![
            statement(
                include_str!("../../../sql/tests/postgres/deferred_parent.sql"),
                vec![],
            ),
            statement(
                include_str!("../../../sql/tests/postgres/deferred_orphan.sql"),
                vec![],
            ),
        ])
        .await
        .unwrap_err();
    assert!(error.is_foreign_key());

    let error = client
        .batch(include_str!("../../../sql/tests/postgres/duplicate.sql"))
        .await
        .unwrap_err();
    assert!(!error.is_foreign_key());
    // A caller on another runtime must still see this connection's temporary tables.
    let rows = compio::runtime::spawn_blocking(move || {
        let runtime = compio::runtime::Runtime::new().unwrap();
        runtime.block_on(other.run(vec![statement(
            include_str!("../../../sql/tests/postgres/count.sql"),
            vec![],
        )]))
    })
    .await
    .unwrap()?;
    assert_eq!(rows, vec![vec![vec![Integer(2)]]]);
    Ok(())
}
