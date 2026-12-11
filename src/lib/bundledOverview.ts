import seed from "@/data/seed-sources.json";
import { analyze, scoreSource } from "@/lib/classify";

type SeedRepo = {
  name: string;
  fork?: boolean;
  description?: string;
  language?: string | null;
  defaultBranch?: string;
  pushedAt?: string | null;
  size?: number;
  homepage?: string | null;
  htmlUrl?: string;
  stars?: number;
};

/** Build the read-only registry shape from the checked-in snapshot, with no DB/network dependencies. */
export function bundledOverview(owner = process.env.LAB_GITHUB_OWNER || "Ulyanique") {
  const sources = (seed as SeedRepo[]).map((repo) => {
    const name = String(repo.name);
    const description = String(repo.description ?? "");
    const language = repo.language ?? null;
    const pushedAt = repo.pushedAt ?? null;
    const size = Number(repo.size ?? 0);
    const isFork = Boolean(repo.fork);
    const stars = Number(repo.stars ?? 0);
    const analysis = analyze({ name, description, language });
    const scored = scoreSource({
      pushedAt,
      size,
      isFork,
      description,
      readme: "",
      contractStatus: "none",
      stack: analysis.stack,
      stars,
      kind: analysis.kind,
    });
    const checkedAt = pushedAt ? new Date(pushedAt) : new Date(0);

    return {
      name,
      family: analysis.family,
      kind: analysis.kind,
      isFork,
      description,
      language,
      stack: analysis.stack,
      capabilities: analysis.capabilities,
      contract: null,
      contractStatus: "none",
      homepage: repo.homepage || null,
      htmlUrl: String(repo.htmlUrl ?? ""),
      defaultBranch: String(repo.defaultBranch ?? "main"),
      stars,
      size,
      pushedAt: pushedAt ? new Date(pushedAt) : null,
      fingerprint: `${pushedAt}|${size}|${description}`,
      score: scored.score,
      scoreParts: scored.parts,
      status: "watch",
      readme: "",
      deepScanned: false,
      firstSeenAt: checkedAt,
      updatedAt: checkedAt,
      checkedAt,
    };
  });

  return { owner, sources, events: [], runs: [], pins: [], offline: true };
}
