import { afterEach, expect, it, vi } from "vitest";
import { createMemoryRouter } from "react-router-dom";
import { NoBBSError, resolveCommunity } from "@atbbs/core/community";
import type { Community } from "@atbbs/core/community";
import { queryClient } from "../../queryClient";
import { invalidateCommunityReads } from "../../../features/community/cache";
import { boardLoader, communityLoader } from "./content";
import { requireNoBBSLoader, requireSysopBBSLoader } from "./account";

const user = { did: "did:plc:sysop", handle: "sysop.example" };

vi.mock("@atbbs/core/community", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@atbbs/core/community")>()),
  resolveCommunity: vi.fn(),
}));
vi.mock("../../../features/auth/auth", () => ({
  ensureAuthReady: async () => {},
  getCurrentUser: () => user,
}));
vi.mock("@atbbs/core/moderation", () => ({
  fetchBBSModeration: async () => ({ banRkeys: {}, hideRkeys: {} }),
}));

afterEach(() => queryClient.clear());

it("opens a newly saved board, reopens the current edit, and allows create after deletion", async () => {
  const community = {
    identity: { ...user, pds: "https://pds.example" },
    site: { boards: [{ slug: "general" }] },
  } as Community;
  const resolve = vi.mocked(resolveCommunity).mockResolvedValue(community);
  const router = createMemoryRouter([
    { path: "/", id: "home" },
    { path: "/account/edit", id: "edit", loader: requireSysopBBSLoader },
    { path: "/account/create", id: "create", loader: requireNoBBSLoader },
    { path: "/bbs/:handle", id: "community", loader: communityLoader },
    { path: "/bbs/:handle/board/:slug", id: "board", loader: boardLoader },
  ]);

  try {
    await router.navigate("/account/edit");
    expect(router.state.loaderData.edit.bbs.site.boards).toHaveLength(1);

    const newBoard = {
      slug: "new",
      name: "New",
      description: "",
      createdAt: "2026-01-01T00:00:00Z",
    };
    const saved = {
      ...community,
      site: { ...community.site, boards: [...community.site.boards, newBoard] },
    };
    // The public index still has the old site while the owner’s PDS has the edit.
    resolve.mockImplementation(async (_handle, options) =>
      options?.recordSource === "pds" ? saved : community,
    );
    await invalidateCommunityReads(user);
    await router.navigate("/bbs/sysop.example");
    await router.navigate("/bbs/sysop.example/board/new");
    expect(router.state.loaderData.board.board).toEqual(newBoard);
    await router.navigate("/account/edit");
    expect(router.state.loaderData.edit.bbs.site.boards).toContainEqual(
      newBoard,
    );

    resolve.mockRejectedValue(new NoBBSError());
    await invalidateCommunityReads(user);
    await router.navigate("/account/edit");
    expect(router.state.location.pathname).toBe("/account/create");
    expect(router.state.errors).toBeNull();
  } finally {
    router.dispose();
  }
});
