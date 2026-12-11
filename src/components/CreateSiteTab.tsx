import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Film,
  Globe,
  Image as ImageIcon,
  Instagram,
  LayoutTemplate,
  Loader2,
  MapPin,
  Palette,
  Phone,
  Redo2,
  RefreshCw,
  Share2,
  Sparkles,
  Star,
  Undo2,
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
import { renderCustomHtmlTemplate } from '../services/customHtmlTemplate';
import { buildStandaloneHtml } from '../services/htmlExporter';
import { fetchInstagramMedia } from '../services/instagramMedia';
import { parseGoogleMapsUrl } from '../services/mapsParser';
import { fetchGoogleMapsPlace } from '../services/searchApi';
import { parseSafeVideoSource } from '../services/videoEmbed';
import type { AuthSession, ProspectHistoryEvent, ProspectPreview } from '../types';
import type {
  ApiConfigState,
  CreationMode,
  GeneratedSiteProposal,
  LandingPageContent,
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

interface ProposalSnapshot {
  content: LandingPageContent;
  layout: LayoutId;
  colors: PaletteColors;
  logo: LogoConfig;
  gallery: string[];
  videos: string[];
}

interface CreateSiteTabProps {
  apiConfig: ApiConfigState;
  templates: SiteTemplate[];
  selectedTemplate: SiteTemplate;
  selectedLayout: LayoutId;
  colors: PaletteColors;
  onSelectTemplate: (
    template: SiteTemplate,
    options?: { preserveColors?: boolean }
  ) => void;
  onChangeLayout: (layout: LayoutId) => void;
  onChangeColor: (key: keyof PaletteColors, value: string) => void;
  onSetColors: (colors: PaletteColors) => void;
  onRequireApiKey: (section: 'maps' | 'ai', message: string) => void;
  authSession: AuthSession | null;
  onPreviewPublished: (prospect: ProspectPreview, event: ProspectHistoryEvent) => void;
}

const MAX_VIDEO_FILE_BYTES = 4 * 1024 * 1024;
const MAX_HISTORY_STEPS = 40;

function cloneSnapshot(snap: ProposalSnapshot): ProposalSnapshot {
  return {
    content: {
      hero: { ...snap.content.hero },
      features: snap.content.features.map((f) => ({ ...f })) as LandingPageContent['features'],
      about: { ...snap.content.about },
      footer: { ...snap.content.footer },
    },
    layout: snap.layout,
    colors: { ...snap.colors },
    logo: { ...snap.logo },
    gallery: [...snap.gallery],
    videos: [...snap.videos],
  };
}

function snapshotsEqual(a: ProposalSnapshot, b: ProposalSnapshot): boolean {
  return (
    a.layout === b.layout &&
    a.colors.primary === b.colors.primary &&
    a.colors.secondary === b.colors.secondary &&
    a.colors.tertiary === b.colors.tertiary &&
    a.logo.url === b.logo.url &&
    a.logo.source === b.logo.source &&
    a.gallery.length === b.gallery.length &&
    a.videos.length === b.videos.length &&
    JSON.stringify(a.content) === JSON.stringify(b.content) &&
    a.gallery.every((g, i) => g === b.gallery[i]) &&
    a.videos.every((v, i) => v === b.videos[i])
  );
}

function readVideoFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!/^video\/(mp4|webm|ogg)$/i.test(file.type)) {
      reject(new Error(`O arquivo "${file.name}" precisa ser MP4, WebM ou OGG.`));
      return;
    }
    if (file.size > MAX_VIDEO_FILE_BYTES) {
      reject(
        new Error(
          `O vídeo "${file.name}" ultrapassa 4 MB. Para vídeos maiores, cole um link do YouTube, Vimeo ou MP4.`
        )
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Falha ao ler arquivo de vídeo.'));
      }
    };
    reader.onerror = () => reject(new Error('Erro ao ler arquivo de vídeo.'));
    reader.readAsDataURL(file);
  });
}

export function CreateSiteTab({
  apiConfig,
  templates,
  selectedTemplate,
  selectedLayout,
  colors,
  onSelectTemplate,
  onChangeLayout,
  onChangeColor,
  onSetColors,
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
  const [brandColorNotice, setBrandColorNotice] = useState<string | null>(null);
  const [preserveBrandColorsOnTemplateSwitch, setPreserveBrandColorsOnTemplateSwitch] =
    useState(true);

  const [pullingInstagram, setPullingInstagram] = useState(false);
  const [instagramNotice, setInstagramNotice] = useState<string | null>(null);
  const [instagramError, setInstagramError] = useState<string | null>(null);
  const [instagramLogoDetected, setInstagramLogoDetected] = useState(false);

  const [newVideoUrl, setNewVideoUrl] = useState('');
  const [videoError, setVideoError] = useState<string | null>(null);

  const [creationMode, setCreationMode] = useState<CreationMode>('basico');
  const [firebaseSnippet, setFirebaseSnippet] = useState('');
  const [generatingSite, setGeneratingSite] = useState(false);
  const [generatingImages, setGeneratingImages] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [imageFallbackNotice, setImageFallbackNotice] = useState<string | null>(null);

  const [proposal, setProposal] = useState<GeneratedSiteProposal | null>(null);
  const [mediaModalOpen, setMediaModalOpen] = useState(false);

  // Undo / Redo history for proposal edits
  const [undoStack, setUndoStack] = useState<ProposalSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<ProposalSnapshot[]>([]);
  const [previewRevision, setPreviewRevision] = useState(0);

  // Server timed preview publishing
  const [timerMinutes, setTimerMinutes] = useState(1440);
  const [publishing, setPublishing] = useState(false);
  const [publishedUrl, setPublishedUrl] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);

  // Refs for fresh state during async extraction & debounced color drags
  const latestColorsRef = useRef<PaletteColors>(colors);
  latestColorsRef.current = colors;
  const latestLayoutRef = useRef<LayoutId>(selectedLayout);
  latestLayoutRef.current = selectedLayout;
  const proposalRef = useRef<GeneratedSiteProposal | null>(proposal);
  proposalRef.current = proposal;
  const brandExtractionPromiseRef =
    useRef<Promise<BrandColorExtractionResult | null> | null>(null);
  const lastColorHistoryPushRef = useRef<number>(0);

  const urlInspection = mapsUrl.trim() ? parseGoogleMapsUrl(mapsUrl) : null;

  const pushSnapshotBeforeChange = useCallback(
    (snapshotOverride?: ProposalSnapshot) => {
      const current = proposalRef.current;
      if (!current) return;
      const snap =
        snapshotOverride ||
        cloneSnapshot({
          content: current.content,
          layout: latestLayoutRef.current,
          colors: latestColorsRef.current,
          logo: current.logo,
          gallery: current.gallery,
          videos: current.videos || [],
        });

      setUndoStack((prev) => {
        if (prev.length > 0 && snapshotsEqual(prev[prev.length - 1], snap)) {
          return prev;
        }
        return [...prev.slice(-(MAX_HISTORY_STEPS - 1)), snap];
      });
      setRedoStack([]);
    },
    []
  );

  const applyPaletteToParent = useCallback(
    (nextColors: PaletteColors) => {
      onSetColors(nextColors);
      setProposal((prev) =>
        prev ? { ...prev, colors: { ...nextColors } } : prev
      );
    },
    [onSetColors]
  );

  const handleUndo = useCallback(() => {
    const current = proposalRef.current;
    if (!current || undoStack.length === 0) return;

    const target = undoStack[undoStack.length - 1];
    const liveSnapshot = cloneSnapshot({
      content: current.content,
      layout: latestLayoutRef.current,
      colors: latestColorsRef.current,
      logo: current.logo,
      gallery: current.gallery,
      videos: current.videos || [],
    });

    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev.slice(-(MAX_HISTORY_STEPS - 1)), liveSnapshot]);

    onChangeLayout(target.layout);
    onSetColors(target.colors);
    setProposal((prev) =>
      prev
        ? {
            ...prev,
            content: target.content,
            layout: target.layout,
            colors: { ...target.colors },
            logo: { ...target.logo },
            gallery: [...target.gallery],
            videos: [...target.videos],
          }
        : prev
    );
    setPreviewRevision((r) => r + 1);
  }, [undoStack, onChangeLayout, onSetColors]);

  const handleRedo = useCallback(() => {
    const current = proposalRef.current;
    if (!current || redoStack.length === 0) return;

    const target = redoStack[redoStack.length - 1];
    const liveSnapshot = cloneSnapshot({
      content: current.content,
      layout: latestLayoutRef.current,
      colors: latestColorsRef.current,
      logo: current.logo,
      gallery: current.gallery,
      videos: current.videos || [],
    });

    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev.slice(-(MAX_HISTORY_STEPS - 1)), liveSnapshot]);

    onChangeLayout(target.layout);
    onSetColors(target.colors);
    setProposal((prev) =>
      prev
        ? {
            ...prev,
            content: target.content,
            layout: target.layout,
            colors: { ...target.colors },
            logo: { ...target.logo },
            gallery: [...target.gallery],
            videos: [...target.videos],
          }
        : prev
    );
    setPreviewRevision((r) => r + 1);
  }, [redoStack, onChangeLayout, onSetColors]);

  // Global keyboard shortcuts: Ctrl+Z / Cmd+Z (Undo) & Ctrl+Y / Cmd+Shift+Z (Redo)
  useEffect(() => {
    if (!proposal || mediaModalOpen) return;

    function handleKeyDown(e: KeyboardEvent) {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;

      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }

      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        handleRedo();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [proposal, mediaModalOpen, handleUndo, handleRedo]);

  function runBrandColorExtraction(
    targetPlace: MapsPlaceData,
    extraImages: string[] = []
  ): Promise<BrandColorExtractionResult | null> {
    setDetectingBrandColors(true);
    setBrandColorNotice(null);

    const promise = extractBrandColorsForPlace(targetPlace, extraImages)
      .then((extracted) => {
        if (extracted) {
          setBrandColorsResult(extracted);
          applyPaletteToParent(extracted.colors);
          setBrandColorNotice(null);
        } else {
          setBrandColorNotice(
            'Não foi possível detectar cores automaticamente pelo site ou pelas fotos. Escolha ou ajuste sua paleta manualmente abaixo.'
          );
        }
        return extracted;
      })
      .catch(() => {
        setBrandColorNotice(
          'Não foi possível ler o site para extrair cores. Você pode ajustar a paleta manualmente.'
        );
        return null;
      })
      .finally(() => {
        setDetectingBrandColors(false);
        if (brandExtractionPromiseRef.current === promise) {
          brandExtractionPromiseRef.current = null;
        }
      });

    brandExtractionPromiseRef.current = promise;
    return promise;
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
    setInstagramError(null);
    setInstagramNotice(null);
    setInstagramLogoDetected(false);
    setBrandColorNotice(null);
    setVideoError(null);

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
      setPlaceData({ ...place, videos: [] });
      setProposal(null);
      setUndoStack([]);
      setRedoStack([]);
      setPublishedUrl(null);

      // Extract dominant brand colors immediately before site creation
      void runBrandColorExtraction(place);
    } catch (err) {
      setAnalyzeError(
        err instanceof Error
          ? err.message
          : 'Erro ao consultar informações do estabelecimento no Google Maps.'
      );
    } finally {
      setAnalyzing(false);
    }
  }

  async function handlePullInstagramBeforeCreate() {
    if (!placeData) return;
    const rawInsta = placeData.instagram?.trim() || '';
    setInstagramError(null);
    setInstagramNotice(null);

    if (!rawInsta) {
      setInstagramError(
        'Informe o @usuário ou a URL do Instagram da empresa antes de buscar as fotos.'
      );
      return;
    }

    setPullingInstagram(true);
    try {
      const result = await fetchInstagramMedia(rawInsta);
      const pulledPhotos = result.photos || [];
      const pulledVideos = result.videos || [];

      if (!result.logoUrl && pulledPhotos.length === 0 && pulledVideos.length === 0) {
        setInstagramError(
          result.warning ||
            'O Instagram não retornou fotos públicas para este perfil no momento. Você ainda pode enviar imagens ou colar URLs diretas.'
        );
        return;
      }

      const existingPhotos = placeData.photos || [];
      const mergedPhotos: string[] = [];
      for (const p of [...pulledPhotos, ...existingPhotos]) {
        if (p && !mergedPhotos.includes(p)) {
          mergedPhotos.push(p);
        }
      }

      const existingVideos = placeData.videos || [];
      const mergedVideos: string[] = [];
      for (const v of [...existingVideos, ...pulledVideos]) {
        if (v && !mergedVideos.includes(v)) {
          mergedVideos.push(v);
        }
      }

      const updatedPlace: MapsPlaceData = {
        ...placeData,
        instagram: result.instagramUrl || placeData.instagram,
        suggestedFaviconLogo: result.logoUrl || placeData.suggestedFaviconLogo,
        photos: mergedPhotos.slice(0, 12),
        videos: mergedVideos.slice(0, 6),
      };

      setPlaceData(updatedPlace);
      if (result.logoUrl) {
        setInstagramLogoDetected(true);
      }

      const parts: string[] = [];
      if (result.logoUrl) parts.push('logo do perfil');
      if (pulledPhotos.length > 0) parts.push(`${pulledPhotos.length} foto(s)`);
      if (pulledVideos.length > 0) parts.push(`${pulledVideos.length} vídeo(s)`);

      setInstagramNotice(
        `Importado de ${result.username ? `@${result.username}` : 'Instagram'}: ${parts.join(', ')}.`
      );

      if (result.warning && pulledPhotos.length === 0) {
        setInstagramError(result.warning);
      }

      // If no website palette was detected yet, sample brand colors from pulled Instagram media
      if (!brandColorsResult || brandColorsResult.source !== 'website') {
        const extraImgs = [result.logoUrl, ...pulledPhotos].filter((u): u is string =>
          Boolean(u)
        );
        if (extraImgs.length > 0) {
          void runBrandColorExtraction(updatedPlace, extraImgs);
        }
      }
    } catch (err) {
      setInstagramError(
        err instanceof Error
          ? err.message
          : 'Erro ao buscar fotos e logo do Instagram.'
      );
    } finally {
      setPullingInstagram(false);
    }
  }

  function handleAddPreCreateVideoUrl() {
    if (!placeData) return;
    setVideoError(null);
    const trimmed = newVideoUrl.trim();
    const parsed = parseSafeVideoSource(trimmed);
    if (!parsed) {
      setVideoError(
        'Link de vídeo inválido. Use URL do YouTube, Vimeo ou link direto (.mp4, .webm, .ogg).'
      );
      return;
    }
    const existing = placeData.videos || [];
    if (existing.includes(trimmed)) {
      setNewVideoUrl('');
      return;
    }
    setPlaceData({
      ...placeData,
      videos: [...existing, trimmed].slice(0, 6),
    });
    setNewVideoUrl('');
  }

  async function handlePreCreateVideoUpload(e: ChangeEvent<HTMLInputElement>) {
    if (!placeData) return;
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setVideoError(null);
    try {
      const dataUrl = await readVideoFileAsDataUrl(file);
      const existing = placeData.videos || [];
      setPlaceData({
        ...placeData,
        videos: [...existing, dataUrl].slice(0, 6),
      });
    } catch (err) {
      setVideoError(
        err instanceof Error ? err.message : 'Erro ao carregar arquivo de vídeo.'
      );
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
      // Ensure client brand colors are extracted BEFORE creating the site preview
      let resolvedColors: PaletteColors = { ...latestColorsRef.current };
      if (brandExtractionPromiseRef.current) {
        const awaited = await brandExtractionPromiseRef.current;
        if (awaited) {
          resolvedColors = { ...awaited.colors };
        }
      } else if (
        !brandColorsResult &&
        (placeData.website?.trim() ||
          placeData.suggestedFaviconLogo ||
          placeData.photos.length > 0)
      ) {
        const extracted = await runBrandColorExtraction(placeData);
        if (extracted) {
          resolvedColors = { ...extracted.colors };
        }
      }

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
          gallery = [];
          setImageFallbackNotice(
            imgErr instanceof Error
              ? `Não foi possível gerar imagens automáticas com IA (${imgErr.message}). Use "Editar logo, fotos e vídeos" para adicionar imagens.`
              : 'Nenhuma imagem automática foi gerada. Use "Editar logo, fotos e vídeos" para adicionar imagens.'
          );
        }
      }

      const initialLogo: LogoConfig = placeData.suggestedFaviconLogo
        ? {
            url: placeData.suggestedFaviconLogo,
            source: instagramLogoDetected ? 'url' : 'favicon',
          }
        : { url: null, source: 'none' };

      setUndoStack([]);
      setRedoStack([]);
      setPreviewRevision((r) => r + 1);
      setProposal({
        place: placeData,
        content,
        layout: latestLayoutRef.current,
        colors: { ...resolvedColors },
        logo: initialLogo,
        gallery,
        videos: [...(placeData.videos || [])],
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

  function handleSelectTemplateInline(tpl: SiteTemplate) {
    const shouldPreserveColors =
      Boolean(brandColorsResult) && preserveBrandColorsOnTemplateSwitch;

    if (proposal) {
      pushSnapshotBeforeChange();
      onSelectTemplate(tpl, { preserveColors: shouldPreserveColors });
      setProposal((prev) =>
        prev
          ? {
              ...prev,
              layout: tpl.layout,
              colors: shouldPreserveColors ? prev.colors : { ...tpl.colors },
              templateId: tpl.id,
              htmlTemplate: tpl.htmlTemplate,
            }
          : prev
      );
    } else {
      onSelectTemplate(tpl, { preserveColors: shouldPreserveColors });
    }
  }

  function handleToolbarLayoutChange(nextLayout: LayoutId) {
    if (proposal) {
      pushSnapshotBeforeChange();
      setProposal((prev) => (prev ? { ...prev, layout: nextLayout } : prev));
    }
    onChangeLayout(nextLayout);
  }

  function handleToolbarColorChange(key: keyof PaletteColors, value: string) {
    if (proposal) {
      const now = Date.now();
      if (now - lastColorHistoryPushRef.current > 450) {
        pushSnapshotBeforeChange();
        lastColorHistoryPushRef.current = now;
      }
      setProposal((prev) =>
        prev ? { ...prev, colors: { ...prev.colors, [key]: value } } : prev
      );
    }
    onChangeColor(key, value);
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

  function renderTemplatePickerCard() {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <LayoutTemplate className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <div>
              <h4 className="font-display text-xs font-bold text-slate-900 dark:text-slate-100">
                Escolher template antes de criar o site
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Selecione o estilo visual ou HTML personalizado que será usado ao gerar a prévia.
              </p>
            </div>
          </div>

          {brandColorsResult && (
            <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={preserveBrandColorsOnTemplateSwitch}
                onChange={(e) => setPreserveBrandColorsOnTemplateSwitch(e.target.checked)}
                className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Manter cores da marca detectadas</span>
            </label>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {templates.map((tpl) => {
            const isActive = tpl.id === selectedTemplate.id;
            const layoutLabel =
              LAYOUT_OPTIONS.find((l) => l.id === tpl.layout)?.label || tpl.layout;
            return (
              <button
                key={tpl.id}
                type="button"
                onClick={() => handleSelectTemplateInline(tpl)}
                className={`text-left p-3 rounded-lg border transition-colors cursor-pointer flex items-start justify-between gap-2.5 ${
                  isActive
                    ? 'border-blue-600 bg-blue-50/60 dark:bg-blue-950/40 ring-1 ring-blue-600/30'
                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-600'
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-display text-xs font-bold text-slate-900 dark:text-slate-100 truncate">
                      {tpl.name}
                    </span>
                    {tpl.htmlTemplate?.trim() && (
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[10px] font-semibold bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 rounded">
                        <Code2 className="h-2.5 w-2.5" />
                        HTML
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {layoutLabel} · {tpl.description}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0 pt-0.5">
                  {[tpl.colors.primary, tpl.colors.secondary, tpl.colors.tertiary].map(
                    (hex, i) => (
                      <span
                        key={`${tpl.id}-c-${i}`}
                        className="h-3.5 w-3.5 rounded-full border border-slate-300 dark:border-slate-600"
                        style={{ backgroundColor: hex }}
                      />
                    )
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Step 1: Google Maps Link Input (+ Template Quick Selector when no place loaded yet) */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 md:p-8 space-y-5">
        <div className="max-w-2xl space-y-1.5">
          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            Transformar link do Google Maps em Landing Page
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Cole abaixo o link completo do estabelecimento no Google Maps. Vamos coletar
            os dados reais, cores da marca, fotos e avaliações para montar sua proposta editável.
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

        {!placeData && renderTemplatePickerCard()}
      </section>

      {/* Step 2: Place Summary + Brand Colors + Instagram Media + Videos + Template + Create Site */}
      {placeData && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-5">
            <div className="flex items-start gap-4 min-w-0">
              {placeData.suggestedFaviconLogo ? (
                <img
                  src={placeData.suggestedFaviconLogo}
                  alt={`Logo sugerida de ${placeData.name}`}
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
                    {instagramLogoDetected
                      ? 'Logo importada do perfil do Instagram (pode ser editada a qualquer momento).'
                      : 'Logo sugerida pelo favicon do domínio (pode ser substituída pelo Instagram ou upload).'}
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

            {/* Editable Website + Search Brand Colors Trigger */}
            <div className="md:col-span-2 space-y-1.5">
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Website do cliente (usado para buscar cores da marca antes de criar a prévia)
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[220px]">
                  <Globe className="h-4 w-4 text-slate-400 dark:text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="url"
                    value={placeData.website || ''}
                    onChange={(event) => {
                      const website = event.target.value;
                      setPlaceData((prev) => (prev ? { ...prev, website } : prev));
                      setProposal((prev) =>
                        prev ? { ...prev, place: { ...prev.place, website } } : prev
                      );
                    }}
                    placeholder="https://site-do-cliente.com.br"
                    className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
                  />
                </div>
                <button
                  type="button"
                  disabled={detectingBrandColors}
                  onClick={() => void runBrandColorExtraction(placeData)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  {detectingBrandColors ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {detectingBrandColors
                      ? 'Buscando cores...'
                      : 'Buscar cores da marca'}
                  </span>
                </button>
              </div>
            </div>

            {/* Instagram input + Pull Photos & Logo BEFORE Creating Preview */}
            <div className="md:col-span-2 space-y-1.5">
              <label
                htmlFor="place-instagram-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Instagram da empresa (puxe foto de perfil e fotos antes de gerar a prévia)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[220px]">
                  <Instagram className="h-4 w-4 text-pink-600 dark:text-pink-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    id="place-instagram-input"
                    type="text"
                    value={placeData.instagram || ''}
                    onChange={(event) => {
                      const instagram = event.target.value;
                      setInstagramError(null);
                      setPlaceData((prev) => (prev ? { ...prev, instagram } : prev));
                      setProposal((prev) =>
                        prev
                          ? { ...prev, place: { ...prev.place, instagram } }
                          : prev
                      );
                    }}
                    placeholder="@nomedaempresa ou https://instagram.com/nomedaempresa"
                    className="w-full pl-9 pr-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
                  />
                </div>

                <button
                  type="button"
                  disabled={pullingInstagram || !placeData.instagram?.trim()}
                  onClick={() => void handlePullInstagramBeforeCreate()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-pink-600 rounded-lg hover:bg-pink-700 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  {pullingInstagram ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Instagram className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {pullingInstagram
                      ? 'Puxando do Instagram...'
                      : 'Puxar fotos do Insta'}
                  </span>
                </button>
              </div>
              {instagramNotice && (
                <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                  {instagramNotice}
                </p>
              )}
              {instagramError && (
                <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400">
                  {instagramError}
                </p>
              )}
              {!instagramNotice && !instagramError && (
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  Preenche $instagram e importa logo/fotos públicas para a galeria antes de criar o site.
                </span>
              )}
            </div>
          </div>

          {/* Dominant Brand Colors Detection & Pre-Creation Palette Bar */}
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-100">
                  <Palette className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
                  <span>
                    {detectingBrandColors
                      ? 'Buscando cores predominantes da marca do cliente…'
                      : brandColorsResult
                        ? `Cores da marca detectadas (${brandColorsResult.sourceLabel}) e aplicadas à prévia`
                        : 'Paleta de cores antes de criar a prévia'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {brandColorNotice
                    ? brandColorNotice
                    : brandColorsResult
                      ? 'Ao clicar em "Criar site", essas cores já serão aplicadas. Clique em qualquer amostra ou ajuste nos seletores.'
                      : 'Você pode buscar as cores pelo site/Instagram acima ou definir as 3 cores manualmente antes de gerar.'}
                </p>
              </div>

              {brandColorsResult && (
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    {brandColorsResult.swatches.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => handleToolbarColorChange('primary', hex)}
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

            <div className="flex flex-wrap items-center gap-4 pt-1 border-t border-slate-200/70 dark:border-slate-700/60">
              {(
                [
                  { key: 'primary', label: 'Cor primária' },
                  { key: 'secondary', label: 'Secundária' },
                  { key: 'tertiary', label: 'Fundo suave' },
                ] as const
              ).map((c) => (
                <label
                  key={c.key}
                  className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  <input
                    type="color"
                    aria-label={c.label}
                    value={colors[c.key]}
                    onChange={(e) => handleToolbarColorChange(c.key, e.target.value)}
                    className="h-7 w-7 rounded border border-slate-300 dark:border-slate-700 cursor-pointer bg-white dark:bg-slate-800"
                  />
                  <span>{c.label}</span>
                  <span className="font-mono text-[11px] text-slate-500">
                    {colors[c.key]}
                  </span>
                </label>
              ))}
            </div>
          </div>

          {/* Found images strip */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Imagens selecionadas ({placeData.photos.length}/12)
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
                dados foram mantidos e você pode puxar do Instagram, gerar imagens com IA ou enviar fotos manualmente.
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
                Nenhuma foto retornada pelo Google Maps. Puxe fotos do Instagram acima ou gere imagens com IA.
              </div>
            )}
          </div>

          {/* Videos Strip BEFORE Creating Site */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Vídeos do site (opcional · {placeData.videos?.length || 0}/6)
              </span>

              <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer">
                <Film className="h-3.5 w-3.5" />
                <span>Enviar vídeo (MP4/WebM)</span>
                <input
                  type="file"
                  accept="video/mp4,video/webm,video/ogg"
                  onChange={handlePreCreateVideoUpload}
                  className="hidden"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="url"
                value={newVideoUrl}
                onChange={(e) => setNewVideoUrl(e.target.value)}
                placeholder="https://www.youtube.com/watch?v=... ou Vimeo / MP4"
                className="flex-1 min-w-[220px] px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
              />
              <button
                type="button"
                onClick={handleAddPreCreateVideoUrl}
                className="px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
              >
                Adicionar vídeo
              </button>
            </div>

            {videoError && (
              <p className="text-xs text-red-700 dark:text-red-400">{videoError}</p>
            )}

            {placeData.videos && placeData.videos.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {placeData.videos.map((videoUrl, idx) => {
                  const parsed = parseSafeVideoSource(videoUrl);
                  return (
                    <div
                      key={`${idx}-${videoUrl.slice(0, 24)}`}
                      className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                    >
                      <Film className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                      <span className="font-medium text-slate-800 dark:text-slate-200">
                        {parsed?.label || 'Vídeo'} {idx + 1}
                      </span>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 max-w-[180px] truncate">
                        {videoUrl.startsWith('data:') ? 'Arquivo local' : videoUrl}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setPlaceData((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  videos: (prev.videos || []).filter(
                                    (_, vIdx) => vIdx !== idx
                                  ),
                                }
                              : prev
                          )
                        }
                        aria-label={`Remover vídeo ${idx + 1}`}
                        className="text-slate-400 hover:text-red-600 cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Template Picker BEFORE clicking Create Site */}
          {renderTemplatePickerCard()}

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

      {/* Step 3: Live Editable Preview + Undo/Redo + Palette + Media Editor + Export + Timed Link */}
      {proposal && (
        <section className="space-y-4">
          {/* Toolbar */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              {/* Undo / Redo Buttons */}
              <div className="flex items-center gap-1 border-r border-slate-200 dark:border-slate-700 pr-3">
                <button
                  type="button"
                  disabled={undoStack.length === 0}
                  onClick={handleUndo}
                  title="Desfazer (Ctrl+Z)"
                  aria-label="Desfazer alteração"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                  <span className="hidden xl:inline">Desfazer</span>
                </button>
                <button
                  type="button"
                  disabled={redoStack.length === 0}
                  onClick={handleRedo}
                  title="Refazer (Ctrl+Y)"
                  aria-label="Refazer alteração"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  <Redo2 className="h-3.5 w-3.5" />
                  <span className="hidden xl:inline">Refazer</span>
                </button>
              </div>

              {/* Layout switcher */}
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Layout:
                </span>
                <select
                  value={selectedLayout}
                  onChange={(e) => handleToolbarLayoutChange(e.target.value as LayoutId)}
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
                      onChange={(e) => handleToolbarColorChange(c.key, e.target.value)}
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
                <span>Editar logo, fotos e vídeos</span>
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
                  videos: proposal.videos || [],
                })}
                className="h-[760px] w-full bg-white"
              />
            </div>
          ) : (
            <EditableLandingPreview
              key={previewRevision}
              place={proposal.place}
              content={proposal.content}
              layout={selectedLayout}
              colors={colors}
              logo={proposal.logo}
              gallery={proposal.gallery}
              videos={proposal.videos || []}
              onContentChange={(nextContent) => {
                if (
                  JSON.stringify(nextContent) !== JSON.stringify(proposal.content)
                ) {
                  pushSnapshotBeforeChange();
                }
                setProposal((prev) =>
                  prev ? { ...prev, content: nextContent } : prev
                );
              }}
            />
          )}

          <MediaEditorModal
            open={mediaModalOpen}
            onClose={() => setMediaModalOpen(false)}
            businessName={proposal.place.name}
            logo={proposal.logo}
            gallery={proposal.gallery}
            videos={proposal.videos || []}
            onChangeLogo={(nextLogo) => {
              pushSnapshotBeforeChange();
              setProposal((prev) => (prev ? { ...prev, logo: nextLogo } : prev));
            }}
            onChangeGallery={(nextGallery) => {
              pushSnapshotBeforeChange();
              setProposal((prev) =>
                prev ? { ...prev, gallery: nextGallery } : prev
              );
            }}
            onChangeVideos={(nextVideos) => {
              pushSnapshotBeforeChange();
              setProposal((prev) =>
                prev ? { ...prev, videos: nextVideos } : prev
              );
            }}
          />
        </section>
      )}
    </div>
  );
}
