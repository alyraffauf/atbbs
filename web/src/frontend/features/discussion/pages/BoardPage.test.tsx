// @vitest-environment jsdom
import { createRoot } from "react-dom/client";
import { act } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { hydrateThreadPage } from "@atbbs/core/discussion";
import { fetchBBSModeration } from "@atbbs/core/moderation";
import BoardPage from "./BoardPage";
import { bbsModerationQuery } from "../../moderation/queries";
import type { BoardLoaderData } from "../../../app/router/loaders/content";

vi.mock("../../auth/auth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("@atbbs/core/discussion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@atbbs/core/discussion")>()),
  hydrateThreadPage: vi.fn(),
}));
vi.mock("@atbbs/core/moderation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@atbbs/core/moderation")>()),
  fetchBBSModeration: vi.fn(),
}));

it("refreshes a mounted board when policy changes and shows a bumped thread once", async () => {
  const did = "did:plc:sysop";
  const pds = "https://pds.example";
  const emptyPolicy = { banRkeys: {}, hideRkeys: {} };
  const createdAt = "2026-01-01T00:00:00Z";
  const board = {
    slug: "general",
    name: "General",
    description: "",
    createdAt,
  };
  const thread = {
    uri: "at://did:plc:writer/xyz.atbbs.post/thread",
    did: "did:plc:writer",
    handle: "writer.example",
    rkey: "thread",
    title: "Thread title",
    body: "Thread preview",
    createdAt,
    lastActivityAt: createdAt,
    replyCount: 0,
    participants: [],
  };
  const handle = "sysop.example";
  const loaderData: BoardLoaderData = {
    handle,
    board,
    bbs: {
      identity: { did, handle, pds },
      site: {
        name: "Community",
        description: "",
        intro: "",
        createdAt,
        boards: [board],
      },
    },
    readContext: { audience: "public", moderation: emptyPolicy },
  };
  vi.mocked(fetchBBSModeration).mockResolvedValue(emptyPolicy);
  const readPage = vi
    .mocked(hydrateThreadPage)
    .mockImplementation(async (_did, _slug, options) => ({
      threads: options?.moderation?.hideRkeys[thread.uri] ? [] : [thread],
      cursor: options?.cursor ? null : "next",
    }));
  const policyKey = bbsModerationQuery(pds, did).queryKey;
  const client = new QueryClient();
  const router = createMemoryRouter(
    [
      {
        path: "/",
        id: "board",
        loader: () => loaderData,
        element: <BoardPage />,
      },
    ],
    {
      hydrationData: { loaderData: { board: loaderData } },
    },
  );
  const container = document.createElement("div");
  const root = createRoot(container);
  const threadLinks = () => container.querySelectorAll("a[href*='/thread/']");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

  try {
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <RouterProvider router={router} />
        </QueryClientProvider>,
      ),
    );
    await vi.waitFor(() => expect(threadLinks()).toHaveLength(1));
    const next = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.includes("next page"),
    );
    expect(next).toBeDefined();
    await act(async () => next?.click());
    await vi.waitFor(() => expect(next?.isConnected).toBe(false));
    expect(threadLinks()).toHaveLength(1);

    const hiddenPolicy = {
      ...emptyPolicy,
      hideRkeys: { [thread.uri]: ["hide"] },
    };
    await act(async () => client.setQueryData(policyKey, hiddenPolicy));
    await vi.waitFor(() =>
      expect(readPage).toHaveBeenCalledWith(
        did,
        board.slug,
        expect.objectContaining({ moderation: hiddenPolicy }),
      ),
    );
    expect(threadLinks()).toHaveLength(0);
    expect(container.textContent).not.toContain(thread.body);

    readPage.mockClear();
    await act(async () => client.setQueryData(policyKey, emptyPolicy));
    await vi.waitFor(() =>
      expect(readPage).toHaveBeenCalledWith(
        did,
        board.slug,
        expect.objectContaining({ moderation: emptyPolicy }),
      ),
    );
    await vi.waitFor(() => expect(threadLinks()).toHaveLength(1));
  } finally {
    await act(async () => root.unmount());
    client.clear();
    router.dispose();
    vi.unstubAllGlobals();
  }
});
