import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { formatCountdown } from '../utils/format';

interface CountdownBadgeProps {
  expiresAt: number;
  revoked?: boolean;
  onExpire?: () => void;
  showIcon?: boolean;
  prefix?: string;
}

export function CountdownBadge({
  expiresAt,
  revoked = false,
  onExpire,
  showIcon = true,
  prefix,
}: CountdownBadgeProps) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (revoked) return;
    const interval = window.setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= expiresAt) {
        onExpire?.();
        window.clearInterval(interval);
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [expiresAt, revoked, onExpire]);

  if (revoked || now >= expiresAt) {
    return (
      <span className="inline-flex items-center gap-1.5 font-mono text-xs font-medium text-red-700 dark:text-red-400 tabular-nums whitespace-nowrap">
        {showIcon && <Clock className="h-3.5 w-3.5 shrink-0" />}
        <span>{prefix ? `${prefix} Expirado` : 'Expirado'}</span>
      </span>
    );
  }

  const { label, urgency } = formatCountdown(expiresAt, now);
  const colorClass =
    urgency === 'critical'
      ? 'text-red-700 dark:text-red-400 font-semibold'
      : urgency === 'warning'
        ? 'text-amber-700 dark:text-amber-400 font-semibold'
        : 'text-slate-900 dark:text-slate-100 font-medium';

  return (
    <span
      className={`inline-flex items-center gap-1.5 font-mono text-xs tabular-nums whitespace-nowrap ${colorClass}`}
    >
      {showIcon && <Clock className="h-3.5 w-3.5 shrink-0" />}
      <span>
        {prefix ? `${prefix} ` : ''}
        {label}
      </span>
    </span>
  );
}
