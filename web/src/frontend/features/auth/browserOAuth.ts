import { configureOAuth } from "@atcute/oauth-browser-client";
import type { ActorResolver, ResolvedActor } from "@atcute/identity-resolver";
import type { ActorIdentifier } from "@atcute/lexicons/syntax";
import { fetchJson } from "@atbbs/atproto";
import { resolveIdentity } from "@atbbs/core/identity";

export const IDENTITY_TIMEOUT_MS = 5_000;

class LoginIdentityError extends Error {}

export function loginErrorMessage(error: unknown) {
  return error instanceof LoginIdentityError
    ? "Couldn’t resolve that handle. Check the spelling or try again."
    : "Couldn’t start sign-in. Try again.";
}

/** OAuth resolves the submitted identifier through Slingshot. */
class SlingshotActorResolver implements ActorResolver {
  async resolve(actor: ActorIdentifier): Promise<ResolvedActor> {
    const doc = await resolveIdentity(actor, {
      timeoutMs: IDENTITY_TIMEOUT_MS,
    }).catch((cause: unknown) => {
      throw new LoginIdentityError("Identity lookup failed", { cause });
    });
    if (!doc.pds) throw new LoginIdentityError(`No PDS for ${actor}`);
    return {
      did: doc.did as ResolvedActor["did"],
      handle: doc.handle as ResolvedActor["handle"],
      pds: doc.pds,
    };
  }
}

let oauthConfiguration: Promise<string> | undefined;

function parseClientMetadata(value: unknown) {
  if (!value || typeof value !== "object") {
    throw new Error("OAuth client metadata must be an object.");
  }
  const metadata = value as Record<string, unknown>;
  const redirectUri = Array.isArray(metadata.redirect_uris)
    ? metadata.redirect_uris[0]
    : undefined;
  if (
    typeof metadata.client_id !== "string" ||
    typeof redirectUri !== "string" ||
    typeof metadata.scope !== "string" ||
    !metadata.scope
  ) {
    throw new Error("OAuth client metadata is invalid.");
  }

  try {
    new URL(metadata.client_id);
    new URL(redirectUri);
  } catch {
    throw new Error("OAuth client metadata contains an invalid URL.");
  }
  return {
    clientId: metadata.client_id,
    redirectUri,
    scope: metadata.scope,
  };
}

export function initOAuth(): Promise<string> {
  oauthConfiguration ??= configureBrowserOAuth().catch((error: unknown) => {
    oauthConfiguration = undefined;
    throw error;
  });
  return oauthConfiguration;
}

async function configureBrowserOAuth() {
  const { clientId, redirectUri, scope } = parseClientMetadata(
    await fetchJson<unknown>("/client-metadata.json", { timeoutMs: 5_000 }),
  );

  configureOAuth({
    metadata: { client_id: clientId, redirect_uri: redirectUri },
    identityResolver: new SlingshotActorResolver(),
  });
  return scope;
}
