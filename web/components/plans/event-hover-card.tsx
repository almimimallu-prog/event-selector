"use client";

import { CheckCircle2, Clock, MapPin, Star, Ticket } from "lucide-react";
import { useEffect, useLayoutEffect, useRef } from "react";
import { dayLabel, local } from "@/lib/dates";
import { signupLink } from "@/lib/duplicates";
import { mapsUrl } from "@/lib/links";
import { dayOf } from "@/lib/plans";
import { nearestZoneLabel } from "@/lib/ranking";
import type { AppEvent } from "@/lib/types";
import { CategoryChip, explanation, priceLabel } from "../event-row";

const MARGIN = 12;
const GAP = 6;
const btn = "inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium";
const btnOff = "border-line bg-surface hover:bg-surface-2";
const link = "text-accent underline";

function timeText(event: AppEvent): string {
  if (event.all_day) return "hora per confirmar";
  const end = event.end_at && event.kind === "session" ? `–${local(event.end_at).hhmm}` : "";
  return `${local(event.start_at).hhmm}${end}`;
}

type Props = {
  event: AppEvent;
  anchor: HTMLElement;
  onToggle: (event: AppEvent, state: "interested" | "going") => void;
  onOpen: (event: AppEvent) => void;
  onEnter: () => void;
  onLeave: () => void;
  onClose: () => void;
};

/** Targeta amb la informació completa, al costat de l'esdeveniment que té el ratolí a sobre. */
export function EventHoverCard({ event, anchor, onToggle, onOpen, onEnter, onLeave, onClose }: Props) {
  const ref = useRef<HTMLDivElement>(null);

  // A sota de l'esdeveniment o, si no hi cap, a sobre; sempre dins de la finestra.
  useLayoutEffect(() => {
    const card = ref.current;
    if (!card) return;
    const r = anchor.getBoundingClientRect();
    const left = Math.max(MARGIN, Math.min(r.left, window.innerWidth - card.offsetWidth - MARGIN));
    const fitsBelow = r.bottom + GAP + card.offsetHeight + MARGIN < window.innerHeight;
    const top = fitsBelow ? r.bottom + GAP : Math.max(MARGIN, r.top - card.offsetHeight - GAP);
    card.style.left = `${left}px`;
    card.style.top = `${top}px`;
  }, [anchor, event.id]);

  // En desplaçar la pàgina, el calendari o un dia, la targeta quedaria despenjada: es tanca.
  useEffect(() => {
    const onScroll = (e: Event) => {
      if (!(e.target instanceof Node && ref.current?.contains(e.target))) onClose();
    };
    window.addEventListener("scroll", onScroll, true);
    return () => window.removeEventListener("scroll", onScroll, true);
  }, [onClose]);

  const where = [event.venue_name, event.city, nearestZoneLabel(event)].filter(Boolean).join(" · ");
  const price = priceLabel(event);
  const signup = signupLink(event);
  const about = explanation(event);
  const description = event.description?.trim();
  const maps = mapsUrl(event);
  const interested = event.user_state === "interested";
  const going = event.user_state === "going";

  return (
    <div ref={ref} role="dialog" aria-label={event.title} onPointerEnter={onEnter} onPointerLeave={onLeave}
         className="fixed z-40 flex max-h-[min(440px,70vh)] w-[min(360px,calc(100vw-24px))] flex-col gap-2.5 overflow-y-auto overscroll-contain rounded-2xl border border-line bg-surface p-4 text-sm shadow-xl">
      <div><CategoryChip event={event} /></div>
      <h3 className="font-display text-lg leading-tight font-medium text-balance">{event.title}</h3>
      {event.status === "maybe_cancelled" && (
        <p className="rounded-lg bg-warn-bg px-3 py-1.5 text-warn-fg">Potser s&apos;ha cancel·lat.</p>
      )}
      <p className="flex items-start gap-2 text-fg-2"><Clock size={16} className="mt-0.5 shrink-0 text-fg-3" />{dayLabel(dayOf(event))} · {timeText(event)}</p>
      {where && <p className="flex items-start gap-2 text-fg-2"><MapPin size={16} className="mt-0.5 shrink-0 text-fg-3" />{where}</p>}
      {price && <p className="flex items-start gap-2 text-fg-2"><Ticket size={16} className="mt-0.5 shrink-0 text-fg-3" />{price}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={going} onClick={() => onToggle(event, "going")}
                className={`${btn} ${going ? "border-transparent bg-accent text-surface" : btnOff}`}>
          <CheckCircle2 size={16} /> Hi vaig
        </button>
        <button type="button" aria-pressed={interested} onClick={() => onToggle(event, "interested")}
                className={`${btn} ${interested ? "border-transparent bg-warn-bg text-warn-fg" : btnOff}`}>
          <Star size={16} className={interested ? "fill-current" : ""} /> M&apos;interessa
        </button>
      </div>
      {about && <p>{about}</p>}
      {description && description !== about && <p className="whitespace-pre-line text-fg-2">{description}</p>}
      <p className="flex flex-wrap gap-x-3.5 gap-y-1">
        <button type="button" onClick={() => onOpen(event)} className={link}>Obrir la fitxa</button>
        {event.sources.filter((s) => s.url).map((s) => (
          <a key={s.name + s.url} href={s.url!} target="_blank" rel="noopener noreferrer" className={link}>{s.name}</a>
        ))}
        {signup && <a href={signup.url} target="_blank" rel="noopener noreferrer" className={link}>{signup.label}</a>}
        {maps && <a href={maps} target="_blank" rel="noopener noreferrer" className={link}>Mapa</a>}
      </p>
    </div>
  );
}
