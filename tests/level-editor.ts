import { expect, type Page, test } from "@playwright/test";

interface EditorState {
  active: boolean;
  playing: boolean;
  levelName: string;
  dirty: boolean;
  selected: string | null;
  canUndo: boolean;
  canRedo: boolean;
  objects: { name: string; brush: string | null; position: number[]; scale: number[]; physics: string | null }[];
}

const editorState = (page: Page): Promise<EditorState | null> =>
  page.evaluate(() => (window as any).__KINEMA__?.getEditorState?.() ?? null);

const names = async (page: Page): Promise<string[]> => (await editorState(page))?.objects.map((obj) => obj.name) ?? [];

const piece = async (page: Page, name: string) => (await editorState(page))?.objects.find((obj) => obj.name === name);

/** Click the canvas where a world point appears, as a person aiming at that spot would. */
async function clickWorld(page: Page, x: number, y: number, z: number, shift = false): Promise<void> {
  const at = await page.evaluate((point) => (window as any).__KINEMA__.worldToScreen(point), { x, y, z });
  await page.mouse.move(at.x, at.y);
  if (shift) await page.keyboard.down("Shift");
  await page.mouse.click(at.x, at.y);
  if (shift) await page.keyboard.up("Shift");
}

async function pickPiece(page: Page, brush: string): Promise<void> {
  await page.locator(`.ke-brush-item[data-brush="${brush}"]`).click();
}

async function openNewLevel(page: Page): Promise<void> {
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await page.getByRole("button", { name: "Create Level" }).click({ timeout: 60_000 });
  await page.locator(".ke-toolbar-main").waitFor({ state: "visible", timeout: 60_000 });
  await expect.poll(async () => (await editorState(page))?.active, { timeout: 30_000 }).toBe(true);
}

test.describe("Level editor", () => {
  test("builds, edits, plays and saves a level", async ({ page }) => {
    test.setTimeout(300_000);
    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") pageErrors.push(msg.text());
    });

    await openNewLevel(page);

    // First visit: the controls sheet explains itself, and Escape puts it away.
    await expect(page.locator(".ke-dialog-help")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".ke-dialog-help")).toHaveCount(0);

    // A new level is ready to play: ground and somewhere for the hero to start.
    expect(await names(page)).toEqual(["Spawn 1", "Ground"]);
    await expect(page.locator(".hud-crosshair")).toBeHidden();

    // Number key picks a build piece; a click stands it on the ground under the cursor.
    await page.keyboard.press("Digit1");
    await expect(page.locator('.ke-brush-item[data-brush="block"]')).toHaveClass(/ke-brush-active/);
    await expect(page.locator(".ke-hint")).toContainText("Click to place");
    await clickWorld(page, 4, 0, 0);
    await expect.poll(() => names(page)).toContain("Block 1");
    const block = await piece(page, "Block 1");
    expect(block?.position[0]).toBeCloseTo(4, 1);
    expect(block?.position[1]).toBeCloseTo(1, 1);
    expect(block?.physics).toBe("static");
    expect((await editorState(page))?.selected).toBe("Block 1");

    // Clicking the top of a piece stacks the next one on it.
    await page.keyboard.press("Digit1");
    await clickWorld(page, 4, 2, 0);
    await expect.poll(() => names(page)).toContain("Block 2");
    expect((await piece(page, "Block 2"))?.position[1]).toBeCloseTo(3, 1);

    // Shift+click keeps the piece in hand: two coins, then Escape to stop.
    await pickPiece(page, "coin");
    await clickWorld(page, -4, 0, 0, true);
    await clickWorld(page, -4, 0, 3, true);
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await names(page)).filter((name) => name.startsWith("Coin")).length).toBe(2);
    const coin = await piece(page, "Coin 1");
    expect(coin?.physics).toBeNull();
    expect(coin?.position[1]).toBeGreaterThan(1);

    await pickPiece(page, "goal");
    await clickWorld(page, 0, 0, -6);
    await pickPiece(page, "checkpoint");
    await clickWorld(page, 0, 0, -2);
    await pickPiece(page, "spikes");
    await clickWorld(page, -6, 0, -5);
    await expect.poll(() => names(page)).toContain("Spikes 1");

    // Undo and redo, with the selection following what exists.
    const beforeUndo = await names(page);
    await page.keyboard.press("Control+z");
    await expect.poll(() => names(page)).not.toContain("Spikes 1");
    expect((await editorState(page))?.selected).toBeNull();
    await page.keyboard.press("Control+y");
    await expect.poll(() => names(page)).toEqual(beforeUndo);

    // Select from the scene list, switch gizmo modes, type a position and undo it.
    await page.locator(".ke-tree-row", { hasText: "Block 1" }).first().click();
    await expect.poll(async () => (await editorState(page))?.selected).toBe("Block 1");
    await page.keyboard.press("KeyE");
    await expect(page.locator('.ke-btn[data-mode="rotate"]')).toHaveClass(/ke-btn-active/);
    await page.keyboard.press("KeyW");
    await expect(page.locator('.ke-btn[data-mode="translate"]')).toHaveClass(/ke-btn-active/);
    const xInput = page.locator(".ke-panel-inspector input.ke-input-number").first();
    await xInput.fill("7");
    await expect.poll(async () => (await piece(page, "Block 1"))?.position[0]).toBeCloseTo(7, 1);
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Control+z");
    await expect.poll(async () => (await piece(page, "Block 1"))?.position[0]).toBeCloseTo(4, 1);

    // Duplicate and delete.
    await page.keyboard.press("Control+d");
    await expect.poll(() => names(page)).toContain("Block 1 copy");
    await page.keyboard.press("Delete");
    await expect.poll(() => names(page)).not.toContain("Block 1 copy");
    const built = await names(page);

    // Play: the game runs on the level, with the real coins, hazard, flag and beacon.
    await page.keyboard.press("F1");
    await expect(page.locator(".ke-playtest-bar")).toBeVisible();
    await expect(page.locator(".ke-toolbar-main")).toBeHidden();
    await expect.poll(async () => (await editorState(page))?.playing).toBe(true);
    const play = await page.evaluate(() => {
      const api = (window as any).__KINEMA__;
      return {
        coins: api.listCollectibles().length,
        hazards: api.listHazards().length,
        interactables: api.listInteractables().map((entry: { id: string }) => entry.id),
      };
    });
    expect(play.coins).toBe(2);
    expect(play.hazards).toBe(1);
    expect(play.interactables).toContain("beacon1");
    await expect(page.locator(".hud-objective-card")).toContainText("Reach the beacon");
    expect(await page.evaluate(() => (window as any).__KINEMA__.waitFor("p.isGrounded === true", 60_000))).toBe(true);
    await page.evaluate(() => (window as any).__KINEMA__.teleportToCollectible());
    await expect.poll(() => page.evaluate(() => (window as any).__KINEMA__.getCollectibleCount())).toBeGreaterThan(0);

    // Back to the editor: everything that was built is still there to edit.
    await page.locator(".ke-playtest-bar button").click();
    await expect(page.locator(".ke-toolbar-main")).toBeVisible();
    await expect.poll(() => names(page)).toEqual(built);
    expect(await page.evaluate(() => (window as any).__KINEMA__.listCollectibles().length)).toBe(0);

    // Name it and save it to the browser.
    await page.locator(".ke-level-name-input").fill("Garden Hop");
    await page.keyboard.press("Enter");
    await page.keyboard.press("Control+s");
    await expect(page.locator(".ke-notice")).toContainText('Saved "Garden Hop"');
    expect((await editorState(page))?.dirty).toBe(false);
    const stored = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("kinema_level_index") ?? "[]").map((entry: { name: string }) => entry.name),
    );
    expect(stored).toEqual(["Garden Hop"]);

    // The saved level is offered by the Open dialog.
    await page.keyboard.press("Control+o");
    await expect(page.locator(".ke-level-row-name")).toHaveText(["Garden Hop"]);
    await page.keyboard.press("Escape");

    expect(pageErrors).toEqual([]);
  });

  test("opens a saved level for editing from the Levels menu", async ({ page }) => {
    test.setTimeout(180_000);
    await page.addInitScript(() => {
      const object = (id: string, brush: string, position: number[]) => ({
        id,
        name: id,
        parentId: null,
        source: { type: "brush", brush },
        transform: { position, rotation: [0, 0, 0], scale: [1, 1, 1] },
        physics: { type: "static" },
      });
      const level = {
        version: 2,
        name: "Seeded",
        created: "2026-01-01T00:00:00.000Z",
        modified: "2026-01-01T00:00:00.000Z",
        spawnPoint: { position: [0, 0.4, 4] },
        spawnPoints: [{ tag: "player", position: [0, 0.4, 4] }],
        objects: [
          object("Floor", "floor", [0, -0.1, 0]),
          object("Spawn", "spawn", [0, 0.4, 1]),
          object("Ramp", "ramp", [0, 0, -4]),
          object("Coin", "coin", [1, 1.2, 1]),
        ],
      };
      localStorage.setItem("kinema_editor_help_seen", "1");
      localStorage.setItem("kinema_level_seeded", JSON.stringify(level));
      localStorage.setItem(
        "kinema_level_index",
        JSON.stringify([{ key: "kinema_level_seeded", name: "Seeded", modified: level.modified, objectCount: 4 }]),
      );
    });

    await page.goto("/", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Levels", exact: true }).click({ timeout: 60_000 });
    await page.locator(".menu-level-card", { hasText: "Seeded" }).getByRole("button", { name: "Edit" }).click();
    await page.locator(".ke-toolbar-main").waitFor({ state: "visible", timeout: 120_000 });

    await expect.poll(() => names(page)).toEqual(["Floor", "Spawn", "Ramp", "Coin"]);
    const state = await editorState(page);
    expect(state?.levelName).toBe("Seeded");
    expect(state?.dirty).toBe(false);
    await expect(page.locator(".ke-level-name-input")).toHaveValue("Seeded");
  });

  test("explains itself on a built-in level instead of opening", async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto("/?station=movement", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => Boolean((window as any).__KINEMA__), undefined, { timeout: 60_000 });
    expect(await page.evaluate(() => (window as any).__KINEMA__.waitFor("p.isGrounded === true", 60_000))).toBe(true);

    await page.keyboard.press("F1");
    await expect(page.locator("#hud-status-lane")).toContainText("level editor works on your own levels");
    await expect(page.locator(".ke-toolbar-main")).toHaveCount(0);
  });
});
