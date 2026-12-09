import type { Request, Response } from 'express';
import { createApiApp } from '../src/server/createApp.js';

let cachedApp: ReturnType<typeof createApiApp> | null = null;

export default function handler(req: Request, res: Response) {
  try {
    if (!cachedApp) {
      cachedApp = createApiApp();
    }
    const rawUrl = req.url || '/';
    const parsed = new URL(rawUrl, 'http://localhost');
    const forwardedPath = parsed.searchParams.get('__path');
    if (forwardedPath !== null) {
      parsed.searchParams.delete('__path');
      const qs = parsed.searchParams.toString();
      const normalized = forwardedPath.replace(/^\/+/, '');
      req.url = `/api/${normalized}${qs ? `?${qs}` : ''}`;
    }
    return cachedApp(req, res);
  } catch (err) {
    console.error('API handler error:', err);
    res.status(500).json({
      error: {
        message:
          err instanceof Error
            ? err.message
            : 'Erro interno ao processar requisição da API.',
      },
    });
  }
}
