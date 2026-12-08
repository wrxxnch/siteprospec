import { useMemo, useState } from 'react';
import { ExternalLink, Search } from 'lucide-react';
import type {
  ProspectHistoryEvent,
  ProspectPreview,
  ProspectStatus,
} from '../types';
import {
  formatDateTime,
  formatDurationLabel,
  getEventTypeLabel,
  getStatusMeta,
} from '../utils/format';
import { CountdownBadge } from './CountdownBadge';

interface ProspectHistoryViewProps {
  prospects: ProspectPreview[];
  history: ProspectHistoryEvent[];
}

const STATUS_FILTERS: Array<{ value: 'all' | ProspectStatus; label: string }> = [
  { value: 'all', label: 'Todos' },
  { value: 'gerado', label: 'Gerados' },
  { value: 'enviado', label: 'Enviados' },
  { value: 'visualizado', label: 'Visualizados' },
  { value: 'aprovado', label: 'Aprovados' },
  { value: 'expirado', label: 'Expirados' },
];

export function ProspectHistoryView({
  prospects,
  history,
}: ProspectHistoryViewProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ProspectStatus>('all');
  const [selectedProspectId, setSelectedProspectId] = useState<string | null>(null);

  const stats = useMemo(() => {
    const now = Date.now();
    const total = prospects.length;
    const active = prospects.filter(
      (p) => !p.revoked && p.expiresAt > now
    ).length;
    const totalViews = prospects.reduce((acc, p) => acc + (p.viewCount || 0), 0);
    const approved = prospects.filter((p) => p.status === 'aprovado').length;
    return { total, active, totalViews, approved };
  }, [prospects]);

  const filteredProspects = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return prospects.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.businessName.toLowerCase().includes(q) ||
        p.niche.toLowerCase().includes(q) ||
        p.city.toLowerCase().includes(q) ||
        p.createdByEmail.toLowerCase().includes(q)
      );
    });
  }, [prospects, searchTerm, statusFilter]);

  const visibleHistory = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return history.filter((evt) => {
      if (selectedProspectId && evt.prospectId !== selectedProspectId) {
        return false;
      }
      if (!q) return true;
      return (
        evt.businessName.toLowerCase().includes(q) ||
        evt.description.toLowerCase().includes(q) ||
        evt.actorEmail.toLowerCase().includes(q)
      );
    });
  }, [history, selectedProspectId, searchTerm]);

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Leads Prospectados
          </div>
          <div className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {stats.total}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Prévias Ativas Agora
          </div>
          <div className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {stats.active}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Visualizações de Clientes
          </div>
          <div className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-slate-100 tabular-nums">
            {stats.totalViews}
          </div>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Projetos Aprovados
          </div>
          <div className="mt-1 font-display text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            {stats.approved}
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:w-72">
          <Search className="h-4 w-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar empresa, nicho ou operador..."
            className="w-full pl-9 pr-3.5 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-600"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              onClick={() => setStatusFilter(f.value)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                statusFilter === f.value
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Prospecting Ledger */}
        <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              Registro de Prospecções
            </h3>
            {selectedProspectId && (
              <button
                type="button"
                onClick={() => setSelectedProspectId(null)}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                Mostrar todos os eventos
              </button>
            )}
          </div>

          {filteredProspects.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Nenhum registro encontrado para este filtro.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/50">
                    <th className="py-2.5 px-4">Lead</th>
                    <th className="py-2.5 px-4">Operador</th>
                    <th className="py-2.5 px-4">Status</th>
                    <th className="py-2.5 px-4">Validade</th>
                    <th className="py-2.5 px-4 text-right">Acesso</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {filteredProspects.map((p) => {
                    const meta = getStatusMeta(p.status);
                    const isSelected = selectedProspectId === p.id;
                    return (
                      <tr
                        key={p.id}
                        onClick={() =>
                          setSelectedProspectId(isSelected ? null : p.id)
                        }
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-blue-50/60 dark:bg-blue-950/30'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900 dark:text-slate-100 text-sm">
                            {p.businessName}
                          </div>
                          <div className="text-slate-500 dark:text-slate-400">
                            {p.niche}
                            {p.city ? ` · ${p.city}` : ''}
                            {` · Timer ${formatDurationLabel(p.durationMinutes)}`}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-slate-700 dark:text-slate-300 font-mono">
                            {p.createdByEmail}
                          </div>
                          <div className="text-slate-400 dark:text-slate-500">
                            {formatDateTime(p.createdAt)}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span className={meta.textClass}>{meta.label}</span>
                          <div className="text-slate-400 dark:text-slate-500 tabular-nums mt-0.5">
                            {p.viewCount} {p.viewCount === 1 ? 'visita' : 'visitas'}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <CountdownBadge
                            expiresAt={p.expiresAt}
                            revoked={p.revoked}
                            showIcon={false}
                          />
                        </td>
                        <td
                          className="py-3 px-4 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <a
                            href={`/preview/${p.token}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 font-medium"
                          >
                            <span>Abrir</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right: Chronological Activity Timeline */}
        <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              Linha do Tempo de Eventos
            </h3>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              {visibleHistory.length} eventos
            </span>
          </div>

          {visibleHistory.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
              Nenhuma atividade registrada ainda.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[540px] overflow-y-auto">
              {visibleHistory.map((evt) => (
                <div key={evt.id} className="p-4 space-y-1">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {evt.businessName} · {getEventTypeLabel(evt.type)}
                    </span>
                    <span className="font-mono text-slate-400 dark:text-slate-500 tabular-nums whitespace-nowrap">
                      {formatDateTime(evt.timestamp)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {evt.description}
                  </p>
                  <div className="text-xs font-mono text-slate-400 dark:text-slate-500">
                    Por {evt.actorEmail}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
