import type { ReactNode } from "react";
import { useLoaderData } from "react-router-dom";
import { useAuth, type AuthUser } from "../auth";

export default function AccountRoute({ children }: { children: ReactNode }) {
  const { user: loadedUser } = useLoaderData() as { user: AuthUser };
  const { user } = useAuth();

  // Prevent an editor loaded for one account from using another account's writer.
  return user?.did === loadedUser.did ? children : null;
}
