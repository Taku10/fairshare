import { useEffect, useRef, useState } from "react";
import { apiDelete, apiGet, apiPost, apiPut } from "../api";
import { dateKey, formatDueDate, isOverdue } from "../choreDates";
import Button from "./Button";
import Card from "./Card";
import EmptyState from "./EmptyState";
import StatusMessage from "./StatusMessage";
import "../styles/chores.css";

const PAGE_SIZE = 5;
const emptyDraft = { title: "", assignedTo: "", dueDate: "", frequency: "once" };
const allChores = { search: "", status: "all", assignee: "all", mine: false };

function memberName(member) {
  return member?.displayName || member?.email?.split("@")[0] || "Household member";
}

function assigneeId(chore) {
  return chore.assignedTo?._id || chore.assignedTo || "";
}

function ChoresSection({ householdId, roommates = [], currentUserId, onHouseholdAccessError }) {
  const path = `/households/${householdId}/chores`;
  const [chores, setChores] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [retry, setRetry] = useState(0);
  const [draft, setDraft] = useState(emptyDraft);
  const [filters, setFilters] = useState(allChores);
  const [page, setPage] = useState(1);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const titleInput = useRef(null);
  const dialog = useRef(null);
  const active = useRef(false);

  useEffect(() => {
    let cancelled = false;
    active.current = true;
    async function load() {
      try {
        const { data } = await apiGet(path);
        if (!Array.isArray(data)) throw new Error("Expected a list of chores");
        if (!cancelled) setChores(data);
      } catch (err) {
        if (cancelled) return;
        setLoadError("Could not load chores. Check your connection and try again.");
        if ([403, 404].includes(err.response?.status)) onHouseholdAccessError?.();
      }
    }
    load();
    return () => {
      cancelled = true;
      active.current = false;
    };
  }, [path, retry, onHouseholdAccessError]);

  function filterBy(changes) {
    setFilters({ ...filters, ...changes });
    setPage(1);
  }

  function edit(chore) {
    setNotice(null);
    setDraft({
      id: chore._id,
      title: chore.title,
      assignedTo: assigneeId(chore),
      dueDate: dateKey(chore.dueDate),
      frequency: chore.frequency || "once",
    });
    titleInput.current.focus();
  }

  async function mutate(action, message) {
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      await action();
      setNotice({ variant: "success", message });
    } catch (err) {
      if (!active.current) return;
      const status = err.response?.status;
      if (status === 409) {
        setDraft(emptyDraft);
        setLoadError("This chore changed. Reload the list before trying again.");
      } else if (status === 403 || status === 404) {
        setLoadError("This chore or household is no longer available.");
        onHouseholdAccessError?.();
      } else {
        setNotice({
          variant: "error",
          message: err.response?.data?.error || "Could not save your changes. Please try again.",
        });
      }
    } finally {
      setBusy(false);
    }
  }

  async function update(id, fields) {
    const { data } = await apiPut(`${path}/${id}`, fields);
    setChores((items) => items.map((item) => item._id === id ? data : item));
  }

  function reschedule(chore) {
    mutate(async () => {
      const { data } = await apiPost(`${path}/${chore._id}/reschedule`, { expectedDueDate: chore.dueDate });
      setChores(items => items.map(item => item._id === data._id ? data : item));
    }, "Chore completed and moved to the next scheduled date.");
  }

  function save(event) {
    event.preventDefault();
    const title = draft.title.trim();
    if (!title) {
      setNotice({ variant: "error", message: "Enter a chore title." });
      titleInput.current.focus();
      return;
    }
    const fields = { title, assignedTo: draft.assignedTo || null, dueDate: draft.dueDate || null, frequency: draft.frequency };
    mutate(async () => {
      if (draft.id) {
        await update(draft.id, fields);
      } else {
        const { data } = await apiPost(path, fields);
        setChores((items) => [data, ...items]);
        filterBy(allChores);
      }
      setDraft(emptyDraft);
    }, draft.id ? "Chore updated." : "Chore added.");
  }

  function remove() {
    const id = pendingDelete._id;
    dialog.current.close();
    mutate(async () => {
      await apiDelete(`${path}/${id}`);
      setChores((items) => items.filter((item) => item._id !== id));
      if (draft.id === id) setDraft(emptyDraft);
    }, "Chore deleted.");
  }

  if (loadError) {
    return (
      <StatusMessage variant="error" className="chores__notice">
        {loadError}
        <Button variant="secondary" onClick={() => {
          setLoadError("");
          setChores(null);
          setRetry(retry + 1);
        }}>Retry</Button>
      </StatusMessage>
    );
  }
  if (!chores) return <p role="status" className="loading">Loading chores…</p>;

  const query = filters.search.trim().toLowerCase();
  const assignee = filters.mine ? currentUserId : filters.assignee;
  const filtered = chores.filter((chore) => {
    if (!chore.title.toLowerCase().includes(query)) return false;
    if (assignee !== "all" && assigneeId(chore) !== assignee) return false;
    if (filters.status === "overdue") return isOverdue(chore);
    if (filters.status === "completed") return chore.completed;
    if (filters.status === "open") return !chore.completed;
    return true;
  });
  const pages = Math.ceil(filtered.length / PAGE_SIZE);
  const currentPage = Math.min(page, pages || 1);
  const start = (currentPage - 1) * PAGE_SIZE;
  const memberOptions = roommates.map((member) => (
    <option key={member._id} value={member._id}>{memberName(member)}</option>
  ));

  return (
    <div className="chores">
      <Card as="form" className="chores__form" aria-label={draft.id ? "Edit chore" : "New chore"} onSubmit={save}>
        <label>
          Chore title
          <input ref={titleInput} id="chore-title" className="form-input" placeholder="Take out the recycling"
            required maxLength={100} disabled={busy} value={draft.title}
            onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
        </label>
        <label>
          Assigned to
          <select className="form-select" disabled={busy} value={draft.assignedTo}
            onChange={(e) => setDraft({ ...draft, assignedTo: e.target.value })}>
            <option value="">Unassigned</option>
            {memberOptions}
          </select>
        </label>
        <label>
          Due date
          <input type="date" required={draft.frequency !== "once"} className="form-input" value={draft.dueDate} disabled={busy}
            onChange={(e) => setDraft({ ...draft, dueDate: e.target.value })} />
        </label>
        <label>
          Frequency
          <select className="form-select" disabled={busy} value={draft.frequency}
            onChange={event => setDraft({ ...draft, frequency: event.target.value })}>
            <option value="once">Once</option>
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
          </select>
        </label>
        <div className="chores__actions">
          <Button type="submit" disabled={busy}>{draft.id ? "Save changes" : "Add chore"}</Button>
          {draft.id && <Button variant="secondary" disabled={busy} onClick={() => setDraft(emptyDraft)}>Cancel</Button>}
        </div>
      </Card>
      {notice && <StatusMessage variant={notice.variant} className="chores__notice">{notice.message}</StatusMessage>}
      <Card as="section" className="chores__panel" aria-label="Chore list">
        <div className="chores__toolbar">
          <div className="chores__scope" role="group" aria-label="Show chores">
            <Button variant="secondary" aria-pressed={!filters.mine}
              onClick={() => filterBy({ mine: false, assignee: "all" })}>Household</Button>
            <Button variant="secondary" aria-pressed={filters.mine} disabled={!currentUserId}
              onClick={() => filterBy({ mine: true, assignee: "all" })}>My chores</Button>
          </div>
          <span role="status">{filtered.length} {filtered.length === 1 ? "chore" : "chores"}</span>
        </div>
        <div className="chores__filters">
          <input type="search" className="form-input" aria-label="Search chores" placeholder="Search chores"
            value={filters.search} onChange={(e) => filterBy({ search: e.target.value })} />
          <select className="form-select" aria-label="Status" value={filters.status}
            onChange={(e) => filterBy({ status: e.target.value })}>
            <option value="all">All statuses</option>
            <option value="open">Open</option>
            <option value="overdue">Overdue</option>
            <option value="completed">Completed</option>
          </select>
          {!filters.mine && (
            <select className="form-select" aria-label="Filter by assignee" value={filters.assignee}
              onChange={(e) => filterBy({ assignee: e.target.value })}>
              <option value="all">All assignees</option>
              <option value="">Unassigned</option>
              {memberOptions}
            </select>
          )}
          <Button variant="secondary" onClick={() => filterBy(allChores)}>Clear filters</Button>
        </div>

        {!chores.length ? (
          <EmptyState title="No chores yet" description="Add a chore above to start sharing tasks." />
        ) : !filtered.length ? (
          <EmptyState title="No matching chores" description="Clear the filters to see all household chores." />
        ) : (
          <ul className="chores__list">
            {filtered.slice(start, start + PAGE_SIZE).map((chore) => {
              const status = chore.completed ? "Completed" : isOverdue(chore) ? "Overdue" : "Open";
              const repeats = chore.frequency === "daily" || chore.frequency === "weekly";
              const member = roommates.find((person) => person._id === assigneeId(chore)) || chore.assignedTo;
              return (
                <li key={chore._id}>
                  <div className="chores__details">
                    <strong>{chore.title}</strong>
                    <div className="chores__meta">
                      <span className="chores__badge" data-status={status}>{status}</span>
                      <span>{member ? memberName(member) : "Unassigned"}</span>
                      {repeats && <span>{chore.frequency === "daily" ? "Daily" : "Weekly"}</span>}
                      {chore.dueDate && <time dateTime={dateKey(chore.dueDate)}>Due {formatDueDate(chore.dueDate)}</time>}
                    </div>
                  </div>
                  <div className="chores__actions" role="group" aria-label={chore.title}>
                    {repeats && !chore.completed ? (
                      <Button variant="success" disabled={busy || draft.id === chore._id}
                        onClick={() => reschedule(chore)}>Done &amp; reschedule</Button>
                    ) : (
                      <Button variant={chore.completed ? "secondary" : "success"} disabled={busy}
                        onClick={() => mutate(() => update(chore._id, { completed: !chore.completed }),
                          chore.completed ? "Chore reopened." : "Chore completed.")}>
                        {chore.completed ? "Undo" : "Done"}
                      </Button>
                    )}
                    <Button variant="secondary" disabled={busy} onClick={() => edit(chore)}>Edit</Button>
                    <Button variant="danger" disabled={busy} onClick={() => {
                      setPendingDelete(chore);
                      dialog.current.showModal();
                    }}>Delete</Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {pages > 1 && (
          <nav aria-label="Chore pages" className="chores__pages">
            <Button variant="secondary" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</Button>
            <span aria-live="polite">Page {currentPage} of {pages}</span>
            <Button variant="secondary" disabled={currentPage === pages} onClick={() => setPage(currentPage + 1)}>Next</Button>
          </nav>
        )}
      </Card>
      <dialog className="chores__dialog" ref={dialog} aria-labelledby="delete-title" aria-describedby="delete-description"
        onClose={() => setPendingDelete(null)}>
        <h3 id="delete-title">Delete chore?</h3>
        <p id="delete-description">“{pendingDelete?.title}” will be permanently removed for everyone in this household.</p>
        <div className="chores__actions">
          <Button variant="secondary" onClick={() => dialog.current.close()}>Cancel</Button>
          <Button variant="danger" onClick={remove}>Delete</Button>
        </div>
      </dialog>
    </div>
  );
}

export default ChoresSection;
