"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NOTE_MAX = 500;

/**
 * «Com ha anat?» d'un pla marcat que ja ha passat: 1 = 👍, -1 = 👎 (amb una nota opcional, que s'afegeix a la
 * nota personal). Un 👎 compta com a negatiu a l'aprenentatge i n'amaga les repeticions (app_events).
 * Retorna un missatge d'error o null.
 */
export async function rateEvent(eventId: string, rating: -1 | 1, why = ""): Promise<string | null> {
  if (!UUID.test(eventId) || (rating !== 1 && rating !== -1)) return "Valoració no vàlida.";
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims) return "La sessió ha caducat. Torna a entrar.";

  // La RLS (own_rows) només deixa veure i tocar les marques de qui ha entrat.
  const { data: mark, error: readError } = await supabase
    .from("user_events").select("note").eq("event_id", eventId).maybeSingle();
  if (readError) return readError.message;
  if (!mark) return "Aquest pla ja no és als teus plans.";

  const reason = why.trim().slice(0, NOTE_MAX);
  const note = reason ? [mark.note, `${rating === 1 ? "👍" : "👎"} ${reason}`].filter(Boolean).join("\n") : mark.note;
  const { error } = await supabase
    .from("user_events")
    .update({ rating, rated_at: new Date().toISOString(), note })
    .eq("event_id", eventId);
  if (error) return error.message;
  revalidatePath("/", "layout"); // l'aprenentatge i les repeticions amagades afecten totes les llistes
  return null;
}
