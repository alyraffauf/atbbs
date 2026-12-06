import { isRecordKey } from "@atcute/lexicons/syntax";
import { BOARD_SLUG, MAX_BOARDS } from "../schema/limits";

export interface BoardDraft {
  slug: string;
  name: string;
  description: string;
}

export interface CommunityDraft {
  name: string;
  description: string;
  intro: string;
  boards: BoardDraft[];
}

export class CommunityDraftError extends Error {}

export function validateCommunityDraft(draft: CommunityDraft): CommunityDraft {
  if (draft.boards.length > MAX_BOARDS) {
    throw new CommunityDraftError(
      `A community can have at most ${MAX_BOARDS} boards.`,
    );
  }
  const slugs = new Set<string>();
  const boards = draft.boards.map((board, index) => {
    const slug = board.slug.trim();
    if (!isRecordKey(slug) || slug.length > BOARD_SLUG) {
      throw new CommunityDraftError(
        `Board ${index + 1} needs a valid record key of at most ${BOARD_SLUG} characters. Use letters, digits, or _~.:- and avoid . and .. as whole slugs.`,
      );
    }
    if (slugs.has(slug)) {
      throw new CommunityDraftError(
        `Board ${index + 1} repeats the slug "${slug}".`,
      );
    }
    slugs.add(slug);
    return { ...board, slug };
  });
  return { ...draft, boards };
}
