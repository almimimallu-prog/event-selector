"use client";

import { ArrowLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Score } from "@/lib/ranking";
import type { AppEvent, DismissReason } from "@/lib/types";
import { EventDetail } from "../event-detail";

type Props = {
  event: AppEvent;
  score: Score;
  nearby: AppEvent[];
  onToggle: (event: AppEvent, state: "interested" | "going") => void;
  onDismiss: (event: AppEvent, reason: DismissReason | null) => void;
  onNote: (event: AppEvent, note: string) => void;
  onSelect: (id: string) => void;
  onClose: () => void;
  demo?: boolean;
};

/** La fitxa de sempre: a pantalla completa al mòbil i en una finestra a l'ordinador. */
export function PlanDetail({ onClose, ...detail }: Props) {
  const [reasonsOpen, setReasonsOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  // El focus entra a la fitxa i, en tancar-la, torna on era. La pàgina de sota no es mou.
  useEffect(() => {
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true });
    };
  }, []);

  return (
    <div className="fixed inset-0 z-50 flex justify-center bg-black/40 md:p-6" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={detail.event.title} onClick={(e) => e.stopPropagation()}
           className="flex w-full flex-col overflow-hidden bg-surface md:max-w-lg md:rounded-2xl md:border md:border-line">
        <button ref={closeRef} type="button" onClick={onClose}
                className="flex shrink-0 items-center gap-1.5 border-b border-line px-4 py-3 text-sm font-medium text-accent">
          <ArrowLeft size={18} /> Tornar als plans
        </button>
        <div key={detail.event.id} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <EventDetail {...detail} reasonsOpen={reasonsOpen} setReasonsOpen={setReasonsOpen} />
        </div>
      </div>
    </div>
  );
}
