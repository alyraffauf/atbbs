interface AttachmentChipsProps {
  files: File[];
  disabled?: boolean;
  onRemove: (index: number) => void;
  onInsert?: (file: File) => void;
}

export default function AttachmentChips({
  files,
  disabled,
  onRemove,
  onInsert,
}: AttachmentChipsProps) {
  return (
    <div className="flex flex-wrap gap-2 text-xs text-neutral-400">
      {files.map((file, i) => (
        <span
          key={i}
          className="flex items-center gap-1 bg-neutral-800 px-2 py-1 rounded"
        >
          {onInsert ? (
            <button
              type="button"
              disabled={disabled}
              onClick={() => onInsert(file)}
              aria-label={`Embed ${file.name}`}
              className="hover:text-neutral-200"
            >
              {file.name}
            </button>
          ) : (
            file.name
          )}
          <button
            type="button"
            disabled={disabled}
            onClick={() => onRemove(i)}
            aria-label={`Remove ${file.name}`}
            className="text-neutral-400 hover:text-red-400"
          >
            ✕
          </button>
        </span>
      ))}
    </div>
  );
}
