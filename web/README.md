# atbbs web

The web app is a static React SPA. It reads from Slingshot and Constellation
and writes to the user's PDS via AT Protocol OAuth. OAuth resolves identities
through Slingshot. As you type a handle, suggestions send the partial handle
to the Bluesky public API (`public.api.bsky.app`).

## Development

Run these commands from the repository root with Node.js 26, the major version
used by the Docker build.

```sh
npm ci
npm run dev --workspace atbbs-web
```

Open `http://127.0.0.1:5173` to use the atproto OAuth loopback flow. Free port
5173 before starting Vite so its origin matches the OAuth callback.

## Tests

- `npm test --workspace atbbs-web` runs WebUI tests, including DOM tests in jsdom.
- `npm test` also runs the core, AT Protocol, and OpenGraph suites.
- `just test` runs the Python suite through `uv run pytest`.
- `tests/container_smoke.sh` builds and checks the Docker image. It requires Docker, curl, and jq.

## Production

Use a bare HTTPS origin such as `https://your-domain.com` without a trailing
slash or path. Serve `/client-metadata.json` publicly as JSON so authorization
servers can fetch it. Serve `index.html` for SPA routes such as
`/oauth/callback` and `/bbs/...` when they have no matching file.

### Static deploy

From the repository root, run:

```sh
VITE_PUBLIC_URL=https://your-domain.com npm run build --workspace atbbs-web
```

Deploy `web/dist/`. Cloudflare Pages reads the bundled `_redirects` file for
SPA routing. On other hosts, configure the fallback if the host does not
read that file.

`PUBLIC_URL=https://your-domain.com just build` passes the origin to Vite.
A build without the origin emits `client-metadata.template.json` for the
Docker entrypoint.

### Docker

```sh
docker run -d -p 8080:80 -e PUBLIC_URL=https://your-domain.com ghcr.io/alyraffauf/atbbs:latest
```

Terminate HTTPS at the `PUBLIC_URL` origin and forward requests to the
container's HTTP port. The entrypoint generates `client-metadata.json` from
`PUBLIC_URL`, and nginx serves the SPA fallback.
