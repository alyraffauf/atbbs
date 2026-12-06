import { QueryClient } from "@tanstack/react-query";
import { POST } from "@atbbs/core";
import {
  fetchNews,
  fetchThreadRefs,
  hydrateReplyPage,
  type ReplyRef,
} from "@atbbs/core/discussion";
import { afterEach, expect, it, vi } from "vitest";
import {
  appendConfirmedReplyRef,
  removeConfirmedReply,
  removeDeletedThread,
} from "./cache";
import { refToUri } from "./pagination";
import { pendingNewsKey } from "./newsCache";
import {
  newsQuery,
  threadPageQuery,
  threadRefsQuery,
  threadRootQuery,
} from "./queries";

vi.mock("@atbbs/core/discussion", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@atbbs/core/discussion")>()),
  fetchNews: vi.fn(),
  fetchThreadRefs: vi.fn(),
  hydrateReplyPage: vi.fn(),
}));

const author = "did:plc:author";
const community = "did:plc:community";
const makeRef = (rkey: string, did = author): ReplyRef => ({
  did,
  rkey,
  collection: POST,
});
const thread = {
  did: author,
  rkey: "thread",
  uri: refToUri(makeRef("thread")),
};
const context = {
  audience: "public" as const,
  moderation: { banRkeys: {}, hideRkeys: {} },
};
const refsQuery = threadRefsQuery(thread.uri, context.audience);
const client = new QueryClient();
const indexResult = (items: ReplyRef[]) => ({
  items,
  nextCursor: null,
  truncated: false,
});
afterEach(() => client.clear());

it.each([15, 2000])(
  "hydrates the full destination page after appending to %i refs",
  async (count) => {
    const items = Array.from({ length: count }, (_, index) =>
      makeRef(String(index)),
    );
    client.setQueryData(refsQuery.queryKey, indexResult(items));
    const newRef = makeRef("new");
    const lastPage = Math.ceil(Math.min(2000, count + 1) / 10);
    const previousPage = items.slice((lastPage - 1) * 10);
    if (count === 2000) {
      client.setQueryData(
        threadPageQuery(thread.uri, lastPage, previousPage, context).queryKey,
        { replies: [], parentReplies: {} },
      );
    }

    appendConfirmedReplyRef(client, thread.uri, newRef);
    const latest = client.getQueryData(refsQuery.queryKey)!.items;
    const expected =
      count === 15
        ? [...items.slice(10), newRef]
        : [...items.slice(1991), newRef];
    const query = threadPageQuery(
      thread.uri,
      lastPage,
      latest.slice((lastPage - 1) * 10),
      context,
    );
    expect(client.getQueryData(query.queryKey)).toBeUndefined();
    vi.mocked(hydrateReplyPage).mockResolvedValue({
      replies: [],
      parentReplies: {},
    });
    await client.fetchQuery(query);
    expect(hydrateReplyPage).toHaveBeenLastCalledWith(
      thread.uri,
      expected,
      expect.anything(),
    );
  },
);

it("retains confirmed writes across index lag and dedupes by full URI", async () => {
  const indexed = makeRef("same");
  const confirmed = makeRef("same", "did:plc:other");
  client.setQueryData(refsQuery.queryKey, indexResult([indexed]));
  appendConfirmedReplyRef(client, thread.uri, confirmed);

  vi.mocked(fetchThreadRefs).mockResolvedValueOnce(
    indexResult([indexed, indexed]),
  );
  expect((await client.fetchQuery(refsQuery)).items).toEqual([
    indexed,
    confirmed,
  ]);
  expect(
    threadPageQuery(thread.uri, 1, [indexed], context).queryKey,
  ).not.toEqual(threadPageQuery(thread.uri, 1, [confirmed], context).queryKey);

  vi.mocked(fetchThreadRefs).mockResolvedValueOnce(
    indexResult([indexed, confirmed]),
  );
  expect((await client.fetchQuery(refsQuery)).items).toEqual([
    indexed,
    confirmed,
  ]);
  vi.mocked(fetchThreadRefs).mockResolvedValueOnce(indexResult([indexed]));
  expect((await client.fetchQuery(refsQuery)).items).toEqual([indexed]);
});

it("removes only the confirmed deletion and retains concurrent appends", () => {
  const kept = makeRef("kept");
  const deleted = makeRef("deleted");
  const added = makeRef("added");
  client.setQueryData(refsQuery.queryKey, indexResult([kept, deleted]));
  appendConfirmedReplyRef(client, thread.uri, added);
  removeConfirmedReply(client, thread.uri, refToUri(deleted));
  expect(client.getQueryData(refsQuery.queryKey)?.items).toEqual([kept, added]);
});

it("evicts the deleted thread root for every viewer", async () => {
  const rootKey = threadRootQuery(
    community,
    author,
    thread.rkey,
    context,
  ).queryKey;
  const sysopKey = threadRootQuery(community, author, thread.rkey, {
    ...context,
    audience: "sysop",
    viewerDid: community,
  }).queryKey;
  const root = {
    ...thread,
    authorHandle: "author.example",
    authorPds: "https://pds.example",
    title: "Thread",
    body: "",
    createdAt: "2026-01-01T00:00:00Z",
    boardSlug: "general",
  };
  client.setQueryData(rootKey, root);
  client.setQueryData(sysopKey, root);
  client.setQueryData(refsQuery.queryKey, indexResult([]));
  await removeDeletedThread(client, thread, community);
  expect(client.getQueryState(rootKey)).toBeUndefined();
  expect(client.getQueryState(sysopKey)).toBeUndefined();
  expect(client.getQueryState(refsQuery.queryKey)).toBeUndefined();
});

it("keeps a confirmed news post visible only to its sysop until the index catches up", async () => {
  const post = {
    uri: refToUri(makeRef("news", community)),
    rkey: "news",
    title: "Update",
    body: "Details",
    createdAt: "2026-01-01T00:00:00Z",
  };
  const sysop = newsQuery(community, {
    ...context,
    audience: "sysop",
    viewerDid: community,
  });
  client.setQueryData(pendingNewsKey(community), [post]);
  vi.mocked(fetchNews).mockResolvedValue([]);
  expect(await client.fetchQuery(newsQuery(community, context))).toEqual([]);
  expect(await client.fetchQuery(sysop)).toEqual([post]);
  vi.mocked(fetchNews).mockResolvedValue([post]);
  expect(await client.fetchQuery(sysop)).toEqual([post]);
  vi.mocked(fetchNews).mockResolvedValue([]);
  expect(await client.fetchQuery(sysop)).toEqual([]);
});
