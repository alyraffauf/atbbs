import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuthenticatedRepo } from "@atbbs/atproto";
import {
  CommunityConflictError,
  CommunityDraftError,
  createCommunity,
  deleteCommunity,
  updateCommunity,
} from "./index";
import { BOARD, SITE } from "../config";

const did = "did:plc:test";
const slug = "general";
const boardUri = `at://${did}/${BOARD}/${slug}`;
const createdAt = "2026-01-01T00:00:00Z";
const board = { slug, name: "General", description: "" };
const draft = {
  name: "Community",
  description: "",
  intro: "",
  boards: [board],
};
const revision = { site: "site-cid", boards: { general: "board-cid" } };

function fakeRepo(boardCid = revision.boards.general) {
  const post = vi.fn(
    async (_method: string, _request: unknown): Promise<unknown> => ({
      ok: true,
      data: { commit: { cid: "next-commit" } },
    }),
  );
  const get = vi.fn(
    async (
      method: string,
      request: { params: { collection?: string } },
    ): Promise<unknown> => {
      if (method === "com.atproto.sync.getLatestCommit") {
        return { ok: true, data: { cid: "commit" } };
      }
      if (request.params.collection === SITE) {
        return {
          ok: true,
          data: {
            uri: `at://${did}/${SITE}/self`,
            cid: revision.site,
            value: { ...draft, $type: SITE, boards: [boardUri], createdAt },
          },
        };
      }
      return {
        ok: true,
        data: {
          uri: boardUri,
          cid: boardCid,
          value: { $type: BOARD, name: board.name, description: "", createdAt },
        },
      };
    },
  );
  const repo = { did, client: { post, get } } as unknown as AuthenticatedRepo;
  return { repo, post, get };
}

afterEach(() => vi.unstubAllGlobals());

describe("community writes", () => {
  it.each([" general ", "", "bad/slug", ".", "a".repeat(51)])(
    "rejects invalid additions (%j) before contacting the PDS",
    async (extraSlug) => {
      const { repo, post, get } = fakeRepo();
      const invalid = {
        ...draft,
        boards: [board, { ...board, slug: extraSlug }],
      };
      await expect(createCommunity(repo, invalid)).rejects.toBeInstanceOf(
        CommunityDraftError,
      );
      await expect(
        updateCommunity(repo, invalid, revision),
      ).rejects.toBeInstanceOf(CommunityDraftError);
      expect(post).not.toHaveBeenCalled();
      expect(get).not.toHaveBeenCalled();
    },
  );

  it("publishes the site and board together and accepts a retry after a lost response", async () => {
    const { repo, post } = fakeRepo();
    post.mockRejectedValueOnce(new Error("Response lost"));
    await expect(createCommunity(repo, draft)).resolves.toBeUndefined();
    expect(post).toHaveBeenCalledExactlyOnceWith(
      "com.atproto.repo.applyWrites",
      {
        input: expect.objectContaining({
          writes: [
            expect.objectContaining({
              $type: "com.atproto.repo.applyWrites#create",
              collection: SITE,
            }),
            expect.objectContaining({
              $type: "com.atproto.repo.applyWrites#create",
              collection: BOARD,
            }),
          ],
        }),
      },
    );
  });

  it("retries a rejected create batch without issuing rollback writes", async () => {
    const { repo, post, get } = fakeRepo();
    get.mockImplementation(async (method) =>
      method === "com.atproto.sync.getLatestCommit"
        ? { ok: true, data: { cid: "commit" } }
        : { ok: false, data: { error: "RecordNotFound" } },
    );
    post.mockRejectedValueOnce(new Error("Batch rejected"));
    await expect(createCommunity(repo, draft)).rejects.toThrow(
      "Batch rejected",
    );
    await expect(createCommunity(repo, draft)).resolves.toBeUndefined();
    expect(post.mock.calls.map(([method]) => method)).toEqual([
      "com.atproto.repo.applyWrites",
      "com.atproto.repo.applyWrites",
    ]);
  });

  it("rejects a stale board revision even when the site revision still matches", async () => {
    const { repo, post } = fakeRepo("changed-board-cid");
    await expect(updateCommunity(repo, draft, revision)).rejects.toBeInstanceOf(
      CommunityConflictError,
    );
    expect(post).not.toHaveBeenCalled();
  });

  it("keeps the board address and creation date when editing its name", async () => {
    const { repo, post } = fakeRepo();
    await updateCommunity(
      repo,
      { ...draft, boards: [{ ...board, name: "Renamed" }] },
      revision,
    );
    expect(post).toHaveBeenCalledExactlyOnceWith(
      "com.atproto.repo.applyWrites",
      {
        input: expect.objectContaining({
          swapCommit: "commit",
          writes: [
            expect.objectContaining({
              $type: "com.atproto.repo.applyWrites#update",
              collection: SITE,
            }),
            expect.objectContaining({
              $type: "com.atproto.repo.applyWrites#update",
              collection: BOARD,
              rkey: slug,
              value: expect.objectContaining({ name: "Renamed", createdAt }),
            }),
          ],
        }),
      },
    );
  });

  it("reports a changed repo commit as a conflict at the write boundary", async () => {
    const { repo, post } = fakeRepo();
    post.mockImplementationOnce(async () => ({
      ok: false,
      status: 400,
      data: { error: "InvalidSwap" },
    }));
    await expect(updateCommunity(repo, draft, revision)).rejects.toBeInstanceOf(
      CommunityConflictError,
    );
  });

  it("keeps the site and boards when cleanup enumeration fails", async () => {
    const { repo, post } = fakeRepo();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 503 })),
    );
    await expect(deleteCommunity(repo, "https://pds.example")).rejects.toThrow(
      "could not finish",
    );
    expect(post).not.toHaveBeenCalled();
  });

  it("retries deletion when cleanup succeeded but the final batch failed", async () => {
    const { repo, post } = fakeRepo();
    let newsExists = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        Response.json({
          records:
            newsExists && url.includes("collection=xyz.atbbs.post")
              ? [
                  {
                    uri: `at://${did}/xyz.atbbs.post/news`,
                    cid: "news-cid",
                    value: { scope: `at://${did}/${SITE}/self` },
                  },
                ]
              : [],
        }),
      ),
    );
    post
      .mockImplementationOnce(async () => {
        newsExists = false;
        return { ok: true, data: { commit: { cid: "next-commit" } } };
      })
      .mockRejectedValueOnce(new Error("Final batch failed"));

    await expect(deleteCommunity(repo, "https://pds.example")).rejects.toThrow(
      "could not finish",
    );
    await expect(
      deleteCommunity(repo, "https://pds.example"),
    ).resolves.toBeUndefined();
    expect(post).toHaveBeenLastCalledWith("com.atproto.repo.applyWrites", {
      input: expect.objectContaining({
        writes: [
          expect.objectContaining({
            $type: "com.atproto.repo.applyWrites#delete",
            collection: SITE,
          }),
          expect.objectContaining({
            $type: "com.atproto.repo.applyWrites#delete",
            collection: BOARD,
          }),
        ],
      }),
    });
  });
});
