import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  type Firestore,
} from 'firebase/firestore';

export const ROOT_ADMIN_EMAILS = [
  'jeanpierreowner@gmail.com',
  'mrplayboyhacker@gmail.com',
  'bobbocao7@gmail.com',
] as const;

export function normalizeEmail(email: string | null | undefined): string {
  return (email ?? '').trim().toLowerCase();
}

export function isRootAdminEmail(email: string | null | undefined): boolean {
  const normalized = normalizeEmail(email);
  return (ROOT_ADMIN_EMAILS as readonly string[]).includes(normalized);
}

const firebaseConfig = {
  apiKey: 'AIzaSyBNL_Z74f2y6p3Gbqg4roNDAFkL7p2acYg',
  authDomain: 'gen-lang-client-0681008616.firebaseapp.com',
  projectId: 'gen-lang-client-0681008616',
  storageBucket: 'gen-lang-client-0681008616.firebasestorage.app',
  messagingSenderId: '809448700280',
  appId: '1:809448700280:web:ac775e4d59cb56775cf08d',
};

export const firebaseApp = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(firebaseApp);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

function createFirestore(): Firestore {
  try {
    return initializeFirestore(firebaseApp, {
      experimentalAutoDetectLongPolling: true,
    });
  } catch {
    return getFirestore(firebaseApp);
  }
}

export const db = createFirestore();
