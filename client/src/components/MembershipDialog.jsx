import { useEffect, useId, useRef } from "react";
import Button from "./Button";
import "../styles/members.css";

export default function MembershipDialog({ action, children, onCancel, onConfirm }) {
  const title = useId();
  const description = useId();
  const ref = useRef(null);

  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  return (
    <dialog className="membership-dialog" ref={ref} aria-labelledby={title}
      aria-describedby={description} onCancel={onCancel}>
      <h3 id={title}>{action}?</h3>
      <p id={description}>{children}</p>
      <div className="members__actions">
        <Button variant="secondary" onClick={onCancel}>Cancel</Button>
        <Button variant="danger" onClick={onConfirm}>{action}</Button>
      </div>
    </dialog>
  );
}
