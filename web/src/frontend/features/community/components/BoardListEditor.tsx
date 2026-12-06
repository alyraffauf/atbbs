import { useRef } from "react";
import { Input } from "../../../ui/Form";
import * as limits from "@atbbs/core/schema";
import type { BoardDraft } from "@atbbs/core";

export interface BoardEditorEntry extends BoardDraft {
  id: number;
  persisted: boolean;
}

interface BoardListEditorProps {
  boards: BoardEditorEntry[];
  onChange: (boards: BoardEditorEntry[]) => void;
}

export default function BoardListEditor({
  boards,
  onChange,
}: BoardListEditorProps) {
  const nextId = useRef(
    boards.reduce((max, board) => Math.max(max, board.id), -1) + 1,
  );

  function allocateId() {
    const id = Math.max(
      nextId.current,
      boards.reduce((max, board) => Math.max(max, board.id), -1) + 1,
    );
    nextId.current = id + 1;
    return id;
  }

  function updateBoard(id: number, field: keyof BoardDraft, value: string) {
    onChange(
      boards.map((board) =>
        board.id === id ? { ...board, [field]: value } : board,
      ),
    );
  }

  function removeBoard(board: BoardEditorEntry) {
    if (
      board.persisted &&
      !confirm(
        `Remove "${board.slug}" when you save? Existing threads keep this board's address and stay in their authors' repositories.`,
      )
    )
      return;
    onChange(boards.filter(({ id }) => id !== board.id));
  }

  return (
    <div>
      <h2 className="text-neutral-400 mb-2">Boards</h2>
      <div className="space-y-3">
        {boards.map((board, index) => (
          <fieldset key={board.id} className="min-w-0">
            <legend className="text-xs text-neutral-400">
              Board {index + 1}
            </legend>
            <div className="grid gap-2 sm:grid-cols-[1fr_1fr_2fr_auto] sm:items-end">
              <label className="text-xs text-neutral-400">
                Slug
                <Input
                  value={board.slug}
                  onChange={(event) =>
                    updateBoard(board.id, "slug", event.target.value)
                  }
                  maxLength={limits.BOARD_SLUG}
                  readOnly={board.persisted}
                />
              </label>
              <label className="text-xs text-neutral-400">
                Name
                <Input
                  value={board.name}
                  onChange={(event) =>
                    updateBoard(board.id, "name", event.target.value)
                  }
                  maxLength={limits.BOARD_NAME}
                />
              </label>
              <label className="text-xs text-neutral-400">
                Description
                <Input
                  value={board.description}
                  onChange={(event) =>
                    updateBoard(board.id, "description", event.target.value)
                  }
                  maxLength={limits.BOARD_DESCRIPTION}
                />
              </label>
              <button
                type="button"
                aria-label={`Remove board ${index + 1}`}
                onClick={() => removeBoard(board)}
                className="px-2 py-2 text-xs text-neutral-300 hover:text-white"
              >
                Remove
              </button>
            </div>
          </fieldset>
        ))}
      </div>
      <button
        type="button"
        onClick={() =>
          onChange([
            ...boards,
            {
              id: allocateId(),
              persisted: false,
              slug: "",
              name: "",
              description: "",
            },
          ])
        }
        disabled={boards.length >= limits.MAX_BOARDS}
        className="mt-2 text-neutral-400 hover:text-neutral-300 text-xs"
      >
        + add board
      </button>
    </div>
  );
}
