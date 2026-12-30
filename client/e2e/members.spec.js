import { expect, test } from "@playwright/test";
import { households, me, other, mockHouseholds } from "./households.js";

const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const selector = page => page.getByRole("combobox", { name: "Household", exact: true });

test.beforeEach(async ({ page }) => {
  await mockHouseholds(page);
  const [home, second] = structuredClone(households);
  let homes = [home, second];
  await page.route("**/api/households", route => route.fulfill({ json: homes }));
  await page.route("**/api/households/a", route => {
    const request = route.request();
    if (request.method() === "DELETE") homes = [second];
    else {
      expect(request.method()).toBe("PUT");
      home.name = request.postDataJSON().name;
    }
    return route.fulfill({ json: home });
  });
  await page.route("**/api/households/a/transfer", route => {
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON()).toEqual({ userId: other._id });
    home.createdBy = other;
    return route.fulfill({ json: { message: "Ownership transferred" } });
  });
  await page.route("**/api/households/a/members/*", route => {
    expect(route.request().method()).toBe("DELETE");
    const id = route.request().url().split("/").pop();
    if (id === me._id) homes = [second];
    else home.members = home.members.filter(member => member._id !== id);
    return route.fulfill({ json: { message: "Member removed" } });
  });
  await page.goto("/");
  await expect(button(page, "Invite member")).toBeVisible();
});

test("owner can search and remove another member after confirmation", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 840 });
  await button(page, "Members").click();
  await expect(page.getByRole("listitem").filter({ hasText: "Alex" })).toContainText("Owner");
  await page.getByRole("searchbox").fill("sam@");
  await expect(page.getByRole("listitem")).toHaveCount(1);
  await button(page, "Remove Sam").click();
  const dialog = page.getByRole("dialog");
  await expect(button(dialog, "Cancel")).toBeFocused();
  await page.keyboard.press("Escape");
  await button(page, "Remove Sam").click();
  await button(dialog, "Remove member").click();
  await expect(page.getByText("No matching members.")).toBeVisible();
  await button(page, "Clear").click();
  await expect(page.getByRole("listitem")).toHaveCount(1);
  expect(await page.locator(".app-container").evaluate(node => node.scrollWidth)).toBe(320);
});

test("rename, transfer ownership, and leave as a regular member", async ({ page }) => {
  await button(page, "Settings").click();
  await expect(button(page, "Leave household")).toHaveCount(0);
  await page.getByLabel("Household name").fill("Maple Place");
  await button(page, "Save name").click();
  await expect(selector(page)).toContainText("Maple Place");
  await page.getByLabel("New owner").selectOption(other._id);
  await button(page, "Transfer ownership").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Sam");
  await button(dialog, "Transfer ownership").click();
  await expect(button(page, "Leave household")).toBeVisible();
  await expect(button(page, "Delete household")).toHaveCount(0);
  await button(page, "Members").click();
  await expect(page.getByRole("listitem").filter({ hasText: "Sam" })).toContainText("Owner");
  await expect(button(page, "Create code")).toHaveCount(0);
  await expect(button(page, "Remove Alex")).toHaveCount(0);
  await button(page, "Settings").click();
  await button(page, "Leave household").click();
  await button(dialog, "Leave household").click();
  await expect(selector(page)).toHaveValue("b");
  await expect(selector(page)).not.toContainText("Maple Place");
});

test("deletion explains retained records and only proceeds after confirmation", async ({ page }) => {
  await button(page, "Settings").click();
  await button(page, "Delete household").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("retained in storage");
  await button(dialog, "Cancel").click();
  await expect(selector(page)).toHaveValue("a");
  await button(page, "Delete household").click();
  await button(dialog, "Delete household").click();
  await expect(selector(page)).toHaveValue("b");
  await expect(selector(page)).not.toContainText("Maple House");
});
