import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  orderBy,
  query,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, isRootAdminEmail, normalizeEmail } from './firebase';
import type { HtmlTemplateExample } from '../types/siteprospec';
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

export interface AccessCheckResult {
  authorized: boolean;
  role: 'root_admin' | 'admin' | 'operator';
  allowedUsers: AllowedUser[];
  firestoreWarning?: string;
}

async function apiFetch<T>(
  path: string,
  idToken: string,
  options: RequestInit = {}
): Promise<T> {
  const res = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Erro HTTP ${res.status}`);
  }
  return data as T;
}

export async function listHtmlTemplateExamples(): Promise<HtmlTemplateExample[]> {
  const response = await fetch('/api/html-examples');
  const data = (await response.json().catch(() => ({}))) as {
    examples?: HtmlTemplateExample[];
    error?: string;
  };
  if (!response.ok) {
    throw new Error(data.error || `Erro HTTP ${response.status}`);
  }
  return Array.isArray(data.examples) ? data.examples : [];
}

export async function saveHtmlTemplateExamples(
  idToken: string,
  examples: HtmlTemplateExample[]
): Promise<HtmlTemplateExample[]> {
  const response = await apiFetch<{ examples: HtmlTemplateExample[] }>(
    '/api/admin/html-examples',
    idToken,
    {
      method: 'PUT',
      body: JSON.stringify({ examples }),
    }
  );
  return response.examples;
}

export async function verifyUserAccess(
  email: string,
  idToken: string
): Promise<AccessCheckResult> {
  const normalized = normalizeEmail(email);
  let allowedUsers: AllowedUser[] = [];
  let firestoreWarning: string | undefined;

  // Try loading from Firestore first
  try {
    const snap = await getDocs(collection(db, ALLOWED_USERS_COL));
    allowedUsers = snap.docs.map((d) => d.data() as AllowedUser);
  } catch (err) {
    firestoreWarning =
      err instanceof Error ? err.message : 'Firestore indisponível para leitura direta.';
  }

  // Also sync/verify with backend server store
  try {
    const serverRes = await apiFetch<{
      authorized: boolean;
      role: 'root_admin' | 'admin' | 'operator';
      allowedUsers: AllowedUser[];
    }>('/api/auth/session', idToken, {
      method: 'POST',
      body: JSON.stringify({ firestoreAllowedUsers: allowedUsers }),
    });

    // Merge server + Firestore lists preferring latest addedAt
    const mergedMap = new Map<string, AllowedUser>();
    for (const u of [...allowedUsers, ...serverRes.allowedUsers]) {
      const key = normalizeEmail(u.email);
      const prev = mergedMap.get(key);
      if (!prev || u.addedAt >= prev.addedAt) {
        mergedMap.set(key, { ...u, email: key });
      }
    }
    allowedUsers = Array.from(mergedMap.values()).sort((a, b) => b.addedAt - a.addedAt);
  } catch {
    // Fallback to local evaluation if server check fails
  }

  if (isRootAdminEmail(normalized)) {
    return {
      authorized: true,
      role: 'root_admin',
      allowedUsers,
      firestoreWarning,
    };
  }

  const found = allowedUsers.find(
    (u) => normalizeEmail(u.email) === normalized && u.active
  );

  return {
    authorized: Boolean(found),
    role: found?.role ?? 'operator',
    allowedUsers,
    firestoreWarning,
  };
}

export async function listAllowedUsers(idToken: string): Promise<AllowedUser[]> {
  let firestoreList: AllowedUser[] = [];
  try {
    const snap = await getDocs(collection(db, ALLOWED_USERS_COL));
    firestoreList = snap.docs.map((d) => d.data() as AllowedUser);
  } catch {
    // fallback handled by server
  }

  const serverData = await apiFetch<{ allowedUsers: AllowedUser[] }>(
    '/api/admin/allowed-users',
    idToken
  );

  const map = new Map<string, AllowedUser>();
  for (const item of [...firestoreList, ...serverData.allowedUsers]) {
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
  const record: AllowedUser = {
    email,
    role: payload.role,
    active: true,
    addedBy: normalizeEmail(payload.addedBy),
    addedAt: Date.now(),
    note: payload.note?.trim() || '',
  };

  // Persist to backend first (enforces root_admin / admin authorization server-side)
  const serverRes = await apiFetch<{ allowedUsers: AllowedUser[] }>(
    '/api/admin/allowed-users',
    idToken,
    {
      method: 'POST',
      body: JSON.stringify(record),
    }
  );

  // Mirror to Firestore
  try {
    await setDoc(doc(db, ALLOWED_USERS_COL, email), record);
  } catch {
    // Non-blocking if Firestore rules restrict
  }

  return serverRes.allowedUsers;
}

export async function toggleAllowedUser(
  idToken: string,
  email: string,
  active: boolean
): Promise<AllowedUser[]> {
  const normalized = normalizeEmail(email);
  const serverRes = await apiFetch<{ allowedUsers: AllowedUser[] }>(
    `/api/admin/allowed-users/${encodeURIComponent(normalized)}`,
    idToken,
    {
      method: 'PATCH',
      body: JSON.stringify({ active }),
    }
  );

  try {
    await updateDoc(doc(db, ALLOWED_USERS_COL, normalized), { active });
  } catch {
    // Non-blocking
  }

  return serverRes.allowedUsers;
}

export async function removeAllowedUser(
  idToken: string,
  email: string
): Promise<AllowedUser[]> {
  const normalized = normalizeEmail(email);
  const serverRes = await apiFetch<{ allowedUsers: AllowedUser[] }>(
    `/api/admin/allowed-users/${encodeURIComponent(normalized)}`,
    idToken,
    {
      method: 'DELETE',
    }
  );

  try {
    await deleteDoc(doc(db, ALLOWED_USERS_COL, normalized));
  } catch {
    // Non-blocking
  }

  return serverRes.allowedUsers;
}

export async function loadProspectsAndHistory(idToken: string): Promise<{
  prospects: ProspectPreview[];
  history: ProspectHistoryEvent[];
}> {
  let fsProspects: ProspectPreview[] = [];
  let fsHistory: ProspectHistoryEvent[] = [];

  try {
    const [pSnap, hSnap] = await Promise.all([
      getDocs(query(collection(db, PROSPECTS_COL), orderBy('createdAt', 'desc'))),
      getDocs(query(collection(db, HISTORY_COL), orderBy('timestamp', 'desc'))),
    ]);
    fsProspects = pSnap.docs.map((d) => d.data() as ProspectPreview);
    fsHistory = hSnap.docs.map((d) => d.data() as ProspectHistoryEvent);
  } catch {
    // Server store will supply records
  }

  const serverData = await apiFetch<{
    prospects: ProspectPreview[];
    history: ProspectHistoryEvent[];
  }>('/api/prospects', idToken);

  const prospectMap = new Map<string, ProspectPreview>();
  for (const p of [...fsProspects, ...serverData.prospects]) {
    const existing = prospectMap.get(p.id);
    // Prefer server copy if it has more recent viewCount or expiresAt or clientApprovedAt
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
  for (const h of [...fsHistory, ...serverData.history]) {
    historyMap.set(h.id, h);
  }

  return {
    prospects: Array.from(prospectMap.values()).sort((a, b) => b.createdAt - a.createdAt),
    history: Array.from(historyMap.values()).sort((a, b) => b.timestamp - a.timestamp),
  };
}

export async function saveProspectPreview(
  idToken: string,
  preview: ProspectPreview
): Promise<{ prospect: ProspectPreview; event: ProspectHistoryEvent }> {
  const res = await apiFetch<{
    prospect: ProspectPreview;
    event: ProspectHistoryEvent;
  }>('/api/prospects', idToken, {
    method: 'POST',
    body: JSON.stringify(preview),
  });

  try {
    await Promise.all([
      setDoc(doc(db, PROSPECTS_COL, res.prospect.id), res.prospect),
      setDoc(doc(db, HISTORY_COL, res.event.id), res.event),
    ]);
  } catch {
    // Non-blocking if Firestore rules restrict
  }

  return res;
}

export async function extendProspectTimer(
  idToken: string,
  token: string,
  addMinutes: number
): Promise<{ prospect: ProspectPreview; event: ProspectHistoryEvent }> {
  const res = await apiFetch<{
    prospect: ProspectPreview;
    event: ProspectHistoryEvent;
  }>(`/api/previews/${encodeURIComponent(token)}/timer`, idToken, {
    method: 'PATCH',
    body: JSON.stringify({ addMinutes }),
  });

  try {
    await Promise.all([
      updateDoc(doc(db, PROSPECTS_COL, res.prospect.id), {
        expiresAt: res.prospect.expiresAt,
        revoked: false,
        status: res.prospect.status,
      }),
      setDoc(doc(db, HISTORY_COL, res.event.id), res.event),
    ]);
  } catch {
    // Non-blocking
  }

  return res;
}

export async function revokeProspectPreview(
  idToken: string,
  token: string
): Promise<{ prospect: ProspectPreview; event: ProspectHistoryEvent }> {
  const res = await apiFetch<{
    prospect: ProspectPreview;
    event: ProspectHistoryEvent;
  }>(`/api/previews/${encodeURIComponent(token)}/revoke`, idToken, {
    method: 'POST',
  });

  try {
    await Promise.all([
      updateDoc(doc(db, PROSPECTS_COL, res.prospect.id), {
        revoked: true,
        status: 'expirado',
      }),
      setDoc(doc(db, HISTORY_COL, res.event.id), res.event),
    ]);
  } catch {
    // Non-blocking
  }

  return res;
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
  const res = await apiFetch<{ event: ProspectHistoryEvent }>(
    '/api/prospects/events',
    idToken,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );

  try {
    await setDoc(doc(db, HISTORY_COL, res.event.id), res.event);
    if (payload.status) {
      await updateDoc(doc(db, PROSPECTS_COL, payload.prospectId), {
        status: payload.status,
      });
    }
  } catch {
    // Non-blocking
  }

  return res.event;
}
