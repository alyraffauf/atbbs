// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { POST } from "@atbbs/core";
import { fetchThreadRefs, hydrateReplyPage } from "@atbbs/core/discussion";
import { act, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { refToUri, replyElementId } from "./pagination";
import { useThreadMutations } from "./useThreadMutations";
import { useThreadReplies } from "./useThreadReplies";

vi.mock("@atbbs/core/discussion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@atbbs/core/discussion")>()),
  fetchThreadRefs: vi.fn(),
  hydrateReplyPage: vi.fn(),
}));

const createReply = vi.hoisted(() => vi.fn());
vi.mock("../auth/auth", () => ({
  useAuth: () => ({
    user: { did: "did:plc:first", pdsUrl: "https://pds.example" },
    writer: { createReply },
  }),
}));

it.each([19, 20])(
  "jumps to parent and legacy links, then posts without hiding the thread (%i refs)",
  async (count) => {
    const showFallback = vi.fn();
    const firstAuthor = "did:plc:first";
    const otherAuthor = "did:plc:other";
    const refs = Array.from({ length: count }, (_, index) => ({
      did: index === 10 ? otherAuthor : firstAuthor,
      rkey: index === 10 ? "0" : String(index),
      collection: POST,
    }));
    const target = refToUri(refs[10]);
    const legacyTarget = refToUri(refs[1]);
    const threadUri = `at://${firstAuthor}/${POST}/thread`;
    const createdUri = `at://${firstAuthor}/${POST}/new`;
    createReply.mockResolvedValue({
      did: firstAuthor,
      rkey: "new",
      uri: createdUri,
    });
    vi.mocked(fetchThreadRefs).mockResolvedValue({
      items: refs,
      truncated: false,
      nextCursor: null,
    });
    vi.mocked(hydrateReplyPage).mockImplementation(
      async (_thread, pageRefs) => ({
        parentReplies: {},
        replies: pageRefs.map((ref) => ({
          ...ref,
          uri: refToUri(ref),
          pds: "https://pds.example",
          handle: "writer.example",
          body: "",
          createdAt: "",
          parent: null,
          parentRkey: null,
          attachments: [],
        })),
      }),
    );

    const scroll = vi.fn(function (this: HTMLElement) {
      return this.id;
    });
    function Replies() {
      const readContext = {
        audience: "public" as const,
        moderation: { banRkeys: {}, hideRkeys: {} },
      };
      const { replies, scrollToReply, setPage, replyRef } = useThreadReplies(
        threadUri,
        readContext,
      );
      const mutations = useThreadMutations({
        bbs: {
          identity: {
            did: firstAuthor,
            handle: "writer.example",
            pds: "https://pds.example",
          },
          site: {
            name: "Community",
            description: "",
            intro: "",
            createdAt: "",
            boards: [],
          },
        },
        thread: {
          uri: threadUri,
          did: firstAuthor,
          rkey: "thread",
          authorHandle: "writer.example",
          authorPds: "https://pds.example",
          title: "Thread",
          body: "",
          createdAt: "",
          boardSlug: "general",
        },
        handle: "writer.example",
        readContext,
        scrollToReply,
        onReplyCreated: () => {},
      });
      return (
        <>
          <button onClick={() => scrollToReply(target)}>Parent</button>
          <button onClick={() => setPage(2)}>Page 2</button>
          <button
            onClick={() =>
              mutations.createReply.mutate({
                body: "New reply",
                files: [],
                submission: {
                  rkey: "new",
                  createdAt: "2026-01-01T00:00:00.000Z",
                },
                parent: null,
                parentRkey: null,
              })
            }
          >
            Post
          </button>
          {replies.map((reply) => {
            const targetRef = replyRef(reply.uri);
            return (
              <div
                key={reply.uri}
                id={replyElementId(reply.uri)}
                ref={(node) => {
                  if (node) node.scrollIntoView = scroll;
                  targetRef?.(node);
                }}
              />
            );
          })}
        </>
      );
    }

    const client = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity } },
    });
    const router = createMemoryRouter([
      {
        path: "/",
        element: (
          <Suspense
            fallback={
              <div
                ref={(node) => {
                  if (node) showFallback();
                }}
              />
            }
          >
            <Replies />
          </Suspense>
        ),
      },
    ]);
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    try {
      await act(async () => {
        root.render(
          <QueryClientProvider client={client}>
            <RouterProvider router={router} />
          </QueryClientProvider>,
        );
      });
      await vi.waitFor(() =>
        expect(container.querySelector("button")).toBeTruthy(),
      );
      await act(async () => container.querySelector("button")!.click());
      await vi.waitFor(() =>
        expect(scroll).toHaveReturnedWith(replyElementId(target)),
      );
      expect(router.state.location.search).toBe("?page=2");
      expect(scroll).toHaveBeenCalledTimes(1);

      await act(async () => {
        await router.navigate("/#reply-1");
      });
      expect(scroll).toHaveLastReturnedWith(replyElementId(legacyTarget));
      await act(async () => container.querySelectorAll("button")[1].click());
      expect(router.state.location.hash).toBe("");
      expect(router.state.location.search).toBe("?page=2");
      expect(scroll).toHaveBeenCalledTimes(2);

      showFallback.mockClear();
      await act(async () => container.querySelectorAll("button")[2].click());
      await vi.waitFor(() =>
        expect(scroll).toHaveLastReturnedWith(replyElementId(createdUri)),
      );
      expect(router.state.location.search).toBe(
        count === 20 ? "?page=3" : "?page=2",
      );
      expect(showFallback).not.toHaveBeenCalled();
    } finally {
      await act(async () => root.unmount());
      router.dispose();
      client.clear();
      container.remove();
      vi.unstubAllGlobals();
    }
  },
);
