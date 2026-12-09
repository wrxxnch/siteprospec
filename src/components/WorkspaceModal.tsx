import { useEffect, useState } from 'react';
import { Clock, FileCode2, History, LogOut, ShieldCheck, X } from 'lucide-react';
import type {
  AllowedUser,
  AuthSession,
  ProspectHistoryEvent,
  ProspectPreview,
} from '../types';
import type { HtmlTemplateExample } from '../types/siteprospec';
import { ROOT_ADMIN_EMAILS } from '../lib/firebase';
import { getRoleLabel } from '../utils/format';
import { AccessControlView } from './AccessControlView';
import { ActivePreviewsView } from './ActivePreviewsView';
import { HtmlExamplesManager } from './HtmlExamplesManager';
import { ProspectHistoryView } from './ProspectHistoryView';

export type WorkspaceDrawerTab = 'history' | 'previews' | 'access' | 'examples';

interface WorkspaceModalProps {
  open: boolean;
  initialTab: WorkspaceDrawerTab;
  onClose: () => void;
  session: AuthSession | null;
  unauthorizedEmail: string | null;
  authLoading: boolean;
  authError: string | null;
  onGoogleLogin: () => void;
  onLogout: () => void;
  onRetryAccess?: () => void;
  allowedUsers: AllowedUser[];
  onAllowedUsersChange: (users: AllowedUser[]) => void;
  firestoreWarning: string | null;
  prospects: ProspectPreview[];
  history: ProspectHistoryEvent[];
  onProspectUpdated: (updated: ProspectPreview, event: ProspectHistoryEvent) => void;
  onEventLogged: (event: ProspectHistoryEvent) => void;
  htmlExamples: HtmlTemplateExample[];
  htmlExamplesLoading: boolean;
  htmlExamplesError: string | null;
  onSaveHtmlExamples: (examples: HtmlTemplateExample[]) => Promise<HtmlTemplateExample[]>;
}

export function WorkspaceModal({
  open,
  initialTab,
  onClose,
  session,
  unauthorizedEmail,
  authLoading,
  authError,
  onGoogleLogin,
  onLogout,
  onRetryAccess,
  allowedUsers,
  onAllowedUsersChange,
  firestoreWarning,
  prospects,
  history,
  onProspectUpdated,
  onEventLogged,
  htmlExamples,
  htmlExamplesLoading,
  htmlExamplesError,
  onSaveHtmlExamples,
}: WorkspaceModalProps) {
  const [tab, setTab] = useState<WorkspaceDrawerTab>(initialTab);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
    }
  }, [open, initialTab]);

  if (!open) return null;

  const isAdmin =
    session?.role === 'root_admin' || session?.role === 'admin';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="workspace-modal-title"
    >
      <div className="w-full max-w-6xl max-h-[90vh] bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl flex flex-col overflow-hidden">
        <div className="px-6 py-4 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="flex flex-wrap items-center gap-4">
            <h2
              id="workspace-modal-title"
              className="font-display text-base font-bold text-slate-900 dark:text-slate-100"
            >
              Painel de Prospecção e Acesso
            </h2>

            {session && (
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setTab('history')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                    tab === 'history'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <History className="h-3.5 w-3.5" />
                  <span>Histórico</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('previews')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                    tab === 'previews'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Clock className="h-3.5 w-3.5" />
                  <span>Prévias e Timers</span>
                </button>
                {isAdmin && (
                  <>
                    <button
                      type="button"
                      onClick={() => setTab('access')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                        tab === 'access'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <ShieldCheck className="h-3.5 w-3.5" />
                      <span>Controle de Acesso</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab('examples')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                        tab === 'examples'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <FileCode2 className="h-3.5 w-3.5" />
                      <span>Exemplos HTML</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-3">
            {session && (
              <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                <span className="font-mono truncate max-w-[180px]">
                  {session.email}
                </span>
                <span>·</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {getRoleLabel(session.role)}
                </span>
                <button
                  type="button"
                  onClick={onLogout}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sair</span>
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar painel"
              className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {!session ? (
            <div className="max-w-md mx-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-5">
              {unauthorizedEmail ? (
                <>
                  <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                    Acesso ainda não autorizado
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    O e-mail{' '}
                    <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {unauthorizedEmail}
                    </span>{' '}
                    não está na lista de acesso liberado pelos administradores raiz (
                    <span className="font-mono">{ROOT_ADMIN_EMAILS.join(', ')}</span>).
                  </p>
                  {firestoreWarning && (
                    <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg text-[11px] text-amber-900 dark:text-amber-200 leading-relaxed">
                      {firestoreWarning}
                    </div>
                  )}
                  <div className="flex flex-col gap-2">
                    {onRetryAccess && (
                      <button
                        type="button"
                        disabled={authLoading}
                        onClick={onRetryAccess}
                        className="w-full px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                      >
                        {authLoading ? 'Verificando...' : 'Verificar acesso novamente'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onLogout}
                      className="w-full px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Sair e entrar com outra conta Google
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div className="space-y-1.5">
                    <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                      Entrar com Google
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      Autentique-se com sua conta Google autorizada para publicar links de
                      prévia com temporizador, sincronizar suas chaves API, consultar o
                      histórico e gerenciar acessos.
                    </p>
                  </div>
                  {authError && (
                    <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg text-xs text-red-800 dark:text-red-200">
                      {authError}
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={authLoading}
                    onClick={onGoogleLogin}
                    className="w-full px-4 py-2.5 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg hover:bg-slate-800 dark:hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
                  >
                    {authLoading ? 'Conectando...' : 'Continuar com Google'}
                  </button>
                </>
              )}
            </div>
          ) : (
            <>
              {tab === 'history' && (
                <ProspectHistoryView prospects={prospects} history={history} />
              )}
              {tab === 'previews' && (
                <ActivePreviewsView
                  session={session}
                  prospects={prospects}
                  onProspectUpdated={onProspectUpdated}
                  onEventLogged={onEventLogged}
                />
              )}
              {tab === 'access' && isAdmin && (
                <AccessControlView
                  session={session}
                  allowedUsers={allowedUsers}
                  onUpdated={onAllowedUsersChange}
                  firestoreWarning={firestoreWarning}
                />
              )}
              {tab === 'examples' && isAdmin && (
                <HtmlExamplesManager
                  htmlExamples={htmlExamples}
                  loading={htmlExamplesLoading}
                  error={htmlExamplesError}
                  onSaveHtmlExamples={onSaveHtmlExamples}
                />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
