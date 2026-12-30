import { test, expect } from "@playwright/test";
import { mockHouseholds, me } from "./households.js";

const button = (scope, name) => scope.getByRole("button", { name, exact: true });

test.use({ timezoneId: "America/Los_Angeles", locale: "en-US" });
test.beforeEach(async ({ page }) => {
  await mockHouseholds(page);
  await page.route("**/api/households/a/chores", route => route.fulfill({ json: [
    { _id: "task", title: "Water herbs", dueDate: "2099-01-02T00:00:00.000Z", assignedTo: me },
  ] }));
  await page.route("**/api/households/a/events", route => {
    if (route.request().method() === "GET") return route.fulfill({ json: [] });
    return route.fulfill({ json: { _id: "event", ...route.request().postDataJSON(), attendees: [me] } });
  });
  await page.goto("/");
  await button(page, "Calendar").click();
});

test("create an all-day bill, mark paid, edit and delete", async ({ page }) => {
  await expect(button(page, "Upcoming")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Water herbs")).toBeVisible();
  await button(page, "Add Event").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Title").fill("Water bill");
  await dialog.getByLabel("Type").selectOption("bill");
  await dialog.getByLabel("All day").check();
  await dialog.getByLabel("Start date").fill("2099-02-01");
  await dialog.getByLabel("Bill amount").fill("12.25");
  await dialog.getByLabel("Alex").check();
  await button(dialog, "Add Event").click();
  await page.getByLabel("Filter by event type").selectOption("bill");
  const row = page.getByRole("listitem");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Feb 1, 2099");
  await expect(row).toContainText("$12.25");
  const event = { _id: "event", title: "Water bill", eventType: "bill", isPaid: true,
    startDate: "2099-02-01T00:00:00.000Z", allDay: true, billAmount: 12.25 };
  await page.route("**/api/households/a/events/event/pay", route => route.fulfill({ json: event }));
  await button(row, "Mark paid").click();
  await expect(row).toContainText("Paid");
  await page.route("**/api/households/a/events/event", route => route.fulfill({ json:
    route.request().method() === "DELETE" ? {} : { ...event, ...route.request().postDataJSON() },
  }));
  await button(row, "Edit").click();
  await expect(dialog.getByLabel("Start date")).toHaveValue("2099-02-01");
  await dialog.getByLabel("Title").fill("Utilities");
  await button(dialog, "Save changes").click();
  const edited = page.getByRole("listitem").filter({ hasText: "Utilities" });
  await button(edited, "Delete").click();
  await button(dialog, "Delete").click();
  await expect(page.getByText("Event deleted.")).toBeVisible();
  await expect(edited).toHaveCount(0);
});

test("month selection, keyboard cancellation and mobile layout", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await button(page, "Month").click();
  await button(page, "Next month").click();
  const day = page.getByRole("button", { name: / 15, .*items/ });
  await day.click();
  await expect(day).toHaveAttribute("aria-pressed", "true");
  await day.press("Enter");
  await expect(page.getByLabel("Start date")).toHaveValue(/-15$/);
  await expect(page.getByRole("dialog").evaluate(el => el.scrollWidth <= el.clientWidth)).resolves.toBeTruthy();
  await page.keyboard.press("Escape");
  await expect(day).toBeFocused();
  expect(await page.locator(".calendar").evaluate(el => el.scrollWidth <= el.clientWidth)).toBeTruthy();
});

test("timed events preserve the local day and validate an end time without an end date", async ({ page }) => {
  await button(page, "Add Event").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Title").fill("Game night");
  await dialog.getByLabel("Start date").fill("2099-01-03");
  await dialog.getByLabel("Start time").fill("20:00");
  await dialog.getByLabel("End time").fill("19:00");
  await button(dialog, "Add Event").click();
  await expect(dialog.getByRole("alert")).toContainText("on or after");
  await dialog.getByLabel("End time").fill("22:00");
  await button(dialog, "Add Event").click();
  const row = page.getByRole("listitem").filter({ hasText: "Game night" });
  await button(row, "Edit").click();
  await expect(dialog.getByLabel("Start date")).toHaveValue("2099-01-03");
  await expect(dialog.getByLabel("End date")).toHaveValue("2099-01-03");
  await expect(dialog.getByLabel("End time")).toHaveValue("22:00");
});
