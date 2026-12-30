import { test, expect } from "@playwright/test";
import { households, me, mockHouseholds, other } from "./households.js";

const message = {
  _id: "1", householdId: "a", sender: other, text: "Dinner at six?",
  createdAt: "2026-05-12T18:00:00.000Z",
};

test.beforeEach(async ({ page }) => {
  await mockHouseholds(page);
  await page.route(/\/socket(?:__|\.)io-client\.js(\?|$)/, route => route.fulfill({
    contentType: "text/javascript",
    body: `export function io(url, options) {
      let listeners = {};
      const socket = window.chat = {
        transports: options.transports,
        connected: true,
        on(event, handler) { listeners[event] = handler; },
        receive(event, data) { listeners[event]?.(data); },
        emit(event, data, ack) {
          this[event] = data;
          if (event === "joinHousehold") {
            this.joinAck = ack;
            if (!window.delayJoin) queueMicrotask(() => ack(true));
          }
          if (event === "sendMessage") this.sendAck = ack;
        },
        removeAllListeners() { listeners = {}; },
        disconnect() { this.connected = false; this.receive("disconnect"); },
      };
      queueMicrotask(() => socket.receive("connect"));
      return socket;
    }`,
  }));
  await page.route("**/api/households/*/messages", route => route.fulfill({ json: [] }));
  await page.goto("/");
  await expect(page.getByText("Sweep the porch")).toBeVisible();
});

async function openChat(page) {
  await page.getByRole("button", { name: "Chat", exact: true }).click();
}

test("WebSocket chat waits for a confirmed join and retries a timed-out subscription", async ({ page }) => {
  await page.clock.install();
  await page.evaluate(() => { window.delayJoin = true; });
  const requests = [];
  page.on("request", request => {
    if (request.url().endsWith("/messages")) requests.push(request.url());
  });
  await openChat(page);
  await expect(page.getByText("Joining chat")).toBeVisible();
  expect(await page.evaluate(() => window.chat.transports)).toEqual(["websocket"]);
  await page.clock.fastForward(11000);
  await expect(page.getByRole("alert")).toContainText("Could not join");
  await page.evaluate(() => window.chat.joinAck(true));
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("Joining chat")).toBeVisible();
  await page.evaluate(() => window.chat.joinAck(false));
  await expect(page.getByRole("alert")).toContainText("Could not join");
  expect(requests).toHaveLength(0);

  await page.evaluate(() => { window.delayJoin = false; });
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("No messages yet")).toBeVisible();
  await page.clock.fastForward(11000);
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();
  expect(requests).toHaveLength(1);
});

test("mobile chat shows names and times, preserves failed drafts and clears on delivery", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 660 });
  await page.route("**/api/households/a/messages", route => route.fulfill({ json: [message] }));
  await openChat(page);
  const log = page.getByRole("log", { name: "Maple House messages" });
  await expect(log.getByText("Sam")).toBeVisible();
  await expect(log.locator("time")).toHaveAttribute("datetime", message.createdAt);
  await expect.poll(() => page.evaluate(() => window.chat.joinHousehold)).toBe("a");

  const input = page.getByLabel("Message to Maple House");
  await input.fill(" Yes ");
  await input.press("Enter");
  await expect.poll(() => page.evaluate(() => window.chat.sendMessage)).toEqual({ householdId: "a", text: "Yes" });
  await page.evaluate(() => { window.previousAck = window.chat.sendAck; });
  await page.evaluate(() => window.chat.receive("errorMessage", "Failed to send message"));
  await expect(input).toHaveValue(" Yes ");
  await expect(page.getByRole("alert")).toContainText("Message not sent");
  await page.getByRole("button", { name: "Send" }).click();
  await page.evaluate(data => window.chat.receive("chatMessage", data), { ...message, _id: "2", sender: me, text: "Yes" });
  await expect(log.getByText("You")).toBeVisible();
  await page.evaluate(() => window.previousAck(true));
  await expect(input).toHaveValue(" Yes ");
  await page.evaluate(() => window.chat.sendAck(true));
  await expect(input).toHaveValue("");
  expect(await page.locator(".chat-panel").evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
});

test("late history merges live messages once and household changes discard drafts and old data", async ({ page }) => {
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  await page.route("**/api/households/a/messages", async route => {
    await wait;
    await route.fulfill({ json: [message] });
  });
  const request = page.waitForRequest("**/api/households/a/messages");
  await openChat(page);
  await request;
  await page.evaluate(data => {
    window.chat.receive("chatMessage", data);
    window.chat.receive("chatMessage", { ...data, _id: "2", text: "Sure!" });
  }, message);
  release();
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();
  await expect(page.getByText(message.text)).toHaveCount(1);
  await expect(page.getByText("Sure!")).toBeVisible();
  await page.getByLabel("Message to Maple House").fill("Private draft");
  await page.getByRole("combobox", { name: "Household" }).selectOption("b");
  await expect(page.getByText("No messages yet")).toBeVisible();
  await page.evaluate(data => window.chat.receive("chatMessage", data), message);
  await expect(page.getByText(message.text)).toHaveCount(0);
  await expect(page.getByLabel("Message to Elm House")).toHaveValue("");
});

test("history failure allows retry and lost membership removes the chat", async ({ page }) => {
  await page.route("**/api/households/a/messages", route => route.fulfill({ status: 503, json: {} }), { times: 1 });
  await openChat(page);
  await expect(page.getByRole("alert")).toContainText("Could not load messages");
  await expect(page.getByText("No messages yet")).toHaveCount(0);
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.getByText("No messages yet")).toBeVisible();
  await page.route("**/api/households", route => route.fulfill({ json: [households[1]] }));
  await page.evaluate(data => window.chat.receive("chatMessage", data), message);
  await expect(page.getByText(message.text)).toBeVisible();
  await page.getByLabel("Message to Maple House").fill("Private draft");
  await page.evaluate(() => window.chat.receive("errorMessage", "Household not found"));
  await expect(page.getByRole("log", { name: "Elm House messages" })).toBeVisible();
  await expect(page.getByText(message.text)).toHaveCount(0);
  await expect(page.getByLabel("Message to Elm House")).toHaveValue("");
  await expect(page.getByRole("option", { name: "Maple House" })).toHaveCount(0);
});
