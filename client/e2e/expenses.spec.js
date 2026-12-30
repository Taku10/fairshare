import { expect, test } from "@playwright/test";
import { me, mockHouseholds, other } from "./households.js";

const button = (scope, name) => scope.getByRole("button", { name, exact: true });
const label = (page, name) => page.getByLabel(name, { exact: true });
const list = "**/api/households/a/expenses";
const summary = `${list}/balances/summary`;
const member = id => [me, other].find(user => user._id === id);

test.beforeEach(async ({ page }) => {
  await mockHouseholds(page);
  let expense = null;
  await page.route(summary, route => {
    const balance = expense && !expense.settledAt ? expense.amount / 2 : 0;
    return route.fulfill({ json: [{ roommateId: me._id, balance }] });
  });
  await page.route(list, route => {
    const request = route.request();
    if (request.method() === "GET") return route.fulfill({ json: expense ? [expense] : [] });
    expect(request.method()).toBe("POST");
    const fields = request.postDataJSON();
    expect(fields.paidBy).toBe(me._id);
    expect(fields.splitBetween).toContain(other._id);
    // The create endpoint includes the payer even when omitted from the split.
    expense = {
      ...fields, _id: "receipt", date: "2026-10-10T12:00:00Z",
      paidBy: member(fields.paidBy),
      splitBetween: [...new Set([...fields.splitBetween, fields.paidBy])].map(member),
    };
    return route.fulfill({ status: 201, json: expense });
  });
  await page.route(`${list}/receipt/settlement`, route => {
    expect(route.request().method()).toBe("PATCH");
    expense.settledAt = route.request().postDataJSON().settled ? new Date().toISOString() : null;
    return route.fulfill({ json: { settledAt: expense.settledAt } });
  });
  await page.route(`${list}/receipt`, route => {
    const request = route.request();
    if (request.method() === "DELETE") {
      expense = null;
      return route.fulfill({ json: { message: "Expense deleted" } });
    }
    expect(request.method()).toBe("PUT");
    const fields = request.postDataJSON();
    expect([...fields.splitBetween].sort()).toEqual([me._id, other._id]);
    expense = { ...expense, ...fields, paidBy: member(fields.paidBy), splitBetween: fields.splitBetween.map(member) };
    return route.fulfill({ json: expense });
  });
  await page.route("**/api/households/b/expenses", route => route.fulfill({ json: [{
    _id: "bill", description: "Internet bill", amount: 20, paidBy: other,
    splitBetween: [me, other], date: "2026-10-09T12:00:00Z",
  }] }));
  await page.route("**/api/households/b/expenses/balances/summary", route =>
    route.fulfill({ json: [{ roommateId: me._id, balance: -10 }] }));
  await page.goto("/");
  await expect(page.getByText("Sweep the porch")).toBeVisible();
});

test("add, search, edit and delete an expense with a refreshed balance", async ({ page }) => {
  await button(page, "Expenses").click();
  await expect(page.getByText("No expenses yet")).toBeVisible();
  await label(page, "Description").fill("Groceries");
  await label(page, "Amount (USD)").fill("20.00");
  await page.getByRole("combobox", { name: "Paid by" }).selectOption(me._id);
  await page.getByRole("combobox", { name: "Add a member to the split" }).selectOption(other._id);
  await button(page, "Add expense").click();
  await expect(page.getByText("Groceries", { exact: true })).toBeVisible();
  await expect(page.getByText("You are owed $10.00")).toBeVisible();

  await label(page, "Search expenses").fill("Internet");
  await expect(page.getByText("Groceries", { exact: true })).toHaveCount(0);
  await label(page, "Search expenses").fill("groc");
  await button(page, "Edit").click();
  await expect(label(page, "Description")).toHaveValue("Groceries");
  await label(page, "Description").fill("Grocery delivery");
  await label(page, "Amount (USD)").fill("24.50");
  await button(page, "Save changes").click();
  await expect(page.getByText("Grocery delivery", { exact: true })).toBeVisible();
  await expect(page.getByText("You are owed $12.25")).toBeVisible();

  await button(page, "Mark settled").click();
  await button(page.getByRole("dialog"), "Mark settled").click();
  await expect(page.getByText("You are all settled up")).toBeVisible();
  await expect(button(page, "Edit")).toHaveCount(0);
  await button(page, "Reopen").click();
  await button(page.getByRole("dialog"), "Reopen").click();
  await expect(page.getByText("You are owed $12.25")).toBeVisible();
  await button(page, "Delete").click();
  await button(page.getByRole("dialog"), "Delete").click();
  await expect(page.getByText("You are all settled up")).toBeVisible();
  await expect(page.getByText("No expenses yet")).toBeVisible();
});

for (const [name, url] of [["history", list], ["balance", summary]]) {
  test(`failed expense ${name} loads can be retried without showing a false zero`, async ({ page }) => {
    const fail = route => route.fulfill({ status: 503, json: { error: "Unavailable" } });
    await page.route(url, fail);
    await button(page, "Expenses").click();
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.getByText(/settled up/i)).toHaveCount(0);
    await page.unroute(url, fail);
    await button(page, "Retry").click();
    await expect(page.getByText("No expenses yet")).toBeVisible();
    await expect(page.getByText("You are all settled up")).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
}

test("switching households resets the draft, history and personal balance", async ({ page }) => {
  await button(page, "Expenses").click();
  await label(page, "Description").fill("Private draft");
  const household = page.getByRole("combobox", { name: "Household", exact: true });
  await household.selectOption("b");
  await expect(label(page, "Description")).toHaveValue("");
  await expect(page.getByText("Internet bill", { exact: true })).toBeVisible();
  await expect(page.getByText("You owe $10.00")).toBeVisible();
  await household.selectOption("a");
  await expect(page.getByText("No expenses yet")).toBeVisible();
  await expect(page.getByText("You are all settled up")).toBeVisible();
  await expect(page.getByText("Internet bill")).toHaveCount(0);
});

test("a failed refresh after saving retries only the reads", async ({ page }) => {
  await button(page, "Expenses").click();
  await label(page, "Description").fill("Utilities");
  await label(page, "Amount (USD)").fill("15.01");
  await page.getByRole("combobox", { name: "Paid by" }).selectOption(me._id);
  await page.getByRole("combobox", { name: "Add a member to the split" }).selectOption(other._id);
  await expect(page.getByText("About $7.51 each")).toBeVisible();
  let writes = 0;
  page.on("request", request => {
    if (request.method() === "POST") writes++;
  });
  await page.route(summary, route => route.fulfill({ status: 503, json: {} }), { times: 1 });
  await button(page, "Add expense").click();
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByText("Expense added.")).toBeVisible();
  await button(page, "Retry").click();
  await expect(page.getByText("Utilities", { exact: true })).toBeVisible();
  expect(writes).toBe(1);
});

test("changing payer preserves both participants and allows removing the previous payer", async ({ page }) => {
  await button(page, "Expenses").click();
  await label(page, "Amount (USD)").fill("16");
  const payer = page.getByRole("combobox", { name: "Paid by" });
  await payer.selectOption(me._id);
  await page.getByRole("combobox", { name: "Add a member to the split" }).selectOption(other._id);
  await payer.selectOption(other._id);
  await expect(page.getByText("$8.00 each")).toBeVisible();
  await button(page, "Remove Alex from split").click();
  await expect(page.getByText("$16.00 each")).toBeVisible();
});
