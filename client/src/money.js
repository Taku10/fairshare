const usd = new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" });

export function formatMoney(amount) {
  return usd.format(Math.abs(amount));
}

export function describeBalance(balance) {
  if (Math.abs(balance) < 0.005) return { text: "You are all settled up.", tone: "neutral" };
  return balance > 0
    ? { text: `You are owed ${formatMoney(balance)}`, tone: "positive" }
    : { text: `You owe ${formatMoney(balance)}`, tone: "negative" };
}
