import {
  equalTo,
  get,
  orderByChild,
  query,
  ref,
  remove,
  set,
  update,
} from 'firebase/database';
import {
  auth,
  DEFAULT_ADMIN_EMAILS,
  emailToDbKey,
  isDefaultAdminEmail,
  isRootAdminEmail,
  normalizeEmail,
  ROOT_ADMIN_EMAILS,
  rtdb,
} from './firebase';
import { DEFAULT_HTML_EXAMPLES } from '../services/customHtmlTemplate';
import { buildStandaloneHtml } from '../services/htmlExporter';
import type {
  ApiConfigState,
  GeneratedSiteProposal,
  HtmlTemplateExample,
} from '../types/siteprospec';
import type {
  AllowedUser,
  HistoryEventType,
  ProspectHistoryEvent,
  ProspectPreview,
  ProspectStatus,
} from '../types';

const ALLOWED_USERS_COL = 'siteprospec_allowed_users';
const PROSPECTS_COL = 'siteprospec_prospects';
const HISTORY_COL = 'siteprospec_history';
const PUBLIC_PREVIEWS_COL = 'siteprospec_public_previews';
const HTML_EXAMPLES_COL = 'siteprospec_html_examples';
const USER_CONFIGS_COL = 'siteprospec_user_configs';
const LOCAL_TEMP_PREVIEWS_KEY = 'SITEPROSPEC_LOCAL_TEMP_PREVIEWS';
const VALID_TOKEN_RE = /^[a-zA-Z0-9_-]{6,32}$/;
const MAX_RTDB_HTML_CHARS = 2_000_000;

function seedDefaultAdminsInList(users: AllowedUser[]): AllowedUser[] {
  const result = [...users];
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
  return result.sort((a, b) => b.addedAt - a.addedAt);
}

function mirrorInBackground(tasks: Array<Promise<unknown>>): void {
  void Promise.allSettled(tasks);
}

async function withinMs<T>(
  promise: Promise<T>,
  ms: number,
  timeoutMessage: string
): Promise<T> {
  let timer: number | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        timer = window.setTimeout(() => reject(new Error(timeoutMessage)), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
}

export interface AccessCheckResult {
  authorized: boolean;
  role: 'root_admin' | 'admin' | 'operator';
  allowedUsers: AllowedUser[];
  firestoreWarning?: string;
}

export interface PublicPreviewPayload {
  found: boolean;
  expired: boolean;
  token?: string;
  businessName?: string;
  htmlContent?: string;
  expiresAt?: number;
  serverNow?: number;
  error?: string;
}

function generateRandomHex(byteCount: number): string {
  const bytes = new Uint8Array(byteCount);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function readLocalTempPreviews(): Record<string, ProspectPreview> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(LOCAL_TEMP_PREVIEWS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, ProspectPreview>;
    if (!parsed || typeof parsed !== 'object') return {};
    const now = Date.now();
    const active: Record<string, ProspectPreview> = {};
    let pruned = false;
    for (const [key, item] of Object.entries(parsed)) {
      if (item && !item.revoked && now < item.expiresAt) {
        active[key] = item;
      } else {
        pruned = true;
      }
    }
    if (pruned) {
      window.localStorage.setItem(LOCAL_TEMP_PREVIEWS_KEY, JSON.stringify(active));
    }
    return active;
  } catch {
    return {};
  }
}

function saveLocalTempPreview(prospect: ProspectPreview): void {
  if (typeof window === 'undefined') return;
  try {
    const current = readLocalTempPreviews();
    const entries = Object.entries(current).sort(
      (a, b) => b[1].createdAt - a[1].createdAt
    );
    const trimmed = Object.fromEntries(entries.slice(0, 14));
    trimmed[prospect.token] = prospect;
    window.localStorage.setItem(LOCAL_TEMP_PREVIEWS_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

type OptionalApiResponse<T> =
  | { available: true; data: T }
  | { available: false };

async function apiFetchOptional<T>(
  path: string,
  idToken?: string,
  options: RequestInit = {}
): Promise<OptionalApiResponse<T>> {
  const freshToken =
    (idToken && auth.currentUser
      ? await auth.currentUser.getIdToken().catch(() => null)
      : null) || idToken;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (freshToken) {
    headers.Authorization = `Bearer ${freshToken}`;
  }

  let res: Response;
  try {
    res = await fetch(path, { ...options, headers });
  } catch {
    return { available: false };
  }

  const contentType = res.headers.get('content-type') || '';
  if (res.status === 404 || !contentType.includes('application/json')) {
    return { available: false };
  }

  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Erro HTTP ${res.status}`);
  }
  return { available: true, data };
}

async function rtdbReadCollection<T>(col: string): Promise<T[]> {
  const snap = await get(ref(rtdb, col));
  if (!snap.exists()) return [];
  const raw = snap.val() as Record<string, T> | null;
  if (!raw || typeof raw !== 'object') return [];
  return Object.values(raw).filter((item): item is T => Boolean(item));
}

export async function listHtmlTemplateExamples(): Promise<HtmlTemplateExample[]> {
  try {
    const response = await fetch('/api/html-examples');
    const contentType = response.headers.get('content-type') || '';
    if (response.status !== 404 && contentType.includes('application/json')) {
      const data = (await response.json().catch(() => ({}))) as {
        examples?: HtmlTemplateExample[];
        error?: string;
      };
      if (response.ok && Array.isArray(data.examples) && data.examples.length > 0) {
        return data.examples;
      }
    }
  } catch {
    // Fall through to Realtime Database
  }

  try {
    const fromRtdb = await rtdbReadCollection<HtmlTemplateExample>(HTML_EXAMPLES_COL);
    if (fromRtdb.length > 0) {
      return fromRtdb;
    }
  } catch {
    // Fall through to built-in examples
  }

  return DEFAULT_HTML_EXAMPLES;
}

export async function saveHtmlTemplateExamples(
  idToken: string,
  examples: HtmlTemplateExample[]
): Promise<HtmlTemplateExample[]> {
  const normalized = examples.map((ex) => ({
    ...ex,
    updatedAt: Date.now(),
  }));

  const serverRes = await apiFetchOptional<{ examples: HtmlTemplateExample[] }>(
    '/api/admin/html-examples',
    idToken,
    {
      method: 'PUT',
      body: JSON.stringify({ examples: normalized }),
    }
  );

  if (serverRes.available) {
    const map: Record<string, HtmlTemplateExample> = {};
    for (const ex of serverRes.data.examples) {
      map[ex.id] = ex;
    }
    mirrorInBackground([set(ref(rtdb, HTML_EXAMPLES_COL), map)]);
    return serverRes.data.examples;
  }

  const map: Record<string, HtmlTemplateExample> = {};
  for (const ex of normalized) {
    map[ex.id] = ex;
  }
  await set(ref(rtdb, HTML_EXAMPLES_COL), map);
  return normalized;
}

export async function loadAccountApiConfig(
  idToken: string,
  email: string
): Promise<ApiConfigState | null> {
  const normalized = normalizeEmail(email);
  if (!normalized) return null;

  const serverRes = await apiFetchOptional<{
    config: ApiConfigState | null;
    updatedAt?: number;
  }>('/api/account/api-config', idToken).catch(
    () =>
      ({ available: false }) as OptionalApiResponse<{
        config: ApiConfigState | null;
        updatedAt?: number;
      }>
  );

  if (serverRes.available) {
    return serverRes.data.config ?? null;
  }

  try {
    const snap = await get(ref(rtdb, `${USER_CONFIGS_COL}/${emailToDbKey(normalized)}`));
    if (!snap.exists()) return null;
    const raw = snap.val() as Record<string, unknown> | null;
    if (!raw || typeof raw !== 'object') return null;
    if (raw.v === 1 && typeof raw.data === 'string') {
      return null;
    }
    return {
      provider:
        raw.provider === 'openrouter'
          ? 'openrouter'
          : raw.provider === 'manus'
            ? 'manus'
            : 'gemini',
      geminiKey: typeof raw.geminiKey === 'string' ? raw.geminiKey : '',
      openrouterKey: typeof raw.openrouterKey === 'string' ? raw.openrouterKey : '',
      openrouterTextModel:
        typeof raw.openrouterTextModel === 'string' && raw.openrouterTextModel.trim()
          ? raw.openrouterTextModel.trim()
          : 'openai/gpt-4o-mini',
      openrouterImageModel:
        typeof raw.openrouterImageModel === 'string' && raw.openrouterImageModel.trim()
          ? raw.openrouterImageModel.trim()
          : 'bytedance-seed/seedream-4.5',
      manusKey: typeof raw.manusKey === 'string' ? raw.manusKey : '',
      searchApiKey: typeof raw.searchApiKey === 'string' ? raw.searchApiKey : '',
    };
  } catch {
    return null;
  }
}

export async function saveAccountApiConfig(
  idToken: string,
  email: string,
  config: ApiConfigState
): Promise<{ savedToAccount: boolean; config: ApiConfigState }> {
  const normalized = normalizeEmail(email);
  if (!normalized) {
    return { savedToAccount: false, config };
  }

  const serverRes = await apiFetchOptional<{
    config: ApiConfigState;
    updatedAt: number;
  }>('/api/account/api-config', idToken, {
    method: 'PUT',
    body: JSON.stringify({ config }),
  }).catch(
    () =>
      ({ available: false }) as OptionalApiResponse<{
        config: ApiConfigState;
        updatedAt: number;
      }>
  );

  if (serverRes.available) {
    return {
      savedToAccount: true,
      config: serverRes.data.config,
    };
  }

  try {
    await withinMs(
      set(ref(rtdb, `${USER_CONFIGS_COL}/${emailToDbKey(normalized)}`), {
        ...config,
        updatedAt: Date.now(),
      }),
      3500,
      'Tempo esgotado ao salvar configurações na conta.'
    );
    return { savedToAccount: true, config };
  } catch {
    return { savedToAccount: false, config };
  }
}

async function withTimeout<T>(
  promise: Promise<T>,
  ms: number,
  fallback: T
): Promise<T> {
  let timer: number | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((resolve) => {
        timer = window.setTimeout(() => resolve(fallback), ms);
      }),
    ]);
  } catch {
    return fallback;
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
}

const RTDB_PERMISSION_WARNING =
  'O Realtime Database retornou erro de permissão. Verifique as regras de acesso do banco no Firebase Console.';

export async function verifyUserAccess(
  email: string,
  idToken: string
): Promise<AccessCheckResult> {
  const normalized = normalizeEmail(email);
  let dbWarning: string | undefined;
  let serverErrorMsg: string | undefined;

  const rtdbPromise = Promise.all([
    rtdbReadCollection<AllowedUser>(ALLOWED_USERS_COL).catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : '';
      if (msg.toLowerCase().includes('permission')) {
        dbWarning = RTDB_PERMISSION_WARNING;
      } else if (msg) {
        dbWarning = msg;
      }
      return [] as AllowedUser[];
    }),
    get(ref(rtdb, `${ALLOWED_USERS_COL}/${emailToDbKey(normalized)}`))
      .then((snap) => (snap.exists() ? [snap.val() as AllowedUser] : []))
      .catch(() => [] as AllowedUser[]),
  ]).then(([list, own]) => [...list, ...own]);

  const serverPromise = apiFetchOptional<{
    authorized: boolean;
    role: 'root_admin' | 'admin' | 'operator';
    allowedUsers: AllowedUser[];
    databaseWarning?: string;
  }>('/api/auth/session', idToken, {
    method: 'POST',
    body: JSON.stringify({}),
  })
    .then((r) => (r.available ? r.data : null))
    .catch((err: unknown) => {
      serverErrorMsg =
        err instanceof Error ? err.message : 'Erro ao validar sessão no servidor.';
      return null;
    });

  const [allowedUsersFromRtdb, serverRes] = await Promise.all([
    withTimeout(rtdbPromise, 2000, [] as AllowedUser[]),
    serverPromise,
  ]);

  if (serverRes?.databaseWarning) {
    dbWarning = serverRes.databaseWarning;
  } else if (serverErrorMsg && !dbWarning) {
    dbWarning = serverErrorMsg;
  }

  const mergedMap = new Map<string, AllowedUser>();
  for (const u of [...allowedUsersFromRtdb, ...(serverRes?.allowedUsers ?? [])]) {
    if (!u?.email) continue;
    const key = normalizeEmail(u.email);
    const prev = mergedMap.get(key);
    if (!prev || (u.addedAt ?? 0) >= (prev.addedAt ?? 0)) {
      mergedMap.set(key, { ...u, email: key });
    }
  }
  const allowedUsers = seedDefaultAdminsInList(
    Array.from(mergedMap.values())
  );

  if (isRootAdminEmail(normalized)) {
    return {
      authorized: true,
      role: 'root_admin',
      allowedUsers,
      firestoreWarning: dbWarning,
    };
  }

  const foundEntry = allowedUsers.find(
    (u) => normalizeEmail(u.email) === normalized
  );
  const foundActive = foundEntry && foundEntry.active ? foundEntry : undefined;

  if (foundActive && isDefaultAdminEmail(normalized)) {
    mirrorInBackground([
      set(ref(rtdb, `${ALLOWED_USERS_COL}/${emailToDbKey(normalized)}`), foundActive),
    ]);
  }

  if (serverRes) {
    if (serverRes.authorized) {
      return {
        authorized: true,
        role: serverRes.role,
        allowedUsers,
        firestoreWarning: dbWarning,
      };
    }
    if (foundActive) {
      return {
        authorized: true,
        role: foundActive.role,
        allowedUsers,
        firestoreWarning: dbWarning,
      };
    }
    return {
      authorized: false,
      role: serverRes.role,
      allowedUsers,
      firestoreWarning: dbWarning,
    };
  }

  return {
    authorized: Boolean(foundActive),
    role: foundActive?.role ?? 'operator',
    allowedUsers,
    firestoreWarning: dbWarning,
  };
}

async function fetchAllowedUsersFromRtdb(): Promise<AllowedUser[]> {
  const list = await rtdbReadCollection<AllowedUser>(ALLOWED_USERS_COL);
  return list
    .filter((u) => Boolean(u?.email))
    .map((u) => ({ ...u, email: normalizeEmail(u.email) }))
    .sort((a, b) => b.addedAt - a.addedAt);
}

export async function listAllowedUsers(idToken: string): Promise<AllowedUser[]> {
  const rtdbPromise = fetchAllowedUsersFromRtdb().catch(() => [] as AllowedUser[]);

  const [rtdbList, serverRes] = await Promise.all([
    withTimeout(rtdbPromise, 2000, [] as AllowedUser[]),
    apiFetchOptional<{ allowedUsers: AllowedUser[] }>(
      '/api/admin/allowed-users',
      idToken
    ).catch(() => ({ available: false }) as OptionalApiResponse<{ allowedUsers: AllowedUser[] }>),
  ]);

  const serverUsers = serverRes.available ? serverRes.data.allowedUsers : [];
  const map = new Map<string, AllowedUser>();
  for (const item of [...rtdbList, ...serverUsers]) {
    if (!item?.email) continue;
    const key = normalizeEmail(item.email);
    const existing = map.get(key);
    if (!existing || item.addedAt >= existing.addedAt) {
      map.set(key, { ...item, email: key });
    }
  }
  return seedDefaultAdminsInList(Array.from(map.values()));
}

export async function addAllowedUser(
  idToken: string,
  payload: { email: string; role: 'admin' | 'operator'; note?: string; addedBy: string }
): Promise<AllowedUser[]> {
  const email = normalizeEmail(payload.email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Informe um endereço de e-mail válido.');
  }
  if (isRootAdminEmail(email)) {
    throw new Error('Este e-mail já é um Admin Raiz permanente.');
  }

  const record: AllowedUser = {
    email,
    role: payload.role,
    active: true,
    addedBy: normalizeEmail(payload.addedBy),
    addedAt: Date.now(),
    note: payload.note?.trim() || '',
  };

  const dbKey = emailToDbKey(email);
  const serverRes = await apiFetchOptional<{ allowedUsers: AllowedUser[] }>(
    '/api/admin/allowed-users',
    idToken,
    {
      method: 'POST',
      body: JSON.stringify(record),
    }
  ).catch(() => ({ available: false }) as OptionalApiResponse<{ allowedUsers: AllowedUser[] }>);

  if (serverRes.available) {
    mirrorInBackground([set(ref(rtdb, `${ALLOWED_USERS_COL}/${dbKey}`), record)]);
    return serverRes.data.allowedUsers;
  }

  try {
    await withinMs(
      set(ref(rtdb, `${ALLOWED_USERS_COL}/${dbKey}`), record),
      4000,
      'Tempo esgotado ao salvar e-mail no Realtime Database.'
    );
  } catch (err) {
    throw new Error(
      err instanceof Error && err.message.includes('Tempo esgotado')
        ? err.message
        : 'Não foi possível salvar o usuário no Realtime Database. Verifique as regras do banco.'
    );
  }

  const list = await withTimeout(
    fetchAllowedUsersFromRtdb(),
    2000,
    [] as AllowedUser[]
  );
  if (!list.some((u) => normalizeEmail(u.email) === email)) {
    return [record, ...list].sort((a, b) => b.addedAt - a.addedAt);
  }
  return list;
}

export async function toggleAllowedUser(
  idToken: string,
  email: string,
  active: boolean
): Promise<AllowedUser[]> {
  const normalized = normalizeEmail(email);
  if (isRootAdminEmail(normalized)) {
    throw new Error('Não é possível alterar o status de um Admin Raiz.');
  }

  const dbKey = emailToDbKey(normalized);
  const serverRes = await apiFetchOptional<{ allowedUsers: AllowedUser[] }>(
    `/api/admin/allowed-users/${encodeURIComponent(normalized)}`,
    idToken,
    {
      method: 'PATCH',
      body: JSON.stringify({ active }),
    }
  ).catch(() => ({ available: false }) as OptionalApiResponse<{ allowedUsers: AllowedUser[] }>);

  if (serverRes.available) {
    mirrorInBackground([
      update(ref(rtdb, `${ALLOWED_USERS_COL}/${dbKey}`), { active }),
    ]);
    return serverRes.data.allowedUsers;
  }

  try {
    await withinMs(
      update(ref(rtdb, `${ALLOWED_USERS_COL}/${dbKey}`), { active }),
      4000,
      'Tempo esgotado ao atualizar o usuário no Realtime Database.'
    );
  } catch (err) {
    throw new Error(
      err instanceof Error && err.message.includes('Tempo esgotado')
        ? err.message
        : 'Não foi possível atualizar o usuário no Realtime Database.'
    );
  }

  return await withTimeout(
    fetchAllowedUsersFromRtdb(),
    2000,
    [] as AllowedUser[]
  );
}

export async function removeAllowedUser(
  idToken: string,
  email: string
): Promise<AllowedUser[]> {
  const normalized = normalizeEmail(email);
  if (isRootAdminEmail(normalized)) {
    throw new Error('Não é possível remover um Admin Raiz.');
  }

  const dbKey = emailToDbKey(normalized);
  const serverRes = await apiFetchOptional<{ allowedUsers: AllowedUser[] }>(
    `/api/admin/allowed-users/${encodeURIComponent(normalized)}`,
    idToken,
    {
      method: 'DELETE',
    }
  ).catch(() => ({ available: false }) as OptionalApiResponse<{ allowedUsers: AllowedUser[] }>);

  if (serverRes.available) {
    mirrorInBackground([remove(ref(rtdb, `${ALLOWED_USERS_COL}/${dbKey}`))]);
    return serverRes.data.allowedUsers;
  }

  try {
    await withinMs(
      remove(ref(rtdb, `${ALLOWED_USERS_COL}/${dbKey}`)),
      4000,
      'Tempo esgotado ao remover o usuário no Realtime Database.'
    );
  } catch (err) {
    throw new Error(
      err instanceof Error && err.message.includes('Tempo esgotado')
        ? err.message
        : 'Não foi possível remover o usuário no Realtime Database.'
    );
  }

  return await withTimeout(
    fetchAllowedUsersFromRtdb(),
    2000,
    [] as AllowedUser[]
  );
}

export async function loadProspectsAndHistory(idToken: string): Promise<{
  prospects: ProspectPreview[];
  history: ProspectHistoryEvent[];
}> {
  const rtdbPromise = Promise.all([
    rtdbReadCollection<ProspectPreview>(PROSPECTS_COL),
    rtdbReadCollection<ProspectHistoryEvent>(HISTORY_COL),
  ])
    .then(([prospects, history]) => ({ prospects, history }))
    .catch(() => ({
      prospects: [] as ProspectPreview[],
      history: [] as ProspectHistoryEvent[],
    }));

  const [rtdbData, serverRes] = await Promise.all([
    withTimeout(rtdbPromise, 2000, {
      prospects: [] as ProspectPreview[],
      history: [] as ProspectHistoryEvent[],
    }),
    apiFetchOptional<{
      prospects: ProspectPreview[];
      history: ProspectHistoryEvent[];
    }>('/api/prospects', idToken).catch(
      () =>
        ({ available: false }) as OptionalApiResponse<{
          prospects: ProspectPreview[];
          history: ProspectHistoryEvent[];
        }>
    ),
  ]);

  const serverProspects = serverRes.available ? serverRes.data.prospects : [];
  const serverHistory = serverRes.available ? serverRes.data.history : [];

  const prospectMap = new Map<string, ProspectPreview>();
  const now = Date.now();
  for (const p of [...rtdbData.prospects, ...serverProspects]) {
    if (!p?.id) continue;
    if (p.temporary && (p.revoked || now >= p.expiresAt)) {
      void remove(ref(rtdb, `${PROSPECTS_COL}/${p.id}`)).catch(() => undefined);
      void remove(ref(rtdb, `${PUBLIC_PREVIEWS_COL}/${p.token}`)).catch(() => undefined);
      continue;
    }
    const existing = prospectMap.get(p.id);
    if (
      !existing ||
      p.viewCount > existing.viewCount ||
      (p.lastViewedAt ?? 0) > (existing.lastViewedAt ?? 0) ||
      p.expiresAt !== existing.expiresAt
    ) {
      prospectMap.set(p.id, p);
    }
  }

  const historyMap = new Map<string, ProspectHistoryEvent>();
  for (const h of [...rtdbData.history, ...serverHistory]) {
    if (!h?.id) continue;
    historyMap.set(h.id, h);
  }

  return {
    prospects: Array.from(prospectMap.values()).sort((a, b) => b.createdAt - a.createdAt),
    history: Array.from(historyMap.values()).sort((a, b) => b.timestamp - a.timestamp),
  };
}

export async function createPublicTimedPreview(
  payload: {
    proposal: GeneratedSiteProposal;
    durationMinutes: number;
    styleTone: string;
  },
  idToken?: string
): Promise<{
  prospect: ProspectPreview;
  event: ProspectHistoryEvent | null;
  previewPath: string;
  htmlPath: string;
}> {
  const serverRes = await apiFetchOptional<{
    prospect: ProspectPreview;
    event: ProspectHistoryEvent | null;
    previewPath: string;
    htmlPath: string;
  }>('/api/public/previews', idToken, {
    method: 'POST',
    body: JSON.stringify(payload),
  }).catch(
    () =>
      ({ available: false }) as OptionalApiResponse<{
        prospect: ProspectPreview;
        event: ProspectHistoryEvent | null;
        previewPath: string;
        htmlPath: string;
      }>
  );

  if (serverRes.available) {
    const { prospect, event, previewPath, htmlPath } = serverRes.data;
    saveLocalTempPreview(prospect);
    if (prospect.htmlContent.length <= MAX_RTDB_HTML_CHARS) {
      const mirrorList: Array<Promise<unknown>> = [
        set(ref(rtdb, `${PUBLIC_PREVIEWS_COL}/${prospect.token}`), prospect),
      ];
      if (idToken && event) {
        mirrorList.push(
          set(ref(rtdb, `${PROSPECTS_COL}/${prospect.id}`), prospect),
          set(ref(rtdb, `${HISTORY_COL}/${event.id}`), event)
        );
      }
      mirrorInBackground(mirrorList);
    }

    return {
      prospect,
      event: event ?? null,
      previewPath: previewPath || `/preview/${prospect.token}`,
      htmlPath: htmlPath || `/api/public/preview/${prospect.token}/html`,
    };
  }

  // Fallback when /api/public/previews is unavailable (static deployment)
  const p = payload.proposal;
  const businessName = String(p.place?.name ?? '').trim().slice(0, 160);
  if (!businessName) {
    throw new Error('Nome do estabelecimento é obrigatório para gerar a prévia.');
  }

  const safeProposal: GeneratedSiteProposal = {
    ...p,
    mode: 'basico',
    firebaseSnippet: '',
    gallery: Array.isArray(p.gallery) ? p.gallery.slice(0, 12) : [],
  };
  const htmlContent = buildStandaloneHtml(safeProposal);

  const rawMinutes = Number(payload.durationMinutes);
  const durationMinutes = Number.isFinite(rawMinutes)
    ? Math.max(1, Math.min(43200, Math.round(rawMinutes)))
    : 1440;

  const now = Date.now();
  const token = generateRandomHex(8);
  const id = `pros_${generateRandomHex(6)}`;
  const activeEmail = auth.currentUser?.email
    ? normalizeEmail(auth.currentUser.email)
    : 'visitante-local';
  const activeName = auth.currentUser?.displayName || 'Uso local';

  const prospect: ProspectPreview = {
    id,
    token,
    businessName,
    niche: String(p.place?.category ?? 'Estabelecimento local').trim().slice(0, 120),
    city: String(p.place?.address ?? '').trim().slice(0, 240),
    phone: String(p.place?.phone ?? '').trim().slice(0, 60),
    currentWebsite: String(p.place?.website ?? '').trim().slice(0, 300),
    objective: String(p.content?.hero?.title ?? '').trim().slice(0, 240),
    styleTone: String(payload.styleTone ?? 'Corporativo Moderno').trim().slice(0, 80),
    htmlContent,
    pitchWhatsApp: `Olá! Preparei uma prévia do site para ${businessName}: {{LINK_PREVIA}}`,
    pitchEmail: `Prévia de site para ${businessName}: {{LINK_PREVIA}}`,
    auditSummary: [],
    status: 'gerado',
    createdByEmail: activeEmail,
    createdByName: activeName,
    createdAt: now,
    durationMinutes,
    expiresAt: now + durationMinutes * 60 * 1000,
    revoked: false,
    viewCount: 0,
    temporary: true,
  };

  let event: ProspectHistoryEvent | null = null;
  if (idToken) {
    event = {
      id: `evt_${generateRandomHex(6)}`,
      prospectId: prospect.id,
      token: prospect.token,
      businessName: prospect.businessName,
      type: 'preview_created',
      description: `Prévia temporária gerada (${durationMinutes} min).`,
      actorEmail: activeEmail,
      timestamp: now,
    };
  }

  saveLocalTempPreview(prospect);
  if (htmlContent.length <= MAX_RTDB_HTML_CHARS) {
    const writes: Array<Promise<unknown>> = [
      set(ref(rtdb, `${PUBLIC_PREVIEWS_COL}/${prospect.token}`), prospect),
    ];
    if (idToken && event) {
      writes.push(
        set(ref(rtdb, `${PROSPECTS_COL}/${prospect.id}`), prospect),
        set(ref(rtdb, `${HISTORY_COL}/${event.id}`), event)
      );
    }
    await withTimeout(Promise.allSettled(writes), 2000, []);
  }

  return {
    prospect,
    event,
    previewPath: `/preview/${prospect.token}`,
    htmlPath: `/api/public/preview/${prospect.token}/html`,
  };
}

export async function loadPublicPreviewByToken(
  token: string
): Promise<PublicPreviewPayload> {
  if (!VALID_TOKEN_RE.test(token)) {
    return {
      found: false,
      expired: false,
      error: 'Link de prévia inválido ou não encontrado.',
    };
  }

  try {
    const res = await fetch(`/api/public/preview/${encodeURIComponent(token)}`);
    const contentType = res.headers.get('content-type') || '';
    if (contentType.includes('application/json')) {
      const json = (await res.json().catch(() => ({}))) as PublicPreviewPayload;
      if (res.status === 410 || json.expired) {
        return { ...json, found: true, expired: true };
      }
      if (res.ok && json.found) {
        return json;
      }
    }
  } catch {
    // Fall through to Realtime Database / local fallback
  }

  let prospect: ProspectPreview | null = null;
  try {
    const snap = await get(ref(rtdb, `${PUBLIC_PREVIEWS_COL}/${token}`));
    if (snap.exists()) {
      prospect = snap.val() as ProspectPreview;
    }
  } catch {
    // Continue to query / local fallback
  }

  if (!prospect) {
    try {
      const qSnap = await get(
        query(ref(rtdb, PROSPECTS_COL), orderByChild('token'), equalTo(token))
      );
      if (qSnap.exists()) {
        const val = qSnap.val() as Record<string, ProspectPreview>;
        prospect = Object.values(val)[0] ?? null;
      }
    } catch {
      // Ignore if .indexOn is not configured
    }
  }

  if (!prospect) {
    const localMap = readLocalTempPreviews();
    prospect = localMap[token] ?? null;
  }

  if (!prospect) {
    return {
      found: false,
      expired: false,
      error: 'Prévia não encontrada ou expirada.',
    };
  }

  const now = Date.now();
  const isExpired = Boolean(prospect.revoked) || now >= prospect.expiresAt;
  if (isExpired) {
    if (prospect.temporary) {
      void remove(ref(rtdb, `${PUBLIC_PREVIEWS_COL}/${token}`)).catch(() => undefined);
    }
    return {
      found: true,
      expired: true,
      businessName: prospect.businessName,
      expiresAt: prospect.expiresAt,
      serverNow: now,
    };
  }

  return {
    found: true,
    expired: false,
    token: prospect.token,
    businessName: prospect.businessName,
    htmlContent: prospect.htmlContent,
    expiresAt: prospect.expiresAt,
    serverNow: now,
  };
}

export async function saveProspectPreview(
  idToken: string,
  preview: ProspectPreview
): Promise<{ prospect: ProspectPreview; event: ProspectHistoryEvent }> {
  const serverRes = await apiFetchOptional<{
    prospect: ProspectPreview;
    event: ProspectHistoryEvent;
  }>('/api/prospects', idToken, {
    method: 'POST',
    body: JSON.stringify(preview),
  }).catch(
    () =>
      ({ available: false }) as OptionalApiResponse<{
        prospect: ProspectPreview;
        event: ProspectHistoryEvent;
      }>
  );

  if (serverRes.available) {
    if (serverRes.data.prospect.htmlContent.length <= MAX_RTDB_HTML_CHARS) {
      mirrorInBackground([
        set(
          ref(rtdb, `${PUBLIC_PREVIEWS_COL}/${serverRes.data.prospect.token}`),
          serverRes.data.prospect
        ),
        set(
          ref(rtdb, `${PROSPECTS_COL}/${serverRes.data.prospect.id}`),
          serverRes.data.prospect
        ),
        set(ref(rtdb, `${HISTORY_COL}/${serverRes.data.event.id}`), serverRes.data.event),
      ]);
    }
    return serverRes.data;
  }

  const now = Date.now();
  const token =
    preview.token && VALID_TOKEN_RE.test(preview.token)
      ? preview.token
      : generateRandomHex(6);
  const id = preview.id || `pros_${generateRandomHex(6)}`;
  const email = normalizeEmail(auth.currentUser?.email) || preview.createdByEmail || 'operador';
  const durationMinutes = Math.max(1, Math.min(43200, Number(preview.durationMinutes) || 1440));

  const prospect: ProspectPreview = {
    ...preview,
    id,
    token,
    createdByEmail: email,
    createdByName: auth.currentUser?.displayName || preview.createdByName || email,
    createdAt: preview.createdAt || now,
    durationMinutes,
    expiresAt: preview.expiresAt || now + durationMinutes * 60 * 1000,
    revoked: false,
    viewCount: preview.viewCount || 0,
  };

  const event: ProspectHistoryEvent = {
    id: `evt_${generateRandomHex(6)}`,
    prospectId: prospect.id,
    token: prospect.token,
    businessName: prospect.businessName,
    type: 'preview_created',
    description: `Prévia gerada com temporizador de ${durationMinutes} min.`,
    actorEmail: email,
    timestamp: now,
  };

  await withTimeout<unknown>(
    Promise.allSettled([
      set(ref(rtdb, `${PUBLIC_PREVIEWS_COL}/${prospect.token}`), prospect),
      set(ref(rtdb, `${PROSPECTS_COL}/${prospect.id}`), prospect),
      set(ref(rtdb, `${HISTORY_COL}/${event.id}`), event),
    ]),
    2500,
    []
  );

  return { prospect, event };
}

export async function extendProspectTimer(
  idToken: string,
  token: string,
  addMinutes: number
): Promise<{ prospect: ProspectPreview; event: ProspectHistoryEvent }> {
  const serverRes = await apiFetchOptional<{
    prospect: ProspectPreview;
    event: ProspectHistoryEvent;
  }>(`/api/previews/${encodeURIComponent(token)}/timer`, idToken, {
    method: 'PATCH',
    body: JSON.stringify({ addMinutes }),
  }).catch(
    () =>
      ({ available: false }) as OptionalApiResponse<{
        prospect: ProspectPreview;
        event: ProspectHistoryEvent;
      }>
  );

  if (serverRes.available) {
    mirrorInBackground([
      update(ref(rtdb, `${PUBLIC_PREVIEWS_COL}/${token}`), {
        expiresAt: serverRes.data.prospect.expiresAt,
        revoked: false,
        status: serverRes.data.prospect.status,
      }),
      update(ref(rtdb, `${PROSPECTS_COL}/${serverRes.data.prospect.id}`), {
        expiresAt: serverRes.data.prospect.expiresAt,
        revoked: false,
        status: serverRes.data.prospect.status,
      }),
      set(ref(rtdb, `${HISTORY_COL}/${serverRes.data.event.id}`), serverRes.data.event),
    ]);
    return serverRes.data;
  }

  const snap = await get(ref(rtdb, `${PUBLIC_PREVIEWS_COL}/${token}`));
  if (!snap.exists()) {
    throw new Error('Prévia não encontrada.');
  }
  const current = snap.val() as ProspectPreview;
  const base = Math.max(Date.now(), current.expiresAt);
  const nextStatus: ProspectStatus =
    current.status === 'expirado'
      ? current.viewCount > 0
        ? 'visualizado'
        : 'enviado'
      : current.status;

  const updated: ProspectPreview = {
    ...current,
    expiresAt: base + addMinutes * 60 * 1000,
    revoked: false,
    status: nextStatus,
  };
  const email = normalizeEmail(auth.currentUser?.email) || 'operador';
  const event: ProspectHistoryEvent = {
    id: `evt_${generateRandomHex(6)}`,
    prospectId: updated.id,
    token: updated.token,
    businessName: updated.businessName,
    type: 'timer_extended',
    description: `Temporizador estendido em +${addMinutes} min.`,
    actorEmail: email,
    timestamp: Date.now(),
  };

  await withTimeout<unknown>(
    Promise.allSettled([
      update(ref(rtdb, `${PUBLIC_PREVIEWS_COL}/${token}`), {
        expiresAt: updated.expiresAt,
        revoked: false,
        status: updated.status,
      }),
      update(ref(rtdb, `${PROSPECTS_COL}/${updated.id}`), {
        expiresAt: updated.expiresAt,
        revoked: false,
        status: updated.status,
      }),
      set(ref(rtdb, `${HISTORY_COL}/${event.id}`), event),
    ]),
    2000,
    []
  );

  return { prospect: updated, event };
}

export async function revokeProspectPreview(
  idToken: string,
  token: string
): Promise<{ prospect: ProspectPreview; event: ProspectHistoryEvent }> {
  const serverRes = await apiFetchOptional<{
    prospect: ProspectPreview;
    event: ProspectHistoryEvent;
  }>(`/api/previews/${encodeURIComponent(token)}/revoke`, idToken, {
    method: 'POST',
  }).catch(
    () =>
      ({ available: false }) as OptionalApiResponse<{
        prospect: ProspectPreview;
        event: ProspectHistoryEvent;
      }>
  );

  if (serverRes.available) {
    mirrorInBackground([
      update(ref(rtdb, `${PROSPECTS_COL}/${serverRes.data.prospect.id}`), {
        revoked: true,
        status: 'expirado',
      }),
      remove(ref(rtdb, `${PUBLIC_PREVIEWS_COL}/${token}`)),
      set(ref(rtdb, `${HISTORY_COL}/${serverRes.data.event.id}`), serverRes.data.event),
    ]);
    return serverRes.data;
  }

  const snap = await get(ref(rtdb, `${PUBLIC_PREVIEWS_COL}/${token}`));
  if (!snap.exists()) {
    throw new Error('Prévia não encontrada.');
  }
  const current = snap.val() as ProspectPreview;
  const updated: ProspectPreview = {
    ...current,
    revoked: true,
    expiresAt: Math.min(current.expiresAt, Date.now()),
    status: current.status === 'aprovado' ? 'aprovado' : 'expirado',
  };
  const email = normalizeEmail(auth.currentUser?.email) || 'operador';
  const event: ProspectHistoryEvent = {
    id: `evt_${generateRandomHex(6)}`,
    prospectId: updated.id,
    token: updated.token,
    businessName: updated.businessName,
    type: 'preview_revoked',
    description: 'Prévia encerrada manualmente antes do término do temporizador.',
    actorEmail: email,
    timestamp: Date.now(),
  };

  await withTimeout<unknown>(
    Promise.allSettled([
      remove(ref(rtdb, `${PUBLIC_PREVIEWS_COL}/${token}`)),
      update(ref(rtdb, `${PROSPECTS_COL}/${updated.id}`), {
        revoked: true,
        status: updated.status,
        expiresAt: updated.expiresAt,
      }),
      set(ref(rtdb, `${HISTORY_COL}/${event.id}`), event),
    ]),
    2000,
    []
  );

  return { prospect: updated, event };
}

export async function logProspectEvent(
  idToken: string,
  payload: {
    prospectId: string;
    token: string;
    businessName: string;
    type: HistoryEventType;
    description: string;
    status?: ProspectStatus;
  }
): Promise<ProspectHistoryEvent> {
  const serverRes = await apiFetchOptional<{ event: ProspectHistoryEvent }>(
    '/api/prospects/events',
    idToken,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  ).catch(
    () => ({ available: false }) as OptionalApiResponse<{ event: ProspectHistoryEvent }>
  );

  if (serverRes.available) {
    const tasks: Array<Promise<unknown>> = [
      set(ref(rtdb, `${HISTORY_COL}/${serverRes.data.event.id}`), serverRes.data.event),
    ];
    if (payload.status) {
      tasks.push(
        update(ref(rtdb, `${PROSPECTS_COL}/${payload.prospectId}`), {
          status: payload.status,
        })
      );
    }
    mirrorInBackground(tasks);
    return serverRes.data.event;
  }

  const email = normalizeEmail(auth.currentUser?.email) || 'operador';
  const event: ProspectHistoryEvent = {
    id: `evt_${generateRandomHex(6)}`,
    prospectId: payload.prospectId,
    token: payload.token,
    businessName: payload.businessName,
    type: payload.type,
    description: payload.description,
    actorEmail: email,
    timestamp: Date.now(),
  };

  try {
    await set(ref(rtdb, `${HISTORY_COL}/${event.id}`), event);
    if (payload.status) {
      await update(ref(rtdb, `${PROSPECTS_COL}/${payload.prospectId}`), {
        status: payload.status,
      });
    }
  } catch {
    // Non-blocking
  }

  return event;
}
