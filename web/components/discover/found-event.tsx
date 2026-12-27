"use client";

import { Check, CheckCircle2, Star } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";
import { addDiscoveredEvent } from "@/app/descobrir/actions";
import { WEEKDAYS_SHORT, local, shortDate } from "@/lib/dates";
import type { FoundEvent } from "@/lib/discover";

const icon = "grid size-9 shrink-0 place-items-center rounded-lg border border-line bg-surface text-fg-2 hover:bg-surface-2 disabled:opacity-50";

function when(e: FoundEvent): string {
  if (e.kind === "long_running") return e.end_at ? `Fins al ${shortDate(e.end_at)}` : "Permanent";
  const l = local(e.start_at);
  return `${WEEKDAYS_SHORT[l.weekday]} ${shortDate(e.start_at)}${e.all_day ? "" : ` · ${l.hhmm}`}`;
}

type Props = { discoveryId: string; event: FoundEvent; onError: (message: string | null) => void; demo?: boolean };

/** Un acte trobat, amb «M'interessa» i «Hi vaig» (l'afegeixen als plans). */
export function FoundEventRow({ discoveryId, event, onError, demo }: Props) {
  const [added, setAdded] = useState(false);
  const [pending, start] = useTransition();
  const add = (state: "interested" | "going") => start(async () => {
    const error = demo ? null : await addDiscoveredEvent(discoveryId, event.key, state);
    onError(error);
    if (!error) setAdded(true);
  });
  const place = [event.venue_name, event.city].filter((p, i, all) => p && all.indexOf(p) === i).join(", ");

  return (
    <li className={`flex items-center gap-2 py-2 ${pending ? "opacity-60" : ""}`}>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium text-fg-2 tabular-nums">
          {when(event)}
          {event.far && <span className="ml-1.5 rounded-full bg-warn-bg px-1.5 py-px text-[11px] text-warn-fg">Lluny</span>}
        </p>
        <p className="line-clamp-2 text-[15px] leading-snug font-medium [overflow-wrap:anywhere]">
          {event.url
            ? <a href={event.url} target="_blank" rel="noopener noreferrer" className="hover:text-accent hover:underline">{event.title}</a>
            : event.title}
        </p>
        {place && <p className="truncate text-xs text-fg-3">{place}</p>}
      </div>
      {added ? (
        <Link href={`/plans?dia=${local(event.start_at).key}`} className="inline-flex shrink-0 items-center gap-1 text-sm font-medium text-going hover:underline">
          <Check size={16} aria-hidden /> A Marcats
        </Link>
      ) : (
        <span className="flex shrink-0 gap-1">
          <button type="button" disabled={pending} onClick={() => add("interested")} title="M'interessa" aria-label={`M'interessa: ${event.title}`} className={icon}><Star size={17} /></button>
          <button type="button" disabled={pending} onClick={() => add("going")} title="Hi vaig" aria-label={`Hi vaig: ${event.title}`} className={icon}><CheckCircle2 size={17} /></button>
        </span>
      )}
    </li>
  );
}
