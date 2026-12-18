# Saifu

**Know what’s left after bills.**

A self-hosted budget for your browser and home screen.

[Run locally](#run-locally) · [Configuration](.env.example) · [Container images](https://github.com/George-Miao/Saifu/pkgs/container/saifu) · [SimpleFIN Bridge](https://bridge.simplefin.org/)

![Saifu’s desktop dashboard and mobile category budgets, in light and dark mode](.github/saifu.webp)

Sync accounts with SimpleFIN or enter transactions by hand. Saifu sets aside upcoming bills before showing what’s free to spend. Your ledger lives in SQLite or PostgreSQL.

## Run locally

From a checkout with Docker on Linux:

```sh
docker build -t saifu .
docker run --rm --network host -v saifu:/app/.data \
  -e SAIFU_LOCAL=1 -e SAIFU_BIND=127.0.0.1:5190 saifu
```

Open [localhost:5190](http://localhost:5190). The local web app has no sign-in. For a hosted instance, [configure OIDC](.env.example). MCP requires OAuth or a dedicated password.

Each push publishes `ghcr.io/george-miao/saifu` tagged with the first seven characters of the commit SHA.
