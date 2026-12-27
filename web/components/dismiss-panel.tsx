"use client";

import { User, Users } from "lucide-react";
import { useState, useTransition } from "react";
import { blockWord } from "@/app/configuracio/prefs-actions";
import { DISMISS_REASONS } from "@/lib/categories";
import type { AppEvent, BlockedZone, DismissReason } from "@/lib/types";
import { announceBlockedWord } from "./blocked-word-toast";

const MIN_LETTERS = 2;
const MAX_LETTERS = 40;
const SUGGESTED_TAGS = 6;
const chip = "rounded-full border border-line bg-surface px-3 py-1 text-[13px] font-medium text-fg-2 hover:bg-surface-2";

type Props = {
  event: AppEvent;
  onDismiss: (event: AppEvent, reason: DismissReason | null) => void;
  /** Quants dels actes carregats amagaria una paraula. */
  countHidden?: (word: string) => number;
  demo?: boolean;
};

/** «Descartar»: el motiu (opcional) i, si es vol, una paraula clau per no veure més actes com aquest. */
export function DismissPanel({ event, onDismiss, countHidden, demo }: Props) {
  return (
    <div className="flex flex-col gap-3 rounded-lg border border-dashed border-line p-2.5">
      <div className="flex flex-wrap gap-1.5">
        <p className="w-full text-sm text-fg-2">Per què el descartes? (opcional, ajuda el rànquing)</p>
        {DISMISS_REASONS.map((r, i) => (
          <button key={r.key} type="button" onClick={() => onDismiss(event, r.key)} className={chip}>
            <span className="hidden md:inline">{i + 1} · </span>{r.label}
          </button>
        ))}
        <button type="button" onClick={() => onDismiss(event, null)} className={chip}>Només amagar</button>
      </div>
      <BlockWordForm key={event.id} event={event} countHidden={countHidden} demo={demo}
                     onBlocked={() => onDismiss(event, null)} />
    </div>
  );
}

function BlockWordForm({ event, countHidden, demo, onBlocked }: Pick<Props, "event" | "countHidden" | "demo"> & { onBlocked: () => void }) {
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const word = draft.trim().toLowerCase();
  const valid = word.length >= MIN_LETTERS;
  const hidden = valid ? countHidden?.(word) : undefined;

  function block(zone: BlockedZone) {
    if (!valid || pending) return;
    start(async () => {
      try {
        const result = demo ? { error: null, added: true } : await blockWord(word, zone);
        setError(result.error);
        if (result.error) return;
        announceBlockedWord({ word, zone, added: result.added, demo });
        onBlocked();
      } catch {
        setError("No s'ha pogut desar. Torna-ho a provar.");
      }
    });
  }

  const button = "inline-flex h-10 flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold whitespace-nowrap disabled:opacity-50";
  return (
    <form onSubmit={(e) => { e.preventDefault(); block("personal"); }} className="flex flex-col gap-2 border-t border-line pt-2.5">
      <label htmlFor="paraula-clau" className="text-sm text-fg-2">
        O no vull veure més actes amb aquesta paraula:
      </label>
      {event.tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {event.tags.slice(0, SUGGESTED_TAGS).map((tag) => (
            <button key={tag} type="button" aria-pressed={word === tag.toLowerCase()} onClick={() => setDraft(tag)} className={chip}>
              {tag}
            </button>
          ))}
        </div>
      )}
      <input id="paraula-clau" value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={MAX_LETTERS}
             autoComplete="off" placeholder="p. ex. infantil, networking"
             className="h-10 min-w-0 rounded-lg border border-line bg-bg px-3 outline-none focus:border-accent" />
      {hidden !== undefined && (
        <p className="text-xs text-fg-3" aria-live="polite">
          {hidden === 0 ? "Ara no amaga cap dels actes carregats." : `Amaga ${hidden} ${hidden === 1 ? "acte" : "actes"} dels que hi ha carregats ara.`}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" disabled={!valid || pending} className={`${button} bg-accent text-surface`}>
          <User size={15} aria-hidden /> Només per a mi
        </button>
        <button type="button" disabled={!valid || pending} onClick={() => block("common")} className={`${button} border border-accent text-accent`}>
          <Users size={15} aria-hidden /> Per a tothom
        </button>
      </div>
      {error && <p role="alert" className="text-sm text-gastro">{error}</p>}
    </form>
  );
}
