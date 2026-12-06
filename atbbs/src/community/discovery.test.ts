import { expect, it, vi } from "vitest";
import { fetchJson, getRecordByUri } from "@atbbs/atproto";
import { getAvatars, resolveIdentity } from "../identity/service";
import { fetchDiscoveryResult } from "./discovery";

vi.mock("@atbbs/atproto", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@atbbs/atproto")>()),
  fetchJson: vi.fn(),
  getRecordByUri: vi.fn(),
}));
vi.mock("../identity/service", () => ({
  getAvatars: vi.fn(),
  resolveIdentity: vi.fn(),
}));

it("keeps valid discovery entries beside a malformed third-party record", async () => {
  const validDid = "did:plc:abcdefghijklmnopqrstuvwx";
  const invalidDid = "did:plc:bcdefghijklmnopqrstuvwxy";
  const validUri = `at://${validDid}/xyz.atbbs.site/self`;
  vi.mocked(fetchJson).mockResolvedValue({
    repos: [{ did: validDid }, { did: invalidDid }],
  });
  vi.mocked(getRecordByUri).mockImplementation(async (uri) => ({
    uri,
    cid: "unneeded",
    value:
      uri === validUri
        ? {
            $type: "xyz.atbbs.site",
            name: "Example",
            description: "Example community",
            intro: "",
            boards: [],
            createdAt: "2026-12-06T00:00:00Z",
          }
        : { name: 42 },
  }));
  vi.mocked(resolveIdentity).mockResolvedValue({
    did: validDid,
    handle: "valid.example",
  });
  vi.mocked(getAvatars).mockResolvedValue({});

  const result = await fetchDiscoveryResult();
  expect(result.isPartial).toBe(true);
  expect(result.items.map(({ did }) => did)).toEqual([validDid]);
});

it("reports an error when the directory is available but its records cannot be read", async () => {
  vi.mocked(fetchJson).mockResolvedValue({
    repos: [{ did: "did:plc:example" }],
  });
  vi.mocked(getRecordByUri).mockRejectedValue(new Error("Records unavailable"));
  await expect(fetchDiscoveryResult()).rejects.toThrow();
});
