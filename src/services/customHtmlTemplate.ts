export interface CustomHtmlTemplateData {
  businessName: string;
  location?: string;
  telephone?: string;
  instagram?: string;
  category?: string;
  rating?: number;
  reviewCount?: number;
  hours?: string;
  website?: string;
  country?: string;
  latitude?: number;
  longitude?: number;
  photos: string[];
}

export const CUSTOM_HTML_EXAMPLE = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>$nomeempresa | Coffee shop</title>
  <style>
    :root { color-scheme: light; font-family: Inter, Arial, sans-serif; }
    * { box-sizing: border-box; }
    body { margin: 0; color: #182333; background: #f5f1e8; }
    header, main, footer { width: min(1080px, calc(100% - 32px)); margin: auto; }
    header { padding: 24px 0; font-weight: 800; letter-spacing: .08em; }
    .hero { display: grid; grid-template-columns: 1fr 1fr; gap: 32px; align-items: center; padding: 44px; border-radius: 24px; background: #fff; }
    h1 { margin: 0 0 16px; font-size: clamp(2.2rem, 6vw, 4rem); line-height: 1.05; }
    p { line-height: 1.7; color: #526174; }
    .button { display: inline-block; margin-top: 16px; padding: 14px 20px; border-radius: 999px; background: #176b50; color: #fff; text-decoration: none; font-weight: 700; }
    .hero img { width: 100%; max-height: 380px; object-fit: cover; border-radius: 18px; }
    .details { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 18px; }
    .badge { padding: 8px 12px; border-radius: 999px; background: #f0eee6; color: #39463d; font-size: .9rem; }
    .gallery { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 14px; margin: 28px 0; }
    .gallery img { width: 100%; height: 200px; object-fit: cover; border-radius: 14px; }
    footer { padding: 26px 0 40px; }
    @media (max-width: 700px) { .hero { grid-template-columns: 1fr; padding: 26px; } }
  </style>
</head>
<body>
  <header>$nomeempresa</header>
  <main>
    <section class="hero">
      <div>
        <p>$categoria · $location</p>
        <h1>Café especial, feito com cuidado</h1>
        <p>Conheça $nomeempresa, uma cafeteria em $location.</p>
        <a class="button" href="tel:$telefone">Ligar: $telefone</a>
        <div class="details">
          <span class="badge">★ $avaliacao · $avaliacoes avaliações</span>
          <span class="badge">$horario</span>
        </div>
      </div>
      <img src="$foto1" alt="Cafeteria $nomeempresa">
    </section>
    <section aria-label="Fotos" class="gallery">
      $fotos
    </section>
  </main>
  <footer>
    <p>$location · $pais</p>
    <a href="$website">Website</a>
    <a href="$instagram" target="_blank" rel="noopener noreferrer">Instagram</a>
    <span>Localização: $latitude, $longitude</span>
  </footer>
</body>
</html>`;

export const CUSTOM_HTML_PREVIEW_DATA: CustomHtmlTemplateData = {
  businessName: 'BUDDIES COFFEE',
  location: '226 E 3rd St, New York, NY 10009',
  telephone: '(212) 203-1918',
  category: 'Coffee shop',
  rating: 4.9,
  reviewCount: 1291,
  hours: 'Open · Closes 4 PM',
  website: 'http://buddiescoffeenyc.com/',
  country: 'United States',
  latitude: 40.722209,
  longitude: -73.98217249999999,
  photos: [
    '/template-samples/coffee-barista.webp',
    '/template-samples/coffee-interior.webp',
    '/template-samples/coffee-espresso.webp',
  ],
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function normalizeInstagram(value?: string): string {
  const input = value?.trim();
  if (!input) return '';
  const username = input.match(/^@?([a-zA-Z0-9._]{1,30})$/)?.[1];
  if (username) return `https://www.instagram.com/${username}/`;

  try {
    const parsed = new URL(input.startsWith('http') ? input : `https://${input}`);
    if (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      /(^|\.)instagram\.com$/i.test(parsed.hostname)
    ) {
      return parsed.toString();
    }
  } catch {
    // Invalid or unsupported values are rendered as an empty string.
  }
  return '';
}

function safeWebUrl(value?: string): string {
  if (!value?.trim()) return '';
  try {
    const parsed = new URL(value.startsWith('http') ? value : `https://${value}`);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
      ? parsed.toString()
      : '';
  } catch {
    return '';
  }
}

function stringifyNumber(value?: number, locale?: string): string {
  return typeof value === 'number' && Number.isFinite(value)
    ? value.toLocaleString(locale || 'en-US', { maximumFractionDigits: 8 })
    : '';
}

function safeImageUrl(value?: string): string {
  const input = value?.trim();
  if (!input) return '';
  if (input.startsWith('/template-samples/')) return input;
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/i.test(input)) {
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

export function renderCustomHtmlTemplate(
  template: string,
  data: CustomHtmlTemplateData
): string {
  const photos = (data.photos || []).map(safeImageUrl).filter(Boolean).slice(0, 12);
  const rating =
    typeof data.rating === 'number' && Number.isFinite(data.rating)
      ? data.rating.toFixed(1)
      : '';
  const reviewCount =
    typeof data.reviewCount === 'number' && Number.isFinite(data.reviewCount)
      ? data.reviewCount.toLocaleString('pt-BR')
      : '';
  const latitude = stringifyNumber(data.latitude);
  const longitude = stringifyNumber(data.longitude);
  const values: Record<string, string> = {
    nomeempresa: escapeHtml(data.businessName || ''),
    location: escapeHtml(data.location || ''),
    telefone: escapeHtml(data.telephone || ''),
    instagram: escapeHtml(normalizeInstagram(data.instagram)),
    categoria: escapeHtml(data.category || ''),
    type: escapeHtml(data.category || ''),
    avaliacao: escapeHtml(rating),
    rating: escapeHtml(rating),
    avaliacoes: escapeHtml(reviewCount),
    reviews: escapeHtml(reviewCount),
    horario: escapeHtml(data.hours || ''),
    open_state: escapeHtml(data.hours || ''),
    website: escapeHtml(safeWebUrl(data.website)),
    pais: escapeHtml(data.country || ''),
    country: escapeHtml(data.country || ''),
    latitude: escapeHtml(latitude),
    longitude: escapeHtml(longitude),
  };

  return template.replace(
    /\$(nomeempresa|location|telefone|instagram|categoria|type|avaliacao|rating|avaliacoes|reviews|horario|open_state|website|pais|country|latitude|longitude|fotos|foto(?:1[0-2]|[1-9]))\b/g,
    (token, key: string) => {
      if (key === 'fotos') {
        return photos
          .map(
            (url, index) =>
              `<img src="${escapeHtml(url)}" alt="Foto ${index + 1} de ${escapeHtml(
                data.businessName || 'estabelecimento'
              )}" loading="lazy">`
          )
          .join('\n');
      }
      if (key.startsWith('foto')) {
        const index = Number(key.slice(4)) - 1;
        return escapeHtml(photos[index] || '');
      }
      return values[key] ?? token;
    }
  );
}
