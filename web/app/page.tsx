import { cookies } from "next/headers";
import { SEEN_COOKIE } from "@/components/discover/seen-cookie";
import { EventBrowser } from "@/components/event-browser";
import { loadEvents, loadSettings } from "@/lib/data";
import { addDays, isValidKey, madridMidnight, todayKey, weekStart } from "@/lib/dates";
import { type ExtraKind, pickWeekExtras } from "@/lib/day-extras";
import { countNewDiscoveries } from "@/lib/discover";
import { createClient } from "@/lib/supabase/server";

/** Exposicions i cursos: els que hi ha avui o els propers dies. */
const LIST_DAYS = 60;
const LISTS: Record<string, { kind: ExtraKind; title: string; emptyText: string }> = {
  exposicions: {
    kind: "long_running", title: "Exposicions i activitats en curs",
    emptyText: "No hi ha exposicions en curs a les teves zones.",
  },
  cursos: { kind: "course", title: "Cursos", emptyText: "No hi ha cursos a les teves zones." },
};

// Agenda: la setmana de ?week=AAAA-MM-DD (per defecte, l'actual) o, amb ?tipus=, totes les exposicions o els cursos.
export default async function AgendaPage({ searchParams }: PageProps<"/">) {
  const { week, tipus } = await searchParams;
  const requested = typeof week === "string" && isValidKey(week) ? week : null;
  const list = typeof tipus === "string" && Object.hasOwn(LISTS, tipus) ? LISTS[tipus] : null;
  const supabase = await createClient();
  const seen = (await cookies()).get(SEEN_COOKIE)?.value;
  const today = todayKey();

  if (list) {
    const [{ prefs, zones }, events, newDiscoveries] = await Promise.all([
      loadSettings(supabase),
      loadEvents(supabase, madridMidnight(today), madridMidnight(addDays(today, LIST_DAYS)), list.kind),
      countNewDiscoveries(supabase, seen),
    ]);
    return (
      <EventBrowser key={list.kind} mode="list" {...list} day={requested ?? undefined}
                    events={events} prefs={prefs} zones={zones} newDiscoveries={newDiscoveries} />
    );
  }

  const start = weekStart(requested ?? today);
  const end = addDays(start, 7);
  const initialDay = requested ?? today;
  const load = (kind: "session" | ExtraKind) => loadEvents(supabase, madridMidnight(start), madridMidnight(end), kind);
  const [{ prefs, zones }, sessions, exhibitions, courses, newDiscoveries] = await Promise.all([
    loadSettings(supabase), load("session"), load("long_running"), load("course"), countNewDiscoveries(supabase, seen),
  ]);
  const events = [...sessions, ...pickWeekExtras([...exhibitions, ...courses], start, prefs, zones)];

  return (
    <EventBrowser key={start} mode="calendar" weekStart={start} initialDay={initialDay}
                  events={events} prefs={prefs} zones={zones} newDiscoveries={newDiscoveries} />
  );
}
