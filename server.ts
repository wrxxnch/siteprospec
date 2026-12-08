import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { GoogleGenAI, Type } from '@google/genai';
import type {
  AllowedUser,
  ProspectHistoryEvent,
  ProspectPreview,
  UserRole,
} from './src/types.ts';
import type { HtmlTemplateExample } from './src/types/siteprospec.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const FIREBASE_PROJECT_ID = 'gen-lang-client-0681008616';
const ROOT_ADMIN_EMAILS = [
  'jeanpierreowner@gmail.com',
  'mrplayboyhacker@gmail.com',
];

const DATA_DIR = path.resolve(__dirname, 'data');
const STORE_PATH = path.join(DATA_DIR, 'siteprospec-store.json');

interface StoreData {
  allowedUsers: AllowedUser[];
  prospects: ProspectPreview[];
  history: ProspectHistoryEvent[];
  htmlExamples: HtmlTemplateExample[];
}

function normalizeEmail(email: string | undefined | null): string {
  return (email ?? '').trim().toLowerCase();
}

function isRootAdmin(email: string): boolean {
  return ROOT_ADMIN_EMAILS.includes(normalizeEmail(email));
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function ensureStore(): StoreData {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    const initial: StoreData = {
      allowedUsers: [],
      prospects: [],
      history: [],
      htmlExamples: [],
    };
    fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    return {
      allowedUsers: Array.isArray(parsed.allowedUsers) ? parsed.allowedUsers : [],
      prospects: Array.isArray(parsed.prospects) ? parsed.prospects : [],
      history: Array.isArray(parsed.history) ? parsed.history : [],
      htmlExamples: Array.isArray(parsed.htmlExamples) ? parsed.htmlExamples : [],
    };
  } catch {
    return { allowedUsers: [], prospects: [], history: [], htmlExamples: [] };
  }
}

const store: StoreData = ensureStore();

function saveStore(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
}

// Cache Google SecureToken x509 certificates for cryptographic Firebase ID Token verification
let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getFirebaseCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (now < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Falha ao obter certificados públicos do Firebase Auth.');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = (await resp.json()) as Record<string, string>;
  certsExpiresAt = now + maxAgeSec * 1000;
  return cachedCerts;
}

function base64UrlDecode(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

interface VerifiedTokenPayload {
  uid: string;
  email: string;
  name: string;
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedTokenPayload> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Token JWT inválido.');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString('utf8')) as {
    alg?: string;
    kid?: string;
  };
  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Algoritmo ou chave do token não suportados.');
  }

  const certs = await getFirebaseCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error('Certificado do token não encontrado.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();

  const signature = base64UrlDecode(sigB64);
  if (!verifier.verify(certPem, signature)) {
    throw new Error('Assinatura do token Firebase inválida.');
  }

  const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    exp?: number;
    iat?: number;
    email?: string;
    name?: string;
  };

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp <= nowSec) {
    throw new Error('Sessão expirada. Faça login novamente.');
  }
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('Token pertence a outro projeto Firebase.');
  }
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
    throw new Error('Emissor do token inválido.');
  }
  if (!payload.sub || !payload.email) {
    throw new Error('Token não contém e-mail verificado.');
  }

  return {
    uid: payload.sub,
    email: normalizeEmail(payload.email),
    name: payload.name || normalizeEmail(payload.email).split('@')[0],
  };
}

function resolveUserRole(email: string): { authorized: boolean; role: UserRole } {
  const normalized = normalizeEmail(email);
  if (isRootAdmin(normalized)) {
    return { authorized: true, role: 'root_admin' };
  }
  const entry = store.allowedUsers.find(
    (u) => normalizeEmail(u.email) === normalized && u.active
  );
  if (!entry) {
    return { authorized: false, role: 'operator' };
  }
  return { authorized: true, role: entry.role };
}

interface AuthedRequest extends Request {
  authUser?: VerifiedTokenPayload & { role: UserRole; authorized: boolean };
}

async function requireAuthToken(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Token de autenticação ausente.' });
    return;
  }
  const token = header.slice(7).trim();
  try {
    const verified = await verifyFirebaseIdToken(token);
    const access = resolveUserRole(verified.email);
    req.authUser = { ...verified, ...access };
    next();
  } catch (err) {
    res.status(401).json({
      error: err instanceof Error ? err.message : 'Falha na verificação da sessão.',
    });
  }
}

function requireAuthorized(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): void {
  if (!req.authUser?.authorized) {
    res.status(403).json({
      error: 'Acesso negado. Seu e-mail ainda não foi autorizado por um administrador.',
    });
    return;
  }
  next();
}

function requireAdmin(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): void {
  if (
    !req.authUser?.authorized ||
    (req.authUser.role !== 'root_admin' && req.authUser.role !== 'admin')
  ) {
    res.status(403).json({
      error: 'Permissão insuficiente. Apenas administradores podem gerenciar acessos.',
    });
    return;
  }
  next();
}

function syncPreviewStatus(preview: ProspectPreview): ProspectPreview {
  const now = Date.now();
  const isExpired = Boolean(preview.revoked) || now >= preview.expiresAt;
  if (isExpired && preview.status !== 'aprovado' && preview.status !== 'expirado') {
    preview.status = 'expirado';
  }
  return preview;
}

function appendHistoryEvent(event: Omit<ProspectHistoryEvent, 'id' | 'timestamp'>): ProspectHistoryEvent {
  const full: ProspectHistoryEvent = {
    ...event,
    id: `evt_${crypto.randomBytes(6).toString('hex')}`,
    timestamp: Date.now(),
  };
  store.history.unshift(full);
  saveStore();
  return full;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getGenAIClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Auth & session verification
  app.post('/api/auth/session', requireAuthToken, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const bodyUsers = Array.isArray(req.body?.firestoreAllowedUsers)
      ? (req.body.firestoreAllowedUsers as AllowedUser[])
      : [];

    // If an authorized user brings newer records from Firestore, merge safely
    if (user.authorized && bodyUsers.length > 0) {
      let changed = false;
      for (const incoming of bodyUsers) {
        if (!incoming?.email || !isValidEmail(incoming.email)) continue;
        const email = normalizeEmail(incoming.email);
        if (isRootAdmin(email)) continue;
        const existing = store.allowedUsers.find((u) => normalizeEmail(u.email) === email);
        if (!existing) {
          store.allowedUsers.push({
            email,
            role: incoming.role === 'admin' ? 'admin' : 'operator',
            active: Boolean(incoming.active),
            addedBy: normalizeEmail(incoming.addedBy) || user.email,
            addedAt: Number(incoming.addedAt) || Date.now(),
            note: typeof incoming.note === 'string' ? incoming.note.slice(0, 140) : '',
          });
          changed = true;
        }
      }
      if (changed) saveStore();
    }

    const updatedAccess = resolveUserRole(user.email);
    res.json({
      authorized: updatedAccess.authorized,
      role: updatedAccess.role,
      allowedUsers: updatedAccess.authorized ? store.allowedUsers : [],
    });
  });

  // Access control management (Admin / Root Admin only)
  app.get(
    '/api/admin/allowed-users',
    requireAuthToken,
    requireAdmin,
    (_req: AuthedRequest, res: Response) => {
      res.json({
        allowedUsers: [...store.allowedUsers].sort((a, b) => b.addedAt - a.addedAt),
      });
    }
  );

  app.post(
    '/api/admin/allowed-users',
    requireAuthToken,
    requireAdmin,
    (req: AuthedRequest, res: Response) => {
      const email = normalizeEmail(req.body?.email);
      const role = req.body?.role === 'admin' ? 'admin' : 'operator';
      const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 140) : '';

      if (!isValidEmail(email)) {
        res.status(400).json({ error: 'Informe um endereço de e-mail válido.' });
        return;
      }
      if (isRootAdmin(email)) {
        res.status(400).json({ error: 'Este e-mail já é um Admin Raiz permanente.' });
        return;
      }

      const existingIdx = store.allowedUsers.findIndex(
        (u) => normalizeEmail(u.email) === email
      );
      const record: AllowedUser = {
        email,
        role,
        active: true,
        addedBy: req.authUser!.email,
        addedAt: Date.now(),
        note,
      };

      if (existingIdx >= 0) {
        store.allowedUsers[existingIdx] = record;
      } else {
        store.allowedUsers.unshift(record);
      }
      saveStore();

      res.json({
        allowedUsers: [...store.allowedUsers].sort((a, b) => b.addedAt - a.addedAt),
      });
    }
  );

  app.patch(
    '/api/admin/allowed-users/:email',
    requireAuthToken,
    requireAdmin,
    (req: AuthedRequest, res: Response) => {
      const targetEmail = normalizeEmail(decodeURIComponent(req.params.email));
      if (isRootAdmin(targetEmail)) {
        res.status(400).json({ error: 'Não é possível alterar o status de um Admin Raiz.' });
        return;
      }
      const user = store.allowedUsers.find((u) => normalizeEmail(u.email) === targetEmail);
      if (!user) {
        res.status(404).json({ error: 'Usuário não encontrado na lista de acesso.' });
        return;
      }
      user.active = Boolean(req.body?.active);
      saveStore();
      res.json({
        allowedUsers: [...store.allowedUsers].sort((a, b) => b.addedAt - a.addedAt),
      });
    }
  );

  app.delete(
    '/api/admin/allowed-users/:email',
    requireAuthToken,
    requireAdmin,
    (req: AuthedRequest, res: Response) => {
      const targetEmail = normalizeEmail(decodeURIComponent(req.params.email));
      if (isRootAdmin(targetEmail)) {
        res.status(400).json({ error: 'Não é possível remover um Admin Raiz.' });
        return;
      }
      store.allowedUsers = store.allowedUsers.filter(
        (u) => normalizeEmail(u.email) !== targetEmail
      );
      saveStore();
      res.json({
        allowedUsers: [...store.allowedUsers].sort((a, b) => b.addedAt - a.addedAt),
      });
    }
  );

  app.get('/api/html-examples', (_req: Request, res: Response) => {
    res.json({ examples: store.htmlExamples });
  });

  app.put(
    '/api/admin/html-examples',
    requireAuthToken,
    requireAdmin,
    (req: AuthedRequest, res: Response) => {
      const incoming = req.body?.examples;
      if (!Array.isArray(incoming) || incoming.length > 20) {
        res.status(400).json({ error: 'Envie até 20 exemplos HTML em uma lista válida.' });
        return;
      }

      const examples: HtmlTemplateExample[] = [];
      const ids = new Set<string>();
      let totalHtmlLength = 0;

      for (const item of incoming) {
        const id = typeof item?.id === 'string' ? item.id.trim() : '';
        const name = typeof item?.name === 'string' ? item.name.trim() : '';
        const description =
          typeof item?.description === 'string' ? item.description.trim() : '';
        const html = typeof item?.html === 'string' ? item.html : '';

        if (!/^[a-zA-Z0-9_-]{1,80}$/.test(id) || ids.has(id)) {
          res.status(400).json({ error: 'Cada exemplo precisa de um identificador único válido.' });
          return;
        }
        if (!name || name.length > 100 || description.length > 300) {
          res.status(400).json({ error: 'Confira o nome e a descrição dos exemplos.' });
          return;
        }
        if (!html.trim() || html.length > 100_000) {
          res.status(400).json({ error: 'O HTML precisa estar preenchido e ter no máximo 100 KB.' });
          return;
        }

        totalHtmlLength += html.length;
        if (totalHtmlLength > 1_500_000) {
          res.status(400).json({ error: 'O tamanho total da biblioteca HTML excede o limite.' });
          return;
        }

        ids.add(id);
        examples.push({
          id,
          name,
          description,
          html,
          updatedAt: Date.now(),
        });
      }

      store.htmlExamples = examples;
      saveStore();
      res.json({ examples: store.htmlExamples });
    }
  );

  // AI Website Preview & Pitch Generator using Gemini
  app.post(
    '/api/prospect/generate',
    requireAuthToken,
    requireAuthorized,
    async (req: AuthedRequest, res: Response) => {
      const businessName = String(req.body?.businessName ?? '').trim();
      const niche = String(req.body?.niche ?? '').trim();
      const city = String(req.body?.city ?? '').trim();
      const phone = String(req.body?.phone ?? '').trim();
      const currentWebsite = String(req.body?.currentWebsite ?? '').trim();
      const objective = String(req.body?.objective ?? '').trim();
      const styleTone = String(req.body?.styleTone ?? 'Corporativo Moderno').trim();

      if (!businessName || !niche) {
        res.status(400).json({ error: 'Nome da empresa e nicho são obrigatórios.' });
        return;
      }

      const ai = getGenAIClient();
      if (!ai) {
        res.status(503).json({
          error:
            'Chave GEMINI_API_KEY não configurada no servidor. Verifique Settings > Secrets.',
        });
        return;
      }

      try {
        const prompt = `Você é um designer web sênior e especialista em prospecção B2B no Brasil.
Crie uma prévia de landing page completa, responsiva, moderna e de alta conversão para o seguinte cliente em potencial:
- Empresa: ${businessName}
- Nicho/Segmento: ${niche}
- Cidade/Região: ${city || 'Brasil'}
- WhatsApp/Telefone: ${phone || '(11) 99999-0000'}
- Site atual: ${currentWebsite || 'Não possui site profissional'}
- Objetivo principal: ${objective || 'Gerar mais contatos e agendamentos pelo WhatsApp'}
- Tom visual desejado: ${styleTone}

Regras obrigatórias para o HTML gerado (htmlContent):
1. Deve ser um documento HTML5 completo (<!DOCTYPE html><html>...</html>), em Português do Brasil.
2. Use Tailwind CSS via CDN (<script src="https://cdn.tailwindcss.com"></script>) e Google Fonts (Plus Jakarta Sans e DM Sans).
3. NÃO use URLs externas de imagens (proibido unsplash, picsum, placeholder). Para visuais e ilustrações, use SVGs inline nítidos, blocos tipográficos e gradientes sutis elegantes.
4. Inclua: Header limpo com menu e botão de ação, Seção Hero com proposta de valor forte para o nicho, Seção de Serviços/Diferenciais (3 a 4 itens), Seção de Prova/Credibilidade com métricas plausíveis ou depoimentos realistas para o segmento, FAQ rápido ou Etapas de atendimento, e CTA final com botão de WhatsApp funcional (link wa.me ou #contato).
5. Evite clichês visuais genéricos (não use brilhos neon, não use dots piscando).

Além do HTML, gere:
- pitchWhatsApp: Uma mensagem curta, natural e persuasiva para enviar no WhatsApp do decisor, usando exatamente o marcador {{LINK_PREVIA}} onde o link temporário da prévia deve entrar.
- pitchEmail: Um e-mail comercial direto com assunto na primeira linha e corpo curto usando {{LINK_PREVIA}}.
- auditSummary: Lista com 3 pontos objetivos de melhoria identificados para este negócio.`;

        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                htmlContent: {
                  type: Type.STRING,
                  description: 'Documento HTML5 completo e autocontido da prévia do site.',
                },
                pitchWhatsApp: {
                  type: Type.STRING,
                  description: 'Mensagem de abordagem no WhatsApp com {{LINK_PREVIA}}.',
                },
                pitchEmail: {
                  type: Type.STRING,
                  description: 'E-mail comercial de prospecção com {{LINK_PREVIA}}.',
                },
                auditSummary: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                  description: '3 pontos objetivos de diagnóstico para o cliente.',
                },
              },
              required: ['htmlContent', 'pitchWhatsApp', 'pitchEmail', 'auditSummary'],
            },
          },
        });

        const parsed = JSON.parse((response.text ?? '{}').trim()) as {
          htmlContent?: string;
          pitchWhatsApp?: string;
          pitchEmail?: string;
          auditSummary?: string[];
        };

        if (!parsed.htmlContent) {
          throw new Error('O modelo não retornou o HTML da prévia.');
        }

        res.json({
          htmlContent: parsed.htmlContent,
          pitchWhatsApp: parsed.pitchWhatsApp || '',
          pitchEmail: parsed.pitchEmail || '',
          auditSummary: Array.isArray(parsed.auditSummary) ? parsed.auditSummary : [],
        });
      } catch (err) {
        res.status(500).json({
          error:
            err instanceof Error
              ? `Erro ao gerar prévia com IA: ${err.message}`
              : 'Erro interno ao gerar prévia.',
        });
      }
    }
  );

  // Prospects & History (Authenticated)
  app.get(
    '/api/prospects',
    requireAuthToken,
    requireAuthorized,
    (_req: AuthedRequest, res: Response) => {
      let changed = false;
      for (const p of store.prospects) {
        const before = p.status;
        syncPreviewStatus(p);
        if (p.status !== before) changed = true;
      }
      if (changed) saveStore();

      res.json({
        prospects: [...store.prospects].sort((a, b) => b.createdAt - a.createdAt),
        history: [...store.history].sort((a, b) => b.timestamp - a.timestamp),
      });
    }
  );

  app.post(
    '/api/prospects',
    requireAuthToken,
    requireAuthorized,
    (req: AuthedRequest, res: Response) => {
      const body = req.body as Partial<ProspectPreview>;
      const businessName = String(body.businessName ?? '').trim();
      const htmlContent = String(body.htmlContent ?? '').trim();

      if (!businessName || !htmlContent) {
        res.status(400).json({ error: 'Dados da prévia incompletos.' });
        return;
      }

      const durationMinutes = Math.max(1, Math.min(43200, Number(body.durationMinutes) || 1440));
      const now = Date.now();
      const token = body.token && /^[a-zA-Z0-9_-]{6,32}$/.test(body.token)
        ? body.token
        : crypto.randomBytes(6).toString('hex');
      const id = body.id || `pros_${crypto.randomBytes(6).toString('hex')}`;

      const prospect: ProspectPreview = {
        id,
        token,
        businessName,
        niche: String(body.niche ?? '').trim(),
        city: String(body.city ?? '').trim(),
        phone: String(body.phone ?? '').trim(),
        currentWebsite: String(body.currentWebsite ?? '').trim(),
        objective: String(body.objective ?? '').trim(),
        styleTone: String(body.styleTone ?? 'Corporativo Moderno').trim(),
        htmlContent,
        pitchWhatsApp: String(body.pitchWhatsApp ?? ''),
        pitchEmail: String(body.pitchEmail ?? ''),
        auditSummary: Array.isArray(body.auditSummary) ? body.auditSummary : [],
        status: 'gerado',
        createdByEmail: req.authUser!.email,
        createdByName: req.authUser!.name,
        createdAt: now,
        durationMinutes,
        expiresAt: now + durationMinutes * 60 * 1000,
        revoked: false,
        viewCount: 0,
      };

      store.prospects.unshift(prospect);
      const event = appendHistoryEvent({
        prospectId: prospect.id,
        token: prospect.token,
        businessName: prospect.businessName,
        type: 'preview_created',
        description: `Prévia gerada com temporizador de ${durationMinutes} min.`,
        actorEmail: req.authUser!.email,
      });

      res.status(201).json({ prospect, event });
    }
  );

  app.post(
    '/api/prospects/events',
    requireAuthToken,
    requireAuthorized,
    (req: AuthedRequest, res: Response) => {
      const { prospectId, token, businessName, type, description, status } = req.body ?? {};
      if (!prospectId || !type || !description) {
        res.status(400).json({ error: 'Dados do evento inválidos.' });
        return;
      }

      const target = store.prospects.find((p) => p.id === prospectId || p.token === token);
      if (target && status) {
        target.status = status;
        saveStore();
      }

      const event = appendHistoryEvent({
        prospectId: String(prospectId),
        token: String(token || target?.token || ''),
        businessName: String(businessName || target?.businessName || 'Lead'),
        type,
        description: String(description),
        actorEmail: req.authUser!.email,
      });

      res.json({ event });
    }
  );

  app.patch(
    '/api/previews/:token/timer',
    requireAuthToken,
    requireAuthorized,
    (req: AuthedRequest, res: Response) => {
      const token = String(req.params.token);
      const addMinutes = Number(req.body?.addMinutes);
      if (!Number.isFinite(addMinutes) || addMinutes < 1 || addMinutes > 43200) {
        res.status(400).json({ error: 'Informe um tempo válido em minutos (1 a 43200).' });
        return;
      }

      const prospect = store.prospects.find((p) => p.token === token);
      if (!prospect) {
        res.status(404).json({ error: 'Prévia não encontrada.' });
        return;
      }

      const base = Math.max(Date.now(), prospect.expiresAt);
      prospect.expiresAt = base + addMinutes * 60 * 1000;
      prospect.revoked = false;
      if (prospect.status === 'expirado') {
        prospect.status = prospect.viewCount > 0 ? 'visualizado' : 'enviado';
      }
      saveStore();

      const event = appendHistoryEvent({
        prospectId: prospect.id,
        token: prospect.token,
        businessName: prospect.businessName,
        type: 'timer_extended',
        description: `Temporizador estendido em +${addMinutes} min.`,
        actorEmail: req.authUser!.email,
      });

      res.json({ prospect, event });
    }
  );

  app.post(
    '/api/previews/:token/revoke',
    requireAuthToken,
    requireAuthorized,
    (req: AuthedRequest, res: Response) => {
      const token = String(req.params.token);
      const prospect = store.prospects.find((p) => p.token === token);
      if (!prospect) {
        res.status(404).json({ error: 'Prévia não encontrada.' });
        return;
      }

      prospect.revoked = true;
      prospect.expiresAt = Math.min(prospect.expiresAt, Date.now());
      if (prospect.status !== 'aprovado') {
        prospect.status = 'expirado';
      }
      saveStore();

      const event = appendHistoryEvent({
        prospectId: prospect.id,
        token: prospect.token,
        businessName: prospect.businessName,
        type: 'preview_revoked',
        description: 'Prévia encerrada manualmente antes do término do temporizador.',
        actorEmail: req.authUser!.email,
      });

      res.json({ prospect, event });
    }
  );

  // PUBLIC CLIENT PREVIEW ENDPOINTS (No login required; server-enforced timer)
  app.get('/api/public/preview/:token', (req: Request, res: Response) => {
    const token = String(req.params.token);
    const prospect = store.prospects.find((p) => p.token === token);

    if (!prospect) {
      res.status(404).json({
        found: false,
        error: 'Link de prévia não encontrado ou inválido.',
      });
      return;
    }

    const now = Date.now();
    const expired = Boolean(prospect.revoked) || now >= prospect.expiresAt;

    if (expired) {
      syncPreviewStatus(prospect);
      saveStore();
      res.status(410).json({
        found: true,
        expired: true,
        businessName: prospect.businessName,
        niche: prospect.niche,
        city: prospect.city,
        expiresAt: prospect.expiresAt,
        serverNow: now,
        status: prospect.status,
      });
      return;
    }

    // Track view without flooding history on immediate refresh (30s cooldown)
    const shouldLogView = !prospect.lastViewedAt || now - prospect.lastViewedAt > 30_000;
    prospect.viewCount = (prospect.viewCount || 0) + (shouldLogView ? 1 : 0);
    prospect.lastViewedAt = now;
    if (prospect.status === 'gerado' || prospect.status === 'enviado') {
      prospect.status = 'visualizado';
    }
    saveStore();

    if (shouldLogView) {
      appendHistoryEvent({
        prospectId: prospect.id,
        token: prospect.token,
        businessName: prospect.businessName,
        type: 'client_viewed',
        description: `Cliente abriu o link da prévia (${prospect.viewCount}ª visualização).`,
        actorEmail: 'cliente-externo',
      });
    }

    res.json({
      found: true,
      expired: false,
      token: prospect.token,
      businessName: prospect.businessName,
      niche: prospect.niche,
      city: prospect.city,
      phone: prospect.phone,
      htmlContent: prospect.htmlContent,
      expiresAt: prospect.expiresAt,
      serverNow: now,
      viewCount: prospect.viewCount,
      status: prospect.status,
      clientApprovedAt: prospect.clientApprovedAt,
    });
  });

  // Raw HTML endpoint for direct embedding or standalone link (/api/public/preview/:token/html)
  app.get('/api/public/preview/:token/html', (req: Request, res: Response) => {
    const token = String(req.params.token);
    const prospect = store.prospects.find((p) => p.token === token);
    if (!prospect) {
      res.status(404).type('html').send('<h1>Prévia não encontrada</h1>');
      return;
    }
    const now = Date.now();
    if (prospect.revoked || now >= prospect.expiresAt) {
      res
        .status(410)
        .type('html')
        .send(
          `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Prévia Expirada</title></head><body style="font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;background:#f8fafc;color:#0f172a;margin:0"><div style="text-align:center;max-width:440px;padding:32px;background:#fff;border:1px solid #e2e8f0;border-radius:12px"><h2>Prévia expirada</h2><p style="color:#475569">O tempo de exibição da prévia para <strong>${escapeHtml(prospect.businessName)}</strong> foi encerrado.</p></div></body></html>`
        );
      return;
    }
    res.setHeader(
      'Content-Security-Policy',
      "sandbox allow-scripts allow-popups; default-src 'self' 'unsafe-inline' https://cdn.tailwindcss.com https://fonts.googleapis.com https://fonts.gstatic.com data:;"
    );
    res.type('html').send(prospect.htmlContent);
  });

  app.post('/api/public/preview/:token/action', (req: Request, res: Response) => {
    const token = String(req.params.token);
    const action = String(req.body?.action ?? '');
    const feedback = String(req.body?.feedback ?? '').trim().slice(0, 500);
    const prospect = store.prospects.find((p) => p.token === token);

    if (!prospect) {
      res.status(404).json({ error: 'Prévia não encontrada.' });
      return;
    }

    if (action === 'approve') {
      if (prospect.revoked || Date.now() >= prospect.expiresAt) {
        res.status(410).json({ error: 'Esta prévia já expirou.' });
        return;
      }
      prospect.status = 'aprovado';
      prospect.clientApprovedAt = Date.now();
      if (feedback) prospect.clientFeedback = feedback;
      saveStore();

      appendHistoryEvent({
        prospectId: prospect.id,
        token: prospect.token,
        businessName: prospect.businessName,
        type: 'client_approved',
        description: feedback
          ? `Cliente aprovou a prévia com observação: "${feedback}"`
          : 'Cliente clicou em Aprovar Projeto na prévia.',
        actorEmail: 'cliente-externo',
      });

      res.json({ ok: true, status: prospect.status });
      return;
    }

    if (action === 'request_renewal') {
      appendHistoryEvent({
        prospectId: prospect.id,
        token: prospect.token,
        businessName: prospect.businessName,
        type: 'renewal_requested',
        description: feedback
          ? `Cliente solicitou reativação da prévia: "${feedback}"`
          : 'Cliente solicitou reativação do link expirado.',
        actorEmail: 'cliente-externo',
      });
      res.json({ ok: true });
      return;
    }

    res.status(400).json({ error: 'Ação inválida.' });
  });

  // Safe SearchApi.io proxy fallback (hardcoded host, zero SSRF, does not persist user key)
  app.get('/api/searchapi/search', async (req: Request, res: Response) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Chave SearchApi.io ausente no cabeçalho.' });
      return;
    }

    const allowedParams = ['engine', 'place_id', 'data_id', 'q', 'll', 'hl', 'gl'];
    const params = new URLSearchParams();
    for (const key of allowedParams) {
      const val = req.query[key];
      if (typeof val === 'string' && val.trim()) {
        params.set(key, val.trim());
      }
    }

    try {
      const upstream = await fetch(
        `https://www.searchapi.io/api/v1/search?${params.toString()}`,
        {
          method: 'GET',
          headers: {
            Authorization: authHeader,
            Accept: 'application/json',
          },
        }
      );
      const body = await upstream.text();
      res.status(upstream.status).type('application/json').send(body);
    } catch {
      res.status(502).json({ error: 'Falha ao consultar SearchApi.io.' });
    }
  });

  // Safe short Google Maps URL expander (strictly allowlisted shortener hosts)
  app.get('/api/maps/expand-short-url', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url.trim() : '';
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      res.status(400).json({ error: 'URL inválida.' });
      return;
    }

    const allowedShortHosts = ['maps.app.goo.gl', 'goo.gl', 'g.page'];
    if (
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
      !allowedShortHosts.includes(parsed.hostname.toLowerCase())
    ) {
      res.status(400).json({ error: 'Apenas links encurtados do Google Maps são aceitos.' });
      return;
    }

    try {
      const resp = await fetch(parsed.toString(), {
        method: 'GET',
        redirect: 'manual',
      });
      const location = resp.headers.get('location');
      if (location) {
        const dest = new URL(location, parsed.toString());
        if (/^(www\.|maps\.)?google\.[a-z.]{2,6}$/i.test(dest.hostname)) {
          res.json({ expandedUrl: dest.toString() });
          return;
        }
      }
      res.json({ expandedUrl: null });
    } catch {
      res.json({ expandedUrl: null });
    }
  });

  // Safe OpenRouter proxy (hardcoded endpoints; key is forwarded but never persisted)
  for (const route of ['/chat/completions', '/images'] as const) {
    app.post(`/api/openrouter${route}`, async (req: Request, res: Response) => {
      const rawAuth = req.headers.authorization || '';
      const body =
        req.body && typeof req.body === 'object' && !Array.isArray(req.body)
          ? { ...req.body }
          : {};
      const bodyKey = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
      delete body.apiKey;
      const token = bodyKey || rawAuth.replace(/^Bearer\s+/i, '').trim();
      if (!token) {
        res.status(401).json({
          error: { message: 'Chave OpenRouter ausente. Configure-a em Chaves API.', code: 401 },
        });
        return;
      }

      const forwardHeaders: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'X-OpenRouter-Title':
          typeof req.headers['x-openrouter-title'] === 'string'
            ? req.headers['x-openrouter-title']
            : 'SiteProspec AI',
      };
      if (typeof req.headers['http-referer'] === 'string' && req.headers['http-referer']) {
        forwardHeaders['HTTP-Referer'] = req.headers['http-referer'];
      }

      try {
        const upstream = await fetch(`https://openrouter.ai/api/v1${route}`, {
          method: 'POST',
          headers: forwardHeaders,
          body: JSON.stringify(body),
        });
        const text = await upstream.text();
        res.status(upstream.status).type('application/json').send(text);
      } catch {
        res.status(502).json({
          error: { message: 'Falha ao conectar com a OpenRouter.', code: 502 },
        });
      }
    });
  }

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`SiteProspec server running on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
