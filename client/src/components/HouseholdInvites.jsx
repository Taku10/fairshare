import { useState } from "react";
import { apiDelete, apiPost } from "../api";
import MembershipDialog from "./MembershipDialog";
import Button from "./Button";
import Card from "./Card";
import StatusMessage from "./StatusMessage";

function HouseholdInvites({ household, onChange, onAccessError }) {
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState("");
  const [notice, setNotice] = useState(null);
  const active = household.code && new Date(household.codeExpiresAt) > new Date();

  async function copy() {
    try {
      await navigator.clipboard.writeText(household.code);
      setNotice({ text: "Invitation code copied." });
    } catch {
      setNotice({ error: true, text: "Select the code and copy it manually." });
    }
  }

  async function update(revoke) {
    setPending("");
    const path = `/households/${household._id}/invite`;
    setBusy(true);
    setNotice(null);
    try {
      if (revoke) {
        await apiDelete(path);
        onChange(household._id, { code: null, codeExpiresAt: null });
      } else {
        const { data } = await apiPost(path);
        onChange(household._id, data);
      }
      setNotice({ text: revoke ? "Invitation revoked." : "New invitation code created." });
    } catch (err) {
      setNotice({ error: true, text: "Could not update the invitation. Please try again." });
      if ([403, 404].includes(err.response?.status)) onAccessError();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card as="section" className="household-actions members-panel" aria-label="Invite member">
      <h3>Invite a member</h3>
      {active ? (
        <p><code>{household.code}</code> · Expires {new Date(household.codeExpiresAt).toLocaleDateString()}</p>
      ) : <p>No active invitation code.</p>}
      <div className="members__actions">
        {active && <Button disabled={busy} onClick={copy}>Copy code</Button>}
        <Button variant={active ? "secondary" : "primary"} disabled={busy} onClick={() => active ? setPending("Rotate code") : update(false)}>
          {active ? "Rotate code" : "Create code"}
        </Button>
        {active && <Button variant="secondary" disabled={busy} onClick={() => setPending("Revoke code")}>Revoke code</Button>}
      </div>
      {pending && (
        <MembershipDialog action={pending} onCancel={() => setPending("")}
          onConfirm={() => update(pending === "Revoke code")}>
          The current invitation for {household.name} will immediately stop working. Existing members will keep access.
        </MembershipDialog>
      )}
      {notice && <StatusMessage variant={notice.error ? "error" : "success"}>{notice.text}</StatusMessage>}
    </Card>
  );
}

export default HouseholdInvites;
