import { useEffect, useRef, useState } from "react";
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from "../api";
import { describeBalance, formatMoney } from "../money";
import Button from "./Button";
import Card from "./Card";
import EmptyState from "./EmptyState";
import StatusMessage from "./StatusMessage";
import "../styles/expenses.css";

const pageSize = 5;
const blank = { description: "", amount: "", paidBy: "", splitBetween: [] };
const memberId = (member) => member?._id || member || "";
const memberName = (member) => member?.displayName || member?.email?.split("@")[0] || "Former member";

function sharePreview(amount, count) {
  if (!count || !Number.isFinite(amount) || amount <= 0) return "";
  const approximate = Math.round(amount * 100) % count !== 0;
  return `${approximate ? "About " : ""}${formatMoney(amount / count)} each`;
}

function ExpensesSection({ householdId, currentUserId, roommates = [], onHouseholdAccessError }) {
  const path = `/households/${householdId}/expenses`;
  const names = new Map(roommates.map(member => [member._id, memberName(member)]));
  const [data, setData] = useState(null);
  const [revision, setRevision] = useState(0);
  const [draft, setDraft] = useState(blank);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pending, setPending] = useState(null);
  const dialog = useRef(null);
  const descriptionInput = useRef(null);
  const mounted = useRef(false);

  useEffect(() => {
    let cancelled = false;
    mounted.current = true;
    async function load() {
      try {
        const [history, summary] = await Promise.all([apiGet(path), apiGet(path + "/balances/summary")]);
        if (cancelled) return;
        const balance = summary.data?.[0]?.balance;
        if (!Array.isArray(history.data) || !Number.isFinite(balance)) throw new Error("Incomplete expenses");
        setData({ expenses: history.data, balance });
      } catch (err) {
        if (cancelled) return;
        setData({ error: true });
        if ([403, 404].includes(err.response?.status)) onHouseholdAccessError?.();
      }
    }
    load();
    return () => {
      cancelled = true;
      mounted.current = false;
    };
  }, [path, revision, onHouseholdAccessError]);

  function refresh() {
    setData(null);
    setRevision((value) => value + 1);
  }

  async function mutate(action, message) {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      await action();
      if (!mounted.current) return;
      setDraft(blank);
      setSearch("");
      setPage(1);
      setNotice({ variant: "success", text: message });
      // Retry only the reads if the write succeeded but the summary is unavailable.
      refresh();
    } catch (err) {
      if (!mounted.current) return;
      setNotice({ variant: "error", text: err.response?.data?.error || "Could not save your changes. Please try again." });
      if (err.response?.status === 404) refresh();
      if (err.response?.status === 403) onHouseholdAccessError?.();
    } finally {
      setBusy(false);
    }
  }

  function save(event) {
    event.preventDefault();
    const description = draft.description.trim();
    const amount = Number(draft.amount);
    if (!description || !draft.paidBy || !draft.splitBetween.length ||
        !(amount > 0 && amount <= 1000000) || !/^\d*\.?\d{0,2}$/.test(draft.amount)) {
      setNotice({ variant: "error", text: "Enter a description, a positive amount with up to two decimals, a payer and a split." });
      return;
    }
    if (draft.splitBetween.length > 50 || draft.splitBetween.some(id => !names.has(id))) {
      setNotice({ variant: "error", text: "Choose up to 50 current household members for this split." });
      return;
    }
    const fields = { description, amount, paidBy: draft.paidBy, splitBetween: draft.splitBetween };
    if (draft.id) {
      mutate(() => apiPut(`${path}/${draft.id}`, fields), "Expense updated.");
    } else {
      mutate(() => apiPost(path, fields), "Expense added.");
    }
  }

  function edit(expense) {
    setNotice(null);
    setDraft({
      id: expense._id,
      description: expense.description,
      amount: String(expense.amount),
      paidBy: memberId(expense.paidBy),
      splitBetween: expense.splitBetween.map(memberId),
    });
    descriptionInput.current.focus();
  }

  function choosePayer(paidBy) {
    // Switching who paid should preserve the people sharing the bill.
    const participants = draft.splitBetween.filter(id => id !== draft.paidBy || names.has(id));
    setDraft({ ...draft, paidBy, splitBetween: [...new Set([paidBy, ...participants])] });
  }

  function confirmAction() {
    const { expense, action } = pending;
    dialog.current.close();
    const url = `${path}/${expense._id}`;
    if (action === "Delete") {
      mutate(() => apiDelete(url), "Expense deleted.");
    } else {
      const settled = !expense.settledAt;
      mutate(() => apiPatch(url + "/settlement", { settled }), settled ? "Expense settled." : "Expense reopened.");
    }
  }

  function ask(expense, action) {
    setPending({ expense, action });
    dialog.current.showModal();
  }

  const feedback = notice && <StatusMessage variant={notice.variant}>{notice.text}</StatusMessage>;
  if (!data) return <div role="status" className="loading">Loading expenses…</div>;
  if (data.error) return (
    <div className="expenses">
      {feedback}
      <StatusMessage variant="error">Could not load expenses and your balance.</StatusMessage>
      <Button onClick={refresh}>Retry</Button>
    </div>
  );

  const { expenses, balance } = data;
  const { text, tone } = describeBalance(balance);
  const nameOf = member => names.get(memberId(member)) || memberName(member);
  const total = expenses.reduce((sum, expense) => sum + expense.amount, 0);
  const query = search.trim().toLowerCase();
  const filtered = expenses.filter(expense =>
    [expense.description, nameOf(expense.paidBy), ...expense.splitBetween.map(nameOf)]
      .some(value => value.toLowerCase().includes(query))
  );
  const start = (page - 1) * pageSize;
  const pages = Math.ceil(filtered.length / pageSize);
  const remaining = roommates.filter(member => !draft.splitBetween.includes(member._id));
  const payerMissing = draft.paidBy && !names.has(draft.paidBy);

  return (
    <div className="expenses">
      <Card className="expenses__summary">
        <div>
          <h3>Your balance</h3>
          <strong data-tone={tone}>{text}</strong>
        </div>
        <div>
          <h3>Household spending · All time</h3>
          <strong>{formatMoney(total)}</strong>
        </div>
      </Card>

      <Card as="form" className="expenses__form" onSubmit={save} aria-label={draft.id ? "Edit expense" : "New expense"}>
        <label>Description
          <input className="form-input" required maxLength={100} ref={descriptionInput}
            placeholder="Groceries, rent, Wi-Fi…" value={draft.description} disabled={busy}
            onChange={e => setDraft({ ...draft, description: e.target.value })} />
        </label>
        <label>Amount (USD)
          <input className="form-input" type="number" inputMode="decimal" placeholder="0.00"
            min="0.01" step="0.01" max="1000000" required value={draft.amount} disabled={busy}
            onChange={e => setDraft({ ...draft, amount: e.target.value })} />
        </label>
        <label>Paid by
          <select className="form-select" required value={payerMissing ? "" : draft.paidBy} disabled={busy}
            onChange={e => choosePayer(e.target.value)}>
            <option value="" disabled>Choose payer</option>
            {roommates.map(member => <option key={member._id} value={member._id}>{memberName(member)}</option>)}
          </select>
        </label>
        <label>Add a member to the split
          <select className="form-select" value="" disabled={busy || !remaining.length || draft.splitBetween.length >= 50}
            onChange={e => setDraft({ ...draft, splitBetween: [...draft.splitBetween, e.target.value] })}>
            <option value="" disabled>{remaining.length ? "Choose member" : "Everyone included"}</option>
            {remaining.map(member => <option key={member._id} value={member._id}>{memberName(member)}</option>)}
          </select>
        </label>
        <div className="expenses__split">
          <div className="expenses__participants">
            {draft.splitBetween.length === 0 && <span>The payer is included in the split.</span>}
            {draft.splitBetween.map(id => id === draft.paidBy ? (
              <span key={id} className="expenses__payer">{nameOf(id)} · Payer</span>
            ) : (
              <button key={id} type="button" disabled={busy} aria-label={`Remove ${nameOf(id)} from split`}
                onClick={() => setDraft({ ...draft, splitBetween: draft.splitBetween.filter(value => value !== id) })}>
                {nameOf(id)} ×
              </button>
            ))}
            <output>{sharePreview(Number(draft.amount), draft.splitBetween.length)}</output>
          </div>
          <div className="expenses__buttons">
            {draft.id && <Button variant="secondary" disabled={busy} onClick={() => { setDraft(blank); setNotice(null); }}>Cancel</Button>}
            <Button type="submit" disabled={busy}>{draft.id ? "Save changes" : "Add expense"}</Button>
          </div>
        </div>
      </Card>
      {feedback}
      <Card as="section" className="expenses__history" aria-label="Expense history">
        <div className="expenses__toolbar">
          <h3>Expense history</h3>
          <input className="form-input" type="search" aria-label="Search expenses" placeholder="Search by expense or member"
            value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} />
        </div>
        {!expenses.length ? (
          <EmptyState title="No expenses yet" description="Add your first shared cost above." />
        ) : !filtered.length ? (
          <EmptyState title="No matching expenses" action={<Button variant="secondary" onClick={() => setSearch("")}>Clear search</Button>} />
        ) : (
          <ul>
            {filtered.slice(start, start + pageSize).map(expense => (
              <li key={expense._id}>
                <div className="expenses__details">
                  <strong>{expense.description}</strong>
                  <span className="expenses__state">{expense.settledAt ? "Settled" : "Open"}</span>
                  <p>Paid by {nameOf(expense.paidBy)}{expense.date && <> · <time dateTime={expense.date}>{new Date(expense.date).toLocaleDateString()}</time></>}</p>
                  <p>Split between {expense.splitBetween.map(nameOf).join(", ") || "No members"}</p>
                </div>
                <strong>{formatMoney(expense.amount)}</strong>
                <div className="expenses__buttons">
                  {memberId(expense.paidBy) === currentUserId && (
                    <Button variant="secondary" disabled={busy || Boolean(draft.id)}
                      onClick={() => ask(expense, expense.settledAt ? "Reopen" : "Mark settled")}>
                      {expense.settledAt ? "Reopen" : "Mark settled"}
                    </Button>
                  )}
                  {!expense.settledAt && (
                    <>
                      <Button variant="secondary" disabled={busy} onClick={() => edit(expense)}>Edit</Button>
                      <Button variant="danger" disabled={busy || Boolean(draft.id)} onClick={() => ask(expense, "Delete")}>Delete</Button>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        {pages > 1 && (
          <nav className="expenses__pages" aria-label="Expense pages">
            <Button variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button>
            <span aria-live="polite">Page {page} of {pages}</span>
            <Button variant="secondary" disabled={page === pages} onClick={() => setPage(page + 1)}>Next</Button>
          </nav>
        )}
      </Card>
      <dialog className="expenses__dialog" ref={dialog} aria-labelledby="expense-action" onClose={() => setPending(null)}>
        <h3 id="expense-action">{pending?.action} “{pending?.expense.description}”?</h3>
        <p>
          {pending?.action === "Delete" && "This permanently removes the expense and updates household balances."}
          {pending?.action === "Mark settled" && "Confirm everyone has reimbursed you in full. This updates balances without sending money."}
          {pending?.action === "Reopen" && "This includes the original split in household balances again."}
        </p>
        <div className="expenses__buttons">
          <Button variant="secondary" onClick={() => dialog.current.close()}>Cancel</Button>
          <Button variant={pending?.action === "Delete" ? "danger" : "primary"} onClick={confirmAction}>{pending?.action}</Button>
        </div>
      </dialog>
    </div>
  );
}

export default ExpensesSection;
