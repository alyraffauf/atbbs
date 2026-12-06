import { useId, useState, type SyntheticEvent } from "react";

import * as limits from "@atbbs/core/schema";
import BoardListEditor from "./BoardListEditor";
import { Button, Input, Textarea } from "../../../ui/Form";
import {
  CommunityConflictError,
  CommunityDraftError,
  validateCommunityDraft,
  type CommunityDraft,
} from "@atbbs/core";

interface CommunityEditorProps {
  initialDraft: CommunityDraft;
  persisted?: boolean;
  submitLabel: string;
  failureMessage: string;
  onSave: (draft: CommunityDraft) => Promise<void>;
}

export type { CommunityDraft };

function normalizeDraft(draft: CommunityDraft): CommunityDraft {
  return {
    name: draft.name.trim(),
    description: draft.description.trim(),
    intro: draft.intro,
    boards: draft.boards.map((board) => ({
      slug: board.slug.trim(),
      name: board.name.trim() || board.slug.trim(),
      description: board.description.trim(),
    })),
  };
}

export default function CommunityEditor({
  initialDraft,
  persisted = false,
  submitLabel,
  failureMessage,
  onSave,
}: CommunityEditorProps) {
  const formId = useId();
  const [draft, setDraft] = useState(() => ({
    ...initialDraft,
    boards: initialDraft.boards.map((board, id) => ({
      ...board,
      id,
      persisted,
    })),
  }));
  const [error, setError] = useState<string | null>(null);
  const [isPending, setIsPending] = useState(false);

  async function onSubmit(event: SyntheticEvent) {
    event.preventDefault();
    if (isPending) return;

    const normalized = normalizeDraft(draft);
    if (!normalized.name || !normalized.boards.length) {
      setError("Name and at least one board are required.");
      return;
    }

    setError(null);
    setIsPending(true);
    try {
      await onSave(validateCommunityDraft(normalized));
    } catch (error) {
      setError(
        error instanceof CommunityDraftError ||
          error instanceof CommunityConflictError
          ? error.message
          : failureMessage,
      );
    } finally {
      setIsPending(false);
    }
  }

  return (
    <>
      {error && (
        <p role="alert" className="text-red-500 mb-4">
          {error}
        </p>
      )}
      <form onSubmit={onSubmit}>
        <fieldset disabled={isPending} className="space-y-6 min-w-0">
          <div>
            <label
              htmlFor={`${formId}-name`}
              className="text-xs text-neutral-400 uppercase tracking-wide"
            >
              Community Name
            </label>
            <Input
              id={`${formId}-name`}
              name="name"
              required
              value={draft.name}
              onChange={(event) =>
                setDraft({ ...draft, name: event.target.value })
              }
              placeholder="My Cool Community"
              maxLength={limits.SITE_NAME}
            />
          </div>
          <div>
            <label
              htmlFor={`${formId}-description`}
              className="text-xs text-neutral-400 uppercase tracking-wide"
            >
              Description
            </label>
            <Input
              id={`${formId}-description`}
              name="description"
              value={draft.description}
              onChange={(event) =>
                setDraft({ ...draft, description: event.target.value })
              }
              placeholder="A short description of your community"
              maxLength={limits.SITE_DESCRIPTION}
            />
          </div>
          <div>
            <label
              htmlFor={`${formId}-intro`}
              className="text-xs text-neutral-400 uppercase tracking-wide"
            >
              Welcome Message
            </label>
            <Textarea
              id={`${formId}-intro`}
              name="intro"
              rows={6}
              value={draft.intro}
              onChange={(event) =>
                setDraft({ ...draft, intro: event.target.value })
              }
              placeholder="ASCII art, rules, welcome message..."
              maxLength={limits.SITE_INTRO}
            />
          </div>
          <BoardListEditor
            boards={draft.boards}
            onChange={(boards) => setDraft({ ...draft, boards })}
          />
          <Button type="submit" disabled={isPending}>
            {submitLabel}
          </Button>
        </fieldset>
      </form>
    </>
  );
}
