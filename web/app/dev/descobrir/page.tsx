import { readFile } from "node:fs/promises";
import { notFound } from "next/navigation";
import { DiscoverView } from "@/components/discover/discover-view";
import { addDays, madridTime, todayKey } from "@/lib/dates";
import { type Discovery, type FoundEvent, groupFindings } from "@/lib/discover";
import { NO_LEARNING, type Prefs } from "@/lib/types";

// Vista prèvia de «Descobrir», NOMÉS en desenvolupament. Mostra l'última prova real si n'hi ha
// (python -m event_pipeline.explore --out logs/troballes.json, fora del repositori); si no, dades inventades.
const PREFS: Prefs = {
  category_weights: {}, availability: [], default_availability_weight: 0.2, blocked_tags: [], common_blocked_tags: [],
  learning: NO_LEARNING,
};
const DRY_RUN = "../pipeline/logs/troballes.json";

function sample(today: string): Discovery[] {
  const event = (key: string, title: string, days: number, extra: Partial<FoundEvent> = {}): FoundEvent => ({
    key, title, start_at: madridTime(addDays(today, days), "19:00").toISOString(), end_at: null, all_day: false, kind: "session",
    category: "cultura", topic: "musica", far: false, venue_name: "Sala Gran", city: "Capellades", lat: null, lon: null,
    price_text: null, summary_ca: "Explicació curta.", url: "https://example.com", ...extra,
  });
  const site = (id: string, title: string, events: FoundEvent[], extra: Partial<Discovery> = {}): Discovery => ({
    id, host: `${id}.example.com`, url: "https://example.com", title, description: "Què hi fan, segons el seu web.", topic: "musica",
    city: "Capellades", score: 20, events, events_count: events.length, found_at: null, found_via: [{ name: "@exemple", url: "https://example.com" }], ...extra,
  });
  return [
    site("a", "Ateneu de mostra", [event("1", "Concert de jazz", 3), event("2", "Cantautors", 9), event("3", "Festival llunyà", 20, { far: true, city: "Girona" }), event("4", "Blues", 30)]),
    site("b", "Acte solt", [event("1", "Fira de mostra", 5, { all_day: true })], { topic: "fires" }),
    site("c", "Ja passat (no ha de sortir)", [event("1", "Passat", -3), event("2", "Passat 2", -2)]),
    ...["d", "e", "f"].map((id) => site(id, `Sala ${id}`, [event("1", "Concert", 4), event("2", "Recital", 6)], { score: 5 })),
  ];
}

export default async function DevDiscover({ searchParams }: PageProps<"/dev/descobrir">) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { mostra, buit } = await searchParams;
  const today = todayKey();
  const real = mostra || buit ? null : await readFile(DRY_RUN, "utf8").catch(() => null);
  const rows: (Discovery & { status?: string })[] = buit ? [] : real ? JSON.parse(real) : sample(today);
  return <DiscoverView demo groups={groupFindings(rows.filter((r) => (r.status ?? "found") === "found"), [], PREFS, today)} />;
}
