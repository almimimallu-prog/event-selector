import { CalendarDays, GraduationCap, Image as ImageIcon } from "lucide-react";
import Link from "next/link";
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

/** Dins de l'Agenda: el dia a dia, totes les exposicions o tots els cursos. */
export function KindSwitch({ current, day }: { current: Kind; day?: string }) {
  return (
    <nav aria-label="Què es mostra" className="flex gap-1 rounded-full border border-line bg-surface p-0.5 md:self-start">
      {(Object.keys(KIND_VIEWS) as Kind[]).map((kind) => {
        const { label, icon: Icon } = KIND_VIEWS[kind];
        const on = kind === current;
        return (
          <Link key={kind} href={agendaHref(kind, day)} aria-current={on ? "page" : undefined}
                className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-full px-3 py-1 text-[13px] font-medium whitespace-nowrap ${on ? "bg-accent text-surface" : "text-fg-2 hover:bg-surface-2"}`}>
            <Icon size={14} aria-hidden /> {label}
          </Link>
        );
      })}
    </nav>
  );
}
