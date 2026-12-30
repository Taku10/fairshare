import { expect, test } from "@playwright/test";
import { households, mockHouseholds } from "./households.js";

test("keyboard users can skip navigation, open their profile and return to the account button", async ({ page }) => {
  await mockHouseholds(page);
  await page.goto("/");
  await expect(page.getByText("Sweep the porch")).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to content" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  const account = page.getByRole("button", { name: "Account menu" });
  await account.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Edit profile" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel("Display Name")).toHaveValue("Alex");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(account).toBeFocused();
});

for (const mode of ["Create", "Join"]) {
  test(`first household: ${mode} and continue to the correct overview`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 820 });
    await mockHouseholds(page);
    const home = mode === "Create" ? households[0] : households[1];
    let joined = false;
    await page.route("**/api/households", route => {
      if (route.request().method() === "POST") {
        expect(route.request().postDataJSON()).toEqual({ name: home.name });
        joined = true;
        return route.fulfill({ json: { ...home, code: "ABCDEFGHJK", codeExpiresAt: "2099-01-01" } });
      }
      return route.fulfill({ json: joined ? [home] : [] });
    });
    await page.route("**/api/households/join/ABCDEFGHJK", route => {
      if (route.request().method() === "POST") joined = true;
      return route.fulfill({ json: { _id: home._id, name: home.name, memberCount: 1 } });
    });
    const click = name => page.getByRole("button", { name, exact: true }).click();
    await page.goto("/");
    await click(`${mode} a household`);
    if (mode === "Create") {
      await page.getByLabel("Household name").fill(home.name);
      await click("Create household");
      await expect(page.getByText("ABCDEFGHJK")).toBeVisible();
      await click("Continue to overview");
    } else {
      await page.getByLabel("Invitation code").fill("abcdefghjk");
      await click("Continue");
      await expect(page.getByText("Join Elm House?")).toBeVisible();
      expect(joined).toBe(false);
      await click("Join household");
    }
    await expect(page.getByRole("combobox", { name: "Household" })).toHaveValue(home._id);
    await expect(page.getByText(mode === "Create" ? "Sweep the porch" : "Water the garden")).toBeVisible();
  });
}
