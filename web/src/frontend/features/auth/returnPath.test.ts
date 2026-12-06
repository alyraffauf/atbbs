import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  bbsUrl,
  boardUrl,
  newsUrl,
  profileUrl,
  threadUrl,
} from "../../app/router/urls";
import { localReturnPath, loginReturnPath } from "./returnPath";
import { checkProperty, CoverageTracker } from "../../../testing/praxis";
import { adversarialPathArb } from "../../../testing/generators";

const ORIGIN = "https://atbbs.example";

/**
 * Independent security oracle for local return paths:
 * every accepted path must stay on ORIGIN, remain rooted at a single "/",
 * never decode/normalize to /oauth (or /oauth/...), and never throw.
 */
function assertSafeLocalReturn(result: string | null, origin: string): void {
  if (result === null) return;
  expect(result.startsWith("/")).toBe(true);
  expect(result.startsWith("//")).toBe(false);

  const parsed = new URL(result, origin);
  expect(parsed.origin).toBe(origin);
  expect(parsed.pathname.startsWith("//")).toBe(false);
  expect(parsed.pathname + parsed.search + parsed.hash).toBe(result);

  // Decode up to 2 rounds and normalize dot segments against origin to ensure
  // no encoded or dot-segment bypass can target /oauth.
  const decodedOnce = decodeURIComponent(parsed.pathname);
  const normalizedDecoded = new URL(decodedOnce, origin).pathname;
  expect(/^\/oauth(?:\/|$)/i.test(decodedOnce)).toBe(false);
  expect(/^\/oauth(?:\/|$)/i.test(normalizedDecoded)).toBe(false);
}

describe("returnPath properties", () => {
  it("never throws, rejects open redirects and /oauth bypasses, and is idempotent", () => {
    const coverage = new CoverageTracker();

    checkProperty(
      fc.property(adversarialPathArb, (candidate) => {
        const result = localReturnPath(candidate, ORIGIN);
        assertSafeLocalReturn(result, ORIGIN);

        if (result === null) {
          coverage.hit("rejected");
          return;
        }
        coverage.hit("accepted");

        // Idempotence: feeding a valid return path back yields the exact same result.
        expect(localReturnPath(result, ORIGIN)).toBe(result);
      }),
      { numRuns: 300 },
    );

    coverage.assertCovered(["accepted", "rejected"], 20);
  });

  it("loginReturnPath always produces a safe local non-login return path and is idempotent", () => {
    const coverage = new CoverageTracker();
    const safeUrlArb = fc.oneof(
      {
        weight: 4,
        arbitrary: adversarialPathArb.map((next) => {
          const url = new URL("/", ORIGIN);
          url.searchParams.set("login", "1");
          url.searchParams.set("next", next);
          return url;
        }),
      },
      {
        weight: 3,
        arbitrary: fc
          .tuple(
            fc.constantFrom(
              "/",
              "/bbs/alice.test",
              "/bbs/alice.test/board/general",
              "/oauth/callback",
              "/profile/bob.test",
            ),
            fc.boolean(),
            fc.option(adversarialPathArb, { nil: null }),
            fc.option(fc.string({ maxLength: 16 }), { nil: null }),
          )
          .map(([pathname, withLogin, next, extra]) => {
            const url = new URL(pathname, ORIGIN);
            if (withLogin) url.searchParams.set("login", "1");
            if (next !== null) url.searchParams.set("next", next);
            if (extra !== null) url.searchParams.set("q", extra);
            return url;
          }),
      },
    );

    checkProperty(
      fc.property(safeUrlArb, (here) => {
        const result = loginReturnPath(here);
        assertSafeLocalReturn(result, ORIGIN);

        const parsed = new URL(result, ORIGIN);
        // Must never bounce back into a login-prompt URL loop.
        expect(parsed.searchParams.get("login")).not.toBe("1");
        if (
          here.pathname === "/" &&
          here.searchParams.get("login") === "1" &&
          parsed.pathname === "/"
        ) {
          expect(parsed.searchParams.has("next")).toBe(false);
        }

        if (result === "/") coverage.hit("fallback-root");
        else coverage.hit("preserved-local");

        // Idempotence: applying loginReturnPath to its own output is a fixed point.
        expect(loginReturnPath(parsed)).toBe(result);
      }),
      { numRuns: 250 },
    );

    coverage.assertCovered(["fallback-root", "preserved-local"], 15);
  });

  it("regression: returns null on malformed backslash URLs and encoded slash/backslash/control-char bypasses", () => {
    expect(localReturnPath("/\\[::1", ORIGIN)).toBeNull();
    expect(localReturnPath("/\\evil:badport", ORIGIN)).toBeNull();
    expect(localReturnPath("/\\@evil.example", ORIGIN)).toBeNull();
    expect(localReturnPath("/%5c/", ORIGIN)).toBeNull();
    expect(localReturnPath("/%5cevil.example/pwn", ORIGIN)).toBeNull();
    expect(localReturnPath("/%2f/evil.example/pwn", ORIGIN)).toBeNull();
    expect(localReturnPath("/%09/evil.example/pwn", ORIGIN)).toBeNull();
    expect(
      loginReturnPath(new URL("/?login=1&next=%2F%5C%5B%3A%3A1", ORIGIN)),
    ).toBe("/");
  });
});

describe("router URL builders properties", () => {
  const userSegmentArb = fc
    .string({ minLength: 1, maxLength: 32 })
    .filter((s) => !/[\uD800-\uDFFF]/.test(s));

  const safeIdArb = fc.stringMatching(/^[a-z0-9:._-]{1,24}$/);

  it("encode handles and slugs into single unambiguous path segments", () => {
    checkProperty(
      fc.property(
        userSegmentArb,
        userSegmentArb,
        safeIdArb,
        safeIdArb,
        (handle, slug, did, rkey) => {
          const bbs = bbsUrl(handle);
          const board = boardUrl(handle, slug);
          const thread = threadUrl(handle, did, rkey);
          const news = newsUrl(handle, rkey);
          const profile = profileUrl(handle);

          const bbsParts = bbs.split("/");
          expect(bbsParts).toHaveLength(3);
          expect(decodeURIComponent(bbsParts[2]!)).toBe(handle);

          const boardParts = board.split("/");
          expect(boardParts).toHaveLength(5);
          expect(decodeURIComponent(boardParts[2]!)).toBe(handle);
          expect(boardParts[3]).toBe("board");
          expect(decodeURIComponent(boardParts[4]!)).toBe(slug);

          const threadParts = thread.split("/");
          expect(threadParts).toHaveLength(6);
          expect(decodeURIComponent(threadParts[2]!)).toBe(handle);
          expect(threadParts[4]).toBe(did);
          expect(threadParts[5]).toBe(rkey);

          const newsParts = news.split("/");
          expect(newsParts).toHaveLength(5);
          expect(decodeURIComponent(newsParts[2]!)).toBe(handle);
          expect(newsParts[4]).toBe(rkey);

          const profileParts = profile.split("/");
          expect(profileParts).toHaveLength(3);
          expect(decodeURIComponent(profileParts[2]!)).toBe(handle);
        },
      ),
      { numRuns: 200 },
    );
  });
});
