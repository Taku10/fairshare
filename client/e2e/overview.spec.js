import { expect, test } from "@playwright/test";
import { households, mockHouseholds } from "./households.js";

test.beforeEach(async ({ page }) => {
  await mockHouseholds(page);
});

for (const endpoint of ["chores", "expenses/balances/summary", "events/upcoming"]) {
  test(`a failed ${endpoint} request never implies a zero balance and can be retried`, async ({ page }) => {
    const url = `**/api/households/a/${endpoint}`;
    await page.route(url, route => route.fulfill({ status: 503, json: { error: "Unavailable" } }));
    await page.goto("/");
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.getByText(/settled up/i)).toHaveCount(0);
    await expect(page.getByText(/Nothing assigned|No upcoming events/)).toHaveCount(0);

    await page.unroute(url);
    await page.getByRole("button", { name: "Retry" }).click();
    await expect(page.getByText(/settled up/i)).toBeVisible();
    await expect(page.getByText("Sweep the porch")).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
}

test("an absent balance is not a zero balance", async ({ page }) => {
  await page.route("**/api/households/a/expenses/balances/summary", route => route.fulfill({ json: [] }));
  await page.goto("/");
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByText(/settled up/i)).toHaveCount(0);
});

test("a late response from the previous household cannot replace the new overview", async ({ page }) => {
  const url = "**/api/households/a/chores";
  let release;
  const delayed = new Promise(resolve => { release = resolve; });
  await page.route(url, async route => {
    await delayed;
    await route.fallback();
  });

  const started = page.waitForRequest(url);
  await page.goto("/");
  await started;
  await page.getByRole("combobox", { name: "Household" }).selectOption("b");
  await expect(page.getByText("Water the garden")).toBeVisible();
  const finished = page.waitForResponse(url);
  release();
  await (await finished).finished();
  await expect(page.getByText("Sweep the porch")).toHaveCount(0);
  await expect(page.getByText("Water the garden")).toBeVisible();
  await expect(page.getByText("You owe $12.00")).toBeVisible();
});

test("lost membership refreshes the selector and removes access to the old household", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Sweep the porch")).toBeVisible();

  await page.route("**/api/households", route => route.fulfill({ json: [households[1]] }));
  await page.route("**/api/households/a/chores", route =>
    route.fulfill({ status: 404, json: { error: "Household not found" } }));
  await page.getByRole("button", { name: "Chores", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Household", exact: true })).toHaveValue("b");
  await expect(page.getByRole("option", { name: "Maple House" })).toHaveCount(0);
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await expect(page.getByText("Water the garden")).toBeVisible();
  await expect(page.getByText("Sweep the porch")).toHaveCount(0);
});

test("a denied household in a stale list is not automatically reopened", async ({ page }) => {
  await page.route("**/api/households", route => route.fulfill({ json: [households[0]] }));
  await page.route("**/api/households/a/chores", route => route.fulfill({ status: 404, json: {} }));
  await page.goto("/");
  await expect(page.getByText(/Select or create a household/)).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Household" })).toHaveValue("");
});

test("owners manage invitations on Members and can return from onboarding", async ({ page }) => {
  await page.route("**/api/households/a/invite", route => route.fulfill({
    json: { code: "ABCDEF2345", codeExpiresAt: "2099-01-01T00:00:00Z" },
  }));
  await page.goto("/");
  await page.getByRole("button", { name: "Invite member" }).click();
  await page.getByRole("button", { name: "Create code" }).click();
  await expect(page.getByText("ABCDEF2345")).toBeVisible();
  const selector = page.getByRole("combobox", { name: "Household", exact: true });
  await selector.selectOption("add");
  await expect(page.getByRole("button", { name: "Join a household" })).toBeVisible();
  await selector.selectOption("b");
  await expect(page.getByText("Water the garden")).toBeVisible();
  await expect(page.getByText("ABCDEF2345")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Invite member" })).toHaveCount(0);
});
