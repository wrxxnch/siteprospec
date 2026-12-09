import type { AIProvider, ApiConfigState, SiteTemplate } from '../types/siteprospec';

export const STORAGE_KEYS = {
  AI_PROVIDER: 'SITEPROSPEC_AI_PROVIDER',
  GEMINI_API_KEY: 'SITEPROSPEC_GEMINI_API_KEY',
  OPENROUTER_API_KEY: 'SITEPROSPEC_OPENROUTER_API_KEY',
  OPENROUTER_TEXT_MODEL: 'SITEPROSPEC_OPENROUTER_TEXT_MODEL',
  OPENROUTER_IMAGE_MODEL: 'SITEPROSPEC_OPENROUTER_IMAGE_MODEL',
  MANUS_API_KEY: 'SITEPROSPEC_MANUS_API_KEY',
  SEARCHAPI_KEY: 'SITEPROSPEC_SEARCHAPI_KEY',
  CUSTOM_TEMPLATES: 'SITEPROSPEC_CUSTOM_TEMPLATES',
  TEMPLATE_OVERRIDES: 'SITEPROSPEC_TEMPLATE_OVERRIDES',
  THEME: 'SITEPROSPEC_THEME',
} as const;

export type ThemeMode = 'light' | 'dark';

export function loadTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  const saved = localStorage.getItem(STORAGE_KEYS.THEME);
  if (saved === 'dark' || saved === 'light') return saved;
  if (
    window.matchMedia &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  ) {
    return 'dark';
  }
  return 'light';
}

export function applyTheme(theme: ThemeMode): void {
  if (typeof document === 'undefined') return;
  document.documentElement.classList.toggle('dark', theme === 'dark');
  try {
    localStorage.setItem(STORAGE_KEYS.THEME, theme);
  } catch {
    // ignore storage quota errors
  }
}

export const DEFAULT_OPENROUTER_TEXT_MODEL = 'openai/gpt-4o-mini';
export const DEFAULT_OPENROUTER_IMAGE_MODEL = 'bytedance-seed/seedream-4.5';

export const DEFAULT_TEMPLATES: SiteTemplate[] = [
  {
    id: 'tpl-moderno',
    name: 'Moderno',
    description:
      'Visual contemporâneo com hierarquia objetiva, cartões limpos e foco direto em conversão.',
    layout: 'moderno',
    colors: {
      primary: '#1D4ED8',
      secondary: '#0F172A',
      tertiary: '#EFF6FF',
    },
    prompt:
      'Comunicação direta, confiante e atual, destacando diferenciais práticos e chamada clara para contato.',
    isCustom: false,
  },
  {
    id: 'tpl-elegante',
    name: 'Elegante',
    description:
      'Estética refinada com contrastes sofisticados, ideal para clínicas, gastronomia e serviços premium.',
    layout: 'elegante',
    colors: {
      primary: '#92400E',
      secondary: '#1C1917',
      tertiary: '#FEF3C7',
    },
    prompt:
      'Tom acolhedor e sofisticado, valorizando experiência, qualidade dos detalhes e atendimento exclusivo.',
    isCustom: false,
  },
  {
    id: 'tpl-minimalista',
    name: 'Minimalista',
    description:
      'Espaços amplos, tipografia limpa e foco absoluto no conteúdo essencial do estabelecimento.',
    layout: 'minimalista',
    colors: {
      primary: '#18181B',
      secondary: '#52525B',
      tertiary: '#F4F4F5',
    },
    prompt:
      'Linguagem enxuta, clara e sem exageros, priorizando objetividade e facilidade de leitura.',
    isCustom: false,
  },
  {
    id: 'tpl-glassmorfismo',
    name: 'Glassmorfismo',
    description:
      'Cartões translúcidos com desfoque de fundo e gradientes suaves sobre uma base luminosa.',
    layout: 'glassmorfismo',
    colors: {
      primary: '#0284C7',
      secondary: '#0F172A',
      tertiary: '#E0F2FE',
    },
    prompt:
      'Tom inovador, leve e envolvente, destacando modernidade e agilidade no atendimento.',
    isCustom: false,
  },
  {
    id: 'tpl-bento',
    name: 'Bento grid',
    description:
      'Organização modular em blocos geométricos equilibrados para apresentar serviços e diferenciais.',
    layout: 'bento',
    colors: {
      primary: '#047857',
      secondary: '#064E3B',
      tertiary: '#ECFDF5',
    },
    prompt:
      'Estrutura escaneável por tópicos, destacando benefícios claros, provas reais e praticidade.',
    isCustom: false,
  },
  {
    id: 'tpl-hero-dividido',
    name: 'Hero dividido',
    description:
      'Abertura em duas colunas com texto à esquerda e fotografia principal à direita, adaptável ao celular.',
    layout: 'hero_dividido',
    colors: {
      primary: '#B91C1C',
      secondary: '#1E293B',
      tertiary: '#FEF2F2',
    },
    prompt:
      'Apresentação visual forte logo no topo, conectando a proposta de valor à imagem do local.',
    isCustom: false,
  },
];

export function sanitizeApiKey(raw: string | null | undefined): string {
  if (!raw) return '';
  return raw
    .replace(/[\u200B-\u200D\uFEFF\r\n]/g, '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/^Bearer\s+/i, '')
    .trim();
}

export function loadApiConfig(): ApiConfigState {
  if (typeof window === 'undefined') {
    return {
      provider: 'gemini',
      geminiKey: '',
      openrouterKey: '',
      openrouterTextModel: DEFAULT_OPENROUTER_TEXT_MODEL,
      openrouterImageModel: DEFAULT_OPENROUTER_IMAGE_MODEL,
      manusKey: '',
      searchApiKey: '',
    };
  }

  const rawProvider = localStorage.getItem(STORAGE_KEYS.AI_PROVIDER);
  const provider: AIProvider =
    rawProvider === 'openrouter'
      ? 'openrouter'
      : rawProvider === 'manus'
        ? 'manus'
        : 'gemini';

  return {
    provider,
    geminiKey: sanitizeApiKey(localStorage.getItem(STORAGE_KEYS.GEMINI_API_KEY)),
    openrouterKey: sanitizeApiKey(localStorage.getItem(STORAGE_KEYS.OPENROUTER_API_KEY)),
    openrouterTextModel:
      localStorage.getItem(STORAGE_KEYS.OPENROUTER_TEXT_MODEL)?.trim() ||
      DEFAULT_OPENROUTER_TEXT_MODEL,
    openrouterImageModel:
      localStorage.getItem(STORAGE_KEYS.OPENROUTER_IMAGE_MODEL)?.trim() ||
      DEFAULT_OPENROUTER_IMAGE_MODEL,
    manusKey: sanitizeApiKey(localStorage.getItem(STORAGE_KEYS.MANUS_API_KEY)),
    searchApiKey: sanitizeApiKey(localStorage.getItem(STORAGE_KEYS.SEARCHAPI_KEY)),
  };
}

export function saveMapsApiKey(searchApiKey: string): string {
  const cleaned = sanitizeApiKey(searchApiKey);
  if (cleaned) {
    localStorage.setItem(STORAGE_KEYS.SEARCHAPI_KEY, cleaned);
  }
  return cleaned;
}

export function clearMapsApiKey(): void {
  localStorage.removeItem(STORAGE_KEYS.SEARCHAPI_KEY);
}

export function saveAiSettings(params: {
  provider: AIProvider;
  geminiKey?: string;
  openrouterKey?: string;
  openrouterTextModel?: string;
  openrouterImageModel?: string;
  manusKey?: string;
}): void {
  localStorage.setItem(STORAGE_KEYS.AI_PROVIDER, params.provider);

  if (params.geminiKey !== undefined) {
    const cleanedGemini = sanitizeApiKey(params.geminiKey);
    if (cleanedGemini) {
      localStorage.setItem(STORAGE_KEYS.GEMINI_API_KEY, cleanedGemini);
    }
  }
  if (params.openrouterKey !== undefined) {
    const cleanedOr = sanitizeApiKey(params.openrouterKey);
    if (cleanedOr) {
      localStorage.setItem(STORAGE_KEYS.OPENROUTER_API_KEY, cleanedOr);
    }
  }
  if (params.manusKey !== undefined) {
    const cleanedManus = sanitizeApiKey(params.manusKey);
    if (cleanedManus) {
      localStorage.setItem(STORAGE_KEYS.MANUS_API_KEY, cleanedManus);
    }
  }
  if (params.openrouterTextModel !== undefined) {
    localStorage.setItem(
      STORAGE_KEYS.OPENROUTER_TEXT_MODEL,
      params.openrouterTextModel.trim() || DEFAULT_OPENROUTER_TEXT_MODEL
    );
  }
  if (params.openrouterImageModel !== undefined) {
    localStorage.setItem(
      STORAGE_KEYS.OPENROUTER_IMAGE_MODEL,
      params.openrouterImageModel.trim() || DEFAULT_OPENROUTER_IMAGE_MODEL
    );
  }
}

export function getDefaultApiConfig(): ApiConfigState {
  return {
    provider: 'gemini',
    geminiKey: '',
    openrouterKey: '',
    openrouterTextModel: DEFAULT_OPENROUTER_TEXT_MODEL,
    openrouterImageModel: DEFAULT_OPENROUTER_IMAGE_MODEL,
    manusKey: '',
    searchApiKey: '',
  };
}

export function applyFullApiConfigToLocal(config: ApiConfigState): ApiConfigState {
  const sanitized: ApiConfigState = {
    provider:
      config.provider === 'openrouter'
        ? 'openrouter'
        : config.provider === 'manus'
          ? 'manus'
          : 'gemini',
    geminiKey: sanitizeApiKey(config.geminiKey),
    openrouterKey: sanitizeApiKey(config.openrouterKey),
    openrouterTextModel:
      config.openrouterTextModel?.trim() || DEFAULT_OPENROUTER_TEXT_MODEL,
    openrouterImageModel:
      config.openrouterImageModel?.trim() || DEFAULT_OPENROUTER_IMAGE_MODEL,
    manusKey: sanitizeApiKey(config.manusKey),
    searchApiKey: sanitizeApiKey(config.searchApiKey),
  };

  if (typeof window !== 'undefined') {
    localStorage.setItem(STORAGE_KEYS.AI_PROVIDER, sanitized.provider);
    if (sanitized.geminiKey) {
      localStorage.setItem(STORAGE_KEYS.GEMINI_API_KEY, sanitized.geminiKey);
    } else {
      localStorage.removeItem(STORAGE_KEYS.GEMINI_API_KEY);
    }
    if (sanitized.openrouterKey) {
      localStorage.setItem(STORAGE_KEYS.OPENROUTER_API_KEY, sanitized.openrouterKey);
    } else {
      localStorage.removeItem(STORAGE_KEYS.OPENROUTER_API_KEY);
    }
    if (sanitized.manusKey) {
      localStorage.setItem(STORAGE_KEYS.MANUS_API_KEY, sanitized.manusKey);
    } else {
      localStorage.removeItem(STORAGE_KEYS.MANUS_API_KEY);
    }
    if (sanitized.searchApiKey) {
      localStorage.setItem(STORAGE_KEYS.SEARCHAPI_KEY, sanitized.searchApiKey);
    } else {
      localStorage.removeItem(STORAGE_KEYS.SEARCHAPI_KEY);
    }
    localStorage.setItem(
      STORAGE_KEYS.OPENROUTER_TEXT_MODEL,
      sanitized.openrouterTextModel
    );
    localStorage.setItem(
      STORAGE_KEYS.OPENROUTER_IMAGE_MODEL,
      sanitized.openrouterImageModel
    );
  }

  return sanitized;
}

export function clearAllLocalApiKeys(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(STORAGE_KEYS.GEMINI_API_KEY);
  localStorage.removeItem(STORAGE_KEYS.OPENROUTER_API_KEY);
  localStorage.removeItem(STORAGE_KEYS.MANUS_API_KEY);
  localStorage.removeItem(STORAGE_KEYS.SEARCHAPI_KEY);
}

export function clearAiKey(provider: AIProvider): void {
  if (provider === 'gemini') {
    localStorage.removeItem(STORAGE_KEYS.GEMINI_API_KEY);
  } else if (provider === 'openrouter') {
    localStorage.removeItem(STORAGE_KEYS.OPENROUTER_API_KEY);
  } else {
    localStorage.removeItem(STORAGE_KEYS.MANUS_API_KEY);
  }
}

export function loadCustomTemplates(): SiteTemplate[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.CUSTOM_TEMPLATES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SiteTemplate =>
        Boolean(item && typeof item.id === 'string' && typeof item.name === 'string')
    );
  } catch {
    return [];
  }
}

export function saveCustomTemplates(templates: SiteTemplate[]): void {
  localStorage.setItem(STORAGE_KEYS.CUSTOM_TEMPLATES, JSON.stringify(templates));
}

export function loadTemplateOverrides(): Record<
  string,
  Omit<SiteTemplate, 'id' | 'isCustom' | 'createdAt'>
> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.TEMPLATE_OVERRIDES);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<
      string,
      Omit<SiteTemplate, 'id' | 'isCustom' | 'createdAt'>
    >;
  } catch {
    return {};
  }
}

export function saveTemplateOverrides(
  overrides: Record<string, Omit<SiteTemplate, 'id' | 'isCustom' | 'createdAt'>>
): void {
  localStorage.setItem(STORAGE_KEYS.TEMPLATE_OVERRIDES, JSON.stringify(overrides));
}
