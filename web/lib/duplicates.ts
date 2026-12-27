import type { AppEvent } from "./types";

// El mateix acte pot arribar per més d'una font. Aquí es tria quin enllaç mana (Meetup, després Instagram, després
// la resta i, al final, les fonts sense enllaç) i s'ajunten els repetits que la base de dades no ha fusionat: Meetup situa molts actes al centre de la
// ciutat i, per la distància, no semblen el mateix que el d'Eventbrite. No s'esborra res: només es mostra un cop.

const PLATFORMS = ["meetup.com", "instagram.com"];
const MEETUP = 0;
const OTHER = PLATFORMS.length;
/** Una font sense cap enllaç que es pugui obrir va sempre l'última. */
const NO_LINK = OTHER + 1;
const MAX_MINUTES_APART = 30;
/** Un títol més curt («Concert de Nadal») pot ser de dos actes diferents, tret que el lloc també coincideixi. */
const DISTINCTIVE_WORDS = 3;
const FILLER = new Set("a al als amb and at d de del dels el els en i in l la las les los of per s the un una y".split(" "));

function platformOf(url: string | null): number {
  if (!url) return NO_LINK;
  try {
    const { hostname: host, protocol } = new URL(url);
    if (!/^https?:$/.test(protocol)) return NO_LINK;
    const index = PLATFORMS.findIndex((p) => host === p || host.endsWith(`.${p}`));
    return index < 0 ? OTHER : index;
  } catch {
    return NO_LINK;
  }
}

const plain = (text: string): string => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

const wordsOf = (title: string): string[] =>
  plain(title).split(/[^\p{L}\p{N}]+/u).filter((w) => w && !FILLER.has(w));

const priorityOf = (event: AppEvent): number => Math.min(NO_LINK, platformOf(event.url), ...event.sources.map((s) => platformOf(s.url)));

/** L'enllaç per apuntar-s'hi: el de Meetup, si n'hi ha; si no, el d'entrades de la font. */
export function signupLink(event: AppEvent): { url: string; label: string } | null {
  const meetup = [event.url, ...event.sources.map((s) => s.url)].find((url) => platformOf(url) === MEETUP);
  if (meetup) return { url: meetup, label: "Apuntar-m'hi a Meetup" };
  return event.registration_url ? { url: event.registration_url, label: "Entrades / inscripció" } : null;
}

/** Posa les fonts per ordre de prioritat; l'enllaç principal és el de la primera si és Meetup o Instagram. */
function withPreferredLinks(event: AppEvent): AppEvent {
  const sources = event.sources.toSorted((a, b) => platformOf(a.url) - platformOf(b.url));
  const preferred = platformOf(event.url) === platformOf(sources[0]?.url ?? null) ? event.url : sources[0]?.url;
  return { ...event, sources, url: preferred ?? event.url };
}

function sameTime(a: AppEvent, b: AppEvent): boolean {
  if (a.all_day || b.all_day) return true; // Ja són del mateix dia.
  return Math.abs(Date.parse(a.start_at) - Date.parse(b.start_at)) <= MAX_MINUTES_APART * 60_000;
}

const sameText = (a: string | null, b: string | null): boolean => !!a && !!b && plain(a) === plain(b);

function isSameEvent(a: AppEvent, b: AppEvent): boolean {
  const [pa, pb] = [priorityOf(a), priorityOf(b)];
  // Dins d'una mateixa plataforma, dos actes amb el mateix títol solen ser dos grups o dues sessions.
  if (pa === pb || !sameTime(a, b)) return false;
  const [wa, wb] = [wordsOf(a.title), wordsOf(b.title)];
  const samePlace = sameText(a.city, b.city) && sameText(a.venue_name, b.venue_name);
  if (wa.join(" ") !== wb.join(" ")) {
    // «Petit Univers» i «Petit Univers - Marcel Gros», al mateix teatre i a la mateixa hora.
    const [short, long] = wa.length < wb.length ? [wa, wb] : [wb, wa];
    return samePlace && !a.all_day && !b.all_day && short.length >= 2 && short.every((w, i) => w === long[i]);
  }
  if (samePlace) return true;
  if (Math.min(pa, pb) === MEETUP) return wa.length >= 2 && !a.all_day && !b.all_day;
  return wa.length >= DISTINCTIVE_WORDS && sameText(a.city, b.city);
}

/** Un sol acte amb les fonts de tots dos. Es queda el que l'usuari ha marcat; si no, el de la font prioritària. */
function merge(a: AppEvent, b: AppEvent): AppEvent {
  const [first, second] = priorityOf(a) <= priorityOf(b) ? [a, b] : [b, a];
  const [kept, other] = second.user_state && !first.user_state ? [second, first] : [first, second];
  return withPreferredLinks({
    ...kept,
    sources: [...first.sources, ...second.sources],
    url: first.url ?? second.url,
    registration_url: kept.registration_url ?? other.registration_url,
    image_url: kept.image_url ?? other.image_url,
    summary_ca: kept.summary_ca ?? other.summary_ca,
    description: kept.description ?? other.description,
    price_min: kept.price_min ?? other.price_min,
    price_text: kept.price_text ?? other.price_text,
    is_free: kept.is_free ?? other.is_free,
    // Meetup sovint no diu el lloc: es mostra el de l'altra font.
    ...(kept.venue_name || !other.venue_name ? {} : {
      venue_name: other.venue_name, venue_wheelchair: other.venue_wheelchair, city: other.city ?? kept.city,
      lat: other.lat, lon: other.lon, zone_name: other.zone_name, zone_km: other.zone_km,
    }),
  });
}

const dayKey = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Madrid" });

/** Ajunta els actes repetits entre plataformes i ordena els enllaços de cada un per prioritat. */
export function preferSources(events: AppEvent[]): AppEvent[] {
  // Només poden coincidir els que són del mateix dia i comencen amb la mateixa paraula.
  const groups = new Map<string, AppEvent[]>();
  for (const event of events) {
    const key = `${dayKey.format(new Date(event.start_at))} ${wordsOf(event.title)[0] ?? event.id}`;
    const group = groups.get(key) ?? [];
    const twin = group.findIndex((other) => isSameEvent(other, event));
    groups.set(key, twin < 0 ? [...group, withPreferredLinks(event)] : group.with(twin, merge(group[twin], event)));
  }
  return [...groups.values()].flat().sort((a, b) => a.start_at.localeCompare(b.start_at));
}
