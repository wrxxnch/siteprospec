import { LogOut, ShieldAlert } from 'lucide-react';
import { ROOT_ADMIN_EMAILS } from '../lib/firebase';

interface LoginScreenProps {
  onGoogleLogin: () => void;
  loading: boolean;
  error: string | null;
  unauthorizedEmail?: string | null;
  onLogout?: () => void;
}

export function LoginScreen({
  onGoogleLogin,
  loading,
  error,
  unauthorizedEmail,
  onLogout,
}: LoginScreenProps) {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col justify-between p-6 md:p-10">
      <header className="max-w-5xl w-full mx-auto flex items-center justify-between">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
          SiteProspec
        </span>
        <span className="text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
          Ambiente Restrito
        </span>
      </header>

      <main className="max-w-md w-full mx-auto my-auto py-12">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8">
          {unauthorizedEmail ? (
            <div className="space-y-5">
              <div className="flex items-center gap-3 text-red-700 dark:text-red-400">
                <ShieldAlert className="h-5 w-5 shrink-0" />
                <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
                  Acesso não autorizado
                </h1>
              </div>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                A conta{' '}
                <span className="font-mono text-slate-900 dark:text-slate-100 font-medium">
                  {unauthorizedEmail}
                </span>{' '}
                não possui permissão ativa para operar o SiteProspec.
              </p>
              <div className="border-t border-slate-100 dark:border-slate-800 pt-4 text-xs text-slate-500 dark:text-slate-400 space-y-1.5">
                <p>Solicite a liberação do seu e-mail a um Admin Raiz:</p>
                <p className="font-mono text-slate-700 dark:text-slate-300">
                  {ROOT_ADMIN_EMAILS.join(' · ')}
                </p>
              </div>
              <button
                type="button"
                onClick={onLogout}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
              >
                <LogOut className="h-4 w-4" />
                <span>Sair e trocar de conta Google</span>
              </button>
            </div>
          ) : (
            <div className="space-y-6">
              <div className="space-y-2">
                <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                  Entrar no SiteProspec
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Gere prévias de sites sob medida para clientes, controle links com
                  temporizador e acompanhe todo o histórico de prospecção.
                </p>
              </div>

              {error && (
                <div className="p-3.5 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg text-xs text-red-800 dark:text-red-200 leading-relaxed">
                  {error}
                </div>
              )}

              <button
                type="button"
                onClick={onGoogleLogin}
                disabled={loading}
                className="w-full inline-flex items-center justify-center gap-3 px-5 py-3 text-sm font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg hover:bg-slate-800 dark:hover:bg-blue-700 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
              >
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M12 10.2v3.9h5.4c-.2 1.3-1.5 3.9-5.4 3.9-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.5 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12s4.3 9.5 9.5 9.5c5.5 0 9.1-3.8 9.1-9.2 0-.6-.1-1.1-.2-1.6H12z"
                  />
                </svg>
                <span>{loading ? 'Conectando...' : 'Continuar com Google'}</span>
              </button>

              <div className="border-t border-slate-100 dark:border-slate-800 pt-4 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Acesso liberado para administradores raiz e e-mails cadastrados no controle
                de acesso.
              </div>
            </div>
          )}
        </div>
      </main>

      <footer className="max-w-5xl w-full mx-auto flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
        <span>SiteProspec</span>
        <span>Autenticação via Google Firebase</span>
      </footer>
    </div>
  );
}
