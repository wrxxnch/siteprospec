import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import type {
  AllowedUser,
  ProspectHistoryEvent,
  ProspectPreview,
  UserRole,
} from '../types.ts';
import type { HtmlTemplateExample, GeneratedSiteProposal } from '../types/siteprospec.ts';
import { buildStandaloneHtml } from '../services/htmlExporter.ts';

const FIREBASE_PROJECT_ID = 'gen-lang-client-0681008616';
const FIRESTORE_BASE_URL = `https://firestore.googleapis.com/v1/projects/${FIREBASE_PROJECT_ID}/databases/(default)/documents`;
const ROOT_ADMIN_EMAILS = [
  'jeanpierreowner@gmail.com',
  'mrplayboyhacker@gmail.com',
];

const PUBLIC_PREVIEWS_COL = 'siteprospec_public_previews';
const ALLOWED_USERS_COL = 'siteprospec_allowed_users';
const PROSPECTS_COL = 'siteprospec_prospects';
const HISTORY_COL = 'siteprospec_history';
const HTML_EXAMPLES_COL = 'siteprospec_html_examples';

const VALID_TOKEN_RE = /^[a-zA-Z0-9_-]{6,32}$/;
const MAX_TEMP_PREVIEWS = 250;
const MAX_HTML_LENGTH = 3_000_000;
const IS_VERCEL = Boolean(process.env.VERCEL);
const FS_REST_TIMEOUT_MS = 1200;
const MAX_FIRESTORE_DOC_BYTES = 850_000;

const DATA_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), 'siteprospec-data')
  : path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'siteprospec-store.json');

interface StoreData {
  allowedUsers: AllowedUser[];
  prospects: ProspectPreview[];
  history: ProspectHistoryEvent[];
  htmlExamples: HtmlTemplateExample[];
}

function normalizeEmail(email: string | undefined | null): string {
  return (email ?? '').trim().toLowerCase();
}

function isRootAdmin(email: string): boolean {
  return ROOT_ADMIN_EMAILS.includes(normalizeEmail(email));
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function ensureStore(): StoreData {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(STORE_PATH)) {
      const initial: StoreData = {
        allowedUsers: [],
        prospects: [],
        history: [],
        htmlExamples: [],
      };
      fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), 'utf8');
      return initial;
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    return {
      allowedUsers: Array.isArray(parsed.allowedUsers) ? parsed.allowedUsers : [],
      prospects: Array.isArray(parsed.prospects) ? parsed.prospects : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
      htmlExamples: Array.isArray(parsed.htmlExamples) ? parsed.htmlExamples : [],
    };
  } catch {
    return { allowedUsers: [], prospects: [], history: [], htmlExamples: [] };
  }
}

const store: StoreData = ensureStore();

function saveStore(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
  } catch {
    // Non-fatal in read-only / ephemeral serverless runtimes
  }
}

// --- Firestore REST helpers for stateless synchronization ---
type FirestoreValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { arrayValue: { values?: FirestoreValue[] } }
  | { mapValue: { fields?: Record<string, FirestoreValue> } };

function toFirestoreValue(val: unknown): FirestoreValue {
  if (val === null || val === undefined) {
    return { nullValue: null };
  }
  if (typeof val === 'boolean') {
    return { booleanValue: val };
  }
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return { integerValue: '0' };
    return Number.isInteger(val)
      ? { integerValue: String(val) }
      : { doubleValue: val };
  }
  if (typeof val === 'string') {
    return { stringValue: val };
  }
  if (Array.isArray(val)) {
    return { arrayValue: { values: val.map((item) => toFirestoreValue(item)) } };
  }
  if (typeof val === 'object') {
    return {
      mapValue: {
        fields: toFirestoreFields(val as Record<string, unknown>),
      },
    };
  }
  return { stringValue: String(val) };
}

function toFirestoreFields(obj: Record<string, unknown>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    fields[k] = toFirestoreValue(v);
  }
  return fields;
}

function fromFirestoreValue(val: FirestoreValue | undefined): unknown {
  if (!val || typeof val !== 'object') return undefined;
  if ('nullValue' in val) return null;
  if ('booleanValue' in val) return val.booleanValue;
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('stringValue' in val) return val.stringValue;
  if ('arrayValue' in val) {
    return Array.isArray(val.arrayValue?.values)
      ? val.arrayValue.values.map((v) => fromFirestoreValue(v))
      : [];
  }
  if ('mapValue' in val) {
    return fromFirestoreFields(val.mapValue?.fields);
  }
  return undefined;
}

function fromFirestoreFields(
  fields: Record<string, FirestoreValue> | undefined
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!fields || typeof fields !== 'object') return out;
  for (const [k, v] of Object.entries(fields)) {
    const decoded = fromFirestoreValue(v);
    if (decoded !== undefined) {
      out[k] = decoded;
    }
  }
  return out;
}

let firestoreMissingUntil = 0;

function isFirestoreKnownMissing(): boolean {
  return Date.now() < firestoreMissingUntil;
}

async function inspectFirestoreMissing(res: globalThis.Response): Promise<void> {
  if (res.status === 404) {
    const text = await res.text().catch(() => '');
    if (text.includes('does not exist') || text.includes('NOT_FOUND')) {
      firestoreMissingUntil = Date.now() + 60_000;
    }
  }
}

async function fsRestGetDoc<T>(
  collectionName: string,
  docId: string,
  bearerToken?: string
): Promise<T | null> {
  if (isFirestoreKnownMissing()) return null;
  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
    const res = await fetch(
      `${FIRESTORE_BASE_URL}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`,
      { headers, signal: AbortSignal.timeout(FS_REST_TIMEOUT_MS) }
    );
    if (!res.ok) {
      await inspectFirestoreMissing(res);
      return null;
    }
    firestoreMissingUntil = 0;
    const json = (await res.json()) as { fields?: Record<string, FirestoreValue> };
    if (!json.fields) return null;
    return fromFirestoreFields(json.fields) as T;
  } catch {
    return null;
  }
}

async function fsRestSetDoc(
  collectionName: string,
  docId: string,
  data: object,
  bearerToken?: string
): Promise<boolean> {
  if (isFirestoreKnownMissing()) return false;
  try {
    const payloadStr = JSON.stringify({
      fields: toFirestoreFields(data as Record<string, unknown>),
    });
    if (Buffer.byteLength(payloadStr, 'utf8') > MAX_FIRESTORE_DOC_BYTES) {
      return false;
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
    const res = await fetch(
      `${FIRESTORE_BASE_URL}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`,
      {
        method: 'PATCH',
        headers,
        body: payloadStr,
        signal: AbortSignal.timeout(FS_REST_TIMEOUT_MS),
      }
    );
    if (!res.ok) {
      await inspectFirestoreMissing(res);
      return false;
    }
    firestoreMissingUntil = 0;
    return true;
  } catch {
    return false;
  }
}

async function fsRestDeleteDoc(
  collectionName: string,
  docId: string,
  bearerToken?: string
): Promise<boolean> {
  if (isFirestoreKnownMissing()) return false;
  try {
    const headers: Record<string, string> = {};
    if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
    const res = await fetch(
      `${FIRESTORE_BASE_URL}/${encodeURIComponent(collectionName)}/${encodeURIComponent(docId)}`,
      {
        method: 'DELETE',
        headers,
        signal: AbortSignal.timeout(FS_REST_TIMEOUT_MS),
      }
    );
    if (!res.ok) {
      await inspectFirestoreMissing(res);
      return false;
    }
    firestoreMissingUntil = 0;
    return true;
  } catch {
    return false;
  }
}

async function fsRestListDocs<T>(
  collectionName: string,
  bearerToken?: string
): Promise<T[] | null> {
  if (isFirestoreKnownMissing()) return null;
  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (bearerToken) headers.Authorization = `Bearer ${bearerToken}`;
    const res = await fetch(
      `${FIRESTORE_BASE_URL}/${encodeURIComponent(collectionName)}?pageSize=200`,
      { headers, signal: AbortSignal.timeout(FS_REST_TIMEOUT_MS) }
    );
    if (!res.ok) {
      await inspectFirestoreMissing(res);
      return null;
    }
    firestoreMissingUntil = 0;
    const json = (await res.json()) as {
      documents?: Array<{ fields?: Record<string, FirestoreValue> }>;
    };
    if (!Array.isArray(json.documents)) return [];
    return json.documents
      .filter((d) => Boolean(d.fields))
      .map((d) => fromFirestoreFields(d.fields) as T);
  } catch {
    return null;
  }
}

function mirrorTasks(tasks: Array<Promise<unknown>>): Promise<void> {
  if (!IS_VERCEL) {
    // Persistent Express server responds immediately while syncing Firestore asynchronously
    void Promise.allSettled(tasks);
    return Promise.resolve();
  }
  return Promise.allSettled(tasks).then(() => undefined);
}

// Cache Google SecureToken x509 certificates for cryptographic Firebase ID Token verification
let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getFirebaseCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
    { signal: AbortSignal.timeout(4500) }
  );
  if (!resp.ok) {
    throw new Error('Falha ao obter certificados públicos do Firebase Auth.');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = (await resp.json()) as Record<string, string>;
  certsExpiresAt = now + maxAgeSec * 1000;
  return cachedCerts;
}

function base64UrlDecode(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

interface VerifiedTokenPayload {
  uid: string;
  email: string;
  name: string;
  rawToken: string;
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedTokenPayload> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Token JWT inválido.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Algoritmo ou chave do token não suportados.');
  }

  const certs = await getFirebaseCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Certificado do token não encontrado.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();

  const signature = base64UrlDecode(sigB64);
  if (!verifier.verify(certPem, signature)) {
    throw new Error('Assinatura do token Firebase inválida.');
  }

  const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    email?: string;
    name?: string;
  };

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Sessão expirada. Faça login novamente.');
  }
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('Token pertence a outro projeto Firebase.');
  }
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
    throw new Error('Emissor do token inválido.');
  }
  if (!payload.sub || !payload.email) {
    throw new Error('Token não contém e-mail verificado.');
  }

  return {
    uid: payload.sub,
    email: normalizeEmail(payload.email),
    name: payload.name || normalizeEmail(payload.email).split('@')[0],
    rawToken: token,
  };
}

function resolveUserRole(email: string): { authorized: boolean; role: UserRole } {
  const normalized = normalizeEmail(email);
  if (isRootAdmin(normalized)) {
    return { authorized: true, role: 'root_admin' };
  }
  const entry = store.allowedUsers.find(
    (u) => normalizeEmail(u.email) === normalized && u.active
  );
  if (!entry) {
    return { authorized: false, role: 'operator' };
  }
  return { authorized: true, role: entry.role };
}

interface AuthedRequest extends Request {
  authUser?: VerifiedTokenPayload & { role: UserRole; authorized: boolean };
}

let lastAllowedSyncAt = 0;
let lastProspectsSyncAt = 0;
const SYNC_CACHE_TTL_MS = 30_000;

async function syncAllowedUsersFromFirestoreIfNeeded(
  rawToken: string,
  force = false
): Promise<void> {
  if (isFirestoreKnownMissing()) return;
  const now = Date.now();
  if (!force && now - lastAllowedSyncAt < SYNC_CACHE_TTL_MS) {
    return;
  }
  const remoteUsers = await fsRestListDocs<AllowedUser>(ALLOWED_USERS_COL, rawToken);
  lastAllowedSyncAt = Date.now();
  if (!remoteUsers) return;
  for (const incoming of remoteUsers) {
    if (!incoming?.email || !isValidEmail(incoming.email)) continue;
    const email = normalizeEmail(incoming.email);
    if (isRootAdmin(email)) continue;
    const idx = store.allowedUsers.findIndex((u) => normalizeEmail(u.email) === email);
    if (idx === -1 || (Number(incoming.addedAt) || 0) >= store.allowedUsers[idx].addedAt) {
      const normalizedRecord: AllowedUser = {
        email,
        role: incoming.role === 'admin' ? 'admin' : 'operator',
        active: Boolean(incoming.active),
        addedBy: normalizeEmail(incoming.addedBy),
        addedAt: Number(incoming.addedAt) || Date.now(),
        note: typeof incoming.note === 'string' ? incoming.note.slice(0, 140) : '',
      };
      if (idx === -1) store.allowedUsers.push(normalizedRecord);
      else store.allowedUsers[idx] = normalizedRecord;
    }
  }
  saveStore();
}

async function resolveUserAccessWithFirestore(
  email: string,
  rawToken: string
): Promise<{ authorized: boolean; role: UserRole }> {
  let access = resolveUserRole(email);
  if (access.authorized || isFirestoreKnownMissing()) {
    return access;
  }
  const directDoc = await fsRestGetDoc<AllowedUser>(
    ALLOWED_USERS_COL,
    normalizeEmail(email),
    rawToken
  );
  if (directDoc && directDoc.email) {
    const normalized = normalizeEmail(directDoc.email);
    const idx = store.allowedUsers.findIndex((u) => normalizeEmail(u.email) === normalized);
    const record: AllowedUser = {
      email: normalized,
      role: directDoc.role === 'admin' ? 'admin' : 'operator',
      active: Boolean(directDoc.active),
      addedBy: normalizeEmail(directDoc.addedBy),
      addedAt: Number(directDoc.addedAt) || Date.now(),
      note: typeof directDoc.note === 'string' ? directDoc.note.slice(0, 140) : '',
    };
    if (idx === -1) store.allowedUsers.push(record);
    else store.allowedUsers[idx] = record;
    saveStore();
    access = resolveUserRole(email);
    if (access.authorized) return access;
  }
  await syncAllowedUsersFromFirestoreIfNeeded(rawToken, true);
  return resolveUserRole(email);
}

async function requireAuthToken(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Token de autenticação ausente.' });
    return;
  }
  const token = header.slice(7).trim();
  try {
    const verified = await verifyFirebaseIdToken(token);
    const access = await resolveUserAccessWithFirestore(
      verified.email,
      verified.rawToken
    );
    req.authUser = { ...verified, ...access };
    next();
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Falha na verificação da sessão.',
    });
  }
}

function requireAuthorized(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.authUser?.authorized) {
    res.status(403).json({
      error: 'Acesso negado. Seu e-mail ainda não foi autorizado por um administrador.',
    });
    return;
  }
  next();
}

function requireAdmin(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): void {
  if (
    !req.authUser?.authorized ||
    (req.authUser.role !== 'root_admin' && req.authUser.role !== 'admin')
  ) {
    res.status(403).json({
      error: 'Permissão insuficiente. Apenas administradores podem gerenciar acessos.',
    });
    return;
  }
  next();
}

function syncPreviewStatus(preview: ProspectPreview): ProspectPreview {
  const now = Date.now();
  const isExpired = Boolean(preview.revoked) || now >= preview.expiresAt;
  if (isExpired && preview.status !== 'aprovado' && preview.status !== 'expirado') {
    preview.status = 'expirado';
  }
  return preview;
}

export function purgeExpiredTemporaryPreviews(): number {
  const now = Date.now();
  const beforeCount = store.prospects.length;
  store.prospects = store.prospects.filter((p) => {
    if (!p.temporary) return true;
    return !p.revoked && now < p.expiresAt;
  });
  const removed = beforeCount - store.prospects.length;
  if (removed > 0) {
    saveStore();
  }
  return removed;
}

async function resolveOptionalAuthUser(
  req: Request
): Promise<(VerifiedTokenPayload & { role: UserRole; authorized: boolean }) | null> {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  if (!token) return null;
  try {
    const verified = await verifyFirebaseIdToken(token);
    const access = await resolveUserAccessWithFirestore(
      verified.email,
      verified.rawToken
    );
    return { ...verified, ...access };
  } catch {
    return null;
  }
}

async function resolvePublicPreviewByToken(
  token: string
): Promise<ProspectPreview | undefined> {
  const local = store.prospects.find((p) => p.token === token);
  if (local) return local;

  const remote = await fsRestGetDoc<ProspectPreview>(PUBLIC_PREVIEWS_COL, token);
  if (remote && remote.token === token && remote.htmlContent) {
    store.prospects.unshift(remote);
    saveStore();
    return remote;
  }
  return undefined;
}

function appendHistoryEvent(
  event: Omit<ProspectHistoryEvent, 'id' | 'timestamp'>,
  bearerToken?: string
): ProspectHistoryEvent {
  const full: ProspectHistoryEvent = {
    ...event,
    id: `evt_${crypto.randomBytes(6).toString('hex')}`,
    timestamp: Date.now(),
  };
  store.history.unshift(full);
  saveStore();
  if (bearerToken) {
    void fsRestSetDoc(HISTORY_COL, full.id, full, bearerToken);
  }
  return full;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getGenAIClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function createApiApp(): express.Express {
  // Pre-warm Firebase x509 public certificates so the very first Google sign-in verifies immediately
  void getFirebaseCerts().catch(() => undefined);
  purgeExpiredTemporaryPreviews();

  const app = express();
  app.use(express.json({ limit: '5mb' }));

  // Auth & session verification
  app.post('/api/auth/session', requireAuthToken, async (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const bodyUsers = Array.isArray(req.body?.firestoreAllowedUsers)
      ? (req.body.firestoreAllowedUsers as AllowedUser[])
      : [];

    if (user.authorized && IS_VERCEL) {
      await syncAllowedUsersFromFirestoreIfNeeded(user.rawToken);
    } else if (user.authorized) {
      void syncAllowedUsersFromFirestoreIfNeeded(user.rawToken);
    }

    if (user.authorized && bodyUsers.length > 0) {
      let changed = false;
      for (const incoming of bodyUsers) {
        if (!incoming?.email || !isValidEmail(incoming.email)) continue;
        const email = normalizeEmail(incoming.email);
        if (isRootAdmin(email)) continue;
        const existing = store.allowedUsers.find((u) => normalizeEmail(u.email) === email);
        if (!existing) {
          store.allowedUsers.push({
            email,
            role: incoming.role === 'admin' ? 'admin' : 'operator',
            active: Boolean(incoming.active),
            addedBy: normalizeEmail(incoming.addedBy) || user.email,
            addedAt: Number(incoming.addedAt) || Date.now(),
            note: typeof incoming.note === 'string' ? incoming.note.slice(0, 140) : '',
          });
          changed = true;
        }
      }
      if (changed) saveStore();
    }

    const updatedAccess = resolveUserRole(user.email);
    res.json({
      authorized: updatedAccess.authorized,
      role: updatedAccess.role,
      allowedUsers: updatedAccess.authorized ? store.allowedUsers : [],
      firestoreMissing: isFirestoreKnownMissing(),
    });
  });

  // Access control management (Admin / Root Admin only)
  app.get(
    '/api/admin/allowed-users',
    requireAuthToken,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      if (IS_VERCEL) {
        await syncAllowedUsersFromFirestoreIfNeeded(req.authUser!.rawToken);
      } else {
        void syncAllowedUsersFromFirestoreIfNeeded(req.authUser!.rawToken);
      }
      res.json({
        allowedUsers: [...store.allowedUsers].sort((a, b) => b.addedAt - a.addedAt),
        firestoreMissing: isFirestoreKnownMissing(),
      });
    }
  );

  app.post(
    '/api/admin/allowed-users',
    requireAuthToken,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      const email = normalizeEmail(req.body?.email);
      const role = req.body?.role === 'admin' ? 'admin' : 'operator';
      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 140) : '';

      if (!isValidEmail(email)) {
        res.status(400).json({ error: 'Informe um endereço de e-mail válido.' });
        return;
      }
      if (isRootAdmin(email)) {
        res.status(400).json({ error: 'Este e-mail já é um Admin Raiz permanente.' });
        return;
      }

      const existingIdx = store.allowedUsers.findIndex(
        (u) => normalizeEmail(u.email) === email
      );
      const record: AllowedUser = {
        email,
        role,
        active: true,
        addedBy: req.authUser!.email,
        addedAt: Date.now(),
        note,
      };

      if (existingIdx >= 0) {
        store.allowedUsers[existingIdx] = record;
      } else {
        store.allowedUsers.unshift(record);
      }
      saveStore();
      await mirrorTasks([
        fsRestSetDoc(ALLOWED_USERS_COL, email, record, req.authUser!.rawToken),
      ]);

      res.json({
        allowedUsers: [...store.allowedUsers].sort((a, b) => b.addedAt - a.addedAt),
        firestoreMissing: isFirestoreKnownMissing(),
      });
    }
  );

  app.patch(
    '/api/admin/allowed-users/:email',
    requireAuthToken,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      const targetEmail = normalizeEmail(decodeURIComponent(req.params.email));
      if (!isValidEmail(targetEmail)) {
        res.status(400).json({ error: 'E-mail inválido.' });
        return;
      }
      if (isRootAdmin(targetEmail)) {
        res.status(400).json({ error: 'Não é possível alterar o status de um Admin Raiz.' });
        return;
      }

      let user = store.allowedUsers.find((u) => normalizeEmail(u.email) === targetEmail);
      if (!user) {
        await syncAllowedUsersFromFirestoreIfNeeded(req.authUser!.rawToken, true);
        user = store.allowedUsers.find((u) => normalizeEmail(u.email) === targetEmail);
      }
      if (!user) {
        res.status(404).json({ error: 'Usuário não encontrado na lista de acesso.' });
        return;
      }
      user.active = Boolean(req.body?.active);
      saveStore();
      await mirrorTasks([
        fsRestSetDoc(ALLOWED_USERS_COL, targetEmail, user, req.authUser!.rawToken),
      ]);

      res.json({
        allowedUsers: [...store.allowedUsers].sort((a, b) => b.addedAt - a.addedAt),
      });
    }
  );

  app.delete(
    '/api/admin/allowed-users/:email',
    requireAuthToken,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      const targetEmail = normalizeEmail(decodeURIComponent(req.params.email));
      if (!isValidEmail(targetEmail)) {
        res.status(400).json({ error: 'E-mail inválido.' });
        return;
      }
      if (isRootAdmin(targetEmail)) {
        res.status(400).json({ error: 'Não é possível remover um Admin Raiz.' });
        return;
      }
      store.allowedUsers = store.allowedUsers.filter(
        (u) => normalizeEmail(u.email) !== targetEmail
      );
      saveStore();
      await mirrorTasks([
        fsRestDeleteDoc(ALLOWED_USERS_COL, targetEmail, req.authUser!.rawToken),
      ]);

      res.json({
        allowedUsers: [...store.allowedUsers].sort((a, b) => b.addedAt - a.addedAt),
      });
    }
  );

  app.get('/api/html-examples', async (_req: Request, res: Response) => {
    if (store.htmlExamples.length === 0) {
      const remoteExamples = await fsRestListDocs<HtmlTemplateExample>(HTML_EXAMPLES_COL);
      if (remoteExamples && remoteExamples.length > 0) {
        store.htmlExamples = remoteExamples;
        saveStore();
      }
    }
    res.json({ examples: store.htmlExamples });
  });

  app.put(
    '/api/admin/html-examples',
    requireAuthToken,
    requireAdmin,
    async (req: AuthedRequest, res: Response) => {
      const incoming = req.body?.examples;
      if (!Array.isArray(incoming) || incoming.length > 20) {
        res.status(400).json({ error: 'Envie até 20 exemplos HTML em uma lista válida.' });
        return;
      }

      const examples: HtmlTemplateExample[] = [];
      const ids = new Set<string>();
      let totalHtmlLength = 0;

      for (const item of incoming) {
        const id = typeof item?.id === 'string' ? item.id.trim() : '';
        const name = typeof item?.name === 'string' ? item.name.trim() : '';
        const description =
          typeof item?.description === 'string' ? item.description.trim() : '';
        const html = typeof item?.html === 'string' ? item.html : '';

        if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id) || ids.has(id)) {
          res.status(400).json({ error: 'Cada exemplo precisa de um identificador único válido.' });
          return;
        }
        if (!name || name.length > 100 || description.length > 300) {
          res.status(400).json({ error: 'Confira o nome e a descrição dos exemplos.' });
          return;
        }
        if (!html.trim() || html.length > 100_000) {
          res.status(400).json({ error: 'O HTML precisa estar preenchido e ter no máximo 100 KB.' });
          return;
        }

        totalHtmlLength += html.length;
        if (totalHtmlLength > 1_500_000) {
          res.status(400).json({ error: 'O tamanho total da biblioteca HTML excede o limite.' });
          return;
        }

        ids.add(id);
        examples.push({
          id,
          name,
          description,
          html,
          updatedAt: Date.now(),
        });
      }

      store.htmlExamples = examples;
      saveStore();
      await Promise.all(
        examples.map((ex) =>
          fsRestSetDoc(HTML_EXAMPLES_COL, ex.id, ex, req.authUser!.rawToken)
        )
      );
      res.json({ examples: store.htmlExamples });
    }
  );

  // AI Website Preview & Pitch Generator using Gemini
  app.post(
    '/api/prospect/generate',
    requireAuthToken,
    requireAuthorized,
    async (req: AuthedRequest, res: Response) => {
      const businessName = String(req.body?.businessName ?? '').trim();
      const niche = String(req.body?.niche ?? '').trim();
      const city = String(req.body?.city ?? '').trim();
      const phone = String(req.body?.phone ?? '').trim();
      const currentWebsite = String(req.body?.currentWebsite ?? '').trim();
      const objective = String(req.body?.objective ?? '').trim();
      const styleTone = String(req.body?.styleTone ?? 'Corporativo Moderno').trim();

      if (!businessName || !niche) {
        res.status(400).json({ error: 'Nome da empresa e nicho são obrigatórios.' });
        return;
      }

      const ai = getGenAIClient();
      if (!ai) {
        res.status(503).json({
          error:
            'Chave GEMINI_API_KEY não configurada no servidor. Verifique Settings > Secrets.',
        });
        return;
      }

      try {
        const prompt = `Você é um designer web sênior e especialista em prospecção B2B no Brasil.
Crie uma prévia de landing page completa, responsiva, moderna e de alta conversão para o seguinte cliente em potencial:
- Empresa: ${businessName}
- Nicho/Segmento: ${niche}
- Cidade/Região: ${city || 'Brasil'}
- WhatsApp/Telefone: ${phone || '(11) 99999-0000'}
- Site atual: ${currentWebsite || 'Não possui site profissional'}
- Objetivo principal: ${objective || 'Gerar mais contatos e agendamentos pelo WhatsApp'}
- Tom visual desejado: ${styleTone}

Regras obrigatórias para o HTML gerado (htmlContent):
1. Deve ser um documento HTML5 completo (<!DOCTYPE html><html>...</html>), em Português do Brasil.
2. Use Tailwind CSS via CDN (<script src="https://cdn.tailwindcss.com"></script>) e Google Fonts (Plus Jakarta Sans e DM Sans).
3. NÃO use URLs externas de imagens (proibido unsplash, picsum, placeholder). Para visuais e ilustrações, use SVGs inline nítidos, blocos tipográficos e gradientes sutis elegantes.
4. Inclua: Header limpo com menu e botão de ação, Seção Hero com proposta de valor forte para o nicho, Seção de Serviços/Diferenciais (3 a 4 itens), Seção de Prova/Credibilidade com métricas plausíveis ou depoimentos realistas para o segmento, FAQ rápido ou Etapas de atendimento, e CTA final com botão de WhatsApp funcional (link wa.me ou #contato).
5. Evite clichês visuais genéricos (não use brilhos neon, não use dots piscando).

Além do HTML, gere:
- pitchWhatsApp: Uma mensagem curta, natural e persuasiva para enviar no WhatsApp do decisor, usando exatamente o marcador {{LINK_PREVIA}} onde o link temporário da prévia deve entrar.
- pitchEmail: Um e-mail comercial direto com assunto na primeira linha e corpo curto usando {{LINK_PREVIA}}.
- auditSummary: Lista com 3 pontos objetivos de melhoria identificados para este negócio.`;

        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                htmlContent: {
                  type: Type.STRING,
                  description: 'Documento HTML5 completo e autocontido da prévia do site.',
                },
                pitchWhatsApp: {
                  type: Type.STRING,
                  description: 'Mensagem de abordagem no WhatsApp com {{LINK_PREVIA}}.',
                },
                pitchEmail: {
                  type: Type.STRING,
                  description: 'E-mail comercial de prospecção com {{LINK_PREVIA}}.',
                },
                auditSummary: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: '3 pontos objetivos de diagnóstico para o cliente.',
                },
              },
              required: ['htmlContent', 'pitchWhatsApp', 'pitchEmail', 'auditSummary'],
            },
          },
        });

        const parsed = JSON.parse((response.text ?? '{}').trim()) as {
          htmlContent?: string;
          pitchWhatsApp?: string;
          pitchEmail?: string;
          auditSummary?: string[];
        };

        if (!parsed.htmlContent) {
          throw new Error('O modelo não retornou o HTML da prévia.');
        }

        res.json({
          htmlContent: parsed.htmlContent,
          pitchWhatsApp: parsed.pitchWhatsApp || '',
          pitchEmail: parsed.pitchEmail || '',
          auditSummary: Array.isArray(parsed.auditSummary) ? parsed.auditSummary : [],
        });
      } catch (err) {
        res.status(500).json({
          error:
            err instanceof Error
              ? `Erro ao gerar prévia com IA: ${err.message}`
              : 'Erro interno ao gerar prévia.',
        });
      }
    }
  );

  // Prospects & History (Authenticated)
  app.get(
    '/api/prospects',
    requireAuthToken,
    requireAuthorized,
    async (req: AuthedRequest, res: Response) => {
      const now = Date.now();
      let remoteProspects: ProspectPreview[] | null = null;
      let remoteHistory: ProspectHistoryEvent[] | null = null;
      if (IS_VERCEL && now - lastProspectsSyncAt >= SYNC_CACHE_TTL_MS) {
        [remoteProspects, remoteHistory] = await Promise.all([
          fsRestListDocs<ProspectPreview>(PROSPECTS_COL, req.authUser!.rawToken),
          fsRestListDocs<ProspectHistoryEvent>(HISTORY_COL, req.authUser!.rawToken),
        ]);
        lastProspectsSyncAt = Date.now();
      }

      if (remoteProspects) {
        for (const rp of remoteProspects) {
          const existing = store.prospects.find((p) => p.id === rp.id);
          if (!existing) {
            store.prospects.push(rp);
          } else if (
            rp.viewCount > existing.viewCount ||
            (rp.lastViewedAt ?? 0) > (existing.lastViewedAt ?? 0)
          ) {
            Object.assign(existing, rp);
          }
        }
      }

      if (remoteHistory) {
        for (const rh of remoteHistory) {
          if (!store.history.some((h) => h.id === rh.id)) {
            store.history.push(rh);
          }
        }
      }

      const removed = purgeExpiredTemporaryPreviews();
      let changed = removed > 0 || Boolean(remoteProspects || remoteHistory);
      for (const p of store.prospects) {
        const before = p.status;
        syncPreviewStatus(p);
        if (p.status !== before) changed = true;
      }
      if (changed) saveStore();

      res.json({
        prospects: [...store.prospects].sort((a, b) => b.createdAt - a.createdAt),
        history: [...store.history].sort((a, b) => b.timestamp - a.timestamp),
      });
    }
  );

  app.post(
    '/api/prospects',
    requireAuthToken,
    requireAuthorized,
    async (req: AuthedRequest, res: Response) => {
      const body = req.body as Partial<ProspectPreview>;
      const businessName = String(body.businessName ?? '').trim();
      const htmlContent = String(body.htmlContent ?? '').trim();

      if (!businessName || !htmlContent) {
        res.status(400).json({ error: 'Dados da prévia incompletos.' });
        return;
      }

      const durationMinutes = Math.max(1, Math.min(43200, Number(body.durationMinutes) || 1440));
      const now = Date.now();
      const token = body.token && VALID_TOKEN_RE.test(body.token)
        ? body.token
        : crypto.randomBytes(6).toString('hex');
      const id =
        body.id && /^[a-zA-Z0-9_-]{6,64}$/.test(body.id)
          ? body.id
          : `pros_${crypto.randomBytes(6).toString('hex')}`;

      const prospect: ProspectPreview = {
        id,
        token,
        businessName,
        niche: String(body.niche ?? '').trim(),
        city: String(body.city ?? '').trim(),
        phone: String(body.phone ?? '').trim(),
        currentWebsite: String(body.currentWebsite ?? '').trim(),
        objective: String(body.objective ?? '').trim(),
        styleTone: String(body.styleTone ?? 'Corporativo Moderno').trim(),
        htmlContent,
        pitchWhatsApp: String(body.pitchWhatsApp ?? ''),
        pitchEmail: String(body.pitchEmail ?? ''),
        auditSummary: Array.isArray(body.auditSummary) ? body.auditSummary : [],
        status: 'gerado',
        createdByEmail: req.authUser!.email,
        createdByName: req.authUser!.name,
        createdAt: now,
        durationMinutes,
        expiresAt: now + durationMinutes * 60 * 1000,
        revoked: false,
        viewCount: 0,
      };

      store.prospects.unshift(prospect);
      const event = appendHistoryEvent(
        {
          prospectId: prospect.id,
          token: prospect.token,
          businessName: prospect.businessName,
          type: 'preview_created',
          description: `Prévia gerada com temporizador de ${durationMinutes} min.`,
          actorEmail: req.authUser!.email,
        },
        req.authUser!.rawToken
      );

      await mirrorTasks([
        fsRestSetDoc(PROSPECTS_COL, prospect.id, prospect, req.authUser!.rawToken),
        fsRestSetDoc(PUBLIC_PREVIEWS_COL, prospect.token, prospect, req.authUser!.rawToken),
      ]);

      res.status(201).json({ prospect, event });
    }
  );

  app.post(
    '/api/prospects/events',
    requireAuthToken,
    requireAuthorized,
    (req: AuthedRequest, res: Response) => {
      const { prospectId, token, businessName, type, description, status } = req.body ?? {};
      if (!prospectId || !type || !description) {
        res.status(400).json({ error: 'Dados do evento inválidos.' });
        return;
      }

      const target = store.prospects.find((p) => p.id === prospectId || p.token === token);
      if (target && status) {
        target.status = status;
        saveStore();
      }

      const event = appendHistoryEvent(
        {
          prospectId: String(prospectId),
          token: String(token || target?.token || ''),
          businessName: String(businessName || target?.businessName || 'Lead'),
          type,
          description: String(description),
          actorEmail: req.authUser!.email,
        },
        req.authUser!.rawToken
      );

      res.json({ event });
    }
  );

  app.patch(
    '/api/previews/:token/timer',
    requireAuthToken,
    requireAuthorized,
    async (req: AuthedRequest, res: Response) => {
      const token = String(req.params.token);
      if (!VALID_TOKEN_RE.test(token)) {
        res.status(404).json({ error: 'Prévia não encontrada.' });
        return;
      }
      const addMinutes = Number(req.body?.addMinutes);
      if (!Number.isFinite(addMinutes) || addMinutes < 1 || addMinutes > 43200) {
        res.status(400).json({ error: 'Informe um tempo válido em minutos (1 a 43200).' });
        return;
      }

      const prospect = await resolvePublicPreviewByToken(token);
      if (!prospect) {
        res.status(404).json({ error: 'Prévia não encontrada.' });
        return;
      }

      const base = Math.max(Date.now(), prospect.expiresAt);
      prospect.expiresAt = base + addMinutes * 60 * 1000;
      prospect.revoked = false;
      if (prospect.status === 'expirado') {
        prospect.status = prospect.viewCount > 0 ? 'visualizado' : 'enviado';
      }
      saveStore();

      await mirrorTasks([
        fsRestSetDoc(PUBLIC_PREVIEWS_COL, token, prospect, req.authUser!.rawToken),
        fsRestSetDoc(PROSPECTS_COL, prospect.id, prospect, req.authUser!.rawToken),
      ]);

      const event = appendHistoryEvent(
        {
          prospectId: prospect.id,
          token: prospect.token,
          businessName: prospect.businessName,
          type: 'timer_extended',
          description: `Temporizador estendido em +${addMinutes} min.`,
          actorEmail: req.authUser!.email,
        },
        req.authUser!.rawToken
      );

      res.json({ prospect, event });
    }
  );

  app.post(
    '/api/previews/:token/revoke',
    requireAuthToken,
    requireAuthorized,
    async (req: AuthedRequest, res: Response) => {
      const token = String(req.params.token);
      if (!VALID_TOKEN_RE.test(token)) {
        res.status(404).json({ error: 'Prévia não encontrada.' });
        return;
      }
      const prospect = await resolvePublicPreviewByToken(token);
      if (!prospect) {
        res.status(404).json({ error: 'Prévia não encontrada.' });
        return;
      }

      prospect.revoked = true;
      prospect.expiresAt = Math.min(prospect.expiresAt, Date.now());
      if (prospect.status !== 'aprovado') {
        prospect.status = 'expirado';
      }
      const snapshot = { ...prospect };
      if (prospect.temporary) {
        store.prospects = store.prospects.filter((p) => p.token !== token);
        await mirrorTasks([
          fsRestDeleteDoc(PUBLIC_PREVIEWS_COL, token, req.authUser!.rawToken),
        ]);
      } else {
        await mirrorTasks([
          fsRestSetDoc(PUBLIC_PREVIEWS_COL, token, snapshot, req.authUser!.rawToken),
        ]);
      }
      saveStore();

      const event = appendHistoryEvent(
        {
          prospectId: snapshot.id,
          token: snapshot.token,
          businessName: snapshot.businessName,
          type: 'preview_revoked',
          description: 'Prévia encerrada manualmente antes do término do temporizador.',
          actorEmail: req.authUser!.email,
        },
        req.authUser!.rawToken
      );

      res.json({ prospect: snapshot, event });
    }
  );

  // PUBLIC CLIENT PREVIEW CREATION & VIEW ENDPOINTS
  app.post('/api/public/previews', async (req: Request, res: Response) => {
    purgeExpiredTemporaryPreviews();
    const authUser = await resolveOptionalAuthUser(req);
    const body = (req.body ?? {}) as {
      proposal?: GeneratedSiteProposal;
      durationMinutes?: number;
      styleTone?: string;
      businessName?: string;
      niche?: string;
      city?: string;
      phone?: string;
      currentWebsite?: string;
      objective?: string;
      htmlContent?: string;
    };

    let businessName = '';
    let niche = 'Estabelecimento local';
    let city = '';
    let phone = '';
    let currentWebsite = '';
    let objective = '';
    const styleTone = String(body.styleTone ?? 'Corporativo Moderno').trim().slice(0, 80);
    let htmlContent = '';

    if (body.proposal && typeof body.proposal === 'object') {
      const p = body.proposal;
      businessName = String(p.place?.name ?? '').trim().slice(0, 160);
      niche = String(p.place?.category ?? 'Estabelecimento local').trim().slice(0, 120);
      city = String(p.place?.address ?? '').trim().slice(0, 240);
      phone = String(p.place?.phone ?? '').trim().slice(0, 60);
      currentWebsite = String(p.place?.website ?? '').trim().slice(0, 300);
      objective = String(p.content?.hero?.title ?? '').trim().slice(0, 240);

      if (!businessName) {
        res.status(400).json({ error: 'Nome do estabelecimento é obrigatório para gerar a prévia.' });
        return;
      }

      const safeProposal: GeneratedSiteProposal = {
        ...p,
        mode: 'basico',
        firebaseSnippet: '',
        gallery: Array.isArray(p.gallery) ? p.gallery.slice(0, 12) : [],
      };
      htmlContent = buildStandaloneHtml(safeProposal);
    } else {
      businessName = String(body.businessName ?? '').trim().slice(0, 160);
      niche = String(body.niche ?? 'Estabelecimento local').trim().slice(0, 120);
      city = String(body.city ?? '').trim().slice(0, 240);
      phone = String(body.phone ?? '').trim().slice(0, 60);
      currentWebsite = String(body.currentWebsite ?? '').trim().slice(0, 300);
      objective = String(body.objective ?? '').trim().slice(0, 240);
      htmlContent = String(body.htmlContent ?? '').trim();
    }

    if (!businessName || !htmlContent) {
      res.status(400).json({ error: 'Dados insuficientes para criar a prévia.' });
      return;
    }

    if (htmlContent.length > MAX_HTML_LENGTH) {
      res.status(413).json({ error: 'O conteúdo da prévia excede o tamanho máximo permitido.' });
      return;
    }

    const rawMinutes = Number(body.durationMinutes);
    const durationMinutes = Number.isFinite(rawMinutes)
      ? Math.max(1, Math.min(43200, Math.round(rawMinutes)))
      : 1440;

    const now = Date.now();
    const token = crypto.randomBytes(8).toString('hex');
    const id = `pros_${crypto.randomBytes(6).toString('hex')}`;
    const creatorEmail = authUser?.authorized ? authUser.email : 'visitante-local';
    const creatorName = authUser?.authorized ? authUser.name : 'Uso local';

    const prospect: ProspectPreview = {
      id,
      token,
      businessName,
      niche,
      city,
      phone,
      currentWebsite,
      objective,
      styleTone,
      htmlContent,
      pitchWhatsApp: `Olá! Preparei uma prévia do site para ${businessName}: {{LINK_PREVIA}}`,
      pitchEmail: `Prévia de site para ${businessName}: {{LINK_PREVIA}}`,
      auditSummary: [],
      status: 'gerado',
      createdByEmail: creatorEmail,
      createdByName: creatorName,
      createdAt: now,
      durationMinutes,
      expiresAt: now + durationMinutes * 60 * 1000,
      revoked: false,
      viewCount: 0,
      temporary: true,
    };

    const tempCount = store.prospects.filter((item) => item.temporary).length;
    if (tempCount >= MAX_TEMP_PREVIEWS) {
      const oldestTempIdx = [...store.prospects]
        .reverse()
        .findIndex((item) => item.temporary);
      if (oldestTempIdx >= 0) {
        const realIdx = store.prospects.length - 1 - oldestTempIdx;
        store.prospects.splice(realIdx, 1);
      }
    }

    store.prospects.unshift(prospect);
    saveStore();

    let event: ProspectHistoryEvent | null = null;
    const syncTasks: Array<Promise<unknown>> = [
      fsRestSetDoc(PUBLIC_PREVIEWS_COL, prospect.token, prospect, authUser?.rawToken),
    ];

    if (authUser?.authorized) {
      event = appendHistoryEvent(
        {
          prospectId: prospect.id,
          token: prospect.token,
          businessName: prospect.businessName,
          type: 'preview_created',
          description: `Prévia temporária gerada no endpoint (${durationMinutes} min).`,
          actorEmail: authUser.email,
        },
        authUser.rawToken
      );
      syncTasks.push(
        fsRestSetDoc(PROSPECTS_COL, prospect.id, prospect, authUser.rawToken)
      );
    }

    await mirrorTasks(syncTasks);

    res.status(201).json({
      prospect,
      event,
      previewPath: `/preview/${prospect.token}`,
      htmlPath: `/api/public/preview/${prospect.token}/html`,
    });
  });

  app.get('/api/public/preview/:token', async (req: Request, res: Response) => {
    purgeExpiredTemporaryPreviews();
    const token = String(req.params.token);
    if (!VALID_TOKEN_RE.test(token)) {
      res.status(404).json({
        found: false,
        error: 'Link de prévia inválido ou não encontrado.',
      });
      return;
    }

    const prospect = await resolvePublicPreviewByToken(token);

    if (!prospect) {
      res.status(404).json({
        found: false,
        error: 'Prévia não encontrada ou expirada.',
      });
      return;
    }

    const now = Date.now();
    const expired = Boolean(prospect.revoked) || now >= prospect.expiresAt;

    if (expired) {
      syncPreviewStatus(prospect);
      if (prospect.temporary) {
        store.prospects = store.prospects.filter((p) => p.token !== token);
        void fsRestDeleteDoc(PUBLIC_PREVIEWS_COL, token);
      }
      saveStore();
      res.status(410).json({
        found: true,
        expired: true,
        businessName: prospect.businessName,
        niche: prospect.niche,
        city: prospect.city,
        expiresAt: prospect.expiresAt,
        serverNow: now,
        status: prospect.status,
      });
      return;
    }

    const shouldLogView = !prospect.lastViewedAt || now - prospect.lastViewedAt > 30_000;
    prospect.viewCount = (prospect.viewCount || 0) + (shouldLogView ? 1 : 0);
    prospect.lastViewedAt = now;
    if (prospect.status === 'gerado' || prospect.status === 'enviado') {
      prospect.status = 'visualizado';
    }
    saveStore();

    if (shouldLogView) {
      appendHistoryEvent({
        prospectId: prospect.id,
        token: prospect.token,
        businessName: prospect.businessName,
        type: 'client_viewed',
        description: `Cliente abriu o link da prévia (${prospect.viewCount}ª visualização).`,
        actorEmail: 'cliente-externo',
      });
    }

    res.json({
      found: true,
      expired: false,
      token: prospect.token,
      businessName: prospect.businessName,
      htmlContent: prospect.htmlContent,
      expiresAt: prospect.expiresAt,
      serverNow: now,
    });
  });

  app.get('/api/public/preview/:token/html', async (req: Request, res: Response) => {
    purgeExpiredTemporaryPreviews();
    const token = String(req.params.token);
    if (!VALID_TOKEN_RE.test(token)) {
      res.status(404).type('html').send('<h1>Prévia não encontrada</h1>');
      return;
    }

    const prospect = await resolvePublicPreviewByToken(token);
    if (!prospect) {
      res
        .status(404)
        .type('html')
        .send(
          '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Prévia indisponível</title></head><body style="font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#f8fafc;color:#0f172a;margin:0"><div style="text-align:center;max-width:420px;padding:32px;background:#fff;border:1px solid #e2e8f0;border-radius:12px"><h2>Prévia indisponível</h2><p style="color:#475569">Este link expirou ou foi removido.</p></div></body></html>'
        );
      return;
    }
    const now = Date.now();
    if (prospect.revoked || now >= prospect.expiresAt) {
      if (prospect.temporary) {
        store.prospects = store.prospects.filter((p) => p.token !== token);
        void fsRestDeleteDoc(PUBLIC_PREVIEWS_COL, token);
        saveStore();
      }
      res
        .status(410)
        .type('html')
        .send(
          `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Prévia Expirada</title></head><body style="font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#f8fafc;color:#0f172a;margin:0"><div style="text-align:center;max-width:440px;padding:32px;background:#fff;border:1px solid #e2e8f0;border-radius:12px"><h2>Prévia expirada</h2><p style="color:#475569">O tempo de exibição da prévia para <strong>${escapeHtml(prospect.businessName)}</strong> foi encerrado.</p></div></body></html>`
        );
      return;
    }

    const shouldLogView = !prospect.lastViewedAt || now - prospect.lastViewedAt > 30_000;
    prospect.viewCount = (prospect.viewCount || 0) + (shouldLogView ? 1 : 0);
    prospect.lastViewedAt = now;
    if (prospect.status === 'gerado' || prospect.status === 'enviado') {
      prospect.status = 'visualizado';
    }
    saveStore();

    if (shouldLogView) {
      appendHistoryEvent({
        prospectId: prospect.id,
        token: prospect.token,
        businessName: prospect.businessName,
        type: 'client_viewed',
        description: `Cliente abriu a prévia (${prospect.viewCount}ª visualização).`,
        actorEmail: 'cliente-externo',
      });
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(
      'Content-Security-Policy',
      "sandbox allow-scripts allow-popups; default-src 'none'; script-src 'unsafe-inline' https://cdn.tailwindcss.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.tailwindcss.com; font-src https://fonts.gstatic.com data:; img-src https: http: data: blob:; connect-src 'none';"
    );
    res.type('html').send(prospect.htmlContent);
  });

  app.post('/api/public/preview/:token/action', async (req: Request, res: Response) => {
    purgeExpiredTemporaryPreviews();
    const token = String(req.params.token);
    if (!VALID_TOKEN_RE.test(token)) {
      res.status(404).json({ error: 'Prévia não encontrada.' });
      return;
    }
    const action = String(req.body?.action ?? '');
    const feedback = String(req.body?.feedback ?? '').trim().slice(0, 500);
    const prospect = await resolvePublicPreviewByToken(token);

    if (!prospect) {
      res.status(404).json({ error: 'Prévia não encontrada.' });
      return;
    }

    if (action === 'approve') {
      if (prospect.revoked || Date.now() >= prospect.expiresAt) {
        res.status(410).json({ error: 'Esta prévia já expirou.' });
        return;
      }
      prospect.status = 'aprovado';
      prospect.clientApprovedAt = Date.now();
      if (feedback) prospect.clientFeedback = feedback;
      saveStore();

      appendHistoryEvent({
        prospectId: prospect.id,
        token: prospect.token,
        businessName: prospect.businessName,
        type: 'client_approved',
        description: feedback
          ? `Cliente aprovou a prévia com observação: "${feedback}"`
          : 'Cliente clicou em Aprovar Projeto na prévia.',
        actorEmail: 'cliente-externo',
      });

      res.json({ ok: true, status: prospect.status });
      return;
    }

    if (action === 'request_renewal') {
      appendHistoryEvent({
        prospectId: prospect.id,
        token: prospect.token,
        businessName: prospect.businessName,
        type: 'renewal_requested',
        description: feedback
          ? `Cliente solicitou reativação da prévia: "${feedback}"`
          : 'Cliente solicitou reativação do link expirado.',
        actorEmail: 'cliente-externo',
      });
      res.json({ ok: true });
      return;
    }

    res.status(400).json({ error: 'Ação inválida.' });
  });

  // Safe SearchApi.io proxy fallback (hardcoded host, zero SSRF, does not persist user key)
  app.get('/api/searchapi/search', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Chave SearchApi.io ausente no cabeçalho.' });
      return;
    }

    const allowedParams = ['engine', 'place_id', 'data_id', 'q', 'll', 'hl', 'gl'];
    const params = new URLSearchParams();
    for (const key of allowedParams) {
      const val = req.query[key];
      if (typeof val === 'string' && val.trim()) {
        params.set(key, val.trim());
      }
    }

    try {
      const upstream = await fetch(
        `https://www.searchapi.io/api/v1/search?${params.toString()}`,
        {
          method: 'GET',
          headers: {
            Authorization: authHeader,
            Accept: 'application/json',
          },
        }
      );
      const body = await upstream.text();
      res.status(upstream.status).type('application/json').send(body);
    } catch {
      res.status(502).json({ error: 'Falha ao consultar SearchApi.io.' });
    }
  });

  // Safe short Google Maps URL expander (strictly allowlisted shortener hosts)
  app.get('/api/maps/expand-short-url', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'URL inválida.' });
      return;
    }

    const allowedShortHosts = ['maps.app.goo.gl', 'goo.gl', 'g.page'];
    if (
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
      !allowedShortHosts.includes(parsed.hostname.toLowerCase())
    ) {
      res.status(400).json({ error: 'Apenas links encurtados do Google Maps são aceitos.' });
      return;
    }

    try {
      const resp = await fetch(parsed.toString(), {
        method: 'GET',
        redirect: 'manual',
      });
      const location = resp.headers.get('location');
      if (location) {
        const dest = new URL(location, parsed.toString());
        if (/^(www\.|maps\.)?google\.[a-z.]{2,6}$/i.test(dest.hostname)) {
          res.json({ expandedUrl: dest.toString() });
          return;
        }
      }
      res.json({ expandedUrl: null });
    } catch {
      res.json({ expandedUrl: null });
    }
  });

  // Safe OpenRouter proxy (hardcoded endpoints; key is forwarded but never persisted)
  for (const route of ['/chat/completions', '/images'] as const) {
    app.post(`/api/openrouter${route}`, async (req: Request, res: Response) => {
      const rawAuth = req.headers.authorization || '';
      const body =
        req.body && typeof req.body === 'object' && !Array.isArray(req.body)
          ? { ...req.body }
          : {};
      const bodyKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
      delete body.apiKey;
      const token = bodyKey || rawAuth.replace(/^Bearer\s+/i, '').trim();
      if (!token) {
        res.status(401).json({
          error: { message: 'Chave OpenRouter ausente. Configure-a em Chaves API.', code: 401 },
        });
        return;
      }

      const forwardHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'X-OpenRouter-Title':
          typeof req.headers['x-openrouter-title'] === 'string'
            ? req.headers['x-openrouter-title']
            : 'SiteProspec AI',
      };
      if (typeof req.headers['http-referer'] === 'string' && req.headers['http-referer']) {
        forwardHeaders['HTTP-Referer'] = req.headers['http-referer'];
      }

      try {
        const upstream = await fetch(`https://openrouter.ai/api/v1${route}`, {
          method: 'POST',
          headers: forwardHeaders,
          body: JSON.stringify(body),
        });
        const text = await upstream.text();
        res.status(upstream.status).type('application/json').send(text);
      } catch {
        res.status(502).json({
          error: { message: 'Falha ao conectar com a OpenRouter.', code: 502 },
        });
      }
    });
  }

  // Safe Manus AI v2 proxy (hardcoded host api.manus.ai; key is forwarded via x-manus-api-key and never persisted)
  const extractManusKey = (req: Request, body?: Record<string, unknown>): string => {
    const headerKey =
      typeof req.headers['x-manus-api-key'] === 'string'
        ? req.headers['x-manus-api-key'].trim()
        : '';
    const bearerKey = (req.headers.authorization || '').replace(/^Bearer\s+/i, '').trim();
    const bodyKey =
      body && typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
    return bodyKey || headerKey || bearerKey;
  };

  app.post('/api/manus/task.create', async (req: Request, res: Response) => {
    const body =
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? { ...(req.body as Record<string, unknown>) }
        : {};
    const token = extractManusKey(req, body);
    delete body.apiKey;

    if (!token) {
      res.status(401).json({
        error: { message: 'Chave da API Manus AI ausente. Configure-a em Chaves API.' },
      });
      return;
    }

    try {
      const upstream = await fetch('https://api.manus.ai/v2/task.create', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-manus-api-key': token,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20_000),
      });
      const text = await upstream.text();
      res.status(upstream.status).type('application/json').send(text);
    } catch {
      res.status(502).json({
        error: { message: 'Falha ao conectar com a API da Manus AI.' },
      });
    }
  });

  app.get('/api/manus/task.detail', async (req: Request, res: Response) => {
    const token = extractManusKey(req);
    if (!token) {
      res.status(401).json({
        error: { message: 'Chave da API Manus AI ausente.' },
      });
      return;
    }
    const taskId = typeof req.query.task_id === 'string' ? req.query.task_id.trim() : '';
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(taskId)) {
      res.status(400).json({ error: { message: 'Identificador de tarefa inválido.' } });
      return;
    }
    try {
      const upstream = await fetch(
        `https://api.manus.ai/v2/task.detail?task_id=${encodeURIComponent(taskId)}`,
        {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'x-manus-api-key': token,
          },
          signal: AbortSignal.timeout(15_000),
        }
      );
      const text = await upstream.text();
      res.status(upstream.status).type('application/json').send(text);
    } catch {
      res.status(502).json({
        error: { message: 'Falha ao consultar o status da tarefa na Manus AI.' },
      });
    }
  });

  app.get('/api/manus/task.listMessages', async (req: Request, res: Response) => {
    const token = extractManusKey(req);
    if (!token) {
      res.status(401).json({
        error: { message: 'Chave da API Manus AI ausente.' },
      });
      return;
    }
    const taskId = typeof req.query.task_id === 'string' ? req.query.task_id.trim() : '';
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(taskId)) {
      res.status(400).json({ error: { message: 'Identificador de tarefa inválido.' } });
      return;
    }
    const params = new URLSearchParams({ task_id: taskId, order: 'asc' });
    if (typeof req.query.cursor === 'string' && req.query.cursor.trim()) {
      params.set('cursor', req.query.cursor.trim());
    }
    try {
      const upstream = await fetch(
        `https://api.manus.ai/v2/task.listMessages?${params.toString()}`,
        {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'x-manus-api-key': token,
          },
          signal: AbortSignal.timeout(15_000),
        }
      );
      const text = await upstream.text();
      res.status(upstream.status).type('application/json').send(text);
    } catch {
      res.status(502).json({
        error: { message: 'Falha ao buscar resposta da Manus AI.' },
      });
    }
  });

  return app;
}
