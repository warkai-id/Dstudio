/**
 * Dramasaku Studio Core Store (node:sqlite, WAL + synchronous=FULL, mode 0600).
 * Foundation for:
 *  - Multi-session Admin (3-5 teammates on 1 Admin account) + dormant multi-user accounts (DRAMASAKU_MULTI_USER)
 *  - Per-IP & per-identifier login rate-limiting (never globally locks out teammates)
 *  - Stable server-owned public model aliases (never derived from array index)
 *  - Persistent dynamic quotes bound to (ownerId, studio, requestHash, rateVersion, amountIdr, expiresAt)
 *  - Persistent DB-level idempotency_keys for BOTH Video and Image (anti-double generate across tabs/reloads/restarts)
 *  - Per-owner drafts for Video and Image
 */
import { DatabaseSync } from 'node:sqlite';
import { closeSync, mkdirSync, openSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const fail = (code, status = 422) => Object.assign(new Error(code), { code, status });
const sha256 = (value) => createHash('sha256').update(String(value)).digest('hex');

export const IDEMPOTENCY_KEY_RE = /^[a-zA-Z0-9_-]{16,80}$/;
export const QUOTE_ID_RE = /^[a-f0-9]{24}$/;
export const DEFAULT_QUOTE_TTL_MS = 5 * 60 * 1000;
export const DEFAULT_SESSION_TTL_MS = 12 * 60 * 60 * 1000;

const CANONICAL_VIDEO_ALIASES = [
 ['888api', 'HappyWan-720p', 'saku-motion', 'Saku Motion', 1],
 ['888api', 'seedance2.5-720p-jm', 'saku-cinema', 'Saku Cinema', 2],
 ['888api', 'C3-seedance25-720-full', 'saku-cinema-pro', 'Saku Cinema Pro', 3],
 ['888api', 'QD-B-Kling4.5', 'saku-frame-pro', 'Saku Frame Pro', 4],
 ['888api', 'QK-MAGI2', 'saku-magi-pro', 'Saku Magi Pro', 5],
 ['hubmodel', 'Seedance2.5 · 720P（全参考）', 'saku-route-3', 'Saku Director', 6],
 ['hubmodel', 'seedance2.5-S（全参考）', 'saku-studio-s', 'Saku Studio S', 7],
 ['hubmodel', 'seedance-2.5-HT（满血·官链）', 'saku-ht-25', 'Saku Lite', 8],
];

const CANONICAL_IMAGE_ALIASES = [
 'gpt-image-2.6-flare',
 'gpt-image-2-4k',
 'gpt-image-2.6-flare-4k',
 'seedream-5.0-pro',
 'gpt-image-2',
 'gpt-image-2.6',
 'midjourney-v8.2-fast',
 'midjourney-v8.2-turbo',
 'image2.5-fast',
 'gpt-image-2.6-4k',
 'image2.6-pro',
 'seedream-5.5-pixel',
 'gpt-image-2.5-flare-4k',
 'gpt-image-2.6-sunburst-4k',
 'gpt-image-2.5-sunburst-4k',
 'gpt-image-2.5-sunburst-native-4k',
 'gemini-3.1-flash-image-preview',
 'gpt-image-2-1k',
 'image2.5-pro',
 'gemini-3-pro-image-preview',
 'gpt-image-2.5-4k',
 'gpt-image-2.5-sunburst',
 'gpt-image-2.6-sunburst',
 'gpt-image-2.5-flare',
];

export function validUserPassword(value) {
 return typeof value === 'string' && [...value].length >= 8 && value.length <= 256
  && /\p{L}/u.test(value) && /\p{N}/u.test(value);
}

function cleanUsername(raw) {
 const value = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
 if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(value)) throw fail('USERNAME_INVALID', 422);
 return value;
}

function cleanEmail(raw) {
 if (raw === undefined || raw === null || String(raw).trim() === '') return null;
 const value = String(raw).trim().toLowerCase();
 if (value.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw fail('EMAIL_INVALID', 422);
 return value;
}

function cleanDisplayName(raw, fallback) {
 const value = typeof raw === 'string' ? raw.trim().replace(/[\x00-\x1f\x7f]/g, '').slice(0, 60) : '';
 return value || fallback;
}

export function openStudioCore({ file, clock = () => Date.now() } = {}) {
 if (typeof file !== 'string' || !file.trim()) throw fail('STUDIO_CORE_FILE_REQUIRED', 500);
 const filename = resolve(file);
 mkdirSync(dirname(filename), { recursive: true, mode: 0o700 });
 closeSync(openSync(filename, 'a', 0o600));

 const db = new DatabaseSync(filename);
 db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = FULL;
  PRAGMA busy_timeout = 3000;

  CREATE TABLE IF NOT EXISTS users (
   id TEXT PRIMARY KEY,
   username TEXT NOT NULL UNIQUE COLLATE NOCASE,
   email TEXT UNIQUE COLLATE NOCASE,
   display_name TEXT NOT NULL,
   password_salt TEXT NOT NULL,
   password_hash TEXT NOT NULL,
   role TEXT NOT NULL DEFAULT 'user',
   status TEXT NOT NULL DEFAULT 'active',
   created_at TEXT NOT NULL,
   updated_at TEXT NOT NULL,
   disabled_at TEXT
  );

  CREATE TABLE IF NOT EXISTS sessions (
   sid_hash TEXT PRIMARY KEY,
   user_id TEXT NOT NULL,
   role TEXT NOT NULL,
   csrf TEXT NOT NULL,
   expires_at INTEGER NOT NULL,
   revoked_at INTEGER,
   created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);

  CREATE TABLE IF NOT EXISTS login_attempts (
   bucket_key TEXT PRIMARY KEY,
   fail_count INTEGER NOT NULL,
   locked_until INTEGER NOT NULL,
   updated_at INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS public_model_registry (
   public_id TEXT PRIMARY KEY,
   studio TEXT NOT NULL,
   provider TEXT NOT NULL,
   technical_model_id TEXT NOT NULL,
   public_label TEXT NOT NULL,
   sort_order INTEGER NOT NULL,
   created_at TEXT NOT NULL,
   UNIQUE(studio, provider, technical_model_id)
  );

  CREATE TABLE IF NOT EXISTS quotes (
   quote_id TEXT PRIMARY KEY,
   owner_id TEXT NOT NULL,
   studio TEXT NOT NULL,
   public_model_id TEXT,
   provider TEXT NOT NULL,
   technical_model_id TEXT NOT NULL,
   request_hash TEXT NOT NULL,
   rate_version TEXT NOT NULL,
   amount_idr INTEGER NOT NULL,
   cost_micros INTEGER NOT NULL,
   expires_at INTEGER NOT NULL,
   status TEXT NOT NULL DEFAULT 'open',
   created_at TEXT NOT NULL,
   consumed_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_quotes_owner_studio ON quotes(owner_id, studio, status);

  CREATE TABLE IF NOT EXISTS idempotency_keys (
   owner_id TEXT NOT NULL,
   studio TEXT NOT NULL,
   idempotency_key TEXT NOT NULL,
   quote_id TEXT,
   payload_hash TEXT NOT NULL,
   job_id TEXT,
   status TEXT NOT NULL DEFAULT 'pending',
   created_at TEXT NOT NULL,
   updated_at TEXT NOT NULL,
   PRIMARY KEY (owner_id, studio, idempotency_key)
  );

  CREATE TABLE IF NOT EXISTS user_drafts (
   id TEXT PRIMARY KEY,
   owner_id TEXT NOT NULL,
   studio TEXT NOT NULL,
   title TEXT NOT NULL,
   model_id TEXT NOT NULL,
   config_json TEXT NOT NULL,
   created_at TEXT NOT NULL,
   updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_user_drafts_owner ON user_drafts(owner_id, updated_at DESC);
 `);

 const seedNow = new Date(clock()).toISOString();
 const insertModel = db.prepare(`
  INSERT OR IGNORE INTO public_model_registry(public_id, studio, provider, technical_model_id, public_label, sort_order, created_at)
  VALUES(?, ?, ?, ?, ?, ?, ?)
 `);
 db.exec('BEGIN IMMEDIATE');
 try {
  for (const [provider, techId, publicId, publicLabel, sortOrder] of CANONICAL_VIDEO_ALIASES) {
   insertModel.run(publicId, 'video', provider, techId, publicLabel, sortOrder, seedNow);
  }
  CANONICAL_IMAGE_ALIASES.forEach((techId, index) => {
   const num = String(index + 1).padStart(2, '0');
   insertModel.run(`saku-visual-${num}`, 'image', 'image_private', techId, `Saku Visual ${num}`, index + 1, seedNow);
  });
  db.exec('COMMIT');
 } catch (e) {
  db.exec('ROLLBACK');
  throw e;
 }

 const pubUser = (row) => row ? ({
  id: row.id,
  username: row.username,
  email: row.email || null,
  displayName: row.display_name,
  role: row.role,
  status: row.status,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  disabledAt: row.disabled_at || null,
 }) : null;

 return Object.freeze({
  // --- Users (multi-user foundation, dormant when DRAMASAKU_MULTI_USER=0) ---
  async createUser({ username, email = null, displayName = '', password } = {}) {
   const u = cleanUsername(username);
   const em = cleanEmail(email);
   if (!validUserPassword(password)) throw fail('USER_PASSWORD_POLICY', 422);
   const id = randomBytes(12).toString('hex');
   const salt = randomBytes(16);
   const hash = await derive(password, salt, 64);
   const nowIso = new Date(clock()).toISOString();
   try {
    db.prepare(`
     INSERT INTO users(id, username, email, display_name, password_salt, password_hash, role, status, created_at, updated_at)
     VALUES(?, ?, ?, ?, ?, ?, 'user', 'active', ?, ?)
    `).run(id, u, em, cleanDisplayName(displayName, u), salt.toString('hex'), hash.toString('hex'), nowIso, nowIso);
   } catch (e) {
    if (String(e?.message || '').includes('UNIQUE')) throw fail('USER_ALREADY_EXISTS', 409);
    throw e;
   }
   return pubUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id));
  },

  listUsers() {
   return db.prepare('SELECT * FROM users ORDER BY created_at DESC').all().map(pubUser);
  },

  getUser(id) {
   if (typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id)) return null;
   return pubUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id));
  },

  async verifyUserCredentials(identifier, password) {
   if (typeof identifier !== 'string' || typeof password !== 'string' || password.length > 256) return null;
   const needle = identifier.trim().toLowerCase();
   if (!needle || needle.length > 120) return null;
   const row = db.prepare('SELECT * FROM users WHERE lower(username) = ? OR lower(email) = ? LIMIT 1').get(needle, needle);
   if (!row || row.status !== 'active') return null;
   const actual = await derive(password, Buffer.from(row.password_salt, 'hex'), 64);
   if (!timingSafeEqual(actual, Buffer.from(row.password_hash, 'hex'))) return null;
   return pubUser(row);
  },

  updateUser(id, { displayName, email, status } = {}) {
   const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
   if (!existing) throw fail('USER_NOT_FOUND', 404);
   const nextStatus = status !== undefined ? (['active', 'disabled'].includes(status) ? status : (() => { throw fail('USER_STATUS_INVALID', 422); })()) : existing.status;
   const nextEmail = email !== undefined ? cleanEmail(email) : existing.email;
   const nextDisplay = displayName !== undefined ? cleanDisplayName(displayName, existing.username) : existing.display_name;
   const nowIso = new Date(clock()).toISOString();
   const disabledAt = nextStatus === 'disabled' ? (existing.disabled_at || nowIso) : null;
   try {
    db.prepare('UPDATE users SET display_name = ?, email = ?, status = ?, updated_at = ?, disabled_at = ? WHERE id = ?')
     .run(nextDisplay, nextEmail, nextStatus, nowIso, disabledAt, id);
   } catch (e) {
    if (String(e?.message || '').includes('UNIQUE')) throw fail('USER_ALREADY_EXISTS', 409);
    throw e;
   }
   if (nextStatus === 'disabled') {
    db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(clock(), id);
   }
   return pubUser(db.prepare('SELECT * FROM users WHERE id = ?').get(id));
  },

  async setUserPassword(id, newPassword) {
   const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
   if (!existing) throw fail('USER_NOT_FOUND', 404);
   if (!validUserPassword(newPassword)) throw fail('USER_PASSWORD_POLICY', 422);
   const salt = randomBytes(16);
   const hash = await derive(newPassword, salt, 64);
   const nowMs = clock();
   db.prepare('UPDATE users SET password_salt = ?, password_hash = ?, updated_at = ? WHERE id = ?')
    .run(salt.toString('hex'), hash.toString('hex'), new Date(nowMs).toISOString(), id);
   db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(nowMs, id);
   return true;
  },

  // --- Sessions (supports 3-5 simultaneous Admin sessions + individual Users + instant revocation) ---
  createSession({ userId, role, ttlMs = DEFAULT_SESSION_TTL_MS } = {}) {
   const sid = randomBytes(32).toString('hex');
   const csrf = randomBytes(24).toString('hex');
   const nowMs = clock();
   const expiresAt = nowMs + ttlMs;
   db.prepare('INSERT INTO sessions(sid_hash, user_id, role, csrf, expires_at, revoked_at, created_at) VALUES(?, ?, ?, ?, ?, NULL, ?)')
    .run(sha256(sid), userId, role, csrf, expiresAt, nowMs);
   return { sid, userId, role, csrf, expiresAt };
  },

  getSession(sid) {
   if (typeof sid !== 'string' || !/^[a-f0-9]{64}$/.test(sid)) return null;
   const row = db.prepare('SELECT * FROM sessions WHERE sid_hash = ?').get(sha256(sid));
   if (!row || row.revoked_at !== null) return null;
   if (row.expires_at < clock()) {
    db.prepare('DELETE FROM sessions WHERE sid_hash = ?').run(row.sid_hash);
    return null;
   }
   if (row.role === 'user') {
    const user = db.prepare('SELECT id, username, display_name, status FROM users WHERE id = ?').get(row.user_id);
    if (!user || user.status !== 'active') return null;
    return { userId: user.id, username: user.username, displayName: user.display_name, role: 'user', csrf: row.csrf, expires: row.expires_at };
   }
   return { userId: row.user_id, username: row.role === 'admin' ? 'admin' : 'member', displayName: row.role === 'admin' ? 'Admin Studio' : 'Tim Studio', role: row.role, csrf: row.csrf, expires: row.expires_at };
  },

  revokeSession(sid) {
   if (typeof sid !== 'string' || !/^[a-f0-9]{64}$/.test(sid)) return;
   db.prepare('UPDATE sessions SET revoked_at = ? WHERE sid_hash = ?').run(clock(), sha256(sid));
  },

  revokeUserSessions(userId) {
   db.prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(clock(), userId);
  },

  revokeAllSessions() {
   db.prepare('UPDATE sessions SET revoked_at = ? WHERE revoked_at IS NULL').run(clock());
  },

  // --- Per-bucket login rate limiting (scoped per IP/identifier) ---
  checkLoginRateLimit(bucketKey, nowMs = clock()) {
   const row = db.prepare('SELECT fail_count, locked_until FROM login_attempts WHERE bucket_key = ?').get(String(bucketKey));
   if (!row) return { limited: false, retryAfterMs: 0 };
   if (row.fail_count >= 5 && row.locked_until > nowMs) {
    return { limited: true, retryAfterMs: row.locked_until - nowMs };
   }
   return { limited: false, retryAfterMs: 0 };
  },

  recordLoginFailure(bucketKey, { maxAttempts = 5, lockMs = 5 * 60 * 1000, nowMs = clock() } = {}) {
   const key = String(bucketKey);
   const existing = db.prepare('SELECT fail_count, locked_until FROM login_attempts WHERE bucket_key = ?').get(key);
   const count = existing && existing.locked_until > nowMs - lockMs ? existing.fail_count + 1 : 1;
   const lockedUntil = count >= maxAttempts ? nowMs + lockMs : nowMs;
   db.prepare(`
    INSERT INTO login_attempts(bucket_key, fail_count, locked_until, updated_at)
    VALUES(?, ?, ?, ?)
    ON CONFLICT(bucket_key) DO UPDATE SET fail_count = excluded.fail_count, locked_until = excluded.locked_until, updated_at = excluded.updated_at
   `).run(key, count, lockedUntil, nowMs);
   return { count, limited: count >= maxAttempts };
  },

  clearLoginFailures(bucketKey) {
   db.prepare('DELETE FROM login_attempts WHERE bucket_key = ?').run(String(bucketKey));
  },

  // --- Stable server-owned public model registry ---
  ensurePublicModel({ studio, provider, technicalModelId }) {
   const prov = studio === 'image' ? 'image_private' : provider;
   const existing = db.prepare('SELECT * FROM public_model_registry WHERE studio = ? AND provider = ? AND technical_model_id = ?').get(studio, prov, technicalModelId);
   if (existing) {
    return { publicId: existing.public_id, publicLabel: existing.public_label, sortOrder: existing.sort_order, provider: existing.provider, technicalModelId: existing.technical_model_id };
   }
   const maxRow = db.prepare('SELECT coalesce(max(sort_order), 0) AS n FROM public_model_registry WHERE studio = ?').get(studio);
   const nextOrder = (maxRow?.n || 0) + 1;
   const num = String(nextOrder).padStart(2, '0');
   const publicId = studio === 'image' ? `saku-visual-${num}` : `saku-video-${num}`;
   const publicLabel = studio === 'image' ? `Saku Visual ${num}` : `Saku Video ${num}`;
   const nowIso = new Date(clock()).toISOString();
   db.prepare(`
    INSERT OR IGNORE INTO public_model_registry(public_id, studio, provider, technical_model_id, public_label, sort_order, created_at)
    VALUES(?, ?, ?, ?, ?, ?, ?)
   `).run(publicId, studio, prov, technicalModelId, publicLabel, nextOrder, nowIso);
   const row = db.prepare('SELECT * FROM public_model_registry WHERE studio = ? AND provider = ? AND technical_model_id = ?').get(studio, prov, technicalModelId);
   return { publicId: row.public_id, publicLabel: row.public_label, sortOrder: row.sort_order, provider: row.provider, technicalModelId: row.technical_model_id };
  },

  resolveModelInput(studio, rawModelId) {
   if (typeof rawModelId !== 'string' || !rawModelId.trim()) return null;
   const byPublic = db.prepare('SELECT * FROM public_model_registry WHERE studio = ? AND public_id = ?').get(studio, rawModelId.trim());
   if (byPublic) {
    return { publicId: byPublic.public_id, publicLabel: byPublic.public_label, provider: byPublic.provider, technicalModelId: byPublic.technical_model_id, resolvedFromPublic: true };
   }
   const byTech = db.prepare('SELECT * FROM public_model_registry WHERE studio = ? AND technical_model_id = ?').get(studio, rawModelId.trim());
   if (byTech) {
    return { publicId: byTech.public_id, publicLabel: byTech.public_label, provider: byTech.provider, technicalModelId: byTech.technical_model_id, resolvedFromPublic: false };
   }
   return { publicId: null, publicLabel: null, provider: null, technicalModelId: rawModelId.trim(), resolvedFromPublic: false };
  },

  listPublicModels(studio = null) {
   const rows = studio
    ? db.prepare('SELECT * FROM public_model_registry WHERE studio = ? ORDER BY sort_order ASC').all(studio)
    : db.prepare('SELECT * FROM public_model_registry ORDER BY studio ASC, sort_order ASC').all();
   return rows.map((r) => ({
    publicId: r.public_id,
    studio: r.studio,
    provider: r.provider,
    technicalModelId: r.technical_model_id,
    publicLabel: r.public_label,
    sortOrder: r.sort_order,
   }));
  },

  // --- Persistent Server Quotes ---
  createQuote({ ownerId, studio, publicModelId = null, provider, technicalModelId, requestHash, rateVersion, amountIdr, costMicros, ttlMs = DEFAULT_QUOTE_TTL_MS }) {
   const quoteId = randomBytes(12).toString('hex');
   const nowMs = clock();
   const expiresAt = nowMs + ttlMs;
   const createdAt = new Date(nowMs).toISOString();
   db.prepare(`
    INSERT INTO quotes(quote_id, owner_id, studio, public_model_id, provider, technical_model_id, request_hash, rate_version, amount_idr, cost_micros, expires_at, status, created_at)
    VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
   `).run(quoteId, ownerId, studio, publicModelId, provider, technicalModelId, requestHash, rateVersion, Math.round(amountIdr), Math.round(costMicros), expiresAt, createdAt);
   return { quoteId, ownerId, studio, publicModelId, provider, technicalModelId, requestHash, rateVersion, amountIdr: Math.round(amountIdr), costMicros: Math.round(costMicros), expiresAt, expiresAtIso: new Date(expiresAt).toISOString(), status: 'open', createdAt };
  },

  getQuote(quoteId) {
   if (typeof quoteId !== 'string' || !QUOTE_ID_RE.test(quoteId)) return null;
   const r = db.prepare('SELECT * FROM quotes WHERE quote_id = ?').get(quoteId);
   if (!r) return null;
   return {
    quoteId: r.quote_id,
    ownerId: r.owner_id,
    studio: r.studio,
    publicModelId: r.public_model_id,
    provider: r.provider,
    technicalModelId: r.technical_model_id,
    requestHash: r.request_hash,
    rateVersion: r.rate_version,
    amountIdr: r.amount_idr,
    costMicros: r.cost_micros,
    expiresAt: r.expires_at,
    status: r.status,
    createdAt: r.created_at,
    consumedAt: r.consumed_at,
   };
  },

  invalidateQuotes({ studio = null, technicalModelId = null } = {}) {
   if (studio && technicalModelId) {
    db.prepare("UPDATE quotes SET status = 'invalidated' WHERE status = 'open' AND studio = ? AND technical_model_id = ?").run(studio, technicalModelId);
   } else if (studio) {
    db.prepare("UPDATE quotes SET status = 'invalidated' WHERE status = 'open' AND studio = ?").run(studio);
   } else {
    db.prepare("UPDATE quotes SET status = 'invalidated' WHERE status = 'open'").run();
   }
  },

  // --- Atomic Quote Consumption + Persistent Idempotency Claim (Anti-Double Generate) ---
  claimSubmission({ ownerId, studio, idempotencyKey = null, payloadHash, quoteId = null, expectedRateVersion = null, currentAmountIdr = null, currentCostMicros = null, candidateJobId }) {
   if (idempotencyKey !== null && idempotencyKey !== undefined) {
    if (typeof idempotencyKey !== 'string' || !IDEMPOTENCY_KEY_RE.test(idempotencyKey)) {
     throw fail('IDEMPOTENCY_KEY_INVALID', 422);
    }
   }
   const nowMs = clock();
   const nowIso = new Date(nowMs).toISOString();

   db.exec('BEGIN IMMEDIATE');
   try {
    // 1. Check idempotency key FIRST (so retries / double-clicks / 2 tabs / reloads / restarts ALWAYS return existing job)
    if (idempotencyKey) {
     const existing = db.prepare('SELECT * FROM idempotency_keys WHERE owner_id = ? AND studio = ? AND idempotency_key = ?').get(ownerId, studio, idempotencyKey);
     if (existing) {
      if (existing.payload_hash !== payloadHash) {
       db.exec('ROLLBACK');
       throw fail('IDEMPOTENCY_PAYLOAD_MISMATCH', 409);
      }
      db.exec('COMMIT');
      return { duplicate: true, jobId: existing.job_id, status: existing.status, quoteId: existing.quote_id };
     }
    }

    // 2. If quoteId provided, verify & consume atomically
    if (quoteId) {
     if (!QUOTE_ID_RE.test(quoteId)) {
      db.exec('ROLLBACK');
      throw fail('QUOTE_NOT_FOUND', 409);
     }
     const q = db.prepare('SELECT * FROM quotes WHERE quote_id = ?').get(quoteId);
     if (!q || q.owner_id !== ownerId || q.studio !== studio) {
      db.exec('ROLLBACK');
      throw fail('QUOTE_NOT_FOUND', 409);
     }
     if (q.status === 'invalidated') {
      db.exec('ROLLBACK');
      throw fail('QUOTE_INVALIDATED', 409);
     }
     if (q.status !== 'open') {
      db.exec('ROLLBACK');
      throw fail('QUOTE_ALREADY_USED', 409);
     }
     if (q.expires_at < nowMs) {
      db.prepare("UPDATE quotes SET status = 'expired' WHERE quote_id = ?").run(quoteId);
      db.exec('COMMIT');
      throw fail('QUOTE_EXPIRED', 409);
     }
     if (q.request_hash !== payloadHash) {
      db.exec('ROLLBACK');
      throw fail('QUOTE_INPUT_CHANGED', 409);
     }
     if ((expectedRateVersion !== null && q.rate_version !== expectedRateVersion)
      || (currentAmountIdr !== null && q.amount_idr !== Math.round(currentAmountIdr))
      || (currentCostMicros !== null && q.cost_micros !== Math.round(currentCostMicros))) {
      db.prepare("UPDATE quotes SET status = 'invalidated' WHERE quote_id = ?").run(quoteId);
      db.exec('COMMIT');
      throw fail('QUOTE_PRICE_CHANGED', 409);
     }
     db.prepare("UPDATE quotes SET status = 'consumed', consumed_at = ? WHERE quote_id = ? AND status = 'open'").run(nowIso, quoteId);
    }

    // 3. Insert persistent idempotency claim
    if (idempotencyKey) {
     db.prepare(`
      INSERT INTO idempotency_keys(owner_id, studio, idempotency_key, quote_id, payload_hash, job_id, status, created_at, updated_at)
      VALUES(?, ?, ?, ?, ?, ?, 'pending', ?, ?)
     `).run(ownerId, studio, idempotencyKey, quoteId || null, payloadHash, candidateJobId, nowIso, nowIso);
    }

    db.exec('COMMIT');
    return { duplicate: false, jobId: candidateJobId, quoteId: quoteId || null };
   } catch (e) {
    try { db.exec('ROLLBACK'); } catch {}
    throw e;
   }
  },

  commitIdempotency({ ownerId, studio, idempotencyKey, jobId }) {
   if (!idempotencyKey) return;
   const nowIso = new Date(clock()).toISOString();
   db.prepare("UPDATE idempotency_keys SET job_id = ?, status = 'committed', updated_at = ? WHERE owner_id = ? AND studio = ? AND idempotency_key = ?")
    .run(jobId, nowIso, ownerId, studio, idempotencyKey);
  },

  releaseUnsentIdempotency({ ownerId, studio, idempotencyKey, quoteId = null }) {
   db.exec('BEGIN IMMEDIATE');
   try {
    if (idempotencyKey) {
     db.prepare("DELETE FROM idempotency_keys WHERE owner_id = ? AND studio = ? AND idempotency_key = ? AND status = 'pending'")
      .run(ownerId, studio, idempotencyKey);
    }
    if (quoteId) {
     db.prepare("UPDATE quotes SET status = 'open', consumed_at = NULL WHERE quote_id = ? AND status = 'consumed'").run(quoteId);
    }
    db.exec('COMMIT');
   } catch {
    try { db.exec('ROLLBACK'); } catch {}
   }
  },

  // --- Per-Owner Drafts (Video & Image) ---
  listDrafts({ ownerId, isAdmin = false, studio = null } = {}) {
   let rows;
   if (isAdmin && !ownerId) {
    rows = studio
     ? db.prepare('SELECT * FROM user_drafts WHERE studio = ? ORDER BY updated_at DESC LIMIT 200').all(studio)
     : db.prepare('SELECT * FROM user_drafts ORDER BY updated_at DESC LIMIT 200').all();
   } else {
    rows = studio
     ? db.prepare('SELECT * FROM user_drafts WHERE owner_id = ? AND studio = ? ORDER BY updated_at DESC LIMIT 200').all(ownerId, studio)
     : db.prepare('SELECT * FROM user_drafts WHERE owner_id = ? ORDER BY updated_at DESC LIMIT 200').all(ownerId);
   }
   return rows.map((r) => ({
    id: r.id,
    ownerId: r.owner_id,
    studio: r.studio,
    title: r.title,
    model: r.model_id,
    config: JSON.parse(r.config_json),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
   }));
  },

  createDraft({ ownerId, studio, title, modelId, config }) {
   if (!['video', 'image'].includes(studio)) throw fail('DRAFT_STUDIO_INVALID', 422);
   if (typeof modelId !== 'string' || !modelId.trim() || modelId.length > 120) throw fail('DRAFT_MODEL_INVALID', 422);
   const cleanTitle = String(title || '').trim().replace(/[\x00-\x1f\x7f]/g, '').slice(0, 120) || 'Draf tanpa judul';
   const configJson = JSON.stringify(config || {});
   if (configJson.length > 80_000) throw fail('DRAFT_TOO_LARGE', 422);
   const id = randomBytes(12).toString('hex');
   const nowIso = new Date(clock()).toISOString();
   db.prepare(`
    INSERT INTO user_drafts(id, owner_id, studio, title, model_id, config_json, created_at, updated_at)
    VALUES(?, ?, ?, ?, ?, ?, ?, ?)
   `).run(id, ownerId, studio, cleanTitle, modelId.trim(), configJson, nowIso, nowIso);
   return { id, ownerId, studio, title: cleanTitle, model: modelId.trim(), config: JSON.parse(configJson), createdAt: nowIso, updatedAt: nowIso };
  },

  getDraft(id) {
   if (typeof id !== 'string' || !/^[a-f0-9]{24}$/.test(id)) return null;
   const r = db.prepare('SELECT * FROM user_drafts WHERE id = ?').get(id);
   if (!r) return null;
   return { id: r.id, ownerId: r.owner_id, studio: r.studio, title: r.title, model: r.model_id, config: JSON.parse(r.config_json), createdAt: r.created_at, updatedAt: r.updated_at };
  },

  deleteDraft(id, { ownerId, isAdmin = false } = {}) {
   const d = this.getDraft(id);
   if (!d) throw fail('DRAFT_NOT_FOUND', 404);
   if (!isAdmin && d.ownerId !== ownerId) throw fail('DRAFT_NOT_FOUND', 404);
   db.prepare('DELETE FROM user_drafts WHERE id = ?').run(id);
   return { deleted: true, id };
  },

  close() {
   db.close();
  },
 });
}
