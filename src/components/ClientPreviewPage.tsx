import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Laptop,
  Loader2,
  Smartphone,
  Tablet,
} from 'lucide-react';
import { CountdownBadge } from './CountdownBadge';
import { formatDateTime } from '../utils/format';

interface PublicPreviewPayload {
  found: boolean;
  expired: boolean;
  token?: string;
  businessName?: string;
  niche?: string;
  city?: string;
  phone?: string;
  htmlContent?: string;
  expiresAt?: number;
  serverNow?: number;
  viewCount?: number;
  status?: string;
  clientApprovedAt?: number;
  error?: string;
}

interface ClientPreviewPageProps {
  token: string;
}

export function ClientPreviewPage({ token }: ClientPreviewPageProps) {
  const [data, setData] = useState<PublicPreviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [expiredLocally, setExpiredLocally] = useState(false);

  const [approveOpen, setApproveOpen] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const fetchPreview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/public/preview/${encodeURIComponent(token)}`);
      const json = (await res.json().catch(() => ({}))) as PublicPreviewPayload;
      setData(json);
      if (json.expired || res.status === 410) {
        setExpiredLocally(true);
      }
    } catch {
      setData({
        found: false,
        expired: false,
        error: 'Não foi possível carregar a prévia no momento.',
      });
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void fetchPreview();
  }, [fetchPreview]);

  async function handleClientAction(action: 'approve' | 'request_renewal') {
    setSubmitting(true);
    setActionError(null);
    try {
      const res = await fetch(
        `/api/public/preview/${encodeURIComponent(token)}/action`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action, feedback: feedback.trim() }),
        }
      );
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        throw new Error(json.error || 'Falha ao enviar confirmação.');
      }
      if (action === 'approve') {
        setActionSuccess(
          'Aprovação registrada. Nossa equipe entrará em contato para publicar o projeto.'
        );
        setApproveOpen(false);
        setData((prev) =>
          prev
            ? { ...prev, status: 'aprovado', clientApprovedAt: Date.now() }
            : prev
        );
      } else {
        setActionSuccess(
          'Solicitação de reativação enviada. Em breve você receberá um novo link.'
        );
      }
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Não foi possível enviar sua resposta.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-sm text-slate-600 dark:text-slate-300">
          <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
          <span>Carregando prévia exclusiva...</span>
        </div>
      </div>
    );
  }

  if (!data?.found) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-3">
          <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            Prévia não encontrada
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {data?.error || 'Verifique se o link foi digitado corretamente.'}
          </p>
        </div>
      </div>
    );
  }

  if (data.expired || expiredLocally) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 space-y-5">
          <div className="flex items-center gap-3 text-red-700 dark:text-red-400">
            <Clock className="h-5 w-5 shrink-0" />
            <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              Tempo de prévia encerrado
            </h1>
          </div>

          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            A prévia temporária criada para{' '}
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {data.businessName}
            </span>{' '}
            expirou
            {data.expiresAt ? ` em ${formatDateTime(data.expiresAt)}` : ''}.
          </p>

          {actionSuccess ? (
            <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs text-emerald-800 dark:text-emerald-300">
              {actionSuccess}
            </div>
          ) : (
            <div className="space-y-3 pt-1">
              <textarea
                rows={2}
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
                placeholder="Se desejar, informe seu WhatsApp ou horário para reabertura..."
                className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
              />
              {actionError && (
                <div className="text-xs text-red-700 dark:text-red-400">{actionError}</div>
              )}
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleClientAction('request_renewal')}
                className="w-full px-4 py-2.5 text-sm font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg hover:bg-slate-800 dark:hover:bg-blue-700 disabled:opacity-60 transition-colors cursor-pointer"
              >
                {submitting ? 'Enviando...' : 'Solicitar Reativação da Prévia'}
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-slate-100 dark:bg-slate-950 overflow-hidden">
      {/* Slim Client Preview Top Bar */}
      <header className="h-14 shrink-0 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 md:px-6 flex items-center justify-between gap-4">
        <div className="min-w-0 flex items-center gap-3">
          <span className="font-display text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
            {data.businessName}
          </span>
          <span
            className="hidden sm:inline text-xs text-slate-400 dark:text-slate-600"
            aria-hidden="true"
          >
            ·
          </span>
          <span className="hidden sm:inline text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
            Prévia Exclusiva
          </span>
        </div>

        <div className="flex items-center gap-3 md:gap-5 shrink-0">
          {data.expiresAt && (
            <CountdownBadge
              expiresAt={data.expiresAt}
              prefix="Expira em"
              onExpire={() => setExpiredLocally(true)}
            />
          )}

          <div className="hidden md:flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            <button
              type="button"
              onClick={() => setViewport('desktop')}
              aria-label="Desktop"
              className={`p-1.5 rounded-md cursor-pointer ${
                viewport === 'desktop'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Laptop className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewport('tablet')}
              aria-label="Tablet"
              className={`p-1.5 rounded-md cursor-pointer ${
                viewport === 'tablet'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Tablet className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewport('mobile')}
              aria-label="Mobile"
              className={`p-1.5 rounded-md cursor-pointer ${
                viewport === 'mobile'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
            </button>
          </div>

          {data.status === 'aprovado' || actionSuccess ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
              <CheckCircle2 className="h-4 w-4" />
              <span>Projeto Aprovado</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setApproveOpen(true)}
              className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors cursor-pointer whitespace-nowrap"
            >
              Aprovar Projeto
            </button>
          )}
        </div>
      </header>

      {/* Sandboxed Website Preview Frame */}
      <main className="flex-1 overflow-hidden p-2 md:p-4 flex justify-center">
        <iframe
          title={`Prévia ${data.businessName}`}
          srcDoc={data.htmlContent}
          sandbox="allow-scripts allow-popups"
          className={`bg-white border border-slate-200 dark:border-slate-800 rounded-lg h-full transition-all ${
            viewport === 'mobile'
              ? 'w-[375px]'
              : viewport === 'tablet'
                ? 'w-[768px]'
                : 'w-full'
          }`}
        />
      </main>

      {/* Approval Modal */}
      {approveOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-black/70 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              Aprovar prévia de {data.businessName}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Confirme o interesse nesta proposta ou deixe observações para ajustes de
              textos, cores ou contato.
            </p>
            <textarea
              rows={3}
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              placeholder="Observações opcionais (ex.: alterar número de WhatsApp)..."
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
            />
            {actionError && (
              <div className="text-xs text-red-700 dark:text-red-400">{actionError}</div>
            )}
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setApproveOpen(false)}
                className="px-4 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleClientAction('approve')}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
              >
                {submitting ? 'Confirmando...' : 'Confirmar Aprovação'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
