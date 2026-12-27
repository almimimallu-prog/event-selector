"use client";

import { X } from "lucide-react";
import { useEffect, useState, useTransition } from "react";
import { editBlockedWord } from "@/app/configuracio/prefs-actions";
import type { BlockedZone } from "@/lib/types";

/** `added` = false: la paraula ja hi era (i, per tant, no es pot desfer des d'aquí). */
type BlockedWord = { word: string; zone: BlockedZone; added: boolean; demo?: boolean };

const EVENT = "paraula-bloquejada";
const VISIBLE_MS = 10_000;

export function announceBlockedWord(detail: BlockedWord): void {
  window.dispatchEvent(new CustomEvent<BlockedWord>(EVENT, { detail }));
}

/** Avís amb «Desfer». És al layout perquè, en descartar un acte, la fitxa on s'ha escrit la paraula es tanca. */
export function BlockedWordToast() {
  const [blocked, setBlocked] = useState<BlockedWord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    const onBlocked = (e: Event) => { setError(null); setBlocked((e as CustomEvent<BlockedWord>).detail); };
    window.addEventListener(EVENT, onBlocked);
    return () => window.removeEventListener(EVENT, onBlocked);
  }, []);

  useEffect(() => {
    if (!blocked || pending || error) return;
    const timer = setTimeout(() => setBlocked(null), VISIBLE_MS);
    return () => clearTimeout(timer);
  }, [blocked, pending, error]);

  if (!blocked) return null;
  const { word, zone, added, demo } = blocked;

  function undo() {
    start(async () => {
      try {
        const failed = demo ? null : await editBlockedWord(word, "remove", zone);
        setError(failed);
        if (!failed) setBlocked(null);
      } catch {
        setError("No s'ha pogut desfer. La pots treure des de Configuració.");
      }
    });
  }

  return (
    <div role="status" className="fixed inset-x-3 bottom-20 z-[60] mx-auto flex max-w-md items-center gap-3 rounded-xl bg-fg px-4 py-3 text-sm text-surface shadow-lg md:bottom-6">
      <p className="min-w-0 flex-1 break-words">
        {error ?? (added
          ? `«${word}» bloquejada ${zone === "common" ? "per a tothom" : "només per a tu"}.`
          : `«${word}» ja estava bloquejada.`)}
      </p>
      {added && (
        <button type="button" onClick={undo} disabled={pending} className="shrink-0 font-semibold underline disabled:opacity-60">
          Desfer
        </button>
      )}
      <button type="button" onClick={() => { setBlocked(null); setError(null); }} aria-label="Tancar l'avís" className="shrink-0">
        <X size={16} />
      </button>
    </div>
  );
}
