import { useState } from "react";
import { apiDelete } from "../api";
import Button from "./Button";
import Card from "./Card";
import MembershipDialog from "./MembershipDialog";
import StatusMessage from "./StatusMessage";

const pageSize = 5;

function memberName(member) {
  return member.displayName || member.email || "Household member";
}

export default function RoommatesSection({
  householdId, roommates, currentUserId, ownerId, isOwner, onHouseholdAccessError, onMembersChanged,
}) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const query = search.trim().toLowerCase();
  const matches = roommates.filter(member =>
    [member.displayName, member.email].some(value => value?.toLowerCase().includes(query)) || !query
  );
  const pages = Math.ceil(matches.length / pageSize);
  const current = Math.min(page, pages || 1);
  const visible = matches.slice((current - 1) * pageSize, current * pageSize);

  async function removeMember() {
    setPending(null);
    setBusy(true);
    setNotice(null);
    try {
      await apiDelete(`/households/${householdId}/members/${pending._id}`);
      await onMembersChanged();
      setNotice({ text: `${memberName(pending)} was removed from this household.` });
    } catch (err) {
      setNotice({ error: true, text: "Could not remove this member. Please try again." });
      if (err.response?.status === 403) onHouseholdAccessError();
      if (err.response?.status === 404) onMembersChanged();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card as="section" className="members-panel" aria-label="Household members">
      <h3>Household members ({roommates.length})</h3>
      <div className="members__actions">
        <input className="form-input" type="search" aria-label="Search members" value={search}
          placeholder="Search by name or email" onChange={event => {
            setSearch(event.target.value);
            setPage(1);
          }} />
        {search && <Button variant="secondary" onClick={() => { setSearch(""); setPage(1); }}>Clear</Button>}
      </div>
      {notice && <StatusMessage variant={notice.error ? "error" : "success"}>{notice.text}</StatusMessage>}
      {!visible.length && <p role="status">{query ? "No matching members." : "No members to display."}</p>}
      <ul className="members__list">
        {visible.map(member => {
          const name = memberName(member);
          const self = member._id === currentUserId;
          const owner = member._id === ownerId;
          return (
            <li key={member._id}>
              <span aria-hidden="true" className="members__avatar">
                {name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("").toUpperCase()}
              </span>
              <div className="members__person">
                <strong>{name}</strong>{self && " (you)"}
                {member.email && member.displayName && <small>{member.email}</small>}
              </div>
              {owner && <span className="members__badge">Owner</span>}
              {isOwner && !self && !owner && (
                <Button variant="danger" disabled={busy} aria-label={`Remove ${name}`}
                  onClick={() => setPending(member)}>Remove</Button>
              )}
            </li>
          );
        })}
      </ul>
      {pages > 1 && (
        <div className="members__actions">
          <Button variant="secondary" disabled={current === 1} onClick={() => setPage(current - 1)}>Previous</Button>
          <span role="status">Page {current} of {pages}</span>
          <Button variant="secondary" disabled={current === pages} onClick={() => setPage(current + 1)}>Next</Button>
        </div>
      )}
      {pending && (
        <MembershipDialog action="Remove member" onCancel={() => setPending(null)} onConfirm={removeMember}>
          {memberName(pending)} will lose access to this household. Their account and shared records will remain.
          If they know the invite code, rotate it to prevent them from rejoining.
        </MembershipDialog>
      )}
    </Card>
  );
}
