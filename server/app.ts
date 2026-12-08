import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import Redis from 'ioredis';
import multer from 'multer';
import path from 'path';
import pg from 'pg';
import type {
  AccountStatus,
  AuthUser,
  ConsultationSheet,
  DoctorRecord,
  DoctorResponse,
  DossierStatus,
  HistoryEvent,
  MedicalCategoryId,
  MedicalDossier,
  ModerationReport,
  PatientRecord,
  ReportStatus,
  ReportTargetType,
} from '../src/types/medical.ts';

const IS_VERCEL = process.env.VERCEL === '1';
const DATA_DIR = IS_VERCEL
  ? '/tmp/rayen-med-data'
  : path.join(process.cwd(), 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const SUPER_ADMIN_EMAIL = 'admin123@gmail.com';
const SUPER_ADMIN_PASSWORD = '321321321aaadddmmmiiinnn123';
const TOKEN_SECRET =
  process.env.AUTH_SECRET || 'rayen-bouazizi-med-3d-secret-key-2026';

interface StoredPatient {
  id: string;
  name: string;
  email: string;
  normalizedEmail: string;
  phone: string;
  normalizedPhone: string;
  passwordHash: string;
  status?: AccountStatus;
  createdAt: string;
}

interface StoredDoctor extends DoctorRecord {
  normalizedEmail: string;
  passwordHash: string;
  plainPassword: string;
}

interface DatabaseSchema {
  patients: StoredPatient[];
  doctors: StoredDoctor[];
  dossiers: MedicalDossier[];
  consultations: ConsultationSheet[];
  reports: ModerationReport[];
}

// In-memory cache for sub-millisecond reads & writes
let dbCache: DatabaseSchema | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

// Real-time SSE clients registry
interface SseClient {
  id: string;
  user: AuthUser;
  res: express.Response;
}
const sseClients = new Map<string, SseClient>();

function ensureDirectories() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true});
  }
  if (!IS_VERCEL && !fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, {recursive: true});
  }
}

function loadDatabase(): DatabaseSchema {
  if (dbCache) return dbCache;
  ensureDirectories();
  if (!fs.existsSync(DB_FILE)) {
    const initial: DatabaseSchema = {
      patients: [],
      doctors: [],
      dossiers: [],
      consultations: [],
      reports: [],
    };
    try {
      fs.writeFileSync(DB_FILE, JSON.stringify(initial, null, 2), 'utf-8');
    } catch {
      // Ignore write failures on ephemeral FS
    }
    dbCache = initial;
    return dbCache;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<DatabaseSchema>;
    dbCache = {
      patients: Array.isArray(parsed.patients) ? parsed.patients : [],
      doctors: Array.isArray(parsed.doctors) ? parsed.doctors : [],
      dossiers: Array.isArray(parsed.dossiers) ? parsed.dossiers : [],
      consultations: Array.isArray(parsed.consultations) ? parsed.consultations : [],
      reports: Array.isArray(parsed.reports) ? parsed.reports : [],
    };
    return dbCache;
  } catch {
    dbCache = {patients: [], doctors: [], dossiers: [], consultations: [], reports: []};
    return dbCache;
  }
}

const KV_ACCOUNTS_KEY = 'rayen_med_accounts_v1';
const KV_CLINICAL_KEY = 'rayen_med_clinical_v1';
const KV_LEGACY_KEY = 'rayen_med_db_v1';

interface AccountsPayload {
  patients: StoredPatient[];
  doctors: StoredDoctor[];
}

interface ClinicalPayload {
  dossiers: MedicalDossier[];
  consultations: ConsultationSheet[];
  reports: ModerationReport[];
}

interface RestKvConfig {
  url: string;
  token: string;
}

const {Pool} = pg;
let redisClient: Redis | null = null;
let redisClientUrl = '';
let pgPool: pg.Pool | null = null;
let pgPoolUrl = '';
let pgTablePromise: Promise<void> | null = null;

function resolveRestKvConfig(): RestKvConfig | null {
  const knownPairs: Array<[string | undefined, string | undefined]> = [
    [process.env.KV_REST_API_URL, process.env.KV_REST_API_TOKEN],
    [process.env.UPSTASH_REDIS_REST_URL, process.env.UPSTASH_REDIS_REST_TOKEN],
    [process.env.STORAGE_REST_API_URL, process.env.STORAGE_REST_API_TOKEN],
    [process.env.REDIS_REST_API_URL, process.env.REDIS_REST_API_TOKEN],
    [process.env.VERCEL_KV_REST_API_URL, process.env.VERCEL_KV_REST_API_TOKEN],
  ];
  for (const [rawUrl, rawToken] of knownPairs) {
    const url = (rawUrl || '').trim().replace(/\/+$/, '');
    const token = (rawToken || '').trim();
    if (url.startsWith('http') && token) {
      return {url, token};
    }
  }

  // Scan custom Vercel Marketplace prefixes (e.g. <PREFIX>_REST_API_URL or <PREFIX>_REST_URL)
  for (const key of Object.keys(process.env)) {
    if (key.endsWith('_REST_API_URL')) {
      const prefix = key.slice(0, -'_REST_API_URL'.length);
      const url = (process.env[key] || '').trim().replace(/\/+$/, '');
      const token = (process.env[`${prefix}_REST_API_TOKEN`] || '').trim();
      if (url.startsWith('http') && token) {
        return {url, token};
      }
    }
    if (key.endsWith('_REST_URL')) {
      const prefix = key.slice(0, -'_REST_URL'.length);
      const url = (process.env[key] || '').trim().replace(/\/+$/, '');
      const token = (process.env[`${prefix}_REST_TOKEN`] || '').trim();
      if (url.startsWith('http') && token) {
        return {url, token};
      }
    }
  }
  return null;
}

function resolveRedisTcpUrl(): string {
  const known = [
    process.env.REDIS_URL,
    process.env.KV_URL,
    process.env.UPSTASH_REDIS_URL,
    process.env.REDIS_TLS_URL,
    process.env.STORAGE_REDIS_URL,
  ];
  for (const candidate of known) {
    const val = (candidate || '').trim();
    if (val.startsWith('redis://') || val.startsWith('rediss://')) {
      return val;
    }
  }
  for (const key of Object.keys(process.env)) {
    if (!key.endsWith('_REDIS_URL') && !key.endsWith('_KV_URL')) continue;
    const val = (process.env[key] || '').trim();
    if (val.startsWith('redis://') || val.startsWith('rediss://')) {
      return val;
    }
  }
  return '';
}

function resolvePostgresUrl(): string {
  const known = [
    process.env.POSTGRES_URL,
    process.env.DATABASE_URL,
    process.env.POSTGRES_PRISMA_URL,
    process.env.POSTGRES_URL_NON_POOLING,
    process.env.NEON_DATABASE_URL,
    process.env.SUPABASE_DB_URL,
    process.env.STORAGE_POSTGRES_URL,
    process.env.STORAGE_DATABASE_URL,
  ];
  for (const candidate of known) {
    const val = (candidate || '').trim();
    if (val.startsWith('postgres://') || val.startsWith('postgresql://')) {
      return val;
    }
  }
  for (const key of Object.keys(process.env)) {
    if (
      !key.endsWith('_POSTGRES_URL') &&
      !key.endsWith('_DATABASE_URL') &&
      !key.endsWith('_PRISMA_URL') &&
      !key.endsWith('_URL_NON_POOLING')
    ) {
      continue;
    }
    const val = (process.env[key] || '').trim();
    if (val.startsWith('postgres://') || val.startsWith('postgresql://')) {
      return val;
    }
  }
  return '';
}

function getRemoteBackendKind(): 'rest' | 'redis' | 'postgres' | null {
  if (resolveRestKvConfig()) return 'rest';
  if (resolveRedisTcpUrl()) return 'redis';
  if (resolvePostgresUrl()) return 'postgres';
  return null;
}

function hasRemoteDb(): boolean {
  return getRemoteBackendKind() !== null;
}

function getRedisClient(): Redis | null {
  const url = resolveRedisTcpUrl();
  if (!url) return null;
  if (redisClient && redisClientUrl === url) return redisClient;

  redisClientUrl = url;
  redisClient = new Redis(url, {
    maxRetriesPerRequest: 2,
    connectTimeout: 5000,
    lazyConnect: true,
    tls: url.startsWith('rediss://') ? {rejectUnauthorized: false} : undefined,
  });
  redisClient.on('error', () => {
    // Handled by caller try/catch without crashing Node
  });
  return redisClient;
}

function getPgPool(): pg.Pool | null {
  const url = resolvePostgresUrl();
  if (!url) return null;
  if (pgPool && pgPoolUrl === url) return pgPool;

  pgPoolUrl = url;
  pgTablePromise = null;
  const isLocal = url.includes('localhost') || url.includes('127.0.0.1');
  pgPool = new Pool({
    connectionString: url,
    max: 3,
    connectionTimeoutMillis: 6000,
    idleTimeoutMillis: 10000,
    ssl: isLocal ? false : {rejectUnauthorized: false},
  });
  pgPool.on('error', () => {
    // Prevent unhandled pool error events
  });
  return pgPool;
}

async function ensurePgTable(pool: pg.Pool): Promise<void> {
  if (!pgTablePromise) {
    pgTablePromise = pool
      .query(
        `CREATE TABLE IF NOT EXISTS rayen_med_kv (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`,
      )
      .then(() => undefined)
      .catch((err) => {
        pgTablePromise = null;
        throw err;
      });
  }
  return pgTablePromise;
}

function parseKvJson<T>(raw: unknown): T | null {
  if (raw === null || raw === undefined) return null;
  let current: unknown = raw;
  let depth = 0;
  while (typeof current === 'string' && depth < 4) {
    try {
      current = JSON.parse(current);
    } catch {
      return null;
    }
    depth += 1;
  }
  if (typeof current === 'object' && current !== null) {
    return current as T;
  }
  return null;
}

async function kvCommand<T = unknown>(command: unknown[]): Promise<{ok: boolean; result: T | null}> {
  const cfg = resolveRestKvConfig();
  if (!cfg) return {ok: false, result: null};
  try {
    const res = await fetch(cfg.url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cfg.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(command),
    });
    if (res.ok) {
      const data = (await res.json()) as {result?: T};
      return {ok: true, result: data.result ?? null};
    }
  } catch {
    // Fall through to REST path fallback
  }

  // Fallback for REST proxies supporting /get/:key and /set/:key
  try {
    const [op, key, val] = command;
    if (op === 'GET' && typeof key === 'string') {
      const res = await fetch(`${cfg.url}/get/${encodeURIComponent(key)}`, {
        headers: {Authorization: `Bearer ${cfg.token}`},
      });
      if (!res.ok) return {ok: false, result: null};
      const data = (await res.json()) as {result?: T};
      return {ok: true, result: data.result ?? null};
    }
    if (op === 'SET' && typeof key === 'string' && typeof val === 'string') {
      const res = await fetch(`${cfg.url}/set/${encodeURIComponent(key)}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.token}`,
          'Content-Type': 'text/plain; charset=utf-8',
        },
        body: val,
      });
      return {ok: res.ok, result: null};
    }
  } catch {
    // Ignore transient network error
  }
  return {ok: false, result: null};
}

async function remoteGetKeys(): Promise<{
  ok: boolean;
  accountsRaw: string | null;
  clinicalRaw: string | null;
  legacyRaw: string | null;
}> {
  const kind = getRemoteBackendKind();
  if (!kind) {
    return {ok: false, accountsRaw: null, clinicalRaw: null, legacyRaw: null};
  }

  if (kind === 'rest') {
    const mget = await kvCommand<Array<string | null>>([
      'MGET',
      KV_ACCOUNTS_KEY,
      KV_CLINICAL_KEY,
      KV_LEGACY_KEY,
    ]);
    if (mget.ok && Array.isArray(mget.result)) {
      return {
        ok: true,
        accountsRaw: mget.result[0] ?? null,
        clinicalRaw: mget.result[1] ?? null,
        legacyRaw: mget.result[2] ?? null,
      };
    }
    const [accRes, clinRes, legRes] = await Promise.all([
      kvCommand<string | null>(['GET', KV_ACCOUNTS_KEY]),
      kvCommand<string | null>(['GET', KV_CLINICAL_KEY]),
      kvCommand<string | null>(['GET', KV_LEGACY_KEY]),
    ]);
    if (!accRes.ok && !clinRes.ok && !legRes.ok) {
      return {ok: false, accountsRaw: null, clinicalRaw: null, legacyRaw: null};
    }
    return {
      ok: true,
      accountsRaw: accRes.result,
      clinicalRaw: clinRes.result,
      legacyRaw: legRes.result,
    };
  }

  if (kind === 'redis') {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const client = getRedisClient();
      if (!client) {
        return {ok: false, accountsRaw: null, clinicalRaw: null, legacyRaw: null};
      }
      try {
        const values = await client.mget(
          KV_ACCOUNTS_KEY,
          KV_CLINICAL_KEY,
          KV_LEGACY_KEY,
        );
        return {
          ok: true,
          accountsRaw: values[0] ?? null,
          clinicalRaw: values[1] ?? null,
          legacyRaw: values[2] ?? null,
        };
      } catch (err) {
        redisClient?.disconnect();
        redisClient = null;
        redisClientUrl = '';
        if (attempt === 1) throw err;
      }
    }
  }

  // PostgreSQL
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const pool = getPgPool();
    if (!pool) {
      return {ok: false, accountsRaw: null, clinicalRaw: null, legacyRaw: null};
    }
    try {
      await ensurePgTable(pool);
      const res = await pool.query<{key: string; value: string}>(
        'SELECT key, value FROM rayen_med_kv WHERE key = ANY($1)',
        [[KV_ACCOUNTS_KEY, KV_CLINICAL_KEY, KV_LEGACY_KEY]],
      );
      const byKey = new Map<string, string>();
      for (const row of res.rows) {
        byKey.set(row.key, row.value);
      }
      return {
        ok: true,
        accountsRaw: byKey.get(KV_ACCOUNTS_KEY) ?? null,
        clinicalRaw: byKey.get(KV_CLINICAL_KEY) ?? null,
        legacyRaw: byKey.get(KV_LEGACY_KEY) ?? null,
      };
    } catch (err) {
      pgPool = null;
      pgPoolUrl = '';
      pgTablePromise = null;
      if (attempt === 1) throw err;
    }
  }
  return {ok: false, accountsRaw: null, clinicalRaw: null, legacyRaw: null};
}

async function remoteSetKey(key: string, value: string): Promise<boolean> {
  const kind = getRemoteBackendKind();
  if (!kind) return true;

  if (kind === 'rest') {
    const res = await kvCommand(['SET', key, value]);
    return res.ok;
  }

  if (kind === 'redis') {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const client = getRedisClient();
      if (!client) return false;
      try {
        await client.set(key, value);
        return true;
      } catch (err) {
        redisClient?.disconnect();
        redisClient = null;
        redisClientUrl = '';
        if (attempt === 1) throw err;
      }
    }
    return false;
  }

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const pool = getPgPool();
    if (!pool) return false;
    try {
      await ensurePgTable(pool);
      await pool.query(
        `INSERT INTO rayen_med_kv (key, value, updated_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [key, value],
      );
      return true;
    } catch (err) {
      pgPool = null;
      pgPoolUrl = '';
      pgTablePromise = null;
      if (attempt === 1) throw err;
    }
  }
  return false;
}

async function hydrateFromRemoteKv(): Promise<void> {
  if (!hasRemoteDb()) return;
  try {
    const fetched = await remoteGetKeys();
    if (!fetched.ok) return;

    const parsedAccounts = parseKvJson<Partial<AccountsPayload>>(fetched.accountsRaw);
    const parsedClinical = parseKvJson<Partial<ClinicalPayload>>(fetched.clinicalRaw);
    const parsedLegacy = parseKvJson<Partial<DatabaseSchema>>(fetched.legacyRaw);

    const existing = dbCache || {
      patients: [],
      doctors: [],
      dossiers: [],
      consultations: [],
      reports: [],
    };

    const nextPatients = Array.isArray(parsedAccounts?.patients)
      ? parsedAccounts.patients
      : Array.isArray(parsedLegacy?.patients)
        ? parsedLegacy.patients
        : existing.patients;

    const nextDoctors = Array.isArray(parsedAccounts?.doctors)
      ? parsedAccounts.doctors
      : Array.isArray(parsedLegacy?.doctors)
        ? parsedLegacy.doctors
        : existing.doctors;

    const nextDossiers = Array.isArray(parsedClinical?.dossiers)
      ? parsedClinical.dossiers
      : Array.isArray(parsedLegacy?.dossiers)
        ? parsedLegacy.dossiers
        : existing.dossiers;

    const nextConsultations = Array.isArray(parsedClinical?.consultations)
      ? parsedClinical.consultations
      : Array.isArray(parsedLegacy?.consultations)
        ? parsedLegacy.consultations
        : existing.consultations;

    const nextReports = Array.isArray(parsedClinical?.reports)
      ? parsedClinical.reports
      : Array.isArray(parsedLegacy?.reports)
        ? parsedLegacy.reports
        : existing.reports;

    dbCache = {
      patients: nextPatients,
      doctors: nextDoctors,
      dossiers: nextDossiers,
      consultations: nextConsultations,
      reports: nextReports,
    };
  } catch (err) {
    console.error('Remote DB hydration error:', err);
  }
}

async function saveToRemoteKv(
  db: DatabaseSchema,
  scope: 'accounts' | 'clinical' | 'all' = 'all',
): Promise<boolean> {
  if (!hasRemoteDb()) return true;
  try {
    let ok = true;
    if (scope === 'accounts' || scope === 'all') {
      const accountsPayload: AccountsPayload = {
        patients: db.patients,
        doctors: db.doctors,
      };
      const savedAcc = await remoteSetKey(
        KV_ACCOUNTS_KEY,
        JSON.stringify(accountsPayload),
      );
      if (!savedAcc) ok = false;
    }
    if (scope === 'clinical' || scope === 'all') {
      const clinicalPayload: ClinicalPayload = {
        dossiers: db.dossiers,
        consultations: db.consultations,
        reports: db.reports,
      };
      const savedClin = await remoteSetKey(
        KV_CLINICAL_KEY,
        JSON.stringify(clinicalPayload),
      );
      if (!savedClin) ok = false;
    }
    return ok;
  } catch (err) {
    console.error('Remote DB save error:', err);
    return false;
  }
}

async function saveDatabase(
  db: DatabaseSchema,
  scope: 'accounts' | 'clinical' | 'all' = 'all',
): Promise<boolean> {
  dbCache = db;
  const remoteOk = await saveToRemoteKv(db, scope);

  try {
    ensureDirectories();
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf-8');
  } catch {
    // Ignore ephemeral write failures
  }
  return remoteOk;
}

function broadcastEvent(
  eventName: string,
  payload: Record<string, unknown>,
  filter?: (user: AuthUser) => boolean,
) {
  const data = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of sseClients.values()) {
    if (!filter || filter(client.user)) {
      try {
        client.res.write(data);
      } catch {
        sseClients.delete(client.id);
      }
    }
  }
}

// Stateless HMAC-SHA256 signed tokens (works instantaneously across restarts & Vercel lambdas)
function signToken(user: AuthUser): string {
  const payload = {
    ...user,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 30, // 30 days
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyToken(token: string): AuthUser | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', TOKEN_SECRET)
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const decoded = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf-8'),
    ) as AuthUser & {exp?: number};
    if (decoded.exp && Date.now() > decoded.exp) return null;
    return {
      id: decoded.id,
      role: decoded.role,
      name: decoded.name,
      email: decoded.email,
      phone: decoded.phone,
      category: decoded.category,
    };
  } catch {
    return null;
  }
}

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function normalizePhone(phone: string): string {
  return phone.replace(/[\s\-().]/g, '').trim();
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function generateReferenceCode(prefix: string): string {
  const random = crypto.randomBytes(3).toString('hex').toUpperCase();
  const datePart = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  return `${prefix}-${datePart}-${random}`;
}

function buildHistoryForPatient(
  db: DatabaseSchema,
  patientId: string,
  categoryFilter?: MedicalCategoryId,
): HistoryEvent[] {
  const events: HistoryEvent[] = [];

  const patientDossiers = db.dossiers.filter(
    (d) => d.patientId === patientId && (!categoryFilter || d.category === categoryFilter),
  );

  for (const dossier of patientDossiers) {
    events.push({
      id: `evt-dossier-${dossier.id}`,
      type: 'dossier',
      date: dossier.createdAt,
      category: dossier.category,
      title: `Dossier soumis (${dossier.referenceCode})`,
      summary:
        dossier.symptoms ||
        dossier.healthDetails ||
        (dossier.mriImages.length > 0
          ? `${dossier.mriImages.length} image(s) IRM/Radio transmise(s)`
          : dossier.videoUrl
            ? 'Vidéo explicative transmise'
            : 'Documents médicaux transmis'),
      dossier,
    });

    for (const resp of dossier.responses) {
      events.push({
        id: `evt-resp-${resp.id}`,
        type: 'response',
        date: resp.createdAt,
        category: resp.doctorCategory,
        title: `Réponse médicale — ${resp.doctorName}`,
        summary:
          resp.textResponse ||
          (resp.audioUrl && resp.videoUrl
            ? 'Message vocal et vidéo explicative envoyés'
            : resp.audioUrl
              ? 'Message vocal explicatif envoyé'
              : 'Vidéo explicative envoyée'),
        dossier,
        response: resp,
      });
    }
  }

  const patientConsultations = db.consultations.filter(
    (c) => c.patientId === patientId && (!categoryFilter || c.doctorCategory === categoryFilter),
  );

  for (const sheet of patientConsultations) {
    events.push({
      id: `evt-consult-${sheet.id}`,
      type: 'consultation',
      date: sheet.createdAt,
      category: sheet.doctorCategory,
      title: `Consultation réelle programmée — ${sheet.doctorName}`,
      summary: `Rendez-vous le ${sheet.appointmentDate} à ${sheet.appointmentTime} · ${sheet.itemsToBring.length} élément(s) à apporter`,
      consultation: sheet,
    });
  }

  return events.sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
  );
}

export function createApiApp() {
  const app = express();
  app.use(express.json({limit: '25mb'}));

  // Prevent CDN/browser caching of live API JSON and hydrate from remote DB when configured
  app.use('/api', async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    if (hasRemoteDb() && req.path !== '/health') {
      await hydrateFromRemoteKv();
    }
    next();
  });

  const storage = IS_VERCEL
    ? multer.memoryStorage()
    : multer.diskStorage({
        destination: (_req, _file, cb) => {
          ensureDirectories();
          cb(null, UPLOADS_DIR);
        },
        filename: (_req, file, cb) => {
          const ext = path.extname(file.originalname) || '.bin';
          const safeExt = ext.replace(/[^a-zA-Z0-9.]/g, '');
          const uniqueName = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${safeExt}`;
          cb(null, uniqueName);
        },
      });

  const upload = multer({
    storage,
    limits: {fileSize: IS_VERCEL ? 4 * 1024 * 1024 : 100 * 1024 * 1024},
  });

  if (!IS_VERCEL) {
    ensureDirectories();
    app.use(
      '/uploads',
      express.static(UPLOADS_DIR, {
        setHeaders: (res) => {
          res.setHeader('Accept-Ranges', 'bytes');
        },
      }),
    );
  }

  function getAuthUser(req: express.Request): AuthUser | null {
    const authHeader = req.headers.authorization;
    const queryToken =
      typeof req.query.token === 'string' ? req.query.token : null;
    const token = authHeader?.startsWith('Bearer ')
      ? authHeader.slice(7).trim()
      : queryToken;
    if (!token) return null;

    const user = verifyToken(token);
    if (!user) return null;

    if (user.role === 'doctor') {
      const db = loadDatabase();
      const doctor = db.doctors.find((d) => d.id === user.id);
      if (doctor) {
        if (doctor.status === 'suspended') return null;
        return {
          id: doctor.id,
          role: 'doctor',
          name: doctor.name,
          email: doctor.email,
          category: doctor.category,
        };
      }
      if (!IS_VERCEL || hasRemoteDb()) {
        return null;
      }
    }

    if (user.role === 'patient') {
      const db = loadDatabase();
      const patient = db.patients.find((p) => p.id === user.id);
      if (patient) {
        if ((patient.status || 'active') === 'suspended') return null;
        return {
          id: patient.id,
          role: 'patient',
          name: patient.name,
          email: patient.email,
          phone: patient.phone,
        };
      }
      if (!IS_VERCEL || hasRemoteDb()) {
        return null;
      }
    }

    return user;
  }

  function requireAuth(
    roles?: Array<'patient' | 'doctor' | 'admin'>,
  ): express.RequestHandler {
    return (req, res, next) => {
      const user = getAuthUser(req);
      if (!user) {
        res.status(401).json({error: 'Authentification requise.'});
        return;
      }
      if (roles && !roles.includes(user.role)) {
        res.status(403).json({error: 'Accès non autorisé pour ce profil.'});
        return;
      }
      (req as express.Request & {authUser: AuthUser}).authUser = user;
      next();
    };
  }

  // --- HEALTH & CAPABILITIES ---
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      persistent: !IS_VERCEL || hasRemoteDb(),
      realtime: !IS_VERCEL,
    });
  });

  // --- REAL-TIME SSE STREAM ---
  app.get('/api/events', (req, res) => {
    if (IS_VERCEL) {
      res.status(204).end();
      return;
    }

    const user = getAuthUser(req);
    if (!user) {
      res.status(401).json({error: 'Non authentifié.'});
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const clientId = crypto.randomUUID();
    sseClients.set(clientId, {id: clientId, user, res});
    res.write(`event: connected\ndata: ${JSON.stringify({ok: true})}\n\n`);

    const keepAlive = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(keepAlive);
        sseClients.delete(clientId);
      }
    }, 20000);

    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(clientId);
    });
  });

  // --- AUTH ENDPOINTS ---
  app.post('/api/auth/register', async (req, res) => {
    const {name, email, phone, password} = req.body as {
      name?: string;
      email?: string;
      phone?: string;
      password?: string;
    };

    if (!name?.trim() || !email?.trim() || !phone?.trim() || !password) {
      res.status(400).json({
        error:
          'Veuillez renseigner votre nom, e-mail, numéro de téléphone et mot de passe.',
      });
      return;
    }

    const normEmail = normalizeEmail(email);
    const normPhone = normalizePhone(phone);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normEmail)) {
      res.status(400).json({error: 'Adresse e-mail invalide.'});
      return;
    }

    if (normPhone.replace(/\+/g, '').length < 7) {
      res.status(400).json({
        error: 'Numéro de téléphone invalide (minimum 7 chiffres requis).',
      });
      return;
    }

    const cleanPassword = password.trim();
    if (cleanPassword.length < 6) {
      res.status(400).json({
        error: 'Le mot de passe doit contenir au moins 6 caractères.',
      });
      return;
    }

    if (IS_VERCEL && !hasRemoteDb()) {
      res.status(503).json({
        error:
          "Base de données non configurée sur Vercel : connectez Upstash Redis / Vercel KV, Redis (REDIS_URL) ou Postgres / Neon (POSTGRES_URL / DATABASE_URL) dans Vercel Storage puis redéployez.",
      });
      return;
    }

    const db = loadDatabase();

    if (
      normEmail === SUPER_ADMIN_EMAIL ||
      db.patients.some((p) => (p.normalizedEmail || normalizeEmail(p.email)) === normEmail) ||
      db.doctors.some((d) => (d.normalizedEmail || normalizeEmail(d.email)) === normEmail)
    ) {
      res.status(409).json({
        error:
          "Cette adresse e-mail est déjà utilisée. Chaque adresse e-mail ne peut être utilisée qu'une seule fois.",
      });
      return;
    }

    if (db.patients.some((p) => (p.normalizedPhone || normalizePhone(p.phone)) === normPhone)) {
      res.status(409).json({
        error:
          'Ce numéro de téléphone est déjà enregistré sur la plateforme. Unicité requise pour garantir votre sécurité.',
      });
      return;
    }

    const newPatient: StoredPatient = {
      id: `pat-${crypto.randomUUID()}`,
      name: name.trim(),
      email: email.trim(),
      normalizedEmail: normEmail,
      phone: phone.trim(),
      normalizedPhone: normPhone,
      passwordHash: hashPassword(cleanPassword),
      status: 'active',
      createdAt: new Date().toISOString(),
    };

    db.patients.push(newPatient);
    const saved = await saveDatabase(db, 'accounts');
    if (!saved) {
      db.patients.pop();
      res.status(503).json({
        error:
          "Erreur de sauvegarde distante sur Vercel : impossible d'enregistrer votre compte.",
      });
      return;
    }

    const authUser: AuthUser = {
      id: newPatient.id,
      role: 'patient',
      name: newPatient.name,
      email: newPatient.email,
      phone: newPatient.phone,
    };

    const token = signToken(authUser);
    broadcastEvent('sync', {scope: 'admin'}, (u) => u.role === 'admin');
    res.status(201).json({token, user: authUser});
  });

  app.post('/api/auth/login', (req, res) => {
    const {email, password} = req.body as {email?: string; password?: string};
    if (!email?.trim() || !password) {
      res
        .status(400)
        .json({error: 'Veuillez saisir votre e-mail et votre mot de passe.'});
      return;
    }

    const normEmail = normalizeEmail(email);
    const trimmedPassword = password.trim();

    // 1. Super Admin
    if (normEmail === SUPER_ADMIN_EMAIL) {
      if (password !== SUPER_ADMIN_PASSWORD && trimmedPassword !== SUPER_ADMIN_PASSWORD) {
        res.status(401).json({error: 'Identifiants administrateur incorrects.'});
        return;
      }
      const adminUser: AuthUser = {
        id: 'super-admin',
        role: 'admin',
        name: 'Super Administrateur',
        email: SUPER_ADMIN_EMAIL,
      };
      const token = signToken(adminUser);
      res.json({token, user: adminUser});
      return;
    }

    const db = loadDatabase();

    // 2. Doctor
    const doctor = db.doctors.find(
      (d) => (d.normalizedEmail || normalizeEmail(d.email)) === normEmail,
    );
    if (doctor) {
      if (doctor.status === 'suspended') {
        res.status(403).json({
          error:
            "Ce compte médecin est actuellement suspendu par l'administrateur.",
        });
        return;
      }
      const passwordMatches =
        verifyPassword(password, doctor.passwordHash) ||
        (trimmedPassword !== password &&
          verifyPassword(trimmedPassword, doctor.passwordHash));
      if (!passwordMatches) {
        res.status(401).json({error: 'Mot de passe incorrect.'});
        return;
      }
      const docUser: AuthUser = {
        id: doctor.id,
        role: 'doctor',
        name: doctor.name,
        email: doctor.email,
        category: doctor.category,
      };
      const token = signToken(docUser);
      res.json({token, user: docUser});
      return;
    }

    // 3. Patient
    const patient = db.patients.find(
      (p) => (p.normalizedEmail || normalizeEmail(p.email)) === normEmail,
    );
    const patientPasswordMatches =
      patient &&
      (verifyPassword(password, patient.passwordHash) ||
        (trimmedPassword !== password &&
          verifyPassword(trimmedPassword, patient.passwordHash)));
    if (!patient || !patientPasswordMatches) {
      if (!patient && IS_VERCEL && !hasRemoteDb()) {
        res.status(503).json({
          error:
            "Base de données non configurée sur Vercel : connectez Upstash Redis / Vercel KV, Redis (REDIS_URL) ou Postgres / Neon (POSTGRES_URL / DATABASE_URL) dans Vercel Storage puis redéployez.",
        });
        return;
      }
      res
        .status(401)
        .json({error: 'Adresse e-mail ou mot de passe incorrect.'});
      return;
    }

    if ((patient.status || 'active') === 'suspended') {
      res.status(403).json({
        error:
          "Ce compte utilisateur a été bloqué par l'administrateur.",
      });
      return;
    }

    const patientUser: AuthUser = {
      id: patient.id,
      role: 'patient',
      name: patient.name,
      email: patient.email,
      phone: patient.phone,
    };

    const token = signToken(patientUser);
    res.json({token, user: patientUser});
  });

  app.get('/api/auth/me', (req, res) => {
    const user = getAuthUser(req);
    if (!user) {
      res.status(401).json({error: 'Session expirée ou invalide.'});
      return;
    }
    res.json({user});
  });

  app.post('/api/auth/logout', (_req, res) => {
    res.json({ok: true});
  });

  // --- FILE UPLOAD ---
  app.post('/api/upload', requireAuth(), upload.single('file'), (req, res) => {
    if (!req.file) {
      res.status(400).json({error: 'Aucun fichier reçu.'});
      return;
    }

    if (IS_VERCEL && req.file.buffer) {
      const mime = req.file.mimetype || 'application/octet-stream';
      const base64 = req.file.buffer.toString('base64');
      res.json({
        url: `data:${mime};base64,${base64}`,
        name: req.file.originalname,
        mimeType: mime,
        size: req.file.size,
      });
      return;
    }

    res.json({
      url: `/uploads/${req.file.filename}`,
      name: req.file.originalname,
      mimeType: req.file.mimetype,
      size: req.file.size,
    });
  });

  // --- SUPER ADMIN ENDPOINTS ---
  app.get('/api/admin/doctors', requireAuth(['admin']), (_req, res) => {
    const db = loadDatabase();
    const doctors = db.doctors.map((d) => ({
      id: d.id,
      name: d.name,
      email: d.email,
      category: d.category,
      status: d.status,
      createdAt: d.createdAt,
      plainPassword: d.plainPassword,
    }));
    res.json({doctors});
  });

  app.post('/api/admin/doctors', requireAuth(['admin']), async (req, res) => {
    const {name, category, email, password} = req.body as {
      name?: string;
      category?: MedicalCategoryId;
      email?: string;
      password?: string;
    };

    if (!name?.trim() || !category || !email?.trim() || !password?.trim()) {
      res.status(400).json({
        error:
          'Veuillez renseigner le nom du médecin, sa catégorie, son e-mail et son mot de passe.',
      });
      return;
    }

    const cleanPassword = password.trim();
    if (cleanPassword.length < 6) {
      res.status(400).json({
        error: 'Le mot de passe du médecin doit contenir au moins 6 caractères.',
      });
      return;
    }

    if (IS_VERCEL && !hasRemoteDb()) {
      res.status(503).json({
        error:
          "Base de données non configurée sur Vercel : connectez Upstash Redis / Vercel KV, Redis (REDIS_URL) ou Postgres / Neon (POSTGRES_URL / DATABASE_URL) dans Vercel Storage puis redéployez.",
      });
      return;
    }

    const normEmail = normalizeEmail(email);
    const db = loadDatabase();

    if (
      normEmail === SUPER_ADMIN_EMAIL ||
      db.patients.some((p) => (p.normalizedEmail || normalizeEmail(p.email)) === normEmail) ||
      db.doctors.some((d) => (d.normalizedEmail || normalizeEmail(d.email)) === normEmail)
    ) {
      res.status(409).json({
        error: "Cette adresse e-mail est déjà utilisée sur la plateforme.",
      });
      return;
    }

    const newDoctor: StoredDoctor = {
      id: `doc-${crypto.randomUUID()}`,
      name: name.trim(),
      email: email.trim(),
      normalizedEmail: normEmail,
      category,
      status: 'active',
      passwordHash: hashPassword(cleanPassword),
      plainPassword: cleanPassword,
      createdAt: new Date().toISOString(),
    };

    db.doctors.push(newDoctor);
    const saved = await saveDatabase(db, 'accounts');
    if (!saved) {
      db.doctors.pop();
      res.status(503).json({
        error:
          "Erreur de sauvegarde distante sur Vercel : impossible d'enregistrer le compte médecin.",
      });
      return;
    }

    broadcastEvent('sync', {scope: 'admin'}, (u) => u.role === 'admin');

    res.status(201).json({
      doctor: {
        id: newDoctor.id,
        name: newDoctor.name,
        email: newDoctor.email,
        category: newDoctor.category,
        status: newDoctor.status,
        createdAt: newDoctor.createdAt,
        plainPassword: newDoctor.plainPassword,
      },
    });
  });

  app.patch('/api/admin/doctors/:id', requireAuth(['admin']), async (req, res) => {
    const {id} = req.params;
    const {status, category, password} = req.body as {
      status?: 'active' | 'suspended';
      category?: MedicalCategoryId;
      password?: string;
    };

    const db = loadDatabase();
    const doctor = db.doctors.find((d) => d.id === id);
    if (!doctor) {
      res.status(404).json({error: 'Médecin introuvable.'});
      return;
    }

    if (status) doctor.status = status;
    if (category) doctor.category = category;
    if (password && password.trim().length >= 6) {
      doctor.passwordHash = hashPassword(password.trim());
      doctor.plainPassword = password.trim();
    }

    await saveDatabase(db, 'accounts');
    broadcastEvent('sync', {scope: 'admin'}, (u) => u.role === 'admin');

    res.json({
      doctor: {
        id: doctor.id,
        name: doctor.name,
        email: doctor.email,
        category: doctor.category,
        status: doctor.status,
        createdAt: doctor.createdAt,
        plainPassword: doctor.plainPassword,
      },
    });
  });

  app.delete('/api/admin/doctors/:id', requireAuth(['admin']), async (req, res) => {
    const {id} = req.params;
    const db = loadDatabase();
    const index = db.doctors.findIndex((d) => d.id === id);
    if (index === -1) {
      res.status(404).json({error: 'Médecin introuvable.'});
      return;
    }
    db.doctors.splice(index, 1);
    await saveDatabase(db, 'accounts');
    broadcastEvent('sync', {scope: 'admin'}, (u) => u.role === 'admin');
    res.json({ok: true});
  });

  app.get('/api/admin/patients', requireAuth(['admin']), (_req, res) => {
    const db = loadDatabase();
    const patients: PatientRecord[] = db.patients.map((p) => ({
      id: p.id,
      name: p.name,
      email: p.email,
      phone: p.phone,
      status: p.status || 'active',
      createdAt: p.createdAt,
    }));
    res.json({patients});
  });

  app.patch('/api/admin/patients/:id', requireAuth(['admin']), async (req, res) => {
    const {id} = req.params;
    const {status} = req.body as {status?: AccountStatus};
    if (status !== 'active' && status !== 'suspended') {
      res.status(400).json({error: 'Statut de compte invalide.'});
      return;
    }

    const db = loadDatabase();
    const patient = db.patients.find((p) => p.id === id);
    if (!patient) {
      res.status(404).json({error: 'Compte utilisateur introuvable.'});
      return;
    }

    patient.status = status;
    await saveDatabase(db, 'accounts');
    broadcastEvent('sync', {scope: 'admin'}, (u) => u.role === 'admin');

    res.json({
      patient: {
        id: patient.id,
        name: patient.name,
        email: patient.email,
        phone: patient.phone,
        status: patient.status,
        createdAt: patient.createdAt,
      },
    });
  });

  app.delete('/api/admin/patients/:id', requireAuth(['admin']), async (req, res) => {
    const {id} = req.params;
    const db = loadDatabase();
    const index = db.patients.findIndex((p) => p.id === id);
    if (index === -1) {
      res.status(404).json({error: 'Compte utilisateur introuvable.'});
      return;
    }
    db.patients.splice(index, 1);
    await saveDatabase(db, 'accounts');
    broadcastEvent('sync', {scope: 'admin'}, (u) => u.role === 'admin');
    res.json({ok: true});
  });

  function resolveReportedAccountStatus(
    db: DatabaseSchema,
    role: 'doctor' | 'patient',
    id: string,
  ): AccountStatus | 'deleted' {
    if (role === 'doctor') {
      const doc = db.doctors.find((d) => d.id === id);
      return doc ? doc.status : 'deleted';
    }
    const pat = db.patients.find((p) => p.id === id);
    return pat ? pat.status || 'active' : 'deleted';
  }

  app.get('/api/admin/reports', requireAuth(['admin']), (_req, res) => {
    const db = loadDatabase();
    const reports = [...db.reports]
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      )
      .map((r) => ({
        ...r,
        reportedAccountStatus: resolveReportedAccountStatus(
          db,
          r.reportedRole,
          r.reportedId,
        ),
      }));
    res.json({reports});
  });

  app.get('/api/admin/reports/:id/inspect', requireAuth(['admin']), (req, res) => {
    const {id} = req.params;
    const db = loadDatabase();
    const report = db.reports.find((r) => r.id === id);
    if (!report) {
      res.status(404).json({error: 'Signalement introuvable.'});
      return;
    }

    const dossier = report.dossierId
      ? db.dossiers.find((d) => d.id === report.dossierId) || null
      : null;

    const targetResponse =
      dossier && report.responseId
        ? dossier.responses.find((r) => r.id === report.responseId) || null
        : null;

    const consultation = report.consultationId
      ? db.consultations.find((c) => c.id === report.consultationId) || null
      : report.dossierId
        ? db.consultations.find((c) => c.dossierId === report.dossierId) || null
        : null;

    res.json({
      report,
      reportedAccountStatus: resolveReportedAccountStatus(
        db,
        report.reportedRole,
        report.reportedId,
      ),
      dossier,
      targetResponse,
      consultation,
    });
  });

  app.patch('/api/admin/reports/:id', requireAuth(['admin']), async (req, res) => {
    const {id} = req.params;
    const {status, adminNote} = req.body as {
      status?: ReportStatus;
      adminNote?: string;
    };

    const db = loadDatabase();
    const report = db.reports.find((r) => r.id === id);
    if (!report) {
      res.status(404).json({error: 'Signalement introuvable.'});
      return;
    }

    if (status === 'en_attente' || status === 'examine' || status === 'resolu') {
      report.status = status;
    }
    if (typeof adminNote === 'string') {
      report.adminNote = adminNote.trim();
    }
    report.updatedAt = new Date().toISOString();

    await saveDatabase(db, 'clinical');
    broadcastEvent('sync', {scope: 'admin'}, (u) => u.role === 'admin');
    res.json({
      report: {
        ...report,
        reportedAccountStatus: resolveReportedAccountStatus(
          db,
          report.reportedRole,
          report.reportedId,
        ),
      },
    });
  });

  app.get('/api/admin/overview', requireAuth(['admin']), (_req, res) => {
    const db = loadDatabase();
    const suspendedDoctors = db.doctors.filter((d) => d.status === 'suspended').length;
    const suspendedPatients = db.patients.filter(
      (p) => (p.status || 'active') === 'suspended',
    ).length;

    res.json({
      totalDoctors: db.doctors.length,
      activeDoctors: db.doctors.filter((d) => d.status === 'active').length,
      totalPatients: db.patients.length,
      totalDossiers: db.dossiers.length,
      totalConsultations: db.consultations.length,
      pendingReports: db.reports.filter((r) => r.status === 'en_attente').length,
      suspendedAccounts: suspendedDoctors + suspendedPatients,
      dossiers: db.dossiers.map((d) => ({
        id: d.id,
        referenceCode: d.referenceCode,
        patientName: d.patientName,
        category: d.category,
        status: d.status,
        createdAt: d.createdAt,
      })),
    });
  });

  // --- MUTUAL REPORTING (PATIENT <-> DOCTOR -> SUPER ADMIN) ---
  app.post('/api/reports', requireAuth(['patient', 'doctor']), async (req, res) => {
    const user = (req as express.Request & {authUser: AuthUser}).authUser;
    const {
      reportedRole,
      reportedId,
      targetType,
      dossierId,
      responseId,
      consultationId,
      reason,
      details,
    } = req.body as {
      reportedRole?: 'doctor' | 'patient';
      reportedId?: string;
      targetType?: ReportTargetType;
      dossierId?: string | null;
      responseId?: string | null;
      consultationId?: string | null;
      reason?: string;
      details?: string;
    };

    if (!reportedRole || !reportedId || !targetType || !reason?.trim() || !details?.trim()) {
      res.status(400).json({
        error: 'Veuillez préciser le motif et les détails du signalement.',
      });
      return;
    }

    const db = loadDatabase();

    let reportedName = '';
    let reportedEmail = '';
    let reportedCategory: MedicalCategoryId | undefined;
    let resolvedDossierId = dossierId || null;

    if (user.role === 'patient') {
      if (reportedRole !== 'doctor') {
        res.status(403).json({error: 'Un patient ne peut signaler qu’un médecin.'});
        return;
      }

      const dossier = dossierId
        ? db.dossiers.find((d) => d.id === dossierId && d.patientId === user.id)
        : null;
      const consultation = consultationId
        ? db.consultations.find((c) => c.id === consultationId && c.patientId === user.id)
        : null;

      if (!dossier && !consultation) {
        res.status(403).json({error: 'Élément signalé non associé à votre compte.'});
        return;
      }
      if (!resolvedDossierId && consultation?.dossierId) {
        resolvedDossierId = consultation.dossierId;
      }

      const docRecord = db.doctors.find((d) => d.id === reportedId);
      const respRecord = dossier?.responses.find((r) => r.id === responseId && r.doctorId === reportedId);

      reportedName = docRecord?.name || respRecord?.doctorName || consultation?.doctorName || 'Médecin';
      reportedEmail = docRecord?.email || '';
      reportedCategory = docRecord?.category || respRecord?.doctorCategory || consultation?.doctorCategory;
    } else {
      if (reportedRole !== 'patient') {
        res.status(403).json({error: 'Un médecin ne peut signaler qu’un patient.'});
        return;
      }

      const dossier = dossierId
        ? db.dossiers.find((d) => d.id === dossierId && d.category === user.category)
        : null;
      const consultation = consultationId
        ? db.consultations.find((c) => c.id === consultationId && c.doctorCategory === user.category)
        : null;

      if (!dossier && !consultation) {
        res.status(403).json({error: 'Ce patient n’appartient pas à votre spécialité.'});
        return;
      }
      if (!resolvedDossierId && consultation?.dossierId) {
        resolvedDossierId = consultation.dossierId;
      }

      const patRecord = db.patients.find((p) => p.id === reportedId);
      reportedName = patRecord?.name || dossier?.patientName || consultation?.patientName || 'Patient';
      reportedEmail = patRecord?.email || dossier?.patientEmail || consultation?.patientEmail || '';
    }

    const now = new Date().toISOString();
    const newReport: ModerationReport = {
      id: `rep-${crypto.randomUUID()}`,
      referenceCode: generateReferenceCode('SIG'),
      reporterId: user.id,
      reporterRole: user.role === 'doctor' ? 'doctor' : 'patient',
      reporterName: user.name,
      reporterEmail: user.email,
      reportedId,
      reportedRole,
      reportedName,
      reportedEmail,
      reportedCategory,
      targetType,
      dossierId: resolvedDossierId,
      responseId: responseId || null,
      consultationId: consultationId || null,
      reason: reason.trim(),
      details: details.trim(),
      status: 'en_attente',
      createdAt: now,
      updatedAt: now,
    };

    db.reports.push(newReport);
    await saveDatabase(db, 'clinical');

    broadcastEvent('sync', {scope: 'admin', reportId: newReport.id}, (u) => u.role === 'admin');
    res.status(201).json({report: newReport});
  });

  // --- PATIENT ENDPOINTS ---
  app.get('/api/dossiers', requireAuth(['patient']), (req, res) => {
    const user = (req as express.Request & {authUser: AuthUser}).authUser;
    const db = loadDatabase();
    const dossiers = db.dossiers
      .filter((d) => d.patientId === user.id)
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    res.json({dossiers});
  });

  app.post('/api/dossiers', requireAuth(['patient']), async (req, res) => {
    const user = (req as express.Request & {authUser: AuthUser}).authUser;
    const {
      category,
      anatomicalZone,
      symptoms,
      healthDetails,
      mriImages,
      documents,
      videoUrl,
    } = req.body as {
      category?: MedicalCategoryId;
      anatomicalZone?: string;
      symptoms?: string;
      healthDetails?: string;
      mriImages?: Array<{url: string; name: string; mimeType?: string}>;
      documents?: Array<{url: string; name: string; mimeType?: string}>;
      videoUrl?: string | null;
    };

    if (!category) {
      res.status(400).json({error: 'Veuillez choisir une catégorie médicale.'});
      return;
    }

    const cleanSymptoms = (symptoms || '').trim();
    const cleanDetails = (healthDetails || '').trim();
    const cleanMri = Array.isArray(mriImages) ? mriImages : [];
    const cleanDocs = Array.isArray(documents) ? documents : [];
    const cleanVideo = videoUrl || null;

    const hasAnyContent =
      Boolean(cleanSymptoms) ||
      Boolean(cleanDetails) ||
      cleanMri.length > 0 ||
      cleanDocs.length > 0 ||
      Boolean(cleanVideo);

    if (!hasAnyContent) {
      res.status(400).json({
        error:
          'Veuillez fournir au moins un élément : une description écrite, une image IRM/Radio, un document ou une vidéo explicative.',
      });
      return;
    }

    const db = loadDatabase();
    const now = new Date().toISOString();

    const newDossier: MedicalDossier = {
      id: `dos-${crypto.randomUUID()}`,
      referenceCode: generateReferenceCode('MED'),
      patientId: user.id,
      patientName: user.name,
      patientEmail: user.email,
      patientPhone: user.phone || '',
      category,
      anatomicalZone: (anatomicalZone || '').trim(),
      symptoms: cleanSymptoms,
      healthDetails: cleanDetails,
      mriImages: cleanMri,
      documents: cleanDocs,
      videoUrl: cleanVideo,
      status: 'en_attente',
      responses: [],
      createdAt: now,
      updatedAt: now,
    };

    db.dossiers.push(newDossier);
    await saveDatabase(db, 'clinical');

    // Instant real-time broadcast to doctors in this category, the patient, and admin
    broadcastEvent(
      'sync',
      {scope: 'dossier', category: newDossier.category},
      (u) =>
        u.role === 'admin' ||
        (u.role === 'patient' && u.id === user.id) ||
        (u.role === 'doctor' && u.category === newDossier.category),
    );

    res.status(201).json({dossier: newDossier});
  });

  app.get('/api/consultations', requireAuth(['patient']), (req, res) => {
    const user = (req as express.Request & {authUser: AuthUser}).authUser;
    const db = loadDatabase();
    const consultations = db.consultations
      .filter((c) => c.patientId === user.id)
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    res.json({consultations});
  });

  app.get('/api/history', requireAuth(['patient']), (req, res) => {
    const user = (req as express.Request & {authUser: AuthUser}).authUser;
    const db = loadDatabase();
    const history = buildHistoryForPatient(db, user.id);
    res.json({history});
  });

  // --- DOCTOR ENDPOINTS ---
  app.get('/api/doctor/dossiers', requireAuth(['doctor']), (req, res) => {
    const user = (req as express.Request & {authUser: AuthUser}).authUser;
    const db = loadDatabase();
    const dossiers = db.dossiers
      .filter((d) => d.category === user.category)
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    res.json({dossiers});
  });

  app.get(
    '/api/doctor/patients/:patientId/history',
    requireAuth(['doctor']),
    (req, res) => {
      const user = (req as express.Request & {authUser: AuthUser}).authUser;
      const {patientId} = req.params;
      const db = loadDatabase();
      const hasDossierInCategory = db.dossiers.some(
        (d) => d.patientId === patientId && d.category === user.category,
      );
      if (!hasDossierInCategory) {
        res.status(403).json({
          error:
            'Ce patient ne possède pas de dossier dans votre catégorie médicale.',
        });
        return;
      }
      const history = buildHistoryForPatient(db, patientId, user.category);
      res.json({history});
    },
  );

  app.post(
    '/api/doctor/dossiers/:id/respond',
    requireAuth(['doctor']),
    async (req, res) => {
      const user = (req as express.Request & {authUser: AuthUser}).authUser;
      const {id} = req.params;
      const {textResponse, audioUrl, videoUrl, status} = req.body as {
        textResponse?: string;
        audioUrl?: string | null;
        videoUrl?: string | null;
        status?: DossierStatus;
      };

      const cleanText = (textResponse || '').trim();
      const cleanAudio = audioUrl || null;
      const cleanVideo = videoUrl || null;

      if (!cleanText && !cleanAudio && !cleanVideo) {
        res.status(400).json({
          error:
            'Veuillez fournir au moins une réponse écrite, un message vocal ou une vidéo explicative.',
        });
        return;
      }

      const db = loadDatabase();
      const dossier = db.dossiers.find((d) => d.id === id);
      if (!dossier) {
        res.status(404).json({error: 'Dossier médical introuvable.'});
        return;
      }

      if (dossier.category !== user.category) {
        res.status(403).json({
          error:
            'Vous ne pouvez répondre qu’aux dossiers de votre catégorie médicale.',
        });
        return;
      }

      const newResponse: DoctorResponse = {
        id: `resp-${crypto.randomUUID()}`,
        doctorId: user.id,
        doctorName: user.name,
        doctorCategory: user.category!,
        textResponse: cleanText,
        audioUrl: cleanAudio,
        videoUrl: cleanVideo,
        createdAt: new Date().toISOString(),
      };

      dossier.responses.push(newResponse);
      dossier.status = status || 'traite';
      dossier.updatedAt = new Date().toISOString();
      await saveDatabase(db, 'clinical');

      // Instant push to that specific patient & category doctors
      broadcastEvent(
        'sync',
        {scope: 'response', dossierId: dossier.id},
        (u) =>
          (u.role === 'patient' && u.id === dossier.patientId) ||
          (u.role === 'doctor' && u.category === dossier.category),
      );

      res.status(201).json({dossier, response: newResponse});
    },
  );

  app.get('/api/doctor/consultations', requireAuth(['doctor']), (req, res) => {
    const user = (req as express.Request & {authUser: AuthUser}).authUser;
    const db = loadDatabase();
    const consultations = db.consultations
      .filter((c) => c.doctorCategory === user.category)
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    res.json({consultations});
  });

  app.post('/api/doctor/consultations', requireAuth(['doctor']), async (req, res) => {
    const user = (req as express.Request & {authUser: AuthUser}).authUser;
    const {
      patientId,
      dossierId,
      appointmentDate,
      appointmentTime,
      clinicLocation,
      itemsToBring,
      doctorNotes,
      handwrittenSignature,
      signatureImageUrl,
    } = req.body as {
      patientId?: string;
      dossierId?: string | null;
      appointmentDate?: string;
      appointmentTime?: string;
      clinicLocation?: string;
      itemsToBring?: string[];
      doctorNotes?: string;
      handwrittenSignature?: string;
      signatureImageUrl?: string | null;
    };

    if (!patientId || !appointmentDate?.trim() || !appointmentTime?.trim()) {
      res.status(400).json({
        error:
          'Veuillez sélectionner le patient et préciser la date et l’heure du rendez-vous.',
      });
      return;
    }

    const db = loadDatabase();
    const patient = db.patients.find((p) => p.id === patientId);
    const fallbackDossier = dossierId
      ? db.dossiers.find((d) => d.id === dossierId)
      : db.dossiers.find((d) => d.patientId === patientId);

    const pName = patient?.name || fallbackDossier?.patientName;
    const pPhone = patient?.phone || fallbackDossier?.patientPhone || '';
    const pEmail = patient?.email || fallbackDossier?.patientEmail || '';

    if (!pName) {
      res.status(404).json({error: 'Patient introuvable.'});
      return;
    }

    const cleanItems = Array.isArray(itemsToBring)
      ? itemsToBring.map((i) => i.trim()).filter(Boolean)
      : [];

    if (cleanItems.length === 0 && !(doctorNotes || '').trim()) {
      res.status(400).json({
        error:
          'Veuillez indiquer les documents/éléments à apporter ou des consignes pour la consultation réelle.',
      });
      return;
    }

    const cleanSignatureImg =
      typeof signatureImageUrl === 'string' &&
      signatureImageUrl.startsWith('data:image/') &&
      signatureImageUrl.length < 500_000
        ? signatureImageUrl
        : null;

    const newSheet: ConsultationSheet = {
      id: `con-${crypto.randomUUID()}`,
      referenceCode: generateReferenceCode('CON'),
      patientId,
      patientName: pName,
      patientPhone: pPhone,
      patientEmail: pEmail,
      dossierId: dossierId || null,
      doctorId: user.id,
      doctorName: user.name,
      doctorCategory: user.category!,
      appointmentDate: appointmentDate.trim(),
      appointmentTime: appointmentTime.trim(),
      clinicLocation: (
        clinicLocation || 'Cabinet Médical Dr.Med Rayen Bouazizi'
      ).trim(),
      itemsToBring: cleanItems,
      doctorNotes: (doctorNotes || '').trim(),
      handwrittenSignature: (handwrittenSignature || user.name).trim(),
      signatureImageUrl: cleanSignatureImg,
      createdAt: new Date().toISOString(),
    };

    db.consultations.push(newSheet);

    if (dossierId) {
      const dossier = db.dossiers.find((d) => d.id === dossierId);
      if (dossier && dossier.category === user.category) {
        dossier.status = 'consultation_requise';
        dossier.updatedAt = new Date().toISOString();
      }
    }

    await saveDatabase(db, 'clinical');

    broadcastEvent(
      'sync',
      {scope: 'consultation', consultationId: newSheet.id},
      (u) =>
        u.role === 'admin' ||
        (u.role === 'patient' && u.id === patientId) ||
        (u.role === 'doctor' && u.category === user.category),
    );

    res.status(201).json({consultation: newSheet});
  });

  return app;
}
