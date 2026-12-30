import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import { apiGet } from "../api";
import { auth } from "../firebase";
import HouseholdChat from "./HouseholdChat";

const local = ["localhost", "127.0.0.1"].includes(window.location.hostname);
const socketUrl = import.meta.env.VITE_SOCKET_URL || (local ? "http://localhost:5000" : window.location.origin);

function belongsTo(message, householdId) {
  return message?._id && (message.householdId ?? message.roomId) === householdId;
}

// FairShareApp keys this section by household so drafts and history reset together.
function ChatSection({ householdId, household, currentUserId, onHouseholdAccessError }) {
  const [messages, setMessages] = useState([]);
  const [status, setStatus] = useState("Connecting");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const socketRef = useRef(null);
  const pending = useRef(null);

  useEffect(() => {
    let active = true;
    let socket;
    let request = 0;

    function finishSend() {
      clearTimeout(pending.current.timer);
      pending.current = null;
      setSending(false);
    }

    function disconnected() {
      request++;
      setStatus("Disconnected");
      if (pending.current) {
        finishSend();
        setError("Delivery unconfirmed. Check the chat before sending again.");
      }
    }

    function denied() {
      active = false;
      socket.disconnect();
      setMessages([]);
      setDraft("");
      onHouseholdAccessError();
    }

    async function join() {
      const sequence = ++request;
      socket.emit("joinHousehold", householdId);
      setStatus("Loading messages");
      try {
        const { data } = await apiGet(`/households/${householdId}/messages`);
        if (!active || sequence !== request) return;
        if (!Array.isArray(data)) throw new Error("Invalid message history");
        // A broadcast can arrive while the history request is in flight.
        const history = data.filter(message => belongsTo(message, householdId));
        const seen = new Set(history.map(message => message._id));
        setMessages(current => [...history, ...current.filter(message => !seen.has(message._id))]);
        setStatus("Connected");
      } catch (err) {
        if (!active || sequence !== request) return;
        if ([403, 404].includes(err.response?.status)) return denied();
        socket.disconnect();
        setError("Could not load messages.");
      }
    }

    async function connect() {
      try {
        const token = await auth.currentUser?.getIdToken();
        if (!active) return;
        if (!token) throw new Error("Signed out");
        socket = io(socketUrl, { auth: { token }, reconnectionAttempts: 4 });
        socketRef.current = socket;
        socket.on("connect", join);
        socket.on("disconnect", disconnected);
        socket.on("connect_error", disconnected);
        socket.on("chatMessage", message => {
          if (!belongsTo(message, householdId)) return;
          setMessages(current => current.some(item => item._id === message._id) ? current : [...current, message]);
          // The server broadcasts successful sends without a separate acknowledgement.
          if (pending.current && message.sender?._id === currentUserId && message.text === pending.current.text) {
            finishSend();
            setDraft("");
          }
        });
        socket.on("errorMessage", reason => {
          if (reason === "Household not found") return denied();
          if (reason === "Failed to join household") {
            socket.disconnect();
            setError("Could not join the chat.");
          } else {
            if (pending.current) finishSend();
            setError("Message not sent. Try again.");
          }
        });
      } catch {
        if (active) disconnected();
      }
    }

    connect();
    return () => {
      active = false;
      socket?.removeAllListeners();
      socket?.disconnect();
      socketRef.current = null;
      clearTimeout(pending.current?.timer);
      pending.current = null;
    };
  }, [householdId, currentUserId, onHouseholdAccessError, attempt]);

  function send(event) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || pending.current || status !== "Connected" || !socketRef.current?.connected) return;
    setSending(true);
    setError("");
    const timer = setTimeout(() => {
      pending.current = null;
      setSending(false);
      setError("Delivery unconfirmed. Check the chat before sending again.");
    }, 12000);
    pending.current = { text, timer };
    socketRef.current.emit("sendMessage", { householdId, text });
  }

  function retry() {
    setStatus("Connecting");
    setError("");
    setAttempt(value => value + 1);
  }

  return (
    <HouseholdChat
      household={household}
      currentUserId={currentUserId}
      status={status}
      messages={messages}
      error={error}
      retry={retry}
      draft={draft}
      setDraft={setDraft}
      sending={sending}
      send={send}
    />
  );
}

export default ChatSection;
