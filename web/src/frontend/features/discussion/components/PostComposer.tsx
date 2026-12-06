import { useRef, useState, type SyntheticEvent } from "react";
import { Send, Paperclip } from "lucide-react";
import { Input, Textarea, Button } from "../../../ui/Form";
import AttachmentChips from "./AttachmentChips";
import { attachmentMarkdown } from "./attachmentMarkdown";
import { newPostSubmission } from "./postSubmission";
import type { PostSubmission } from "@atbbs/core/discussion";
import { MAX_ATTACHMENTS } from "@atbbs/core/schema";

export interface PostDraft {
  body: string;
  title?: string;
  files: File[];
}

export type SubmittedPostDraft = PostDraft & { submission: PostSubmission };

interface FieldConfig {
  placeholder?: string;
  maxLength?: number;
}

interface PostComposerProps {
  onSave: (draft: SubmittedPostDraft) => Promise<unknown>;
  initialDraft?: Partial<PostDraft>;
  bodyPlaceholder?: string;
  bodyRows?: number;
  bodyMaxLength?: number;
  title?: FieldConfig;
  replyingTo?: { uri: string; handle: string } | null;
  onClearReplyTo?: () => void;
  submitLabel?: string;
  className?: string;
}

export default function PostComposer({
  onSave,
  initialDraft,
  bodyPlaceholder = "What's on your mind?",
  bodyRows = 4,
  title,
  replyingTo,
  onClearReplyTo,
  bodyMaxLength,
  submitLabel = "post",
  className = "",
}: PostComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const attempt = useRef<{ submission: PostSubmission; parent?: string }>(null);
  const postingRef = useRef(false);
  const [draft, setDraft] = useState<PostDraft>(() => ({
    body: initialDraft?.body ?? "",
    ...(title ? { title: initialDraft?.title ?? "" } : {}),
    files: [...(initialDraft?.files ?? [])],
  }));
  const [posting, setPosting] = useState(false);

  const [duplicateNames, setDuplicateNames] = useState<string[]>([]);
  const body = draft.body;
  const files = draft.files;

  function updateDraft(update: Partial<PostDraft>) {
    if (postingRef.current) return;
    attempt.current = null;
    setDraft((current) => ({ ...current, ...update }));
  }

  function insertSnippet(snippet: string) {
    const textarea = textareaRef.current;
    const isFocused = !!textarea && document.activeElement === textarea;
    if (!textarea || !isFocused) {
      const sep = body.length > 0 && !body.endsWith("\n") ? "\n" : "";
      updateDraft({ body: body + sep + snippet });
      return;
    }
    const start = textarea.selectionStart ?? body.length;
    const end = textarea.selectionEnd ?? body.length;
    const next = body.slice(0, start) + snippet + body.slice(end);
    updateDraft({ body: next });
    requestAnimationFrame(() => {
      textarea.focus();
      const cursor = start + snippet.length;
      textarea.setSelectionRange(cursor, cursor);
    });
  }

  function addFiles(fileList: FileList | null) {
    if (!fileList) return;
    const combined = [...files];
    const names = new Set(files.map((file) => file.name));
    const duplicates = new Set<string>();
    for (const file of fileList) {
      if (names.has(file.name)) {
        duplicates.add(file.name);
      } else if (combined.length < MAX_ATTACHMENTS) {
        names.add(file.name);
        combined.push(file);
      }
    }
    setDuplicateNames([...duplicates]);
    if (combined.length !== files.length) updateDraft({ files: combined });
  }

  const attachmentsAtLimit = files.length >= MAX_ATTACHMENTS;

  function removeFile(index: number) {
    updateDraft({ files: files.filter((_, i) => i !== index) });
  }

  function insertAttachment(file: File) {
    insertSnippet(attachmentMarkdown(file));
  }

  async function submit(event: SyntheticEvent) {
    event.preventDefault();
    if (postingRef.current) return;
    const normalizedDraft: PostDraft = {
      body: draft.body.trim(),
      ...(title ? { title: draft.title?.trim() ?? "" } : {}),
      files: draft.files,
    };
    postingRef.current = true;
    setPosting(true);
    try {
      const parent = replyingTo?.uri;
      if (!attempt.current || attempt.current.parent !== parent) {
        attempt.current = { parent, submission: newPostSubmission() };
      }
      await onSave({
        ...normalizedDraft,
        submission: attempt.current.submission,
      });
      attempt.current = null;
      setDuplicateNames([]);
      setDraft({ body: "", ...(title ? { title: "" } : {}), files: [] });
      if (fileInputRef.current) fileInputRef.current.value = "";
    } catch {
      // The mutation reports the failure. Keep the draft for another attempt.
    } finally {
      postingRef.current = false;
      setPosting(false);
    }
  }

  return (
    <form onSubmit={submit} className={`space-y-3 ${className}`}>
      {replyingTo && onClearReplyTo && (
        <div className="text-xs text-neutral-400">
          <span>replying to {replyingTo.handle}</span>
          <button
            type="button"
            disabled={posting}
            onClick={() => {
              attempt.current = null;
              onClearReplyTo();
            }}
            aria-label="Clear reply"
            className="text-neutral-400 hover:text-red-400 ml-2"
          >
            ✕
          </button>
        </div>
      )}

      {title && (
        <Input
          name="title"
          readOnly={posting}
          value={draft.title ?? ""}
          onChange={(e) => updateDraft({ title: e.target.value })}
          placeholder={title.placeholder ?? "Title"}
          required
          maxLength={title.maxLength}
        />
      )}

      <Textarea
        ref={textareaRef}
        name="body"
        readOnly={posting}
        value={body}
        onChange={(e) => updateDraft({ body: e.target.value })}
        onKeyDown={(e) => {
          if (
            !posting &&
            !e.nativeEvent.isComposing &&
            e.key === "Enter" &&
            (e.ctrlKey || e.metaKey)
          ) {
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
          }
        }}
        placeholder={bodyPlaceholder}
        required
        rows={bodyRows}
        maxLength={bodyMaxLength}
      />

      {files.length > 0 && (
        <AttachmentChips
          files={files}
          disabled={posting}
          onRemove={removeFile}
          onInsert={insertAttachment}
        />
      )}

      <div className="flex items-center gap-3">
        <Button type="submit" disabled={posting}>
          {posting ? (
            "posting..."
          ) : (
            <>
              <Send size={14} className="inline -mt-0.5" /> {submitLabel}
            </>
          )}
        </Button>
        <Button
          type="button"
          disabled={posting || attachmentsAtLimit}
          onClick={() => fileInputRef.current?.click()}
        >
          <Paperclip size={14} className="inline" /> attach
        </Button>
        <input
          ref={fileInputRef}
          name="attachments"
          type="file"
          multiple
          disabled={posting || attachmentsAtLimit}
          onChange={(e) => {
            addFiles(e.currentTarget.files);
            e.currentTarget.value = "";
          }}
          className="hidden"
        />
      </div>
      {duplicateNames.length > 0 && (
        <p role="status" className="text-xs text-neutral-400">
          Already attached: {duplicateNames.join(", ")}
        </p>
      )}
    </form>
  );
}
