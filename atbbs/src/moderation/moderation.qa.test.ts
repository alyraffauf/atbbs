import { afterEach, describe, expect, it, vi } from "vitest";

import { isValidPostUri } from "./validation";
import { fetchBBSModeration } from "./state";
import { fetchSysopModeration } from "./sysop";

const bannedDid = "did:plc:banned";
const hiddenUri = "at://did:plc:author/xyz.atbbs.post/hidden";

function record(uri: string, value: Record<string, unknown>) {
  return { uri, cid: `cid-${uri}`, value };
}

function installModerationFetchMock(targetUri = hiddenUri) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("com.atproto.repo.listRecords")) {
        const collection = url.searchParams.get("collection");
        const records =
          collection === "xyz.atbbs.ban"
            ? [
                record("at://did:plc:sysop/xyz.atbbs.ban/ban-one", {
                  $type: "xyz.atbbs.ban",
                  did: bannedDid,
                  createdAt: "2026-01-01T00:00:00Z",
                }),
                record("at://did:plc:sysop/xyz.atbbs.ban/ban-two", {
                  $type: "xyz.atbbs.ban",
                  did: bannedDid,
                  createdAt: "2026-01-02T00:00:00Z",
                }),
              ]
            : [
                record("at://did:plc:sysop/xyz.atbbs.hide/hide-one", {
                  $type: "xyz.atbbs.hide",
                  uri: targetUri,
                  createdAt: "2026-01-01T00:00:00Z",
                }),
                record("at://did:plc:sysop/xyz.atbbs.hide/hide-two", {
                  $type: "xyz.atbbs.hide",
                  uri: targetUri,
                  createdAt: "2026-01-02T00:00:00Z",
                }),
              ];
        return new Response(JSON.stringify({ records }));
      }
      if (url.pathname.endsWith("blue.microcosm.identity.resolveMiniDoc")) {
        const identifier = url.searchParams.get("identifier");
        return new Response(
          JSON.stringify({ did: identifier, handle: `${identifier}.example` }),
        );
      }
      return new Response(
        JSON.stringify(
          record(targetUri, {
            $type:
              targetUri === hiddenUri ? "xyz.atbbs.post" : "app.bsky.feed.post",
            scope: "at://did:plc:sysop/xyz.atbbs.board/general",
            title: "Hidden",
            body: "Body",
            createdAt: "2026-01-01T00:00:00Z",
          }),
        ),
      );
    }),
  );
}

afterEach(() => vi.unstubAllGlobals());

describe.each([
  ["BBS", fetchBBSModeration],
  ["sysop", fetchSysopModeration],
] as const)("%s moderation", (_view, loadModeration) => {
  it("preserves every rkey for duplicate targets", async () => {
    installModerationFetchMock();
    const result = await loadModeration("https://pds.example", "did:plc:sysop");
    expect(result.banRkeys[bannedDid]).toEqual(["ban-one", "ban-two"]);
    expect(result.hideRkeys[hiddenUri]).toEqual(["hide-one", "hide-two"]);
  });
});

it("keeps a legacy hide for an unsupported collection visible and removable", async () => {
  const uri = "at://did:plc:author/app.bsky.feed.post/hidden";
  installModerationFetchMock(uri);

  const result = await fetchSysopModeration(
    "https://pds.example",
    "did:plc:sysop",
  );

  expect(result.hideRkeys[uri]).toEqual(["hide-one", "hide-two"]);
  expect(result.hidden).toEqual([{ uri, handle: "", title: "", body: uri }]);
  expect(isValidPostUri(uri)).toBe(false);
  expect(isValidPostUri(hiddenUri)).toBe(true);
});
