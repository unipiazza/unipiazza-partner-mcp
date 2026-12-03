# Repository Guidelines

## What this is
A thin MCP gateway. Tools, prompts and access rules live in the backend (`unipiazza-api`, the same registry and executor as the partner web assistant). This repo only does OAuth, the MCP transports and the relay. Do not add tool definitions or tool logic here: add them to the backend registry (`app/classes/assistant/tools_registry.ts`) and they reach MCP clients automatically.

## Project Structure
- `src/backend.ts`: backend client. `getCatalog()` reads `GET /api/partner/mcp/tools` (public, cached 5 minutes), `callTool()` posts to `POST /api/partner/mcp/tools/:name` with the partner key, plus the login flow (`auth/init`, `auth/poll`).
- `src/core/server.ts`: MCP server built from the catalog: tools with annotations, `tools/call` relay, prompts.
- `src/transports/http.ts`: stateless Streamable HTTP (`POST /mcp` only), OAuth routes, public home page `/`, `robots.txt`, `/health`.
- `src/transports/stdio.ts`: stdio mode with `PARTNER_API_KEY`.
- `src/auth/`: OAuth provider (maps OAuth tokens to the partner API key) and token stores (memory, Redis).
  - Login: `/authorize` opens the partner app (`auth/init` with the declared client name, the host of the client `redirect_uri` and `bind: true`). After "Autorizza" the partner app redirects to `/oauth/authorize/complete/:id?completion=…`; the backend releases the key only with that one-time code, so a forwarded authorization link cannot be completed by whoever started it.
  - Refresh tokens last 90 days and are renewed at every refresh, matching the backend expiry of unused partner keys.
- `src/pages.ts`: public home page rendered from the live catalog.
- `src/instructions.ts`: server instructions sent to clients on connect, the only domain text kept here (it is MCP specific). It names backend tools: keep `REFERENCED_TOOLS` in sync, the gateway logs `server_instructions_reference_missing_tools` when the catalog lost one. Essentials in the first 512 characters, at most 4096.
- `src/setup.ts`: obtains `PARTNER_API_KEY` for stdio mode.
- `test/`: Vitest. `build/` is generated: edit `src/`, then rebuild.

## Request Flow
`MCP client -> OAuth bearer -> POST /mcp -> core/server.ts -> backend.ts -> /api/partner/mcp/tools/:name`

The backend resolves the account shops from the API key and enforces the shop scope (`shop_ids`, same coins chain for multi-shop calls). The gateway never filters shops itself.

## Commands
- `npm run build`: compile with `tsc`.
- `npm test`: Vitest suite.
- `npm start`: stdio server (`.env` required).
- `npm run start:http`: HTTP server.
- `npm run setup`: store `PARTNER_API_KEY` in `.env`.

Run `npm test` and `npm run build` after every change.

## Conventions
TypeScript strict, ES modules, Node 22.9+. Comments in English. User-facing text (tool errors, pages) in Italian, like the backend.

## Testing
- `test/backend.test.ts`: request building and error mapping (mocked `fetch`).
- `test/server.test.ts`: MCP server against a mocked backend through an in-memory client.
- `test/http-transport.test.ts`: real HTTP server with a real MCP client, OAuth verifier mocked.
- `test/http.test.ts`: OAuth provider flow.

## Deploy
Every push to `master` deploys to the VPS through GitHub Actions. The gateway depends on the backend `/api/partner/mcp/tools` endpoints: deploy backend changes first.

## Security
Never commit `.env` or keys. The repository is public: keep infrastructure details in GitHub secrets.
