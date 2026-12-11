import { runSync } from "@/lib/sync";

const g = globalThis as typeof globalThis & { __labScheduler?: boolean };

/**
 * Automatic upstream tracking: first sync shortly after boot, then every
 * LAB_SYNC_INTERVAL_MIN minutes (default 180). Set it to 0 to disable.
 */
export function startScheduler() {
  if (g.__labScheduler) return;
  g.__labScheduler = true;
  const minutes = Number(process.env.LAB_SYNC_INTERVAL_MIN ?? 180);
  if (!Number.isFinite(minutes) || minutes <= 0) return;

  const tick = (trigger: "startup" | "auto") => {
    runSync(trigger).catch(() => undefined);
  };
  const boot = setTimeout(() => tick("startup"), 8000);
  const loop = setInterval(() => tick("auto"), minutes * 60_000);
  boot.unref?.();
  loop.unref?.();
}
