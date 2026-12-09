import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getDatabase, type Database } from 'firebase/database';

export const ROOT_ADMIN_EMAILS = [
  'jeanpierreowner@gmail.com',
  'mrplayboyhacker@gmail.com',
] as const;

export const DEFAULT_ADMIN_EMAILS = ['bobbocao7@gmail.com'] as const;

export function normalizeEmail(email: string | null | undefined): string {
  return (email ?? '').trim().toLowerCase();
}

export function isRootAdminEmail(email: string | null | undefined): boolean {
  const normalized = normalizeEmail(email);
  return (ROOT_ADMIN_EMAILS as readonly string[]).includes(normalized);
}

export function isDefaultAdminEmail(email: string | null | undefined): boolean {
  const normalized = normalizeEmail(email);
  return (DEFAULT_ADMIN_EMAILS as readonly string[]).includes(normalized);
}

/**
 * Encodes an e-mail into a Firebase Realtime Database safe key
 * using UTF-8 base64url (only [A-Za-z0-9_-], never contains . $ # [ ] /).
 */
export function emailToDbKey(email: string | null | undefined): string {
  const normalized = normalizeEmail(email);
  const bytes = new TextEncoder().encode(normalized);
  let binary = '';
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

const firebaseConfig = {
  apiKey: 'AIzaSyBNL_Z74f2y6p3Gbqg4roNDAFkL7p2acYg',
  authDomain: 'gen-lang-client-0681008616.firebaseapp.com',
  databaseURL: 'https://gen-lang-client-0681008616-default-rtdb.firebaseio.com',
  projectId: 'gen-lang-client-0681008616',
  storageBucket: 'gen-lang-client-0681008616.firebasestorage.app',
  messagingSenderId: '809448700280',
  appId: '1:809448700280:web:ac775e4d59cb56775cf08d',
};

export const firebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(firebaseApp);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });
export const rtdb: Database = getDatabase(firebaseApp);
