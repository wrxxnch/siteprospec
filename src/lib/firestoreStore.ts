import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, isRootAdminEmail, normalizeEmail } from './firebase';
import { buildStandaloneHtml } from '../services/htmlExporter';
import type {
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
const LOCAL_TEMP_PREVIEWS_KEY = 'SITEPROSPEC_LOCAL_TEMP_PREVIEWS';
const VALID_TOKEN_RE = /^[a-zA-Z0-9_-]{6,32}$/;
const MAX_FIRESTORE_HTML_CHARS = 800_000;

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

let clientFirestoreMissing = false;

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

export async function listHtmlTemplateExamples(): Promise<HtmlTemplateExample[]> {
  try {
    const response = await fetch('/api/html-examples');
    const contentType = response.headers.get('content-type') || '';
    if (response.status !== 404 && contentType.includes('application/json')) {
      const data = (await response.json().catch(() => ({}))) as {
        examples?: HtmlTemplateExample[];
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error || `Erro HTTP ${response.status}`);
      }
      return Array.isArray(data.examples) ? data.examples : [];
    }
  } catch {
    // Fall through to Firestore
  }

  try {
    const snap = await getDocs(collection(db, HTML_EXAMPLES_COL));
    return snap.docs.map((d) => d.data() as HtmlTemplateExample);
  } catch {
    return [];
  }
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
    return serverRes.data.examples;
  }

  await Promise.all(
    normalized.map((ex) => setDoc(doc(db, HTML_EXAMPLES_COL, ex.id), ex))
  );
  return normalized;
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

const FIRESTORE_MISSING_WARNING =
  'O banco Cloud Firestore (default) ainda não foi criado no projeto Firebase gen-lang-client-0681008616. Sem o Firestore ativo, novos e-mails liberados ficam salvos apenas no servidor atual (não sincronizam entre Vercel e AI Studio).';

export async function verifyUserAccess(
  email: string,
  idToken: string
): Promise<AccessCheckResult> {
  const normalized = normalizeEmail(email);
  let firestoreWarning: string | undefined;
  let serverErrorMsg: string | undefined;

  const firestorePromise = clientFirestoreMissing
    ? Promise.resolve([] as AllowedUser[])
    : Promise.all([
        getDocs(collection(db, ALLOWED_USERS_COL))
          .then((snap) => snap.docs.map((d) => d.data() as AllowedUser))
          .catch((err: unknown) => {
            const msg = err instanceof Error ? err.message : '';
            if (msg.includes('does not exist') || msg.includes('NOT_FOUND')) {
              clientFirestoreMissing = true;
              firestoreWarning = FIRESTORE_MISSING_WARNING;
            } else if (msg) {
              firestoreWarning = msg;
            }
            return [] as AllowedUser[];
          }),
        getDoc(doc(db, ALLOWED_USERS_COL, normalized))
          .then((snap) => (snap.exists() ? [snap.data() as AllowedUser] : []))
          .catch(() => [] as AllowedUser[]),
      ]).then(([list, own]) => [...list, ...own]);

  const serverPromise = apiFetchOptional<{
    authorized: boolean;
    role: 'root_admin' | 'admin' | 'operator';
    allowedUsers: AllowedUser[];
    firestoreMissing?: boolean;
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

  const [allowedUsersFromFs, serverRes] = await Promise.all([
    withTimeout(firestorePromise, 900, [] as AllowedUser[]),
    serverPromise,
  ]);

  if (serverRes?.firestoreMissing) {
    clientFirestoreMissing = true;
    firestoreWarning = FIRESTORE_MISSING_WARNING;
  } else if (serverErrorMsg && !firestoreWarning) {
    firestoreWarning = serverErrorMsg;
  }

  const mergedMap = new Map<string, AllowedUser>();
  for (const u of [...allowedUsersFromFs, ...(serverRes?.allowedUsers ?? [])]) {
    const key = normalizeEmail(u.email);
    const prev = mergedMap.get(key);
    if (!prev || u.addedAt >= prev.addedAt) {
      mergedMap.set(key, { ...u, email: key });
    }
  }
  const allowedUsers = Array.from(mergedMap.values()).sort(
    (a, b) => b.addedAt - a.addedAt
  );

  if (isRootAdminEmail(normalized)) {
    return {
      authorized: true,
      role: 'root_admin',
      allowedUsers,
      firestoreWarning,
    };
  }

  const foundInList = allowedUsers.find(
    (u) => normalizeEmail(u.email) === normalized && u.active
  );

  if (serverRes) {
    if (serverRes.authorized) {
      return {
        authorized: true,
        role: serverRes.role,
        allowedUsers,
        firestoreWarning,
      };
    }
    if (foundInList) {
      return {
        authorized: true,
        role: foundInList.role,
        allowedUsers,
        firestoreWarning,
      };
    }
    return {
      authorized: false,
      role: serverRes.role,
      allowedUsers,
      firestoreWarning,
    };
  }

  return {
    authorized: Boolean(foundInList),
    role: foundInList?.role ?? 'operator',
    allowedUsers,
    firestoreWarning,
  };
}

async function fetchAllowedUsersFromFirestore(): Promise<AllowedUser[]> {
  const snap = await getDocs(collection(db, ALLOWED_USERS_COL));
  return snap.docs
    .map((d) => d.data() as AllowedUser)
    .map((u) => ({ ...u, email: normalizeEmail(u.email) }))
    .sort((a, b) => b.addedAt - a.addedAt);
}

export async function listAllowedUsers(idToken: string): Promise<AllowedUser[]> {
  const firestorePromise = clientFirestoreMissing
    ? Promise.resolve([] as AllowedUser[])
    : fetchAllowedUsersFromFirestore().catch(() => [] as AllowedUser[]);

  const [firestoreList, serverRes] = await Promise.all([
    withTimeout(firestorePromise, 1500, [] as AllowedUser[]),
    apiFetchOptional<{ allowedUsers: AllowedUser[]; firestoreMissing?: boolean }>(
      '/api/admin/allowed-users',
      idToken
    ),
  ]);

  if (serverRes.available && serverRes.data.firestoreMissing) {
    clientFirestoreMissing = true;
  }

  const serverUsers = serverRes.available ? serverRes.data.allowedUsers : [];
  const map = new Map<string, AllowedUser>();
  for (const item of [...firestoreList, ...serverUsers]) {
    const key = normalizeEmail(item.email);
    const existing = map.get(key);
    if (!existing || item.addedAt >= existing.addedAt) {
      map.set(key, { ...item, email: key });
    }
  }
  return Array.from(map.values()).sort((a, b) => b.addedAt - a.addedAt);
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

  const serverRes = await apiFetchOptional<{
    allowedUsers: AllowedUser[];
    firestoreMissing?: boolean;
  }>('/api/admin/allowed-users', idToken, {
    method: 'POST',
    body: JSON.stringify(record),
  });

  if (serverRes.available) {
    if (serverRes.data.firestoreMissing) {
      clientFirestoreMissing = true;
    }
    if (!clientFirestoreMissing) {
      mirrorInBackground([setDoc(doc(db, ALLOWED_USERS_COL, email), record)]);
    }
    return serverRes.data.allowedUsers;
  }

  try {
    await withinMs(
      setDoc(doc(db, ALLOWED_USERS_COL, email), record),
      4000,
      'Tempo esgotado ao salvar e-mail no Firestore.'
    );
  } catch (err) {
    throw new Error(
      err instanceof Error && err.message.includes('Tempo esgotado')
        ? err.message
        : 'Não foi possível salvar o usuário no Firestore. Verifique as permissões do Firestore.'
    );
  }

  const list = await withTimeout(
    fetchAllowedUsersFromFirestore(),
    1500,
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

  const serverRes = await apiFetchOptional<{
    allowedUsers: AllowedUser[];
    firestoreMissing?: boolean;
  }>(`/api/admin/allowed-users/${encodeURIComponent(normalized)}`, idToken, {
    method: 'PATCH',
    body: JSON.stringify({ active }),
  });

  if (serverRes.available) {
    if (serverRes.data.firestoreMissing) {
      clientFirestoreMissing = true;
    }
    if (!clientFirestoreMissing) {
      mirrorInBackground([
        updateDoc(doc(db, ALLOWED_USERS_COL, normalized), { active }),
      ]);
    }
    return serverRes.data.allowedUsers;
  }

  try {
    await withinMs(
      updateDoc(doc(db, ALLOWED_USERS_COL, normalized), { active }),
      4000,
      'Tempo esgotado ao atualizar o usuário no Firestore.'
    );
  } catch (err) {
    throw new Error(
      err instanceof Error && err.message.includes('Tempo esgotado')
        ? err.message
        : 'Não foi possível atualizar o usuário no Firestore.'
    );
  }

  return await withTimeout(
    fetchAllowedUsersFromFirestore(),
    1500,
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

  const serverRes = await apiFetchOptional<{
    allowedUsers: AllowedUser[];
    firestoreMissing?: boolean;
  }>(`/api/admin/allowed-users/${encodeURIComponent(normalized)}`, idToken, {
    method: 'DELETE',
  });

  if (serverRes.available) {
    if (serverRes.data.firestoreMissing) {
      clientFirestoreMissing = true;
    }
    if (!clientFirestoreMissing) {
      mirrorInBackground([deleteDoc(doc(db, ALLOWED_USERS_COL, normalized))]);
    }
    return serverRes.data.allowedUsers;
  }

  try {
    await withinMs(
      deleteDoc(doc(db, ALLOWED_USERS_COL, normalized)),
      4000,
      'Tempo esgotado ao remover o usuário no Firestore.'
    );
  } catch (err) {
    throw new Error(
      err instanceof Error && err.message.includes('Tempo esgotado')
        ? err.message
        : 'Não foi possível remover o usuário no Firestore.'
    );
  }

  return await withTimeout(
    fetchAllowedUsersFromFirestore(),
    1500,
    [] as AllowedUser[]
  );
}

export async function loadProspectsAndHistory(idToken: string): Promise<{
  prospects: ProspectPreview[];
  history: ProspectHistoryEvent[];
}> {
  const fsPromise = clientFirestoreMissing
    ? Promise.resolve({
        prospects: [] as ProspectPreview[],
        history: [] as ProspectHistoryEvent[],
      })
    : Promise.all([
        getDocs(query(collection(db, PROSPECTS_COL), orderBy('createdAt', 'desc'))),
        getDocs(query(collection(db, HISTORY_COL), orderBy('timestamp', 'desc'))),
      ])
        .then(([pSnap, hSnap]) => ({
          prospects: pSnap.docs.map((d) => d.data() as ProspectPreview),
          history: hSnap.docs.map((d) => d.data() as ProspectHistoryEvent),
        }))
        .catch(() => ({
          prospects: [] as ProspectPreview[],
          history: [] as ProspectHistoryEvent[],
        }));

  const [fsData, serverRes] = await Promise.all([
    withTimeout(fsPromise, 1500, {
      prospects: [] as ProspectPreview[],
      history: [] as ProspectHistoryEvent[],
    }),
    apiFetchOptional<{
      prospects: ProspectPreview[];
      history: ProspectHistoryEvent[];
    }>('/api/prospects', idToken),
  ]);

  const serverProspects = serverRes.available ? serverRes.data.prospects : [];
  const serverHistory = serverRes.available ? serverRes.data.history : [];

  const prospectMap = new Map<string, ProspectPreview>();
  const now = Date.now();
  for (const p of [...fsData.prospects, ...serverProspects]) {
    if (p.temporary && (p.revoked || now >= p.expiresAt)) {
      void deleteDoc(doc(db, PROSPECTS_COL, p.id)).catch(() => undefined);
      void deleteDoc(doc(db, PUBLIC_PREVIEWS_COL, p.token)).catch(() => undefined);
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
  for (const h of [...fsData.history, ...serverHistory]) {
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
  });

  if (serverRes.available) {
    const { prospect, event, previewPath, htmlPath } = serverRes.data;
    saveLocalTempPreview(prospect);
    if (prospect.htmlContent.length <= MAX_FIRESTORE_HTML_CHARS) {
      const mirrorList: Array<Promise<unknown>> = [
        setDoc(doc(db, PUBLIC_PREVIEWS_COL, prospect.token), prospect),
      ];
      if (idToken && event) {
        mirrorList.push(
          setDoc(doc(db, PROSPECTS_COL, prospect.id), prospect),
          setDoc(doc(db, HISTORY_COL, event.id), event)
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
  if (htmlContent.length <= MAX_FIRESTORE_HTML_CHARS) {
    const writes: Array<Promise<unknown>> = [
      setDoc(doc(db, PUBLIC_PREVIEWS_COL, prospect.token), prospect),
    ];
    if (idToken && event) {
      writes.push(
        setDoc(doc(db, PROSPECTS_COL, prospect.id), prospect),
        setDoc(doc(db, HISTORY_COL, event.id), event)
      );
    }
    await withTimeout(Promise.allSettled(writes), 1500, []);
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
    // Fall through to Firestore / local fallback
  }

  // Check Firestore public previews collection
  let prospect: ProspectPreview | null = null;
  try {
    const snap = await getDoc(doc(db, PUBLIC_PREVIEWS_COL, token));
    if (snap.exists()) {
      prospect = snap.data() as ProspectPreview;
    }
  } catch {
    // Continue to query / local fallback
  }

  if (!prospect) {
    try {
      const qSnap = await getDocs(
        query(collection(db, PROSPECTS_COL), where('token', '==', token))
      );
      if (!qSnap.empty) {
        prospect = qSnap.docs[0].data() as ProspectPreview;
      }
    } catch {
      // Ignore if Firestore rules restrict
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
      void deleteDoc(doc(db, PUBLIC_PREVIEWS_COL, token)).catch(() => undefined);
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
  });

  if (serverRes.available) {
    if (serverRes.data.prospect.htmlContent.length <= MAX_FIRESTORE_HTML_CHARS) {
      mirrorInBackground([
        setDoc(doc(db, PUBLIC_PREVIEWS_COL, serverRes.data.prospect.token), serverRes.data.prospect),
        setDoc(doc(db, PROSPECTS_COL, serverRes.data.prospect.id), serverRes.data.prospect),
        setDoc(doc(db, HISTORY_COL, serverRes.data.event.id), serverRes.data.event),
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
      setDoc(doc(db, PUBLIC_PREVIEWS_COL, prospect.token), prospect),
      setDoc(doc(db, PROSPECTS_COL, prospect.id), prospect),
      setDoc(doc(db, HISTORY_COL, event.id), event),
    ]),
    2000,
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
  });

  if (serverRes.available) {
    mirrorInBackground([
      updateDoc(doc(db, PUBLIC_PREVIEWS_COL, token), {
        expiresAt: serverRes.data.prospect.expiresAt,
        revoked: false,
        status: serverRes.data.prospect.status,
      }),
      updateDoc(doc(db, PROSPECTS_COL, serverRes.data.prospect.id), {
        expiresAt: serverRes.data.prospect.expiresAt,
        revoked: false,
        status: serverRes.data.prospect.status,
      }),
      setDoc(doc(db, HISTORY_COL, serverRes.data.event.id), serverRes.data.event),
    ]);
    return serverRes.data;
  }

  const snap = await getDoc(doc(db, PUBLIC_PREVIEWS_COL, token));
  if (!snap.exists()) {
    throw new Error('Prévia não encontrada.');
  }
  const current = snap.data() as ProspectPreview;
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
      updateDoc(doc(db, PUBLIC_PREVIEWS_COL, token), {
        expiresAt: updated.expiresAt,
        revoked: false,
        status: updated.status,
      }),
      updateDoc(doc(db, PROSPECTS_COL, updated.id), {
        expiresAt: updated.expiresAt,
        revoked: false,
        status: updated.status,
      }),
      setDoc(doc(db, HISTORY_COL, event.id), event),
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
  });

  if (serverRes.available) {
    mirrorInBackground([
      updateDoc(doc(db, PROSPECTS_COL, serverRes.data.prospect.id), {
        revoked: true,
        status: 'expirado',
      }),
      deleteDoc(doc(db, PUBLIC_PREVIEWS_COL, token)),
      setDoc(doc(db, HISTORY_COL, serverRes.data.event.id), serverRes.data.event),
    ]);
    return serverRes.data;
  }

  const snap = await getDoc(doc(db, PUBLIC_PREVIEWS_COL, token));
  if (!snap.exists()) {
    throw new Error('Prévia não encontrada.');
  }
  const current = snap.data() as ProspectPreview;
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
      deleteDoc(doc(db, PUBLIC_PREVIEWS_COL, token)),
      updateDoc(doc(db, PROSPECTS_COL, updated.id), {
        revoked: true,
        status: updated.status,
        expiresAt: updated.expiresAt,
      }),
      setDoc(doc(db, HISTORY_COL, event.id), event),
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
  );

  if (serverRes.available) {
    const tasks: Array<Promise<unknown>> = [
      setDoc(doc(db, HISTORY_COL, serverRes.data.event.id), serverRes.data.event),
    ];
    if (payload.status) {
      tasks.push(
        updateDoc(doc(db, PROSPECTS_COL, payload.prospectId), {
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
    await setDoc(doc(db, HISTORY_COL, event.id), event);
    if (payload.status) {
      await updateDoc(doc(db, PROSPECTS_COL, payload.prospectId), {
        status: payload.status,
      });
    }
  } catch {
    // Non-blocking
  }

  return event;
}
