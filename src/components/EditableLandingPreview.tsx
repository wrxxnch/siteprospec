import { useEffect, useState } from 'react';
import {
  Award,
  BadgeCheck,
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  ExternalLink,
  Globe,
  HeartHandshake,
  MapPin,
  Phone,
  ShieldCheck,
  Sparkles,
  Star,
  ThumbsUp,
  TrendingUp,
  Users,
  Zap,
} from 'lucide-react';
import { parseSafeVideoSource } from '../services/videoEmbed';
import type {
  LandingPageContent,
  LayoutId,
  LogoConfig,
  MapsPlaceData,
  PaletteColors,
} from '../types/siteprospec';
import { getBrandInitials } from './MediaEditorModal';

interface EditableLandingPreviewProps {
  place: MapsPlaceData;
  content: LandingPageContent;
  layout: LayoutId;
  colors: PaletteColors;
  logo: LogoConfig;
  gallery: string[];
  videos?: string[];
  onContentChange: (next: LandingPageContent) => void;
}

function renderFeatureIcon(iconName: string, color: string) {
  const props = { className: 'h-5 w-5 shrink-0', style: { color } };
  switch (iconName) {
    case 'Award':
      return <Award {...props} />;
    case 'BadgeCheck':
      return <BadgeCheck {...props} />;
    case 'CalendarCheck':
      return <CalendarCheck {...props} />;
    case 'Clock':
      return <Clock {...props} />;
    case 'Compass':
      return <Compass {...props} />;
    case 'HeartHandshake':
      return <HeartHandshake {...props} />;
    case 'MapPin':
      return <MapPin {...props} />;
    case 'ShieldCheck':
      return <ShieldCheck {...props} />;
    case 'Sparkles':
      return <Sparkles {...props} />;
    case 'Star':
      return <Star {...props} />;
    case 'ThumbsUp':
      return <ThumbsUp {...props} />;
    case 'TrendingUp':
      return <TrendingUp {...props} />;
    case 'Users':
      return <Users {...props} />;
    default:
      return <Zap {...props} />;
  }
}

export function EditableLandingPreview({
  place,
  content,
  layout,
  colors,
  logo,
  gallery,
  videos = [],
  onContentChange,
}: EditableLandingPreviewProps) {
  const [slideIndex, setSlideIndex] = useState(0);

  useEffect(() => {
    if (gallery.length === 0) {
      setSlideIndex(0);
    } else if (slideIndex >= gallery.length) {
      setSlideIndex(gallery.length - 1);
    }
  }, [gallery.length, slideIndex]);

  const parsedVideos = videos
    .map((raw) => parseSafeVideoSource(raw))
    .filter((v): v is NonNullable<typeof v> => Boolean(v));

  const isGlass = layout === 'glassmorfismo';
  const isBento = layout === 'bento';
  const isSplit = layout === 'hero_dividido';
  const isElegante = layout === 'elegante';
  const isMinimal = layout === 'minimalista';

  const heroImage = gallery[0];

  const surfaceStyle = isGlass
    ? {
        backgroundColor: 'rgba(255, 255, 255, 0.72)',
        backdropFilter: 'blur(14px)',
        borderColor: 'rgba(255, 255, 255, 0.65)',
      }
    : undefined;

  const wrapperStyle = isGlass
    ? {
        background: `linear-gradient(135deg, ${colors.tertiary} 0%, #ffffff 55%, ${colors.tertiary} 100%)`,
      }
    : isMinimal
      ? { backgroundColor: '#ffffff' }
      : { backgroundColor: '#f8fafc' };

  function updateHero(field: keyof LandingPageContent['hero'], val: string) {
    onContentChange({
      ...content,
      hero: { ...content.hero, [field]: val },
    });
  }

  function updateFeature(
    index: number,
    field: 'title' | 'description',
    val: string
  ) {
    const updated = [...content.features] as LandingPageContent['features'];
    updated[index] = { ...updated[index], [field]: val };
    onContentChange({ ...content, features: updated });
  }

  function updateAbout(field: keyof LandingPageContent['about'], val: string) {
    onContentChange({
      ...content,
      about: { ...content.about, [field]: val },
    });
  }

  function updateFooter(val: string) {
    onContentChange({
      ...content,
      footer: { copyright: val },
    });
  }

  return (
    <div
      className="border border-slate-200 dark:border-slate-700 rounded-xl overflow-hidden shadow-sm text-slate-900"
      style={wrapperStyle}
    >
      {/* Inline editing hint */}
      <div className="px-4 py-2 bg-slate-900 dark:bg-slate-950 text-white text-[11px] flex items-center justify-between border-b border-slate-800">
        <span>
          Prévia interativa editável — clique em qualquer título ou texto abaixo para
          ajustar diretamente.
        </span>
        <span className="font-mono text-slate-300">{layout}</span>
      </div>

      {/* Preview Header */}
      <header
        className="px-6 py-4 border-b flex items-center justify-between gap-6"
        style={{
          borderColor: isGlass ? 'rgba(15,23,42,0.08)' : '#e2e8f0',
          backgroundColor: isGlass ? 'rgba(255,255,255,0.65)' : '#ffffff',
          backdropFilter: isGlass ? 'blur(12px)' : undefined,
        }}
      >
        <div className="flex items-center gap-3 min-w-0">
          {logo.url ? (
            <img
              src={logo.url}
              alt={`Logo ${place.name}`}
              referrerPolicy="no-referrer"
              className="h-9 w-9 rounded-lg object-contain border border-slate-200 bg-white p-0.5 shrink-0"
            />
          ) : (
            <div
              className="h-9 w-9 rounded-lg flex items-center justify-center font-display text-xs font-bold text-white shrink-0"
              style={{ backgroundColor: colors.primary }}
            >
              {getBrandInitials(place.name)}
            </div>
          )}
          <span
            className="font-display text-base font-bold truncate"
            style={{ color: colors.secondary }}
          >
            {place.name}
          </span>
        </div>

        <nav className="hidden md:flex items-center gap-6 text-xs font-medium text-slate-600">
          <a href="#preview-recursos" className="hover:text-slate-900">
            Diferenciais
          </a>
          {gallery.length > 0 && (
            <a href="#preview-galeria" className="hover:text-slate-900">
              Galeria
            </a>
          )}
          {parsedVideos.length > 0 && (
            <a href="#preview-videos" className="hover:text-slate-900">
              Vídeos
            </a>
          )}
          <a href="#preview-sobre" className="hover:text-slate-900">
            Sobre
          </a>
          <a href="#preview-contato" className="hover:text-slate-900">
            Contato
          </a>
        </nav>

        <a
          href="#preview-contato"
          className="px-4 py-2 text-xs font-semibold text-white rounded-lg shrink-0 whitespace-nowrap"
          style={{ backgroundColor: colors.primary }}
        >
          {content.hero.ctaText}
        </a>
      </header>

      {/* Hero Section */}
      <section
        className="px-6 py-12 md:py-16"
        style={
          !isGlass && !isMinimal
            ? {
                background: `linear-gradient(180deg, ${colors.tertiary} 0%, rgba(255,255,255,0) 100%)`,
              }
            : undefined
        }
      >
        <div
          className={`max-w-5xl mx-auto ${
            isSplit
              ? 'grid grid-cols-1 lg:grid-cols-12 gap-8 items-center'
              : 'max-w-3xl text-center space-y-6'
          }`}
        >
          <div className={isSplit ? 'lg:col-span-6 space-y-5 text-left' : 'space-y-5'}>
            {place.category && (
              <div
                className="text-xs font-semibold tracking-wide"
                style={{ color: colors.primary }}
              >
                {place.category}
                {place.rating !== undefined && ` · ${place.rating} ★ no Google Maps`}
              </div>
            )}

            <h1
              contentEditable
              suppressContentEditableWarning
              onBlur={(e) =>
                updateHero('title', e.currentTarget.textContent || content.hero.title)
              }
              className={`font-display text-3xl md:text-4xl font-bold tracking-tight outline-none focus:ring-2 focus:ring-blue-500/40 rounded px-1 -mx-1 ${
                isElegante ? 'leading-snug' : 'leading-tight'
              }`}
              style={{ color: colors.secondary }}
            >
              {content.hero.title}
            </h1>

            <p
              contentEditable
              suppressContentEditableWarning
              onBlur={(e) =>
                updateHero(
                  'subtitle',
                  e.currentTarget.textContent || content.hero.subtitle
                )
              }
              className="text-base text-slate-600 leading-relaxed outline-none focus:ring-2 focus:ring-blue-500/40 rounded px-1 -mx-1"
            >
              {content.hero.subtitle}
            </p>

            <div className={isSplit ? 'pt-1' : 'pt-1 flex justify-center'}>
              <span
                contentEditable
                suppressContentEditableWarning
                onBlur={(e) =>
                  updateHero(
                    'ctaText',
                    e.currentTarget.textContent || content.hero.ctaText
                  )
                }
                className="inline-block px-6 py-3 text-sm font-semibold text-white rounded-lg outline-none focus:ring-2 focus:ring-blue-300"
                style={{ backgroundColor: colors.primary }}
              >
                {content.hero.ctaText}
              </span>
            </div>
          </div>

          {isSplit && (
            <div className="lg:col-span-6">
              {heroImage ? (
                <img
                  src={heroImage}
                  alt={place.name}
                  referrerPolicy="no-referrer"
                  className="w-full aspect-[16/10] object-cover rounded-xl border border-slate-200 shadow-sm"
                />
              ) : (
                <div
                  className="w-full aspect-[16/10] rounded-xl border border-slate-200 flex items-center justify-center p-6 text-center text-xs text-slate-500"
                  style={{ backgroundColor: colors.tertiary }}
                >
                  Adicione uma foto na galeria para destacar o Hero dividido
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* 3 Features Section */}
      <section id="preview-recursos" className="px-6 py-12 max-w-5xl mx-auto">
        <div
          className={`grid gap-4 ${
            isBento
              ? 'grid-cols-1 md:grid-cols-4'
              : 'grid-cols-1 md:grid-cols-3'
          }`}
        >
          {content.features.map((feat, idx) => (
            <div
              key={idx}
              style={surfaceStyle}
              className={`p-6 rounded-xl border transition-colors ${
                isBento && idx === 0 ? 'md:col-span-2' : ''
              } ${
                isGlass
                  ? 'shadow-sm'
                  : isMinimal
                    ? 'bg-white border-slate-200'
                    : 'bg-white border-slate-200'
              }`}
            >
              <div
                className="h-10 w-10 rounded-lg flex items-center justify-center mb-4"
                style={{ backgroundColor: colors.tertiary }}
              >
                {renderFeatureIcon(feat.iconName, colors.primary)}
              </div>
              <h3
                contentEditable
                suppressContentEditableWarning
                onBlur={(e) =>
                  updateFeature(idx, 'title', e.currentTarget.textContent || feat.title)
                }
                className="font-display text-base font-bold outline-none focus:ring-2 focus:ring-blue-500/40 rounded px-1 -mx-1"
                style={{ color: colors.secondary }}
              >
                {feat.title}
              </h3>
              <p
                contentEditable
                suppressContentEditableWarning
                onBlur={(e) =>
                  updateFeature(
                    idx,
                    'description',
                    e.currentTarget.textContent || feat.description
                  )
                }
                className="mt-2 text-sm text-slate-600 leading-relaxed outline-none focus:ring-2 focus:ring-blue-500/40 rounded px-1 -mx-1"
              >
                {feat.description}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Gallery Carousel Section */}
      {gallery.length > 0 && (
        <section id="preview-galeria" className="px-6 py-12 max-w-5xl mx-auto space-y-4">
          <div className="flex items-center justify-between">
            <h2
              className="font-display text-xl font-bold"
              style={{ color: colors.secondary }}
            >
              Galeria de Fotos
            </h2>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {slideIndex + 1} / {gallery.length}
            </span>
          </div>

          <div
            className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100"
            style={surfaceStyle}
          >
            <img
              src={gallery[slideIndex]}
              alt={`${place.name} - foto ${slideIndex + 1}`}
              referrerPolicy="no-referrer"
              className="w-full h-[320px] md:h-[420px] object-cover"
            />

            {gallery.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    setSlideIndex((prev) =>
                      prev === 0 ? gallery.length - 1 : prev - 1
                    )
                  }
                  aria-label="Foto anterior"
                  className="absolute left-3 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-white/90 border border-slate-200 text-slate-900 flex items-center justify-center hover:bg-white cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSlideIndex((prev) =>
                      prev === gallery.length - 1 ? 0 : prev + 1
                    )
                  }
                  aria-label="Próxima foto"
                  className="absolute right-3 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-white/90 border border-slate-200 text-slate-900 flex items-center justify-center hover:bg-white cursor-pointer"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </>
            )}
          </div>

          {gallery.length > 1 && (
            <div className="flex items-center justify-center gap-2 pt-1">
              {gallery.map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setSlideIndex(idx)}
                  aria-label={`Ir para foto ${idx + 1}`}
                  className="h-2.5 rounded-full transition-all cursor-pointer"
                  style={{
                    width: slideIndex === idx ? '24px' : '10px',
                    backgroundColor:
                      slideIndex === idx ? colors.primary : '#cbd5e1',
                  }}
                />
              ))}
            </div>
          )}
        </section>
      )}

      {/* Videos Section */}
      {parsedVideos.length > 0 && (
        <section id="preview-videos" className="px-6 py-12 max-w-5xl mx-auto space-y-4">
          <div className="flex items-center justify-between">
            <h2
              className="font-display text-xl font-bold"
              style={{ color: colors.secondary }}
            >
              Vídeos
            </h2>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {parsedVideos.length} vídeo{parsedVideos.length > 1 ? 's' : ''}
            </span>
          </div>

          <div
            className={`grid grid-cols-1 ${
              parsedVideos.length > 1 ? 'md:grid-cols-2' : ''
            } gap-4`}
          >
            {parsedVideos.map((v, idx) => (
              <div
                key={`${idx}-${v.src.slice(0, 24)}`}
                style={surfaceStyle}
                className="rounded-xl overflow-hidden border border-slate-200 bg-slate-900"
              >
                {v.kind === 'iframe' ? (
                  <div className="aspect-video w-full">
                    <iframe
                      src={v.src}
                      title={`${place.name} - vídeo ${idx + 1}`}
                      className="w-full h-full border-0"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                      loading="lazy"
                      referrerPolicy="strict-origin-when-cross-origin"
                    />
                  </div>
                ) : (
                  <video
                    src={v.src}
                    controls
                    playsInline
                    preload="metadata"
                    className="w-full max-h-[380px] object-cover"
                  />
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Real Reviews Section (when available from Google Maps) */}
      {(place.rating !== undefined || place.reviews.length > 0) && (
        <section className="px-6 py-12 max-w-5xl mx-auto space-y-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2
              className="font-display text-xl font-bold"
              style={{ color: colors.secondary }}
            >
              Avaliações de Clientes
            </h2>
            {place.rating !== undefined && (
              <div className="text-sm font-medium text-slate-700 tabular-nums">
                Nota {place.rating} / 5
                {place.reviewsCount !== undefined &&
                  ` · ${place.reviewsCount} avaliações no Google Maps`}
              </div>
            )}
          </div>

          {place.reviews.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {place.reviews.slice(0, 3).map((rev, idx) => (
                <div
                  key={idx}
                  style={surfaceStyle}
                  className="p-5 bg-white border border-slate-200 rounded-xl space-y-2.5"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-900">
                      {rev.author}
                    </span>
                    {rev.rating !== undefined && (
                      <span
                        className="font-mono font-semibold"
                        style={{ color: colors.primary }}
                      >
                        {rev.rating} ★
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    "{rev.text}"
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* About & Contact Split */}
      <section className="px-6 py-12 max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-12 gap-6">
        <div
          id="preview-sobre"
          style={surfaceStyle}
          className="md:col-span-7 p-6 bg-white border border-slate-200 rounded-xl space-y-3"
        >
          <h2
            contentEditable
            suppressContentEditableWarning
            onBlur={(e) =>
              updateAbout('title', e.currentTarget.textContent || content.about.title)
            }
            className="font-display text-xl font-bold outline-none focus:ring-2 focus:ring-blue-500/40 rounded px-1 -mx-1"
            style={{ color: colors.secondary }}
          >
            {content.about.title}
          </h2>
          <p
            contentEditable
            suppressContentEditableWarning
            onBlur={(e) =>
              updateAbout('text', e.currentTarget.textContent || content.about.text)
            }
            className="text-sm text-slate-600 leading-relaxed outline-none focus:ring-2 focus:ring-blue-500/40 rounded px-1 -mx-1"
          >
            {content.about.text}
          </p>
        </div>

        <div
          id="preview-contato"
          style={surfaceStyle}
          className="md:col-span-5 p-6 bg-white border border-slate-200 rounded-xl space-y-3.5"
        >
          <h2
            className="font-display text-lg font-bold"
            style={{ color: colors.secondary }}
          >
            Contato e Localização
          </h2>
          <div className="space-y-2.5 text-xs text-slate-600">
            {place.address && (
              <div className="flex items-start gap-2">
                <MapPin
                  className="h-4 w-4 shrink-0 mt-0.5"
                  style={{ color: colors.primary }}
                />
                <span>{place.address}</span>
              </div>
            )}
            {place.phone && (
              <div className="flex items-center gap-2">
                <Phone
                  className="h-4 w-4 shrink-0"
                  style={{ color: colors.primary }}
                />
                <span>{place.phone}</span>
              </div>
            )}
            {place.website && (
              <div className="flex items-center gap-2">
                <Globe
                  className="h-4 w-4 shrink-0"
                  style={{ color: colors.primary }}
                />
                <span className="truncate">{place.website}</span>
              </div>
            )}
            {place.hours && (
              <div className="flex items-center gap-2">
                <Clock
                  className="h-4 w-4 shrink-0"
                  style={{ color: colors.primary }}
                />
                <span>{place.hours}</span>
              </div>
            )}
          </div>

          <a
            href={place.mapsUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-xs font-semibold hover:underline pt-1"
            style={{ color: colors.primary }}
          >
            <span>Abrir localização no Google Maps</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </section>

      {/* Footer */}
      <footer
        className="px-6 py-6 text-center text-xs text-white/90"
        style={{ backgroundColor: colors.secondary }}
      >
        <span
          contentEditable
          suppressContentEditableWarning
          onBlur={(e) =>
            updateFooter(e.currentTarget.textContent || content.footer.copyright)
          }
          className="outline-none focus:ring-2 focus:ring-white/40 rounded px-2 py-0.5"
        >
          {content.footer.copyright}
        </span>
      </footer>
    </div>
  );
}
