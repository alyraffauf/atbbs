import type { XyzAtbbsBoard } from "../lexicons";
import {
  applyRepoWrites,
  getRepoCommit,
  readRepoRecord,
  RepoConflictError,
  listRecords,
  makeAtUri,
  malformed,
  parseAtUri,
  requireComplete,
  type AuthenticatedRepo,
  type RepoWrite,
} from "@atbbs/atproto";
import { BAN, BOARD, HIDE, POST, SITE } from "../config";
import {
  isBoardRecord,
  isSiteRecord,
  type SiteRecord,
} from "../schema/records";
import { nowIso } from "../support/time";
import type { RecordKey } from "@atcute/lexicons/syntax";
import {
  validateCommunityDraft,
  type BoardDraft,
  type CommunityDraft,
} from "./draft";
import type { CommunityRevision } from "./site";

type BoardValue = Omit<XyzAtbbsBoard.Main, "$type">;

interface BoardWrite extends BoardDraft {
  createdAt: string;
  updatedAt?: string;
}

export class CommunityConflictError extends Error {
  constructor() {
    super(
      "The community or repository changed. Copy any unsaved edits, then reload before saving again.",
    );
  }
}

function boardValue(board: BoardWrite): BoardValue {
  return {
    name: board.name,
    description: board.description,
    createdAt: board.createdAt as BoardValue["createdAt"],
    ...(board.updatedAt
      ? { updatedAt: board.updatedAt as BoardValue["updatedAt"] }
      : {}),
  };
}

function siteFields(repo: AuthenticatedRepo, draft: CommunityDraft) {
  return {
    name: draft.name,
    description: draft.description,
    intro: draft.intro,
    boards: draft.boards.map(({ slug }) =>
      makeAtUri(repo.did, BOARD, slug as RecordKey),
    ),
  };
}

function siteBoardKeys(repo: AuthenticatedRepo, site: SiteRecord) {
  return [
    ...new Set(
      site.value.boards.map((uri) => {
        const address = parseAtUri(uri);
        if (address.did !== repo.did || address.collection !== BOARD) {
          malformed("Existing site board reference");
        }
        return address.rkey;
      }),
    ),
  ];
}

export async function createCommunity(
  repo: AuthenticatedRepo,
  input: CommunityDraft,
): Promise<void> {
  const draft = validateCommunityDraft(input);
  const createdAt = nowIso();
  const site = siteFields(repo, draft);
  const siteWrite: RepoWrite = {
    action: "create",
    collection: SITE,
    rkey: "self",
    value: { ...site, createdAt },
  };
  const boardWrites = draft.boards.map((board): RepoWrite => ({
    action: "create",
    collection: BOARD,
    rkey: board.slug,
    value: boardValue({ ...board, createdAt }),
  }));

  try {
    await applyRepoWrites(repo, [siteWrite, ...boardWrites]);
  } catch (error) {
    const commit = await getRepoCommit(repo);
    const existing = await readRepoRecord(repo, SITE, "self");
    const records = await Promise.all(
      draft.boards.map((board) => readRepoRecord(repo, BOARD, board.slug)),
    );
    const matches = draft.boards.map((board, index) => {
      const record = records[index];
      return (
        !!record &&
        isBoardRecord(record) &&
        record.value.name === board.name &&
        record.value.description === board.description
      );
    });

    if (!existing) {
      // An older client may have left boards behind after a failed rollback.
      if (!records.some(Boolean)) throw error;
      const remaining = draft.boards.flatMap((board, index): RepoWrite[] => {
        const record = records[index];
        if (!record) return [boardWrites[index]];
        if (!isBoardRecord(record)) throw error;
        if (matches[index]) return [];
        return [
          {
            action: "update",
            collection: BOARD,
            rkey: board.slug,
            value: boardValue({
              ...board,
              createdAt: record.value.createdAt,
              updatedAt: createdAt,
            }),
          },
        ];
      });
      await applyRepoWrites(repo, [siteWrite, ...remaining], commit);
      return;
    }

    // A previous attempt may have committed before losing its response.
    if (
      !isSiteRecord(existing) ||
      existing.value.name !== site.name ||
      existing.value.description !== site.description ||
      existing.value.intro !== site.intro ||
      existing.value.boards.length !== site.boards.length ||
      existing.value.boards.some((uri, index) => uri !== site.boards[index]) ||
      !matches.every(Boolean) ||
      (await getRepoCommit(repo)) !== commit
    )
      throw error;
  }
}

export async function updateCommunity(
  repo: AuthenticatedRepo,
  input: CommunityDraft,
  base?: CommunityRevision,
): Promise<void> {
  const draft = validateCommunityDraft(input);
  const commit = await getRepoCommit(repo);
  const existing = await readRepoRecord(repo, SITE, "self");
  if (base && existing?.cid !== base.site) throw new CommunityConflictError();
  if (!existing || !isSiteRecord(existing)) malformed("Existing site record");
  const existingKeys = siteBoardKeys(repo, existing);
  const referenced = new Set<string>(existingKeys);
  const keysToRead = [
    ...new Set([...existingKeys, ...draft.boards.map((board) => board.slug)]),
  ];
  const currentBoards = new Map(
    await Promise.all(
      keysToRead.map(async (key) => {
        const record = await readRepoRecord(repo, BOARD, key);
        if (base && referenced.has(key) && record?.cid !== base.boards[key])
          throw new CommunityConflictError();
        if (!record && !referenced.has(key)) return [key, undefined] as const;
        if (!record || !isBoardRecord(record))
          malformed("Existing board record");
        return [key, record.value] as const;
      }),
    ),
  );

  const updatedAt = nowIso();
  const currentSlugs = new Set(draft.boards.map((board) => board.slug));
  const writes: RepoWrite[] = [
    {
      action: "update",
      collection: SITE,
      rkey: "self",
      value: {
        ...siteFields(repo, draft),
        createdAt: existing.value.createdAt,
        updatedAt,
      },
    },
    ...draft.boards.map((board): RepoWrite => {
      const current = currentBoards.get(board.slug as RecordKey);
      return {
        action: current ? "update" : "create",
        collection: BOARD,
        rkey: board.slug,
        value: boardValue({
          ...board,
          createdAt: current?.createdAt ?? updatedAt,
          updatedAt,
        }),
      };
    }),
    ...existingKeys
      .filter((key) => !currentSlugs.has(key))
      .map((rkey): RepoWrite => ({
        action: "delete",
        collection: BOARD,
        rkey,
      })),
  ];

  try {
    await applyRepoWrites(repo, writes, commit);
  } catch (error) {
    if (error instanceof RepoConflictError) throw new CommunityConflictError();
    throw error;
  }
}

export async function deleteCommunity(
  repo: AuthenticatedRepo,
  pdsUrl: string,
): Promise<void> {
  let commit = await getRepoCommit(repo);
  const site = await readRepoRecord(repo, SITE, "self");
  if (!site) return;
  if (!isSiteRecord(site)) malformed("Existing site record");
  const boardKeys = siteBoardKeys(repo, site);
  const boardRecords = await Promise.all(
    boardKeys.map((key) => readRepoRecord(repo, BOARD, key)),
  );
  const remainingBoardKeys = boardKeys.filter(
    (_, index) => boardRecords[index],
  );
  const siteUri = makeAtUri(repo.did, SITE, "self");

  try {
    const cleanup = (
      await Promise.all(
        [POST, BAN, HIDE].map(async (collection) => {
          const records = requireComplete(
            await listRecords(pdsUrl, repo.did, collection),
          );
          return records
            .filter(
              (record) => collection !== POST || record.value.scope === siteUri,
            )
            .map((record): RepoWrite => {
              const address = parseAtUri(record.uri);
              if (
                address.did !== repo.did ||
                address.collection !== collection
              ) {
                malformed("Cleanup record address");
              }
              return { action: "delete", collection, rkey: address.rkey };
            });
        }),
      )
    ).flat();

    // Keep the site and boards readable and the delete action available until
    // cleanup succeeds. A retry enumerates the remaining records from the PDS.
    for (let offset = 0; offset < cleanup.length; offset += 100) {
      const result = await applyRepoWrites(
        repo,
        cleanup.slice(offset, offset + 100),
        commit,
      );
      if (!result.commit) throw new Error("Missing cleanup commit");
      commit = result.commit.cid;
    }

    await applyRepoWrites(
      repo,
      [
        { action: "delete", collection: SITE, rkey: "self" },
        ...remainingBoardKeys.map((rkey): RepoWrite => ({
          action: "delete",
          collection: BOARD,
          rkey,
        })),
      ],
      commit,
    );
  } catch (error) {
    throw new Error(
      "Community deletion could not finish. Check the community and retry if it still exists.",
      { cause: error },
    );
  }
}
