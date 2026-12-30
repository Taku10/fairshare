import { useEffect, useRef, useState } from "react";
import { apiDelete, apiGet, apiPatch, apiPost, apiPut } from "../api";
import { dateKey } from "../choreDates";
import Button from "./Button";
import Card from "./Card";
import EmptyState from "./EmptyState";
import StatusMessage from "./StatusMessage";

const eventTypes = { other: "Other", party: "Party", guest: "Guest visit", maintenance: "Maintenance", bill: "Bill" };
const typeOptions = Object.entries(eventTypes).map(([id, label]) => <option key={id} value={id}>{label}</option>);
const money = new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" });

function memberName(member) {
  return member?.displayName || member?.email?.split("@")[0] || "Household member";
}

// All-day dates are stored at UTC midnight. Timed events use the viewer's local zone.
function dayKey(value, allDay = false) {
  if (!value) return "";
  if (allDay) return dateKey(value);
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function displayDate(value, allDay) {
  return new Date(value).toLocaleString(undefined, {
    dateStyle: "medium", ...(allDay ? { timeZone: "UTC" } : { timeStyle: "short" }),
  });
}

function onDay(event, day) {
  return dayKey(event.startDate, event.allDay) <= day && dayKey(event.endDate || event.startDate, event.allDay) >= day;
}

function Month({ selected, select, events, add }) {
  const date = new Date(selected + "T12:00");
  const year = date.getFullYear();
  const month = date.getMonth();
  const first = new Date(year, month, 1).getDay();
  const count = new Date(year, month + 1, 0).getDate();
  const today = dayKey(new Date());

  function navigate(offset) {
    select(dayKey(new Date(year, month + offset, 1)));
  }

  return (
    <div className="calendar__month">
      <div className="calendar__heading">
        <Button variant="secondary" aria-label="Previous month" onClick={() => navigate(-1)}>←</Button>
        <h3 aria-live="polite">{date.toLocaleString(undefined, { month: "long", year: "numeric" })}</h3>
        <Button variant="secondary" aria-label="Next month" onClick={() => navigate(1)}>→</Button>
      </div>
      <div className="calendar__grid">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(day => <span key={day}>{day}</span>)}
        {Array.from({ length: first }, (_, index) => <span key={index} />)}
        {Array.from({ length: count }, (_, index) => {
          const current = new Date(year, month, index + 1);
          const key = dayKey(current);
          const entries = events.filter(event => onDay(event, key));
          const label = current.toLocaleDateString(undefined, { dateStyle: "full" });
          return (
            <button type="button" key={key} aria-label={label + ", " + entries.length + " items"}
              aria-pressed={selected === key} aria-current={key === today ? "date" : undefined}
              onClick={() => selected === key ? add(key) : select(key)}>
              {index + 1}
              <span className="calendar__markers" aria-hidden="true">
                {entries.slice(0, 3).map(entry => <i key={entry._id} data-type={entry.eventType} title={entry.title} />)}
                {entries.length > 3 && "+"}
              </span>
            </button>
          );
        })}
      </div>
      <div className="calendar__row">
        <h3 aria-live="polite">{date.toLocaleDateString(undefined, { weekday: "short", month: "long", day: "numeric" })}</h3>
        <Button variant="secondary" onClick={() => select(today)}>Today</Button>
      </div>
    </div>
  );
}

function EventForm({ event, roommates, save, cancel, busy, error }) {
  const [allDay, setAllDay] = useState(Boolean(event.allDay));
  const [type, setType] = useState(event.eventType || "other");
  const [validation, setValidation] = useState("");
  const attendees = (event.attendees || []).map(person => person._id || person);

  function submit(e) {
    e.preventDefault();
    const values = new FormData(e.currentTarget);
    const title = values.get("title").trim();
    if (!title) return setValidation("Enter an event title.");
    function timestamp(day, time) {
      return new Date(allDay ? day : day + "T" + time).toISOString();
    }
    const startDate = timestamp(values.get("startDate"), values.get("startTime") || "00:00");
    const endDay = values.get("endDate") || (values.get("endTime") && values.get("startDate"));
    const endDate = endDay ? timestamp(endDay, values.get("endTime") || "23:59") : null;
    if (endDate && endDate < startDate) return setValidation("The end must be on or after the start.");
    setValidation("");
    save({
      title, startDate, endDate, allDay, eventType: type,
      description: values.get("description").trim(),
      location: values.get("location").trim(),
      attendees: values.getAll("attendees"),
      billAmount: values.get("billAmount") ? Number(values.get("billAmount")) : null,
    });
  }

  return (
    <form onSubmit={submit}>
      <h3 id="calendar-dialog-title">{event._id ? "Edit event" : "New event"}</h3>
      <div className="calendar__fields">
        <label>Title<input className="form-input" name="title" required maxLength={100} defaultValue={event.title} /></label>
        <label>Type<select className="form-select" value={type} onChange={e => setType(e.target.value)}>{typeOptions}</select></label>
      </div>
      {type === "bill" && (
        <label>Bill amount (USD)<input className="form-input" type="number" min="0" step="0.01"
          name="billAmount" defaultValue={event.billAmount} /></label>
      )}
      <label className="calendar__check">
        <input type="checkbox" checked={allDay} onChange={e => setAllDay(e.target.checked)} />All day
      </label>
      {["start", "end"].map(field => {
        const label = field === "start" ? "Start" : "End";
        const value = event[field + "Date"];
        return (
          <div key={field} className="calendar__fields">
            <label>{label} date
              <input className="form-input" type="date" name={field + "Date"} required={field === "start"}
                defaultValue={dayKey(value, event.allDay) || (field === "start" ? event.day : "")} />
            </label>
            {!allDay && <label>{label} time
              <input className="form-input" type="time" name={field + "Time"}
                defaultValue={value && !event.allDay ? new Date(value).toTimeString().slice(0, 5) : ""} />
            </label>}
          </div>
        );
      })}
      <label>Location<input className="form-input" name="location" maxLength={200} defaultValue={event.location} /></label>
      <label>Description<textarea className="form-textarea" name="description" rows={2} maxLength={1000} defaultValue={event.description} /></label>
      <fieldset>
        <legend>Attendees</legend>
        <div className="calendar__actions">
          {roommates.map(member => (
            <label key={member._id} className="calendar__check">
              <input type="checkbox" name="attendees" value={member._id} defaultChecked={attendees.includes(member._id)} />
              {memberName(member)}
            </label>
          ))}
        </div>
      </fieldset>
      {(validation || error) && <StatusMessage variant="error">{validation || error}</StatusMessage>}
      <div className="calendar__actions">
        <Button variant="secondary" disabled={busy} onClick={cancel}>Cancel</Button>
        <Button type="submit" loading={busy}>{event._id ? "Save changes" : "Add Event"}</Button>
      </div>
    </form>
  );
}

function EventRow({ event, edit, remove, pay, busy }) {
  const chore = event.eventType === "chore";
  const bill = event.eventType === "bill";
  return (
    <li className="calendar__row">
      <div className="calendar__info">
        <span className="calendar__type" data-type={event.eventType}>
          {chore ? "Chore deadline" : eventTypes[event.eventType]}
        </span>
        <h4>{event.title}</h4>
        <p>
          <time dateTime={event.startDate}>{displayDate(event.startDate, event.allDay)}</time>
          {event.endDate && <> – <time dateTime={event.endDate}>{displayDate(event.endDate, event.allDay)}</time></>}
          {event.allDay && !chore && " · All day"}
        </p>
        {event.location && <p>Location · {event.location}</p>}
        {event.description && <p>{event.description}</p>}
        {bill && <strong>{event.billAmount != null && money.format(event.billAmount) + " · "}{event.isPaid ? "Paid" : "Unpaid"}</strong>}
        {!!event.attendees?.length && <p>Attendees · {event.attendees.map(memberName).join(", ")}</p>}
        {event.createdBy && <p>Created by {memberName(event.createdBy)}</p>}
        {chore && <p>{event.assignedTo ? memberName(event.assignedTo) : "Unassigned"} · Manage in Chores</p>}
      </div>
      {!chore && (
        <div className="calendar__actions" role="group" aria-label={event.title}>
          {bill && !event.isPaid && <Button variant="success" disabled={busy} onClick={() => pay(event)}>Mark paid</Button>}
          <Button variant="secondary" disabled={busy} onClick={() => edit(event)}>Edit</Button>
          <Button variant="danger" disabled={busy} onClick={() => remove(event)}>Delete</Button>
        </div>
      )}
    </li>
  );
}

export default function CalendarSection({ householdId, roommates, onHouseholdAccessError }) {
  const path = `/households/${householdId}`;
  const [events, setEvents] = useState(null);
  const [deadlines, setDeadlines] = useState([]);
  const [attempt, setAttempt] = useState(0);
  const [view, setView] = useState("Upcoming");
  const [filter, setFilter] = useState("all");
  const [day, setDay] = useState(() => dayKey(new Date()));
  const [modal, setModal] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const dialog = useRef(null);
  const active = useRef(false);

  useEffect(() => {
    let stale = false;
    active.current = true;
    async function load() {
      try {
        const { data } = await apiGet(path + "/events");
        if (stale) return;
        if (!Array.isArray(data)) throw new Error("Invalid events");
        setEvents(data);
      } catch (err) {
        if (stale) return;
        setError("Could not load the calendar. Try again.");
        if ([403, 404].includes(err.response?.status)) onHouseholdAccessError?.();
      }
    }
    load();
    apiGet(path + "/chores").then(({ data }) => {
      if (!stale) setDeadlines(data.filter(item => item.dueDate && !item.completed).map(item => ({
        ...item, _id: "chore-" + item._id, eventType: "chore", startDate: item.dueDate, allDay: true,
      })));
    }).catch(err => {
      if (stale) return;
      setDeadlines(null);
      if ([403, 404].includes(err.response?.status)) onHouseholdAccessError?.();
    });
    return () => {
      stale = true;
      active.current = false;
    };
  }, [attempt, path, onHouseholdAccessError]);

  useEffect(() => {
    if (modal) dialog.current.showModal();
  }, [modal]);

  function open(event, deleting = false) {
    if (busy) return;
    setError("");
    setSuccess("");
    setModal({ event, deleting });
  }

  function close() {
    dialog.current.close();
    setModal(null);
    setError("");
  }

  async function change(action, event, payload) {
    if (busy) return;
    setBusy(true);
    setError("");
    setSuccess("");
    const url = path + "/events" + (event._id ? "/" + event._id : "");
    try {
      if (action === "delete") {
        await apiDelete(url);
        setEvents(items => items.filter(item => item._id !== event._id));
      } else {
        const { data } = action === "pay" ? await apiPatch(url + "/pay")
          : event._id ? await apiPut(url, payload) : await apiPost(url, payload);
        if (!active.current) return;
        setEvents(items => [...items.filter(item => item._id !== data._id), data]);
        if (action === "save") {
          setFilter("all");
          setDay(dayKey(data.startDate, data.allDay));
          if (view === "Upcoming" && !isUpcoming(data)) setView("All events");
        }
      }
      if (!active.current) return;
      if (modal) close();
      setSuccess({ delete: "Event deleted.", pay: "Bill marked paid.", save: "Event saved." }[action]);
    } catch (err) {
      if (!active.current) return;
      setError(err.response?.data?.error || "Could not save changes. Please try again.");
      if ([403, 404].includes(err.response?.status)) onHouseholdAccessError?.();
    } finally {
      setBusy(false);
    }
  }

  function retry() {
    setEvents(null);
    setError("");
    setAttempt(attempt + 1);
  }

  if (!events) {
    return error ? (
      <StatusMessage variant="error">{error}<Button variant="secondary" onClick={retry}>Retry</Button></StatusMessage>
    ) : <p className="loading" role="status">Loading calendar…</p>;
  }

  function isUpcoming(event) {
    const end = event.endDate || event.startDate;
    return event.allDay ? dateKey(end) >= dayKey(new Date()) : new Date(end) >= new Date();
  }

  const filtered = [...events, ...(deadlines || [])]
    .filter(event => filter === "all" || filter === event.eventType)
    .sort((a, b) => dayKey(a.startDate, a.allDay).localeCompare(dayKey(b.startDate, b.allDay))
      || new Date(a.startDate) - new Date(b.startDate));
  const visible = filtered.filter(event =>
    view === "Month" ? onDay(event, day) : view === "All events" || isUpcoming(event));
  const unpaid = events.filter(event => event.eventType === "bill" && !event.isPaid);
  const add = selected => open({ day: selected });
  const pay = event => change("pay", event);

  return (
    <div className="calendar">
      <Card as="section" aria-label="Household calendar">
        <div className="calendar__row">
          <div className="calendar__views" role="group" aria-label="Calendar view">
            {["Upcoming", "Month", "All events"].map(name => (
              <Button key={name} variant="secondary" aria-pressed={view === name} onClick={() => setView(name)}>{name}</Button>
            ))}
          </div>
          <div className="calendar__actions">
            <select className="form-select" aria-label="Filter by event type" value={filter} onChange={e => setFilter(e.target.value)}>
              <option value="all">All types</option>
              {typeOptions}
              <option value="chore">Chore deadlines</option>
            </select>
            <Button disabled={busy} onClick={() => add(view === "Month" ? day : dayKey(new Date()))}>Add Event</Button>
          </div>
        </div>
        {success && <StatusMessage variant="success">{success}</StatusMessage>}
        {error && !modal && <StatusMessage variant="error">{error}</StatusMessage>}
        {!deadlines && <StatusMessage variant="warning">Chore deadlines unavailable.
          <Button variant="secondary" disabled={busy} onClick={retry}>Retry</Button>
        </StatusMessage>}
        {unpaid.length > 0 && (
          <details className="calendar__bills">
            <summary>{unpaid.length} unpaid {unpaid.length === 1 ? "bill" : "bills"}</summary>
            {unpaid.map(bill => (
              <div className="calendar__row" key={bill._id}>
                <span>{bill.title} {bill.billAmount != null && money.format(bill.billAmount)} · Due {displayDate(bill.startDate, bill.allDay)}</span>
                <Button variant="success" disabled={busy} onClick={() => pay(bill)}>Mark paid</Button>
              </div>
            ))}
          </details>
        )}
        {view === "Month" && <Month selected={day} select={setDay} events={filtered} add={add} />}
        {visible.length ? (
          <ul className="calendar__list">
            {visible.map(event => <EventRow key={event._id} event={event} edit={open} remove={item => open(item, true)}
              pay={pay} busy={busy} />)}
          </ul>
        ) : (
          <EmptyState title={view === "Upcoming" ? "No upcoming events" : "No events found"}
            description={filter !== "all" ? "Try another event type." : "Use Add Event to plan something together."} />
        )}
      </Card>
      <dialog ref={dialog} className="calendar__dialog" aria-labelledby="calendar-dialog-title"
        onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
        {modal && (modal.deleting ? (
          <>
            <h3 id="calendar-dialog-title">Delete event?</h3>
            <p>“{modal.event.title}” will be permanently removed for everyone in this household.</p>
            {error && <StatusMessage variant="error">{error}</StatusMessage>}
            <div className="calendar__actions">
              <Button variant="secondary" disabled={busy} onClick={close}>Cancel</Button>
              <Button variant="danger" loading={busy} onClick={() => change("delete", modal.event)}>Delete</Button>
            </div>
          </>
        ) : (
          <EventForm event={modal.event} roommates={roommates} busy={busy} error={error}
            save={payload => change("save", modal.event, payload)} cancel={close} />
        ))}
      </dialog>
    </div>
  );
}
