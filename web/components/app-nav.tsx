"use client";

import { CalendarDays, CircleCheck, Compass, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

/** Els noms de les seccions, en un sol lloc. */
export const SECTIONS = { agenda: "Agenda", plans: "Marcats", discover: "Troballes" };

const ITEMS = [
  { href: "/", label: SECTIONS.agenda, short: SECTIONS.agenda, icon: CalendarDays },
  { href: "/plans", label: SECTIONS.plans, short: SECTIONS.plans, icon: CircleCheck },
  { href: "/descobrir", label: SECTIONS.discover, short: SECTIONS.discover, icon: Compass },
  { href: "/configuracio", label: "Configuració", short: "Ajustos", icon: Settings },
];
// Només a l'escriptori: al mòbil s'hi arriba des de Configuració.
const DESKTOP_ONLY = { href: "/revisar", label: "Per revisar" };

/** Escriptori: pestanyes a la capçalera. Mòbil: barra inferior fixa. */
export function AppNav({ newDiscoveries = 0 }: { newDiscoveries?: number }) {
  const path = usePathname();
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  return (
    <>
      <UserBadge />
      <nav className="hidden gap-1 md:flex" aria-label="Seccions">
        {[...ITEMS.slice(0, 3), DESKTOP_ONLY, ITEMS[3]].map(({ href, label }) => (
          <Link key={href} href={href}
                className={`rounded-full px-3 py-1 text-sm font-medium ${active(href) ? "bg-accent-soft text-accent" : "text-fg-2 hover:bg-surface-2"}`}>
            {label}
            {href === "/descobrir" && <NewBadge count={newDiscoveries} className="ml-1.5" />}
          </Link>
        ))}
      </nav>
      <nav
        className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
        aria-label="Seccions"
      >
        {ITEMS.map(({ href, label, short, icon: Icon }) => (
          <Link key={href} href={href}
                aria-label={href === "/descobrir" && newDiscoveries ? `${label}, ${newDiscoveries} de noves` : label}
                className={`relative flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] ${active(href) ? "text-accent" : "text-fg-3"}`}>
            <Icon size={21} />
            {short}
            {href === "/descobrir" && <NewBadge count={newDiscoveries} className="absolute top-1 left-1/2 ml-1.5" />}
          </Link>
        ))}
      </nav>
    </>
  );
}

/** Quantes troballes noves hi ha des de l'última visita. */
function NewBadge({ count, className }: { count: number; className: string }) {
  if (!count) return null;
  return (
    <span aria-label={`${count} de noves`} className={`rounded-full bg-accent px-1.5 text-[11px] font-semibold text-surface ${className}`}>
      {count}
    </span>
  );
}

/** Qui ha entrat (l'app és multiusuari): inicial i correu, amb enllaç a Configuració. Llegeix la sessió del navegador. */
function UserBadge() {
  const [email, setEmail] = useState<string | null>(null);

  useEffect(() => {
    const supabase = createClient();
    let cancelled = false;
    supabase.auth.getSession()
      .then(({ data }) => { if (!cancelled) setEmail(data.session?.user.email ?? null); })
      .catch(() => { /* sense sessió llegible: no es mostra res */ });
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => setEmail(session?.user.email ?? null));
    return () => { cancelled = true; listener.subscription.unsubscribe(); };
  }, []);

  if (!email) return null;
  const name = email.split("@")[0];
  return (
    <Link href="/configuracio" title={`Sessió iniciada com a ${email}`} aria-label={`Usuari: ${email}. Obrir Configuració`}
          className="order-last ml-auto inline-flex min-w-0 max-w-[45vw] items-center gap-1.5 rounded-full border border-line bg-surface p-0.5 md:pr-2.5 text-sm text-fg-2 hover:bg-surface-2 md:order-none md:max-w-56">
      <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-accent text-xs font-semibold text-surface uppercase">
        {name.charAt(0)}
      </span>
      <span className="hidden truncate md:inline">{name}</span>
    </Link>
  );
}

export function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2 font-display text-base font-bold whitespace-nowrap md:text-lg tracking-tight">
      <span className="size-2.5 rounded-[3px] bg-accent" />
      Event Selector
    </Link>
  );
}
