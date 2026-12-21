import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import path from 'path';
import { budgetRouter } from './routes/budget';
import { transactionRouter } from './routes/transactions';
import { uploadRouter } from './routes/upload';
import { reconciliationRouter } from './routes/reconciliation';
import { rulesRouter } from './routes/rules';
import { subscriptionRouter } from './routes/subscriptions';
import { brandsRouter } from './routes/brands';
import { insightsRouter } from './routes/insights';
import { akahuRouter } from './routes/akahu';
import { settingsRouter } from './routes/settings';
import { ensureAdminUser } from './routes/auth'
import { toNodeHandler } from 'better-auth/node'
import { auth } from './auth'
import rateLimit from 'express-rate-limit';
import { accountsRouter } from './routes/accounts';
import { goalsRouter } from './routes/goals';
import { assetsRouter } from './routes/assets';
import { payeesRouter } from './routes/payees';
import { recurringRouter } from './routes/recurring';
import { passkeysRouter } from './routes/passkeys';
import { setupPublicRouter, setupRouter, announceSetupCode } from './routes/setup';
import { requireAuth } from './middleware/auth';
import { startScheduler } from './scheduler';

const app = express();
const PORT = process.env.PORT || 3001;

app.set('trust proxy', 1);

app.use(cors({
  origin: true,
  credentials: true,
}));

app.use(cookieParser());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Rate-limit login attempts before handing off to Better Auth
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 10,
  standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many login attempts — try again in 15 minutes' },
})
app.use('/api/auth/sign-in/email', loginLimiter)
app.use('/api/setup/owner', loginLimiter)

// Accounts are only ever created by the first-run setup (with the setup code
// from the server log) or by a signed-in member — never by open sign-up.
app.all('/api/auth/sign-up/*', (_req, res) => {
  res.status(403).json({ error: 'Sign-up is disabled. Ask the household owner to add you.' })
})

// Better Auth handles all /api/auth/* — must be registered BEFORE requireAuth
// Express 4 wildcard syntax: '/api/auth/*' (not /*splat which is Express 5)
app.all('/api/auth/*', toNodeHandler(auth))

// Passkey routes — all handle their own auth internally; must be before requireAuth
// so authenticate-options and authenticate-verify are accessible without a session
app.use('/api/passkeys', passkeysRouter)

// First-run setup — status + owner creation are public, guarded by the setup code
app.use('/api/setup', setupPublicRouter)

// Health check — also public
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// All other API routes require a valid session
app.use('/api', requireAuth);

// API routes
app.use('/api/budget', budgetRouter);
app.use('/api/transactions', transactionRouter);
app.use('/api/upload', uploadRouter);
app.use('/api/reconciliation', reconciliationRouter);
app.use('/api/rules', rulesRouter);
app.use('/api/subscriptions', subscriptionRouter);
app.use('/api/brands', brandsRouter);
app.use('/api/insights', insightsRouter);
app.use('/api/akahu', akahuRouter);
app.use('/api/settings', settingsRouter);
app.use('/api/accounts', accountsRouter);
app.use('/api/goals', goalsRouter);
app.use('/api/assets', assetsRouter);
app.use('/api/payees', payeesRouter);
app.use('/api/recurring', recurringRouter);
app.use('/api/setup', setupRouter);

// Serve frontend in production
if (process.env.NODE_ENV === 'production') {
  const frontendPath = path.join(__dirname, '../../frontend/dist');
  app.use(express.static(frontendPath));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(frontendPath, 'index.html'));
  });
}

app.listen(Number(PORT), '0.0.0.0', () => {
  console.log(`🚀 Budget API running on http://0.0.0.0:${PORT}`);
  startScheduler().catch(err => console.error('[Scheduler] Failed to start:', err));
  ensureAdminUser()
    .catch(err => console.error('[Auth] Setup error:', err))
    .then(() => announceSetupCode())
    .catch(err => console.error('[Setup] Error:', err));
});

export default app;
