"use client";

import { CheckCircle2, Star } from "lucide-react";
import { type WheelEvent, useLayoutEffect, useRef } from "react";
import { MONTHS_SHORT, WEEKDAYS_SHORT, addDays, dayLabel } from "@/lib/dates";

export type DaySummary = { total: number; going: boolean; starred: boolean; dots: number };

const WEEKS_BEFORE = 4;
const WEEKS_AFTER = 16;
const WHEEL_PAUSE_MS = 350;

type Props = {
  /** Dilluns de la setmana carregada. */
  weekStart: string;
  day: string;
  /** Resum dels dies carregats; de la resta només se'n sap la data. */
  summaries: Map<string, DaySummary>;
  onPick: (day: string) => void;
};

/** Els dies, setmana a setmana: es llisca amb el dit (o amb la roda del ratolí) i es toca el dia que es vol. */
export function DayStrip({ weekStart, day, summaries, onPick }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const lastWheel = useRef(0);

  // S'obre per la setmana carregada, abans de pintar.
  useLayoutEffect(() => {
    const strip = ref.current;
    if (strip) strip.scrollLeft = strip.clientWidth * WEEKS_BEFORE;
  }, [weekStart]);

  // Un ratolí normal només té roda vertical: cada gir passa una setmana.
  function onWheel(e: WheelEvent) {
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX) || e.timeStamp - lastWheel.current < WHEEL_PAUSE_MS) return;
    lastWheel.current = e.timeStamp;
    ref.current?.scrollBy({ left: Math.sign(e.deltaY) * ref.current.clientWidth, behavior: "smooth" });
  }

  return (
    <div ref={ref} onWheel={onWheel} role="group" aria-label="Dies"
         className="flex shrink-0 snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none]">
      {Array.from({ length: WEEKS_BEFORE + 1 + WEEKS_AFTER }, (_, w) => {
        const monday = addDays(weekStart, (w - WEEKS_BEFORE) * 7);
        return (
          <div key={monday} className="grid w-full shrink-0 snap-start snap-always grid-cols-7 gap-1 px-px md:gap-1.5">
            {WEEKDAYS_SHORT.map((weekday, i) => {
              const key = addDays(monday, i);
              return <DayButton key={key} day={key} weekday={weekday} showMonth={i === 0} on={key === day}
                                summary={summaries.get(key)} onPick={onPick} />;
            })}
          </div>
        );
      })}
    </div>
  );
}

function DayButton({ day, weekday, showMonth, on, summary, onPick }: {
  day: string; weekday: string; showMonth: boolean; on: boolean; summary?: DaySummary; onPick: (day: string) => void;
}) {
  const [, month, date] = day.split("-").map(Number);
  const marked = summary?.going || summary?.starred;
  return (
    <button type="button" onClick={() => onPick(day)} aria-pressed={on}
            aria-label={summary ? `${dayLabel(day)}, ${summary.total} esdeveniments` : dayLabel(day)}
            className={`flex flex-col items-center gap-0.5 rounded-lg border px-0.5 py-1 text-xs ${on ? "border-accent bg-accent text-surface" : "border-line bg-surface text-fg-2"}`}>
      <span>{weekday}</span>
      <b className={`font-display text-lg leading-none font-medium md:text-[22px] ${on ? "" : "text-fg"}`}>{date}</b>
      <span className="flex h-3.5 items-center gap-0.5 text-[11px] leading-none">
        {summary?.going && <CheckCircle2 size={13} className={on ? "" : "text-going"} />}
        {summary?.starred && <Star size={13} className={on ? "fill-current" : "fill-star text-star"} />}
        {/* El mes, a principi de setmana i de mes, per saber on s'és en lliscar. */}
        {!marked && (showMonth || date === 1) && MONTHS_SHORT[month - 1]}
      </span>
      <span className="flex h-1.5 gap-0.5">
        {Array.from({ length: summary?.dots ?? 0 }, (_, j) => (
          <i key={j} className={`size-1.5 rounded-full ${on ? "bg-surface" : "bg-accent"}`} />
        ))}
      </span>
      <small className={`hidden h-4 text-[11px] tabular-nums md:block ${on ? "" : "text-fg-3"}`}>{summary?.total}</small>
    </button>
  );
}
