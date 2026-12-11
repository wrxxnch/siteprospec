export type AIProvider = 'gemini' | 'openrouter' | 'manus';

export interface ApiConfigState {
  provider: AIProvider;
  geminiKey: string;
  openrouterKey: string;
  openrouterTextModel: string;
  openrouterImageModel: string;
  manusKey: string;
  searchApiKey: string;
}

export type LayoutId =
  | 'moderno'
  | 'elegante'
  | 'minimalista'
  | 'glassmorfismo'
  | 'bento'
  | 'hero_dividido';

export interface PaletteColors {
  primary: string;
  secondary: string;
  tertiary: string;
}

export interface SiteTemplate {
  id: string;
  name: string;
  description: string;
  layout: LayoutId;
  colors: PaletteColors;
  prompt: string;
  htmlTemplate?: string;
  isCustom: boolean;
  createdAt?: number;
}

export interface HtmlTemplateExample {
  id: string;
  name: string;
  description: string;
  html: string;
  updatedAt?: number;
}

export interface MapsReviewItem {
  author: string;
  rating?: number;
  text: string;
  date?: string;
}

export interface MapsPlaceData {
  placeId?: string;
  dataId?: string;
  mapsUrl: string;
  name: string;
  category?: string;
  description?: string;
  address?: string;
  phone?: string;
  instagram?: string;
  website?: string;
  country?: string;
  latitude?: number;
  longitude?: number;
  rating?: number;
  reviewsCount?: number;
  hours?: string;
  photos: string[];
  videos?: string[];
  suggestedFaviconLogo?: string;
  reviews: MapsReviewItem[];
  photoFetchError?: string;
}

export interface LandingFeatureItem {
  title: string;
  description: string;
  iconName: string;
}

export interface LandingPageContent {
  hero: {
    title: string;
    subtitle: string;
    ctaText: string;
  };
  features: [LandingFeatureItem, LandingFeatureItem, LandingFeatureItem];
  about: {
    title: string;
    text: string;
  };
  footer: {
    copyright: string;
  };
}

export type CreationMode = 'basico' | 'definitivo';

export interface LogoConfig {
  url: string | null;
  source: 'favicon' | 'url' | 'upload' | 'none';
}

export interface GeneratedSiteProposal {
  place: MapsPlaceData;
  content: LandingPageContent;
  layout: LayoutId;
  colors: PaletteColors;
  logo: LogoConfig;
  gallery: string[];
  videos?: string[];
  mode: CreationMode;
  firebaseSnippet: string;
  templateId: string;
  htmlTemplate?: string;
}
