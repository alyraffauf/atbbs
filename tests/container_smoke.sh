#!/bin/sh
set -eu

image="atbbs-smoke:${GITHUB_RUN_ID:-local}"
container="atbbs-smoke-${GITHUB_RUN_ID:-local}-$$"

docker build -t "$image" .
docker run -d --name "$container" -e PUBLIC_URL=https://atbbs.example -p 127.0.0.1::80 "$image"
scratch="$(mktemp -d)"
trap 'docker rm -f "$container" >/dev/null 2>&1 || true; rm -r "$scratch"' EXIT
port="$(docker port "$container" 80/tcp | sed 's/.*://')"

origin="http://127.0.0.1:$port"

attempt=0
until curl --fail --silent --dump-header "$scratch/metadata.headers" \
  --output "$scratch/metadata.json" "$origin/client-metadata.json"; do
  attempt=$((attempt + 1))
  if [ "$attempt" -ge 30 ]; then
    docker logs "$container"
    exit 1
  fi
  sleep 1
done

jq -e '
  .client_id == "https://atbbs.example/client-metadata.json" and
  .redirect_uris == ["https://atbbs.example/oauth/callback"]
' "$scratch/metadata.json"
grep -qi '^content-type: application/json' "$scratch/metadata.headers"
grep -qi '^access-control-allow-origin: \*' "$scratch/metadata.headers"

curl --fail --silent --show-error --dump-header "$scratch/callback.headers" \
  --output "$scratch/callback.html" "$origin/oauth/callback"
grep -qi '^content-type: text/html' "$scratch/callback.headers"
asset="$(sed -n 's/.*src="\(\/assets\/[^"]*\)".*/\1/p' "$scratch/callback.html" | head -n 1)"
test -n "$asset"
curl --fail --silent --show-error --dump-header "$scratch/asset.headers" \
  --output /dev/null "$origin$asset"

for headers in "$scratch/"*.headers; do
  grep -qi '^content-security-policy:' "$headers"
  grep -qi '^x-frame-options: DENY' "$headers"
  grep -qi '^x-content-type-options: nosniff' "$headers"
  grep -qi '^referrer-policy: strict-origin-when-cross-origin' "$headers"
  grep -qi '^permissions-policy:' "$headers"
done
grep -qi '^cache-control: no-cache' "$scratch/callback.headers"
grep -qi '^cache-control: public, max-age=31536000, immutable' "$scratch/asset.headers"
grep -qi '^cache-control: public, max-age=300' "$scratch/metadata.headers"

if docker run --rm -e PUBLIC_URL=http://atbbs.example "$image" true; then
  echo "container accepted a non-HTTPS PUBLIC_URL" >&2
  exit 1
fi
