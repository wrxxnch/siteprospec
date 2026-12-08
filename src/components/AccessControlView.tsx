import { useState, type FormEvent } from 'react';
import { ShieldCheck, Trash2, UserCheck, UserPlus, UserX } from 'lucide-react';
import { ROOT_ADMIN_EMAILS } from '../lib/firebase';
import {
  addAllowedUser,
  removeAllowedUser,
  toggleAllowedUser,
} from '../lib/firestoreStore';
import type { AllowedUser, AuthSession } from '../types';
import { formatDateTime } from '../utils/format';

interface AccessControlViewProps {
  session: AuthSession;
  allowedUsers: AllowedUser[];
  onUpdated: (users: AllowedUser[]) => void;
  firestoreWarning?: string | null;
}

export function AccessControlView({
  session,
  allowedUsers,
  onUpdated,
  firestoreWarning,
}: AccessControlViewProps) {
  const [newEmail, setNewEmail] = useState('');
  const [role, setRole] = useState<'operator' | 'admin'>('operator');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [busyEmail, setBusyEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  async function handleAddEmail(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    const cleaned = newEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
      setError('Informe um endereço de e-mail válido.');
      return;
    }

    setSubmitting(true);
    try {
      const updated = await addAllowedUser(session.idToken, {
        email: cleaned,
        role,
        note: note.trim(),
        addedBy: session.email,
      });
      onUpdated(updated);
      setNewEmail('');
      setNote('');
      setSuccessMsg(`Acesso liberado para ${cleaned}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao autorizar e-mail.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggle(email: string, active: boolean) {
    setBusyEmail(email);
    setError(null);
    try {
      const updated = await toggleAllowedUser(session.idToken, email, active);
      onUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao alterar status.');
    } finally {
      setBusyEmail(null);
    }
  }

  async function handleRemove(email: string) {
    setBusyEmail(email);
    setError(null);
    try {
      const updated = await removeAllowedUser(session.idToken, email);
      onUpdated(updated);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao remover e-mail.');
    } finally {
      setBusyEmail(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Root Admins Overview */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-3">
        <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100">
          <ShieldCheck className="h-4 w-4 text-blue-600 dark:text-blue-400" />
          <h2 className="font-display text-base font-bold">
            Administradores Raiz Permanentes
          </h2>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Estas contas possuem acesso integral irrestrito e não podem ser removidas ou
          suspensas.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
          {ROOT_ADMIN_EMAILS.map((email) => (
            <div
              key={email}
              className="px-4 py-3 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg flex items-center justify-between gap-2"
            >
              <span className="font-mono text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                {email}
              </span>
              <span className="text-xs font-semibold text-blue-700 dark:text-blue-400 whitespace-nowrap">
                Admin Raiz
              </span>
            </div>
          ))}
        </div>
      </div>

      {firestoreWarning && (
        <div className="p-3.5 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg text-xs text-amber-900 dark:text-amber-200">
          Sincronização direta com Firestore retornou aviso ({firestoreWarning}). O
          controle de acesso segue ativo via servidor autenticado.
        </div>
      )}

      {/* Add New Authorized Email Form */}
      <form
        onSubmit={handleAddEmail}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4"
      >
        <div className="space-y-1">
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
            Autorizar Novo Usuário
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Adicione o e-mail Google de um novo usuário para liberar a entrada no
            SiteProspec.
          </p>
        </div>

        {error && (
          <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg text-xs text-red-800 dark:text-red-200">
            {error}
          </div>
        )}
        {successMsg && (
          <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs text-emerald-800 dark:text-emerald-200">
            {successMsg}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
          <div className="md:col-span-5">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Novo e-mail Google *
            </label>
            <input
              type="email"
              required
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="colaborador@gmail.com"
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Perfil
            </label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as 'operator' | 'admin')}
              className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
            >
              <option value="operator">Operador</option>
              <option value="admin">Administrador</option>
            </select>
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Observação (opcional)
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Ex.: SDR / Closer"
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={submitting}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
            >
              <UserPlus className="h-4 w-4" />
              <span>{submitting ? 'Salvando...' : 'Liberar'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* Authorized Users Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
            Usuários Autorizados
          </h3>
          <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {allowedUsers.length} cadastrados
          </span>
        </div>

        {allowedUsers.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500 dark:text-slate-400">
            Nenhum e-mail adicional cadastrado além dos Administradores Raiz.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-800/50">
                  <th className="py-3 px-4">E-mail</th>
                  <th className="py-3 px-4">Perfil</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Liberado por</th>
                  <th className="py-3 px-4 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {allowedUsers.map((u) => {
                  const isBusy = busyEmail === u.email;
                  return (
                    <tr
                      key={u.email}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <td className="py-3.5 px-4">
                        <div className="font-mono text-sm font-medium text-slate-900 dark:text-slate-100">
                          {u.email}
                        </div>
                        {u.note && (
                          <div className="text-slate-500 dark:text-slate-400 mt-0.5">
                            {u.note}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-slate-700 dark:text-slate-300">
                        {u.role === 'admin' ? 'Administrador' : 'Operador'}
                      </td>
                      <td className="py-3.5 px-4">
                        <span
                          className={
                            u.active
                              ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                              : 'text-red-700 dark:text-red-400 font-medium'
                          }
                        >
                          {u.active ? 'Ativo' : 'Suspenso'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-mono text-slate-600 dark:text-slate-300">
                          {u.addedBy}
                        </div>
                        <div className="text-slate-400 dark:text-slate-500">
                          {formatDateTime(u.addedAt)}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleToggle(u.email, !u.active)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-md hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
                          >
                            {u.active ? (
                              <>
                                <UserX className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                                <span>Suspender</span>
                              </>
                            ) : (
                              <>
                                <UserCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                                <span>Reativar</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleRemove(u.email)}
                            title="Remover acesso"
                            className="p-1.5 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900/70 rounded-md hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
