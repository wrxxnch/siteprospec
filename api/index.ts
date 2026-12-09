import type { Request, Response } from 'express';
import { createApiApp } from '../src/server/createApp.ts';

const app = createApiApp();

export default function handler(req: Request, res: Response) {
  const rawUrl = req.url || '/';
  const parsed = new URL(rawUrl, 'http://localhost');
  const forwardedPath = parsed.searchParams.get('__path');
  if (forwardedPath !== null) {
    parsed.searchParams.delete('__path');
    const qs = parsed.searchParams.toString();
    const normalized = forwardedPath.replace(/^\/+/, '');
    req.url = `/api/${normalized}${qs ? `?${qs}` : ''}`;
  }
  return app(req, res);
}
