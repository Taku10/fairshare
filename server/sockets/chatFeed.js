const ChatMessage = require('../models/ChatMessage');
const Household = require('../models/Household');
const HouseholdMembership = require('../models/HouseholdMembership');

const DENIED = 'Household not found';
const WINDOW = 100;

async function recentIds(room) {
  const rows = await ChatMessage.find({ householdId: room }, '_id')
    .sort({ createdAt: -1, _id: -1 }).limit(WINDOW).lean();
  return rows.map(row => String(row._id));
}

function subscribers(io, room) {
  return Array.from(io.sockets.adapter.rooms.get(room) || [], id => io.sockets.sockets.get(id))
    .filter(Boolean);
}

function evict(socket, room) {
  socket.leave(room);
  socket.emit('errorMessage', DENIED);
}

function revokeChat(io, householdId, userId) {
  const room = String(householdId);
  for (const socket of subscribers(io, room)) {
    if (!userId || String(socket.user.roommateId) === String(userId).toLowerCase()) evict(socket, room);
  }
}

// The persisted messages are shared by every replica, including HTTP writers.
// Compare overlapping ID sets so concurrent inserts with equal or slightly
// out-of-order timestamps are visible without broadcasting the history again.
function createChatFeed(io) {
  const rooms = new Map();
  let closed = false;

  async function join(socket, room) {
    let state = rooms.get(room);
    if (!state) {
      state = { baseline: recentIds(room), busy: false };
      rooms.set(room, state);
    }
    try {
      state.seen ??= new Set(await state.baseline);
      if (!closed && socket.connected) socket.join(room);
    } catch (error) {
      if (rooms.get(room) === state) rooms.delete(room);
      throw error;
    }
  }

  async function poll(room, state) {
    if (state.busy || !state.seen || closed) return;
    if (!io.sockets.adapter.rooms.has(room)) {
      rooms.delete(room);
      return;
    }
    state.busy = true;
    try {
      const ids = await recentIds(room);
      const fresh = ids.filter(id => !state.seen.has(id));
      const gap = fresh.length === WINDOW;
      const messages = fresh.length && !gap
        ? await ChatMessage.find({ householdId: room, _id: { $in: fresh } })
          .sort({ createdAt: 1, _id: 1 }).populate('sender', 'displayName profilePicture').lean()
        : [];

      // Check access after loading the batch. Local room membership alone
      // cannot authorize delivery when another replica removes a member.
      const sockets = subscribers(io, room);
      const [household, members] = await Promise.all([
        Household.exists({ _id: room }),
        HouseholdMembership.find({
          householdId: room, status: 'active',
          userId: { $in: sockets.map(socket => socket.user.roommateId) },
        }, 'userId').lean(),
      ]);
      if (closed) return;
      const allowed = new Set(members.map(member => String(member.userId)));
      for (const socket of sockets) {
        if (!socket.connected || !socket.rooms.has(room)) continue;
        if (!household || !allowed.has(String(socket.user.roommateId))) {
          evict(socket, room);
        } else if (gap) {
          // Transport loss triggers a fresh join and full history reload.
          socket.conn.close();
        } else {
          for (const message of messages) socket.emit('chatMessage', message);
        }
      }
      state.seen = new Set(ids);
    } finally {
      state.busy = false;
    }
  }

  function tick() {
    return Promise.all(Array.from(rooms, ([room, state]) => poll(room, state).catch(() => {
      // Keep the old cursor and retry. Never fall back to unverified delivery.
      if (!closed) console.warn('Chat refresh failed');
    })));
  }

  const timer = setInterval(tick, 1000);
  timer.unref();
  function close() {
    closed = true;
    clearInterval(timer);
    rooms.clear();
  }
  return { join, tick, close };
}

module.exports = { createChatFeed, revokeChat, DENIED };
