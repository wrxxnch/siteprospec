import type { GeneratedSiteProposal } from '../types/siteprospec.js';
import { getBrandInitials } from '../utils/format.js';
import { renderCustomHtmlTemplate } from './customHtmlTemplate.js';
import { renderVideoHtmlBlock, sanitizeVideoUrls } from './videoEmbed.js';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeHref(url: string | undefined): string {
  if (!url) return '#contato';
  try {
    const parsed = new URL(url.startsWith('http') ? url : `https://${url}`);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    // fallback
  }
  return '#contato';
}

function safeImageUrl(value: string | null | undefined): string {
  const raw = value?.trim();
  if (!raw) return '';
  if (raw.startsWith('/template-samples/')) return raw;
  const input = raw.startsWith('//') ? `https:${raw}` : raw;
  if (/^data:image\/(png|jpeg|jpg|webp|gif|avif);base64,[a-zA-Z0-9+/=]+$/i.test(input)) {
    return input;
  }
  try {
    const parsed = new URL(input);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
      ? parsed.toString()
      : '';
  } catch {
    return '';
  }
}

function safeColor(value: string | undefined, fallback: string): string {
  const trimmed = value?.trim() || '';
  return /^#[0-9a-fA-F]{3,8}$/.test(trimmed) ? trimmed : fallback;
}

function getInlineSvgIcon(iconName: string, color: string): string {
  const common = `width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="${escapeHtml(
    color
  )}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`;
  switch (iconName) {
    case 'Award':
      return `<svg ${common}><circle cx="12" cy="8" r="6"/><path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11"/></svg>`;
    case 'MapPin':
      return `<svg ${common}><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>`;
    case 'Clock':
      return `<svg ${common}><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`;
    case 'ShieldCheck':
      return `<svg ${common}><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></svg>`;
    case 'Star':
      return `<svg ${common}><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;
    default:
      return `<svg ${common}><path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/></svg>`;
  }
}

export function buildStandaloneHtml(proposal: GeneratedSiteProposal): string {
  const safeGallery = (proposal.gallery || [])
    .map((u) => safeImageUrl(u))
    .filter(Boolean)
    .slice(0, 12);
  const safeVideos = sanitizeVideoUrls(proposal.videos || [], 6);

  if (proposal.htmlTemplate?.trim()) {
    return renderCustomHtmlTemplate(proposal.htmlTemplate, {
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
      photos: safeGallery,
      videos: safeVideos,
    });
  }

  const { place, content, layout, logo, mode, firebaseSnippet } = proposal;
  const colors = {
    primary: safeColor(proposal.colors?.primary, '#1D4ED8'),
    secondary: safeColor(proposal.colors?.secondary, '#0F172A'),
    tertiary: safeColor(proposal.colors?.tertiary, '#EFF6FF'),
  };
  const gallery = safeGallery;
  const safeLogoUrl = safeImageUrl(logo?.url);

  const isGlass = layout === 'glassmorfismo';
  const isBento = layout === 'bento';
  const isSplit = layout === 'hero_dividido';
  const isMinimal = layout === 'minimalista';

  const bodyBg = isGlass
    ? `background: linear-gradient(135deg, ${colors.tertiary} 0%, #ffffff 55%, ${colors.tertiary} 100%);`
    : isMinimal
      ? 'background-color: #ffffff;'
      : 'background-color: #f8fafc;';

  const cardClass = isGlass
    ? 'bg-white/75 backdrop-blur-md border border-white/70 shadow-sm'
    : 'bg-white border border-slate-200';

  const logoHtml = safeLogoUrl
    ? `<img src="${escapeHtml(safeLogoUrl)}" alt="${escapeHtml(
        place.name
      )}" referrerpolicy="no-referrer" class="h-9 w-9 rounded-lg object-contain border border-slate-200 bg-white p-0.5 shrink-0" />`
    : `<div class="h-9 w-9 rounded-lg flex items-center justify-center font-bold text-xs text-white shrink-0" style="background-color:${escapeHtml(
        colors.primary
      )}">${escapeHtml(getBrandInitials(place.name))}</div>`;

  const heroMediaHtml =
    isSplit && gallery[0]
      ? `<div class="lg:col-span-6"><img src="${escapeHtml(
          gallery[0]
        )}" alt="${escapeHtml(
          place.name
        )}" referrerpolicy="no-referrer" class="w-full aspect-[16/10] object-cover rounded-xl border border-slate-200 shadow-sm" /></div>`
      : '';

  const featuresHtml = content.features
    .map(
      (feat, idx) => `
      <div class="p-6 rounded-xl ${cardClass} ${
        isBento && idx === 0 ? 'md:col-span-2' : ''
      }">
        <div class="h-10 w-10 rounded-lg flex items-center justify-center mb-4" style="background-color:${escapeHtml(
          colors.tertiary
        )}">
          ${getInlineSvgIcon(feat.iconName, colors.primary)}
        </div>
        <h3 class="text-base font-bold" style="color:${escapeHtml(
          colors.secondary
        )}">${escapeHtml(feat.title)}</h3>
        <p class="mt-2 text-sm text-slate-600 leading-relaxed">${escapeHtml(
          feat.description
        )}</p>
      </div>`
    )
    .join('\n');

  const galleryHtml =
    gallery.length > 0
      ? `
    <section id="galeria" class="px-6 py-12 max-w-5xl mx-auto space-y-4">
      <div class="flex items-center justify-between">
        <h2 class="text-xl font-bold" style="color:${escapeHtml(
          colors.secondary
        )}">Galeria de Fotos</h2>
        <span id="carousel-counter" class="font-mono text-xs text-slate-500">1 / ${
          gallery.length
        }</span>
      </div>
      <div class="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
        <img id="carousel-img" src="${escapeHtml(gallery[0])}" alt="${escapeHtml(
          place.name
        )}" referrerpolicy="no-referrer" class="w-full h-[320px] md:h-[420px] object-cover" />
        ${
          gallery.length > 1
            ? `<button id="carousel-prev" type="button" aria-label="Foto anterior" class="absolute left-3 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-white/90 border border-slate-200 text-slate-900 flex items-center justify-center hover:bg-white cursor-pointer">&#8249;</button>
               <button id="carousel-next" type="button" aria-label="Próxima foto" class="absolute right-3 top-1/2 -translate-y-1/2 h-9 w-9 rounded-full bg-white/90 border border-slate-200 text-slate-900 flex items-center justify-center hover:bg-white cursor-pointer">&#8250;</button>`
            : ''
        }
      </div>
      ${
        gallery.length > 1
          ? `<div id="carousel-dots" class="flex items-center justify-center gap-2 pt-1"></div>`
          : ''
      }
    </section>`
      : '';

  const videosHtml =
    safeVideos.length > 0
      ? `
    <section id="videos" class="px-6 py-12 max-w-5xl mx-auto space-y-4">
      <div class="flex items-center justify-between">
        <h2 class="text-xl font-bold" style="color:${escapeHtml(
          colors.secondary
        )}">Vídeos</h2>
        <span class="font-mono text-xs text-slate-500">${safeVideos.length} vídeo${
          safeVideos.length > 1 ? 's' : ''
        }</span>
      </div>
      <div class="grid grid-cols-1 ${
        safeVideos.length > 1 ? 'md:grid-cols-2' : ''
      } gap-4">
        ${safeVideos
          .map((videoUrl, index) =>
            renderVideoHtmlBlock(
              videoUrl,
              `${place.name} - vídeo ${index + 1}`
            )
          )
          .filter(Boolean)
          .join('\n')}
      </div>
    </section>`
      : '';

  const reviewsHtml =
    place.rating !== undefined || place.reviews.length > 0
      ? `
    <section class="px-6 py-12 max-w-5xl mx-auto space-y-5">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <h2 class="text-xl font-bold" style="color:${escapeHtml(
          colors.secondary
        )}">Avaliações de Clientes</h2>
        ${
          place.rating !== undefined
            ? `<div class="text-sm font-medium text-slate-700">Nota ${place.rating} / 5${
                place.reviewsCount !== undefined
                  ? ` · ${place.reviewsCount} avaliações no Google Maps`
                  : ''
              }</div>`
            : ''
        }
      </div>
      ${
        place.reviews.length > 0
          ? `<div class="grid grid-cols-1 md:grid-cols-3 gap-4">
              ${place.reviews
                .slice(0, 3)
                .map(
                  (r) => `<div class="p-5 rounded-xl ${cardClass} space-y-2.5">
                    <div class="flex items-center justify-between text-xs">
                      <span class="font-semibold text-slate-900">${escapeHtml(
                        r.author
                      )}</span>
                      ${
                        r.rating !== undefined
                          ? `<span class="font-mono font-semibold" style="color:${escapeHtml(
                              colors.primary
                            )}">${r.rating} ★</span>`
                          : ''
                      }
                    </div>
                    <p class="text-xs text-slate-600 leading-relaxed">"${escapeHtml(
                      r.text
                    )}"</p>
                  </div>`
                )
                .join('\n')}
            </div>`
          : ''
      }
    </section>`
      : '';

  const carouselScript =
    gallery.length > 1
      ? `<script>
(function(){
  var images = ${JSON.stringify(gallery)};
  var primary = ${JSON.stringify(colors.primary)};
  var idx = 0;
  var imgEl = document.getElementById('carousel-img');
  var counterEl = document.getElementById('carousel-counter');
  var dotsEl = document.getElementById('carousel-dots');
  function render(){
    if(imgEl) imgEl.src = images[idx];
    if(counterEl) counterEl.textContent = (idx + 1) + ' / ' + images.length;
    if(dotsEl){
      dotsEl.innerHTML = '';
      images.forEach(function(_, i){
        var b = document.createElement('button');
        b.type = 'button';
        b.setAttribute('aria-label', 'Foto ' + (i + 1));
        b.style.height = '10px';
        b.style.borderRadius = '9999px';
        b.style.border = 'none';
        b.style.cursor = 'pointer';
        b.style.width = i === idx ? '24px' : '10px';
        b.style.backgroundColor = i === idx ? primary : '#cbd5e1';
        b.onclick = function(){ idx = i; render(); };
        dotsEl.appendChild(b);
      });
    }
  }
  var prev = document.getElementById('carousel-prev');
  var next = document.getElementById('carousel-next');
  if(prev) prev.onclick = function(){ idx = idx === 0 ? images.length - 1 : idx - 1; render(); };
  if(next) next.onclick = function(){ idx = idx === images.length - 1 ? 0 : idx + 1; render(); };
  render();
})();
</script>`
      : '';

  // Include user-provided Firebase snippet ONLY in "definitivo" mode
  const firebaseBlock =
    mode === 'definitivo' && firebaseSnippet.trim()
      ? `\n<!-- Firebase SDK / Configuração informada pelo usuário -->\n${
          firebaseSnippet.includes('<script')
            ? firebaseSnippet.trim()
            : `<script type="module">\n${firebaseSnippet.trim()}\n</script>`
        }\n`
      : '';

  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(place.name)}</title>
  <script src="https://cdn.tailwindcss.com"></script>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet" />
  <style>
    body { font-family: 'DM Sans', sans-serif; ${bodyBg} }
    h1, h2, h3 { font-family: 'Plus Jakarta Sans', sans-serif; }
  </style>
</head>
<body class="text-slate-900 antialiased">
  <header class="px-6 py-4 border-b border-slate-200/80 bg-white/80 backdrop-blur-md">
    <div class="max-w-5xl mx-auto flex items-center justify-between gap-6">
      <div class="flex items-center gap-3 min-w-0">
        ${logoHtml}
        <span class="font-bold text-base truncate" style="color:${escapeHtml(
          colors.secondary
        )}">${escapeHtml(place.name)}</span>
      </div>
      <nav class="hidden md:flex items-center gap-6 text-xs font-medium text-slate-600">
        <a href="#recursos" class="hover:text-slate-900">Diferenciais</a>
        ${gallery.length > 0 ? '<a href="#galeria" class="hover:text-slate-900">Galeria</a>' : ''}
        ${safeVideos.length > 0 ? '<a href="#videos" class="hover:text-slate-900">Vídeos</a>' : ''}
        <a href="#sobre" class="hover:text-slate-900">Sobre</a>
        <a href="#contato" class="hover:text-slate-900">Contato</a>
      </nav>
      <a href="#contato" class="px-4 py-2 text-xs font-semibold text-white rounded-lg shrink-0" style="background-color:${escapeHtml(
        colors.primary
      )}">${escapeHtml(content.hero.ctaText)}</a>
    </div>
  </header>

  <section class="px-6 py-12 md:py-16" ${
    !isGlass && !isMinimal
      ? `style="background: linear-gradient(180deg, ${escapeHtml(
          colors.tertiary
        )} 0%, rgba(255,255,255,0) 100%);"`
      : ''
  }>
    <div class="max-w-5xl mx-auto ${
      isSplit
        ? 'grid grid-cols-1 lg:grid-cols-12 gap-8 items-center'
        : 'max-w-3xl text-center space-y-5'
    }">
      <div class="${isSplit ? 'lg:col-span-6 space-y-5 text-left' : 'space-y-5'}">
        ${
          place.category
            ? `<div class="text-xs font-semibold" style="color:${escapeHtml(
                colors.primary
              )}">${escapeHtml(place.category)}${
                place.rating !== undefined ? ` · ${place.rating} ★ no Google Maps` : ''
              }</div>`
            : ''
        }
        <h1 class="text-3xl md:text-4xl font-bold tracking-tight" style="color:${escapeHtml(
          colors.secondary
        )}">${escapeHtml(content.hero.title)}</h1>
        <p class="text-base text-slate-600 leading-relaxed">${escapeHtml(
          content.hero.subtitle
        )}</p>
        <div class="pt-1">
          <a href="#contato" class="inline-block px-6 py-3 text-sm font-semibold text-white rounded-lg" style="background-color:${escapeHtml(
            colors.primary
          )}">${escapeHtml(content.hero.ctaText)}</a>
        </div>
      </div>
      ${heroMediaHtml}
    </div>
  </section>

  <section id="recursos" class="px-6 py-12 max-w-5xl mx-auto">
    <div class="grid gap-4 ${
      isBento ? 'grid-cols-1 md:grid-cols-4' : 'grid-cols-1 md:grid-cols-3'
    }">
      ${featuresHtml}
    </div>
  </section>

  ${galleryHtml}
  ${videosHtml}
  ${reviewsHtml}

  <section class="px-6 py-12 max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-12 gap-6">
    <div id="sobre" class="md:col-span-7 p-6 rounded-xl ${cardClass} space-y-3">
      <h2 class="text-xl font-bold" style="color:${escapeHtml(
        colors.secondary
      )}">${escapeHtml(content.about.title)}</h2>
      <p class="text-sm text-slate-600 leading-relaxed">${escapeHtml(
        content.about.text
      )}</p>
    </div>

    <div id="contato" class="md:col-span-5 p-6 rounded-xl ${cardClass} space-y-3.5">
      <h2 class="text-lg font-bold" style="color:${escapeHtml(
        colors.secondary
      )}">Contato e Localização</h2>
      <div class="space-y-2 text-xs text-slate-600">
        ${place.address ? `<p><strong>Endereço:</strong> ${escapeHtml(place.address)}</p>` : ''}
        ${place.phone ? `<p><strong>Telefone:</strong> ${escapeHtml(place.phone)}</p>` : ''}
        ${
          place.website
            ? `<p><strong>Site:</strong> <a href="${escapeHtml(
                safeHref(place.website)
              )}" target="_blank" rel="noreferrer" class="underline">${escapeHtml(
                place.website
              )}</a></p>`
            : ''
        }
        ${place.hours ? `<p><strong>Horário:</strong> ${escapeHtml(place.hours)}</p>` : ''}
      </div>
      <a href="${escapeHtml(
        safeHref(place.mapsUrl)
      )}" target="_blank" rel="noreferrer" class="inline-block text-xs font-semibold underline" style="color:${escapeHtml(
        colors.primary
      )}">Abrir no Google Maps</a>
    </div>
  </section>

  <footer class="px-6 py-6 text-center text-xs text-white/90" style="background-color:${escapeHtml(
    colors.secondary
  )}">
    ${escapeHtml(content.footer.copyright)}
  </footer>
  ${carouselScript}${firebaseBlock}
</body>
</html>`;
}
