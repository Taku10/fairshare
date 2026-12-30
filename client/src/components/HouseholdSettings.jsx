import { useState } from "react";
import { apiDelete, apiPost, apiPut } from "../api";
import Button from "./Button";
import Card from "./Card";
import MembershipDialog from "./MembershipDialog";
import StatusMessage from "./StatusMessage";

export default function HouseholdSettings({
  household, currentUserId, isOwner, onHouseholdAccessError, onHouseholdChanged,
}) {
  const [name, setName] = useState(household.name);
  const [recipient, setRecipient] = useState("");
  const [pending, setPending] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const path = `/households/${household._id}`;
  const candidates = (household.members || []).filter(member => member._id !== currentUserId);
  const nextOwner = candidates.find(member => member._id === recipient);

  async function update(request, result) {
    setPending("");
    setBusy(true);
    setNotice(null);
    try {
      await request();
      await onHouseholdChanged();
      setNotice({ text: result });
    } catch (err) {
      setNotice({ error: true, text: err.response?.data?.error || "Could not update the household. Please try again." });
      if ([403, 404].includes(err.response?.status)) onHouseholdAccessError();
    } finally {
      setBusy(false);
    }
  }

  if (!currentUserId) return <StatusMessage>Waiting for your profile to load.</StatusMessage>;

  return (
    <div className="members-settings" aria-busy={busy}>
      {notice && <StatusMessage variant={notice.error ? "error" : "success"}>{notice.text}</StatusMessage>}
      {isOwner ? (
        <>
          <Card as="section" className="members-panel">
            <h3>Household details</h3>
            <form className="members__actions" onSubmit={event => {
              event.preventDefault();
              const trimmed = name.trim();
              if (!trimmed || busy || trimmed === household.name) return;
              setName(trimmed);
              update(() => apiPut(path, { name: trimmed }), "Household renamed.");
            }}>
              <label>Household name
                <input className="form-input" value={name} maxLength={100} required disabled={busy}
                  onChange={event => setName(event.target.value)} />
              </label>
              <Button type="submit" disabled={busy || !name.trim() || name.trim() === household.name}>Save name</Button>
            </form>
            <p>Manage invitation codes and remove people in Members.</p>
          </Card>
          <Card as="section" className="members-panel">
            <h3>Ownership</h3>
            <p>Transfer ownership before leaving this household. You will stay as a member.</p>
            {candidates.length ? (
              <div className="members__actions">
                <label>New owner
                  <select className="form-select" value={nextOwner?._id || ""} disabled={busy}
                    onChange={event => setRecipient(event.target.value)}>
                    <option value="">Select a member</option>
                    {candidates.map(member => (
                      <option key={member._id} value={member._id}>
                        {member.displayName || member.email}
                        {member.displayName && member.email ? ` (${member.email})` : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <Button variant="secondary" disabled={busy || !nextOwner}
                  onClick={() => setPending("transfer")}>Transfer ownership</Button>
              </div>
            ) : <p>Invite another member before transferring ownership.</p>}
          </Card>
          <Card as="section" className="members-panel">
            <h3>Delete this household</h3>
            <p>Everyone will lose access. Deletion cannot be undone.</p>
            <Button variant="danger" disabled={busy} onClick={() => setPending("delete")}>Delete household</Button>
          </Card>
        </>
      ) : (
        <Card as="section" className="members-panel">
          <h3>{household.name}</h3>
          <p>Only the owner can change household details. To rejoin after leaving, you will need an invitation.</p>
          <Button variant="danger" disabled={busy} onClick={() => setPending("leave")}>Leave household</Button>
        </Card>
      )}
      {isOwner && pending === "transfer" && nextOwner && (
        <MembershipDialog action="Transfer ownership" onCancel={() => setPending("")}
          onConfirm={() => update(() => apiPost(`${path}/transfer`, { userId: nextOwner._id }), "Ownership transferred.")}>
          {nextOwner.displayName || nextOwner.email} {nextOwner.displayName && nextOwner.email && `(${nextOwner.email})`}
          {" "}will own {household.name}. They can manage members and delete the household. You will lose owner permissions and the current invitation code will expire.
        </MembershipDialog>
      )}
      {isOwner && pending === "delete" && (
        <MembershipDialog action="Delete household" onCancel={() => setPending("")}
          onConfirm={() => update(() => apiDelete(path), "Household deleted.")}>
          Deleting {household.name} permanently removes all memberships. Accounts stay intact.
          Chores, expenses, events and messages are retained in storage but inaccessible to members.
          This cannot be undone.
        </MembershipDialog>
      )}
      {!isOwner && pending === "leave" && (
        <MembershipDialog action="Leave household" onCancel={() => setPending("")}
          onConfirm={() => update(() => apiDelete(`${path}/members/${currentUserId}`), "You left the household.")}>
          You will lose access to {household.name}. Your account stays active and shared records remain in the household.
        </MembershipDialog>
      )}
    </div>
  );
}
