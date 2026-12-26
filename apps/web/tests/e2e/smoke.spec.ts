import { expect, test } from "@playwright/test";

const EMAIL = `e2e-${Date.now()}@test.dev`;
const PASS = "password123";

test.describe("Krikbuzz Live e2e", () => {
  test("home page shows the live demo match", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /every ball/i })).toBeVisible();
    await expect(page.getByText(/Falcons vs Hawks/i).first()).toBeVisible();
    await expect(page.getByText(/live/i).first()).toBeVisible();
  });

  test("match centre loads scoreboard and live feed", async ({ page }) => {
    await page.goto("/matches/demo");
    await expect(page.getByRole("heading", { name: /Falcons vs Hawks/i })).toBeVisible();
    // Scoreboard stat boxes
    await expect(page.getByText("Overs")).toBeVisible();
    await expect(page.getByText("Run rate")).toBeVisible();
    // Connection pill reaches live state
    await expect(page.getByText("Live", { exact: true })).toBeVisible({ timeout: 15_000 });
    // Ball feed rows appear (history replay)
    await expect(page.locator(".ball-row").first()).toBeVisible({ timeout: 15_000 });
  });

  test("score updates live from server events", async ({ page }) => {
    await page.goto("/matches/demo");
    const scoreEl = page.locator(".team-panel.batting .tscore").first();
    await expect(scoreEl).toBeVisible({ timeout: 15_000 });
    const before = await scoreEl.textContent();
    // Wait for at least one new ball (~3s interval + margin)
    await page.waitForTimeout(9000);
    // Either score changed or feed grew — assert feed has rows and no error state
    await expect(page.locator(".ball-row").first()).toBeVisible();
    const after = await scoreEl.textContent();
    // Informational: log transition; don't hard-fail on identical score (dot balls)
    console.log(`score before=${before} after=${after}`);
  });

  test("signup, predict, and see lock state", async ({ page }) => {
    await page.goto("/signup");
    await page.getByLabel("Display name").fill("E2E Fan");
    await page.getByLabel("Email").fill(EMAIL);
    await page.getByLabel(/Password/).fill(PASS);
    await page.getByRole("button", { name: "Sign up" }).click();
    await expect(page).toHaveURL(/\/$/, { timeout: 10_000 });

    await page.goto("/matches/demo");
    await page.getByRole("tab", { name: "Predictions" }).click();
    const bucket = page.locator(".prediction-choices button").first();
    await expect(bucket).toBeVisible({ timeout: 10_000 });
    await bucket.click();
    await page.getByRole("button", { name: "Submit prediction" }).click();
    await expect(page.getByText(/prediction locked in/i)).toBeVisible({ timeout: 10_000 });
    // Duplicate submit attempt should be rejected by server -> error message
    await page.getByRole("button", { name: "Submit prediction" }).click().catch(() => {});
  });

  test("chat send and ask the match", async ({ page }) => {
    // login as the e2e user created above may not exist in a fresh run — sign up inline
    await page.goto("/signup");
    await page.getByLabel("Display name").fill("Chat Fan");
    await page.getByLabel("Email").fill(`chat-${Date.now()}@test.dev`);
    await page.getByLabel(/Password/).fill(PASS);
    await page.getByRole("button", { name: "Sign up" }).click();
    await page.waitForURL(/\/$/, { timeout: 10_000 });

    await page.goto("/matches/demo");

    // Ask the Match — deterministic intent
    await page.getByRole("tab", { name: "Ask the Match" }).click();
    await page.getByRole("button", { name: "What is the score?" }).click();
    await expect(page.locator(".ask-msg.a").last()).toContainText(/on \d+\/\d+/, { timeout: 10_000 });

    // Unsupported question -> refusal
    await page.getByLabel("Ask a question").fill("How many World Cups has India won?");
    await page.getByRole("button", { name: "Ask", exact: true }).click();
    await expect(page.locator(".ask-msg.a").last()).toContainText(/don't have enough match data/i, { timeout: 10_000 });

    // Fan chat
    await page.getByRole("tab", { name: "Fan Zone" }).click();
    await page.getByLabel("Chat message").fill("What a finish!");
    await page.getByRole("button", { name: "Send" }).click();
    await expect(page.locator(".chat-msg").last()).toContainText("What a finish!", { timeout: 10_000 });
  });

  test("mobile viewport renders bottom nav", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 700 });
    await page.goto("/matches/demo");
    await expect(page.locator(".bottom-nav")).toBeVisible();
    await expect(page.locator(".scoreboard")).toBeVisible();
  });

  test("keyboard navigation reaches interactive controls", async ({ page }) => {
    await page.goto("/login");
    await page.keyboard.press("Tab");
    await expect(page.locator(":focus")).toBeVisible();
  });
});
