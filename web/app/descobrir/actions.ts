"use server";

import { revalidatePath } from "next/cache";
import type { FoundEvent } from "@/lib/discover";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EXPIRED = "La sessió ha caducat. Torna a entrar.";
const GONE = "Aquesta troballa ja no hi és. Recarrega la pàgina.";
const DUPLICATE = "23505";

async function session() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  return data?.claims ? supabase : null;
}

/** Segueix el web: passa a ser una font normal i se'n llegiran tots els actes a la propera actualització. */
export async function followDiscovery(id: string): Promise<string | null> {
  if (!UUID.test(id)) return GONE;
  const supabase = await session();
  if (!supabase) return EXPIRED;
  const { data: found } = await supabase.from("discoveries").select("url, title, host, adapter").eq("id", id).eq("status", "found").maybeSingle();
  if (!found) return GONE;
  const { error } = await supabase.from("sources").insert({
    name: found.title ?? found.host,
    type: found.adapter === "llm" ? "web" : "api",
    url: found.url,
    config: { adapter: found.adapter },
    schedule_hours: 24,
    discovered_via: "explore",
  });
  if (error && error.code !== DUPLICATE) return error.message; // si ja era una font, només cal tancar la troballa
  const { error: closeError } = await supabase.from("discoveries").update({ status: "followed" }).eq("id", id);
  if (closeError) return closeError.message;
  revalidatePath("/configuracio");
  return null;
}

/** «No m'interessa» i desfer-ho. Només per a qui ho diu. */
export async function setDiscoveryDismissed(id: string, dismissed: boolean): Promise<string | null> {
  if (!UUID.test(id)) return GONE;
  const supabase = await session();
  if (!supabase) return EXPIRED;
  const { error } = dismissed
    ? await supabase.from("discovery_marks").insert({ discovery_id: id, event_key: "", action: "dismissed" })
    : await supabase.from("discovery_marks").delete().eq("discovery_id", id).eq("event_key", "");
  return error && error.code !== DUPLICATE ? error.message : null;
}

/** «M'interessa» / «Hi vaig»: l'acte passa al Calendari i a «Els meus plans». */
export async function addDiscoveredEvent(id: string, key: string, state: "interested" | "going"): Promise<string | null> {
  if (!UUID.test(id) || (state !== "interested" && state !== "going")) return GONE;
  const supabase = await session();
  if (!supabase) return EXPIRED;
  const { data } = await supabase.from("discoveries").select("events").eq("id", id).maybeSingle();
  const event = (data?.events as FoundEvent[] | undefined)?.find((e) => e.key === key);
  if (!event) return GONE;

  // Primer la marca: la clau única evita afegir dues vegades el mateix acte amb un doble toc.
  const mark = { discovery_id: id, event_key: key };
  const { error: markError } = await supabase.from("discovery_marks").insert({ ...mark, action: state });
  if (markError) return markError.code === DUPLICATE ? null : markError.message;
  const { data: eventId, error } = await supabase.rpc("app_add_event", {
    p: {
      title: event.title, start_at: event.start_at, end_at: event.end_at ?? "", all_day: event.all_day, category: event.category,
      city: event.city ?? "", lat: event.lat, lon: event.lon, venue_name: event.venue_name ?? "", url: event.url ?? "",
      price_text: event.price_text ?? "", note: "", state,
    },
  });
  if (error) {
    await supabase.from("discovery_marks").delete().match(mark);
    return `No s'ha pogut afegir (${error.message}).`;
  }
  // app_add_event sempre crea sessions d'un dia; les exposicions i els cursos van a la seva pestanya.
  const { error: extraError } = await supabase.from("events")
    .update({ summary_ca: event.summary_ca, ...(event.kind === "session" ? {} : { kind: event.kind }) }).eq("id", eventId);
  revalidatePath("/", "layout");
  return extraError ? `Afegit, però sense tots els detalls (${extraError.message}).` : null;
}
