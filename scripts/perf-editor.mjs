import assert from "node:assert/strict";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sparticuzChromium, { inflate, setupLambdaEnvironment } from "@sparticuz/chromium";
import { chromium as playwrightChromium } from "playwright-core";

const baseURL = process.env.PERF_TEST_URL ?? "http://127.0.0.1:3000";
const sizes = [25, 100, 300];
const packageRoot = resolve(dirname(fileURLToPath(import.meta.resolve("@sparticuz/chromium"))), "..");
const libraryRoot = await inflate(join(packageRoot, "bin", "al2023.tar.br"));
setupLambdaEnvironment(join(libraryRoot, "lib"));
const browser = await playwrightChromium.launch({
  args: sparticuzChromium.args,
  executablePath: await sparticuzChromium.executablePath(),
  headless: sparticuzChromium.headless,
});

try {
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
  await page.goto(baseURL, { waitUntil: "networkidle", timeout: 60_000 });
  await page.locator(".shell").waitFor({ state: "visible", timeout: 30_000 });

  const baseDocument = await page.evaluate(() => {
    const raw = localStorage.getItem("lab.projectDocument");
    return raw ? JSON.parse(raw) : null;
  });
  assert.ok(baseDocument?.graphs?.length, "expected hydrated lab.projectDocument in localStorage");
  const graphId = await page.evaluate((id) => localStorage.getItem(`lab.graph.${id}`), baseDocument.id) ?? baseDocument.application.entryGraphId;
  const baseGraph = baseDocument.graphs.find((item) => item.id === graphId)?.graph ?? baseDocument.graphs[0].graph;
  const template = baseGraph.nodes.find((node) => node.type === "mat.preset") ?? baseGraph.nodes[0];
  const targetNode = baseGraph.nodes.find((node) => node.type === "out.scene") ?? baseGraph.nodes[0];
  assert.ok(template && targetNode, "expected starter graph nodes for benchmark");

  const results = [];
  for (const size of sizes) {
    const document = structuredClone(baseDocument);
    const graph = document.graphs.find((item) => item.id === graphId)?.graph ?? document.graphs[0].graph;
    const originals = [...graph.nodes];
    for (let index = graph.nodes.length; index < size; index++) {
      const node = structuredClone(template);
      node.id = `perf-${size}-${index}`;
      node.x = 1800 + (index % 12) * 210;
      node.y = 80 + Math.floor(index / 12) * 130;
      graph.nodes.push(node);
    }
    graph.name = `Editor perf ${size}`;
    await page.evaluate(({ project, activeGraphId }) => {
      localStorage.setItem("lab.project", project.id);
      localStorage.setItem("lab.projectDocument", JSON.stringify(project));
      localStorage.setItem(`lab.graph.${project.id}`, activeGraphId);
      localStorage.setItem("lab.ws", "lab");
      localStorage.removeItem("lab.ws.lab");
    }, { project: document, activeGraphId: graphId });
    await page.reload({ waitUntil: "networkidle", timeout: 60_000 });
    await page.locator(".nd").first().waitFor({ state: "visible", timeout: 60_000 });
    const expectedCount = graph.nodes.length;
    const renderedCount = await page.locator(".nd").count();
    console.log(`profile size=${size} expected=${expectedCount} rendered=${renderedCount}`);
    await page.waitForFunction((expected) => document.querySelectorAll(".nd").length === expected, expectedCount, { timeout: 15_000 });

    const nodeId = targetNode.id;
    const locator = page.locator(`.nd[data-node="${nodeId}"]`);
    const bounds = await locator.boundingBox();
    assert.ok(bounds, `benchmark node ${nodeId} must be visible`);
    const start = await locator.evaluate((element) => ({ left: element.style.left, top: element.style.top }));
    await page.evaluate((selector) => {
      const target = document.querySelector(selector);
      if (!target) throw new Error("missing benchmark node");
      const stats = { mutations: 0, longTasks: 0, pointerDurationMs: 0, pointerStartedAt: 0 };
      const mutationObserver = new MutationObserver((records) => { stats.mutations += records.length; });
      mutationObserver.observe(target, { attributes: true, attributeFilter: ["style"] });
      document.addEventListener("pointerdown", (event) => {
        if (event.target instanceof Element && event.target.closest(selector)) stats.pointerStartedAt = performance.now();
      }, true);
      document.addEventListener("pointerup", () => {
        if (stats.pointerStartedAt) stats.pointerDurationMs = performance.now() - stats.pointerStartedAt;
      }, true);
      const longTaskObserver = new PerformanceObserver((list) => { stats.longTasks += list.getEntries().length; });
      try { longTaskObserver.observe({ type: "longtask", buffered: false }); } catch { /* not supported */ }
      window.__editorPerf = { stats, mutationObserver, longTaskObserver };
    }, `.nd[data-node="${nodeId}"]`);

    const began = performance.now();
    await page.mouse.move(bounds.x + 50, bounds.y + 10);
    await page.mouse.down();
    await page.mouse.move(bounds.x + 150, bounds.y + 70, { steps: 24 });
    await page.mouse.up();
    await page.waitForFunction(({ selector, left, top }) => {
      const node = document.querySelector(selector);
      return node && (node.style.left !== left || node.style.top !== top);
    }, { selector: `.nd[data-node="${nodeId}"]`, ...start }, { timeout: 10_000 });
    await page.waitForTimeout(120);
    const elapsedMs = performance.now() - began;
    const stats = await page.evaluate(() => {
      const perf = window.__editorPerf;
      perf?.mutationObserver.disconnect();
      perf?.longTaskObserver.disconnect();
      return perf?.stats ?? { mutations: 0, longTasks: 0 };
    });
    results.push({ nodes: size, dragMs: Math.round(stats.pointerDurationMs || elapsedMs), styleMutations: stats.mutations, longTasks: stats.longTasks });
    // Let the editor's debounced local save and pagehide flush finish before replacing storage for the next size.
    await page.waitForTimeout(400);
    // Reuse only the known-good base document, never grow one scenario cumulatively.
    graph.nodes = [...originals];
  }
  console.log("Editor drag profile (diagnostic only; no hardware-specific pass threshold):");
  console.table(results);
} finally {
  await browser.close();
}
