import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sparticuzChromium, { inflate, setupLambdaEnvironment } from "@sparticuz/chromium";
import { chromium as playwrightChromium } from "playwright-core";

const baseURL = process.env.VISUAL_TEST_URL ?? "http://127.0.0.1:3000";
const outputDir = resolve(process.env.VISUAL_ARTIFACT_DIR ?? "artifacts/visual");
await mkdir(outputDir, { recursive: true });

// The package carries its Linux runtime libraries in al2023.tar.br. Extract
// and expose them explicitly because CI/dev containers may not identify as AL2023.
const packageRoot = resolve(dirname(fileURLToPath(import.meta.resolve("@sparticuz/chromium"))), "..");
const bundledLibraryRoot = await inflate(join(packageRoot, "bin", "al2023.tar.br"));
setupLambdaEnvironment(join(bundledLibraryRoot, "lib"));

const browser = await playwrightChromium.launch({
  args: sparticuzChromium.args,
  executablePath: await sparticuzChromium.executablePath(),
  headless: sparticuzChromium.headless,
});

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const pageErrors = [];
  const consoleErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });

  const response = await page.goto(baseURL, { waitUntil: "networkidle", timeout: 60_000 });
  assert.equal(response?.status(), 200, `home page should load: ${baseURL}`);
  await page.locator(".shell").waitFor({ state: "visible", timeout: 30_000 });
  await page.getByText("LABS.HUB", { exact: true }).waitFor({ state: "visible" });
  await page.locator(".frame").first().waitFor({ state: "visible" });
  await page.locator(".nd.sel1").filter({ hasText: "Scene Out" }).waitFor({ state: "visible", timeout: 30_000 });
  await page.locator(".nd").filter({ hasText: /ISO 4017.*M10×40/ }).waitFor({ state: "visible", timeout: 30_000 });
  await page.locator(".nd").filter({ hasText: /ISO 15.*6204/ }).waitFor({ state: "visible", timeout: 30_000 });
  await page.screenshot({ path: resolve(outputDir, "lab-home.png"), fullPage: true });

  await page.getByRole("button", { name: "⌘K" }).click();
  await page.getByPlaceholder("command, workspace, node …").waitFor({ state: "visible" });
  await page.screenshot({ path: resolve(outputDir, "command-palette.png"), fullPage: true });
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Hub", exact: true }).click();
  await page.getByText("Bundled repository snapshot", { exact: false }).waitFor({ state: "visible", timeout: 30_000 });
  await page.screenshot({ path: resolve(outputDir, "hub-offline-snapshot.png"), fullPage: true });

  await page.getByRole("button", { name: "materials", exact: true }).click();
  await page.getByRole("button", { name: "Латунь шлифованная", exact: true }).click();
  await page.getByText(/imported Латунь шлифованная/).waitFor({ state: "visible", timeout: 30_000 });
  await page.getByRole("button", { name: "Lab", exact: true }).click();
  await page.getByText("procmat/1 import", { exact: true }).first().waitFor({ state: "visible" });
  await page.screenshot({ path: resolve(outputDir, "imported-material-node.png"), fullPage: true });

  await page.getByRole("button", { name: "Lab", exact: true }).click();
  await page.getByLabel("panel type").first().selectOption("library");
  await page.getByRole("button", { name: "parts", exact: true }).click();
  await page.getByRole("button", { name: "Болт с шестигранной головкой, резьба до головки", exact: true }).click();
  await page.getByText(/added Болт с шестигранной головкой.*from parts\.lab\.proto-4/).waitFor({ state: "visible", timeout: 30_000 });
  await page.getByLabel("panel type").first().selectOption("nodes");
  await page.getByText("Catalog Part", { exact: true }).first().waitFor({ state: "visible", timeout: 30_000 });
  await page.screenshot({ path: resolve(outputDir, "imported-catalog-part.png"), fullPage: true });

  await page.getByRole("button", { name: "Detach panel to floating window" }).first().click();
  const floating = page.locator(".floating-window").first();
  await floating.waitFor({ state: "visible" });
  await page.screenshot({ path: resolve(outputDir, "floating-panel.png"), fullPage: true });
  await floating.getByRole("button", { name: "minimize to taskbar" }).click();
  await page.locator(".taskbar-item.minimized").waitFor({ state: "visible" });
  await page.locator(".taskbar-item.minimized").click();
  await floating.waitFor({ state: "visible" });
  await floating.getByRole("button", { name: "maximize window" }).click();
  await page.locator(".floating-window.maximized").waitFor({ state: "visible" });
  await floating.getByRole("button", { name: "restore window" }).click();
  await floating.getByRole("button", { name: "dock back into workspace" }).click();
  await floating.waitFor({ state: "detached" });
  const dockFrames = page.locator(".workspace-canvas .frame");
  const dockFrameCount = await dockFrames.count();
  assert.ok(dockFrameCount > 1, "Lab workspace should have multiple dock targets");
  const dropTarget = dockFrames.nth(1);
  await dockFrames.nth(0).locator(".head").dragTo(dropTarget, { targetPosition: { x: 4, y: 100 } });
  assert.equal(await dockFrames.count(), dockFrameCount, "edge docking moves a panel without losing it");
  await dockFrames.first().getByRole("button", { name: "Detach panel to floating window" }).click();
  const edgeDockWindow = page.locator(".floating-window").first();
  await edgeDockWindow.waitFor({ state: "visible" });
  const edgeDropTarget = page.locator(".workspace-canvas .frame").nth(1);
  await edgeDockWindow.locator(".floating-drag-handle").dragTo(edgeDropTarget, { targetPosition: { x: 4, y: 100 } });
  await edgeDockWindow.waitFor({ state: "detached" });
  assert.equal(await page.locator(".workspace-canvas .frame").count(), dockFrameCount, "floating panels can be docked by dragging to a panel edge");
  const shell = page.locator(".dock-shell");
  for (let i = 0; i < 4; i++) await page.locator(".taskbar-move").click();
  assert.match(await shell.getAttribute("class") ?? "", /taskbar-bottom/);

  assert.deepEqual(pageErrors, [], `unexpected browser errors: ${pageErrors.join("; ")}`);
  assert.deepEqual(consoleErrors, [], `unexpected console errors: ${consoleErrors.join("; ")}`);
  console.log(`Visual smoke passed at ${baseURL}; screenshots: ${outputDir}`);
} finally {
  await browser.close();
}
