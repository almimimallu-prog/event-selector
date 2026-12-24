"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

const SHOW_DELAY_MS = 200;
const HIDE_DELAY_MS = 250; // temps per passar el ratolí de l'esdeveniment a la targeta

export type Hovered = { id: string; anchor: HTMLElement };

export type HoverHandlers = {
  onPointerEnter: (e: React.PointerEvent<HTMLElement>) => void;
  onPointerLeave: () => void;
};

/** Quin esdeveniment té la targeta oberta. Només amb ratolí: al mòbil s'obre la fitxa. */
export function useHoverCard() {
  const [hovered, setHovered] = useState<Hovered | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const keep = useCallback(() => clearTimeout(timer.current), []);
  const close = useCallback(() => {
    clearTimeout(timer.current);
    setHovered(null);
  }, []);
  const leave = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setHovered(null), HIDE_DELAY_MS);
  }, []);
  const handlersFor = useCallback((id: string): HoverHandlers => ({
    onPointerEnter: (e) => {
      if (e.pointerType !== "mouse") return;
      const anchor = e.currentTarget;
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setHovered({ id, anchor }), SHOW_DELAY_MS);
    },
    onPointerLeave: leave,
  }), [leave]);

  useEffect(() => () => clearTimeout(timer.current), []);

  return useMemo(() => ({ hovered, keep, close, leave, handlersFor }), [hovered, keep, close, leave, handlersFor]);
}
