import { addDays, local } from "./dates";
import { isBlocked, score } from "./ranking";
import type { AppEvent, Category, Kind, Prefs, Zone } from "./types";

// A l'Agenda, cada dia porta també una tria d'exposicions obertes i de cursos amb sessió. N'hi ha milers: al
// navegador només s'hi envien els millors de cada categoria (perquè els filtres ràpids en trobin) i els marcats.

export type ExtraKind = Exclude<Kind, "session">;
export const EXTRA_KINDS: ExtraKind[] = ["long_running", "course"];

const PER_CATEGORY = 4;
const SHOWN_PER_DAY = 3;

const isMine = (e: AppEvent): boolean => e.user_state === "going" || e.user_state === "interested";

/** Una exposició és de tots els dies que està oberta; un curs, del dia de la propera sessió. */
function isOn(event: AppEvent, day: string): boolean {
  const start = local(event.start_at).key;
  if (event.kind === "course") return start === day;
  return event.kind === "long_running" && start <= day && (!event.end_at || local(event.end_at).key >= day);
}

/** Servidor: el que cal enviar per a una setmana. */
export function pickWeekExtras(events: AppEvent[], weekStart: string, prefs: Prefs, zones: Zone[]): AppEvent[] {
  const now = new Date();
  const blocked = [...prefs.blocked_tags, ...prefs.common_blocked_tags];
  const ranked = events
    .filter((e) => isMine(e) || (e.user_state !== "dismissed" && !e.disliked_repeat && !isBlocked(e, blocked)))
    .map((event) => ({ event, total: score(event, prefs, zones, now).total }))
    .sort((a, b) => b.total - a.total)
    .map(({ event }) => event);
  const picked = new Set<string>();
  for (let i = 0; i < 7; i++) {
    const day = addDays(weekStart, i);
    const taken = new Map<`${Kind} ${Category}`, number>();
    for (const e of ranked.filter((r) => isOn(r, day))) {
      const key = `${e.kind} ${e.category}` as const;
      const count = taken.get(key) ?? 0;
      if (!isMine(e) && count >= PER_CATEGORY) continue;
      taken.set(key, count + 1);
      picked.add(e.id);
    }
  }
  return ranked.filter((e) => picked.has(e.id));
}

/** Navegador: el que es mostra un dia concret. Primer els marcats (tots) i després els millors. */
export function extrasOfDay(events: AppEvent[], kind: ExtraKind, day: string, total: (e: AppEvent) => number): AppEvent[] {
  const here = events.filter((e) => e.kind === kind && isOn(e, day)).sort((a, b) => total(b) - total(a));
  const mine = here.filter(isMine);
  return [...mine, ...here.filter((e) => !isMine(e)).slice(0, Math.max(0, SHOWN_PER_DAY - mine.length))];
}
