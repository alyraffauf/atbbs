import { useId, useRef, useState, type FormEvent } from "react";
import { Check, X } from "lucide-react";
import { Input, Textarea, Button } from "../../../ui/Form";
import * as limits from "@atbbs/core/schema";

interface Draft {
  name: string;
  pronouns: string;
  bio: string;
}

// Retain unsaved edits across client-side navigation, scoped to the profile being edited.
const drafts = new Map<string, Draft>();

interface ProfileEditorProps {
  draftKey: string;
  canSave: boolean;
  initialName: string;
  initialPronouns: string;
  initialBio: string;
  onSave: (name?: string, pronouns?: string, bio?: string) => Promise<void>;
  onCancel: () => void;
}

export default function ProfileEditor({
  draftKey,
  canSave,
  initialName,
  initialPronouns,
  initialBio,
  onSave,
  onCancel,
}: ProfileEditorProps) {
  const id = useId();
  const [draft, setDraft] = useState(
    () =>
      drafts.get(draftKey) ?? {
        name: initialName,
        pronouns: initialPronouns,
        bio: initialBio,
      },
  );
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const submitting = useRef(false);

  function updateDraft(field: keyof Draft, value: string) {
    setDraft((current) => {
      const next = { ...current, [field]: value };
      drafts.set(draftKey, next);
      return next;
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave || submitting.current) return;
    submitting.current = true;
    setPending(true);
    setFailed(false);
    try {
      await onSave(
        draft.name || undefined,
        draft.pronouns || undefined,
        draft.bio || undefined,
      );
      if (drafts.get(draftKey) === draft) drafts.delete(draftKey);
    } catch {
      setFailed(true);
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  return (
    <form onSubmit={handleSubmit}>
      <fieldset disabled={pending} className="space-y-4 min-w-0">
        <div>
          <label
            htmlFor={`${id}-name`}
            className="text-xs text-neutral-400 uppercase tracking-wide"
          >
            Name
          </label>
          <Input
            id={`${id}-name`}
            value={draft.name}
            onChange={(event) => updateDraft("name", event.target.value)}
            maxLength={limits.PROFILE_NAME}
            className="mt-1"
          />
        </div>
        <div>
          <label
            htmlFor={`${id}-pronouns`}
            className="text-xs text-neutral-400 uppercase tracking-wide"
          >
            Pronouns
          </label>
          <Input
            id={`${id}-pronouns`}
            value={draft.pronouns}
            onChange={(event) => updateDraft("pronouns", event.target.value)}
            maxLength={limits.PROFILE_PRONOUNS}
            className="mt-1"
          />
        </div>
        <div>
          <label
            htmlFor={`${id}-bio`}
            className="text-xs text-neutral-400 uppercase tracking-wide"
          >
            Bio
          </label>
          <Textarea
            id={`${id}-bio`}
            value={draft.bio}
            onChange={(event) => updateDraft("bio", event.target.value)}
            maxLength={limits.PROFILE_BIO}
            rows={4}
            className="mt-1"
          />
        </div>
        <div className="flex gap-2">
          <Button
            type="submit"
            disabled={!canSave || pending}
            className="disabled:opacity-50"
          >
            <Check size={14} className="inline -mt-0.5" />{" "}
            {pending ? "saving…" : "save"}
          </Button>
          <button
            type="button"
            onClick={() => {
              drafts.delete(draftKey);
              onCancel();
            }}
            className="inline-flex items-center gap-1.5 text-neutral-400 hover:text-neutral-300 text-xs"
          >
            <X size={14} /> cancel
          </button>
        </div>
        {failed && <p role="alert">Could not save your profile. Try again.</p>}
      </fieldset>
    </form>
  );
}
