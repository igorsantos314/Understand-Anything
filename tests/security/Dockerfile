# Isolated security-matrix runner.
#
# The image contains the checked-out repository and installed dependencies.
# Tests run with no network namespace and write only to /tmp and the fixture
# data directories; the analyzer never needs to write to the analyzed source.
FROM node:24-bookworm-slim

RUN apt-get update \
  && apt-get install -y --no-install-recommends git python3 make g++ ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY . .

RUN corepack enable \
  && corepack pnpm install --frozen-lockfile \
  && corepack pnpm --filter @understand-anything/core build \
  && corepack pnpm --filter @understand-anything/skill build \
  && corepack pnpm --filter understand-anything-viewer build

CMD ["corepack", "pnpm", "exec", "vitest", "run", "tests/security"]
