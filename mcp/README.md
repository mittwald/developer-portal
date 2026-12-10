# Developer Portal MCP server

An [MCP](https://modelcontextprotocol.io) server that lets AI agents search the content of this repository. It is served at `https://developer.mittwald.de/mcp`, without authentication, using the Streamable HTTP transport in stateless mode.

## Tools

| Tool                          | Arguments                                          | Searches                                                                                          |
| ----------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `mittwald_find_api_operation` | `query`, `apiVersion` (`v2`, or `v1`), `limit` (5) | Operations of the mStudio API, from `static/specs/openapi-{v1,v2}.json` with the overlays applied |
| `mittwald_find_cli_tool`      | `query`, `limit` (5)                               | Commands of the CLI reference in `docs/cli/reference`                                             |
| `mittwald_query_docs`         | `query`, `limit` (5)                               | Sections (H2/H3) of the English documentation in `docs/`, without the generated references        |

Each tool returns Markdown for the model and the same results as `structuredContent`. Every result links to its page in the Developer Portal.

## How it works

- `npm run generate:mcp-index` (in the repository root, see `generator/generate-mcp-index.ts`) splits the content into chunks, embeds them with an OpenAI-compatible embeddings API and writes `mcp/data/index.json`. Embeddings are cached in `mcp/.cache`, so a rebuild only embeds chunks that changed.
- The server (`src/server.ts`) loads the index into memory at startup. For each tool call it embeds the query with the same model and dimensions the index was built with, and ranks the chunks by cosine similarity. An exact operation ID, `METHOD /path` or CLI command name as query ranks that entry first, because embedding models are weak at matching such identifiers.
- Query embeddings are cached (LRU) and tool calls are rate-limited per client IP, because every uncached query costs an embeddings request.

The server runs the TypeScript sources directly (Node.js 24 type stripping); there is no build step.

## Configuration

Index generation (environment of `npm run generate:mcp-index`):

| Variable                    | Default                                | Description                                                                                 |
| --------------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------- |
| `EMBEDDINGS_BASE_URL`       | `https://llm.aihosting.mittwald.de/v1` | OpenAI-compatible API                                                                       |
| `EMBEDDINGS_API_KEY`        |                                        | API key                                                                                     |
| `EMBEDDINGS_MODEL`          | `Qwen3-Embedding-8B`                   | Embedding model                                                                             |
| `EMBEDDINGS_DIMENSIONS`     | `1024`                                 | `dimensions` sent with each request; `0` to not send it (for models that do not support it) |
| `EMBEDDINGS_QUERY_TEMPLATE` | `Instruct: {task}\nQuery: {query}`     | How queries are embedded; use `{query}` for models without instructions                     |
| `EMBEDDINGS_BATCH_SIZE`     | `64`                                   | Texts per request                                                                           |
| `EMBEDDINGS_CONCURRENCY`    | `4`                                    | Parallel requests                                                                           |

Model, dimensions and query template are stored in the index, so that the server embeds queries the same way.

Server (environment of the container):

| Variable                | Default                                | Description                                          |
| ----------------------- | -------------------------------------- | ---------------------------------------------------- |
| `EMBEDDINGS_BASE_URL`   | `https://llm.aihosting.mittwald.de/v1` | Must serve the model the index was built with        |
| `EMBEDDINGS_API_KEY`    |                                        | API key                                              |
| `PORT`                  | `8080`                                 |                                                      |
| `MCP_INDEX_PATH`        | `data/index.json`                      |                                                      |
| `RATE_LIMIT_PER_MINUTE` | `60`                                   | Tool calls per client IP and minute; `0` disables it |
| `QUERY_CACHE_SIZE`      | `1000`                                 | Number of query embeddings kept in memory            |

The server answers MCP requests on `/mcp` and `/` (so that the path mapping works with or without stripping the prefix), and `GET /healthz`.

## Development

```shell-session
user@local $ npm run generate:mcp-index                    # in the repository root
user@local $ npm run generate:mcp-index -- --dry-run       # only write the chunks to mcp/data/chunks.json
user@local $ cd mcp && npm install
user@local $ npm start                                     # serves http://localhost:8080/mcp
user@local $ npm run typecheck && npm test
user@local $ npx @modelcontextprotocol/inspector           # connect to http://localhost:8080/mcp
```

## Deployment

The workflow `.github/workflows/mcp-server.yml` builds the index and deploys `mcp/` (see `Dockerfile`) as the container service `developer-portal-mcp` with `mittwald/zerodeploy-action`, on every push to `master` that changes content. It needs:

- the secret `EMBEDDINGS_API_KEY`, and optionally the variables `EMBEDDINGS_BASE_URL`, `EMBEDDINGS_MODEL`, `EMBEDDINGS_DIMENSIONS` and `EMBEDDINGS_QUERY_TEMPLATE`,
- `MITTWALD_API_TOKEN` and `MITTWALD_PROJECT_ID`, as for the site itself.

Like the site, the deployment does not touch any domain. Once, after the first deployment, map the path `/mcp` of `developer.mittwald.de` to the new container (port 8080), in mStudio or with the CLI:

```shell-session
user@local $ mw domain virtualhost update <virtual-host-id> \
    --path-to-container /:<site-container-id>:8080/tcp \
    --path-to-container /mcp:<mcp-container-id>:8080/tcp
```

`update` replaces all path mappings of the virtual host, so the existing mapping of `/` to the site's container (`developer-portal`) must be passed again.
