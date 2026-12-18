FROM node:24-bookworm-slim AS web
WORKDIR /web
RUN npm install --global pnpm@12.9.0
COPY web/package.json web/pnpm-lock.yaml web/pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY web/ ./
RUN pnpm build

FROM rust:1.100.1-slim-bookworm AS server
WORKDIR /build/server
RUN apt-get update && apt-get install -y --no-install-recommends cmake g++ make perl pkg-config \
    && rm -rf /var/lib/apt/lists/*
COPY server/ ./
COPY sql/ /build/sql/
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/build/server/target \
    cargo build --release --locked --bin saifu-server \
    && install -s target/release/saifu-server /usr/local/bin/saifu

FROM debian:bookworm-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates tini tzdata \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -o 65532 -g 65532 .data
COPY --from=server /usr/local/bin/saifu /usr/local/bin/saifu
COPY --from=web /web/dist ./web/dist
ENV SAIFU_BIND=0.0.0.0:5190
EXPOSE 5190
USER 65532:65532
ENTRYPOINT ["/usr/bin/tini", "--", "saifu"]
