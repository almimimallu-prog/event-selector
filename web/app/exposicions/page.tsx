import { redirect } from "next/navigation";

// Ara és dins de l'Agenda; es conserva l'adreça antiga per als enllaços desats.
export default function OldPage(): never {
  redirect("/?tipus=exposicions");
}
