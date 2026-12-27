import { DiscoverView } from "@/components/discover/discover-view";
import { loadSettings } from "@/lib/data";
import { todayKey } from "@/lib/dates";
import { groupFindings, loadDiscoveries } from "@/lib/discover";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Troballes · Event Selector" };

// Webs i actes nous que ha trobat el rastreig (pipeline/event_pipeline/explore.py), agrupats per temes.
export default async function DiscoverPage() {
  const supabase = await createClient();
  const [{ prefs }, { discoveries, marks }] = await Promise.all([loadSettings(supabase), loadDiscoveries(supabase)]);
  return <DiscoverView groups={groupFindings(discoveries, marks, prefs, todayKey())} />;
}
