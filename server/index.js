import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';

import authRoutes from './routes/authRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import folderRoutes from './routes/folderRoutes.js';
import noteRoutes from './routes/noteRoutes.js';
import publicRoutes from './routes/publicRoutes.js';
import communityRoutes from './routes/communityRoutes.js';
const app = express();
// Behind Vercel's proxy: req.ip must be the visitor's IP (used to de-duplicate note views).
app.set('trust proxy', 1);
const PORT = process.env.PORT || 5001;
const isVercel = process.env.VERCEL === '1';

// JWT_SECRET is required — the app used to silently fall back to a hardcoded
// public string, which would let anyone forge a valid token (including an
// admin one) if this env var was ever left unset in a real deployment.
const jwtSecretMissing = !process.env.JWT_SECRET;
if (jwtSecretMissing) {
  console.error('FATAL: JWT_SECRET environment variable is not set. Refusing to start insecurely.');
  if (!isVercel) process.exit(1);
}

// CORS: allow origins listed in CLIENT_ORIGIN (comma-separated) or any origin if unset (dev mode)
const rawOrigins = (process.env.CLIENT_ORIGIN || '').trim();
const allowedOrigins = rawOrigins
  ? rawOrigins.split(',').map((o) => o.trim()).filter(Boolean)
  : null; // null = allow any (local dev)

const corsOptions = {
  origin: allowedOrigins
    ? (origin, cb) => {
        // Allow requests with no origin (curl, mobile apps, same-origin SSR)
        if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
        cb(new Error(`CORS: origin ${origin} not allowed`));
      }
    : true,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  // Browsers reuse a preflight answer this long (Chrome caps it at 2h) instead of re-asking before each signed-in request.
  maxAge: 86400,
};

app.use(cors(corsOptions));

// Explicitly handle OPTIONS preflight for all routes so CORS headers are
// ALWAYS returned with 200 — critical for Vercel serverless where a crash
// during init would otherwise return 500 with no CORS headers.
app.options('*', cors(corsOptions));

app.use(express.json());

// Basic hardening for every API reply: no MIME sniffing, never shown inside a frame, no referrer leaks.
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

if (jwtSecretMissing) {
  // Only reachable on Vercel (non-Vercel already exited above). Respond with
  // a clear, consistent error instead of mounting routes that would sign/verify
  // JWTs with no real secret.
  app.use((req, res) => res.status(503).json({ message: 'Server misconfigured: JWT_SECRET is not set.' }));
} else {
  app.use('/api/auth', authRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/folders', folderRoutes);
  app.use('/api/notes', noteRoutes);
  app.use('/api/public', publicRoutes);
  app.use('/api/community-spaces', communityRoutes);
}
app.get('/api/health', (req, res) => res.json({ ok: true }));

// Errors thrown by middleware (Multer size/type limits, CORS, malformed JSON)
// otherwise reach Express's default handler, which replies with an HTML stack
// trace that the client cannot parse and that leaks server file paths.
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ message: 'File must be 10 MB or smaller' });
  }
  const status = err?.name === 'MulterError' ? 400 : (err?.status || err?.statusCode || 500);
  if (status >= 500) console.error('Unhandled error:', err);
  res.status(status).json({ message: status < 500 ? err.message : 'Internal server error' });
});

// Cache the mongoose connection promise so serverless cold starts reuse it
let mongoosePromise = null;

async function connectDB() {
  if (mongoose.connection.readyState >= 1) return;
  if (!mongoosePromise) {
    mongoosePromise = mongoose.connect(
      process.env.MONGODB_URI || 'mongodb://localhost:27017/notes-app'
    );
  }
  await mongoosePromise;
}

if (!isVercel) {
  connectDB()
    .then(() => {
      app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
    })
    .catch((err) => {
      console.error('MongoDB connection error:', err);
      process.exit(1);
    });
} else {
  // On Vercel: connect lazily per request so the export is ready immediately
  const originalHandler = app.handle.bind(app);
  app.handle = async (req, res, next) => {
    try {
      await connectDB();
    } catch (err) {
      console.error('MongoDB connection error:', err);
      // Don't crash — let CORS headers be sent, return DB error gracefully
      res.status(503).json({ message: 'Database temporarily unavailable' });
      return;
    }
    originalHandler(req, res, next);
  };
}

// Export for Vercel serverless
export default app;
