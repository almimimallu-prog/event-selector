"use client";

import { CalendarDays, ChevronDown, GraduationCap, Image as ImageIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import type { Kind } from "@/lib/types";

export const KIND_VIEWS = {
  session: { slug: null, label: "Dia a dia", icon: CalendarDays },
  long_running: { slug: "exposicions", label: "Exposicions", icon: ImageIcon },
  course: { slug: "cursos", label: "Cursos", icon: GraduationCap },
} as const;

/** L'adreça de cada vista de l'Agenda. Es guarda el dia per tornar-hi des d'Exposicions o Cursos. */
export function agendaHref(kind: Kind, day?: string): string {
  const params = new URLSearchParams();
  const { slug } = KIND_VIEWS[kind];
  if (slug) params.set("tipus", slug);
  if (day) params.set("week", day);
  return params.size ? `/?${params}` : "/";
}

/** Desplegable de l'Agenda: el dia a dia, totes les exposicions o tots els cursos. */
export function KindSelect({ current, day }: { current: Kind; day?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const { label, icon: Icon } = KIND_VIEWS[current];
  return (
    <span className={`relative inline-flex shrink-0 items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-[13px] font-medium text-surface focus-within:ring-2 focus-within:ring-accent focus-within:ring-offset-2 focus-within:ring-offset-bg ${pending ? "opacity-60" : ""}`}>
      <Icon size={14} aria-hidden /> {label} <ChevronDown size={14} aria-hidden />
      {/* Un <select> de debò, transparent a sobre: al mòbil obre el selector del sistema. */}
      <select value={current} disabled={pending} aria-label="Què es mostra"
              onChange={(e) => { const kind = e.target.value as Kind; start(() => router.push(agendaHref(kind, day))); }}
              className="absolute inset-0 size-full cursor-pointer appearance-none bg-surface text-sm text-fg opacity-0">
        {(Object.keys(KIND_VIEWS) as Kind[]).map((kind) => <option key={kind} value={kind}>{KIND_VIEWS[kind].label}</option>)}
      </select>
    </span>
  );
}
