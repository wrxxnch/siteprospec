export interface ParsedVideoSource {
  kind: 'iframe' | 'video';
  src: string;
  originalUrl: string;
  label: string;
}

const YOUTUBE_ID_RE = /^[a-zA-Z0-9_-]{6,20}$/;
const VIMEO_ID_RE = /^\d{4,16}$/;
const DATA_VIDEO_RE =
  /^data:video\/(mp4|webm|ogg);base64,[a-zA-Z0-9+/=]+$/i;

export function parseSafeVideoSource(raw: string | null | undefined): ParsedVideoSource | null {
  const input = raw?.trim();
  if (!input) return null;

  if (DATA_VIDEO_RE.test(input)) {
    return {
      kind: 'video',
      src: input,
      originalUrl: input,
      label: 'Vídeo enviado',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(input.startsWith('http') ? input : `https://${input}`);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');

  // YouTube (watch, shorts, live, embed, youtu.be)
  if (host === 'youtu.be') {
    const id = parsed.pathname.split('/').filter(Boolean)[0] || '';
    if (YOUTUBE_ID_RE.test(id)) {
      return {
        kind: 'iframe',
        src: `https://www.youtube-nocookie.com/embed/${id}`,
        originalUrl: parsed.toString(),
        label: 'YouTube',
      };
    }
    return null;
  }

  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
    const queryId = parsed.searchParams.get('v') || '';
    if (YOUTUBE_ID_RE.test(queryId)) {
      return {
        kind: 'iframe',
        src: `https://www.youtube-nocookie.com/embed/${queryId}`,
        originalUrl: parsed.toString(),
        label: 'YouTube',
      };
    }
    const parts = parsed.pathname.split('/').filter(Boolean);
    if (
      parts.length >= 2 &&
      (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live') &&
      YOUTUBE_ID_RE.test(parts[1])
    ) {
      return {
        kind: 'iframe',
        src: `https://www.youtube-nocookie.com/embed/${parts[1]}`,
        originalUrl: parsed.toString(),
        label: 'YouTube',
      };
    }
    return null;
  }

  // Vimeo
  if (host === 'vimeo.com' || host === 'player.vimeo.com') {
    const parts = parsed.pathname.split('/').filter(Boolean);
    const id = parts[parts[0] === 'video' ? 1 : 0] || '';
    if (VIMEO_ID_RE.test(id)) {
      return {
        kind: 'iframe',
        src: `https://player.vimeo.com/video/${id}`,
        originalUrl: parsed.toString(),
        label: 'Vimeo',
      };
    }
    return null;
  }

  // Direct MP4 / WebM / OGG / MOV links or Instagram CDN video links
  const lowerPath = parsed.pathname.toLowerCase();
  if (
    /\.(mp4|webm|ogg|m4v|mov)$/i.test(lowerPath) ||
    host.endsWith('cdninstagram.com') ||
    host.endsWith('fbcdn.net')
  ) {
    return {
      kind: 'video',
      src: parsed.toString(),
      originalUrl: parsed.toString(),
      label: 'Vídeo direto',
    };
  }

  return null;
}

export function sanitizeVideoUrls(
  urls: Array<string | null | undefined>,
  maxCount = 6
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of urls) {
    const parsed = parseSafeVideoSource(raw);
    if (!parsed) continue;
    const canonical = raw?.trim() || parsed.src;
    if (seen.has(canonical)) continue;
    seen.add(canonical);
    out.push(canonical);
    if (out.length >= maxCount) break;
  }
  return out;
}

function defaultEscapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderVideoHtmlBlock(
  source: string | ParsedVideoSource,
  title: string,
  escapeFn: (val: string) => string = defaultEscapeHtml
): string {
  const parsed = typeof source === 'string' ? parseSafeVideoSource(source) : source;
  if (!parsed) return '';

  if (parsed.kind === 'iframe') {
    return `<div style="position:relative;width:100%;aspect-ratio:16/9;overflow:hidden;border-radius:12px;background:#0f172a;"><iframe src="${escapeFn(
      parsed.src
    )}" title="${escapeFn(
      title
    )}" style="width:100%;height:100%;border:0;" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`;
  }
  return `<video src="${escapeFn(
    parsed.src
  )}" controls playsinline preload="metadata" style="width:100%;max-height:420px;border-radius:12px;background:#0f172a;display:block;"></video>`;
}
