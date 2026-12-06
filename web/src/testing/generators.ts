import fc from "fast-check";
import { POST } from "@atbbs/core";
import type { NewsPost, ReplyRef, ThreadSummary } from "@atbbs/core/discussion";

/** Small domain of DIDs so histories hit collisions, overwrites, and moderation rules. */
export const smallDidArb = fc.constantFrom(
  "did:plc:alice",
  "did:plc:bob",
  "did:plc:carol",
  "did:plc:sysop",
);

/** Small domain of rkeys for frequent deduplication/overwrite collisions. */
export const smallRkeyArb = fc.constantFrom(
  "3k2a",
  "3k2b",
  "3k2c",
  "3k2d",
  "3k2e",
  "3k2f",
  "3k2g",
  "3k2h",
);

/** Small domain of ReplyRefs that naturally produces both unique and colliding URIs. */
export const replyRefArb: fc.Arbitrary<ReplyRef> = fc.record({
  did: smallDidArb,
  collection: fc.constant(POST),
  rkey: smallRkeyArb,
});

/** Valid ISO timestamps across a tight range to exercise sort stability and ties. */
export const isoTimestampArb = fc
  .integer({ min: 1_700_000_000_000, max: 1_700_000_060_000 })
  .map((ms) => new Date(ms).toISOString());

export const newsPostArb: fc.Arbitrary<NewsPost> = fc
  .record({
    rkey: smallRkeyArb,
    createdAt: isoTimestampArb,
    title: fc.string({ minLength: 1, maxLength: 32 }),
    body: fc.string({ maxLength: 80 }),
  })
  .map(({ rkey, createdAt, title, body }) => ({
    uri: `at://did:plc:sysop/${POST}/${rkey}`,
    rkey,
    createdAt,
    title,
    body,
    attachments: [],
  }));

export const threadSummaryArb: fc.Arbitrary<ThreadSummary> = fc
  .record({
    did: smallDidArb,
    rkey: smallRkeyArb,
    createdAt: isoTimestampArb,
    title: fc.string({ minLength: 1, maxLength: 32 }),
    body: fc.string({ maxLength: 80 }),
  })
  .map(({ did, rkey, createdAt, title, body }) => ({
    uri: `at://${did}/${POST}/${rkey}`,
    did,
    rkey,
    handle: `${did.slice(8)}.test`,
    title,
    body,
    createdAt,
    lastActivityAt: createdAt,
    replyCount: 0,
    participants: [{ did, handle: `${did.slice(8)}.test` }],
  }));

/**
 * Grammar-aware + adversarial filenames including Markdown syntax, URL syntax,
 * percent escapes, whitespace, control characters, and Unicode.
 */
export const adversarialFilenameArb = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.constantFrom(
      "photo.png",
      "my file (1).png",
      "a[b](c).txt",
      "100%_real#1?x=1&y=2.png",
      'quote\'s "and" `ticks`.md',
      "back\\slash\\name.txt",
      "line1\nline2.png",
      "line1\r\nline2.txt",
      "leading space .png",
      "img![alt](http://evil.example).png",
      "dot..dot.png",
      "日本語ファイル (テスト).png",
      "emoji🎉[test].txt",
      "%2e%2e%2fsecret.txt",
      "%ZZinvalid.txt",
    ),
  },
  {
    weight: 3,
    arbitrary: fc
      .string({ minLength: 1, maxLength: 40 })
      .filter((s) => s.trim().length > 0),
  },
  {
    weight: 2,
    arbitrary: fc
      .array(
        fc.constantFrom(
          "a",
          "1",
          " ",
          ".",
          "-",
          "_",
          "[",
          "]",
          "(",
          ")",
          "!",
          "\\",
          "%",
          "#",
          "?",
          "'",
          '"',
          "`",
          "*",
          "<",
          ">",
          "&",
          "\n",
          "\r",
          "\t",
          "é",
          "🎉",
        ),
        { minLength: 1, maxLength: 16 },
      )
      .map((chars) => chars.join(""))
      .filter((s) => s.trim().length > 0),
  },
);

/** Adversarial path strings for testing open-redirect and /oauth bypass resistance. */
export const adversarialPathArb = fc.oneof(
  {
    weight: 3,
    arbitrary: fc.constantFrom(
      "/",
      "/bbs/alice.test",
      "/bbs/alice.test?page=2#reply-1",
      "/?login=1&next=%2Fbbs%2Falice.test",
      "/?login=1&next=%2F%2Fevil.example",
      "/?login=1&next=%2Foauth%2Fcallback",
      "//evil.example/path",
      "///evil.example/path",
      "/\\evil.example/path",
      "/\\\\evil.example",
      "/\t/evil.example",
      "/\n/evil.example",
      "/oauth",
      "/oauth/",
      "/oauth/callback?code=123",
      "/OAUTH/callback",
      "/%6fauth/callback",
      "/%4fauth",
      "/./oauth/callback",
      "/bbs/../oauth/callback",
      "/%2e/oauth",
      "/a/%2e%2e/oauth",
      "/%2f/evil.example",
      "/%ZZbad",
      "/\\[::1",
      "/\\evil:badport",
      "/\\@evil.example",
      "/http://[::1",
      "https://evil.example/bbs",
      "javascript:alert(1)",
      "data:text/html,hi",
      "",
      "relative/path",
    ),
  },
  {
    weight: 2,
    arbitrary: fc
      .tuple(
        fc.constantFrom(
          "/bbs/alice.test",
          "/profile/bob.test",
          "/bbs/a/board/general",
          "/",
        ),
        fc.option(fc.stringMatching(/^[a-z0-9=&_-]{1,16}$/), { nil: null }),
        fc.option(fc.stringMatching(/^[a-z0-9_-]{1,12}$/), { nil: null }),
      )
      .map(
        ([path, q, hash]) =>
          `${path}${q ? `?${q}` : ""}${hash ? `#${hash}` : ""}`,
      ),
  },
  {
    weight: 3,
    arbitrary: fc.string({ maxLength: 48 }),
  },
  {
    weight: 3,
    arbitrary: fc
      .array(
        fc.constantFrom(
          "/",
          "\\",
          ".",
          "..",
          "oauth",
          "OAUTH",
          "%6fauth",
          "%2f",
          "%2e",
          "%5c",
          "%00",
          "\t",
          "\n",
          "\r",
          "evil.example",
          "bbs",
          "?",
          "#",
          "login=1",
          "next=",
          "&",
          "@",
          ":",
          "[",
          "]",
        ),
        { minLength: 1, maxLength: 8 },
      )
      .map((parts) => parts.join("")),
  },
);
