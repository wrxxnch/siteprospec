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

const OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';

async function postOpenRouter(
  endpoint: '/chat/completions' | '/images',
  providedKey: string,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const cleanKey = sanitizeApiKey(providedKey || loadApiConfig().openrouterKey);
  if (!cleanKey) {
    throw new Error('Chave da API OpenRouter não configurada.');
  }

  const headers = new Headers();
  headers.set('Content-Type', 'application/json');
  headers.set('Authorization', `Bearer ${cleanKey}`);
  headers.set('X-OpenRouter-Title', 'SiteProspec AI');
  if (typeof window !== 'undefined' && window.location.origin) {
    headers.set('HTTP-Referer', window.location.origin);
  }

  const body = JSON.stringify(payload);
  let res: Response | null = null;
  let data: Record<string, unknown> = {};

  try {
    res = await fetch(`${OPENROUTER_BASE_URL}${endpoint}`, {
      method: 'POST',
      headers,
      body,
    });
    data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  } catch {
    res = null;
  }

  const errObj =
    data.error && typeof data.error === 'object'
      ? (data.error as Record<string, unknown>)
      : null;
  const errMsg = typeof errObj?.message === 'string' ? errObj.message.toLowerCase() : '';
  const authHeaderWasStripped =
    res !== null &&
    res.status === 401 &&
    (errMsg.includes('missing authentication header') ||
      errMsg.includes('no cookie auth credentials') ||
      errMsg.includes('no api key in the authorization header'));

  // Retry via same-origin server fallback if CORS or browser/extension stripped Authorization header
  if (!res || authHeaderWasStripped) {
    try {
      const proxyRes = await fetch(`/api/openrouter${endpoint}`, {
        method: 'POST',
        headers,
        body,
      });
      const proxyData = (await proxyRes.json().catch(() => ({}))) as Record<
        string,
        unknown
      >;
      return {
        ok: proxyRes.ok,
        status: proxyRes.status,
        data: proxyData,
      };
    } catch {
      if (!res) {
        throw new Error(
          'Falha de conexão com a API OpenRouter. Verifique sua rede e tente novamente.'
        );
      }
    }
  }

  return {
    ok: res.ok,
    status: res.status,
    data,
  };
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
  return JSON.parse(cleaned);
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
