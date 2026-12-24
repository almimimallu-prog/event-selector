import { notFound } from "next/navigation";
import { PlansView } from "@/components/plans/plans-view";
import { addDays, isValidKey, madridTime, todayKey } from "@/lib/dates";
import { type AppEvent, type Kind, NO_LEARNING, type Prefs, type UserState } from "@/lib/types";
import { PastToRate } from "../../plans/past-to-rate";

// Vista prèvia d'Els meus plans amb dades inventades, NOMÉS en desenvolupament: per provar la UI sense sessió.
const PREFS: Prefs = {
  category_weights: {}, availability: [], default_availability_weight: 0.2, blocked_tags: [], common_blocked_tags: [],
  learning: NO_LEARNING,
};
// [dies des d'avui, hora (null = per confirmar), títol, lloc, marca, tipus]
type Sample = [number, string | null, string, string, UserState | null, Kind];
const SAMPLES: Sample[] = [
  [-5, "17:00", "Taller de ceràmica creativa", "Ateneu Igualadí", "going", "session"],
  [0, "19:00", "Actuacions al Niu Màgic", "Plaça de Cal Font", "interested", "session"],
  [2, "18:00", "Els Pastorets d'Igualada", "Teatre Municipal l'Ateneu", "interested", "session"],
  [2, "12:30", "Concert de la Coral Mixta", "Santuari de la Pietat", "going", "session"],
  [3, null, "Pessebre vivent", "La Llacuna", "going", "session"],
  [4, "20:00", "No marcat (no ha de sortir)", "Igualada", null, "session"],
  ...["09:00", "11:00", "12:30", "16:00", "18:30", "21:00"].map((h, i): Sample =>
    [7, h, `Activitat ${i + 1} d'un dia molt ple`, "Igualada", i % 2 ? "going" : "interested", "session"]),
  [12, "17:30", "Cavalcada de Reis", "Carrers d'Igualada", "going", "session"],
  [20, "19:00", "Curs de fotografia", "Espai Cívic Centre", "going", "course"],
  [45, "21:00", "Concert indie", "Sala Apolo", "interested", "session"],
  [-30, null, "Exposició de fotografia", "CCCB", "interested", "long_running"],
];

function sampleEvent([offset, time, title, venue, state, kind]: Sample, i: number, today: string): AppEvent {
  return {
    id: `mostra-${i}`, title, summary_ca: `Explicació curta de «${title}».`, description: "Descripció original de la font.",
    start_at: madridTime(addDays(today, offset), time ?? "00:00").toISOString(),
    end_at: kind === "long_running" ? madridTime(addDays(today, 40), "20:00").toISOString() : null, all_day: time === null,
    kind, schedule_text: null, category: "cultura", tags: [], price_min: null, price_text: "10 €", is_free: false,
    registration_url: null, registration_deadline: null, url: null, image_url: null, series_key: null,
    first_seen_at: `${today}T00:00:00Z`, status: "published", city: "Igualada", lat: null, lon: null, venue_name: venue,
    venue_wheelchair: "unknown", user_state: state, dismiss_reason: null, note: null,
    sources: [{ name: "Font de mostra", url: "https://example.com" }], zone_name: "Igualada", zone_km: 3,
    has_unseen_changes: false, rating: null, disliked_repeat: false,
  };
}

export default async function DevPlans({ searchParams }: PageProps<"/dev/plans">) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { dia, buit } = await searchParams;
  const today = todayKey();
  const events = buit ? [] : SAMPLES.map((s, i) => sampleEvent(s, i, today));
  const past = events.slice(0, 1).map((e) => ({ eventId: e.id, title: e.title, startAt: e.start_at, allDay: false, place: e.venue_name }));
  return (
    <PlansView events={events} prefs={PREFS} zones={[]} today={today} demo
               initialDay={typeof dia === "string" && isValidKey(dia) ? dia : null}
               banner={past.length > 0 ? <PastToRate key="past-to-rate" plans={past} defaultOpen={false} /> : null} />
  );
}
