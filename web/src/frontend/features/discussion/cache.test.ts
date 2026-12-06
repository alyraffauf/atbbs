import { QueryClient, type InfiniteData } from "@tanstack/react-query";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  type NewsPost,
  type ReplyRef,
  type ReplyRefsResult,
  type ThreadPageResult,
  type ThreadSummary,
} from "@atbbs/core/discussion";
import { POST } from "@atbbs/core";
import {
  appendConfirmedReplyRef,
  mergeConfirmedReplyRefs,
  pendingBoardThreadsKey,
  pendingReplyRefsKey,
  removeConfirmedReply,
  removeDeletedThread,
} from "./cache";
import { mergeIndexedNews, pendingNewsKey } from "./newsCache";
import {
  boardThreadsInfiniteQuery,
  newsQuery,
  threadRefsQuery,
} from "./queries";
import {
  checkAsyncProperty,
  checkProperty,
  CoverageTracker,
  swarmOperations,
} from "../../../testing/praxis";
import {
  newsPostArb,
  replyRefArb,
  smallDidArb,
  smallRkeyArb,
  threadSummaryArb,
} from "../../../testing/generators";

const { fetchNewsMock, fetchThreadRefsMock, hydrateThreadPageMock } =
  vi.hoisted(() => ({
    fetchNewsMock: vi.fn(),
    fetchThreadRefsMock: vi.fn(),
    hydrateThreadPageMock: vi.fn(),
  }));

vi.mock("@atbbs/core/discussion", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@atbbs/core/discussion")>();
  return {
    ...actual,
    fetchNews: fetchNewsMock,
    fetchThreadRefs: fetchThreadRefsMock,
    hydrateThreadPage: hydrateThreadPageMock,
  };
});

afterEach(() => {
  vi.clearAllMocks();
});

const MAX_REPLY_REFS = 2_000;
const THREAD_URI = `at://did:plc:sysop/${POST}/root`;
const BBS_DID = "did:plc:sysop";

function modelUri(ref: ReplyRef): string {
  return `at://${ref.did}/${ref.collection}/${ref.rkey}`;
}

/**
 * Independent reference model for discussion reply-ref reconciliation.
 * Does not call any production helpers.
 */
interface ReplyCacheModel {
  pending: ReplyRef[];
  audiences: Record<"public" | "sysop", ReplyRefsResult | undefined>;
}

function modelMerge(
  result: ReplyRefsResult,
  pending: ReplyRef[],
): ReplyRefsResult {
  const deduped = new Map<string, ReplyRef>();
  for (const item of result.items) deduped.set(modelUri(item), item);
  for (const item of pending) deduped.set(modelUri(item), item);
  const all = [...deduped.values()];
  return {
    ...result,
    items: all.slice(-MAX_REPLY_REFS),
    truncated: result.truncated || all.length > MAX_REPLY_REFS,
  };
}

describe("discussion reply cache model-based swarm properties", () => {
  type CacheOp =
    | { type: "append"; ref: ReplyRef }
    | {
        type: "merge";
        audience: "public" | "sysop";
        indexed: ReplyRef[];
        truncated: boolean;
      }
    | { type: "remove"; ref: ReplyRef };

  const appendOp = replyRefArb.map((ref): CacheOp => ({ type: "append", ref }));
  const mergeOp = fc
    .record({
      audience: fc.constantFrom("public" as const, "sysop" as const),
      indexed: fc.array(replyRefArb, { maxLength: 10 }),
      truncated: fc.boolean(),
    })
    .map((r): CacheOp => ({ type: "merge", ...r }));
  const removeOp = replyRefArb.map((ref): CacheOp => ({ type: "remove", ref }));

  const swarmArb = swarmOperations<CacheOp>(
    [
      {
        name: "append-heavy",
        entries: [
          { weight: 5, arbitrary: appendOp },
          { weight: 2, arbitrary: mergeOp },
          { weight: 1, arbitrary: removeOp },
        ],
      },
      {
        name: "reconcile-heavy",
        entries: [
          { weight: 2, arbitrary: appendOp },
          { weight: 5, arbitrary: mergeOp },
          { weight: 2, arbitrary: removeOp },
        ],
      },
      {
        name: "delete-heavy",
        entries: [
          { weight: 2, arbitrary: appendOp },
          { weight: 2, arbitrary: mergeOp },
          { weight: 5, arbitrary: removeOp },
        ],
      },
    ],
    { minLength: 4, maxLength: 35 },
  );

  it("reconciles pending and indexed reply refs across both audiences without duplicates or ghost entries", () => {
    const coverage = new CoverageTracker();

    checkProperty(
      fc.property(swarmArb, ({ ops }) => {
        const client = new QueryClient();
        const model: ReplyCacheModel = {
          pending: [],
          audiences: { public: undefined, sysop: undefined },
        };

        for (const op of ops) {
          if (op.type === "append") {
            appendConfirmedReplyRef(client, THREAD_URI, op.ref);

            const targetUri = modelUri(op.ref);
            const wasPending = model.pending.some(
              (r) => modelUri(r) === targetUri,
            );
            if (wasPending) coverage.hit("append-duplicate-pending");
            else coverage.hit("append-new-pending");

            model.pending = [
              ...model.pending.filter((r) => modelUri(r) !== targetUri),
              op.ref,
            ].slice(-MAX_REPLY_REFS);
            for (const aud of ["public", "sysop"] as const) {
              const cur = model.audiences[aud];
              if (cur) model.audiences[aud] = modelMerge(cur, [op.ref]);
            }
          } else if (op.type === "merge") {
            const serverResult: ReplyRefsResult = {
              items: op.indexed,
              truncated: op.truncated,
              nextCursor: null,
            };
            const merged = mergeConfirmedReplyRefs(
              client,
              THREAD_URI,
              serverResult,
            );
            client.setQueryData(
              ["thread-refs", THREAD_URI, op.audience],
              merged,
            );

            const indexedUris = new Set(op.indexed.map(modelUri));
            const prunedCount = model.pending.filter((r) =>
              indexedUris.has(modelUri(r)),
            ).length;
            if (prunedCount > 0) coverage.hit("merge-pruned-pending");
            else coverage.hit("merge-kept-pending");

            model.pending = model.pending.filter(
              (r) => !indexedUris.has(modelUri(r)),
            );
            const expectedMerged = modelMerge(serverResult, model.pending);
            model.audiences[op.audience] = expectedMerged;
            expect(merged).toEqual(expectedMerged);
          } else {
            const targetUri = modelUri(op.ref);
            removeConfirmedReply(client, THREAD_URI, targetUri);

            const existed =
              model.pending.some((r) => modelUri(r) === targetUri) ||
              Object.values(model.audiences).some((a) =>
                a?.items.some((r) => modelUri(r) === targetUri),
              );
            if (existed) coverage.hit("remove-hit");
            else coverage.hit("remove-miss");

            model.pending = model.pending.filter(
              (r) => modelUri(r) !== targetUri,
            );
            for (const aud of ["public", "sysop"] as const) {
              const cur = model.audiences[aud];
              if (cur) {
                model.audiences[aud] = {
                  ...cur,
                  items: cur.items.filter((r) => modelUri(r) !== targetUri),
                };
              }
            }
          }

          // Cross-check full state after every step.
          const actualPending =
            client.getQueryData<ReplyRef[]>(pendingReplyRefsKey(THREAD_URI)) ??
            [];
          expect(actualPending).toEqual(model.pending);
          // Pending URIs must be unique.
          expect(new Set(actualPending.map(modelUri)).size).toBe(
            actualPending.length,
          );

          for (const aud of ["public", "sysop"] as const) {
            const actualAud = client.getQueryData<ReplyRefsResult>([
              "thread-refs",
              THREAD_URI,
              aud,
            ]);
            expect(actualAud).toEqual(model.audiences[aud]);
            if (actualAud) {
              expect(new Set(actualAud.items.map(modelUri)).size).toBe(
                actualAud.items.length,
              );
            }
          }
        }
        client.clear();
      }),
      { numRuns: 150 },
    );

    coverage.assertCovered(
      [
        "append-new-pending",
        "append-duplicate-pending",
        "merge-pruned-pending",
        "merge-kept-pending",
        "remove-hit",
        "remove-miss",
      ],
      5,
    );
  });

  it("caps merged reply refs at MAX_REPLY_REFS and flips truncated=true only when overflow occurs", () => {
    checkProperty(
      fc.property(
        fc.integer({ min: 1_990, max: 2_015 }),
        fc.integer({ min: 0, max: 25 }),
        fc.boolean(),
        (indexedCount, pendingCount, serverTruncated) => {
          const client = new QueryClient();
          const indexed: ReplyRef[] = Array.from(
            { length: indexedCount },
            (_, i) => ({
              did: "did:plc:alice",
              collection: POST,
              rkey: `i${i}`,
            }),
          );
          const pending: ReplyRef[] = Array.from(
            { length: pendingCount },
            (_, i) => ({
              did: "did:plc:bob",
              collection: POST,
              rkey: `p${i}`,
            }),
          );
          client.setQueryData(pendingReplyRefsKey(THREAD_URI), pending);

          const merged = mergeConfirmedReplyRefs(client, THREAD_URI, {
            items: indexed,
            truncated: serverTruncated,
            nextCursor: null,
          });

          const totalUnique = indexedCount + pendingCount;
          expect(merged.items.length).toBe(
            Math.min(totalUnique, MAX_REPLY_REFS),
          );
          expect(merged.truncated).toBe(
            serverTruncated || totalUnique > MAX_REPLY_REFS,
          );
          // Latest items must be preserved on truncation.
          if (pendingCount > 0) {
            expect(merged.items[merged.items.length - 1]).toEqual(
              pending[pending.length - 1],
            );
          }
          client.clear();
        },
      ),
      { numRuns: 60 },
    );
  });

  it("removeDeletedThread purges all thread queries and removes target from all board caches without touching siblings", async () => {
    await checkAsyncProperty(
      fc.asyncProperty(
        fc.array(threadSummaryArb, { minLength: 1, maxLength: 8 }),
        fc.array(threadSummaryArb, { maxLength: 6 }),
        fc.integer({ min: 0, max: 7 }),
        async (pageThreads, pendingThreads, targetIdx) => {
          const client = new QueryClient();
          const target = pageThreads[targetIdx % pageThreads.length]!;
          const otherDid = "did:plc:other-bbs";

          // Seed thread-specific caches.
          client.setQueryData(
            ["thread-root", BBS_DID, target.did, target.rkey, "public"],
            target,
          );
          client.setQueryData(["thread-refs", target.uri, "public"], {
            items: [],
            truncated: false,
          });
          client.setQueryData(["thread-page", target.uri, 1], { replies: [] });
          client.setQueryData(pendingReplyRefsKey(target.uri), []);

          // Seed sibling thread cache that must remain untouched.
          const siblingUri = `at://did:plc:sibling/${POST}/keepme`;
          client.setQueryData(["thread-refs", siblingUri, "public"], {
            items: [],
            truncated: false,
          });

          // Seed board infinite pages for target BBS and another BBS.
          const boardData: InfiniteData<ThreadPageResult> = {
            pages: [
              { threads: pageThreads, cursor: "c1" },
              { threads: [...pageThreads].reverse(), cursor: null },
            ],
            pageParams: [undefined, "c1"],
          };
          client.setQueryData(
            ["board-threads", BBS_DID, "general", "public"],
            boardData,
          );
          client.setQueryData(
            ["board-threads", otherDid, "general", "public"],
            boardData,
          );
          client.setQueryData(
            pendingBoardThreadsKey(BBS_DID, "general", "did:plc:alice"),
            pendingThreads,
          );

          await removeDeletedThread(client, target, BBS_DID);

          // Target thread queries must be gone.
          expect(
            client.getQueriesData({
              queryKey: ["thread-root", BBS_DID, target.did, target.rkey],
            }),
          ).toEqual([]);
          expect(
            client.getQueriesData({ queryKey: ["thread-refs", target.uri] }),
          ).toEqual([]);
          expect(
            client.getQueriesData({ queryKey: ["thread-page", target.uri] }),
          ).toEqual([]);
          expect(
            client.getQueryData(pendingReplyRefsKey(target.uri)),
          ).toBeUndefined();

          // Sibling thread and other BBS caches must be untouched.
          expect(
            client.getQueryData(["thread-refs", siblingUri, "public"]),
          ).toBeDefined();
          expect(
            client.getQueryData([
              "board-threads",
              otherDid,
              "general",
              "public",
            ]),
          ).toEqual(boardData);

          // Target BBS board pages and pending list must exclude target.uri and preserve everything else.
          const updatedBoard = client.getQueryData<
            InfiniteData<ThreadPageResult>
          >(["board-threads", BBS_DID, "general", "public"])!;
          for (let i = 0; i < boardData.pages.length; i++) {
            expect(updatedBoard.pages[i]!.threads).toEqual(
              boardData.pages[i]!.threads.filter((t) => t.uri !== target.uri),
            );
          }
          const updatedPending = client.getQueryData<ThreadSummary[]>(
            pendingBoardThreadsKey(BBS_DID, "general", "did:plc:alice"),
          )!;
          expect(updatedPending).toEqual(
            pendingThreads.filter((t) => t.uri !== target.uri),
          );
          client.clear();
        },
      ),
      { numRuns: 80 },
    );
  });
});

describe("newsCache & discussion query pruning properties", () => {
  it("mergeIndexedNews prunes indexed rkeys, preserves all outstanding posts, and keeps descending createdAt order", () => {
    const coverage = new CoverageTracker();

    checkProperty(
      fc.property(
        fc.array(newsPostArb, { maxLength: 10 }),
        fc.array(newsPostArb, { maxLength: 10 }),
        (rawPending, rawIndexed) => {
          // Deduplicate by rkey within each source (ATProto rkeys are unique per repo).
          const dedup = (posts: NewsPost[]) => [
            ...new Map(posts.map((p) => [p.rkey, p])).values(),
          ];
          const pending = dedup(rawPending);
          const indexed = dedup(rawIndexed);

          const client = new QueryClient();
          client.setQueryData(pendingNewsKey(BBS_DID), pending);

          const merged = mergeIndexedNews(client, BBS_DID, indexed);
          const indexedRkeys = new Set(indexed.map((p) => p.rkey));
          const expectedOutstanding = pending.filter(
            (p) => !indexedRkeys.has(p.rkey),
          );

          if (pending.length === 0) coverage.hit("no-pending");
          else if (expectedOutstanding.length < pending.length)
            coverage.hit("pruned-some");
          else coverage.hit("pruned-none");

          // Every merged rkey must be unique and equal union of pending & indexed.
          expect(new Set(merged.map((p) => p.rkey)).size).toBe(merged.length);
          expect(new Set(merged.map((p) => p.rkey))).toEqual(
            new Set([...pending, ...indexed].map((p) => p.rkey)),
          );

          // Indexed version wins on collision.
          for (const item of indexed) {
            expect(merged.find((m) => m.rkey === item.rkey)).toEqual(item);
          }

          // When pending was non-empty, merged result must be sorted descending by createdAt.
          if (pending.length > 0) {
            for (let i = 1; i < merged.length; i++) {
              expect(
                merged[i - 1]!.createdAt.localeCompare(merged[i]!.createdAt),
              ).toBeGreaterThanOrEqual(0);
            }
          }

          // Cache retains only outstanding pending posts.
          expect(client.getQueryData(pendingNewsKey(BBS_DID))).toEqual(
            expectedOutstanding,
          );
          client.clear();
        },
      ),
      { numRuns: 200 },
    );

    coverage.assertCovered(["no-pending", "pruned-some", "pruned-none"], 5);
  });

  it("boardThreadsInfiniteQuery prunes only indexed URIs from the viewer's pending list and isolates viewers", async () => {
    await checkAsyncProperty(
      fc.asyncProperty(
        smallDidArb,
        fc.array(threadSummaryArb, { maxLength: 6 }),
        fc.array(threadSummaryArb, { maxLength: 6 }),
        async (viewerDid, pendingThreads, indexedThreads) => {
          const client = new QueryClient({
            defaultOptions: { queries: { retry: false } },
          });
          const otherViewer =
            viewerDid === "did:plc:alice" ? "did:plc:bob" : "did:plc:alice";

          client.setQueryData(
            pendingBoardThreadsKey(BBS_DID, "general", viewerDid),
            pendingThreads,
          );
          client.setQueryData(
            pendingBoardThreadsKey(BBS_DID, "general", otherViewer),
            pendingThreads,
          );

          hydrateThreadPageMock.mockResolvedValueOnce({
            threads: indexedThreads,
            cursor: null,
          });

          const readContext = {
            audience: "public" as const,
            viewerDid,
            moderation: {
              banRkeys: {},
              hideRkeys: {},
            },
          };
          await client.fetchInfiniteQuery(
            boardThreadsInfiniteQuery(BBS_DID, "general", readContext),
          );

          const indexedUris = new Set(indexedThreads.map((t) => t.uri));
          expect(
            client.getQueryData(
              pendingBoardThreadsKey(BBS_DID, "general", viewerDid),
            ),
          ).toEqual(pendingThreads.filter((t) => !indexedUris.has(t.uri)));

          // Other viewer's pending threads must never be touched.
          expect(
            client.getQueryData(
              pendingBoardThreadsKey(BBS_DID, "general", otherViewer),
            ),
          ).toEqual(pendingThreads);
          client.clear();
        },
      ),
      { numRuns: 60 },
    );
  });

  it("newsQuery merges pending posts strictly for the sysop viewer, never for other viewers", async () => {
    await checkAsyncProperty(
      fc.asyncProperty(
        smallDidArb,
        fc.array(newsPostArb, { minLength: 1, maxLength: 5 }),
        fc.array(newsPostArb, { maxLength: 5 }),
        async (viewerDid, rawPending, rawIndexed) => {
          const pending = [
            ...new Map(rawPending.map((p) => [p.rkey, p])).values(),
          ];
          const indexed = [
            ...new Map(rawIndexed.map((p) => [p.rkey, p])).values(),
          ];

          const client = new QueryClient({
            defaultOptions: { queries: { retry: false } },
          });
          client.setQueryData(pendingNewsKey(BBS_DID), pending);
          fetchNewsMock.mockResolvedValueOnce(indexed);

          const result = await client.fetchQuery(
            newsQuery(BBS_DID, {
              audience: viewerDid === BBS_DID ? "sysop" : "public",
              viewerDid,
              moderation: {
                banRkeys: {},
                hideRkeys: {},
              },
            }),
          );

          if (viewerDid === BBS_DID) {
            expect(new Set(result.map((p) => p.rkey))).toEqual(
              new Set([...pending, ...indexed].map((p) => p.rkey)),
            );
          } else {
            expect(result).toEqual(indexed);
            expect(client.getQueryData(pendingNewsKey(BBS_DID))).toEqual(
              pending,
            );
          }
          client.clear();
        },
      ),
      { numRuns: 60 },
    );
  });

  it("threadRefsQuery merges pending refs when not aborted", async () => {
    await checkAsyncProperty(
      fc.asyncProperty(
        fc.array(replyRefArb, { maxLength: 6 }),
        fc.array(replyRefArb, { maxLength: 6 }),
        smallRkeyArb,
        async (pending, indexed, rootRkey) => {
          const uri = `at://${BBS_DID}/${POST}/${rootRkey}`;
          const client = new QueryClient({
            defaultOptions: { queries: { retry: false } },
          });
          client.setQueryData(pendingReplyRefsKey(uri), pending);
          fetchThreadRefsMock.mockResolvedValueOnce({
            items: indexed,
            truncated: false,
          });

          const result = await client.fetchQuery(
            threadRefsQuery(uri, "public"),
          );
          const expectedUris = new Set([...indexed, ...pending].map(modelUri));
          expect(new Set(result.items.map(modelUri))).toEqual(expectedUris);
          client.clear();
        },
      ),
      { numRuns: 50 },
    );
  });
});
