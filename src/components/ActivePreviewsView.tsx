import { useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  Plus,
  StopCircle,
  X,
} from 'lucide-react';
import {
  extendProspectTimer,
  logProspectEvent,
  revokeProspectPreview,
} from '../lib/firestoreStore';
import type { AuthSession, ProspectHistoryEvent, ProspectPreview } from '../types';
import { buildPreviewUrl, formatDateTime, getStatusMeta } from '../utils/format';
import { CountdownBadge } from './CountdownBadge';

interface ActivePreviewsViewProps {
  session: AuthSession;
  prospects: ProspectPreview[];
  onProspectUpdated: (prospect: ProspectPreview, event: ProspectHistoryEvent) => void;
  onEventLogged: (event: ProspectHistoryEvent) => void;
}

export function ActivePreviewsView({
  session,
  prospects,
  onProspectUpdated,
  onEventLogged,
}: ActivePreviewsViewProps) {
  const [busyToken, setBusyToken] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [inspected, setInspected] = useState<ProspectPreview | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleExtend(token: string, minutes: number) {
    setBusyToken(token);
    setError(null);
    try {
      const res = await extendProspectTimer(session.idToken, token, minutes);
      onProspectUpdated(res.prospect, res.event);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao estender temporizador.');
    } finally {
      setBusyToken(null);
    }
  }

  async function handleRevoke(token: string) {
    setBusyToken(token);
    setError(null);
    try {
      const res = await revokeProspectPreview(session.idToken, token);
      onProspectUpdated(res.prospect, res.event);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao encerrar prévia.');
    } finally {
      setBusyToken(null);
    }
  }

  async function handleCopyLink(prospect: ProspectPreview) {
    const url = buildPreviewUrl(prospect.token);
    await navigator.clipboard.writeText(url);
    setCopiedToken(prospect.token);
    window.setTimeout(
      () => setCopiedToken((curr) => (curr === prospect.token ? null : curr)),
      2000
    );

    const evt = await logProspectEvent(session.idToken, {
      prospectId: prospect.id,
      token: prospect.token,
      businessName: prospect.businessName,
      type: 'link_copied',
      description: 'Link da prévia copiado na lista de prévias ativas.',
      status: prospect.status === 'gerado' ? 'enviado' : undefined,
    });
    onEventLogged(evt);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
            Endpoints e Temporizadores de Prévia
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Controle em tempo real o tempo restante dos links enviados aos clientes.
          </p>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg text-xs text-red-800 dark:text-red-200">
          {error}
        </div>
      )}

      {prospects.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-12 text-center">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
            Nenhuma prévia gerada ainda.
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Crie sua primeira prévia na aba Criar site para acompanhar o temporizador
            aqui.
          </p>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/50">
                <th className="py-3 px-4">Empresa / Nicho</th>
                <th className="py-3 px-4">Endpoint</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Temporizador</th>
                <th className="py-3 px-4 text-right">Visualizações</th>
                <th className="py-3 px-4 text-right">Controles</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
              {prospects.map((p) => {
                const statusMeta = getStatusMeta(p.status);
                const isExpired = Boolean(p.revoked) || Date.now() >= p.expiresAt;
                const isBusy = busyToken === p.token;
                return (
                  <tr
                    key={p.id}
                    className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3.5 px-4">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {p.businessName}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {p.niche}
                        {p.city ? ` · ${p.city}` : ''}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="font-mono text-xs text-slate-600 dark:text-slate-300">
                        /preview/{p.token}
                      </div>
                      <div className="text-xs text-slate-400 dark:text-slate-500">
                        Criado em {formatDateTime(p.createdAt)}
                      </div>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className={`text-xs ${statusMeta.textClass}`}>
                        {statusMeta.label}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <CountdownBadge expiresAt={p.expiresAt} revoked={p.revoked} />
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                      {p.viewCount}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleExtend(p.token, 60)}
                          title="Adicionar 1 hora ao temporizador"
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
                        >
                          <Plus className="h-3 w-3" />
                          <span>1h</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleExtend(p.token, 1440)}
                          title="Adicionar 24 horas ao temporizador"
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
                        >
                          <Plus className="h-3 w-3" />
                          <span>24h</span>
                        </button>
                        {!isExpired && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleRevoke(p.token)}
                            title="Encerrar prévia agora"
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-red-700 dark:text-red-400 bg-white dark:bg-slate-800 border border-red-200 dark:border-red-900/70 rounded-md hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer whitespace-nowrap"
                          >
                            <StopCircle className="h-3 w-3" />
                            <span>Encerrar</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleCopyLink(p)}
                          title="Copiar link público"
                          className="p-1.5 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          {copiedToken === p.token ? (
                            <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => setInspected(p)}
                          title="Visualizar no painel"
                          className="p-1.5 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                        <a
                          href={`/preview/${p.token}`}
                          target="_blank"
                          rel="noreferrer"
                          title="Abrir endpoint público"
                          className="p-1.5 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Slide-over Preview Inspector */}
      {inspected && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 dark:bg-black/70 flex justify-end">
          <div className="w-full max-w-3xl bg-white dark:bg-slate-900 h-full border-l border-slate-200 dark:border-slate-800 flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  {inspected.businessName}
                </h3>
                <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 mt-0.5">
                  <span>{inspected.niche}</span>
                  <span aria-hidden="true">·</span>
                  <CountdownBadge
                    expiresAt={inspected.expiresAt}
                    revoked={inspected.revoked}
                  />
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspected(null)}
                className="p-2 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 p-4 bg-slate-100 dark:bg-slate-950">
              <iframe
                title={`Inspeção ${inspected.businessName}`}
                srcDoc={inspected.htmlContent}
                sandbox="allow-scripts allow-popups"
                className="w-full h-full bg-white border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
