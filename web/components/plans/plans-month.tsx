"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { WEEKDAYS_SHORT, dayLabel } from "@/lib/dates";
import { type PlanDay, addMonths, monthLabel, weekdayOf } from "@/lib/plans";

const arrow = "grid size-9 place-items-center rounded-lg border border-line bg-surface text-fg-2 hover:bg-surface-2";
const legend = "rounded-full px-2.5 py-0.5 text-xs font-medium";

type Props = {
  /** «AAAA-MM» */
  month: string;
  days: PlanDay[];
  today: string;
  selectedDay: string | null;
  onMonth: (month: string) => void;
  onSelectDay: (day: string) => void;
};

/** El mes amb els dies ocupats en color: verd si hi ha algun «Hi vaig», groc si només «M'interessa». */
export function PlansMonth({ month, days, today, selectedDay, onMonth, onSelectDay }: Props) {
  const plansByDay = new Map(days.map((d) => [d.day, d.plans]));
  const [year, m] = month.split("-").map(Number);
  const length = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const dates = Array.from({ length }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);

  return (
    <section aria-label="Mes" className="rounded-2xl border border-line bg-surface p-4">
      <div className="mb-2 flex items-center gap-1.5">
        <h2 aria-live="polite" className="mr-auto font-display text-lg font-medium">{monthLabel(month)}</h2>
        <button type="button" aria-label="Mes anterior" onClick={() => onMonth(addMonths(month, -1))} className={arrow}><ChevronLeft size={17} /></button>
        <button type="button" aria-label="Mes següent" onClick={() => onMonth(addMonths(month, 1))} className={arrow}><ChevronRight size={17} /></button>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-sm tabular-nums">
        {WEEKDAYS_SHORT.map((w) => <span key={w} aria-hidden className="py-1 text-xs text-fg-3">{w}</span>)}
        {dates.map((day, i) => {
          const plans = plansByDay.get(day);
          const style = i === 0 ? { gridColumnStart: weekdayOf(day) + 1 } : undefined;
          const isToday = day === today;
          const todayMark = isToday ? "underline decoration-2 underline-offset-4" : "";
          if (!plans) {
            return (
              <span key={day} style={style} aria-current={isToday ? "date" : undefined}
                    className={`grid h-9 place-items-center ${isToday ? "font-semibold" : "text-fg-3"} ${todayMark}`}>{i + 1}</span>
            );
          }
          const going = plans.some((p) => p.user_state === "going");
          return (
            <button key={day} type="button" style={style} onClick={() => onSelectDay(day)} aria-pressed={day === selectedDay}
                    aria-current={isToday ? "date" : undefined}
                    aria-label={`${dayLabel(day)}, ${plans.length} ${plans.length === 1 ? "pla" : "plans"}`}
                    className={`h-9 rounded-lg font-semibold ${going ? "bg-accent-soft text-accent" : "bg-warn-bg text-warn-fg"} ${todayMark} ${day === selectedDay ? "ring-2 ring-fg" : ""}`}>
              {i + 1}
            </button>
          );
        })}
      </div>
      <p className="mt-3 flex gap-1.5">
        <span className={`${legend} bg-accent-soft text-accent`}>Hi vaig</span>
        <span className={`${legend} bg-warn-bg text-warn-fg`}>M&apos;interessa</span>
      </p>
    </section>
  );
}
