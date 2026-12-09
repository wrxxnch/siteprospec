import type { HistoryEventType, ProspectStatus, UserRole } from '../types.js';

export function formatCountdown(expiresAt: number, now: number): {
  expired: boolean;
  label: string;
  urgency: 'normal' | 'warning' | 'critical' | 'expired';
} {
  const diffMs = expiresAt - now;
  if (diffMs <= 0) {
    return { expired: true, label: '00:00:00', urgency: 'expired' };
  }

  const totalSec = Math.floor(diffMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;

  const pad = (n: number) => String(n).padStart(2, '0');
  const timeStr = `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  const label = days > 0 ? `${days}d ${timeStr}` : timeStr;

  let urgency: 'normal' | 'warning' | 'critical' = 'normal';
  if (totalSec <= 300) {
    urgency = 'critical';
  } else if (totalSec <= 3600) {
    urgency = 'warning';
  }

  return { expired: false, label, urgency };
}

export function formatDateTime(ts: number): string {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ts));
}

export function formatDurationLabel(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  if (minutes % 1440 === 0) {
    const days = minutes / 1440;
    return days === 1 ? '24 horas' : `${days} dias`;
  }
  const hrs = Math.round((minutes / 60) * 10) / 10;
  return hrs === 1 ? '1 hora' : `${hrs} horas`;
}

export function getStatusMeta(status: ProspectStatus): {
  label: string;
  textClass: string;
} {
  switch (status) {
    case 'aprovado':
      return {
        label: 'Aprovado',
        textClass: 'text-emerald-700 dark:text-emerald-400 font-semibold',
      };
    case 'visualizado':
      return {
        label: 'Visualizado',
        textClass: 'text-blue-700 dark:text-blue-400 font-semibold',
      };
    case 'enviado':
      return {
        label: 'Enviado',
        textClass: 'text-slate-700 dark:text-slate-300 font-medium',
      };
    case 'expirado':
      return {
        label: 'Expirado',
        textClass: 'text-red-700 dark:text-red-400 font-medium',
      };
    default:
      return {
        label: 'Gerado',
        textClass: 'text-slate-600 dark:text-slate-400 font-medium',
      };
  }
}

export function getEventTypeLabel(type: HistoryEventType): string {
  switch (type) {
    case 'preview_created':
      return 'Prévia criada';
    case 'link_copied':
      return 'Link copiado';
    case 'client_viewed':
      return 'Visualização do cliente';
    case 'timer_extended':
      return 'Temporizador estendido';
    case 'preview_revoked':
      return 'Prévia encerrada';
    case 'client_approved':
      return 'Projeto aprovado';
    case 'renewal_requested':
      return 'Renovação solicitada';
    default:
      return 'Atualização';
  }
}

export function getRoleLabel(role: UserRole): string {
  switch (role) {
    case 'root_admin':
      return 'Admin Raiz';
    case 'admin':
      return 'Administrador';
    default:
      return 'Operador';
  }
}

export function buildPreviewUrl(token: string): string {
  if (typeof window === 'undefined') return `/preview/${token}`;
  return `${window.location.origin}/preview/${token}`;
}

export function getBrandInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'SP';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

