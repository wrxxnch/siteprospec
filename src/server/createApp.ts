import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import net from 'node:net';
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
} from '../types.js';
import type {
  ApiConfigState,
  HtmlTemplateExample,
  GeneratedSiteProposal,
  PaletteColors,
} from '../types/siteprospec.js';
import { DEFAULT_HTML_EXAMPLES } from '../services/customHtmlTemplate.js';
import { buildStandaloneHtml } from '../services/htmlExporter.js';

const FIREBASE_PROJECT_ID = 'gen-lang-client-0681008616';
const FIREBASE_RTDB_URL = 'https://gen-lang-client-0681008616-default-rtdb.firebaseio.com';
const ROOT_ADMIN_EMAILS = [
  'jeanpierreowner@gmail.com',
  'mrplayboyhacker@gmail.com',
];
const DEFAULT_ADMIN_EMAILS = ['bobbocao7@gmail.com'];

const PUBLIC_PREVIEWS_COL = 'siteprospec_public_previews';
const ALLOWED_USERS_COL = 'siteprospec_allowed_users';
const PROSPECTS_COL = 'siteprospec_prospects';
const HISTORY_COL = 'siteprospec_history';
const HTML_EXAMPLES_COL = 'siteprospec_html_examples';
const USER_CONFIGS_COL = 'siteprospec_user_configs';

const VALID_TOKEN_RE = /^[a-zA-Z0-9_-]{6,32}$/;
const MAX_TEMP_PREVIEWS = 250;
const MAX_HTML_LENGTH = 3_000_000;
const IS_VERCEL = Boolean(process.env.VERCEL);
const RTDB_REST_TIMEOUT_MS = 1800;
const MAX_RTDB_DOC_BYTES = 4_000_000;
const DEFAULT_OR_TEXT_MODEL = 'openai/gpt-4o-mini';
const DEFAULT_OR_IMAGE_MODEL = 'bytedance-seed/seedream-4.5';

const DATA_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), 'siteprospec-data')
  : path.resolve(process.cwd(), 'data');
const STORE_PATH = path.join(DATA_DIR, 'siteprospec-store.json');

interface EncryptedApiConfigEnvelope {
  v: 1;
  iv: string;
  tag: string;
  data: string;
  updatedAt: number;
}

interface StoreData {
  allowedUsers: AllowedUser[];
  prospects: ProspectPreview[];
  history: ProspectHistoryEvent[];
  htmlExamples: HtmlTemplateExample[];
  userApiConfigs: Record<string, EncryptedApiConfigEnvelope>;
}

function normalizeEmail(email: string | undefined | null): string {
  return (email ?? '').trim().toLowerCase();
}

function isRootAdmin(email: string): boolean {
  return ROOT_ADMIN_EMAILS.includes(normalizeEmail(email));
}

function isDefaultAdmin(email: string): boolean {
  return DEFAULT_ADMIN_EMAILS.includes(normalizeEmail(email));
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function seedDefaultAdmins(list: AllowedUser[]): AllowedUser[] {
  const result = [...list];
  for (const adminEmail of DEFAULT_ADMIN_EMAILS) {
    const normalized = normalizeEmail(adminEmail);
    if (!result.some((u) => normalizeEmail(u.email) === normalized)) {
      result.push({
        email: normalized,
        role: 'admin',
        active: true,
        addedBy: ROOT_ADMIN_EMAILS[0],
        addedAt: 1733700000000,
        note: 'Administrador padrão',
      });
    }
  }
  return result;
}

function ensureStore(): StoreData {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(STORE_PATH)) {
      const initial: StoreData = {
        allowedUsers: seedDefaultAdmins([]),
        prospects: [],
        history: [],
        htmlExamples: [],
        userApiConfigs: {},
      };
      fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), 'utf8');
      return initial;
    }
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    const allowedUsers = seedDefaultAdmins(
      Array.isArray(parsed.allowedUsers) ? parsed.allowedUsers : []
    );
    return {
      allowedUsers,
      prospects: Array.isArray(parsed.prospects) ? parsed.prospects : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
      htmlExamples: Array.isArray(parsed.htmlExamples) ? parsed.htmlExamples : [],
      userApiConfigs:
        parsed.userApiConfigs &&
        typeof parsed.userApiConfigs === 'object' &&
        !Array.isArray(parsed.userApiConfigs)
          ? (parsed.userApiConfigs as Record<string, EncryptedApiConfigEnvelope>)
          : {},
    };
  } catch {
    return {
      allowedUsers: seedDefaultAdmins([]),
      prospects: [],
      history: [],
      htmlExamples: [],
      userApiConfigs: {},
    };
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

function sanitizeKeyValue(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u200B-\u200D\uFEFF\r\n]/g, '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/^Bearer\s+/i, '')
    .trim()
    .slice(0, 512);
}

function sanitizeApiConfigPayload(raw: unknown): ApiConfigState {
  const input =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const provider =
    input.provider === 'openrouter'
      ? 'openrouter'
      : input.provider === 'manus'
        ? 'manus'
        : 'gemini';
  return {
    provider,
    geminiKey: sanitizeKeyValue(input.geminiKey),
    openrouterKey: sanitizeKeyValue(input.openrouterKey),
    openrouterTextModel:
      typeof input.openrouterTextModel === 'string' && input.openrouterTextModel.trim()
        ? input.openrouterTextModel.trim().slice(0, 120)
        : DEFAULT_OR_TEXT_MODEL,
    openrouterImageModel:
      typeof input.openrouterImageModel === 'string' && input.openrouterImageModel.trim()
        ? input.openrouterImageModel.trim().slice(0, 120)
        : DEFAULT_OR_IMAGE_MODEL,
    manusKey: sanitizeKeyValue(input.manusKey),
    searchApiKey: sanitizeKeyValue(input.searchApiKey),
  };
}

function deriveUserConfigKey(email: string): Buffer {
  const masterSecret =
    process.env.SITEPROSPEC_KEYS_ENCRYPTION_SECRET?.trim() ||
    `${FIREBASE_PROJECT_ID}:${FIREBASE_RTDB_URL}:siteprospec-user-keys-v1`;
  return crypto
    .createHash('sha256')
    .update(`${masterSecret}:${normalizeEmail(email)}`)
    .digest();
}

function encryptAccountApiConfig(
  email: string,
  config: ApiConfigState
): EncryptedApiConfigEnvelope {
  const key = deriveUserConfigKey(email);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = JSON.stringify(sanitizeApiConfigPayload(config));
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    v: 1,
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
    updatedAt: Date.now(),
  };
}

function decryptAccountApiConfig(
  email: string,
  raw: unknown
): { config: ApiConfigState; updatedAt: number } | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (
    obj.v === 1 &&
    typeof obj.iv === 'string' &&
    typeof obj.tag === 'string' &&
    typeof obj.data === 'string'
  ) {
    try {
      const key = deriveUserConfigKey(email);
      const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        key,
        Buffer.from(obj.iv, 'base64')
      );
      decipher.setAuthTag(Buffer.from(obj.tag, 'base64'));
      const decrypted = Buffer.concat([
        decipher.update(Buffer.from(obj.data, 'base64')),
        decipher.final(),
      ]).toString('utf8');
      const parsed = JSON.parse(decrypted) as unknown;
      return {
        config: sanitizeApiConfigPayload(parsed),
        updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : Date.now(),
      };
    } catch {
      return null;
    }
  }
  if ('provider' in obj || 'geminiKey' in obj || 'searchApiKey' in obj) {
    return {
      config: sanitizeApiConfigPayload(obj),
      updatedAt: typeof obj.updatedAt === 'number' ? obj.updatedAt : 0,
    };
  }
  return null;
}

// --- Firebase Realtime Database REST helpers for stateless synchronization ---
function emailToDbKey(email: string): string {
  return Buffer.from(normalizeEmail(email), 'utf8').toString('base64url');
}

function isSafeSegment(value: string): boolean {
  return /^[a-zA-Z0-9_-]{1,256}$/.test(value);
}

let rtdbPermissionDenied = false;

function getDatabaseWarning(): string | undefined {
  return rtdbPermissionDenied
    ? 'O Realtime Database recusou acesso (verifique as regras de segurança do banco no Firebase Console).'
    : undefined;
}

function rtdbUrl(pathSegments: string[], bearerToken?: string): string {
  const safePath = pathSegments.map((seg) => encodeURIComponent(seg)).join('/');
  const base = `${FIREBASE_RTDB_URL}/${safePath}.json`;
  return bearerToken ? `${base}?auth=${encodeURIComponent(bearerToken)}` : base;
}

async function rtdbGetDoc<T>(
  collectionName: string,
  docId: string,
  bearerToken?: string
): Promise<T | null> {
  if (!isSafeSegment(collectionName) || !isSafeSegment(docId)) return null;
  try {
    const res = await fetch(rtdbUrl([collectionName, docId], bearerToken), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(RTDB_REST_TIMEOUT_MS),
    });
    if (res.status === 401 || res.status === 403) {
      rtdbPermissionDenied = true;
      return null;
    }
    if (!res.ok) return null;
    rtdbPermissionDenied = false;
    const json = (await res.json()) as T | null;
    if (!json || typeof json !== 'object') return null;
    return json;
  } catch {
    return null;
  }
}

async function rtdbSetDoc(
  collectionName: string,
  docId: string,
  data: object,
  bearerToken?: string
): Promise<boolean> {
  if (!isSafeSegment(collectionName) || !isSafeSegment(docId)) return false;
  try {
    const payloadStr = JSON.stringify(data);
    if (Buffer.byteLength(payloadStr, 'utf8') > MAX_RTDB_DOC_BYTES) {
      return false;
    }
    const res = await fetch(rtdbUrl([collectionName, docId], bearerToken), {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: payloadStr,
      signal: AbortSignal.timeout(RTDB_REST_TIMEOUT_MS),
    });
    if (res.status === 401 || res.status === 403) {
      rtdbPermissionDenied = true;
      return false;
    }
    if (!res.ok) return false;
    rtdbPermissionDenied = false;
    return true;
  } catch {
    return false;
  }
}

async function rtdbDeleteDoc(
  collectionName: string,
  docId: string,
  bearerToken?: string
): Promise<boolean> {
  if (!isSafeSegment(collectionName) || !isSafeSegment(docId)) return false;
  try {
    const res = await fetch(rtdbUrl([collectionName, docId], bearerToken), {
      method: 'DELETE',
      signal: AbortSignal.timeout(RTDB_REST_TIMEOUT_MS),
    });
    if (res.status === 401 || res.status === 403) {
      rtdbPermissionDenied = true;
      return false;
    }
    if (!res.ok) return false;
    rtdbPermissionDenied = false;
    return true;
  } catch {
    return false;
  }
}

async function rtdbListDocs<T>(
  collectionName: string,
  bearerToken?: string
): Promise<T[] | null> {
  if (!isSafeSegment(collectionName)) return null;
  try {
    const res = await fetch(rtdbUrl([collectionName], bearerToken), {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(RTDB_REST_TIMEOUT_MS),
    });
    if (res.status === 401 || res.status === 403) {
      rtdbPermissionDenied = true;
      return null;
    }
    if (!res.ok) return null;
    rtdbPermissionDenied = false;
    const json = (await res.json()) as Record<string, T> | null;
    if (!json || typeof json !== 'object') return [];
    return Object.values(json).filter((item): item is T => Boolean(item));
  } catch {
    return null;
  }
}

function mirrorTasks(tasks: Array<Promise<unknown>>): Promise<void> {
  if (!IS_VERCEL) {
    // Persistent Express server responds immediately while syncing RTDB asynchronously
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
  const now = Date.now();
  if (!force && now - lastAllowedSyncAt < SYNC_CACHE_TTL_MS) {
    return;
  }
  const remoteUsers = await rtdbListDocs<AllowedUser>(ALLOWED_USERS_COL, rawToken);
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
  if (access.authorized) {
    return access;
  }
  const directDoc = await rtdbGetDoc<AllowedUser>(
    ALLOWED_USERS_COL,
    emailToDbKey(email),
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

  const remote = await rtdbGetDoc<ProspectPreview>(PUBLIC_PREVIEWS_COL, token);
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
  void rtdbSetDoc(HISTORY_COL, full.id, full, bearerToken);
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

    if (user.authorized && isDefaultAdmin(user.email)) {
      const defaultEntry = store.allowedUsers.find(
        (u) => normalizeEmail(u.email) === normalizeEmail(user.email)
      );
      if (defaultEntry) {
        const mirrorTask = rtdbSetDoc(
          ALLOWED_USERS_COL,
          emailToDbKey(user.email),
          defaultEntry,
          user.rawToken
        );
        if (IS_VERCEL) await mirrorTask;
        else void mirrorTask;
      }
    }

    const updatedAccess = resolveUserRole(user.email);
    res.json({
      authorized: updatedAccess.authorized,
      role: updatedAccess.role,
      allowedUsers: updatedAccess.authorized ? store.allowedUsers : [],
      databaseWarning: getDatabaseWarning(),
    });
  });

  // Per-account encrypted API key configuration
  app.get(
    '/api/account/api-config',
    requireAuthToken,
    requireAuthorized,
    async (req: AuthedRequest, res: Response) => {
      const email = req.authUser!.email;
      const remoteDoc = await rtdbGetDoc<unknown>(
        USER_CONFIGS_COL,
        emailToDbKey(email),
        req.authUser!.rawToken
      );
      const fromRemote = remoteDoc ? decryptAccountApiConfig(email, remoteDoc) : null;
      const localEnvelope = store.userApiConfigs[email];
      const fromLocal = localEnvelope
        ? decryptAccountApiConfig(email, localEnvelope)
        : null;

      let chosen = fromRemote;
      if (fromLocal && (!chosen || fromLocal.updatedAt >= chosen.updatedAt)) {
        chosen = fromLocal;
      } else if (fromRemote && remoteDoc) {
        const envelope = remoteDoc as EncryptedApiConfigEnvelope;
        if (envelope.v === 1) {
          store.userApiConfigs[email] = envelope;
          saveStore();
        }
      }

      if (!chosen) {
        res.json({ config: null, updatedAt: 0 });
        return;
      }

      res.json({
        config: chosen.config,
        updatedAt: chosen.updatedAt,
      });
    }
  );

  app.put(
    '/api/account/api-config',
    requireAuthToken,
    requireAuthorized,
    async (req: AuthedRequest, res: Response) => {
      const email = req.authUser!.email;
      const sanitized = sanitizeApiConfigPayload(req.body?.config ?? req.body);
      const envelope = encryptAccountApiConfig(email, sanitized);
      store.userApiConfigs[email] = envelope;
      saveStore();

      await mirrorTasks([
        rtdbSetDoc(
          USER_CONFIGS_COL,
          emailToDbKey(email),
          envelope,
          req.authUser!.rawToken
        ),
      ]);

      res.json({
        config: sanitized,
        updatedAt: envelope.updatedAt,
      });
    }
  );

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
        databaseWarning: getDatabaseWarning(),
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
        rtdbSetDoc(
          ALLOWED_USERS_COL,
          emailToDbKey(email),
          record,
          req.authUser!.rawToken
        ),
      ]);

      res.json({
        allowedUsers: [...store.allowedUsers].sort((a, b) => b.addedAt - a.addedAt),
        databaseWarning: getDatabaseWarning(),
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
        rtdbSetDoc(
          ALLOWED_USERS_COL,
          emailToDbKey(targetEmail),
          user,
          req.authUser!.rawToken
        ),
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
        rtdbDeleteDoc(
          ALLOWED_USERS_COL,
          emailToDbKey(targetEmail),
          req.authUser!.rawToken
        ),
      ]);

      res.json({
        allowedUsers: [...store.allowedUsers].sort((a, b) => b.addedAt - a.addedAt),
      });
    }
  );

  app.get('/api/html-examples', async (_req: Request, res: Response) => {
    if (store.htmlExamples.length === 0) {
      const remoteExamples = await rtdbListDocs<HtmlTemplateExample>(HTML_EXAMPLES_COL);
      if (remoteExamples && remoteExamples.length > 0) {
        store.htmlExamples = remoteExamples;
        saveStore();
      }
    }
    res.json({
      examples:
        store.htmlExamples.length > 0 ? store.htmlExamples : DEFAULT_HTML_EXAMPLES,
    });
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
          rtdbSetDoc(HTML_EXAMPLES_COL, ex.id, ex, req.authUser!.rawToken)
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
      if (now - lastProspectsSyncAt >= SYNC_CACHE_TTL_MS) {
        [remoteProspects, remoteHistory] = await Promise.all([
          rtdbListDocs<ProspectPreview>(PROSPECTS_COL, req.authUser!.rawToken),
          rtdbListDocs<ProspectHistoryEvent>(HISTORY_COL, req.authUser!.rawToken),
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
        rtdbSetDoc(PROSPECTS_COL, prospect.id, prospect, req.authUser!.rawToken),
        rtdbSetDoc(PUBLIC_PREVIEWS_COL, prospect.token, prospect, req.authUser!.rawToken),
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
        rtdbSetDoc(PUBLIC_PREVIEWS_COL, token, prospect, req.authUser!.rawToken),
        rtdbSetDoc(PROSPECTS_COL, prospect.id, prospect, req.authUser!.rawToken),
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
          rtdbDeleteDoc(PUBLIC_PREVIEWS_COL, token, req.authUser!.rawToken),
        ]);
      } else {
        await mirrorTasks([
          rtdbSetDoc(PUBLIC_PREVIEWS_COL, token, snapshot, req.authUser!.rawToken),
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
        videos: Array.isArray(p.videos) ? p.videos.slice(0, 6) : [],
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
      rtdbSetDoc(PUBLIC_PREVIEWS_COL, prospect.token, prospect, authUser?.rawToken),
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
        rtdbSetDoc(PROSPECTS_COL, prospect.id, prospect, authUser.rawToken)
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
        void rtdbDeleteDoc(PUBLIC_PREVIEWS_COL, token);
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
      void mirrorTasks([
        rtdbSetDoc(PUBLIC_PREVIEWS_COL, prospect.token, prospect),
        rtdbSetDoc(PROSPECTS_COL, prospect.id, prospect),
      ]);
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
        void rtdbDeleteDoc(PUBLIC_PREVIEWS_COL, token);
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
      void mirrorTasks([
        rtdbSetDoc(PUBLIC_PREVIEWS_COL, prospect.token, prospect),
        rtdbSetDoc(PROSPECTS_COL, prospect.id, prospect),
      ]);
    }

    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader(
      'Content-Security-Policy',
      "sandbox allow-scripts allow-popups; default-src 'none'; script-src 'unsafe-inline' https://cdn.tailwindcss.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.tailwindcss.com; font-src https://fonts.gstatic.com data:; img-src https: http: data: blob:; media-src https: http: data: blob:; frame-src https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com; connect-src 'none';"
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
      await mirrorTasks([
        rtdbSetDoc(PUBLIC_PREVIEWS_COL, prospect.token, prospect),
        rtdbSetDoc(PROSPECTS_COL, prospect.id, prospect),
      ]);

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

  // --- Brand dominant color extraction (SSRF-hardened website analyzer) ---
  const isBlockedIpAddress = (rawIp: string): boolean => {
    const ip = rawIp.trim().toLowerCase();
    if (ip.startsWith('::ffff:')) {
      return isBlockedIpAddress(ip.slice(7));
    }
    const kind = net.isIP(ip);
    if (kind === 4) {
      const octets = ip.split('.').map(Number);
      if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
        return true;
      }
      const [a, b] = octets;
      if (a === 0 || a === 10 || a === 127) return true;
      if (a === 169 && b === 254) return true;
      if (a === 172 && b >= 16 && b <= 31) return true;
      if (a === 192 && b === 168) return true;
      if (a === 100 && b >= 64 && b <= 127) return true;
      if (a >= 224) return true;
      return false;
    }
    if (kind === 6) {
      if (ip === '::' || ip === '::1') return true;
      const firstHextet = Number.parseInt(ip.split(':')[0] || '0', 16);
      if ((firstHextet & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
      if ((firstHextet & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
      if ((firstHextet & 0xff00) === 0xff00) return true; // ff00::/8 multicast
      return false;
    }
    return true;
  };

  const assertSafePublicUrl = async (rawUrl: string): Promise<URL> => {
    const normalized = /^https?:\/\//i.test(rawUrl.trim())
      ? rawUrl.trim()
      : `https://${rawUrl.trim()}`;
    const parsed = new URL(normalized);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Protocolo não permitido.');
    }
    if (parsed.username || parsed.password) {
      throw new Error('URLs com credenciais não são permitidas.');
    }
    const hostname = parsed.hostname.toLowerCase().replace(/\.$/, '');
    if (
      !hostname ||
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal') ||
      hostname === 'metadata.google.internal' ||
      hostname === 'metadata'
    ) {
      throw new Error('Destino de rede local ou interno não permitido.');
    }
    if (net.isIP(hostname)) {
      if (isBlockedIpAddress(hostname)) {
        throw new Error('Endereço IP privado ou reservado não permitido.');
      }
      return parsed;
    }
    const records = await dns.lookup(hostname, { all: true });
    if (!records.length || records.some((r) => isBlockedIpAddress(r.address))) {
      throw new Error('O endereço resolvido aponta para rede privada ou reservada.');
    }
    return parsed;
  };

  const fetchSafePublicText = async (
    initialUrl: string,
    maxBytes: number,
    maxRedirects = 2
  ): Promise<{ text: string; contentType: string; finalUrl: string } | null> => {
    let currentUrl = await assertSafePublicUrl(initialUrl);
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const resp = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        headers: {
          Accept: 'text/html,text/css,application/xhtml+xml;q=0.9,*/*;q=0.5',
          'User-Agent': 'SiteProspecBot/1.0 (+https://siteprospec.app)',
        },
        signal: AbortSignal.timeout(4500),
      });

      if (resp.status >= 300 && resp.status < 400) {
        const location = resp.headers.get('location');
        if (!location || hop === maxRedirects) return null;
        const nextCandidate = new URL(location, currentUrl.toString()).toString();
        currentUrl = await assertSafePublicUrl(nextCandidate);
        continue;
      }

      if (!resp.ok) return null;
      const contentType = (resp.headers.get('content-type') || '').toLowerCase();
      if (
        !contentType.includes('text/html') &&
        !contentType.includes('text/css') &&
        !contentType.includes('application/xhtml+xml')
      ) {
        return null;
      }

      const reader = resp.body?.getReader();
      if (!reader) {
        const text = (await resp.text()).slice(0, maxBytes);
        return { text, contentType, finalUrl: currentUrl.toString() };
      }

      const chunks: Buffer[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          const remaining = maxBytes - total;
          if (remaining <= 0) break;
          chunks.push(Buffer.from(value.subarray(0, remaining)));
          total += Math.min(value.length, remaining);
          if (total >= maxBytes) {
            await reader.cancel().catch(() => undefined);
            break;
          }
        }
      }
      return {
        text: Buffer.concat(chunks).toString('utf8'),
        contentType,
        finalUrl: currentUrl.toString(),
      };
    }
    return null;
  };

  const toHexByte = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  const rgbToHex = (r: number, g: number, b: number) => `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`.toUpperCase();
  const hexToRgb = (hex: string): [number, number, number] | null => {
    let h = hex.replace('#', '').trim();
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
    return [
      Number.parseInt(h.slice(0, 2), 16),
      Number.parseInt(h.slice(2, 4), 16),
      Number.parseInt(h.slice(4, 6), 16),
    ];
  };
  const rgbToHsl = (r: number, g: number, b: number): [number, number, number] => {
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const l = (max + min) / 2;
    if (max === min) return [0, 0, l];
    const d = max - min;
    const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    let h = 0;
    if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    return [h / 6, s, l];
  };
  const hslToHex = (h: number, s: number, l: number): string => {
    const hue2rgb = (p: number, q: number, t: number) => {
      let tt = t;
      if (tt < 0) tt += 1;
      if (tt > 1) tt -= 1;
      if (tt < 1 / 6) return p + (q - p) * 6 * tt;
      if (tt < 1 / 2) return q;
      if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    return rgbToHex(
      hue2rgb(p, q, h + 1 / 3) * 255,
      hue2rgb(p, q, h) * 255,
      hue2rgb(p, q, h - 1 / 3) * 255
    );
  };

  const extractPaletteFromText = (sourceText: string, baseWeight = 1): Map<string, number> => {
    const weights = new Map<string, number>();
    const addColor = (hex: string, weight: number) => {
      const rgb = hexToRgb(hex);
      if (!rgb) return;
      const canonical = rgbToHex(rgb[0], rgb[1], rgb[2]);
      weights.set(canonical, (weights.get(canonical) ?? 0) + weight);
    };

    const metaThemeRe = /<meta[^>]+name=["'](?:theme-color|msapplication-TileColor)["'][^>]+content=["']([^"']+)["']/gi;
    for (const m of sourceText.matchAll(metaThemeRe)) {
      if (m[1]?.trim().startsWith('#')) addColor(m[1], 18 * baseWeight);
    }

    const cssVarRe = /--([a-z0-9_-]*(?:primary|brand|accent|main|theme|secondary|highlight)[a-z0-9_-]*)\s*:\s*(#[0-9a-fA-F]{3,6})\b/gi;
    for (const m of sourceText.matchAll(cssVarRe)) {
      addColor(m[2], 12 * baseWeight);
    }

    const hexRe = /#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{3})\b/g;
    let hexCount = 0;
    for (const m of sourceText.matchAll(hexRe)) {
      addColor(m[0], 1 * baseWeight);
      hexCount += 1;
      if (hexCount >= 500) break;
    }

    const rgbRe = /rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})(?:\s*[,/]\s*[\d.]+%?)?\s*\)/gi;
    let rgbCount = 0;
    for (const m of sourceText.matchAll(rgbRe)) {
      addColor(rgbToHex(Number(m[1]), Number(m[2]), Number(m[3])), 1 * baseWeight);
      rgbCount += 1;
      if (rgbCount >= 300) break;
    }

    return weights;
  };

  const buildBrandPaletteFromScores = (scoreMap: Map<string, number>): (PaletteColors & { swatches: string[] }) | null => {
    const clusters: Array<{ hex: string; rgb: [number, number, number]; score: number; sat: number; lum: number; hue: number }> = [];
    for (const [hex, score] of scoreMap.entries()) {
      const rgb = hexToRgb(hex);
      if (!rgb) continue;
      const [hue, sat, lum] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
      if (lum > 0.95 || lum < 0.04) continue;
      const existing = clusters.find(
        (c) => Math.hypot(c.rgb[0] - rgb[0], c.rgb[1] - rgb[1], c.rgb[2] - rgb[2]) < 34
      );
      if (existing) {
        existing.score += score;
        if (sat > existing.sat && score >= 2) {
          existing.hex = hex;
          existing.rgb = rgb;
          existing.sat = sat;
          existing.lum = lum;
          existing.hue = hue;
        }
      } else {
        clusters.push({ hex, rgb, score, sat, lum, hue });
      }
    }

    const vibrant = clusters
      .filter((c) => c.sat >= 0.18 && c.lum >= 0.14 && c.lum <= 0.78)
      .sort((a, b) => b.score * (1 + b.sat) - a.score * (1 + a.sat));

    const darks = clusters
      .filter((c) => c.lum < 0.35)
      .sort((a, b) => b.score - a.score);

    const primaryCluster = vibrant[0] || clusters.sort((a, b) => b.score - a.score)[0];
    if (!primaryCluster) return null;

    const secondCandidate =
      vibrant.find(
        (c) =>
          Math.hypot(
            c.rgb[0] - primaryCluster.rgb[0],
            c.rgb[1] - primaryCluster.rgb[1],
            c.rgb[2] - primaryCluster.rgb[2]
          ) > 70 && c.lum < 0.45
      ) || darks[0];

    const primary = primaryCluster.hex;
    const secondary = secondCandidate
      ? secondCandidate.hex
      : hslToHex(primaryCluster.hue, Math.min(0.45, primaryCluster.sat * 0.65), 0.16);
    const tertiary = hslToHex(primaryCluster.hue, Math.min(0.55, Math.max(0.2, primaryCluster.sat * 0.5)), 0.94);

    const swatches = [primary, secondary, tertiary, ...vibrant.slice(1, 5).map((c) => c.hex)].filter(
      (hex, idx, arr) => arr.indexOf(hex) === idx
    );

    return { primary, secondary, tertiary, swatches: swatches.slice(0, 6) };
  };

  app.post('/api/prospect/brand-colors', async (req: Request, res: Response) => {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    if (!rawUrl || rawUrl.length > 500) {
      res.status(400).json({ error: 'URL do site inválida.' });
      return;
    }

    try {
      await assertSafePublicUrl(rawUrl);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'URL bloqueada por política de segurança.',
      });
      return;
    }

    try {
      const htmlResult = await fetchSafePublicText(rawUrl, 512 * 1024, 2);
      if (!htmlResult) {
        res.status(422).json({ error: 'Não foi possível ler o HTML público deste site.' });
        return;
      }

      const combinedScores = extractPaletteFromText(htmlResult.text, 1);

      // If few chromatic colors were found inline, inspect first same-origin stylesheet safely
      const preliminary = buildBrandPaletteFromScores(combinedScores);
      if (!preliminary || combinedScores.size < 4) {
        const cssHrefMatch = htmlResult.text.match(
          /<link[^>]+rel=["'][^"']*stylesheet[^"']*["'][^>]+href=["']([^"']+)["']/i
        );
        if (cssHrefMatch?.[1]) {
          try {
            const cssUrl = new URL(cssHrefMatch[1], htmlResult.finalUrl);
            const baseHost = new URL(htmlResult.finalUrl).hostname;
            if (cssUrl.hostname === baseHost) {
              const cssResult = await fetchSafePublicText(cssUrl.toString(), 256 * 1024, 1);
              if (cssResult) {
                const cssScores = extractPaletteFromText(cssResult.text, 1.2);
                for (const [k, v] of cssScores.entries()) {
                  combinedScores.set(k, (combinedScores.get(k) ?? 0) + v);
                }
              }
            }
          } catch {
            // Non-fatal stylesheet fetch fallback
          }
        }
      }

      const palette = buildBrandPaletteFromScores(combinedScores);
      if (!palette) {
        res.json({ colors: null, swatches: [], source: 'website' });
        return;
      }

      res.json({
        colors: {
          primary: palette.primary,
          secondary: palette.secondary,
          tertiary: palette.tertiary,
        },
        swatches: palette.swatches,
        source: 'website',
      });
    } catch {
      res.json({ colors: null, swatches: [], source: 'website' });
    }
  });

  // --- SSRF-hardened Instagram profile & post media extractor ---
  const isInstagramWebHost = (hostname: string): boolean => {
    const h = hostname.toLowerCase().replace(/\.$/, '');
    return h === 'instagram.com' || h === 'www.instagram.com' || h === 'm.instagram.com';
  };

  const isInstagramMediaCdnHost = (hostname: string): boolean => {
    const h = hostname.toLowerCase().replace(/\.$/, '');
    return (
      isInstagramWebHost(h) ||
      h.endsWith('.cdninstagram.com') ||
      h === 'cdninstagram.com' ||
      h.endsWith('.fbcdn.net') ||
      h === 'fbcdn.net'
    );
  };

  const assertSafeInstagramUrl = async (
    rawUrl: string,
    allowMediaCdn = false
  ): Promise<URL> => {
    const parsed = await assertSafePublicUrl(rawUrl);
    const allowed = allowMediaCdn
      ? isInstagramMediaCdnHost(parsed.hostname)
      : isInstagramWebHost(parsed.hostname);
    if (!allowed) {
      throw new Error('Apenas URLs oficiais do Instagram são permitidas.');
    }
    return parsed;
  };

  const readBoundedBytes = async (
    resp: globalThis.Response,
    maxBytes: number
  ): Promise<Buffer> => {
    const reader = resp.body?.getReader();
    if (!reader) {
      const ab = await resp.arrayBuffer();
      return Buffer.from(ab.slice(0, maxBytes));
    }
    const chunks: Buffer[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        const remaining = maxBytes - total;
        if (remaining <= 0) break;
        chunks.push(Buffer.from(value.subarray(0, remaining)));
        total += Math.min(value.length, remaining);
        if (total >= maxBytes) {
          await reader.cancel().catch(() => undefined);
          break;
        }
      }
    }
    return Buffer.concat(chunks);
  };

  const fetchSafeInstagramBinaryAsDataUrl = async (
    imageUrl: string,
    maxBytes = 1_600_000
  ): Promise<string | null> => {
    try {
      let currentUrl = await assertSafeInstagramUrl(imageUrl, true);
      for (let hop = 0; hop <= 2; hop += 1) {
        const resp = await fetch(currentUrl.toString(), {
          method: 'GET',
          redirect: 'manual',
          headers: {
            Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8',
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
            Referer: 'https://www.instagram.com/',
          },
          signal: AbortSignal.timeout(4500),
        });
        if (resp.status >= 300 && resp.status < 400) {
          const loc = resp.headers.get('location');
          if (!loc || hop === 2) return null;
          currentUrl = await assertSafeInstagramUrl(
            new URL(loc, currentUrl.toString()).toString(),
            true
          );
          continue;
        }
        if (!resp.ok) return null;
        const ct = (resp.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
        if (!ct.startsWith('image/')) return null;
        const buf = await readBoundedBytes(resp, maxBytes);
        if (!buf.length || buf.length >= maxBytes) return null;
        return `data:${ct};base64,${buf.toString('base64')}`;
      }
      return null;
    } catch {
      return null;
    }
  };

  const fetchSafeInstagramText = async (
    targetUrl: string,
    headers: Record<string, string>
  ): Promise<{ text: string; status: number } | null> => {
    try {
      let currentUrl = await assertSafeInstagramUrl(targetUrl, false);
      for (let hop = 0; hop <= 2; hop += 1) {
        const resp = await fetch(currentUrl.toString(), {
          method: 'GET',
          redirect: 'manual',
          headers,
          signal: AbortSignal.timeout(5500),
        });
        if (resp.status >= 300 && resp.status < 400) {
          const loc = resp.headers.get('location');
          if (!loc || hop === 2) return null;
          const next = new URL(loc, currentUrl.toString()).toString();
          if (next.includes('/accounts/login')) {
            return { text: '', status: 401 };
          }
          currentUrl = await assertSafeInstagramUrl(next, false);
          continue;
        }
        const buf = await readBoundedBytes(resp, 900 * 1024);
        return { text: buf.toString('utf8'), status: resp.status };
      }
      return null;
    } catch {
      return null;
    }
  };

  const decodeHtmlAndJsonEscapes = (raw: string): string =>
    raw
      .replace(/\\u0026/gi, '&')
      .replace(/\\\//g, '/')
      .replace(/&amp;/gi, '&')
      .trim();

  app.post('/api/prospect/instagram-media', async (req: Request, res: Response) => {
    const rawInput = typeof req.body?.input === 'string' ? req.body.input.trim() : '';
    if (!rawInput || rawInput.length > 500) {
      res.status(400).json({ error: 'Informe um @usuário ou URL do Instagram válida.' });
      return;
    }

    const handleOnly = rawInput.match(/^@?([a-zA-Z0-9._]{1,30})$/)?.[1] || '';
    let targetUrl = '';
    let username = handleOnly;

    if (handleOnly) {
      targetUrl = `https://www.instagram.com/${handleOnly}/`;
    } else {
      let parsed: URL;
      try {
        const withProto = /^https?:\/\//i.test(rawInput) ? rawInput : `https://${rawInput}`;
        parsed = await assertSafeInstagramUrl(withProto, true);
      } catch (err) {
        res.status(400).json({
          error:
            err instanceof Error
              ? err.message
              : 'Informe uma URL oficial do Instagram ou @usuário.',
        });
        return;
      }

      // Direct image URL from Instagram / Facebook CDN
      if (!isInstagramWebHost(parsed.hostname)) {
        const directDataUrl = await fetchSafeInstagramBinaryAsDataUrl(parsed.toString());
        if (!directDataUrl) {
          res.status(422).json({
            error:
              'Não foi possível baixar a imagem deste link do Instagram. Baixe a foto e envie o arquivo manualmente.',
          });
          return;
        }
        res.json({
          instagramUrl: parsed.toString(),
          username: '',
          logoUrl: directDataUrl,
          photos: [directDataUrl],
          videos: [],
        });
        return;
      }

      targetUrl = parsed.toString();
      const segments = parsed.pathname.split('/').filter(Boolean);
      const reserved = new Set(['p', 'reel', 'reels', 'tv', 'stories', 'explore', 'accounts', 'api']);
      if (segments[0] && !reserved.has(segments[0].toLowerCase())) {
        const candidateUser = segments[0].replace(/^@/, '');
        if (/^[a-zA-Z0-9._]{1,30}$/.test(candidateUser)) {
          username = candidateUser;
        }
      }
    }

    const browserHeaders = {
      Accept: 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
      'Accept-Language': 'pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7',
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36',
    };

    let rawLogoCandidate: string | null = null;
    const rawPhotoCandidates: string[] = [];
    const rawVideoCandidates: string[] = [];

    const pushPhoto = (candidate?: string | null) => {
      if (!candidate) return;
      const decoded = decodeHtmlAndJsonEscapes(candidate);
      if (!/^https?:\/\//i.test(decoded)) return;
      if (!rawPhotoCandidates.includes(decoded)) {
        rawPhotoCandidates.push(decoded);
      }
    };

    const pushVideo = (candidate?: string | null) => {
      if (!candidate) return;
      const decoded = decodeHtmlAndJsonEscapes(candidate);
      if (!/^https?:\/\//i.test(decoded)) return;
      if (!rawVideoCandidates.includes(decoded)) {
        rawVideoCandidates.push(decoded);
      }
    };

    // 1. Try public web_profile_info endpoint when we have a profile username
    if (username) {
      const apiRes = await fetchSafeInstagramText(
        `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(
          username
        )}`,
        {
          ...browserHeaders,
          Accept: 'application/json',
          'x-ig-app-id': '936619743392459',
          Referer: `https://www.instagram.com/${encodeURIComponent(username)}/`,
        }
      );

      if (apiRes && apiRes.status >= 200 && apiRes.status < 300 && apiRes.text.startsWith('{')) {
        try {
          const payload = JSON.parse(apiRes.text) as {
            data?: {
              user?: {
                profile_pic_url_hd?: string;
                profile_pic_url?: string;
                edge_owner_to_timeline_media?: {
                  edges?: Array<{
                    node?: {
                      display_url?: string;
                      thumbnail_src?: string;
                      is_video?: boolean;
                      video_url?: string;
                      edge_sidecar_to_children?: {
                        edges?: Array<{ node?: { display_url?: string; video_url?: string } }>;
                      };
                    };
                  }>;
                };
              };
            };
          };
          const userObj = payload.data?.user;
          if (userObj) {
            rawLogoCandidate =
              userObj.profile_pic_url_hd || userObj.profile_pic_url || rawLogoCandidate;
            const edges = userObj.edge_owner_to_timeline_media?.edges || [];
            for (const edge of edges.slice(0, 8)) {
              const node = edge?.node;
              if (!node) continue;
              pushPhoto(node.display_url || node.thumbnail_src);
              if (node.video_url) pushVideo(node.video_url);
              const children = node.edge_sidecar_to_children?.edges || [];
              for (const child of children.slice(0, 3)) {
                pushPhoto(child?.node?.display_url);
                if (child?.node?.video_url) pushVideo(child.node.video_url);
              }
            }
          }
        } catch {
          // Ignore non-JSON response and fall through to HTML parsing
        }
      }
    }

    // 2. Fetch HTML (profile or specific /p/ /reel/ link) to extract og:image / embedded JSON
    if (!rawLogoCandidate || rawPhotoCandidates.length === 0) {
      const htmlRes = await fetchSafeInstagramText(targetUrl, browserHeaders);
      if (htmlRes && htmlRes.text) {
        const html = htmlRes.text;

        const profilePicMatch =
          html.match(/"profile_pic_url_hd":"([^"]+)"/) ||
          html.match(/"profile_pic_url":"([^"]+)"/);
        if (profilePicMatch?.[1] && !rawLogoCandidate) {
          rawLogoCandidate = decodeHtmlAndJsonEscapes(profilePicMatch[1]);
        }

        const metaPatterns = [
          /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/gi,
          /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/gi,
          /<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/gi,
        ];
        for (const re of metaPatterns) {
          for (const m of html.matchAll(re)) {
            if (m[1]) {
              const decoded = decodeHtmlAndJsonEscapes(m[1]);
              if (!rawLogoCandidate && username) {
                rawLogoCandidate = decoded;
              }
              pushPhoto(decoded);
            }
          }
        }

        for (const m of html.matchAll(/"display_url":"([^"]+)"/g)) {
          if (m[1]) pushPhoto(m[1]);
          if (rawPhotoCandidates.length >= 8) break;
        }
        for (const m of html.matchAll(/"video_url":"([^"]+)"/g)) {
          if (m[1]) pushVideo(m[1]);
          if (rawVideoCandidates.length >= 4) break;
        }
      }
    }

    // Download & inline images as Data URLs so Chrome CORP (same-origin) never blocks them
    const [resolvedLogo, resolvedPhotos] = await Promise.all([
      rawLogoCandidate ? fetchSafeInstagramBinaryAsDataUrl(rawLogoCandidate) : Promise.resolve(null),
      Promise.all(
        rawPhotoCandidates.slice(0, 6).map((url) => fetchSafeInstagramBinaryAsDataUrl(url))
      ),
    ]);

    const finalPhotos = resolvedPhotos.filter((u): u is string => Boolean(u));
    const finalLogo = resolvedLogo || finalPhotos[0] || null;
    const normalizedInstaUrl = username
      ? `https://www.instagram.com/${username}/`
      : targetUrl;

    if (!finalLogo && finalPhotos.length === 0) {
      res.json({
        instagramUrl: normalizedInstaUrl,
        username,
        logoUrl: null,
        photos: [],
        videos: rawVideoCandidates.slice(0, 4),
        warning:
          'O Instagram restringiu a leitura automática desse link/perfil (conta privada ou bloqueio temporário). Você pode colar a URL direta da imagem ou enviar as fotos manualmente.',
      });
      return;
    }

    res.json({
      instagramUrl: normalizedInstaUrl,
      username,
      logoUrl: finalLogo,
      photos: finalPhotos,
      videos: rawVideoCandidates.slice(0, 4),
    });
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

  const sendUpstreamJson = (
    res: Response,
    status: number,
    text: string,
    fallbackMessage: string
  ) => {
    try {
      const parsed = JSON.parse(text) as unknown;
      res.status(status).json(parsed);
    } catch {
      res.status(status >= 400 ? status : 502).json({
        error: {
          message: text.trim().slice(0, 300) || fallbackMessage,
        },
      });
    }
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
          Accept: 'application/json',
          'x-manus-api-key': token,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(IS_VERCEL ? 9_000 : 20_000),
      });
      const text = await upstream.text();
      sendUpstreamJson(
        res,
        upstream.status,
        text,
        'Resposta inválida ao iniciar tarefa na Manus AI.'
      );
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'TimeoutError';
      res.status(isTimeout ? 504 : 502).json({
        error: {
          message: isTimeout
            ? 'Tempo limite ao iniciar tarefa na Manus AI. Tente novamente.'
            : 'Falha ao conectar com a API da Manus AI.',
        },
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
          signal: AbortSignal.timeout(IS_VERCEL ? 8_500 : 15_000),
        }
      );
      const text = await upstream.text();
      sendUpstreamJson(
        res,
        upstream.status,
        text,
        'Resposta inválida ao consultar o status da tarefa na Manus AI.'
      );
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
          signal: AbortSignal.timeout(IS_VERCEL ? 8_500 : 15_000),
        }
      );
      const text = await upstream.text();
      sendUpstreamJson(
        res,
        upstream.status,
        text,
        'Resposta inválida ao buscar resposta da Manus AI.'
      );
    } catch {
      res.status(502).json({
        error: { message: 'Falha ao buscar resposta da Manus AI.' },
      });
    }
  });

  return app;
}
