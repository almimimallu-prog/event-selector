import type { SupabaseClient } from "@supabase/supabase-js";
import { local } from "./dates";
import { categoryWeight, isBlocked } from "./ranking";
import type { AppEvent, Category, Kind, Prefs } from "./types";

/** Temes de les troballes (mateixes claus que pipeline/event_pipeline/topics.py). */
export const TOPICS = {
  musica: "Música", escena: "Teatre, dansa i circ", cinema: "Cinema", art: "Art i patrimoni", xerrades: "Llibres i xerrades",
  tallers: "Tallers i cursos", tecnologia: "Tecnologia", natura: "Natura i excursions", esport: "Esport",
  fires: "Fires i festes", gastronomia: "Gastronomia", trobades: "Conèixer gent", altres: "Altres",
} as const;
export type Topic = keyof typeof TOPICS;

export type FoundEvent = {
  key: string; title: string; start_at: string; end_at: string | null; all_day: boolean; kind: Kind; category: Category;
  topic: Topic; far: boolean; venue_name: string | null; city: string | null; lat: number | null; lon: number | null;
  price_text: string | null; summary_ca: string | null; url: string | null;
};

/** Un web nou que ha trobat el rastreig (taula discoveries). */
export type Discovery = {
  id: string; host: string; url: string; title: string | null; description: string | null; topic: Topic | null;
  city: string | null; score: number; events: FoundEvent[]; events_count: number; found_at: string | null;
  found_via: { name: string; url: string | null }[];
};

export type DiscoveryMark = { discovery_id: string; event_key: string; action: "dismissed" | "interested" | "going" };

/** Un web amb diversos actes és un lloc per seguir; amb un de sol, un acte solt. */
export type Finding = { discovery: Discovery; events: FoundEvent[]; isPlace: boolean; rank: number };
export type TopicGroup = { topic: Topic; findings: Finding[] };

const PLACE_MIN_EVENTS = 2;
const COLUMNS = "id, host, url, title, description, topic, city, score, events, events_count, found_at, found_via";

/** Dia de fi (o d'inici) a Catalunya: un acte d'avui encara és vigent. */
const lastDay = (e: FoundEvent): string => local(e.end_at ?? e.start_at).key;

function asEvent(e: FoundEvent): AppEvent {
  return { ...e, tags: [] } as unknown as AppEvent; // isBlocked només mira els textos
}

export async function loadDiscoveries(supabase: SupabaseClient): Promise<{ discoveries: Discovery[]; marks: DiscoveryMark[] }> {
  const [found, marks] = await Promise.all([
    supabase.from("discoveries").select(COLUMNS).eq("status", "found").order("score", { ascending: false }).limit(1000),
    supabase.from("discovery_marks").select("discovery_id, event_key, action").limit(1000),
  ]);
  if (found.error) throw new Error(`discoveries: ${found.error.message}`);
  if (marks.error) throw new Error(`discovery_marks: ${marks.error.message}`);
  return { discoveries: found.data as Discovery[], marks: marks.data as DiscoveryMark[] };
}

/** Quants webs amb actes s'han trobat des de l'última visita a «Descobrir» (0 si no es pot saber). */
export async function countNewDiscoveries(supabase: SupabaseClient, since: string | undefined): Promise<number> {
  let query = supabase.from("discoveries").select("id", { count: "exact", head: true }).eq("status", "found");
  if (since && !Number.isNaN(Date.parse(since))) query = query.gt("found_at", since);
  const { count, error } = await query;
  return error ? 0 : count ?? 0;
}

/** «No m'interessa» fa baixar el tema a poc a poc, i mai del tot (mateixa regla que pipeline/event_pipeline/search.py). */
const PATIENCE = 4;
const MIN_TOPIC_WEIGHT = 0.2;

function topicWeights(discoveries: Discovery[], marks: DiscoveryMark[]): (topic: Topic) => number {
  const topics = new Map(discoveries.map((d) => [d.id, d.topic]));
  const count = (topic: Topic, dismissed: boolean) =>
    marks.filter((m) => (m.action === "dismissed") === dismissed && topics.get(m.discovery_id) === topic).length;
  return (topic) => {
    const likes = count(topic, false) + PATIENCE;
    return Math.max(MIN_TOPIC_WEIGHT, likes / (likes + count(topic, true)));
  };
}

/** Troballes vigents agrupades per tema; dins de cada tema, i entre temes, primer les més prometedores. */
export function groupFindings(discoveries: Discovery[], marks: DiscoveryMark[], prefs: Prefs, today: string): TopicGroup[] {
  const marked = new Set(marks.map((m) => `${m.discovery_id}|${m.event_key}`));
  const blocked = [...prefs.blocked_tags, ...prefs.common_blocked_tags];
  const topicWeight = topicWeights(discoveries, marks);
  const groups = new Map<Topic, Finding[]>();
  for (const discovery of discoveries) {
    if (marked.has(`${discovery.id}|`)) continue;
    const events = discovery.events.filter((e) =>
      lastDay(e) >= today && !marked.has(`${discovery.id}|${e.key}`) && !isBlocked(asEvent(e), blocked));
    if (!events.length) continue;
    const topic = discovery.topic && discovery.topic in TOPICS ? discovery.topic : "altres";
    const interest = events.reduce((sum, e) => sum + categoryWeight(e.category, prefs), 0) / events.length;
    const finding = { discovery, events, isPlace: discovery.events_count >= PLACE_MIN_EVENTS, rank: discovery.score * (0.5 + interest) * topicWeight(topic) };
    groups.set(topic, [...(groups.get(topic) ?? []), finding]);
  }
  return [...groups]
    .map(([topic, findings]) => ({ topic, findings: [...findings].sort((a, b) => b.rank - a.rank) }))
    .sort((a, b) => Number(a.topic === "altres") - Number(b.topic === "altres") || b.findings[0].rank - a.findings[0].rank);
}
