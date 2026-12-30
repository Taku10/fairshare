const rateLimit = require('express-rate-limit');

// Per-member budget for state changes. Reads only count against the general limit.
function createWriteLimiter() {
  return rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 30,
    skip: req => ['GET', 'HEAD', 'OPTIONS'].includes(req.method),
    keyGenerator: req => String(req.user.roommateId),
    message: 'Too many requests, please slow down.',
    standardHeaders: true,
    legacyHeaders: false,
  });
}

// Health checks are intentionally outside /api and never include configuration.
function installRuntime(app, mongoose) {
  let draining = false;
  let ping;
  const connected = () => !draining && mongoose.connection.readyState === 1;

  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    });
    next();
  });

  app.get('/healthz', (req, res) => res.json({ status: 'ok' }));
  app.get('/readyz', async (req, res) => {
    if (connected()) {
      try {
        // Share concurrent checks and bound the driver's server-selection time.
        ping ??= mongoose.connection.db.command({ ping: 1 }, { timeoutMS: 1000 })
          .finally(() => { ping = undefined; });
        await ping;
        if (connected()) return res.json({ status: 'ready' });
      } catch {
        // Never return driver errors or MongoDB host names to probe callers.
      }
    }
    res.status(503).json({ status: 'unavailable' });
  });

  app.use('/api', (req, res, next) => {
    if (!connected()) return res.status(503).json({ error: 'Service unavailable' });
    next();
  });

  let closing;
  function shutdown(io) {
    if (closing) return closing;
    draining = true;
    // Socket.IO closes its own transports and then the underlying HTTP server.
    // Wait for the HTTP close callback before disconnecting the database.
    closing = new Promise((resolve, reject) => {
      io.close(error => {
        if (error && error.code !== 'ERR_SERVER_NOT_RUNNING') reject(error);
        else resolve();
      }).catch(reject);
    }).finally(() => mongoose.disconnect());
    return closing;
  }

  return { connected, shutdown };
}

function handleRequestError(err, req, res, next) {
  if (res.headersSent) return next(err);
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body too large' });
  }
  if (err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: 'Invalid request' });
  }
  console.error('Unexpected request failure');
  res.status(500).json({ error: 'Internal server error' });
}

module.exports = { installRuntime, handleRequestError, createWriteLimiter };
