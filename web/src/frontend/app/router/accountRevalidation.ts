import type { RouterState } from "react-router-dom";
import { subscribeAuth, type AuthUser } from "../../features/auth/auth";

interface AccountRouter {
  state: Pick<RouterState, "navigation" | "matches" | "loaderData">;
  revalidate: () => Promise<void>;
}

export function syncAccountRoutesWithAuth(
  targetRouter: AccountRouter,
  subscribe: typeof subscribeAuth = subscribeAuth,
): () => void {
  return subscribe((snapshot) => {
    if (snapshot.status === "loading") return;
    if (targetRouter.state.navigation.state !== "idle") return;
    const mismatched = targetRouter.state.matches.some((match) => {
      const handle = match.route.handle as
        { requiresAccount?: boolean } | undefined;
      if (!handle?.requiresAccount) return false;
      const data = targetRouter.state.loaderData[match.route.id] as
        { user?: AuthUser } | undefined;
      return data?.user?.did !== snapshot.user?.did;
    });
    if (mismatched) void targetRouter.revalidate();
  });
}
