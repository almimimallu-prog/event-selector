import type { SupabaseClient } from "@supabase/supabase-js";
import { loadEvents } from "./data";
import { MONTHS, WEEKDAYS, addDays, local, madridMidnight } from "./dates";
import type { AppEvent } from "./types";

/** Quant temps enrere i endavant es poden consultar els plans. */
const RANGE_DAYS = 365;

export type PlanDay = { day: string; plans: AppEvent[] };

export const isMine = (event: AppEvent): boolean => event.user_state === "going" || event.user_state === "interested";

export const dayOf = (event: AppEvent): string => local(event.start_at).key;

/** Per hora; els que no en tenen, al final. */
function byTime(a: AppEvent, b: AppEvent): number {
  return Number(a.all_day) - Number(b.all_day) || a.start_at.localeCompare(b.start_at) || a.title.localeCompare(b.title, "ca");
}

/** Les exposicions, i els cursos sense una propera sessió, no tenen un dia concret. */
function hasFixedDay(event: AppEvent, today: string): boolean {
  return event.kind === "session" || (event.kind === "course" && dayOf(event) >= today);
}

/** Reparteix els plans marcats per dies (en ordre) i separa els que no tenen dia fix. */
export function groupPlans(events: AppEvent[], today: string): { days: PlanDay[]; undated: AppEvent[] } {
  const plans = events.filter(isMine);
  const byDay = new Map<string, AppEvent[]>();
  for (const plan of plans.filter((p) => hasFixedDay(p, today))) {
    const day = dayOf(plan);
    byDay.set(day, [...(byDay.get(day) ?? []), plan]);
  }
  return {
    days: [...byDay].map(([day, list]) => ({ day, plans: list.sort(byTime) })).sort((a, b) => a.day.localeCompare(b.day)),
    undated: plans.filter((p) => !hasFixedDay(p, today)),
  };
}

/** Tot el que l'usuari ha marcat; dels plans amb dia, també els que ja han passat. */
export async function loadPlans(supabase: SupabaseClient, today: string): Promise<AppEvent[]> {
  const from = madridMidnight(today);
  const to = madridMidnight(addDays(today, RANGE_DAYS));
  const lists = await Promise.all([
    loadEvents(supabase, madridMidnight(addDays(today, -RANGE_DAYS)), to, "session", true),
    loadEvents(supabase, from, to, "course", true),
    loadEvents(supabase, from, to, "long_running", true),
  ]);
  return lists.flat();
}

/** «AAAA-MM» desplaçat `n` mesos. */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}

export const monthOf = (day: string): string => day.slice(0, 7);

export function monthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const name = MONTHS[m - 1];
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${y}`;
}

/** 0 = dilluns. */
export const weekdayOf = (day: string): number => local(`${day}T12:00:00Z`).weekday;

/** Títol i subtítol de la targeta d'un dia: «Avui» / «dijous 24 desembre». */
export function dayHeading(day: string, today: string): { title: string; detail: string } {
  const [year, month, date] = day.split("-").map(Number);
  const weekday = WEEKDAYS[weekdayOf(day)];
  const monthName = `${MONTHS[month - 1]}${day.slice(0, 4) === today.slice(0, 4) ? "" : ` ${year}`}`;
  const relative = day === today ? "Avui" : day === addDays(today, 1) ? "Demà" : null;
  return relative
    ? { title: relative, detail: `${weekday.toLowerCase()} ${date} ${monthName}` }
    : { title: `${weekday} ${date}`, detail: monthName };
}
