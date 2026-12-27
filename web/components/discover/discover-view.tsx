"use client";

import { useEffect, useState } from "react";
import { TOPICS, type TopicGroup } from "@/lib/discover";
import { AppNav, Brand, SECTIONS } from "../app-nav";
import { FindingCard } from "./finding-card";
import { SEEN_COOKIE } from "./seen-cookie";

const FIRST = 3; // troballes que es veuen de cada tema abans de desplegar-lo
const YEAR_SECONDS = 365 * 24 * 3600;

function TopicSection({ group: { topic, findings }, demo }: { group: TopicGroup; demo?: boolean }) {
  const [open, setOpen] = useState(false);
  const more = findings.length - FIRST;
  return (
    <section id={topic} aria-labelledby={`tema-${topic}`} className="scroll-mt-4">
      <h2 id={`tema-${topic}`} className="mb-2 font-display text-xl font-medium">
        {TOPICS[topic]} <span className="text-sm font-normal text-fg-3">{findings.length}</span>
      </h2>
      <ul className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
        {(open ? findings : findings.slice(0, FIRST)).map((f) => <FindingCard key={f.discovery.id} finding={f} demo={demo} />)}
      </ul>
      {more > 0 && (
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="mt-2 text-sm font-medium text-accent underline">
          {open ? "Mostrar-ne menys" : `Veure'n ${more} més`}
        </button>
      )}
    </section>
  );
}

/** Descobrir: webs i actes nous trobats estirant els enllaços de les fonts, per temes. */
export function DiscoverView({ groups, demo }: { groups: TopicGroup[]; demo?: boolean }) {
  useEffect(() => {
    document.cookie = `${SEEN_COOKIE}=${new Date().toISOString()}; path=/; max-age=${YEAR_SECONDS}; samesite=lax`;
  }, []);

  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 pb-24 md:pb-8">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3"><Brand /><AppNav /></header>
      <main className="flex flex-col gap-6">
        <div>
          <h1 className="font-display text-2xl font-medium">{SECTIONS.discover}</h1>
          <p className="text-sm text-fg-2">Llocs i actes nous que he trobat seguint els enllaços de les teves fonts i fent cerques a l&apos;atzar. A l&apos;Agenda només hi passa el que marquis.</p>
        </div>
        {groups.length > 1 && (
          <nav aria-label="Temes" className="-mx-4 flex gap-1.5 overflow-x-auto px-4 [scrollbar-width:none]">
            {groups.map(({ topic, findings }) => (
              <a key={topic} href={`#${topic}`} className="shrink-0 rounded-full border border-line bg-surface px-3 py-1 text-sm font-medium text-fg-2 hover:bg-surface-2">
                {TOPICS[topic]} <span className="text-fg-3">{findings.length}</span>
              </a>
            ))}
          </nav>
        )}
        {groups.length === 0 && (
          <p className="rounded-2xl border border-line bg-surface px-5 py-10 text-center text-fg-3">
            Ara mateix no hi ha res de nou. Cada dia es miren uns quants webs més.
          </p>
        )}
        {groups.map((g) => <TopicSection key={g.topic} group={g} demo={demo} />)}
      </main>
    </div>
  );
}
