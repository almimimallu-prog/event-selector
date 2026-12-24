"use client";

import { CheckCircle2, Star, TriangleAlert } from "lucide-react";
import { local } from "@/lib/dates";
import { type PlanDay, dayHeading } from "@/lib/plans";
import type { AppEvent } from "@/lib/types";
import { whenLabel } from "../event-row";
import type { HoverHandlers } from "./use-hover-card";

type PlanProps = { plan: AppEvent; onOpen: () => void; hover: HoverHandlers; undated?: boolean };

export function PlanButton({ plan, onOpen, hover, undated }: PlanProps) {
  const going = plan.user_state === "going";
  const Icon = going ? CheckCircle2 : Star;
  const place = plan.venue_name ?? plan.city;
  const hasTime = !undated && !plan.all_day;
  return (
    <button type="button" onClick={onOpen} {...hover}
            className={`block w-full shrink-0 rounded-lg px-3 py-2 text-left hover:brightness-95 ${going ? "bg-accent-soft text-accent" : "bg-warn-bg text-warn-fg"}`}>
      <span className="flex items-center justify-between gap-2">
        <span className={hasTime ? "font-display text-lg leading-tight font-medium tabular-nums" : "text-sm font-medium"}>
          {undated ? whenLabel(plan) : hasTime ? local(plan.start_at).hhmm : "Hora per confirmar"}
        </span>
        <span className="flex items-center gap-1">
          {plan.has_unseen_changes && <TriangleAlert size={16} aria-label="Ha canviat" />}
          <Icon size={16} className={going ? "" : "fill-current"} aria-label={going ? "Hi vaig" : "M'interessa"} />
        </span>
      </span>
      <span className="block text-[15px] leading-snug font-semibold text-fg [overflow-wrap:anywhere]">
        {plan.status === "maybe_cancelled" && <span className="text-gastro">[Cancel·lat?] </span>}{plan.title}
      </span>
      {place && <span className="block truncate text-xs text-fg-2">{place}</span>}
    </button>
  );
}

type Props = {
  planDay: PlanDay;
  today: string;
  selected: boolean;
  onOpen: (plan: AppEvent) => void;
  hoverFor: (id: string) => HoverHandlers;
};

export function DayCard({ planDay: { day, plans }, today, selected, onOpen, hoverFor }: Props) {
  const { title, detail } = dayHeading(day, today);
  return (
    <section data-day={day} aria-label={`${title}, ${detail}`}
             className={`scroll-mt-4 rounded-2xl border bg-surface p-3 ${selected ? "border-fg ring-1 ring-fg" : "border-line"} ${day < today ? "opacity-70" : ""}`}>
      <h2 className="mb-2 flex flex-wrap items-baseline gap-x-1.5 px-0.5">
        <span className="font-display text-lg font-medium">{title}</span>
        <span className="text-sm text-fg-3">{detail}</span>
      </h2>
      {/* Un dia molt ple es llisca dins de la targeta. */}
      <div className="flex max-h-80 flex-col gap-1.5 overflow-y-auto [scrollbar-width:thin]">
        {plans.map((p) => <PlanButton key={p.id} plan={p} onOpen={() => onOpen(p)} hover={hoverFor(p.id)} />)}
      </div>
    </section>
  );
}
