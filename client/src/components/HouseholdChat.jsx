import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { auth } from "../firebase";

const DEFAULT_API_BASE =
  typeof window !== "undefined" && (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
    ? "http://localhost:5000/api"
    : `${window.location.origin}/api`;

const API_BASE = import.meta.env.VITE_API_BASE || DEFAULT_API_BASE;
const DEFAULT_SOCKET_URL =
  typeof window !== "undefined" && (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
    ? "http://localhost:5000"
    : window.location.origin;
const SOCKET_URL = import.meta.env.VITE_SOCKET_URL || DEFAULT_SOCKET_URL;

function HouseholdChat({
  householdId,
  currentUser,
  initialMessages = [],
  household,
  onHouseholdAccessError,
}) {
  const [messages, setMessages] = useState(initialMessages);
  const [text, setText] = useState("");
  const [socketError, setSocketError] = useState("");
  const socketRef = useRef(null);
  const bottomRef = useRef(null);

  // Keep whatever the parent preloaded; ignore noisy deps to avoid loops
  useEffect(() => {
    const msgs = Array.isArray(initialMessages) ? initialMessages : [];
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setMessages(msgs);
  }, [householdId, initialMessages]);

  // Socket lifecycle per room
  useEffect(() => {
    let active = true;

    const setupSocket = async () => {
      const token = await auth.currentUser?.getIdToken();
      if (!active || !token) return; // user signed out mid-session
      const socket = io(SOCKET_URL, {
        auth: { token },
      });

      socketRef.current = socket;

      socket.on("connect", () => {
        console.log("Connected to socket");
        socket.emit("joinHousehold", householdId);
      });

      socket.on("chatMessage", (msg) => {
        if (!active) return;
        setMessages((prev) => [...prev, msg]);
      });

      socket.on("errorMessage", (msg) => {
        console.error("Socket error:", msg);
        setSocketError(msg);
        if (msg === "Household not found") {
          socket.disconnect();
          onHouseholdAccessError?.();
        }
      });
    };

    setupSocket();
    // TODO: add basic reconnect/backoff if socket drops

    return () => {
      active = false;
      if (socketRef.current) {
        socketRef.current.disconnect();
      }
    };
  }, [householdId, currentUser, onHouseholdAccessError]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  function handleSend(e) {
    e.preventDefault();
    if (!text.trim()) return;
    if (!socketRef.current) return; // socket not ready yet

    socketRef.current.emit("sendMessage", {
      householdId,
      text,
      // optional:
      // relatedType: "chore",
      // relatedId: someChoreId,
    });

    setText("");
  }

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      border: '1px solid var(--color-border)',
      borderRadius: 'var(--radius-xl)',
      background: 'var(--color-surface)',
      height: 480,
      overflow: 'hidden'
    }}>
      {socketError && (
        <div className="message message-error" role="alert" style={{ margin: "0.75rem" }}>
          {socketError === "Household not found"
            ? "You no longer have access to this household."
            : socketError}
        </div>
      )}
      <div style={{ padding: '0.75rem 1rem', borderBottom: '1px solid var(--color-border)', background: 'var(--color-surface)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: '1rem', color: 'var(--color-text)' }}>{household?.name || 'Household Chat'}</div>
            <div style={{ fontSize: '0.85rem', color: 'var(--color-text-muted)', marginTop: 2 }}>
              {household?.members?.length || 0} member{household?.members?.length === 1 ? '' : 's'} • {messages.length} message{messages.length === 1 ? '' : 's'}
            </div>
          </div>
          {Array.isArray(household?.members) && household.members.length > 0 && (
            <div style={{ display: 'flex', gap: '0.25rem', flexWrap: 'wrap' }}>
              {household.members.map((member) => {
                const name = member?.displayName || member?.email?.split('@')[0] || 'User';
                const initials = name.substring(0, 2).toUpperCase();
                const messageCount = Array.isArray(messages) ? messages.filter(m => m.sender?._id === member._id).length : 0;
                return (
                  <div
                    key={member._id}
                    title={`${name} (${messageCount} message${messageCount === 1 ? '' : 's'})`}
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: '50%',
                      background: messageCount > 0 ? 'var(--color-action-fill)' : 'var(--color-surface-muted)',
                      color: messageCount > 0 ? '#fff' : 'var(--color-text-muted)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '0.7rem',
                      fontWeight: 700,
                      border: '2px solid var(--color-surface)',
                      boxShadow: 'var(--shadow-card)'
                    }}
                  >
                    {initials}
                  </div>
                );
              })}
            </div>
          )}
        </div>
        
      </div>

      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: '0.75rem',
          background: 'var(--color-page)',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.5rem'
        }}
      >
        {Array.isArray(messages) && messages.map((m) => {
          const mine = m.sender?.email === currentUser.email;
          return (
            <div
              key={m._id}
              style={{
                display: 'flex',
                justifyContent: mine ? 'flex-end' : 'flex-start',
              }}
            >
              <div
                style={{
                  maxWidth: '70%',
                  background: mine ? 'var(--color-action-fill)' : 'var(--color-surface)',
                  color: mine ? '#fff' : 'var(--color-text)',
                  padding: '0.65rem 0.75rem',
                  borderRadius: mine ? '16px 16px 4px 16px' : '16px 16px 16px 4px',
                  boxShadow: '0 1px 4px rgba(0,0,0,0.08)',
                  border: mine ? '1px solid var(--color-action-fill)' : '1px solid var(--color-border)',
                  fontSize: '0.95rem',
                  lineHeight: 1.4,
                }}
              >
                <div style={{ fontSize: '0.78rem', fontWeight: 700, opacity: mine ? 0.9 : 0.7, marginBottom: 4 }}>
                  {m.sender?.displayName || m.sender?.email || 'Unknown'}
                  <span style={{ fontSize: '0.7rem', opacity: 0.7, marginLeft: 4 }}>
                    (ID: {m.sender?._id?.slice(-6) || 'N/A'})
                  </span>
                </div>
                <div>{m.text}</div>
                <div style={{ fontSize: '0.72rem', opacity: mine ? 0.75 : 0.6, marginTop: 4 }}>
                  Household: {(m.householdId || m.roomId)?.slice(-6) || householdId.slice(-6)}
                </div>
                {m.relatedType && (
                  <div style={{ fontSize: '0.78rem', opacity: mine ? 0.85 : 0.65, marginTop: 6 }}>
                    {m.relatedType === 'chore' && `Linked chore: ${m.relatedId}`}
                    {m.relatedType === 'expense' && `Linked expense: ${m.relatedId}`}
                  </div>
                )}
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      <form onSubmit={handleSend} style={{ display: 'flex', gap: '0.5rem', padding: '0.75rem', background: 'var(--color-surface)', borderTop: '1px solid var(--color-border)' }}>
        <input
          type="text"
          placeholder="Type a message..."
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="form-input"
          style={{ flex: 1, minWidth: 0 }}
        />
        <button type="submit" className="btn btn-primary">
          Send
        </button>
      </form>
    </div>
  );
}

export default HouseholdChat;
