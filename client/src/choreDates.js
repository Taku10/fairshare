// The API serializes a date input as midnight UTC. Preserve its calendar day
// even when the browser is west of UTC. Compare against the viewer's local day.
export function dateKey(value) {
  return value ? value.slice(0, 10) : "";
}

export function isOverdue(chore, today = new Date()) {
  if (chore.completed || !chore.dueDate) return false;
  const localDay = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()));
  return dateKey(chore.dueDate) < dateKey(localDay.toISOString());
}

export function formatDueDate(value) {
  return new Date(dateKey(value)).toLocaleDateString(undefined, {
    month: "short", day: "numeric", timeZone: "UTC",
  });
}
