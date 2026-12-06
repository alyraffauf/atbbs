// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { fetchProfile } from "@atbbs/core/profile";
import ProfilePage from "./ProfilePage";

vi.mock("@atbbs/core/profile", () => ({ fetchProfile: vi.fn() }));
vi.mock("../../auth/auth", () => ({
  useAuth: () => ({
    user: { did: "did:plc:alice", handle: "alice.test" },
    writer: { saveProfile: vi.fn() },
  }),
}));

it("withholds editing while loading and distinguishes a failed read from a missing profile", async () => {
  let failRead!: (reason: Error) => void;
  vi.mocked(fetchProfile)
    .mockReturnValueOnce(
      new Promise((_, reject) => {
        failRead = reject;
      }),
    )
    .mockResolvedValueOnce(null);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const container = document.createElement("div");
  const root = createRoot(container);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

  try {
    await act(() =>
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={["/alice.test"]}>
            <Routes>
              <Route path="/:handle" element={<ProfilePage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      ),
    );
    expect(container.querySelector("button")).toBeNull();
    expect(container.textContent).not.toContain("Profile not found");

    await act(() => failRead(new Error("offline")));
    await act(() =>
      vi.waitFor(() =>
        expect(client.getQueryState(["profile", "alice.test"])?.status).toBe(
          "error",
        ),
      ),
    );
    await vi.waitFor(() =>
      expect(container.querySelector('[role="alert"]')).not.toBeNull(),
    );
    expect(container.textContent).not.toContain("Profile not found");

    await act(() => container.querySelector("button")!.click());
    await vi.waitFor(() =>
      expect(container.textContent).toContain("Profile not found"),
    );
    expect(container.querySelector("button")).toBeNull();
  } finally {
    await act(() => root.unmount());
    client.clear();
    vi.unstubAllGlobals();
  }
});
