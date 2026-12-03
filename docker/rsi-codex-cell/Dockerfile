FROM node:24-bookworm-slim

ARG CODEX_VERSION

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates git \
 && rm -rf /var/lib/apt/lists/* \
 && test -n "${CODEX_VERSION}" \
 && npm install -g "@openai/codex@${CODEX_VERSION}"

RUN groupadd -g 65532 cell \
 && useradd -u 65532 -g 65532 -m -s /bin/bash cell

USER 65532:65532
WORKDIR /work
