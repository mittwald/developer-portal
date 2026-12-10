# syntax=docker/dockerfile:1

# MCP server of the Developer Portal, served at developer.mittwald.de/mcp.
#
# Needs the search index in data/index.json: run `npm run generate:mcp-index`
# in the repository root first. The container
#
#   - runs as an unprivileged user and listens on port 8080,
#   - runs the TypeScript sources directly (Node.js type stripping),
#   - works with a read-only root filesystem,
#   - needs EMBEDDINGS_API_KEY (and EMBEDDINGS_BASE_URL, unless the index was
#     built with mittwald AI hosting) to embed search queries.
ARG NODE_IMAGE=node:24-alpine

FROM ${NODE_IMAGE} AS dependencies

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

FROM ${NODE_IMAGE}

ENV NODE_ENV=production
WORKDIR /app

COPY --from=dependencies /app/node_modules ./node_modules
COPY package.json ./
COPY src/ ./src/
COPY data/index.json ./data/index.json

USER node
EXPOSE 8080
STOPSIGNAL SIGTERM
CMD ["node", "src/server.ts"]
