import { useId, useState, type SyntheticEvent } from "react";
import { LogIn } from "lucide-react";
import { useAuth } from "../auth";
import { loginErrorMessage } from "../browserOAuth";
import { useHandleSearch } from "../../identity/useHandleSearch";
import { useDropdown } from "../../../ui/useDropdown";
import HandleInput from "../../identity/components/HandleInput";
import HandleSuggestions from "../../identity/components/HandleSuggestions";
import { Button } from "../../../ui/Form";

export default function LoginForm() {
  const listboxId = useId();
  const { login } = useAuth();
  const [handle, setHandle] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const {
    suggestions,
    search: searchHandle,
    clear: clearSuggestions,
  } = useHandleSearch();
  const dropdown = useDropdown({
    query: handle,
    optionIds: suggestions.map((suggestion) => suggestion.handle),
    onSelect: (index) => selectHandle(suggestions[index].handle),
  });

  function selectHandle(selected: string) {
    setHandle(selected);
    clearSuggestions();
    dropdown.close();
  }

  async function onSubmit(event: SyntheticEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await login(handle.trim());
    } catch (err) {
      console.error("Login failed:", err);
      setError(loginErrorMessage(err));
      setBusy(false);
    }
  }

  return (
    <>
      {error && <p className="text-sm text-red-400 mb-3">{error}</p>}

      <div>
        <form onSubmit={onSubmit} className="flex gap-2">
          <HandleInput
            name="handle"
            value={handle}
            onChange={(value) => {
              setHandle(value);
              searchHandle(value);
              dropdown.onFocus();
            }}
            onFocus={dropdown.onFocus}
            onBlur={dropdown.onBlur}
            onKeyDown={dropdown.onKeyDown}
            role="combobox"
            aria-controls={dropdown.open ? listboxId : undefined}
            required
            className="flex-1"
            aria-autocomplete="list"
            aria-expanded={dropdown.open}
            aria-activedescendant={
              dropdown.activeIndex >= 0
                ? `${listboxId}-option-${dropdown.activeIndex}`
                : undefined
            }
            aria-label="Enter your handle"
          />
          <Button type="submit" disabled={busy} aria-label="Log in">
            {busy ? "..." : <LogIn size={16} />}
          </Button>
        </form>
        {dropdown.open && (
          <HandleSuggestions
            suggestions={suggestions}
            activeIndex={dropdown.activeIndex}
            onSelect={selectHandle}
            listboxId={listboxId}
          />
        )}
      </div>
    </>
  );
}
