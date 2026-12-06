import { useCallback, useRef, useState } from "react";
import { Phone, Copy, Check } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import {
  discoveryQuery,
  pinCountsQuery,
} from "../../../features/community/queries";
import CommunityPicker from "../../community/components/CommunityPicker";
import { bbsToSuggestion } from "../../community/data/suggestions";
import CommunityDirectory from "../../community/components/CommunityDirectory";

import QueryState from "../../../ui/QueryState";

export default function LoggedOutHomePage() {
  const discovery = useQuery(discoveryQuery());
  const discovered = discovery.data?.items;
  const dids = discovered?.map((bbs) => bbs.did) ?? [];
  const pinCounts = useQuery(pinCountsQuery(dids));
  const suggestions = discovered?.map(bbsToSuggestion);
  const rankedByPins =
    discovered && pinCounts.data
      ? [...discovered].sort(
          (a, b) =>
            (pinCounts.data?.[b.did] ?? 0) - (pinCounts.data?.[a.did] ?? 0),
        )
      : discovered;
  const [tab, setTab] = useState<"brew" | "uv" | "telnet">("brew");

  const installCommands: Record<string, string> = {
    brew: "brew install alyraffauf/tap/atbbs\natbbs",
    uv: "uv tool install atbbs\natbbs",
    telnet: "telnet tel.atbbs.xyz",
  };

  const activeTab = "py-2 border-b-2 text-neutral-200 border-neutral-200";
  const inactiveTab =
    "py-2 border-b-2 text-neutral-400 hover:text-neutral-300 border-transparent";

  return (
    <div className="h-full flex flex-col justify-center">
      <title>atbbs</title>
      <div className="text-center pb-4">
        <picture>
          <source
            srcSet="/hero-dark.svg"
            media="(prefers-color-scheme: dark)"
          />
          <img
            src="/hero.svg"
            alt="@bbs"
            className="mx-auto mb-4"
            style={{ width: 276, imageRendering: "pixelated" }}
          />
        </picture>
        <h1 className="text-lg text-neutral-400 mb-3">
          Bulletin boards on the{" "}
          <a
            href="https://atproto.com"
            className="text-neutral-400 hover:text-neutral-300 underline underline-offset-2"
          >
            AT Protocol
          </a>
          .
        </h1>
        <p className="text-neutral-400 max-w-md mx-auto">
          Build a community from your existing account. Tightly curated, fully
          portable, open by design.
        </p>
      </div>

      <div className="border-t border-neutral-800 py-4">
        <h2 className="text-neutral-300 mb-4 flex items-center gap-2">
          <Phone size={16} /> Find a community
        </h2>
        <div className="mb-6">
          <CommunityPicker discovered={discovered} suggestions={suggestions} />
        </div>
        <QueryState query={discovery} label="the community directory">
          {discovery.data?.isPartial && (
            <p role="status">Some communities could not be loaded.</p>
          )}
          {pinCounts.isError && (
            <QueryState query={pinCounts} label="community rankings" />
          )}
          {rankedByPins && (
            <CommunityDirectory discovered={rankedByPins} limit={3} />
          )}
          {discovered?.length === 0 && !discovery.data?.isPartial && (
            <p>No communities found.</p>
          )}
        </QueryState>
      </div>

      <div className="border-t border-neutral-800 py-4">
        <h2 className="text-neutral-300 mb-4">Better yet, use your terminal</h2>
        <div className="flex gap-4 border-b border-neutral-800 mb-4">
          {(["brew", "uv", "telnet"] as const).map((installer) => (
            <button
              key={installer}
              type="button"
              aria-pressed={tab === installer}
              onClick={() => setTab(installer)}
              className={tab === installer ? activeTab : inactiveTab}
            >
              {installer}
            </button>
          ))}
        </div>
        <div className="relative">
          <pre className="bg-neutral-900 border border-neutral-800 rounded px-4 py-3 pr-12 text-neutral-400 text-xs">
            {installCommands[tab].split("\n").map((line, i) => (
              <span key={`${tab}-${i}`}>
                {i > 0 && "\n"}
                <span className="select-none">$ </span>
                {line}
              </span>
            ))}
          </pre>
          <CopyCommandButton key={tab} command={installCommands[tab]} />
        </div>
      </div>
    </div>
  );
}

function CopyCommandButton({ command }: { command: string }) {
  const [status, setStatus] = useState<"idle" | "copying" | "copied" | "error">(
    "idle",
  );
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);

  const trackMount = useCallback((node: HTMLButtonElement | null) => {
    if (!node) return;
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (resetTimer.current !== null) {
        clearTimeout(resetTimer.current);
        resetTimer.current = null;
      }
    };
  }, []);

  async function handleCopy() {
    if (resetTimer.current !== null) {
      clearTimeout(resetTimer.current);
      resetTimer.current = null;
    }
    setStatus("copying");
    try {
      await navigator.clipboard.writeText(command);
      if (!mounted.current) return;
      setStatus("copied");
      resetTimer.current = setTimeout(() => {
        resetTimer.current = null;
        setStatus("idle");
      }, 1500);
    } catch {
      if (!mounted.current) return;
      setStatus("error");
    }
  }

  return (
    <>
      <button
        ref={trackMount}
        type="button"
        disabled={status === "copying"}
        onClick={() => void handleCopy()}
        className="absolute top-2.5 right-2.5 text-neutral-500 hover:text-neutral-300"
        aria-label={
          status === "copied" ? "Copied to clipboard" : "Copy to clipboard"
        }
      >
        {status === "copied" ? <Check size={14} /> : <Copy size={14} />}
      </button>
      {status === "error" && (
        <p role="alert">
          Could not copy the command. Select and copy it manually.
        </p>
      )}
    </>
  );
}
