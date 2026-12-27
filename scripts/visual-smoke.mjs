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

  // Drag preview is transient; pointer-up commits one graph/history update.
  const sceneNode = page.locator(".nd").filter({ hasText: "Scene Out" }).first();
  const sceneNodeId = await sceneNode.getAttribute("data-node");
  assert.ok(sceneNodeId);
  const nodeSelector = `.nd[data-node="${sceneNodeId}"]`;
  const beforeDrag = await sceneNode.evaluate((element) => ({ left: element.style.left, top: element.style.top }));
  const sceneBounds = await sceneNode.boundingBox();
  assert.ok(sceneBounds);
  await page.mouse.move(sceneBounds.x + 40, sceneBounds.y + 12);
  await page.mouse.down();
  await page.mouse.move(sceneBounds.x + 100, sceneBounds.y + 52, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(50);
  const afterDrag = await sceneNode.evaluate((element) => ({ left: element.style.left, top: element.style.top }));
  assert.notDeepEqual(afterDrag, beforeDrag, "drag updates the node preview and commits on pointer-up");
  await page.keyboard.press("Control+z");
  await page.waitForFunction(({ selector, left, top }) => {
    const node = document.querySelector(selector);
    return node?.style.left === left && node.style.top === top;
  }, { selector: nodeSelector, ...beforeDrag });
  await page.keyboard.press("Control+Shift+z");
  await page.screenshot({ path: resolve(outputDir, "lab-home.png"), fullPage: true });

  await page.getByRole("button", { name: "Environment settings" }).click();
  const settings = page.getByRole("dialog", { name: "Environment settings" });
  await settings.waitFor({ state: "visible" });
  await settings.getByLabel("Taskbar position").selectOption("left");
  assert.match(await page.locator(".dock-shell").getAttribute("class") ?? "", /taskbar-left/);
  await settings.getByLabel("Taskbar position").selectOption("bottom");
  await settings.getByRole("button", { name: "Compact" }).click();
  assert.match(await page.locator(".shell").getAttribute("class") ?? "", /density-compact/);
  await settings.getByRole("button", { name: "Comfortable" }).click();
  const workspaceName = settings.getByLabel("Save current layout as");
  await workspaceName.fill("Smoke Layout");
  await settings.getByRole("button", { name: "Save", exact: true }).click();
  const savedWorkspace = settings.locator(".settings-workspace").filter({ hasText: "Smoke Layout" });
  await savedWorkspace.waitFor({ state: "visible" });
  page.once("dialog", (dialog) => void dialog.accept());
  await savedWorkspace.getByRole("button", { name: "Delete Smoke Layout" }).click();
  await savedWorkspace.waitFor({ state: "detached" });
  await settings.getByRole("button", { name: "Done" }).click();

  await page.getByRole("button", { name: "Open command palette" }).click();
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

  await page.getByRole("button", { name: "detach as floating window" }).first().click();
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
  await dockFrames.first().getByRole("button", { name: "detach as floating window" }).click();
  const edgeDockWindow = page.locator(".floating-window").first();
  await edgeDockWindow.waitFor({ state: "visible" });
  const edgeDropTarget = page.locator(".workspace-canvas .frame").nth(1);
  await edgeDockWindow.locator(".floating-drag-handle").dragTo(edgeDropTarget, { targetPosition: { x: 4, y: 100 } });
  await edgeDockWindow.waitFor({ state: "detached" });
  assert.equal(await page.locator(".workspace-canvas .frame").count(), dockFrameCount, "floating panels can be docked by dragging to a panel edge");
  const tabSource = page.locator(".workspace-canvas .frame").first();
  const tabTarget = page.locator(".workspace-canvas .frame").nth(1);
  const tabTargetBounds = await tabTarget.boundingBox();
  assert.ok(tabTargetBounds);
  await tabSource.locator(".head").dragTo(tabTarget, { targetPosition: { x: Math.floor(tabTargetBounds.width / 2), y: Math.floor(tabTargetBounds.height / 2) } });
  const tabStrip = page.locator(".tab-strip").first();
  await tabStrip.waitFor({ state: "visible" });
  assert.equal(await tabStrip.getByRole("tab").count(), 2);
  await tabStrip.getByRole("tab").first().click();
  assert.equal(await tabStrip.getByRole("tab").first().getAttribute("aria-selected"), "true");
  const activeTabFrame = page.locator(".tab-content .frame").first();
  await activeTabFrame.getByRole("button", { name: "detach as floating window" }).click();
  const tabFloating = page.locator(".floating-window").first();
  await tabFloating.waitFor({ state: "visible" });
  const tabDropFrames = page.locator(".workspace-canvas .frame");
  const floatingBounds = await tabFloating.boundingBox();
  assert.ok(floatingBounds);
  const frameBounds = await tabDropFrames.evaluateAll((elements) => elements.map((element) => {
    const rect = element.getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  }));
  const tabDropIndex = frameBounds.findIndex((bounds) => bounds.x + bounds.width / 2 > floatingBounds.x + floatingBounds.width + 4);
  assert.ok(tabDropIndex >= 0, "need a dock target outside the floating window");
  const tabDropTarget = tabDropFrames.nth(tabDropIndex);
  const tabDropBounds = await tabDropTarget.boundingBox();
  assert.ok(tabDropBounds);
  await tabFloating.locator(".floating-drag-handle").dragTo(tabDropTarget, { targetPosition: { x: Math.floor(tabDropBounds.width / 2), y: Math.floor(tabDropBounds.height / 2) } });
  await tabFloating.waitFor({ state: "detached" });
  await page.locator(".tab-strip").waitFor({ state: "visible" });
  assert.match(await page.locator(".dock-shell").getAttribute("class") ?? "", /taskbar-bottom/);

  // Export path (exchange with mega.lab.proto-1): an ISO part node must offer STL/OBJ and
  // the browser must receive a well-formed binary STL.
  await page.getByRole("button", { name: "Lab", exact: true }).click();
  await page.getByLabel("panel type").first().selectOption("nodes");
  await page.locator(".nd").filter({ hasText: /ISO 4017/ }).first().click();
  await page.getByLabel("panel type").first().selectOption("inspector");
  const stlButton = page.getByRole("button", { name: "export STL" }).first();
  await stlButton.waitFor({ state: "visible", timeout: 15_000 });
  await page.screenshot({ path: resolve(outputDir, "export-buttons.png"), fullPage: true });
  const [stlDownload] = await Promise.all([
    page.waitForEvent("download", { timeout: 30_000 }),
    stlButton.click(),
  ]);
  assert.match(stlDownload.suggestedFilename(), /\.stl$/, "STL export downloads a .stl file");
  const stlPath = resolve(outputDir, stlDownload.suggestedFilename());
  await stlDownload.saveAs(stlPath);
  const { readFile } = await import("node:fs/promises");
  const stl = await readFile(stlPath);
  assert.ok(stl.byteLength > 84, "STL has a header and at least one triangle");
  const stlTriangles = new DataView(stl.buffer, stl.byteOffset, stl.byteLength).getUint32(80, true);
  assert.equal(stl.byteLength, 84 + stlTriangles * 50, "binary STL layout is 84 + n×50 bytes");
  assert.ok(stlTriangles > 100, `part mesh should be detailed, got ${stlTriangles} triangles`);

  // glTF/GLB comes from the live ViewEngine scene (STL/OBJ remain pure contract exports).
  await page.getByLabel("panel type").first().selectOption("nodes");
  const sceneOutNode = page.locator(".nd").filter({ hasText: "Scene Out" }).first();
  await sceneOutNode.click({ position: { x: 30, y: 12 } });
  await sceneOutNode.waitFor({ state: "visible" });
  await page.waitForFunction((id) => document.querySelector(`.nd[data-node="${id}"]`)?.classList.contains("sel1"), await sceneOutNode.getAttribute("data-node"), { timeout: 15_000 });
  await page.getByLabel("panel type").first().selectOption("viewport");
  const glbButton = page.getByRole("button", { name: "Export preview as GLB" });
  await glbButton.waitFor({ state: "visible", timeout: 20_000 });
  const toastPromise = page.waitForFunction(() => {
    const text = document.querySelector(".toast")?.textContent ?? "";
    return text.startsWith("downloaded ") && text.endsWith(" KB") || text.startsWith("glTF failed:") || text.startsWith("no built scene");
  }, null, { timeout: 30_000 }).then(() => page.locator(".toast").textContent()).catch(() => null);
  const glbDownloadPromise = page.waitForEvent("download", { timeout: 30_000 }).catch(() => null);
  await glbButton.click();
  const [glbDownload, toast] = await Promise.all([glbDownloadPromise, toastPromise]);
  if (!glbDownload) {
    const buttonState = await glbButton.evaluate((button) => ({ disabled: button.disabled, text: button.textContent }));
    throw new Error(`GLB export did not download a file: ${toast ?? "no toast"}; button=${JSON.stringify(buttonState)}; pageErrors=${pageErrors.join(" | ")}; consoleErrors=${consoleErrors.join(" | ")}`);
  }
  assert.match(glbDownload.suggestedFilename(), /\.glb$/, "GLB export downloads a .glb file");
  const glbPath = resolve(outputDir, glbDownload.suggestedFilename());
  await glbDownload.saveAs(glbPath);
  const glb = await readFile(glbPath);
  assert.ok(glb.byteLength > 20, "GLB contains a JSON chunk and binary header");
  assert.equal(glb.toString("ascii", 0, 4), "glTF", "GLB has the glTF binary magic");
  assert.equal(glb.readUInt32LE(4), 2, "GLB version is 2");
  assert.equal(glb.readUInt32LE(8), glb.byteLength, "GLB header length matches file size");
  const jsonLength = glb.readUInt32LE(12);
  assert.equal(glb.toString("ascii", 16, 20), "JSON", "first GLB chunk contains the JSON document");
  const gltf = JSON.parse(glb.toString("utf8", 20, 20 + jsonLength));
  assert.ok(Array.isArray(gltf.images) && gltf.images.length > 0, "GLB preserves procedural material textures");
  assert.ok(gltf.materials?.some((material) => material.normalTexture), "GLB preserves normal maps");
  assert.ok(gltf.materials?.some((material) => material.pbrMetallicRoughness?.metallicRoughnessTexture), "GLB preserves packed metallic-roughness maps");

  assert.deepEqual(pageErrors, [], `unexpected browser errors: ${pageErrors.join("; ")}`);
  assert.deepEqual(consoleErrors, [], `unexpected console errors: ${consoleErrors.join("; ")}`);
  console.log(`Visual smoke passed at ${baseURL}; screenshots: ${outputDir}`);
} finally {
  await browser.close();
}
