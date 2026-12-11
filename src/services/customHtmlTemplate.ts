import type { HtmlTemplateExample } from '../types/siteprospec.js';
import {
  parseSafeVideoSource,
  renderVideoHtmlBlock,
  sanitizeVideoUrls,
} from './videoEmbed.js';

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
  photos: string[];
  videos?: string[];
}

export const CUSTOM_HTML_EXAMPLE = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>$nomeempresa | $categoria</title>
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
    footer { padding: 26px 0 40px; display: flex; flex-wrap: wrap; gap: 16px; align-items: center; justify-content: space-between; color: #526174; font-size: .9rem; }
    footer a { color: #176b50; font-weight: 600; text-decoration: none; }
    @media (max-width: 700px) { .hero { grid-template-columns: 1fr; padding: 26px; } }
  </style>
</head>
<body>
  <header>$nomeempresa</header>
  <main>
    <section class="hero">
      <div>
        <p>$categoria · $location</p>
        <h1>Experiência acolhedora e atendimento que conquista.</h1>
        <p>Conheça $nomeempresa em $location.</p>
        <a class="button" href="tel:$telefone">Ligar: $telefone</a>
        <div class="details">
          <span class="badge">★ $avaliacao · $avaliacoes avaliações</span>
          <span class="badge">$horario</span>
        </div>
      </div>
      <img src="$foto1" alt="Foto principal de $nomeempresa" referrerpolicy="no-referrer">
    </section>
    <section aria-label="Fotos" class="gallery">
      $fotos
    </section>
  </main>
  <footer>
    <span>$nomeempresa · $location · $pais</span>
    <div>
      <a href="$website" target="_blank" rel="noopener noreferrer">Website</a> ·
      <a href="$instagram" target="_blank" rel="noopener noreferrer">Instagram</a>
    </div>
  </footer>
</body>
</html>`;

export const DEFAULT_HTML_EXAMPLES: HtmlTemplateExample[] = [
  {
    id: 'example-buddies-coffee',
    name: 'Cafeteria & Gastronomia — Editorial Claro',
    description:
      'Página quente e editorial com destaque para foto principal, avaliação e galeria com $fotos.',
    html: CUSTOM_HTML_EXAMPLE,
  },
  {
    id: 'example-clinica-saude',
    name: 'Clínica & Saúde — Confiança e Agendamento',
    description:
      'Layout limpo com barra superior, diferenciais do atendimento e botões diretos de ligação e site.',
    html: `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>$nomeempresa | $categoria</title>
  <style>
    :root { color-scheme: light; font-family: Inter, system-ui, sans-serif; --brand: #1d4ed8; --ink: #0f172a; --muted: #475569; --surface: #f8fafc; }
    * { box-sizing: border-box; }
    body { margin: 0; background: var(--surface); color: var(--ink); line-height: 1.6; }
    .container { width: min(1100px, calc(100% - 32px)); margin: auto; }
    header { background: #fff; border-bottom: 1px solid #e2e8f0; }
    .nav { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; padding: 18px 0; }
    .brand { font-weight: 800; font-size: 1.1rem; color: var(--ink); }
    .nav-cta { padding: 10px 18px; border-radius: 10px; background: var(--brand); color: #fff; text-decoration: none; font-weight: 700; font-size: .9rem; }
    .hero { display: grid; grid-template-columns: 1.15fr .85fr; gap: 36px; align-items: center; padding: 52px 0; }
    .tag { display: inline-block; font-size: .8rem; font-weight: 700; text-transform: uppercase; letter-spacing: .08em; color: var(--brand); margin-bottom: 12px; }
    h1 { margin: 0 0 16px; font-size: clamp(2rem, 4.5vw, 3.25rem); line-height: 1.1; letter-spacing: -.03em; }
    .lead { color: var(--muted); font-size: 1.05rem; margin: 0 0 24px; }
    .actions { display: flex; flex-wrap: wrap; gap: 12px; }
    .btn-primary { padding: 13px 22px; border-radius: 10px; background: var(--brand); color: #fff; text-decoration: none; font-weight: 700; }
    .btn-outline { padding: 13px 22px; border-radius: 10px; border: 1px solid #cbd5e1; background: #fff; color: var(--ink); text-decoration: none; font-weight: 600; }
    .hero-card { background: #fff; border: 1px solid #e2e8f0; border-radius: 20px; padding: 14px; box-shadow: 0 12px 30px rgba(15, 23, 42, .06); }
    .hero-card img { width: 100%; height: 320px; object-fit: cover; border-radius: 14px; display: block; }
    .metrics { display: grid; grid-template-columns: repeat(3, 1fr); gap: 16px; margin-bottom: 48px; }
    .metric { background: #fff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 20px; }
    .metric strong { display: block; font-size: 1.35rem; color: var(--ink); margin-bottom: 4px; }
    .metric span { font-size: .9rem; color: var(--muted); }
    .gallery { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 16px; margin-bottom: 56px; }
    .gallery img { width: 100%; height: 220px; object-fit: cover; border-radius: 14px; border: 1px solid #e2e8f0; }
    footer { background: #0f172a; color: #cbd5e1; padding: 32px 0; font-size: .9rem; }
    .foot { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 16px; }
    footer a { color: #93c5fd; text-decoration: none; }
    @media (max-width: 780px) { .hero, .metrics { grid-template-columns: 1fr; } }
  </style>
</head>
<body>
  <header>
    <div class="container nav">
      <div class="brand">$nomeempresa</div>
      <a class="nav-cta" href="tel:$telefone">Agendar pelo telefone</a>
    </div>
  </header>
  <main class="container">
    <section class="hero">
      <div>
        <span class="tag">$categoria</span>
        <h1>Cuidado especializado e atendimento transparente.</h1>
        <p class="lead">Atendemos em $location com foco em acolhimento, pontualidade e excelência em cada etapa.</p>
        <div class="actions">
          <a class="btn-primary" href="tel:$telefone">Ligar: $telefone</a>
          <a class="btn-outline" href="$website" target="_blank" rel="noopener noreferrer">Acessar site</a>
          <a class="btn-outline" href="$instagram" target="_blank" rel="noopener noreferrer">Instagram</a>
        </div>
      </div>
      <div class="hero-card">
        <img src="$foto1" alt="Estrutura de $nomeempresa" referrerpolicy="no-referrer">
      </div>
    </section>
    <section class="metrics" aria-label="Destaques">
      <div class="metric"><strong>★ $avaliacao</strong><span>Nota média com $avaliacoes avaliações</span></div>
      <div class="metric"><strong>Horário</strong><span>$horario</span></div>
      <div class="metric"><strong>Endereço</strong><span>$location</span></div>
    </section>
    <section class="gallery" aria-label="Galeria">
      $fotos
    </section>
  </main>
  <footer>
    <div class="container foot">
      <span>$nomeempresa · $location · $pais</span>
      <span>Telefone: $telefone · <a href="$website" target="_blank" rel="noopener noreferrer">Website</a></span>
    </div>
  </footer>
</body>
</html>`,
  },
  {
    id: 'example-barbearia-estudio',
    name: 'Estética & Barbearia — Contraste Escuro',
    description:
      'Visual marcante em fundo escuro com tipografia forte, destaque de nota e grade de fotos.',
    html: `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>$nomeempresa | $categoria</title>
  <style>
    :root { color-scheme: dark; font-family: Inter, system-ui, sans-serif; --accent: #f59e0b; --bg: #0b0f17; --card: #131a26; --text: #f8fafc; --muted: #94a3b8; }
    * { box-sizing: border-box; }
    body { margin: 0; background: var(--bg); color: var(--text); line-height: 1.6; }
    .wrap { width: min(1080px, calc(100% - 32px)); margin: auto; }
    header { padding: 24px 0; display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; border-bottom: 1px solid #1e293b; }
    .logo { font-weight: 800; letter-spacing: .06em; text-transform: uppercase; color: var(--accent); }
    .hero { display: grid; grid-template-columns: 1.1fr .9fr; gap: 32px; align-items: center; padding: 48px 0; }
    h1 { margin: 10px 0 14px; font-size: clamp(2.1rem, 5vw, 3.6rem); line-height: 1.05; }
    .sub { color: var(--muted); margin: 0 0 24px; }
    .cta-row { display: flex; flex-wrap: wrap; gap: 12px; }
    .cta { padding: 13px 22px; border-radius: 10px; background: var(--accent); color: #111827; font-weight: 800; text-decoration: none; }
    .ghost { padding: 13px 22px; border-radius: 10px; border: 1px solid #334155; color: var(--text); text-decoration: none; font-weight: 600; }
    .cover { width: 100%; height: 360px; object-fit: cover; border-radius: 18px; border: 1px solid #1e293b; }
    .info-bar { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; margin: 12px 0 40px; }
    .info-box { background: var(--card); border: 1px solid #1e293b; border-radius: 14px; padding: 18px; }
    .info-box small { color: var(--accent); font-weight: 700; display: block; margin-bottom: 4px; text-transform: uppercase; font-size: .72rem; }
    .gallery { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 14px; padding-bottom: 56px; }
    .gallery img { width: 100%; height: 220px; object-fit: cover; border-radius: 14px; border: 1px solid #1e293b; }
    footer { border-top: 1px solid #1e293b; padding: 24px 0 40px; color: var(--muted); font-size: .9rem; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px; }
    footer a { color: var(--accent); text-decoration: none; }
    @media (max-width: 740px) { .hero { grid-template-columns: 1fr; } .cover { height: 240px; } }
  </style>
</head>
<body>
  <header class="wrap">
    <span class="logo">$nomeempresa</span>
    <span>$categoria · ★ $avaliacao ($avaliacoes)</span>
  </header>
  <main class="wrap">
    <section class="hero">
      <div>
        <span>$location</span>
        <h1>Presença marcante e cuidado em cada detalhe.</h1>
        <p class="sub">Visite $nomeempresa para um atendimento personalizado e ambiente preparado para você.</p>
        <div class="cta-row">
          <a class="cta" href="tel:$telefone">Reservar horário</a>
          <a class="ghost" href="$instagram" target="_blank" rel="noopener noreferrer">Instagram</a>
          <a class="ghost" href="$website" target="_blank" rel="noopener noreferrer">Site oficial</a>
        </div>
      </div>
      <img class="cover" src="$foto1" alt="Ambiente de $nomeempresa" referrerpolicy="no-referrer">
    </section>
    <section class="info-bar">
      <div class="info-box"><small>Funcionamento</small><span>$horario</span></div>
      <div class="info-box"><small>Telefone</small><span>$telefone</span></div>
      <div class="info-box"><small>Avaliação</small><span>★ $avaliacao · $avaliacoes opiniões</span></div>
    </section>
    <section class="gallery" aria-label="Fotos do espaço">
      $fotos
    </section>
  </main>
  <footer class="wrap">
    <span>$nomeempresa · $location · $pais</span>
    <a href="tel:$telefone">Ligar: $telefone</a>
  </footer>
</body>
</html>`,
  },
  {
    id: 'example-servicos-locais',
    name: 'Serviços & Comércio Local — Direto ao Ponto',
    description:
      'Estrutura objetiva para prestadores de serviço e comércios, com foco em telefone e reputação.',
    html: `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>$nomeempresa | $categoria</title>
  <style>
    :root { color-scheme: light; font-family: Inter, system-ui, sans-serif; --green: #047857; --ink: #111827; --muted: #4b5563; }
    * { box-sizing: border-box; }
    body { margin: 0; background: #ffffff; color: var(--ink); line-height: 1.6; }
    .wrap { width: min(1040px, calc(100% - 32px)); margin: auto; }
    header { padding: 20px 0; border-bottom: 1px solid #e5e7eb; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; }
    .title { font-weight: 800; font-size: 1.05rem; }
    .pill-link { padding: 8px 14px; border-radius: 8px; background: #ecfdf5; color: var(--green); font-weight: 700; text-decoration: none; font-size: .88rem; }
    .banner { padding: 48px 0 36px; display: grid; grid-template-columns: 1fr 1fr; gap: 32px; align-items: center; }
    h1 { margin: 8px 0 14px; font-size: clamp(2rem, 4vw, 3rem); line-height: 1.1; }
    p { color: var(--muted); }
    .btn { display: inline-block; margin-top: 12px; padding: 13px 20px; border-radius: 10px; background: var(--green); color: #fff; font-weight: 700; text-decoration: none; }
    .photo { width: 100%; height: 320px; object-fit: cover; border-radius: 16px; }
    .cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 16px; margin: 24px 0 44px; }
    .card { padding: 20px; border: 1px solid #e5e7eb; border-radius: 14px; background: #f9fafb; }
    .card h2 { margin: 0 0 6px; font-size: 1rem; }
    .gallery { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; margin-bottom: 48px; }
    .gallery img { width: 100%; height: 200px; object-fit: cover; border-radius: 12px; }
    footer { border-top: 1px solid #e5e7eb; padding: 24px 0 36px; color: var(--muted); font-size: .9rem; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px; }
    footer a { color: var(--green); font-weight: 600; text-decoration: none; }
    @media (max-width: 720px) { .banner { grid-template-columns: 1fr; } .photo { height: 220px; } }
  </style>
</head>
<body>
  <header class="wrap">
    <span class="title">$nomeempresa</span>
    <a class="pill-link" href="tel:$telefone">$telefone</a>
  </header>
  <main class="wrap">
    <section class="banner">
      <div>
        <small>$categoria</small>
        <h1>Atendimento ágil, confiável e próximo de você.</h1>
        <p>$nomeempresa atende em $location com nota ★ $avaliacao baseada em $avaliacoes avaliações.</p>
        <a class="btn" href="tel:$telefone">Solicitar atendimento</a>
      </div>
      <img class="photo" src="$foto1" alt="Foto de $nomeempresa" referrerpolicy="no-referrer">
    </section>
    <section class="cards">
      <div class="card"><h2>Endereço</h2><p>$location · $pais</p></div>
      <div class="card"><h2>Horários</h2><p>$horario</p></div>
      <div class="card"><h2>Canais</h2><p>Telefone: $telefone</p></div>
    </section>
    <section class="gallery" aria-label="Fotos">
      $fotos
    </section>
  </main>
  <footer class="wrap">
    <span>$nomeempresa · $location</span>
    <div>
      <a href="$website" target="_blank" rel="noopener noreferrer">Website</a> ·
      <a href="$instagram" target="_blank" rel="noopener noreferrer">Instagram</a>
    </div>
  </footer>
</body>
</html>`,
  },
];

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

function safeImageUrl(value?: string): string {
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

export function renderCustomHtmlTemplate(
  template: string,
  data: CustomHtmlTemplateData
): string {
  const photos = (data.photos || []).map(safeImageUrl).filter(Boolean).slice(0, 12);
  const videos = sanitizeVideoUrls(data.videos || [], 6);
  const parsedVideos = videos
    .map((v, index) => ({
      raw: v,
      parsed: parseSafeVideoSource(v),
      index,
    }))
    .filter((item): item is { raw: string; parsed: NonNullable<ReturnType<typeof parseSafeVideoSource>>; index: number } => Boolean(item.parsed));
  const rating =
    typeof data.rating === 'number' && Number.isFinite(data.rating)
      ? data.rating.toFixed(1)
      : '';
  const reviewCount =
    typeof data.reviewCount === 'number' && Number.isFinite(data.reviewCount)
      ? data.reviewCount.toLocaleString('pt-BR')
      : '';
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
    latitude: '',
    longitude: '',
  };

  const rendered = template.replace(
    /\$(nomeempresa|location|telefone|instagram|categoria|type|avaliacao|rating|avaliacoes|reviews|horario|open_state|website|pais|country|latitude|longitude|fotos|foto(?:1[0-2]|[1-9])|videos|video[1-6])\b/g,
    (token, key: string) => {
      if (key === 'fotos') {
        return photos
          .map(
            (url, index) =>
              `<img src="${escapeHtml(url)}" alt="Foto ${index + 1} de ${escapeHtml(
                data.businessName || 'estabelecimento'
              )}" loading="lazy" referrerpolicy="no-referrer">`
          )
          .join('\n');
      }
      if (key.startsWith('foto')) {
        const index = Number(key.slice(4)) - 1;
        return escapeHtml(photos[index] || '');
      }
      if (key === 'videos') {
        return parsedVideos
          .map(({ raw, index }) =>
            renderVideoHtmlBlock(
              raw,
              `Vídeo ${index + 1} de ${data.businessName || 'estabelecimento'}`
            )
          )
          .filter(Boolean)
          .join('\n');
      }
      if (key.startsWith('video')) {
        const index = Number(key.slice(5)) - 1;
        return escapeHtml(parsedVideos[index]?.parsed.src || '');
      }
      return values[key] ?? token;
    }
  );

  // Avoid leaving broken empty media tags when a place has fewer items than placeholders
  return rendered
    .replace(/<img\b[^>]*\bsrc\s*=\s*(?:""|'')[^>]*>/gi, '')
    .replace(/<video\b[^>]*\bsrc\s*=\s*(?:""|'')[^>]*>(?:<\/video>)?/gi, '')
    .replace(/<iframe\b[^>]*\bsrc\s*=\s*(?:""|'')[^>]*>(?:<\/iframe>)?/gi, '');
}
