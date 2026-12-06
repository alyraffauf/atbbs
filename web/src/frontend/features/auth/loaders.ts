import { redirect } from "react-router-dom";
import { ensureAuthReady, getCurrentUser } from "./auth";

export async function requireAuth(
  request: Request,
  getHash?: () => string | undefined,
) {
  await ensureAuthReady();
  const user = getCurrentUser();
  if (!user) {
    const url = new URL(request.url);
    const next = url.pathname + url.search + (getHash?.() ?? url.hash);
    throw redirect("/?" + new URLSearchParams({ login: "1", next }));
  }
  return user;
}
