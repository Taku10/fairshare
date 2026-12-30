import { test, expect } from "@playwright/test";
import { mockHouseholds, me, other } from "./households.js";

const button = (scope, name) => scope.getByRole("button", { name, exact: true });

test.use({ timezoneId: "America/Los_Angeles" });

test.beforeEach(async ({ page }) => {
  await mockHouseholds(page);
  const chores = Array.from({ length: 6 }, (_, i) => ({
    _id: String(i), title: i ? "Task " + i : "Clean kitchen", assignedTo: other,
  }));
  await page.route("**/api/households/a/chores**", route => {
    const request = route.request();
    if (request.method() === "GET") return route.fulfill({ json: chores });
    const index = chores.findIndex(c => c._id === request.url().split("/").pop());
    if (request.method() === "DELETE") {
      chores.splice(index, 1);
      return route.fulfill({ json: {} });
    }
    const fields = request.postDataJSON();
    if (fields.dueDate) fields.dueDate += "T00:00:00.000Z";
    if (fields.assignedTo) fields.assignedTo = fields.assignedTo === me._id ? me : other;
    if (request.method() === "POST") {
      chores.unshift({ _id: "new", ...fields });
      return route.fulfill({ json: chores[0] });
    }
    Object.assign(chores[index], fields);
    return route.fulfill({ json: chores[index] });
  });
  await page.goto("/");
  await button(page, "Chores").click();
  await expect(page.getByText("Clean kitchen")).toBeVisible();
});

test("create, filter, complete, reopen, edit and delete a chore", async ({ page }) => {
  await button(page, "Next").click();
  await expect(page.getByText("Task 5")).toBeVisible();
  await page.getByRole("searchbox").fill("kitchen");
  await expect(page.getByRole("listitem")).toHaveCount(1);
  await page.getByLabel("Chore title").fill("Mop floor");
  await page.getByLabel("Assigned to").selectOption(me._id);
  await page.getByLabel("Due date").fill("2020-01-01");
  await button(page, "Add chore").click();
  await expect(page.getByText("Mop floor")).toBeVisible();
  await button(page, "My chores").click();
  const row = page.getByRole("listitem");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Due Jan 1");
  await expect(row).toContainText("Overdue");
  await button(row, "Done").click();
  await expect(row).toContainText("Completed");
  await button(row, "Undo").click();
  await expect(row).toContainText("Overdue");
  await button(row, "Edit").click();
  await page.getByLabel("Assigned to").selectOption("");
  await page.getByLabel("Due date").fill("");
  await button(page, "Save changes").click();
  await expect(page.getByText("No matching chores")).toBeVisible();
  await button(page, "Household").click();
  await page.getByLabel("Filter by assignee").selectOption("");
  await expect(row).toContainText("Unassigned");
  await expect(row).not.toContainText("Due");
  await button(row, "Delete").click();
  await button(page.getByRole("dialog"), "Delete").click();
  await expect(page.getByText("Chore deleted.")).toBeVisible();
  await expect(row).toHaveCount(0);
});

test("a recurring chore requires a date and advances without duplicating the chore", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 840 });
  await page.getByLabel("Chore title").fill("Put out bins");
  await page.getByLabel("Frequency").selectOption("weekly");
  await button(page, "Add chore").click();
  expect(await page.getByLabel("Due date").evaluate(input => input.validity.valueMissing)).toBe(true);
  await page.getByLabel("Due date").fill("2028-02-28");
  await button(page, "Add chore").click();
  const row = page.getByRole("listitem").filter({ hasText: "Put out bins" });
  await expect(row).toContainText("Weekly");
  await page.route("**/api/households/a/chores/new/reschedule", route => {
    expect(route.request().method()).toBe("POST");
    expect(route.request().postDataJSON()).toEqual({ expectedDueDate: "2028-02-28T00:00:00.000Z" });
    return route.fulfill({ json: {
      _id: "new", title: "Put out bins", frequency: "weekly", dueDate: "2028-03-06T00:00:00.000Z",
    } });
  });
  await button(row, "Done & reschedule").click();
  await expect(row).toContainText("Due Mar 6");
  await expect(row).toHaveCount(1);
  await button(row, "Edit").click();
  await expect(page.getByLabel("Frequency")).toHaveValue("weekly");
  await page.getByLabel("Frequency").selectOption("once");
  await button(page, "Save changes").click();
  await expect(button(row, "Done")).toBeVisible();
});

for (const width of [320, 1280]) {
  test(`dropdowns have a single inset indicator at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 840 });
    await page.emulateMedia({ colorScheme: width === 320 ? "dark" : "light" });
    const controls = await page.locator("select").evaluateAll(nodes => nodes.map(node => {
      const style = getComputedStyle(node);
      const box = node.getBoundingClientRect();
      return { height: box.height, right: box.right, appearance: style.appearance,
        padding: parseFloat(style.paddingRight), position: style.backgroundPositionY };
    }));
    expect(controls).toHaveLength(5);
    for (const control of controls) {
      expect(control.height).toBeGreaterThanOrEqual(44);
      expect(control.right).toBeLessThanOrEqual(width);
      expect(control.appearance).toBe("none");
      expect(control.padding).toBeGreaterThanOrEqual(40);
      expect(control.position).toBe("50%, 50%");
    }
    expect(await page.locator(".app-container").evaluate(el => el.scrollWidth)).toBe(width);
  });
}

test("expense and calendar dropdowns retain their indicators on focus", async ({ page }) => {
  await page.route("**/api/households/a/expenses", route => route.fulfill({ json: [] }));
  await page.route("**/api/households/a/events", route => route.fulfill({ json: [] }));
  async function checkPicker(name) {
    const picker = page.getByRole("combobox", { name, exact: true });
    await picker.focus();
    await expect(picker).toHaveCSS("background-position-y", "50%, 50%");
    await expect(picker).toHaveCSS("padding-right", "40px");
  }
  await button(page, "Expenses").click();
  await checkPicker("Paid by");
  await checkPicker("Add a member to the split");
  await button(page, "Calendar").click();
  await page.getByRole("button", { name: /Upcoming/ }).click();
  await checkPicker("Filter by event type");
  await page.getByRole("button", { name: /Add Event/ }).click();
  await checkPicker("Type");
});
