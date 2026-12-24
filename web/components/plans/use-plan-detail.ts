"use client";

import { useCallback, useEffect, useState } from "react";

const isOpenInHistory = (): boolean => Boolean(window.history.state?.fitxa);

/** Fitxa oberta. Afegeix una entrada a l'historial perquè el gest «enrere» d'Android torni als plans. */
export function usePlanDetail() {
  const [openId, setOpenId] = useState<string | null>(null);

  const open = useCallback((id: string) => {
    if (!isOpenInHistory()) window.history.pushState({ fitxa: true }, "");
    setOpenId(id);
  }, []);
  const close = useCallback(() => {
    if (isOpenInHistory()) window.history.back(); // el popstate tanca la fitxa
    else setOpenId(null);
  }, []);

  useEffect(() => {
    const onPop = () => { if (!isOpenInHistory()) setOpenId(null); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  return { openId, open, close };
}
