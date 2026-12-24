"use client";

import { ThumbsDown, ThumbsUp } from "lucide-react";
import { useState, useTransition } from "react";
import { rateEvent } from "./rating-actions";

/** Pla marcat (⭐ o ✅) que ja ha passat i encara no s'ha valorat. */
export interface PastPlan {
  eventId: string;
  title: string;
  startAt: string;
  allDay: boolean;
  place: string | null;
}

const VISIBLE = 4;
const btn = "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-sm font-medium disabled:opacity-50";

const when = (p: PastPlan) =>
  new Date(p.startAt).toLocaleString("ca", {
    timeZone: "Europe/Madrid", weekday: "short", day: "numeric", month: "short",
    ...(p.allDay ? {} : { hour: "2-digit", minute: "2-digit" }),
  });

function PlanRow({ plan, onDone }: { plan: PastPlan; onDone: (message: string | null, error?: boolean) => void }) {
  const [pending, start] = useTransition();
  const [asking, setAsking] = useState(false);
  const [why, setWhy] = useState("");

  const rate = (rating: -1 | 1) => start(async () => {
    const error = await rateEvent(plan.eventId, rating, why);
    if (error) return onDone(error, true);
    onDone(rating === -1
      ? `Apuntat: «${plan.title}» no t'ha agradat. No et tornarem a proposar les seves repeticions.`
      : `Apuntat: «${plan.title}» t'ha agradat. Et proposarem més coses així.`);
  });

  return (
    <li className={`flex flex-col gap-2 py-2.5 ${pending ? "opacity-60" : ""}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{plan.title}</p>
          <p className="text-xs text-fg-3">{[when(plan), plan.place].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="flex gap-1.5">
          <button type="button" disabled={pending} onClick={() => rate(1)} aria-label={`M'ha agradat: ${plan.title}`}
                  className={`${btn} border-line bg-surface text-fg-2 hover:bg-surface-2`}>
            <ThumbsUp size={15} /> Bé
          </button>
          <button type="button" disabled={pending} onClick={() => setAsking(!asking)} aria-expanded={asking}
                  aria-label={`No m'ha agradat: ${plan.title}`}
                  className={`${btn} ${asking ? "border-transparent bg-gastro text-surface" : "border-line bg-surface text-fg-2 hover:bg-surface-2"}`}>
            <ThumbsDown size={15} /> Malament
          </button>
        </div>
      </div>
      {asking && (
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); rate(-1); }}>
          <input value={why} onChange={(e) => setWhy(e.target.value)} maxLength={500} autoFocus
                 placeholder="Per què? (opcional: queda a la nota personal)" aria-label="Per què no t'ha agradat"
                 className="h-9 min-w-0 flex-1 rounded-lg border border-line bg-bg px-3 text-sm outline-none focus:border-accent" />
          <button type="submit" disabled={pending}
                  className="h-9 rounded-lg bg-gastro px-3 text-sm font-semibold text-surface disabled:opacity-60">
            Desar i no repetir
          </button>
        </form>
      )}
    </li>
  );
}

/** «Com ha anat?»: plans passats per valorar, a sobre d'Els meus plans. */
export function PastToRate({ plans, defaultOpen = true }: { plans: PastPlan[]; defaultOpen?: boolean }) {
  const [done, setDone] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState(defaultOpen);
  const [showAll, setShowAll] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const pending = plans.filter((p) => !done.has(p.eventId));
  if (pending.length === 0 && !message) return null;
  const shown = showAll ? pending : pending.slice(0, VISIBLE);

  return (
    <section className="mb-3 rounded-2xl border border-line bg-surface px-4 py-3" aria-label="Com ha anat?">
      {pending.length > 0 && (
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open}
                className="flex w-full items-baseline justify-between gap-2 text-left">
          <span className="font-display text-lg font-medium">Com ha anat?</span>
          <span className="text-sm text-fg-3">
            {pending.length === 1 ? "1 pla passat per valorar" : `${pending.length} plans passats per valorar`}
          </span>
        </button>
      )}
      {open && pending.length > 0 && (
        <>
          <p className="text-xs text-fg-3">
            Si no t&apos;ha agradat, no et tornarem a proposar les seves repeticions (la mateixa sèrie, o el mateix
            local o organitzador amb un títol semblant).
          </p>
          <ul className="divide-y divide-line">
            {shown.map((p) => (
              <PlanRow key={p.eventId} plan={p} onDone={(text, error = false) => {
                if (!error) setDone((d) => new Set(d).add(p.eventId));
                setMessage(text ? { text, error } : null);
              }} />
            ))}
          </ul>
          {pending.length > VISIBLE && (
            <button type="button" onClick={() => setShowAll(!showAll)} className="text-sm text-accent underline">
              {showAll ? "Mostrar-ne menys" : `Veure'ls tots (${pending.length})`}
            </button>
          )}
        </>
      )}
      {message && <p className={`mt-1 text-sm ${message.error ? "text-gastro" : "text-going"}`}>{message.text}</p>}
    </section>
  );
}
