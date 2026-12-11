/**
 * Linear undo/redo history for immutable snapshots.
 *
 * Pure and framework-free. A history is bound to a *context* (project/graph/group path)
 * and to the snapshot it last produced (`head`); if either changes behind its back
 * (graph switch, project open, import) the stacks are discarded instead of applying a
 * stale snapshot to an unrelated document.
 */
export interface History<T> {
  record(current: T, next: T, ctx: string, key?: string, now?: number): void;
  undo(current: T, ctx: string): T | null;
  redo(current: T, ctx: string): T | null;
  clear(): void;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
}

export function createHistory<T>(limit = 100, coalesceMs = 700): History<T> {
  let past: T[] = [];
  let future: T[] = [];
  let head: T | null = null;
  let boundCtx = "";
  let lastKey: string | undefined;
  let lastAt = 0;

  const sync = (current: T, ctx: string) => {
    if (ctx !== boundCtx || (head !== null && current !== head)) {
      past = [];
      future = [];
      lastKey = undefined;
    }
    boundCtx = ctx;
    head = current;
  };

  return {
    record(current, next, ctx, key, now = Date.now()) {
      sync(current, ctx);
      if (current === next) return;
      const coalesce = key !== undefined && key === lastKey && now - lastAt < coalesceMs && past.length > 0;
      if (!coalesce) {
        past.push(current);
        if (past.length > limit) past.shift();
      }
      future = [];
      lastKey = key;
      lastAt = now;
      head = next;
    },
    undo(current, ctx) {
      sync(current, ctx);
      const prev = past.pop();
      if (prev === undefined) return null;
      future.push(current);
      head = prev;
      lastKey = undefined;
      return prev;
    },
    redo(current, ctx) {
      sync(current, ctx);
      const next = future.pop();
      if (next === undefined) return null;
      past.push(current);
      head = next;
      lastKey = undefined;
      return next;
    },
    clear() {
      past = [];
      future = [];
      head = null;
      lastKey = undefined;
    },
    get canUndo() {
      return past.length > 0;
    },
    get canRedo() {
      return future.length > 0;
    },
  };
}
