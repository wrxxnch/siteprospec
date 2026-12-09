import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, KeyRound, Trash2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { AIProvider, ApiConfigState } from '../types/siteprospec';
import {
  clearAiKey,
  clearMapsApiKey,
  DEFAULT_OPENROUTER_IMAGE_MODEL,
  DEFAULT_OPENROUTER_TEXT_MODEL,
  sanitizeApiKey,
  saveAiSettings,
  saveMapsApiKey,
} from '../services/storage';

interface ApiKeysModalProps {
  open: boolean;
  onClose: () => void;
  config: ApiConfigState;
  onConfigChange: (next: ApiConfigState) => void;
  accountEmail?: string | null;
  onSaveToAccount?: (next: ApiConfigState) => Promise<boolean>;
  promptNotice?: string | null;
  focusSection?: 'maps' | 'ai' | null;
}

export function ApiKeysModal({
  open,
  onClose,
  config,
  onConfigChange,
  accountEmail,
  onSaveToAccount,
  promptNotice,
  focusSection,
}: ApiKeysModalProps) {
  const [provider, setProvider] = useState<AIProvider>(config.provider);
  const [geminiInput, setGeminiInput] = useState('');
  const [openrouterInput, setOpenrouterInput] = useState('');
  const [manusInput, setManusInput] = useState('');
  const [textModel, setTextModel] = useState(
    config.openrouterTextModel || DEFAULT_OPENROUTER_TEXT_MODEL
  );
  const [imageModel, setImageModel] = useState(
    config.openrouterImageModel || DEFAULT_OPENROUTER_IMAGE_MODEL
  );
  const [searchApiInput, setSearchApiInput] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const prevOpenRef = useRef(false);

  useEffect(() => {
    if (open && !prevOpenRef.current) {
      setProvider(config.provider);
      setTextModel(config.openrouterTextModel || DEFAULT_OPENROUTER_TEXT_MODEL);
      setImageModel(config.openrouterImageModel || DEFAULT_OPENROUTER_IMAGE_MODEL);
      setGeminiInput('');
      setOpenrouterInput('');
      setManusInput('');
      setSearchApiInput('');
      setFeedback(null);
      setErrorMsg(null);
    }
    prevOpenRef.current = open;
  }, [open, config]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  async function syncAccountAfterLocalSave(
    nextConfig: ApiConfigState,
    baseLocalMsg: string,
    baseAccountMsg: string
  ) {
    if (!onSaveToAccount || !accountEmail) {
      setFeedback(baseLocalMsg);
      return;
    }
    const synced = await onSaveToAccount(nextConfig);
    setFeedback(synced ? baseAccountMsg : baseLocalMsg);
  }

  async function handleSaveMaps() {
    setErrorMsg(null);
    setFeedback(null);

    const cleaned = sanitizeApiKey(searchApiInput);
    if (!cleaned) {
      if (config.searchApiKey) {
        if (onSaveToAccount && accountEmail) {
          await syncAccountAfterLocalSave(
            config,
            'A chave SearchApi.io atual permanece salva neste navegador.',
            'Chave SearchApi.io sincronizada com sua conta Google.'
          );
        } else {
          setFeedback('A chave SearchApi.io atual permanece salva neste navegador.');
        }
        return;
      }
      setErrorMsg('Digite a chave da SearchApi.io antes de salvar.');
      return;
    }

    saveMapsApiKey(cleaned);
    const nextConfig: ApiConfigState = {
      ...config,
      searchApiKey: cleaned,
    };
    onConfigChange(nextConfig);
    setSearchApiInput('');
    await syncAccountAfterLocalSave(
      nextConfig,
      'Chave SearchApi.io salva neste navegador (valor ocultado).',
      'Chave SearchApi.io salva na sua conta Google e neste navegador.'
    );
  }

  async function handleSaveAi() {
    setErrorMsg(null);
    setFeedback(null);

    if (provider === 'gemini') {
      const cleanedGemini = sanitizeApiKey(geminiInput);
      const nextKey = cleanedGemini || sanitizeApiKey(config.geminiKey);
      if (!nextKey) {
        setErrorMsg('Informe a chave da API do Google Gemini antes de salvar.');
        return;
      }
      saveAiSettings({
        provider: 'gemini',
        geminiKey: cleanedGemini || undefined,
      });
      const nextConfig: ApiConfigState = {
        ...config,
        provider: 'gemini',
        geminiKey: nextKey,
      };
      onConfigChange(nextConfig);
      setGeminiInput('');
      await syncAccountAfterLocalSave(
        nextConfig,
        'Provedor Google Gemini salvo neste navegador.',
        'Provedor Google Gemini salvo na sua conta Google e neste navegador.'
      );
      return;
    }

    if (provider === 'manus') {
      const cleanedManus = sanitizeApiKey(manusInput);
      const nextManusKey = cleanedManus || sanitizeApiKey(config.manusKey);
      if (!nextManusKey) {
        setErrorMsg('Informe a chave da API Manus AI antes de salvar.');
        return;
      }
      saveAiSettings({
        provider: 'manus',
        manusKey: cleanedManus || undefined,
      });
      const nextConfig: ApiConfigState = {
        ...config,
        provider: 'manus',
        manusKey: nextManusKey,
      };
      onConfigChange(nextConfig);
      setManusInput('');
      await syncAccountAfterLocalSave(
        nextConfig,
        'Provedor Manus AI salvo neste navegador.',
        'Provedor Manus AI salvo na sua conta Google e neste navegador.'
      );
      return;
    }

    const cleanedOr = sanitizeApiKey(openrouterInput);
    const nextOrKey = cleanedOr || sanitizeApiKey(config.openrouterKey);
    if (!nextOrKey) {
      setErrorMsg('Informe a chave da API do OpenRouter antes de salvar.');
      return;
    }

    const finalTextModel = textModel.trim() || DEFAULT_OPENROUTER_TEXT_MODEL;
    const finalImageModel = imageModel.trim() || DEFAULT_OPENROUTER_IMAGE_MODEL;

    saveAiSettings({
      provider: 'openrouter',
      openrouterKey: cleanedOr || undefined,
      openrouterTextModel: finalTextModel,
      openrouterImageModel: finalImageModel,
    });

    const nextConfig: ApiConfigState = {
      ...config,
      provider: 'openrouter',
      openrouterKey: nextOrKey,
      openrouterTextModel: finalTextModel,
      openrouterImageModel: finalImageModel,
    };
    onConfigChange(nextConfig);
    setOpenrouterInput('');
    await syncAccountAfterLocalSave(
      nextConfig,
      'Provedor OpenRouter e modelos salvos neste navegador.',
      'Provedor OpenRouter e modelos salvos na sua conta Google e neste navegador.'
    );
  }

  async function handleClearMaps() {
    clearMapsApiKey();
    const nextConfig: ApiConfigState = { ...config, searchApiKey: '' };
    onConfigChange(nextConfig);
    setSearchApiInput('');
    await syncAccountAfterLocalSave(
      nextConfig,
      'Chave SearchApi.io removida deste navegador.',
      'Chave SearchApi.io removida da sua conta e deste navegador.'
    );
  }

  async function handleClearAi(targetProvider: AIProvider) {
    clearAiKey(targetProvider);
    let nextConfig: ApiConfigState;
    let label: string;
    if (targetProvider === 'gemini') {
      nextConfig = { ...config, geminiKey: '' };
      setGeminiInput('');
      label = 'Google Gemini';
    } else if (targetProvider === 'manus') {
      nextConfig = { ...config, manusKey: '' };
      setManusInput('');
      label = 'Manus AI';
    } else {
      nextConfig = { ...config, openrouterKey: '' };
      setOpenrouterInput('');
      label = 'OpenRouter';
    }
    onConfigChange(nextConfig);
    await syncAccountAfterLocalSave(
      nextConfig,
      `Chave ${label} removida deste navegador.`,
      `Chave ${label} removida da sua conta e deste navegador.`
    );
  }

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 dark:bg-black/70"
          role="dialog"
          aria-modal="true"
          aria-labelledby="api-keys-modal-title"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.98, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: 8 }}
            transition={{ duration: 0.16 }}
            className="w-full max-w-2xl max-h-[88vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 shrink-0">
              <div className="flex items-center gap-2.5">
                <KeyRound className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
                <h2
                  id="api-keys-modal-title"
                  className="font-display text-base font-bold text-slate-900 dark:text-slate-100"
                >
                  Configuração de Chaves API
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fechar modal"
                className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Scrollable Content */}
            <div className="flex-1 overflow-y-auto p-6 space-y-6">
              {promptNotice && (
                <div className="p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{promptNotice}</span>
                </div>
              )}

              {errorMsg && (
                <div className="p-3.5 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg text-xs text-red-800 dark:text-red-200">
                  {errorMsg}
                </div>
              )}

              {feedback && (
                <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg flex items-center gap-2 text-xs text-emerald-800 dark:text-emerald-200">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>{feedback}</span>
                </div>
              )}

              {/* Account & browser storage notice */}
              <div className="p-4 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg text-xs text-slate-600 dark:text-slate-300 space-y-1.5 leading-relaxed">
                <p className="font-semibold text-slate-800 dark:text-slate-100">
                  {accountEmail
                    ? `Sincronização vinculada à conta ${accountEmail}`
                    : 'Armazenamento neste navegador'}
                </p>
                <p>
                  {accountEmail
                    ? 'Suas chaves, provedor e modelos são salvos com criptografia na sua conta Google e sincronizados automaticamente ao entrar em outros navegadores.'
                    : 'Sem login Google ativo, as chaves ficam salvas apenas no navegador atual. Entre com sua conta Google para sincronizá-las entre dispositivos.'}
                </p>
              </div>

              {/* Section 1: SearchApi.io (Google Maps) */}
              <section
                className={`border rounded-xl p-5 space-y-3.5 ${
                  focusSection === 'maps'
                    ? 'border-blue-500 bg-blue-50/20 dark:bg-blue-950/20'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                      Coleta do Google Maps (SearchApi.io)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Usada para consultar detalhes, avaliações e fotos em{' '}
                      <span className="font-mono">searchapi.io</span>.
                    </p>
                  </div>
                  {config.searchApiKey && (
                    <button
                      type="button"
                      onClick={handleClearMaps}
                      className="inline-flex items-center gap-1 text-xs text-red-600 dark:text-red-400 hover:text-red-800 dark:hover:text-red-300 cursor-pointer shrink-0"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Remover</span>
                    </button>
                  )}
                </div>

                <div>
                  <label
                    htmlFor="searchapi-key-input"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Chave da API SearchApi.io
                  </label>
                  <input
                    id="searchapi-key-input"
                    type="password"
                    autoComplete="off"
                    value={searchApiInput}
                    onChange={(e) => setSearchApiInput(e.target.value)}
                    placeholder={
                      config.searchApiKey
                        ? '•••••••••••••••••••• (salva neste navegador — digite para substituir)'
                        : 'Cole sua chave SearchApi.io'
                    }
                    className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                  {config.searchApiKey && (
                    <p className="mt-1.5 text-xs text-emerald-700 dark:text-emerald-400">
                      Chave configurada neste navegador (oculta por segurança).
                    </p>
                  )}
                </div>
              </section>

              {/* Section 2: AI Provider */}
              <section
                className={`border rounded-xl p-5 space-y-4 ${
                  focusSection === 'ai'
                    ? 'border-blue-500 bg-blue-50/20 dark:bg-blue-950/20'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                }`}
              >
                <div className="space-y-1">
                  <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                    Provedor de Inteligência Artificial
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Escolha o provedor responsável por gerar o conteúdo da landing page e
                    imagens alternativas quando necessário.
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setProvider('gemini')}
                    className={`py-2 px-3 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      provider === 'gemini'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Google Gemini
                  </button>
                  <button
                    type="button"
                    onClick={() => setProvider('openrouter')}
                    className={`py-2 px-3 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      provider === 'openrouter'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    OpenRouter
                  </button>
                  <button
                    type="button"
                    onClick={() => setProvider('manus')}
                    className={`py-2 px-3 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                      provider === 'manus'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    Manus AI
                  </button>
                </div>

                {provider === 'gemini' ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="gemini-key-input"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        Chave da API Google Gemini
                      </label>
                      {config.geminiKey && (
                        <button
                          type="button"
                          onClick={() => handleClearAi('gemini')}
                          className="inline-flex items-center gap-1 text-xs text-red-600 dark:text-red-400 hover:text-red-800 dark:hover:text-red-300 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Remover</span>
                        </button>
                      )}
                    </div>
                    <input
                      id="gemini-key-input"
                      type="password"
                      autoComplete="off"
                      value={geminiInput}
                      onChange={(e) => setGeminiInput(e.target.value)}
                      placeholder={
                        config.geminiKey
                          ? '•••••••••••••••••••• (salva neste navegador — digite para substituir)'
                          : 'Cole sua chave AIza... do Google Gemini'
                      }
                      className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                    {config.geminiKey && (
                      <p className="text-xs text-emerald-700 dark:text-emerald-400">
                        Chave Gemini configurada neste navegador (oculta por segurança).
                      </p>
                    )}
                  </div>
                ) : provider === 'manus' ? (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="manus-key-input"
                        className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                      >
                        Chave da API Manus AI
                      </label>
                      {config.manusKey && (
                        <button
                          type="button"
                          onClick={() => handleClearAi('manus')}
                          className="inline-flex items-center gap-1 text-xs text-red-600 dark:text-red-400 hover:text-red-800 dark:hover:text-red-300 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Remover</span>
                        </button>
                      )}
                    </div>
                    <input
                      id="manus-key-input"
                      type="password"
                      autoComplete="off"
                      value={manusInput}
                      onChange={(e) => setManusInput(e.target.value)}
                      placeholder={
                        config.manusKey
                          ? '•••••••••••••••••••• (salva neste navegador — digite para substituir)'
                          : 'Cole sua chave da API Manus AI (sk-...)'
                      }
                      className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                    {config.manusKey && (
                      <p className="text-xs text-emerald-700 dark:text-emerald-400">
                        Chave Manus AI configurada neste navegador (oculta por segurança).
                      </p>
                    )}
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                      As tarefas são executadas em <span className="font-mono">api.manus.ai</span>{' '}
                      via proxy sem armazenar sua chave no servidor.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label
                          htmlFor="openrouter-key-input"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                        >
                          Chave da API OpenRouter
                        </label>
                        {config.openrouterKey && (
                          <button
                            type="button"
                            onClick={() => handleClearAi('openrouter')}
                            className="inline-flex items-center gap-1 text-xs text-red-600 dark:text-red-400 hover:text-red-800 dark:hover:text-red-300 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>Remover</span>
                          </button>
                        )}
                      </div>
                      <input
                        id="openrouter-key-input"
                        type="password"
                        autoComplete="off"
                        value={openrouterInput}
                        onChange={(e) => setOpenrouterInput(e.target.value)}
                        placeholder={
                          config.openrouterKey
                            ? '•••••••••••••••••••• (salva neste navegador — digite para substituir)'
                            : 'Cole sua chave sk-or-... do OpenRouter'
                        }
                        className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                      />
                      {config.openrouterKey && (
                        <p className="text-xs text-emerald-700 dark:text-emerald-400">
                          Chave OpenRouter configurada neste navegador (oculta por
                          segurança).
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="openrouter-text-model"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                        >
                          Modelo de texto (ID)
                        </label>
                        <input
                          id="openrouter-text-model"
                          type="text"
                          value={textModel}
                          onChange={(e) => setTextModel(e.target.value)}
                          placeholder={DEFAULT_OPENROUTER_TEXT_MODEL}
                          className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="openrouter-image-model"
                          className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                        >
                          Modelo de geração de imagens (ID)
                        </label>
                        <input
                          id="openrouter-image-model"
                          type="text"
                          value={imageModel}
                          onChange={(e) => setImageModel(e.target.value)}
                          placeholder={DEFAULT_OPENROUTER_IMAGE_MODEL}
                          className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </section>
            </div>

            {/* Fixed Footer Bar */}
            <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-wrap items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={handleSaveMaps}
                className="px-4 py-2 text-xs font-semibold text-slate-900 dark:text-slate-100 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
              >
                Salvar chave Maps
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Fechar
                </button>
                <button
                  type="button"
                  onClick={handleSaveAi}
                  className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Salvar IA
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
