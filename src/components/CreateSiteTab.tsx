import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Loader2,
  MapPin,
  Palette,
  Phone,
  Share2,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { createPublicTimedPreview } from '../lib/firestoreStore';
import {
  generateFallbackImagesWithAI,
  generateLandingContentWithAI,
} from '../services/aiGenerator';
import {
  extractBrandColorsForPlace,
  type BrandColorExtractionResult,
} from '../services/brandColors';
import { buildStandaloneHtml } from '../services/htmlExporter';
import { renderCustomHtmlTemplate } from '../services/customHtmlTemplate';
import { parseGoogleMapsUrl } from '../services/mapsParser';
import { fetchGoogleMapsPlace } from '../services/searchApi';
import type { AuthSession, ProspectHistoryEvent, ProspectPreview } from '../types';
import type {
  ApiConfigState,
  CreationMode,
  GeneratedSiteProposal,
  LayoutId,
  LogoConfig,
  MapsPlaceData,
  PaletteColors,
  SiteTemplate,
} from '../types/siteprospec';
import { buildPreviewUrl } from '../utils/format';
import { EditableLandingPreview } from './EditableLandingPreview';
import { MediaEditorModal } from './MediaEditorModal';
import { LAYOUT_OPTIONS } from './TemplatesTab';

interface CreateSiteTabProps {
  apiConfig: ApiConfigState;
  selectedTemplate: SiteTemplate;
  selectedLayout: LayoutId;
  colors: PaletteColors;
  onChangeLayout: (layout: LayoutId) => void;
  onChangeColor: (key: keyof PaletteColors, value: string) => void;
  onRequireApiKey: (section: 'maps' | 'ai', message: string) => void;
  authSession: AuthSession | null;
  onPreviewPublished: (prospect: ProspectPreview, event: ProspectHistoryEvent) => void;
}

export function CreateSiteTab({
  apiConfig,
  selectedTemplate,
  selectedLayout,
  colors,
  onChangeLayout,
  onChangeColor,
  onRequireApiKey,
  authSession,
  onPreviewPublished,
}: CreateSiteTabProps) {
  const [mapsUrl, setMapsUrl] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [placeData, setPlaceData] = useState<MapsPlaceData | null>(null);
  const [detectingBrandColors, setDetectingBrandColors] = useState(false);
  const [brandColorsResult, setBrandColorsResult] =
    useState<BrandColorExtractionResult | null>(null);

  const [creationMode, setCreationMode] = useState<CreationMode>('basico');
  const [firebaseSnippet, setFirebaseSnippet] = useState('');
  const [generatingSite, setGeneratingSite] = useState(false);
  const [generatingImages, setGeneratingImages] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [imageFallbackNotice, setImageFallbackNotice] = useState<string | null>(null);

  const [proposal, setProposal] = useState<GeneratedSiteProposal | null>(null);
  const [mediaModalOpen, setMediaModalOpen] = useState(false);

  // Server timed preview publishing
  const [timerMinutes, setTimerMinutes] = useState(1440);
  const [publishing, setPublishing] = useState(false);
  const [publishedUrl, setPublishedUrl] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);

  const urlInspection = mapsUrl.trim() ? parseGoogleMapsUrl(mapsUrl) : null;

  function applyPaletteToParent(nextColors: PaletteColors) {
    onChangeColor('primary', nextColors.primary);
    onChangeColor('secondary', nextColors.secondary);
    onChangeColor('tertiary', nextColors.tertiary);
    setProposal((prev) =>
      prev ? { ...prev, colors: { ...nextColors } } : prev
    );
  }

  function validateKeysBeforeRun(): boolean {
    if (!apiConfig.searchApiKey.trim()) {
      onRequireApiKey(
        'maps',
        'Configure sua chave da SearchApi.io antes de analisar o link do Google Maps.'
      );
      return false;
    }

    if (apiConfig.provider === 'gemini' && !apiConfig.geminiKey.trim()) {
      onRequireApiKey(
        'ai',
        'Configure sua chave da API Google Gemini antes de analisar e gerar o site.'
      );
      return false;
    }

    if (apiConfig.provider === 'openrouter' && !apiConfig.openrouterKey.trim()) {
      onRequireApiKey(
        'ai',
        'Configure sua chave da API OpenRouter antes de analisar e gerar o site.'
      );
      return false;
    }

    if (apiConfig.provider === 'manus' && !apiConfig.manusKey.trim()) {
      onRequireApiKey(
        'ai',
        'Configure sua chave da API Manus AI antes de analisar e gerar o site.'
      );
      return false;
    }

    return true;
  }

  async function handleAnalyzeLink(e: FormEvent) {
    e.preventDefault();
    setAnalyzeError(null);
    setGenerateError(null);

    if (!validateKeysBeforeRun()) return;

    const parsed = parseGoogleMapsUrl(mapsUrl);
    if (!parsed.valid) {
      setAnalyzeError(parsed.error || 'Link do Google Maps inválido.');
      return;
    }

    setAnalyzing(true);
    setBrandColorsResult(null);
    try {
      const place = await fetchGoogleMapsPlace(mapsUrl, apiConfig.searchApiKey);
      setPlaceData(place);
      setProposal(null);
      setPublishedUrl(null);

      // Extract dominant brand colors in the background without blocking navigation
      setDetectingBrandColors(true);
      void extractBrandColorsForPlace(place)
        .then((extracted) => {
          if (extracted) {
            setBrandColorsResult(extracted);
            applyPaletteToParent(extracted.colors);
          }
        })
        .catch(() => undefined)
        .finally(() => setDetectingBrandColors(false));
    } catch (err) {
      // Keep user input intact on error
      setAnalyzeError(
        err instanceof Error
          ? err.message
          : 'Erro ao consultar informações do estabelecimento no Google Maps.'
      );
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleGenerateAiImagesOnly() {
    if (!placeData) return;
    if (apiConfig.provider === 'gemini' && !apiConfig.geminiKey.trim()) {
      onRequireApiKey('ai', 'Configure a chave do Google Gemini para gerar imagens.');
      return;
    }
    if (apiConfig.provider === 'openrouter' && !apiConfig.openrouterKey.trim()) {
      onRequireApiKey('ai', 'Configure a chave da OpenRouter para gerar imagens.');
      return;
    }
    if (apiConfig.provider === 'manus' && !apiConfig.manusKey.trim()) {
      onRequireApiKey('ai', 'Configure a chave da Manus AI para gerar imagens.');
      return;
    }

    setGeneratingImages(true);
    setGenerateError(null);
    try {
      const imgs = await generateFallbackImagesWithAI(
        placeData,
        selectedTemplate,
        apiConfig,
        2
      );
      setPlaceData((prev) =>
        prev
          ? {
              ...prev,
              photos: [...prev.photos, ...imgs].slice(0, 12),
            }
          : prev
      );
      setProposal((prev) =>
        prev
          ? {
              ...prev,
              gallery: [...prev.gallery, ...imgs].slice(0, 12),
            }
          : prev
      );
    } catch (err) {
      setGenerateError(
        err instanceof Error
          ? err.message
          : 'Não foi possível gerar imagens com o provedor selecionado.'
      );
    } finally {
      setGeneratingImages(false);
    }
  }

  async function handleBuildProposal(mode: CreationMode) {
    if (!placeData) return;
    setCreationMode(mode);
    setGenerateError(null);

    if (mode === 'definitivo' && !firebaseSnippet.trim()) {
      setGenerateError(
        'Para criar o site definitivo, cole o snippet/SDK de configuração do Firebase.'
      );
      return;
    }

    if (!validateKeysBeforeRun()) return;

    setGeneratingSite(true);
    setPublishedUrl(null);
    setPublishError(null);

    try {
      const content = await generateLandingContentWithAI(
        placeData,
        selectedTemplate,
        apiConfig
      );

      setImageFallbackNotice(null);
      let gallery = [...placeData.photos];
      if (gallery.length === 0) {
        try {
          gallery = await generateFallbackImagesWithAI(
            placeData,
            selectedTemplate,
            apiConfig,
            2
          );
        } catch (imgErr) {
          // Non-fatal: allow user to add photos manually in the media editor
          gallery = [];
          setImageFallbackNotice(
            imgErr instanceof Error
              ? `Não foi possível gerar imagens automáticas com IA (${imgErr.message}). Use "Editar logo e fotos" para adicionar imagens.`
              : 'Nenhuma imagem automática foi gerada. Use "Editar logo e fotos" para adicionar imagens.'
          );
        }
      }

      const initialLogo: LogoConfig = placeData.suggestedFaviconLogo
        ? { url: placeData.suggestedFaviconLogo, source: 'favicon' }
        : { url: null, source: 'none' };

      setProposal({
        place: placeData,
        content,
        layout: selectedLayout,
        colors: { ...colors },
        logo: initialLogo,
        gallery,
        mode,
        firebaseSnippet: mode === 'definitivo' ? firebaseSnippet.trim() : '',
        templateId: selectedTemplate.id,
        htmlTemplate: selectedTemplate.htmlTemplate,
      });
    } catch (err) {
      setGenerateError(
        err instanceof Error ? err.message : 'Falha ao gerar proposta da página.'
      );
    } finally {
      setGeneratingSite(false);
    }
  }

  function handleDownloadHtml() {
    if (!proposal) return;
    const activeProposal: GeneratedSiteProposal = {
      ...proposal,
      layout: selectedLayout,
      colors: { ...colors },
      mode: creationMode,
      firebaseSnippet: creationMode === 'definitivo' ? firebaseSnippet.trim() : '',
    };
    const html = buildStandaloneHtml(activeProposal);
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const slug = proposal.place.name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const a = document.createElement('a');
    a.href = url;
    a.download = `${slug || 'siteprospec'}.html`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handlePublishTimedPreview() {
    if (!proposal) return;

    setPublishing(true);
    setPublishError(null);
    setCopiedLink(false);

    try {
      const activeProposal: GeneratedSiteProposal = {
        ...proposal,
        layout: selectedLayout,
        colors: { ...colors },
        mode: 'basico',
        firebaseSnippet: '',
      };

      const saved = await createPublicTimedPreview(
        {
          proposal: activeProposal,
          durationMinutes: timerMinutes,
          styleTone: selectedTemplate.name,
        },
        authSession?.idToken
      );
      if (saved.event) {
        onPreviewPublished(saved.prospect, saved.event);
      }
      setPublishedUrl(buildPreviewUrl(saved.prospect.token));
    } catch (err) {
      setPublishError(
        err instanceof Error ? err.message : 'Não foi possível publicar prévia.'
      );
    } finally {
      setPublishing(false);
    }
  }

  async function handleCopyPublishedUrl() {
    if (!publishedUrl) return;
    await navigator.clipboard.writeText(publishedUrl);
    setCopiedLink(true);
    window.setTimeout(() => setCopiedLink(false), 2000);
  }

  return (
    <div className="space-y-8">
      {/* Step 1: Google Maps Link Input ONLY */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 md:p-8 space-y-5">
        <div className="max-w-2xl space-y-1.5">
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            Transformar link do Google Maps em Landing Page
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Cole abaixo o link completo do estabelecimento no Google Maps. Vamos coletar
            os dados reais, fotos e avaliações para montar sua proposta editável.
          </p>
        </div>

        <form onSubmit={handleAnalyzeLink} className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <MapPin className="h-4 w-4 text-slate-400 dark:text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="url"
                value={mapsUrl}
                onChange={(e) => setMapsUrl(e.target.value)}
                placeholder="https://www.google.com/maps/place/Nome+do+Local/..."
                aria-label="Link completo do estabelecimento no Google Maps"
                className="w-full pl-10 pr-4 py-3 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <button
              type="submit"
              disabled={analyzing}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              {analyzing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  <span>Analisando local...</span>
                </>
              ) : (
                <span>Analisar link</span>
              )}
            </button>
          </div>

          {/* Short link warning / URL hint */}
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            {urlInspection?.isShortLink ? (
              <span className="text-amber-700 dark:text-amber-400 font-medium">
                Atenção: links encurtados (como maps.app.goo.gl ou goo.gl/maps) podem não
                conter os identificadores necessários. Se a leitura falhar, abra o link
                no navegador e cole a URL completa.
              </span>
            ) : (
              'Dica: use a URL completa da barra de endereço do Google Maps (links encurtados podem não conter place_id ou data_id).'
            )}
          </p>

          {analyzeError && (
            <div
              role="alert"
              className="p-3.5 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg flex items-start gap-2.5 text-xs text-red-800 dark:text-red-200 leading-relaxed"
            >
              <AlertCircle className="h-4 w-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <span>{analyzeError}</span>
            </div>
          )}
        </form>
      </section>

      {/* Step 2: Place Summary + Creation Mode (Basic vs Definitive) */}
      {placeData && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-5">
            <div className="flex items-start gap-4 min-w-0">
              {placeData.suggestedFaviconLogo ? (
                <img
                  src={placeData.suggestedFaviconLogo}
                  alt={`Favicon sugerido de ${placeData.name}`}
                  referrerPolicy="no-referrer"
                  className="h-12 w-12 rounded-lg border border-slate-200 dark:border-slate-700 bg-white p-1.5 object-contain shrink-0"
                />
              ) : (
                <div className="h-12 w-12 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 flex items-center justify-center font-display font-bold text-slate-700 dark:text-slate-200 shrink-0">
                  {placeData.name.slice(0, 2).toUpperCase()}
                </div>
              )}

              <div className="space-y-1 min-w-0">
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
                  {placeData.name}
                </h3>
                <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
                  {placeData.category && <span>{placeData.category}</span>}
                  {placeData.rating !== undefined && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1 text-slate-800 dark:text-slate-200 font-medium tabular-nums">
                        <Star className="h-3.5 w-3.5 text-amber-500 fill-amber-500" />
                        {placeData.rating} ({placeData.reviewsCount ?? 0} avaliações)
                      </span>
                    </>
                  )}
                </div>
                {placeData.suggestedFaviconLogo && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Logo sugerida pelo favicon do domínio (aproximada — pode ser
                    substituída após gerar a prévia).
                  </p>
                )}
              </div>
            </div>

            <div className="text-xs text-slate-500 dark:text-slate-400">
              Template ativo:{' '}
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                {selectedTemplate.name}
              </span>
            </div>
          </div>

          {/* Place details grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs text-slate-600 dark:text-slate-300">
            {placeData.description && (
              <div className="md:col-span-2 p-3.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg leading-relaxed">
                <span className="font-semibold text-slate-800 dark:text-slate-100">
                  Descrição:{' '}
                </span>
                {placeData.description}
              </div>
            )}
            <div className="flex items-start gap-2">
              <MapPin className="h-4 w-4 text-slate-400 dark:text-slate-500 shrink-0 mt-0.5" />
              <span>{placeData.address || 'Endereço não informado pela API'}</span>
            </div>
            <div className="flex items-center gap-2">
              <Phone className="h-4 w-4 text-slate-400 dark:text-slate-500 shrink-0" />
              <span>{placeData.phone || 'Telefone não informado pela API'}</span>
            </div>
            <div className="flex items-center gap-2 md:col-span-2">
              <Globe className="h-4 w-4 text-slate-400 dark:text-slate-500 shrink-0" />
              <span className="truncate">
                {placeData.website || 'Website não informado no Google Maps'}
              </span>
            </div>
            <label className="md:col-span-2">
              <span className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                Instagram da empresa (opcional)
              </span>
              <input
                type="text"
                value={placeData.instagram || ''}
                onChange={(event) => {
                  const instagram = event.target.value;
                  setPlaceData((prev) => (prev ? { ...prev, instagram } : prev));
                  setProposal((prev) =>
                    prev
                      ? { ...prev, place: { ...prev.place, instagram } }
                      : prev
                  );
                }}
                placeholder="@nomedaempresa ou https://instagram.com/nomedaempresa"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
              />
              <span className="mt-1 block text-[11px] text-slate-500 dark:text-slate-400">
                O Google Maps não fornece este dado. Informe-o para preencher $instagram.
              </span>
            </label>
          </div>

          {/* Dominant Brand Colors Detection Bar */}
          {(detectingBrandColors || brandColorsResult) && (
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                  <Palette className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                  <span>
                    {detectingBrandColors
                      ? 'Analisando cores predominantes da marca…'
                      : `Cores predominantes detectadas (${brandColorsResult?.sourceLabel})`}
                  </span>
                </div>
                {brandColorsResult && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Aplicadas automaticamente na paleta ativa. Clique em qualquer cor para
                    usá-la como destaque primário.
                  </p>
                )}
              </div>

              {brandColorsResult && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    {brandColorsResult.swatches.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => onChangeColor('primary', hex)}
                        title={`Usar ${hex} como cor primária`}
                        aria-label={`Aplicar cor ${hex}`}
                        className="h-7 w-7 rounded-md border border-slate-300 dark:border-slate-600 shadow-xs cursor-pointer transition-transform hover:scale-105"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => applyPaletteToParent(brandColorsResult.colors)}
                    className="px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                  >
                    Reaplicar paleta da marca
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Found images strip */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Imagens encontradas ({placeData.photos.length}/12)
              </span>

              {placeData.photos.length < 12 && (
                <button
                  type="button"
                  disabled={generatingImages}
                  onClick={handleGenerateAiImagesOnly}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/50 rounded-lg hover:bg-blue-100 dark:hover:bg-blue-900/50 disabled:opacity-60 cursor-pointer"
                >
                  {generatingImages ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Gerando imagens com IA...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>
                        {placeData.photos.length === 0
                          ? 'Gerar imagens com IA'
                          : 'Gerar mais imagens com IA'}
                      </span>
                    </>
                  )}
                </button>
              )}
            </div>

            {placeData.photoFetchError && (
              <p className="text-xs text-amber-700 dark:text-amber-400">
                Aviso ao carregar fotos do Maps: {placeData.photoFetchError}. Os demais
                dados foram mantidos e você pode gerar imagens com IA ou enviar fotos
                manualmente.
              </p>
            )}

            {placeData.photos.length > 0 ? (
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2.5">
                {placeData.photos.map((src, i) => (
                  <div key={`${i}-${src.slice(0, 24)}`} className="relative group">
                    <img
                      src={src}
                      alt={`${placeData.name} ${i + 1}`}
                      referrerPolicy="no-referrer"
                      className="h-20 w-full object-cover rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setPlaceData((prev) =>
                          prev
                            ? {
                                ...prev,
                                photos: prev.photos.filter((_, idx) => idx !== i),
                              }
                            : prev
                        )
                      }
                      aria-label={`Remover foto ${i + 1}`}
                      title="Remover foto"
                      className="absolute top-1 right-1 h-5 w-5 rounded-full bg-slate-900/75 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-4 bg-slate-50 dark:bg-slate-800/50 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-500 dark:text-slate-400">
                Nenhuma foto retornada pelo Google Maps. Ao gerar a página, tentaremos
                criar imagens automaticamente com seu provedor de IA (ou você poderá
                enviar fotos manualmente).
              </div>
            )}
          </div>

          {/* Two Creation Options: Basic vs Definitive */}
          <div className="border-t border-slate-100 dark:border-slate-800 pt-5 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Option 1: Basic */}
              <div
                onClick={() => setCreationMode('basico')}
                className={`p-4 rounded-xl border cursor-pointer transition-colors ${
                  creationMode === 'basico'
                    ? 'border-blue-600 bg-blue-50/30 dark:bg-blue-950/30'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  Criar site básico
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                  Gera uma landing page de demonstração pronta para apresentar e baixar
                  em HTML, sem conexão nem inicialização do Firebase.
                </p>
              </div>

              {/* Option 2: Definitive */}
              <div
                onClick={() => setCreationMode('definitivo')}
                className={`p-4 rounded-xl border cursor-pointer transition-colors ${
                  creationMode === 'definitivo'
                    ? 'border-blue-600 bg-blue-50/30 dark:bg-blue-950/30'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  Criar site definitivo
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                  Inclui no HTML exportado o snippet/SDK do Firebase informado por você
                  abaixo. As credenciais não são enviadas nem validadas pelo app.
                </p>
              </div>
            </div>

            {creationMode === 'definitivo' && (
              <div className="space-y-1.5">
                <label
                  htmlFor="firebase-snippet-input"
                  className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  Snippet / SDK do Firebase para incluir no HTML exportado *
                </label>
                <textarea
                  id="firebase-snippet-input"
                  rows={5}
                  value={firebaseSnippet}
                  onChange={(e) => setFirebaseSnippet(e.target.value)}
                  placeholder={`import { initializeApp } from "https://www.gstatic.com/firebasejs/10.x.x/firebase-app.js";\nconst firebaseConfig = { apiKey: "...", projectId: "..." };\nconst app = initializeApp(firebaseConfig);`}
                  className="w-full px-3.5 py-2.5 text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-600"
                />
              </div>
            )}

            {generateError && (
              <div
                role="alert"
                className="p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg text-xs text-red-800 dark:text-red-200"
              >
                {generateError}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={generatingSite}
                onClick={() => handleBuildProposal('basico')}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-slate-900 dark:bg-slate-800 border border-transparent dark:border-slate-700 rounded-lg hover:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-60 cursor-pointer"
              >
                {generatingSite && creationMode === 'basico' && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                <span>Criar site básico</span>
              </button>

              <button
                type="button"
                disabled={generatingSite}
                onClick={() => handleBuildProposal('definitivo')}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 disabled:opacity-60 cursor-pointer"
              >
                {generatingSite && creationMode === 'definitivo' && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                <span>Criar site definitivo</span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Step 3: Live Editable Preview + Palette + Media Editor + Export + Timed Link */}
      {proposal && (
        <section className="space-y-4">
          {/* Toolbar: Layout + 3 Independent Colors + Media Editor + Export */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-4">
              {/* Layout switcher (never overwrites palette) */}
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Layout:
                </span>
                <select
                  value={selectedLayout}
                  onChange={(e) => onChangeLayout(e.target.value as LayoutId)}
                  aria-label="Selecionar layout da prévia"
                  className="px-3 py-1.5 text-xs font-medium bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
                >
                  {LAYOUT_OPTIONS.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* 3 Independent Palette Controls */}
              <div className="flex items-center gap-2.5">
                <Palette className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                {(
                  [
                    { key: 'primary', label: 'Primária' },
                    { key: 'secondary', label: 'Secundária' },
                    { key: 'tertiary', label: 'Terciária' },
                  ] as const
                ).map((c) => (
                  <label
                    key={c.key}
                    className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                  >
                    <input
                      type="color"
                      aria-label={`Cor ${c.label}`}
                      value={colors[c.key]}
                      onChange={(e) => onChangeColor(c.key, e.target.value)}
                      className="h-7 w-7 rounded border border-slate-300 dark:border-slate-700 cursor-pointer bg-white dark:bg-slate-800"
                    />
                    <span className="hidden sm:inline">{c.label}</span>
                  </label>
                ))}
              </div>

              <button
                type="button"
                onClick={() => setMediaModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                <span>Editar logo e fotos</span>
              </button>
            </div>

            {/* Export HTML & Timed Client Link */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-lg px-2 py-1">
                <Clock className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
                <select
                  value={timerMinutes}
                  onChange={(e) => setTimerMinutes(Number(e.target.value))}
                  aria-label="Temporizador do link de prévia"
                  className="text-xs bg-transparent text-slate-800 dark:text-slate-200 focus:outline-none [&>option]:bg-white [&>option]:text-slate-900 dark:[&>option]:bg-slate-900 dark:[&>option]:text-slate-100"
                >
                  <option value={15}>15 min</option>
                  <option value={60}>1 hora</option>
                  <option value={1440}>24 horas</option>
                  <option value={2880}>48 horas</option>
                  <option value={10080}>7 dias</option>
                </select>
                <button
                  type="button"
                  disabled={publishing}
                  onClick={handlePublishTimedPreview}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-blue-700 dark:text-blue-300 bg-blue-50 dark:bg-blue-950/60 rounded hover:bg-blue-100 dark:hover:bg-blue-900/60 cursor-pointer whitespace-nowrap"
                >
                  <Share2 className="h-3 w-3" />
                  <span>{publishing ? 'Publicando...' : 'Gerar Link com Timer'}</span>
                </button>
              </div>

              <button
                type="button"
                onClick={handleDownloadHtml}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg hover:bg-slate-800 dark:hover:bg-blue-700 cursor-pointer whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Baixar HTML</span>
              </button>
            </div>
          </div>

          {publishError && (
            <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg text-xs text-red-800 dark:text-red-200">
              {publishError}
            </div>
          )}

          {imageFallbackNotice && proposal.gallery.length === 0 && (
            <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 rounded-lg text-xs text-amber-900 dark:text-amber-200">
              {imageFallbackNotice}
            </div>
          )}

          {publishedUrl && (
            <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5 min-w-0">
                <div className="font-semibold text-emerald-900 dark:text-emerald-200">
                  Prévia pública salva temporariamente com temporizador ativo
                </div>
                <div className="font-mono text-emerald-800 dark:text-emerald-300 truncate">
                  {publishedUrl}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleCopyPublishedUrl}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-emerald-900 dark:text-emerald-100 bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-700 rounded-lg hover:bg-emerald-100/60 dark:hover:bg-emerald-900/50 cursor-pointer"
                >
                  {copiedLink ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      <span>Copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copiar link</span>
                    </>
                  )}
                </button>
                <a
                  href={publishedUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 font-semibold text-white bg-emerald-700 rounded-lg hover:bg-emerald-800"
                >
                  <span>Abrir prévia</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>
          )}

          {/* Editable Preview */}
          {proposal.htmlTemplate?.trim() ? (
            <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white">
              <div className="border-b border-slate-200 dark:border-slate-800 px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                Prévia do template HTML personalizado
              </div>
              <iframe
                title="Prévia da página HTML personalizada"
                sandbox=""
                srcDoc={renderCustomHtmlTemplate(proposal.htmlTemplate, {
                  businessName: proposal.place.name,
                  location: proposal.place.address,
                  telephone: proposal.place.phone,
                  instagram: proposal.place.instagram,
                  category: proposal.place.category,
                  rating: proposal.place.rating,
                  reviewCount: proposal.place.reviewsCount,
                  hours: proposal.place.hours,
                  website: proposal.place.website,
                  country: proposal.place.country,
                  photos: proposal.gallery,
                })}
                className="h-[760px] w-full bg-white"
              />
            </div>
          ) : (
            <EditableLandingPreview
              place={proposal.place}
              content={proposal.content}
              layout={selectedLayout}
              colors={colors}
              logo={proposal.logo}
              gallery={proposal.gallery}
              onContentChange={(nextContent) =>
                setProposal((prev) => (prev ? { ...prev, content: nextContent } : prev))
              }
            />
          )}

          <MediaEditorModal
            open={mediaModalOpen}
            onClose={() => setMediaModalOpen(false)}
            businessName={proposal.place.name}
            logo={proposal.logo}
            gallery={proposal.gallery}
            onChangeLogo={(nextLogo) =>
              setProposal((prev) => (prev ? { ...prev, logo: nextLogo } : prev))
            }
            onChangeGallery={(nextGallery) =>
              setProposal((prev) => (prev ? { ...prev, gallery: nextGallery } : prev))
            }
          />
        </section>
      )}
    </div>
  );
}
