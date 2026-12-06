/** Shared browser session for route loaders and React components. */

import { useSyncExternalStore } from "react";
import { Client } from "@atcute/client";
import {
  createAuthorizationUrl,
  deleteStoredSession,
  finalizeAuthorization,
  getSession,
  OAuthUserAgent,
} from "@atcute/oauth-browser-client";
import { resolveIdentity } from "@atbbs/core/identity";
import { createAtbbsWriterForSession, type AtbbsWriter } from "@atbbs/core";
import { IDENTITY_TIMEOUT_MS, initOAuth } from "./browserOAuth";

import { localReturnPath, loginReturnPath } from "./returnPath";

export interface AuthUser {
  did: string;
  handle: string;
  pdsUrl: string;
}

type Status = "loading" | "signedIn" | "signedOut";

type Did = `did:${string}:${string}`;

const CURRENT_DID_KEY = "atbbs:current-did";
const IDENTITY_KEY = "atbbs:identity-v1";
const POST_LOGIN_KEY = "atbbs:post-login-redirect";

// Intentionally outside React so both components (useAuth) and route
// loaders (ensureAuthReady/getCurrentUser) can read it.

let status: Status = "loading";
let currentUser: AuthUser | null = null;
let currentWriter: AtbbsWriter | null = null;
let currentClient: Client | null = null;

let initPromise: Promise<void> | null = null;
let callbackPromise: Promise<void> | null = null;
let accountGeneration = 0;
let sessionWrites = Promise.resolve();

function serializeSessionWrite(write: () => Promise<void>) {
  const pending = sessionWrites.then(write);
  sessionWrites = pending.catch(() => {});
  return pending;
}

const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((fn) => fn());
}

function subscribeToChanges(callback: () => void) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

function readStoredDid(): string | null {
  try {
    return localStorage.getItem(CURRENT_DID_KEY);
  } catch {
    return null;
  }
}

function cacheIdentity(user: AuthUser) {
  try {
    localStorage.setItem(IDENTITY_KEY, JSON.stringify({ version: 1, ...user }));
  } catch {
    // The current session can still run without the cache.
  }
}

async function resolveUser(user: AuthUser): Promise<AuthUser> {
  try {
    const doc = await resolveIdentity(user.did, {
      timeoutMs: IDENTITY_TIMEOUT_MS,
    });
    return { ...user, handle: doc.handle, pdsUrl: doc.pds ?? user.pdsUrl };
  } catch {
    return user;
  }
}

async function setSignedIn(
  oauthAgent: OAuthUserAgent,
  operation: {
    generation: number;
    storedDid: string | null;
    remember: boolean;
  },
) {
  if (operation.generation !== accountGeneration) return;
  const did = oauthAgent.sub;
  let fallback: AuthUser = { did, handle: did, pdsUrl: "" };
  try {
    const stored = JSON.parse(localStorage.getItem(IDENTITY_KEY) ?? "null");
    if (stored?.version === 1 && stored.did === did) {
      fallback = { did, handle: stored.handle, pdsUrl: stored.pdsUrl };
    }
  } catch {
    // Use the DID if the cache is unavailable.
  }
  const user = await resolveUser(fallback);
  if (
    operation.generation !== accountGeneration ||
    readStoredDid() !== operation.storedDid
  )
    return;

  currentClient = new Client({ handler: oauthAgent });
  currentWriter = createAtbbsWriterForSession(currentClient, did, user.pdsUrl);
  currentUser = user;
  status = "signedIn";
  if (user !== fallback) cacheIdentity(user);
  if (operation.remember) {
    try {
      localStorage.setItem(CURRENT_DID_KEY, did);
    } catch {
      // The current session can still run without the saved DID.
    }
  }
  notifyListeners();
}

async function retryIdentityIfUnresolved() {
  const user = currentUser;
  const client = currentClient;
  if (!user || !client || (user.handle !== user.did && user.pdsUrl)) return;
  const generation = accountGeneration;
  const storedDid = readStoredDid();
  const resolved = await resolveUser(user);
  if (
    generation !== accountGeneration ||
    readStoredDid() !== storedDid ||
    currentUser !== user ||
    resolved === user
  )
    return;

  currentWriter = createAtbbsWriterForSession(
    client,
    user.did,
    resolved.pdsUrl,
  );
  currentUser = resolved;
  cacheIdentity(resolved);
  notifyListeners();
}

function clearAccount(nextStatus: Status) {
  currentUser = null;
  currentWriter = null;
  currentClient = null;
  status = nextStatus;
}

async function restoreSession(did: string, generation: number): Promise<void> {
  try {
    await initOAuth();
    if (generation !== accountGeneration || readStoredDid() !== did) return;
    const session = await getSession(did as Did, { allowStale: true });
    await setSignedIn(new OAuthUserAgent(session), {
      generation,
      storedDid: did,
      remember: false,
    });
  } catch (error) {
    if (generation !== accountGeneration || readStoredDid() !== did) return;
    console.warn("Could not resume OAuth session:", error);
    clearAccount("signedOut");
    notifyListeners();
  }
}

function restoreStoredAccount() {
  const generation = ++accountGeneration;
  callbackPromise = null;
  const did = readStoredDid();
  clearAccount(did ? "loading" : "signedOut");
  initPromise = did ? restoreSession(did, generation) : Promise.resolve();
  notifyListeners();
}

/** Waits for the latest account transition, including one started during restore. */
export async function ensureAuthReady(): Promise<void> {
  if (!initPromise) restoreStoredAccount();
  let pending;
  do {
    pending = initPromise;
    await pending;
  } while (pending !== initPromise);
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible")
      void retryIdentityIfUnresolved();
  });
  window.addEventListener("storage", (event) => {
    if (
      event.storageArea === localStorage &&
      (event.key === CURRENT_DID_KEY || event.key === null)
    ) {
      restoreStoredAccount();
    }
  });
}

void ensureAuthReady();

export function getCurrentUser(): AuthUser | null {
  return currentUser;
}

async function login(handle: string): Promise<void> {
  const generation = accountGeneration;
  const destination = loginReturnPath(new URL(window.location.href));
  const scope = await initOAuth();
  const url = await createAuthorizationUrl({
    target: { type: "account", identifier: handle as `${string}.${string}` },
    scope,
  });

  if (generation !== accountGeneration) {
    throw new Error("Account changed while starting sign-in");
  }
  try {
    sessionStorage.setItem(POST_LOGIN_KEY, destination);
  } catch {
    // Sign-in can still return to the home page.
  }
  window.location.assign(url);
}

/** Returns (and clears) the path we stashed before the OAuth redirect. */
export function takePostLoginRedirect(): string | null {
  try {
    const path = sessionStorage.getItem(POST_LOGIN_KEY);
    sessionStorage.removeItem(POST_LOGIN_KEY);
    return localReturnPath(path, location.origin);
  } catch {
    return null;
  }
}

/** Exchanges the OAuth code for a session. Safe to call twice (StrictMode). */
export function completeAuthCallback(): Promise<void> {
  if (callbackPromise) return callbackPromise;
  const generation = ++accountGeneration;
  const storedDid = readStoredDid();
  clearAccount("loading");
  const pending = serializeSessionWrite(async () => {
    if (generation !== accountGeneration) return;
    await initOAuth();
    if (generation !== accountGeneration || readStoredDid() !== storedDid)
      return;

    const fromQuery = new URLSearchParams(location.search);
    const fromHash = new URLSearchParams(location.hash.slice(1));
    const params =
      fromQuery.get("code") || fromQuery.get("error") ? fromQuery : fromHash;

    if (!params.get("code") && !params.get("error")) {
      throw new Error("OAuth callback missing code/error parameter");
    }

    // Scrub the code from the URL so a refresh doesn't re-exchange.
    history.replaceState(history.state, "", location.pathname);

    const { session } = await finalizeAuthorization(params);
    await setSignedIn(new OAuthUserAgent(session), {
      generation,
      storedDid,
      remember: true,
    });
  });
  callbackPromise = pending;
  initPromise = pending.catch(() => {
    if (callbackPromise === pending) callbackPromise = null;
    if (generation === accountGeneration) restoreStoredAccount();
  });
  notifyListeners();
  return pending;
}

async function logout(): Promise<void> {
  const did = currentUser?.did ?? readStoredDid();
  const storedDid = readStoredDid();
  ++accountGeneration;
  callbackPromise = null;
  if (!did || did === storedDid) {
    try {
      localStorage.removeItem(CURRENT_DID_KEY);
      localStorage.removeItem(IDENTITY_KEY);
    } catch {
      // Clear this tab even if storage is unavailable.
    }
  }
  clearAccount("signedOut");
  initPromise = Promise.resolve();
  const cleanup = serializeSessionWrite(async () => {
    if (!did) return;
    try {
      const session = await getSession(did as Did, { allowStale: true });
      await new OAuthUserAgent(session).signOut();
    } catch {
      deleteStoredSession(did as Did);
    }
  });
  notifyListeners();
  await cleanup.catch(() => {});
}

export interface AuthSnapshot {
  status: Status;
  user: AuthUser | null;
  writer: AtbbsWriter | null;
}

// useSyncExternalStore compares snapshots with Object.is, so we must
// return a NEW object whenever any field changes. If we mutated the same
// object in place, React would never see the change.
let cachedSnapshot: AuthSnapshot = {
  status,
  user: currentUser,
  writer: currentWriter,
};

function getSnapshot(): AuthSnapshot {
  if (
    cachedSnapshot.status !== status ||
    cachedSnapshot.user !== currentUser ||
    cachedSnapshot.writer !== currentWriter
  ) {
    cachedSnapshot = {
      status,
      user: currentUser,
      writer: currentWriter,
    };
  }
  return cachedSnapshot;
}

export function subscribeAuth(
  listener: (snapshot: AuthSnapshot) => void,
): () => void {
  return subscribeToChanges(() => listener(getSnapshot()));
}

export function useAuth() {
  const snapshot = useSyncExternalStore(
    subscribeToChanges,
    getSnapshot,
    getSnapshot,
  );
  return { ...snapshot, login, logout };
}
