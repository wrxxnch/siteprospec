import { GoogleGenAI, Type } from '@google/genai';
import type {
  ApiConfigState,
  LandingPageContent,
  MapsPlaceData,
  SiteTemplate,
} from '../types/siteprospec';
import {
  DEFAULT_OPENROUTER_IMAGE_MODEL,
  DEFAULT_OPENROUTER_TEXT_MODEL,
  loadApiConfig,
  sanitizeApiKey,
} from './storage';

async function postOpenRouter(
  endpoint: '/chat/completions' | '/images',
  providedKey: string,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const cleanKey = sanitizeApiKey(providedKey || loadApiConfig().openrouterKey);
  if (!cleanKey) {
    throw new Error('Chave da API OpenRouter não configurada.');
  }

  try {
    // Use the same-origin proxy when available so browser/network layers
    // cannot strip the OpenRouter Authorization header before reaching upstream.
    try {
      const proxyRes = await fetch(`/api/openrouter${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, apiKey: cleanKey }),
      });
      const contentType = proxyRes.headers.get('content-type') || '';
      if (proxyRes.status !== 404 && contentType.includes('application/json')) {
        const data = (await proxyRes.json().catch(() => ({}))) as Record<string, unknown>;
        return { ok: proxyRes.ok, status: proxyRes.status, data };
      }
    } catch {
      // Fall back to direct OpenRouter request if proxy route is unreachable
    }

    // Static hosts may not run the API proxy; call OpenRouter directly.
    const headers = new Headers({
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cleanKey}`,
      'X-OpenRouter-Title': 'SiteProspec AI',
    });
    if (typeof window !== 'undefined' && window.location.origin) {
      headers.set('HTTP-Referer', window.location.origin);
    }
    const directRes = await fetch(`https://openrouter.ai/api/v1${endpoint}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    const data = (await directRes.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: directRes.ok, status: directRes.status, data };
  } catch {
    throw new Error(
      'Falha de conexão com a API OpenRouter. Verifique sua rede e tente novamente.'
    );
  }
}

interface ManusAttachment {
  path?: string;
  filename?: string;
  url?: string;
  mime_type?: string;
}

interface ManusMessageEvent {
  type?: string;
  agent_status?: string;
  content?: unknown;
  attachments?: ManusAttachment[];
  message?: { content?: unknown };
  structured_output_result?: { success?: boolean; value?: unknown };
}

function extractTextFromManusContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((block) => {
        if (typeof block === 'string') return block;
        if (block && typeof block === 'object') {
          const b = block as Record<string, unknown>;
          if (typeof b.text === 'string') return b.text;
          if (typeof b.content === 'string') return b.content;
        }
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  if (content && typeof content === 'object') {
    const obj = content as Record<string, unknown>;
    if (typeof obj.text === 'string') return obj.text;
  }
  return '';
}

async function runManusTask(
  providedKey: string,
  promptText: string,
  timeoutMs = 95_000
): Promise<{
  text: string;
  structuredValue?: unknown;
  attachments: ManusAttachment[];
}> {
  const cleanKey = sanitizeApiKey(providedKey || loadApiConfig().manusKey);
  if (!cleanKey) {
    throw new Error('Chave da API Manus AI não configurada.');
  }

  let createRes: Response;
  try {
    createRes = await fetch('/api/manus/task.create', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-manus-api-key': cleanKey,
      },
      body: JSON.stringify({
        apiKey: cleanKey,
        interactive_mode: false,
        message: {
          content: [
            {
              type: 'text',
              text: promptText,
              visibility: 'visible',
            },
          ],
        },
      }),
    });
  } catch {
    throw new Error('Falha de conexão com a Manus AI. Verifique sua rede e tente novamente.');
  }

  const createJson = (await createRes.json().catch(() => ({}))) as {
    ok?: boolean;
    task_id?: string;
    task?: { id?: string };
    error?: { message?: string };
    message?: string;
  };

  if (!createRes.ok || createJson.ok === false) {
    if (createRes.status === 401 || createRes.status === 403) {
      throw new Error(
        `Manus AI (${createRes.status}): Chave da API recusada (${
          createJson.error?.message || createJson.message || 'verifique sua chave em Chaves API'
        }).`
      );
    }
    throw new Error(
      `Manus AI (${createRes.status}): ${
        createJson.error?.message || createJson.message || 'Erro ao iniciar tarefa.'
      }`
    );
  }

  const taskId = createJson.task_id || createJson.task?.id;
  if (!taskId) {
    throw new Error('A Manus AI não retornou o identificador da tarefa.');
  }

  const deadline = Date.now() + timeoutMs;
  let lastEvents: ManusMessageEvent[] = [];

  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 1800));

    const [detailRes, msgRes] = await Promise.all([
      fetch(`/api/manus/task.detail?task_id=${encodeURIComponent(taskId)}`, {
        headers: { 'x-manus-api-key': cleanKey },
      }).catch(() => null),
      fetch(`/api/manus/task.listMessages?task_id=${encodeURIComponent(taskId)}&order=asc`, {
        headers: { 'x-manus-api-key': cleanKey },
      }).catch(() => null),
    ]);

    const detailJson = detailRes
      ? ((await detailRes.json().catch(() => ({}))) as {
          task?: { status?: string; error?: string };
          status?: string;
        })
      : {};

    const msgJson = msgRes
      ? ((await msgRes.json().catch(() => ({}))) as {
          data?: ManusMessageEvent[];
          events?: ManusMessageEvent[];
          messages?: ManusMessageEvent[];
        })
      : {};

    const events = msgJson.data || msgJson.events || msgJson.messages || [];
    if (events.length > 0) {
      lastEvents = events;
    }

    const statusFromEvents = [...events]
      .reverse()
      .find((e) => e.type === 'status_update' && e.agent_status)?.agent_status;
    const status = (
      detailJson.task?.status ||
      detailJson.status ||
      statusFromEvents ||
      'running'
    ).toLowerCase();

    const assistantMessages = lastEvents.filter(
      (e) => e.type === 'assistant_message' || (e.content && e.type !== 'user_message')
    );
    const structuredEvent = [...lastEvents]
      .reverse()
      .find((e) => e.type === 'structured_output_result' && e.structured_output_result?.value);

    if (status === 'error' || status === 'failed') {
      throw new Error(
        `Manus AI encerrou a tarefa com erro${
          detailJson.task?.error ? `: ${detailJson.task.error}` : '.'
        }`
      );
    }

    const hasResult =
      Boolean(structuredEvent) ||
      assistantMessages.some(
        (m) =>
          Boolean(extractTextFromManusContent(m.content || m.message?.content).trim()) ||
          Boolean(m.attachments?.length)
      );

    if (
      status === 'stopped' ||
      status === 'completed' ||
      status === 'done' ||
      (status === 'waiting' && hasResult)
    ) {
      const texts = assistantMessages
        .map((m) => extractTextFromManusContent(m.content || m.message?.content).trim())
        .filter(Boolean);
      const attachments = assistantMessages.flatMap((m) => m.attachments || []);
      return {
        text: texts[texts.length - 1] || '',
        structuredValue: structuredEvent?.structured_output_result?.value,
        attachments,
      };
    }
  }

  throw new Error(
    'A tarefa na Manus AI excedeu o tempo limite de resposta. Tente novamente.'
  );
}

const ALLOWED_LUCIDE_ICONS = [
  'Award',
  'BadgeCheck',
  'CalendarCheck',
  'Clock',
  'Compass',
  'HeartHandshake',
  'MapPin',
  'ShieldCheck',
  'Sparkles',
  'Star',
  'ThumbsUp',
  'TrendingUp',
  'Users',
  'Zap',
];

function buildLandingPrompt(place: MapsPlaceData, template: SiteTemplate): string {
  const facts: string[] = [
    `Nome do estabelecimento: ${place.name}`,
    place.category ? `Categoria: ${place.category}` : '',
    place.description ? `Descrição real: ${place.description}` : '',
    place.address ? `Endereço real: ${place.address}` : '',
    place.phone ? `Telefone real: ${place.phone}` : '',
    place.website ? `Website atual: ${place.website}` : '',
    place.rating !== undefined
      ? `Avaliação no Google Maps: ${place.rating} (${place.reviewsCount ?? 0} avaliações)`
      : '',
    place.hours ? `Horário informado: ${place.hours}` : '',
  ].filter(Boolean);

  return `Você é um copywriter sênior especialista em landing pages de conversão no Brasil.
Gere o conteúdo textual de uma proposta de landing page em Português do Brasil para o estabelecimento abaixo, seguindo rigorosamente o direcionamento do template selecionado.

DADOS REAIS DO ESTABELECIMENTO (não invente números, prêmios, endereços ou fatos que não constem aqui):
${facts.join('\n')}

TEMPLATE SELECIONADO:
- Nome: ${template.name}
- Layout: ${template.layout}
- Diretriz de estilo e tom (prompt do template): ${template.prompt}

REGRAS DE SAÍDA:
Retorne APENAS um objeto JSON válido com a estrutura exata:
{
  "hero": {
    "title": "Título principal forte e natural (máx. 80 caracteres)",
    "subtitle": "Subtítulo claro explicando o valor para o cliente local (máx. 180 caracteres)",
    "ctaText": "Texto curto para botão de ação (máx. 28 caracteres)"
  },
  "features": [
    {
      "title": "Título do recurso 1",
      "description": "Descrição objetiva baseada no segmento e diferenciais reais",
      "iconName": "Um destes nomes exatos: ${ALLOWED_LUCIDE_ICONS.join(', ')}"
    },
    {
      "title": "Título do recurso 2",
      "description": "Descrição objetiva",
      "iconName": "Um dos nomes da lista"
    },
    {
      "title": "Título do recurso 3",
      "description": "Descrição objetiva",
      "iconName": "Um dos nomes da lista"
    }
  ],
  "about": {
    "title": "Título da seção Sobre",
    "text": "Parágrafo envolvente e verossímil sobre o estabelecimento (2 a 4 frases, sem inventar datas de fundação ou dados fictícios)."
  },
  "footer": {
    "copyright": "© ${new Date().getFullYear()} ${place.name}. Todos os direitos reservados."
  }
}`;
}

function normalizeLandingJson(
  raw: unknown,
  place: MapsPlaceData
): LandingPageContent {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const heroObj = (obj.hero && typeof obj.hero === 'object'
    ? obj.hero
    : {}) as Record<string, unknown>;
  const aboutObj = (obj.about && typeof obj.about === 'object'
    ? obj.about
    : {}) as Record<string, unknown>;
  const footerObj = (obj.footer && typeof obj.footer === 'object'
    ? obj.footer
    : {}) as Record<string, unknown>;

  const rawFeatures = Array.isArray(obj.features) ? obj.features : [];
  const defaultFeatures = [
    {
      title: 'Atendimento especializado',
      description: `Equipe preparada para oferecer uma experiência ágil em ${place.category || 'seu atendimento'}.`,
      iconName: 'ShieldCheck',
    },
    {
      title: 'Localização acessível',
      description: place.address
        ? `Fácil acesso em ${place.address}.`
        : 'Estrutura organizada para receber clientes com conforto.',
      iconName: 'MapPin',
    },
    {
      title: 'Qualidade reconhecida',
      description:
        place.rating !== undefined
          ? `Avaliação ${place.rating} no Google Maps com foco em satisfação.`
          : 'Compromisso constante com excelência em cada serviço.',
      iconName: 'Award',
    },
  ];

  const features = [0, 1, 2].map((idx) => {
    const f = (rawFeatures[idx] && typeof rawFeatures[idx] === 'object'
      ? rawFeatures[idx]
      : {}) as Record<string, unknown>;
    const iconCandidate = typeof f.iconName === 'string' ? f.iconName.trim() : '';
    return {
      title:
        typeof f.title === 'string' && f.title.trim()
          ? f.title.trim()
          : defaultFeatures[idx].title,
      description:
        typeof f.description === 'string' && f.description.trim()
          ? f.description.trim()
          : defaultFeatures[idx].description,
      iconName: ALLOWED_LUCIDE_ICONS.includes(iconCandidate)
        ? iconCandidate
        : defaultFeatures[idx].iconName,
    };
  }) as LandingPageContent['features'];

  return {
    hero: {
      title:
        typeof heroObj.title === 'string' && heroObj.title.trim()
          ? heroObj.title.trim()
          : `${place.name} — Excelência em ${place.category || 'cada detalhe'}`,
      subtitle:
        typeof heroObj.subtitle === 'string' && heroObj.subtitle.trim()
          ? heroObj.subtitle.trim()
          : place.description ||
            `Conheça nossos serviços e agende seu atendimento com praticidade.`,
      ctaText:
        typeof heroObj.ctaText === 'string' && heroObj.ctaText.trim()
          ? heroObj.ctaText.trim()
          : 'Entrar em contato',
    },
    features,
    about: {
      title:
        typeof aboutObj.title === 'string' && aboutObj.title.trim()
          ? aboutObj.title.trim()
          : `Sobre ${place.name}`,
      text:
        typeof aboutObj.text === 'string' && aboutObj.text.trim()
          ? aboutObj.text.trim()
          : place.description ||
            `${place.name} oferece atendimento dedicado em ${place.category || 'sua região'}, priorizando qualidade, clareza e confiança para cada cliente.`,
    },
    footer: {
      copyright:
        typeof footerObj.copyright === 'string' && footerObj.copyright.trim()
          ? footerObj.copyright.trim()
          : `© ${new Date().getFullYear()} ${place.name}. Todos os direitos reservados.`,
    },
  };
}

function parseLooseJson(text: string): unknown {
  const cleaned = text
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      return JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
    }
    throw new Error('Formato JSON inválido.');
  }
}

export async function generateLandingContentWithAI(
  place: MapsPlaceData,
  template: SiteTemplate,
  config: ApiConfigState
): Promise<LandingPageContent> {
  const prompt = buildLandingPrompt(place, template);

  if (config.provider === 'gemini') {
    if (!config.geminiKey.trim()) {
      throw new Error('Chave da API Google Gemini não configurada.');
    }
    const ai = new GoogleGenAI({ apiKey: config.geminiKey.trim() });
    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              hero: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  subtitle: { type: Type.STRING },
                  ctaText: { type: Type.STRING },
                },
                required: ['title', 'subtitle', 'ctaText'],
              },
              features: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    description: { type: Type.STRING },
                    iconName: { type: Type.STRING },
                  },
                  required: ['title', 'description', 'iconName'],
                },
              },
              about: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  text: { type: Type.STRING },
                },
                required: ['title', 'text'],
              },
              footer: {
                type: Type.OBJECT,
                properties: {
                  copyright: { type: Type.STRING },
                },
                required: ['copyright'],
              },
            },
            required: ['hero', 'features', 'about', 'footer'],
          },
        },
      });

      const parsed = parseLooseJson(response.text || '{}');
      return normalizeLandingJson(parsed, place);
    } catch (err) {
      throw new Error(
        err instanceof Error
          ? `Erro no Google Gemini: ${err.message}`
          : 'Erro inesperado ao gerar conteúdo com Google Gemini.'
      );
    }
  }

  if (config.provider === 'manus') {
    const manusKey = sanitizeApiKey(config.manusKey || loadApiConfig().manusKey);
    if (!manusKey) {
      throw new Error('Chave da API Manus AI não configurada.');
    }

    const result = await runManusTask(
      manusKey,
      `${prompt}\n\nResponda diretamente sem navegar na web usando apenas os dados fornecidos acima. Retorne exclusivamente o JSON.`
    );

    if (result.structuredValue) {
      return normalizeLandingJson(result.structuredValue, place);
    }
    if (!result.text) {
      throw new Error('A Manus AI não retornou conteúdo de texto.');
    }
    try {
      const parsed = parseLooseJson(result.text);
      return normalizeLandingJson(parsed, place);
    } catch {
      throw new Error(
        'A Manus AI retornou um formato inválido. Tente gerar novamente.'
      );
    }
  }

  // OpenRouter provider
  const openrouterKey = sanitizeApiKey(
    config.openrouterKey || loadApiConfig().openrouterKey
  );
  if (!openrouterKey) {
    throw new Error('Chave da API OpenRouter não configurada.');
  }

  const textModel =
    config.openrouterTextModel.trim() || DEFAULT_OPENROUTER_TEXT_MODEL;

  const { ok, status, data } = await postOpenRouter('/chat/completions', openrouterKey, {
    model: textModel,
    response_format: { type: 'json_object' },
    messages: [
      {
        role: 'system',
        content:
          'Você retorna exclusivamente JSON válido em Português do Brasil conforme o schema pedido.',
      },
      { role: 'user', content: prompt },
    ],
  });

  const typedData = data as {
    choices?: Array<{ message?: { content?: string } }>;
    error?: { message?: string };
  };

  if (!ok) {
    if (status === 401) {
      throw new Error(
        `OpenRouter (401): Chave da API recusada ou ausente (${
          typedData.error?.message || 'verifique sua chave sk-or-v1-... em Chaves API'
        }).`
      );
    }
    throw new Error(
      `OpenRouter (${status}): ${typedData.error?.message || 'Erro ao gerar texto.'}`
    );
  }

  const contentText = typedData.choices?.[0]?.message?.content;
  if (!contentText) {
    throw new Error('A OpenRouter não retornou conteúdo de texto.');
  }

  try {
    const parsed = parseLooseJson(contentText);
    return normalizeLandingJson(parsed, place);
  } catch {
    throw new Error(
      'O modelo da OpenRouter retornou um formato inválido. Tente novamente ou selecione outro modelo.'
    );
  }
}

export async function generateFallbackImagesWithAI(
  place: MapsPlaceData,
  template: SiteTemplate,
  config: ApiConfigState,
  count = 2
): Promise<string[]> {
  const basePrompt = `Fotografia editorial profissional em proporção 16:9 de um estabelecimento do segmento "${
    place.category || place.name
  }" chamado "${place.name}". Iluminação natural limpa, arquitetura contemporânea, sem textos sobrepostos, estilo alinhado a: ${template.prompt}`;

  if (config.provider === 'gemini') {
    const geminiKey = sanitizeApiKey(config.geminiKey || loadApiConfig().geminiKey);
    if (!geminiKey) {
      throw new Error('Chave do Google Gemini ausente para gerar imagens.');
    }
    const ai = new GoogleGenAI({ apiKey: geminiKey });
    const urls: string[] = [];

    for (let i = 0; i < count; i++) {
      const prompt =
        i === 0
          ? `${basePrompt} Vista ampla do ambiente principal.`
          : `${basePrompt} Detalhe acolhedor do atendimento e estrutura interna.`;

      const response = await ai.models.generateContent({
        model: 'gemini-3.1-flash-lite-image',
        contents: { parts: [{ text: prompt }] },
        config: {
          imageConfig: { aspectRatio: '16:9' },
        },
      });

      const parts = response.candidates?.[0]?.content?.parts ?? [];
      for (const part of parts) {
        if (part.thought) continue;
        if (part.inlineData?.data) {
          const mime = part.inlineData.mimeType || 'image/png';
          urls.push(`data:${mime};base64,${part.inlineData.data}`);
          break;
        }
      }
    }

    if (urls.length === 0) {
      throw new Error('O Google Gemini não retornou nenhuma imagem.');
    }
    return urls;
  }

  if (config.provider === 'manus') {
    const manusKey = sanitizeApiKey(config.manusKey || loadApiConfig().manusKey);
    if (!manusKey) {
      throw new Error('Chave da Manus AI ausente para gerar imagens.');
    }

    const result = await runManusTask(
      manusKey,
      `Gere ${count} imagens editoriais em proporção 16:9 para "${place.name}" (${
        place.category || 'estabelecimento local'
      }). Estilo: ${template.prompt}. Anexe os arquivos de imagem gerados na resposta.`
    );

    const attachmentUrls = result.attachments
      .map((a) => a.url)
      .filter((u): u is string => Boolean(u && /^https?:\/\//i.test(u)));
    const textMatches =
      result.text.match(/https?:\/\/[^\s)"'<>]+\.(?:png|jpe?g|webp|gif)(?:\?[^\s)"'<>]*)?/gi) ||
      [];
    const combined = Array.from(new Set([...attachmentUrls, ...textMatches])).slice(0, count);
    if (combined.length === 0) {
      throw new Error(
        'A Manus AI não retornou arquivos de imagem nesta execução. Você pode enviar fotos manualmente pelo editor.'
      );
    }
    return combined;
  }

  // OpenRouter image generation via POST https://openrouter.ai/api/v1/images
  const openrouterKey = sanitizeApiKey(
    config.openrouterKey || loadApiConfig().openrouterKey
  );
  if (!openrouterKey) {
    throw new Error('Chave da OpenRouter ausente para gerar imagens.');
  }

  const imageModel =
    config.openrouterImageModel.trim() || DEFAULT_OPENROUTER_IMAGE_MODEL;

  const urls: string[] = [];
  for (let i = 0; i < count; i++) {
    const prompt =
      i === 0
        ? `${basePrompt} Vista ampla do espaço principal.`
        : `${basePrompt} Detalhe de produtos, serviços ou recepção.`;

    const { ok, status, data } = await postOpenRouter('/images', openrouterKey, {
      model: imageModel,
      prompt,
      aspect_ratio: '16:9',
    });

    const typedData = data as {
      data?: Array<{ url?: string; b64_json?: string }>;
      images?: Array<string | { url?: string }>;
      error?: { message?: string };
    };

    if (!ok) {
      if (status === 401) {
        throw new Error(
          `OpenRouter Imagens (401): Chave da API recusada ou ausente (${
            typedData.error?.message || 'verifique sua chave sk-or-v1-... em Chaves API'
          }).`
        );
      }
      throw new Error(
        `OpenRouter Imagens (${status}): ${
          typedData.error?.message || 'Erro ao gerar imagem.'
        }`
      );
    }

    const firstData = typedData.data?.[0];
    if (firstData?.url) {
      urls.push(firstData.url);
    } else if (firstData?.b64_json) {
      urls.push(`data:image/png;base64,${firstData.b64_json}`);
    } else if (typedData.images?.[0]) {
      const img = typedData.images[0];
      if (typeof img === 'string') urls.push(img);
      else if (img.url) urls.push(img.url);
    }
  }

  if (urls.length === 0) {
    throw new Error('A OpenRouter não retornou URLs de imagem válidas.');
  }
  return urls;
}
