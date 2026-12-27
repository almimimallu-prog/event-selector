"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { groupPlans, monthOf } from "@/lib/plans";
import { score } from "@/lib/ranking";
import type { AppEvent, Prefs, Zone } from "@/lib/types";
import { AppNav, Brand, SECTIONS } from "../app-nav";
import { useMarks } from "../use-marks";
import { DayCard, PlanButton } from "./day-card";
import { EventHoverCard } from "./event-hover-card";
import { PlanDetail } from "./plan-detail";
import { PlansMonth } from "./plans-month";
import { useHoverCard } from "./use-hover-card";
import { usePlanDetail } from "./use-plan-detail";

const cards = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,230px),1fr))] items-start gap-3";

type Props = {
  events: AppEvent[];
  prefs: Prefs;
  zones: Zone[];
  today: string;
  /** Dia on situar-se en entrar (p. ex. el d'un pla acabat d'afegir). */
  initialDay: string | null;
  /** «Com ha anat?» */
  banner?: ReactNode;
  demo?: boolean;
};

/** Els meus plans: el mes amb els dies ocupats i una targeta per cada dia amb plans. */
export function PlansView({ events: initialEvents, prefs, zones, today, initialDay, banner, demo }: Props) {
  const { events, toggle, dismiss, setNote, error } = useMarks(initialEvents, demo);
  const [month, setMonth] = useState(monthOf(initialDay ?? today));
  const [selectedDay, setSelectedDay] = useState<string | null>(initialDay);
  const [showPast, setShowPast] = useState(initialDay !== null && initialDay < today);
  const { hovered, keep, close: closeCard, leave, handlersFor } = useHoverCard();
  const { openId, open: openDetail, close: closeDetail } = usePlanDetail();
  const list = useRef<HTMLDivElement>(null);

  const { days, undated } = groupPlans(events, today);
  const past = days.filter((d) => d.day < today);
  const shown = showPast ? days : days.filter((d) => d.day >= today);

  // Es busquen entre tots els carregats: si es desmarca un pla sense voler, encara es pot tornar a marcar.
  const open = events.find((e) => e.id === openId);
  const cardEvent = hovered && !open ? events.find((e) => e.id === hovered.id) : undefined;

  useEffect(() => {
    if (!selectedDay) return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    list.current?.querySelector(`[data-day="${selectedDay}"]`)?.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
  }, [selectedDay]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      closeCard();
      if (openId) closeDetail();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openId, closeCard, closeDetail]);

  function selectDay(day: string) {
    if (day < today) setShowPast(true);
    setSelectedDay(day === selectedDay ? null : day);
  }

  function openPlan(plan: AppEvent) {
    closeCard();
    openDetail(plan.id);
  }

  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 pb-24 md:pb-8">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3"><Brand /><AppNav /></header>
      <main>
        <div className="flex items-center gap-2 pb-3">
          <h1 className="mr-auto font-display text-2xl font-medium">{SECTIONS.plans}</h1>
          <Link href="/plans/nou?des=plans"
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface px-3 py-1.5 text-sm font-medium text-accent hover:bg-surface-2">
            <Plus size={16} /> Afegir
          </Link>
        </div>
        {banner}
        {error && <p role="alert" className="mb-3 rounded-lg bg-warn-bg px-3 py-2 text-sm text-warn-fg">{error}</p>}

        <div className="grid items-start gap-4 md:grid-cols-[300px_minmax(0,1fr)] md:gap-6">
          <div className="md:sticky md:top-4">
            <PlansMonth month={month} days={days} today={today} selectedDay={selectedDay} onMonth={setMonth} onSelectDay={selectDay} />
          </div>
          <div ref={list} className="flex min-w-0 flex-col gap-3">
            {past.length > 0 && (
              <button type="button" aria-expanded={showPast} onClick={() => setShowPast(!showPast)}
                      className="self-start text-sm font-medium text-accent underline">
                {showPast ? "Amagar els dies passats" : `Veure els dies passats (${past.length})`}
              </button>
            )}
            {shown.length === 0 && (
              <p className="rounded-2xl border border-line bg-surface px-5 py-10 text-center text-fg-3">
                No tens cap pla previst. Marca «M&apos;interessa» o «Hi vaig» als esdeveniments
                de l&apos;<Link href="/" className="text-accent underline">Agenda</Link>.
              </p>
            )}
            <div className={cards}>
              {shown.map((d) => (
                <DayCard key={d.day} planDay={d} today={today} selected={d.day === selectedDay} onOpen={openPlan} hoverFor={handlersFor} />
              ))}
            </div>
            {undated.length > 0 && (
              <section aria-label="Sense dia fix" className="pt-3">
                <h2 className="mb-2 text-sm font-medium text-fg-2">Sense dia fix</h2>
                <div className={cards}>
                  {undated.map((p) => <PlanButton key={p.id} plan={p} undated onOpen={() => openPlan(p)} hover={handlersFor(p.id)} />)}
                </div>
              </section>
            )}
          </div>
        </div>
      </main>

      {cardEvent && hovered && (
        <EventHoverCard event={cardEvent} anchor={hovered.anchor} onToggle={toggle} onOpen={openPlan}
                        onEnter={keep} onLeave={leave} onClose={closeCard} />
      )}
      {open && (
        <PlanDetail event={open} score={score(open, prefs, zones)} nearby={[]} onToggle={toggle} onNote={setNote}
                    onDismiss={(e, reason) => { dismiss(e, reason); closeDetail(); }}
                    onSelect={openDetail} onClose={closeDetail} demo={demo} />
      )}
    </div>
  );
}
