"use client";

import { CalendarDays, CircleCheck, GraduationCap, Image as ImageIcon, Settings } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

const ITEMS = [
  { href: "/", label: "Calendari", short: "Calendari", icon: CalendarDays },
  { href: "/exposicions", label: "Exposicions", short: "Exposicions", icon: ImageIcon },
  { href: "/cursos", label: "Cursos", short: "Cursos", icon: GraduationCap },
  { href: "/plans", label: "Els meus plans", short: "Plans", icon: CircleCheck },
  { href: "/configuracio", label: "Configuració", short: "Ajustos", icon: Settings },
];
// Només a l'escriptori, per no afegir una sisena icona al mòbil: a «Descobrir» s'hi arriba des del Calendari i a
// «Per revisar», des de Configuració.
const DESKTOP_ONLY = [{ href: "/descobrir", label: "Descobrir" }, { href: "/revisar", label: "Per revisar" }];

/** Escriptori: pestanyes a la capçalera. Mòbil: barra inferior fixa. */
export function AppNav() {
  const path = usePathname();
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  return (
    <>
      <UserBadge />
      <nav className="hidden gap-1 md:flex" aria-label="Seccions">
        {[...ITEMS.slice(0, 4), ...DESKTOP_ONLY, ITEMS[4]].map(({ href, label }) => (
          <Link key={href} href={href}
                className={`rounded-full px-3 py-1 text-sm font-medium ${active(href) ? "bg-accent-soft text-accent" : "text-fg-2 hover:bg-surface-2"}`}>
            {label}
          </Link>
        ))}
      </nav>
      <nav
        className="fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
        aria-label="Seccions"
      >
        {ITEMS.map(({ href, label, short, icon: Icon }) => (
          <Link key={href} href={href} aria-label={label}
                className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[10px] ${active(href) ? "text-accent" : "text-fg-3"}`}>
            <Icon size={21} />
            {short}
          </Link>
        ))}
      </nav>
    </>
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
          className="order-last ml-auto inline-flex min-w-0 max-w-[45vw] items-center gap-1.5 rounded-full border border-line bg-surface py-0.5 pr-2.5 pl-0.5 text-sm text-fg-2 hover:bg-surface-2 md:order-none md:max-w-56">
      <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-full bg-accent text-xs font-semibold text-surface uppercase">
        {name.charAt(0)}
      </span>
      <span className="truncate">{name}</span>
    </Link>
  );
}

export function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2 font-display text-xl font-bold tracking-tight">
      <span className="size-2.5 rounded-[3px] bg-accent" />
      Event Selector
    </Link>
  );
}
