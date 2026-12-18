import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium as playwrightChromium } from "playwright-core";
import sparticuzChromium, { inflate, setupLambdaEnvironment } from "@sparticuz/chromium";

/**
 * Drill for the export pipeline (STL from a mesh, OBJ from a part node).
 *
 * Unlike `scripts/visual-smoke.mjs` this does not make the app pass or fail: it opens the
 * lab, selects an ISO part node, exports STL through the real download path and reports
 * bytes. Written to find out whether the kernel exporter works end-to-end in a browser.
 *
 *   npx next dev -p 3000        # or: npm run dev
 *   npx tsx scripts/export-drill.ts [http://127.0.0.1:3000]
 */
async function main() {
  const baseURL = process.env.VISUAL_TEST_URL ?? process.argv[2] ?? "http://127.0.0.1:3000";

  const packageRoot = resolve(process.cwd(), "node_modules/@sparticuz/chromium");
  const bundledLibraryRoot = await inflate(join(packageRoot, "bin", "al2023.tar.br"));
  setupLambdaEnvironment(join(bundledLibraryRoot, "lib"));

  const browser = await playwrightChromium.launch({
    args: sparticuzChromium.args,
    executablePath: await sparticuzChromium.executablePath(),
    headless: true,
  });

  const downloadDir = await mkdtemp(join(tmpdir(), "labs-export-"));
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(baseURL, { waitUntil: "networkidle", timeout: 60_000 });
    await page.locator(".shell").waitFor({ state: "visible", timeout: 30_000 });

    // Выбираем деталь в графе (стартовый граф содержит ISO 4017 M10×40).
    await page.locator(".nd").filter({ hasText: /ISO 4017/ }).first().click();
    await page.getByRole("button", { name: "export STL" }).waitFor({ state: "visible", timeout: 15_000 });

    const [download] = await Promise.all([
      page.waitForEvent("download", { timeout: 30_000 }),
      page.getByRole("button", { name: "export STL" }).click(),
    ]);
    const file = join(downloadDir, download.suggestedFilename());
    await download.saveAs(file);

    const { readFile, stat } = await import("node:fs/promises");
    const raw = await readFile(file);
    const size = (await stat(file)).size;
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const triangles = size > 84 ? view.getUint32(80, true) : 0;
    const expected = 84 + triangles * 50;

    console.log(`file       ${download.suggestedFilename()}`);
    console.log(`bytes      ${size}`);
    console.log(`triangles  ${triangles}`);
    console.log(`layout     ${size === expected ? "ok (84 + n×50)" : `broken: expected ${expected}`}`);
    console.log(`header     ${raw.subarray(0, 24).toString("latin1").trim()}`);
    console.log(`console    ${errors.length ? errors.join(" · ") : "no page errors"}`);
  } finally {
    await browser.close();
    await rm(downloadDir, { recursive: true, force: true });
  }

}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
