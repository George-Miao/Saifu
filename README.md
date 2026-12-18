<p align="center">
  <img src="web/src/assets/logo.svg" width="216" alt="Saifu">
</p>

<p align="center">A self-hosted budget for your browser and home screen.</p>

<p align="center">
  <a href="#deployment">Deployment</a> ·
  <a href="#configuration">Configuration</a> ·
  <a href="#provider">Provider</a>
</p>

![Saifu’s desktop dashboard and mobile category budgets, in light and dark mode](.github/saifu.webp)

- **Free to spend** - See what’s left after upcoming bills, alongside income, spending and net cash flow.
- **Budgets** - Set monthly limits by category or group and compare spending across months.
- **Transactions** - Sync bank accounts or enter purchases by hand. Search all history by default, or pick a month, year to date or the past year. Preview matching transactions before applying a rule.
- **Recurrings** - Spot subscriptions and match payments by name, amount and date.
- **Accounts** - Track net worth and balance history across your accounts.

## Deployment

Run the pre-built [GHCR image](https://github.com/George-Miao/Saifu/pkgs/container/saifu) on Linux (amd64). Every push that passes CI publishes a seven-character commit SHA tag. Only pushes to `main` also update `latest`.

```sh
docker run --rm --pull=always --network host -v saifu:/app/.data \
  -e SAIFU_LOCAL=1 -e SAIFU_BIND=127.0.0.1:5190 \
  ghcr.io/george-miao/saifu:latest
```

Open [Saifu](http://127.0.0.1:5190) and choose **Install app** in your browser or **Share > Add to Home Screen** in Safari to install the PWA.

### Docker Compose

Save [compose.yml](compose.yml) in its own directory and choose one profile. Both default to `latest`. To pin a build, set `SAIFU_TAG` in `.env` to a [published SHA tag](https://github.com/George-Miao/Saifu/pkgs/container/saifu/versions).

**SQLite**

```sh
docker compose --profile sqlite up -d
```

**PostgreSQL 19**

Generate a password once before the first start. PostgreSQL listens on `127.0.0.1:5433` by default. Set `POSTGRES_PORT` in `.env` to change it.

```sh
umask 077
printf 'POSTGRES_PASSWORD=%s\n' "$(openssl rand -hex 32)" >> .env
docker compose --profile postgresql up -d
```

## Configuration

Compose reads `.env` next to `compose.yml`. See [.env.example](.env.example) for all Saifu settings. Leave `SAIFU_DB` and `SAIFU_POSTGRES_URL` unset when using the docker compose profiles.

- **Updates:** Run `docker compose --profile sqlite up -d --pull always` (replace `sqlite` with `postgresql` for PostgreSQL). If you pinned a build, change `SAIFU_TAG` first or set it to `latest` to follow `main`.
- **Calendar:** Set `SAIFU_TIME_ZONE` to your home time zone, such as `America/New_York`.
- **Hosted access:** Set `SAIFU_LOCAL=0`, `SAIFU_ORIGIN` to your public HTTPS URL and the four required `SAIFU_OIDC_*` values. Register `https://your-domain/api/auth/callback` with your issuer before forwarding traffic to Saifu.
- **MCP:** On builds with **Accounts > MCP**, copy the server URL and create a bearer token. Copy it before closing the dialog. Rotating or revoking the token immediately invalidates the old one.

## Provider

<details>
<summary><strong>SimpleFIN</strong></summary>

1. Generate a key with `openssl rand -base64 32`. Set `SAIFU_BANK_KEY` in `.env`, back it up separately from your database and rerun your Compose command.
2. Link your banks in [SimpleFIN Bridge](https://bridge.simplefin.org/) and generate a one-time setup token.
3. In **Accounts**, connect SimpleFIN, paste the token and select the accounts to import.

For unattended setup, set `SAIFU_SIMPLEFIN_TOKEN` in `.env` before starting Saifu. Remove it after the first successful connection. Keep `SAIFU_BANK_KEY` unchanged.

</details>

## Testing

Use Node 24, pnpm 12.9.0 and Rust 1.100.1. From the repository root:

```sh
pnpm --dir web install --frozen-lockfile
pnpm --dir web lint
pnpm --dir web check
pnpm --dir web test
(cd server && cargo fmt --all --check && cargo clippy --locked --workspace --all-targets -- -D warnings)
(cd server && cargo test --locked --workspace)
pnpm --dir web exec playwright install --with-deps --only-shell chromium
pnpm --dir web test:e2e
```

`test:e2e` builds the PWA and Rust server. Each test uses its own SQLite database and loopback port, without bank credentials. Set `CHROMIUM_PATH` to use an installed Chromium instead of downloading a browser. Use `--project api` to run just the HTTP tests.

CI also runs the PostgreSQL tests. To include them locally, point `SAIFU_TEST_POSTGRES` and `LEDGER_PG_TEST_URL` at a disposable PostgreSQL 19 database with SCRAM authentication and add `-- --include-ignored` to `cargo test`.

## Storybook

Run `pnpm --dir web install --frozen-lockfile` and `pnpm --dir web storybook`, then open [localhost:6007](http://127.0.0.1:6007). Each story starts with synthetic data. No database, provider or sign-in is required.

Use the toolbar to change screen size, theme or amount visibility. `pnpm --dir web build-storybook` exports the catalog to `web/storybook-static`.
