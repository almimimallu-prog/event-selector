import { cookies } from "next/headers";
import { SEEN_COOKIE } from "@/components/discover/seen-cookie";
import { EventBrowser } from "@/components/event-browser";
import { loadEvents, loadSettings } from "@/lib/data";
import { addDays, isValidKey, madridMidnight, todayKey, weekStart } from "@/lib/dates";
import { countNewDiscoveries } from "@/lib/discover";
import { createClient } from "@/lib/supabase/server";

// Calendari: la setmana de ?week=AAAA-MM-DD (per defecte, l'actual).
export default async function CalendarPage({ searchParams }: PageProps<"/">) {
  const { week } = await searchParams;
  const today = todayKey();
  const requested = typeof week === "string" && isValidKey(week) ? week : today;
  const start = weekStart(requested);
  const end = addDays(start, 7);
  const initialDay =
    requested !== start ? requested : today >= start && today < end ? today : start;

  const supabase = await createClient();
  const seen = (await cookies()).get(SEEN_COOKIE)?.value;
  const [{ prefs, zones }, events, newDiscoveries] = await Promise.all([
    loadSettings(supabase),
    loadEvents(supabase, madridMidnight(start), madridMidnight(end), "session"),
    countNewDiscoveries(supabase, seen),
  ]);

  return (
    <EventBrowser key={start} mode="calendar" weekStart={start} initialDay={initialDay}
                  events={events} prefs={prefs} zones={zones} newDiscoveries={newDiscoveries} />
  );
}
