import { NextResponse } from "next/server";
import { OWNER } from "@/lib/sync";

export const dynamic = "force-dynamic";

const cache = new Map<string, { at: number; body: string }>();
const TTL = 10 * 60_000;

/**
 * Read-only proxy to JSON assets in the watched repositories, so that the
 * browser can pull catalogs (materials, parts, presets) without CORS issues.
 *   /api/remote?repo=mat.lab.proto-1&path=materials/index.json
 */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const repo = u.searchParams.get("repo") ?? "";
  const path = u.searchParams.get("path") ?? "";
  const branch = u.searchParams.get("branch") ?? "main";
  if (!/^[\w.-]+$/.test(repo) || !/^[\w./-]+\.json$/.test(path) || path.includes("..") || !/^[\w.-]+$/.test(branch)) {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  const key = `${repo}/${branch}/${path}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) {
    return new NextResponse(hit.body, { headers: { "content-type": "application/json", "x-cache": "hit" } });
  }
  try {
    const res = await fetch(`https://raw.githubusercontent.com/${OWNER}/${repo}/${branch}/${path}`, { signal: AbortSignal.timeout(10000), cache: "no-store" });
    if (!res.ok) return NextResponse.json({ error: `upstream ${res.status}` }, { status: 502 });
    const body = await res.text();
    cache.set(key, { at: Date.now(), body });
    return new NextResponse(body, { headers: { "content-type": "application/json", "x-cache": "miss" } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "fetch failed" }, { status: 502 });
  }
}
