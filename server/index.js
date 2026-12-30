require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const http = require('http');
const { Server } = require('socket.io');
const rateLimit = require('express-rate-limit');

const admin = require('./firebaseAdmin');
const Roommate = require('./models/Roommate');
const { registerChatHandlers } = require('./sockets/chat');
const { createChatFeed, revokeChat } = require('./sockets/chatFeed');
const { isDevAuthBypassEnabled } = require('./utils/devAuth');

const { installRuntime, handleRequestError, createWriteLimiter } = require('./runtime');

const app = express();

app.set("trust proxy", 2); // Trust first two proxies (useful if behind a reverse proxy)

app.use(cors({
  origin: [
    'http://localhost:5173',
    'http://localhost:5174',
    'https://fairshare.takunda.cloud',
    'https://fareshare-20b22.firebaseapp.com'
  ],
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

const runtime = installRuntime(app, mongoose);

// Rate limiting middleware
// General API rate limit - 100 requests per 15 minutes per IP
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 100, // Limit each IP to 100 requests per windowMs
  message: 'Too many requests from this IP, please try again later.',
  standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
  legacyHeaders: false, // Disable the `X-RateLimit-*` headers
});

// Invite-code guessing protection - 10 join attempts per 15 minutes per IP
const joinLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many join attempts, please try again later.',
  standardHeaders: true,
  legacyHeaders: false,
});

// Routes
const householdsRouter = require('./routes/households');
const householdChoresRouter = require('./routes/householdChores');
const householdExpensesRouter = require('./routes/householdExpenses');
const roomatesRouter = require('./routes/roommates');
const householdEventsRouter = require('./routes/householdEvents');
const householdMessagesRouter = require('./routes/householdMessages');

const authMiddleware = require('./middleware/auth');

// Apply general rate limiting to all API routes
app.use('/api', apiLimiter);
app.use('/api', express.json({ limit: '100kb' }));

// Protect API routes with Firebase Auth
app.use('/api', authMiddleware, createWriteLimiter());

// Household and profile routes
app.use('/api/households/:householdId/chores', householdChoresRouter);
app.use('/api/households/:householdId/expenses', householdExpensesRouter);
app.use('/api/households/:householdId/events', householdEventsRouter);
app.use('/api/households/:householdId/messages', householdMessagesRouter);
app.use('/api/households/join', joinLimiter);
app.use('/api/households', householdsRouter);
app.use('/api/roommates', roomatesRouter);

app.use(handleRequestError);

// --- HTTP server + socket.io ---
const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    // Allow both common Vite ports
    origin: ['http://localhost:5173',
    'http://localhost:5174',
    'https://fairshare.takunda.cloud',
    'https://fareshare-20b22.firebaseapp.com'],
    methods: ['GET', 'POST'],
    credentials: true,
  },
});

app.locals.revokeChat = (householdId, userId) => revokeChat(io, householdId, userId);

// socket.io auth using Firebase token
io.use(async (socket, next) => {
  try {
    if (!runtime.connected()) return next(new Error('Service unavailable'));
    const token = socket.handshake.auth?.token;

    let decoded;

    // If dev bypass is enabled, synthesize a decoded token from DEV_* env vars
    if (isDevAuthBypassEnabled()) {
      decoded = {
        uid: process.env.DEV_FIREBASE_UID || 'dev-uid-1',
        email: process.env.DEV_EMAIL || 'dev@local',
        name: process.env.DEV_NAME || 'Dev User',
      };
    } else {
      if (!token) return next(new Error('No token'));
      decoded = await admin.auth().verifyIdToken(token);
    }

    const roommate = await Roommate.findOneAndUpdate(
      { firebaseUid: decoded.uid },
      {
        $setOnInsert: {
          firebaseUid: decoded.uid,
          email: decoded.email,
          displayName: decoded.name || decoded.email.split('@')[0],
        },
      },
      {
        new: true,
        upsert: true,
      }
    );

    socket.user = {
      roommateId: roommate._id,
      email: roommate.email,
      displayName: roommate.displayName,
    };

    next();
  } catch {
    next(new Error('Unauthorized'));
  }
});

const feed = createChatFeed(io);
io.on('connection', socket => registerChatHandlers(feed, socket));

let stopping = false;
async function stop() {
  if (stopping) return;
  stopping = true;
  feed.close();
  const deadline = setTimeout(() => {
    console.error('Shutdown deadline exceeded');
    process.exit(1);
  }, 25_000);
  deadline.unref();
  try {
    await runtime.shutdown(io);
    console.log('Server stopped');
  } catch {
    console.error('Server shutdown failed');
    process.exitCode = 1;
  }
}

process.on('SIGTERM', stop);
process.on('SIGINT', stop);

mongoose.connection.on('disconnected', () => {
  if (!stopping) console.warn('Database disconnected');
});
mongoose.connection.on('reconnected', () => console.log('Database reconnected'));
mongoose.connection.on('error', () => console.error('Database connection error'));

async function start() {
  if (!process.env.MONGO_URI) {
    console.error('MONGO_URI is required');
    process.exitCode = 1;
    return;
  }
  try {
    await mongoose.connect(process.env.MONGO_URI, { serverSelectionTimeoutMS: 10000 });
    if (stopping) return;
    server.on('error', () => {
      console.error('HTTP server error');
      process.exitCode = 1;
      stop();
    });
    server.listen(process.env.PORT || 5000, () => console.log('FairShare server listening'));
  } catch {
    if (stopping) return;
    console.error('Database startup failed');
    process.exitCode = 1;
    await stop();
  }
}

start();
