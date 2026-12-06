import { useEffect, type ReactNode } from "react";
import { useLoaderData, useRevalidator } from "react-router-dom";
import { useAuth, type AuthUser } from "../auth";

export default function AccountRoute({ children }: { children: ReactNode }) {
  const { user: loadedUser } = useLoaderData() as { user: AuthUser };
  const { status, user } = useAuth();
  const { revalidate } = useRevalidator();
  const matchesAccount = user?.did === loadedUser.did;

  useEffect(() => {
    if (status !== "loading" && !matchesAccount) void revalidate();
  }, [matchesAccount, status, user?.did, revalidate]);

  // Prevent an editor loaded for one account from using another account's writer.
  return matchesAccount ? children : null;
}
