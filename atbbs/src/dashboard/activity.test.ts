import { beforeEach, expect, it, vi } from "vitest";
import { listRecords } from "@atbbs/atproto";
import { fetchAndHydrate } from "../discussion/hydration";
import { resolveIdentitiesBatch } from "../identity/service";
import { fetchActivityResult } from "./activity";

vi.mock("@atbbs/atproto", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@atbbs/atproto")>()),
  listRecords: vi.fn(),
}));
vi.mock("../discussion/hydration", () => ({ fetchAndHydrate: vi.fn() }));
vi.mock("../identity/service", () => ({ resolveIdentitiesBatch: vi.fn() }));

const authorDid = "did:plc:abcdefghijklmnopqrstuvwx";
const communityDid = "did:plc:bcdefghijklmnopqrstuvwxy";
const createdAt = "2026-12-06T00:00:00Z";

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(listRecords).mockResolvedValue({
    items: ["first", "second"].map((rkey) => ({
      uri: `at://${authorDid}/xyz.atbbs.post/${rkey}`,
      cid: "unneeded",
      value: {
        $type: "xyz.atbbs.post",
        scope: `at://${communityDid}/xyz.atbbs.board/general`,
        title: "Thread",
        body: "Opening post",
        createdAt,
      },
    })),
    nextCursor: null,
    truncated: false,
  });
  vi.mocked(resolveIdentitiesBatch).mockResolvedValue({
    [communityDid]: { did: communityDid, handle: "community.example" },
  });
});

it("rejects activity when every backlink read fails", async () => {
  vi.mocked(fetchAndHydrate).mockRejectedValue(new Error("Backlinks offline"));
  await expect(
    fetchActivityResult(authorDid, "https://pds.example"),
  ).rejects.toThrow();
});

it("keeps replies when another backlink read fails", async () => {
  const replyDid = "did:plc:cdefghijklmnopqrstuvwxyz";
  const uri = `at://${replyDid}/xyz.atbbs.post/reply`;
  vi.mocked(fetchAndHydrate)
    .mockRejectedValueOnce(new Error("Backlinks offline"))
    .mockResolvedValueOnce({
      cursor: null,
      records: [
        {
          uri,
          did: replyDid,
          rkey: "reply",
          handle: "reply.example",
          pds: "https://reply.example",
          value: { body: "Reply", createdAt },
        },
      ],
    });

  const result = await fetchActivityResult(authorDid, "https://pds.example");
  expect(result.isPartial).toBe(true);
  expect(result.items.map(({ replyUri }) => replyUri)).toEqual([uri]);
});
