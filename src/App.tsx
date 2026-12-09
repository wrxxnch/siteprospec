import { useCallback, useEffect, useMemo, useState } from 'react';
import { History, KeyRound, Moon, ShieldCheck, Sun } from 'lucide-react';
import {
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import { auth, googleProvider, normalizeEmail } from './lib/firebase';
import {
  loadProspectsAndHistory,
  listHtmlTemplateExamples,
  saveHtmlTemplateExamples,
  verifyUserAccess,
} from './lib/firestoreStore';
import {
  applyTheme,
  DEFAULT_TEMPLATES,
  loadApiConfig,
  loadCustomTemplates,
  loadTheme,
  saveCustomTemplates,
  type ThemeMode,
} from './services/storage';
import type {
  AllowedUser,
  AuthSession,
  ProspectHistoryEvent,
  ProspectPreview,
} from './types';
import type {
  ApiConfigState,
  HtmlTemplateExample,
  LayoutId,
  PaletteColors,
  SiteTemplate,
} from './types/siteprospec';
import { ApiKeysModal } from './components/ApiKeysModal';
import { ClientPreviewPage } from './components/ClientPreviewPage';
import { CreateSiteTab } from './components/CreateSiteTab';
import { TemplatesTab } from './components/TemplatesTab';
import {
  WorkspaceModal,
  type WorkspaceDrawerTab,
} from './components/WorkspaceModal';

type MainTab = 'create' | 'templates';

function getPreviewTokenFromPath(): string | null {
  if (typeof window === 'undefined') return null;
  const match = window.location.pathname.match(/^\/(?:preview|p)\/([^/]+)\/?$/);
  return match ? decodeURIComponent(match[1]) : null;
}

export default function App() {
  const previewToken = getPreviewTokenFromPath();
  if (previewToken) {
    return <ClientPreviewPage token={previewToken} />;
  }
  return <SiteProspecApp />;
}

function SiteProspecApp() {
  const [theme, setTheme] = useState<ThemeMode>(() => loadTheme());
  const [activeTab, setActiveTab] = useState<MainTab>('create');
  const [apiConfig, setApiConfig] = useState<ApiConfigState>(() => loadApiConfig());
  const [apiModalOpen, setApiModalOpen] = useState(false);
  const [apiModalNotice, setApiModalNotice] = useState<string | null>(null);
  const [apiModalFocus, setApiModalFocus] = useState<'maps' | 'ai' | null>(null);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  function handleToggleTheme() {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }

  const [customTemplates, setCustomTemplates] = useState<SiteTemplate[]>(() =>
    loadCustomTemplates()
  );
  const [htmlExamples, setHtmlExamples] = useState<HtmlTemplateExample[]>([]);
  const [htmlExamplesLoading, setHtmlExamplesLoading] = useState(true);
  const [htmlExamplesError, setHtmlExamplesError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    listHtmlTemplateExamples()
      .then((examples) => {
        if (active) {
          setHtmlExamples(examples);
          setHtmlExamplesError(null);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setHtmlExamplesError(
            err instanceof Error ? err.message : 'Não foi possível carregar os exemplos HTML.'
          );
        }
      })
      .finally(() => {
        if (active) setHtmlExamplesLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const allTemplates = useMemo(
    () => [...DEFAULT_TEMPLATES, ...customTemplates],
    [customTemplates]
  );

  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    DEFAULT_TEMPLATES[0].id
  );
  const [selectedLayout, setSelectedLayout] = useState<LayoutId>(
    DEFAULT_TEMPLATES[0].layout
  );
  const [colors, setColors] = useState<PaletteColors>({
    ...DEFAULT_TEMPLATES[0].colors,
  });

  const selectedTemplate = useMemo(
    () =>
      allTemplates.find((t) => t.id === selectedTemplateId) || DEFAULT_TEMPLATES[0],
    [allTemplates, selectedTemplateId]
  );

  // Firebase Auth + Access Control + History state
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [unauthorizedEmail, setUnauthorizedEmail] = useState<string | null>(null);
  const [allowedUsers, setAllowedUsers] = useState<AllowedUser[]>([]);
  const [firestoreWarning, setFirestoreWarning] = useState<string | null>(null);
  const [prospects, setProspects] = useState<ProspectPreview[]>([]);
  const [history, setHistory] = useState<ProspectHistoryEvent[]>([]);

  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceDrawerTab>('history');

  const hydrateWorkspace = useCallback(async (activeSession: AuthSession) => {
    try {
      const data = await loadProspectsAndHistory(activeSession.idToken);
      setProspects(data.prospects);
      setHistory(data.history);
    } catch {
      // keep existing state
    }
  }, []);

  useEffect(() => {
    void getRedirectResult(auth).catch((err: unknown) => {
      setAuthError(
        err instanceof Error ? err.message : 'Falha ao concluir login com Google.'
      );
    });

    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user || !user.email) {
        setSession(null);
        setUnauthorizedEmail(null);
        setAuthLoading(false);
        return;
      }

      setAuthLoading(true);
      try {
        const idToken = await user.getIdToken();
        const email = normalizeEmail(user.email);
        const access = await verifyUserAccess(email, idToken);

        setAllowedUsers(access.allowedUsers);
        setFirestoreWarning(access.firestoreWarning || null);

        if (!access.authorized) {
          setSession(null);
          setUnauthorizedEmail(email);
          return;
        }

        const nextSession: AuthSession = {
          uid: user.uid,
          email,
          displayName: user.displayName || email.split('@')[0],
          photoURL: user.photoURL || '',
          role: access.role,
          authorized: true,
          idToken,
        };

        setUnauthorizedEmail(null);
        setSession(nextSession);
        void hydrateWorkspace(nextSession);
      } catch (err) {
        setAuthError(
          err instanceof Error
            ? err.message
            : 'Erro ao validar sessão com o servidor.'
        );
      } finally {
        setAuthLoading(false);
      }
    });
    return () => unsub();
  }, [hydrateWorkspace]);

  async function handleGoogleLogin() {
    setAuthError(null);
    setAuthLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
      // onAuthStateChanged finishes verifying access and clears authLoading
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code: unknown }).code)
          : '';
      if (code === 'auth/popup-blocked') {
        await signInWithRedirect(auth, googleProvider);
        return;
      }
      setAuthLoading(false);
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      if (code === 'auth/unauthorized-domain') {
        setAuthError(
          `Domínio atual (${window.location.hostname}) precisa estar autorizado em Firebase Console > Authentication > Settings > Authorized domains.`
        );
      } else {
        setAuthError(
          err instanceof Error ? err.message : 'Falha ao autenticar com Google.'
        );
      }
    }
  }

  async function handleLogout() {
    await signOut(auth);
    setSession(null);
    setUnauthorizedEmail(null);
    setProspects([]);
    setHistory([]);
  }

  async function handleRetryAccess() {
    const current = auth.currentUser;
    if (!current || !current.email) return;
    setAuthError(null);
    setAuthLoading(true);
    try {
      const idToken = await current.getIdToken(true);
      const email = normalizeEmail(current.email);
      const access = await verifyUserAccess(email, idToken);
      setAllowedUsers(access.allowedUsers);
      setFirestoreWarning(access.firestoreWarning || null);
      if (!access.authorized) {
        setSession(null);
        setUnauthorizedEmail(email);
        return;
      }
      const nextSession: AuthSession = {
        uid: current.uid,
        email,
        displayName: current.displayName || email.split('@')[0],
        photoURL: current.photoURL || '',
        role: access.role,
        authorized: true,
        idToken,
      };
      setUnauthorizedEmail(null);
      setSession(nextSession);
      void hydrateWorkspace(nextSession);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Erro ao verificar acesso.'
      );
    } finally {
      setAuthLoading(false);
    }
  }

  function handleSelectTemplate(tpl: SiteTemplate) {
    setSelectedTemplateId(tpl.id);
    setSelectedLayout(tpl.layout);
    setColors({ ...tpl.colors });
  }

  function handleChangeLayout(layout: LayoutId) {
    // Changing layout must NOT overwrite the user's selected palette
    setSelectedLayout(layout);
  }

  function handleChangeColor(key: keyof PaletteColors, value: string) {
    // Independent 3-color control: changing one color never modifies the others
    setColors((prev) => ({ ...prev, [key]: value }));
  }

  function handleCreateCustomTemplate(
    draft: Omit<SiteTemplate, 'id' | 'isCustom' | 'createdAt'>
  ) {
    const created: SiteTemplate = {
      ...draft,
      id: `custom-${Date.now()}`,
      isCustom: true,
      createdAt: Date.now(),
    };
    const next = [...customTemplates, created];
    setCustomTemplates(next);
    saveCustomTemplates(next);
    handleSelectTemplate(created);
  }

  function handleDeleteCustomTemplate(id: string) {
    const next = customTemplates.filter((t) => t.id !== id);
    setCustomTemplates(next);
    saveCustomTemplates(next);
    if (selectedTemplateId === id) {
      handleSelectTemplate(DEFAULT_TEMPLATES[0]);
    }
  }

  async function handleSaveHtmlExamples(examples: HtmlTemplateExample[]) {
    if (!session) {
      throw new Error('Entre com uma conta de administrador para salvar exemplos do site.');
    }
    const saved = await saveHtmlTemplateExamples(session.idToken, examples);
    setHtmlExamples(saved);
    setHtmlExamplesError(null);
    return saved;
  }

  function openApiModalFor(section: 'maps' | 'ai', message: string) {
    setApiModalFocus(section);
    setApiModalNotice(message);
    setApiModalOpen(true);
  }

  const hasMapsKey = Boolean(apiConfig.searchApiKey.trim());
  const hasAiKey =
    apiConfig.provider === 'gemini'
      ? Boolean(apiConfig.geminiKey.trim())
      : apiConfig.provider === 'manus'
        ? Boolean(apiConfig.manusKey.trim())
        : Boolean(apiConfig.openrouterKey.trim());

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 md:px-8">
        <div className="max-w-6xl mx-auto h-16 flex items-center justify-between gap-4 md:gap-8">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
            SiteProspec AI
          </span>

          {/* Exact Two Main Tabs: "Criar site" and "Templates" */}
          <nav
            aria-label="Navegação principal"
            className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg"
          >
            <button
              type="button"
              onClick={() => setActiveTab('create')}
              className={`px-4 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'create'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Criar site
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('templates')}
              className={`px-4 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'templates'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Templates
            </button>
          </nav>

          {/* Header Actions */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label={theme === 'dark' ? 'Ativar tema claro' : 'Ativar tema escuro'}
              title={theme === 'dark' ? 'Mudar para tema claro' : 'Mudar para tema escuro'}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                  <span className="hidden lg:inline">Claro</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-slate-600" />
                  <span className="hidden lg:inline">Escuro</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                setWorkspaceTab('history');
                setWorkspaceOpen(true);
              }}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
            >
              <History className="h-3.5 w-3.5" />
              <span>Histórico</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setWorkspaceTab(
                  session?.role === 'root_admin' || session?.role === 'admin'
                    ? 'access'
                    : 'history'
                );
                setWorkspaceOpen(true);
              }}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>{session ? 'Conta' : 'Entrar'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setApiModalNotice(null);
                setApiModalFocus(null);
                setApiModalOpen(true);
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                hasMapsKey && hasAiKey
                  ? 'bg-slate-900 dark:bg-blue-600 text-white hover:bg-slate-800 dark:hover:bg-blue-700'
                  : 'bg-amber-600 text-white hover:bg-amber-700'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>Chaves API</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 md:px-8 py-8">
        {activeTab === 'create' ? (
          <CreateSiteTab
            apiConfig={apiConfig}
            selectedTemplate={selectedTemplate}
            selectedLayout={selectedLayout}
            colors={colors}
            onChangeLayout={handleChangeLayout}
            onChangeColor={handleChangeColor}
            onRequireApiKey={openApiModalFor}
            authSession={session}
            onPreviewPublished={(prospect, event) => {
              setProspects((prev) => [prospect, ...prev]);
              setHistory((prev) => [event, ...prev]);
            }}
          />
        ) : (
          <TemplatesTab
            templates={allTemplates}
            htmlExamples={htmlExamples}
            htmlExamplesLoading={htmlExamplesLoading}
            htmlExamplesError={htmlExamplesError}
            isAdmin={session?.role === 'root_admin' || session?.role === 'admin'}
            onSaveHtmlExamples={handleSaveHtmlExamples}
            selectedTemplateId={selectedTemplateId}
            selectedLayout={selectedLayout}
            colors={colors}
            onSelectTemplate={handleSelectTemplate}
            onChangeLayout={handleChangeLayout}
            onChangeColor={handleChangeColor}
            onCreateCustomTemplate={handleCreateCustomTemplate}
            onDeleteCustomTemplate={handleDeleteCustomTemplate}
          />
        )}
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 md:px-8 py-4">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>SiteProspec AI</span>
          <span>
            Provedor ativo:{' '}
            {apiConfig.provider === 'gemini'
              ? 'Google Gemini'
              : apiConfig.provider === 'manus'
                ? 'Manus AI'
                : 'OpenRouter'}{' '}
            · Chaves e tema salvos apenas neste navegador
          </span>
        </div>
      </footer>

      <ApiKeysModal
        open={apiModalOpen}
        onClose={() => setApiModalOpen(false)}
        config={apiConfig}
        onConfigChange={setApiConfig}
        promptNotice={apiModalNotice}
        focusSection={apiModalFocus}
      />

      <WorkspaceModal
        open={workspaceOpen}
        initialTab={workspaceTab}
        onClose={() => setWorkspaceOpen(false)}
        session={session}
        unauthorizedEmail={unauthorizedEmail}
        authLoading={authLoading}
        authError={authError}
        onGoogleLogin={handleGoogleLogin}
        onLogout={handleLogout}
        onRetryAccess={handleRetryAccess}
        allowedUsers={allowedUsers}
        onAllowedUsersChange={setAllowedUsers}
        firestoreWarning={firestoreWarning}
        prospects={prospects}
        history={history}
        onProspectUpdated={(updated, event) => {
          setProspects((prev) =>
            prev.map((p) => (p.id === updated.id ? updated : p))
          );
          setHistory((prev) => [event, ...prev]);
        }}
        onEventLogged={(event) => setHistory((prev) => [event, ...prev])}
      />
    </div>
  );
}
