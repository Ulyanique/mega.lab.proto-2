"use client";
import { useEffect, useRef, useState, useSyncExternalStore, type RefObject } from "react";
import { getResult, subscribeResult } from "@/kernel/runtime";

export function useResult() {
  return useSyncExternalStore(subscribeResult, getResult, getResult);
}

export function useSize(ref: RefObject<HTMLElement | null>) {
  const [s, setS] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setS({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setS({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, [ref]);
  return s;
}

/** debounce a changing value */
export function useDebounced<T>(v: T, ms: number): T {
  const [d, setD] = useState(v);
  const t = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (t.current) clearTimeout(t.current);
    t.current = setTimeout(() => setD(v), ms);
    return () => {
      if (t.current) clearTimeout(t.current);
    };
  }, [v, ms]);
  return d;
}

export function ago(d: string | Date | null | undefined): string {
  if (!d) return "—";
  const s = (Date.now() - new Date(d).getTime()) / 1000;
  if (s < 90) return "now";
  if (s < 3600) return `${Math.round(s / 60)}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  if (s < 86400 * 60) return `${Math.round(s / 86400)}d`;
  return `${Math.round(s / 86400 / 30)}mo`;
}
