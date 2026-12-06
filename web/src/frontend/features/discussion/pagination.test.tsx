// @vitest-environment jsdom
import { Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import fc from "fast-check";
import { afterEach, describe, expect, it, vi } from "vitest";
import { REPLIES_PER_PAGE, type ReplyRef } from "@atbbs/core/discussion";
import { POST } from "@atbbs/core";
import {
  clampPage,
  pageForReply,
  parsePageParam,
  refToUri,
  replyElementId,
  rkeyFromHash,
} from "./pagination";
import { useThreadReplies } from "./useThreadReplies";
import {
  checkAsyncProperty,
  checkProperty,
  CoverageTracker,
} from "../../../testing/praxis";
import { mountReact } from "../../../testing/dom";

const { fetchThreadRefsMock, hydrateReplyPageMock } = vi.hoisted(() => ({
  fetchThreadRefsMock: vi.fn(),
  hydrateReplyPageMock: vi.fn(),
}));

vi.mock("@atbbs/core/discussion", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@atbbs/core/discussion")>();
  return {
    ...actual,
    fetchThreadRefs: fetchThreadRefsMock,
    hydrateReplyPage: hydrateReplyPageMock,
  };
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("pagination pure properties", () => {
  it("parsePageParam always returns a safe positive integer", () => {
    const coverage = new CoverageTracker();
    const paramArb = fc.oneof(
      fc.constant(null),
      fc.constantFrom(
        "",
        "0",
        "-1",
        "1",
        "2",
        "007",
        "1.5",
        " 2 ",
        "9007199254740992",
        "Infinity",
        "NaN",
      ),
      fc.integer({ min: 1, max: 500 }).map(String),
      fc.string({ maxLength: 24 }),
    );

    checkProperty(
      fc.property(paramArb, (raw) => {
        const parsed = parsePageParam(raw);
        expect(Number.isSafeInteger(parsed)).toBe(true);
        expect(parsed).toBeGreaterThanOrEqual(1);

        if (raw !== null && /^\d+$/.test(raw)) {
          const n = Number(raw);
          if (Number.isSafeInteger(n) && n > 0) {
            expect(parsed).toBe(n);
            coverage.hit("valid-page");
            return;
          }
        }
        expect(parsed).toBe(1);
        coverage.hit("fallback-1");
      }),
      { numRuns: 300 },
    );

    coverage.assertCovered(["valid-page", "fallback-1"], 20);
  });

  it("clampPage always returns an integer within [1, max(1, ceil(max(0, total)/REPLIES_PER_PAGE))]", () => {
    const numberArb = fc.oneof(
      fc.integer({ min: -50, max: 300 }),
      fc.double({ noDefaultInfinity: false, noNaN: false }),
      fc.constantFrom(
        0,
        1,
        REPLIES_PER_PAGE - 1,
        REPLIES_PER_PAGE,
        REPLIES_PER_PAGE + 1,
        NaN,
        Infinity,
        -Infinity,
      ),
    );

    checkProperty(
      fc.property(numberArb, numberArb, (page, totalRefs) => {
        const clamped = clampPage(page, totalRefs);
        expect(Number.isInteger(clamped)).toBe(true);
        expect(clamped).toBeGreaterThanOrEqual(1);

        const safeTotal =
          Number.isFinite(totalRefs) && totalRefs > 0
            ? Math.floor(totalRefs)
            : 0;
        const maxPage = Math.max(1, Math.ceil(safeTotal / REPLIES_PER_PAGE));
        expect(clamped).toBeLessThanOrEqual(maxPage);
      }),
      { numRuns: 300 },
    );
  });

  it("pageForReply places every reply on the page whose slice contains it", () => {
    const refsArb = fc
      .integer({ min: 0, max: REPLIES_PER_PAGE * 3 + 5 })
      .map((count): ReplyRef[] =>
        Array.from({ length: count }, (_, idx) => ({
          did: `did:plc:u${idx % 4}`,
          collection: POST,
          rkey: `r${idx}`,
        })),
      );

    checkProperty(
      fc.property(refsArb, fc.integer({ min: 0, max: 200 }), (refs, pick) => {
        if (refs.length === 0) {
          expect(
            pageForReply(refs, "at://did:plc:u0/app.bbs.post/r0"),
          ).toBeNull();
          return;
        }
        const target = refs[pick % refs.length]!;
        const uri = refToUri(target);
        const page = pageForReply(refs, uri);
        expect(page).not.toBeNull();

        const start = (page! - 1) * REPLIES_PER_PAGE;
        const slice = refs.slice(start, start + REPLIES_PER_PAGE);
        expect(slice.map(refToUri)).toContain(uri);
        expect(
          pageForReply(refs, "at://did:plc:missing/app.bbs.post/nope"),
        ).toBeNull();
      }),
      { numRuns: 200 },
    );
  });

  it("rkeyFromHash only returns non-empty rkeys for #reply- hashes and replyElementId is injective", () => {
    const hashArb = fc.oneof(
      fc.constantFrom("", "#", "#reply", "#reply-", "#reply-abc", "#other-abc"),
      fc.string({ maxLength: 20 }).map((s) => `#reply-${s}`),
      fc.string({ maxLength: 20 }),
    );

    checkProperty(
      fc.property(hashArb, (hash) => {
        const rkey = rkeyFromHash(hash);
        if (rkey !== null) {
          expect(rkey.length).toBeGreaterThan(0);
          expect(hash).toBe(`#reply-${rkey}`);
        } else {
          expect(
            hash.startsWith("#reply-") && hash.length > "#reply-".length,
          ).toBe(false);
        }
      }),
      { numRuns: 200 },
    );

    const uriArb = fc
      .string({ minLength: 1, maxLength: 40 })
      .filter((s) => !/[\uD800-\uDFFF]/.test(s));
    checkProperty(
      fc.property(uriArb, uriArb, (a, b) => {
        if (a !== b) {
          expect(replyElementId(a)).not.toBe(replyElementId(b));
        }
      }),
      { numRuns: 200 },
    );
  });
});

describe("useThreadReplies stateful navigation model", () => {
  type NavOp =
    | { type: "setPage"; page: number }
    | { type: "scrollToReply"; index: number }
    | { type: "scrollToMissing" };

  it("matches page clamping, URL param cleanup, and single-scroll invariants across random navigation traces", async () => {
    const coverage = new CoverageTracker();
    const readContext = {
      audience: "public" as const,
      moderation: { banRkeys: {}, hideRkeys: {} },
    };

    const navOpArb: fc.Arbitrary<NavOp> = fc.oneof(
      fc.record({
        type: fc.constant("setPage" as const),
        page: fc.integer({ min: -2, max: 6 }),
      }),
      fc.record({
        type: fc.constant("scrollToReply" as const),
        index: fc.integer({ min: 0, max: REPLIES_PER_PAGE * 2 + 2 }),
      }),
      fc.constant({ type: "scrollToMissing" as const }),
    );

    const scenarioArb = fc.record({
      replyCount: fc.constantFrom(
        0,
        1,
        REPLIES_PER_PAGE,
        REPLIES_PER_PAGE + 1,
        REPLIES_PER_PAGE * 2 + 3,
      ),
      initialEntry: fc.constantFrom(
        "/thread",
        "/thread?page=2",
        "/thread?page=999",
        "/thread?page=abc",
        `/thread#reply-r${REPLIES_PER_PAGE}`,
        `/thread?reply=at://did:plc:u0/${POST}/r0`,
      ),
      ops: fc.array(navOpArb, { minLength: 1, maxLength: 10 }),
    });

    await checkAsyncProperty(
      fc.asyncProperty(
        scenarioArb,
        async ({ replyCount, initialEntry, ops }) => {
          const threadUri = `at://did:plc:sysop/${POST}/root`;
          const refs: ReplyRef[] = Array.from(
            { length: replyCount },
            (_, idx) => ({
              did: `did:plc:u${idx % 3}`,
              collection: POST,
              rkey: `r${idx}`,
            }),
          );

          fetchThreadRefsMock.mockResolvedValue({
            items: refs,
            truncated: false,
          });
          hydrateReplyPageMock.mockImplementation(
            async (_uri: string, pageRefs: ReplyRef[]) => ({
              replies: pageRefs.map((ref) => ({
                uri: refToUri(ref),
                did: ref.did,
                rkey: ref.rkey,
                handle: "u.test",
                body: ref.rkey,
                createdAt: "2026-01-01T00:00:00.000Z",
                attachments: [],
              })),
              missingCount: 0,
              totalRefCount: pageRefs.length,
            }),
          );

          const scrolledUris: string[] = [];
          let latestHook!: ReturnType<typeof useThreadReplies>;
          let latestLocation!: ReturnType<typeof useLocation>;

          function Harness() {
            const hook = useThreadReplies(threadUri, readContext);
            const loc = useLocation();
            latestHook = hook;
            latestLocation = loc;
            return (
              <div>
                {hook.replies.map((reply) => (
                  <div
                    key={reply.uri}
                    ref={(node) => {
                      if (node) {
                        node.scrollIntoView = () => {
                          scrolledUris.push(reply.uri);
                        };
                      }
                      hook.replyRef(reply.uri)?.(node);
                    }}
                  >
                    {reply.rkey}
                  </div>
                ))}
              </div>
            );
          }

          const queryClient = new QueryClient({
            defaultOptions: { queries: { retry: false } },
          });
          const tree = await mountReact(
            <QueryClientProvider client={queryClient}>
              <MemoryRouter initialEntries={[initialEntry]}>
                <Suspense fallback={<div>loading</div>}>
                  <Harness />
                </Suspense>
              </MemoryRouter>
            </QueryClientProvider>,
          );

          const flushTimer = async () => {
            const { act } = await import("react");
            await act(async () => {
              await new Promise((resolve) => setTimeout(resolve, 0));
            });
          };

          try {
            await flushTimer();
            const maxPages = Math.max(
              1,
              Math.ceil(replyCount / REPLIES_PER_PAGE),
            );

            const assertState = () => {
              expect(latestHook.totalPages).toBe(maxPages);
              expect(latestHook.page).toBeGreaterThanOrEqual(1);
              expect(latestHook.page).toBeLessThanOrEqual(maxPages);
              expect(latestHook.hasReplyRefs).toBe(replyCount > 0);
              const expectedSlice = refs.slice(
                (latestHook.page - 1) * REPLIES_PER_PAGE,
                latestHook.page * REPLIES_PER_PAGE,
              );
              expect(latestHook.replies.map((r) => r.uri)).toEqual(
                expectedSlice.map(refToUri),
              );
            };

            assertState();
            // If initial ?reply= matched an existing reply, it must have scrolled and stripped ?reply=.
            const initParams = new URLSearchParams(
              initialEntry.split("?")[1] ?? "",
            );
            const initReply = initParams.get("reply");
            if (initReply && refs.some((r) => refToUri(r) === initReply)) {
              expect(scrolledUris).toContain(initReply);
              expect(
                new URLSearchParams(latestLocation.search).has("reply"),
              ).toBe(false);
              coverage.hit("initial-reply-scrolled");
            }

            for (const op of ops) {
              const scrollCountBefore = scrolledUris.length;
              if (op.type === "setPage") {
                const { act } = await import("react");
                await act(async () => {
                  latestHook.setPage(op.page);
                });
                const expectedPage = clampPage(op.page, replyCount);
                expect(latestHook.page).toBe(expectedPage);
                const search = new URLSearchParams(latestLocation.search);
                expect(search.has("reply")).toBe(false);
                if (expectedPage === 1) {
                  expect(search.has("page")).toBe(false);
                } else {
                  expect(search.get("page")).toBe(String(expectedPage));
                }
                coverage.hit("setPage");
              } else if (op.type === "scrollToReply") {
                if (replyCount === 0) continue;
                const targetRef = refs[op.index % replyCount]!;
                const targetUri = refToUri(targetRef);
                const { act } = await import("react");
                await act(async () => {
                  latestHook.scrollToReply(targetUri);
                });
                await flushTimer();
                const expectedPage = pageForReply(refs, targetUri)!;
                expect(latestHook.page).toBe(expectedPage);
                expect(scrolledUris.length).toBe(scrollCountBefore + 1);
                expect(scrolledUris[scrolledUris.length - 1]).toBe(targetUri);
                expect(
                  new URLSearchParams(latestLocation.search).has("reply"),
                ).toBe(false);
                coverage.hit("scrollToReply");
              } else {
                const pageBefore = latestHook.page;
                const { act } = await import("react");
                await act(async () => {
                  latestHook.scrollToReply(
                    "at://did:plc:nobody/app.bbs.post/missing",
                  );
                });
                expect(latestHook.page).toBe(pageBefore);
                expect(scrolledUris.length).toBe(scrollCountBefore);
                coverage.hit("scrollToMissing");
              }
              assertState();
            }
          } finally {
            await tree.unmount();
            queryClient.clear();
          }
        },
      ),
      { numRuns: 24, maxRuns: 40 },
    );

    coverage.assertCovered(
      ["setPage", "scrollToReply", "scrollToMissing", "initial-reply-scrolled"],
      1,
    );
  });

  it("regression: strips initial ?reply= without triggering React Router early-navigate warnings", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const threadUri = `at://did:plc:sysop/${POST}/root`;
    const ref: ReplyRef = { did: "did:plc:u0", collection: POST, rkey: "r0" };
    const uri = refToUri(ref);

    fetchThreadRefsMock.mockResolvedValue({ items: [ref], truncated: false });
    hydrateReplyPageMock.mockResolvedValue({
      replies: [
        {
          uri,
          did: ref.did,
          rkey: ref.rkey,
          handle: "u.test",
          body: "hi",
          createdAt: "2026-01-01T00:00:00.000Z",
          attachments: [],
        },
      ],
      missingCount: 0,
      totalRefCount: 1,
    });

    let latestSearch = "";
    function Harness() {
      const hook = useThreadReplies(threadUri, {
        audience: "public",
        moderation: { banRkeys: {}, hideRkeys: {} },
      });
      latestSearch = useLocation().search;
      return (
        <div>
          {hook.replies.map((reply) => (
            <div
              key={reply.uri}
              ref={(node) => {
                if (node) node.scrollIntoView = () => {};
                hook.replyRef(reply.uri)?.(node);
              }}
            >
              {reply.rkey}
            </div>
          ))}
        </div>
      );
    }

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const tree = await mountReact(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter
          initialEntries={[`/thread?reply=${encodeURIComponent(uri)}`]}
        >
          <Suspense fallback={<div>loading</div>}>
            <Harness />
          </Suspense>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    try {
      const { act } = await import("react");
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(new URLSearchParams(latestSearch).has("reply")).toBe(false);
      expect(warnSpy).not.toHaveBeenCalled();
      expect(errSpy).not.toHaveBeenCalled();
    } finally {
      await tree.unmount();
      queryClient.clear();
    }
  });

  it("regression: clampPage and rkeyFromHash handle NaN, fractional pages, and empty #reply-", () => {
    expect(clampPage(Number.NaN, 0)).toBe(1);
    expect(clampPage(1.8, 100)).toBe(1);
    expect(clampPage(2, Number.NaN)).toBe(1);
    expect(rkeyFromHash("#reply-")).toBeNull();
  });
});
