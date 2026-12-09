import { useCallback, useEffect, useState } from 'react';
import { Clock, Loader2 } from 'lucide-react';
import {
  loadPublicPreviewByToken,
  type PublicPreviewPayload,
} from '../lib/firestoreStore';
import { formatDateTime } from '../utils/format';

interface ClientPreviewPageProps {
  token: string;
}

export function ClientPreviewPage({ token }: ClientPreviewPageProps) {
  const [data, setData] = useState<PublicPreviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [expiredLocally, setExpiredLocally] = useState(false);

  const fetchPreview = useCallback(async () => {
    setLoading(true);
    try {
      const payload = await loadPublicPreviewByToken(token);
      setData(payload);
      if (payload.expired) {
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

  useEffect(() => {
    if (!data?.found || data.expired || !data.expiresAt) return;
    const serverOffset = data.serverNow ? data.serverNow - Date.now() : 0;
    const remainingMs = data.expiresAt - (Date.now() + serverOffset);
    if (remainingMs <= 0) {
      setExpiredLocally(true);
      return;
    }
    const timer = window.setTimeout(
      () => setExpiredLocally(true),
      Math.min(remainingMs, 2_147_483_647)
    );
    return () => window.clearTimeout(timer);
  }, [data]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="flex items-center gap-3 text-sm text-slate-600 dark:text-slate-300">
          <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
          <span>Carregando prévia...</span>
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
            {data?.error || 'Verifique se o link foi digitado corretamente ou se expirou.'}
          </p>
        </div>
      </div>
    );
  }

  if (data.expired || expiredLocally) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-4">
          <div className="inline-flex items-center justify-center h-10 w-10 rounded-full bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-400 mx-auto">
            <Clock className="h-5 w-5" />
          </div>
          <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            Tempo de prévia encerrado
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            A prévia temporária para{' '}
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {data.businessName}
            </span>{' '}
            expirou
            {data.expiresAt ? ` em ${formatDateTime(data.expiresAt)}` : ''}.
          </p>
        </div>
      </div>
    );
  }

  return (
    <main className="w-screen h-screen overflow-hidden bg-white">
      <iframe
        title={data.businessName || 'Prévia do site'}
        srcDoc={data.htmlContent}
        sandbox="allow-scripts allow-popups"
        className="w-full h-full border-0 block bg-white"
      />
    </main>
  );
}
