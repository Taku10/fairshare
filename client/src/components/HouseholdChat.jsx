import { useEffect, useRef } from "react";
import Button from "./Button";
import StatusMessage from "./StatusMessage";

const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

function ChatMessage({ message, mine }) {
  const name = message.sender?.displayName?.trim() || "Household member";
  const initials = name.split(/\s+/).slice(0, 2).map(word => word[0]).join("").toUpperCase();
  const date = new Date(message.createdAt);
  return (
    <div className={mine ? "chat-row chat-row--mine" : "chat-row"}>
      <span className="chat-avatar" aria-hidden="true">{initials}</span>
      <div className="chat-bubble">
        <div className="chat-meta">
          <strong>{mine ? "You" : name}</strong>
          {Number.isFinite(date.getTime()) && <time dateTime={date.toISOString()}>{timestamp.format(date)}</time>}
        </div>
        <p>{message.text}</p>
        {message.relatedType === "chore" && <small>Linked to a chore</small>}
        {message.relatedType === "expense" && <small>Linked to an expense</small>}
      </div>
    </div>
  );
}

function HouseholdChat({ household, currentUserId, status, messages, error, retry, draft, setDraft, sending, send }) {
  const log = useRef(null);
  const follow = useRef(true);
  const connected = status === "Connected";

  useEffect(() => {
    const node = log.current;
    if (follow.current) node.scrollTop = node.scrollHeight;
  }, [messages]);

  return (
    <section className="chat-panel" aria-labelledby="chat-title">
      <header className="chat-header">
        <h2 id="chat-title">{household.name}</h2>
        <span role="status" className={connected ? "chat-online" : ""}>{status}</span>
        {status === "Disconnected" && <Button variant="secondary" onClick={retry}>Retry</Button>}
      </header>
      <div
        className="chat-log"
        ref={log}
        role="log"
        aria-label={`${household.name} messages`}
        tabIndex={0}
        onScroll={({ currentTarget: node }) => {
          follow.current = node.scrollHeight - node.clientHeight - node.scrollTop < 40;
        }}
      >
        {connected && !messages.length && (
          <div className="chat-empty">
            <strong>No messages yet</strong>
            <p>Say hello to your household.</p>
          </div>
        )}
        {messages.map(message => (
          <ChatMessage
            key={message._id}
            message={message}
            mine={Boolean(currentUserId) && message.sender?._id === currentUserId}
          />
        ))}
      </div>
      {error && <StatusMessage variant="error">{error}</StatusMessage>}
      <form className="chat-compose" onSubmit={event => {
        follow.current = true;
        send(event);
      }}>
        <label className="visually-hidden" htmlFor="chat-input">Message to {household.name}</label>
        <input
          id="chat-input"
          className="form-input"
          placeholder="Write a message"
          value={draft}
          maxLength={2000}
          enterKeyHint="send"
          readOnly={sending}
          onChange={event => setDraft(event.target.value)}
        />
        <Button type="submit" loading={sending} disabled={!connected || !currentUserId || !draft.trim()}>Send</Button>
      </form>
    </section>
  );
}

export default HouseholdChat;
