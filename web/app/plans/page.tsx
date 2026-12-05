import { EventBrowser } from "@/components/event-browser";
import { loadEvents, loadSettings } from "@/lib/data";
import { addDays, madridMidnight, todayKey } from "@/lib/dates";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import type { Kind } from "@/lib/types";
import { type PastPlan, PastToRate } from "./past-to-rate";

export const metadata = { title: "Els meus plans · Event Selector" };

// «Com ha anat?»: plans marcats dels darrers dies que ja han passat i encara no s'han valorat.
const RATE_WINDOW_DAYS = 90;

type PastRow = {
  event_id: string;
  events: { title: string; start_at: string; all_day: boolean; city: string | null; venues: { name: string } | null };
};

async function loadPastToRate(supabase: SupabaseClient, now: Date): Promise<PastPlan[]> {
  const since = new Date(now.getTime() - RATE_WINDOW_DAYS * 86_400_000).toISOString();
  const { data, error } = await supabase
    .from("user_events")
    .select("event_id, events!inner(title, start_at, all_day, city, venues(name))")
    .in("state", ["going", "interested"])
    .is("rating", null)
    .lt("events.start_at", now.toISOString())
    .gte("events.start_at", since);
  if (error) return []; // p. ex. la migració 20261128000000 encara no és aplicada: sense bloc
  return ((data ?? []) as unknown as PastRow[])
    .map((r) => ({
      eventId: r.event_id, title: r.events.title, startAt: r.events.start_at, allDay: r.events.all_day,
      place: [r.events.venues?.name, r.events.city].filter(Boolean).join(", ") || null,
    }))
    .sort((a, b) => b.startAt.localeCompare(a.startAt)); // el més recent primer
}

// Tot el que has marcat amb ⭐ o ✅, de qualsevol tipus, per ordre de data.
export default async function PlansPage() {
  const today = todayKey();
  const from = madridMidnight(today);
  const to = madridMidnight(addDays(today, 365));
  const supabase = await createClient();
  const kinds: Kind[] = ["session", "long_running", "course"];
  const [{ prefs, zones }, toRate, ...lists] = await Promise.all([
    loadSettings(supabase),
    loadPastToRate(supabase, new Date()),
    ...kinds.map((k) => loadEvents(supabase, from, to, k, true)),
  ]);
  return (
    <EventBrowser mode="list" title="Els meus plans" sort="date"
                  emptyText="Encara no has marcat res. Fes servir ⭐ M'interessa o ✅ Hi vaig a qualsevol esdeveniment."
                  events={lists.flat()} prefs={prefs} zones={zones}
                  banner={toRate.length > 0 ? <PastToRate key="past-to-rate" plans={toRate} /> : null} />
  );
}
