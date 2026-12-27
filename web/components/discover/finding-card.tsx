"use client";

import { ExternalLink, Plus, X } from "lucide-react";
import { useState, useTransition } from "react";
import { followDiscovery, setDiscoveryDismissed } from "@/app/descobrir/actions";
import type { Discovery, Finding } from "@/lib/discover";
import { FoundEventRow } from "./found-event";

const EXAMPLES = 3;
const secondary = "inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-surface px-3 text-sm text-fg-2 hover:bg-surface-2 disabled:opacity-60";

function Why({ via }: { via: Discovery["found_via"] }) {
  if (!via.length) return null;
  return (
    <p className="line-clamp-2 text-xs text-fg-3">
      Trobat a través de{" "}
      {via.map((v, i) => (
        <span key={v.name}>
          {i > 0 && (i === via.length - 1 ? " i " : ", ")}
          {v.url ? <a href={v.url} target="_blank" rel="noopener noreferrer" className="underline hover:text-accent">{v.name}</a> : v.name}
        </span>
      ))}
    </p>
  );
}

/** Un lloc nou amb exemples del que hi fan, o un acte solt. */
export function FindingCard({ finding: { discovery, events, isPlace }, demo }: { finding: Finding; demo?: boolean }) {
  const [state, setState] = useState<"open" | "followed" | "dismissed">("open");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const name = discovery.title ?? discovery.host;
  const run = (action: () => Promise<string | null>, next: typeof state) => start(async () => {
    const message = demo ? null : await action();
    setError(message);
    if (!message) setState(next);
  });

  if (state !== "open") {
    return (
      <li className="flex items-center justify-between gap-3 rounded-2xl border border-dashed border-line px-4 py-3 text-sm text-fg-2">
        <span role="status" className="min-w-0">
          {state === "followed" ? <>Ja segueixes <b>{name}</b>. Els seus actes arribaran a la propera actualització.</> : <>«{name}» amagat.</>}
        </span>
        {state === "dismissed" && (
          <button type="button" disabled={pending} onClick={() => run(() => setDiscoveryDismissed(discovery.id, false), "open")}
                  className="shrink-0 font-medium text-accent underline">Desfer</button>
        )}
      </li>
    );
  }

  return (
    <li className={`flex flex-col gap-2 rounded-2xl border border-line bg-surface p-4 ${pending ? "opacity-60" : ""}`}>
      {isPlace && (
        <div className="min-w-0">
          <h3 className="font-display text-lg leading-tight font-medium [overflow-wrap:anywhere]">
            <a href={discovery.url} target="_blank" rel="noopener noreferrer" className="hover:text-accent">
              {name} <ExternalLink size={14} className="inline text-fg-3" aria-label="Obrir el web" />
            </a>
          </h3>
          <p className="text-xs text-fg-3">
            {[discovery.city, `${discovery.events_count} actes previstos`].filter(Boolean).join(" · ")}
          </p>
          {discovery.description && <p className="mt-1 line-clamp-2 text-sm text-fg-2">{discovery.description}</p>}
        </div>
      )}
      <ul className="divide-y divide-line">
        {events.slice(0, isPlace ? EXAMPLES : 1).map((e) => (
          <FoundEventRow key={e.key} discoveryId={discovery.id} event={e} onError={setError} demo={demo} />
        ))}
      </ul>
      {!isPlace && events[0].summary_ca && <p className="text-sm text-fg-2">{events[0].summary_ca}</p>}
      <Why via={discovery.found_via} />
      {error && <p role="alert" className="text-sm text-gastro">{error}</p>}
      <div className="mt-auto flex flex-wrap gap-2 pt-1">
        {isPlace && (
          <button type="button" disabled={pending} onClick={() => run(() => followDiscovery(discovery.id), "followed")}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-accent px-3 text-sm font-semibold text-surface disabled:opacity-60">
            <Plus size={16} /> Seguir
          </button>
        )}
        <button type="button" disabled={pending} onClick={() => run(() => setDiscoveryDismissed(discovery.id, true), "dismissed")} className={secondary}>
          <X size={16} /> No m&apos;interessa
        </button>
      </div>
    </li>
  );
}
