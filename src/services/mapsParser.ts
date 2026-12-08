export interface ParsedMapsUrl {
  valid: boolean;
  isShortLink: boolean;
  normalizedUrl: string;
  placeId?: string;
  dataId?: string;
  query?: string;
  coordinates?: string;
  error?: string;
}

const MAPS_HOSTS = [
  'google.com',
  'www.google.com',
  'maps.google.com',
  'google.com.br',
  'www.google.com.br',
  'maps.google.com.br',
  'maps.app.goo.gl',
  'goo.gl',
  'g.page',
];

function isGoogleMapsHostname(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (MAPS_HOSTS.includes(host)) return true;
  if (/^(www\.|maps\.)?google\.[a-z.]{2,6}$/.test(host)) return true;
  return false;
}

export function parseGoogleMapsUrl(rawInput: string): ParsedMapsUrl {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      valid: false,
      isShortLink: false,
      normalizedUrl: '',
      error: 'Cole o link completo de um estabelecimento no Google Maps.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      isShortLink: false,
      normalizedUrl: trimmed,
      error: 'O texto informado não é uma URL válida. Comece com https://.',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      valid: false,
      isShortLink: false,
      normalizedUrl: trimmed,
      error: 'Use um link HTTP ou HTTPS do Google Maps.',
    };
  }

  if (!isGoogleMapsHostname(parsed.hostname)) {
    return {
      valid: false,
      isShortLink: false,
      normalizedUrl: trimmed,
      error:
        'Este link não pertence ao Google Maps. Cole a URL de um local aberto no Google Maps.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  const isShortLink =
    host === 'maps.app.goo.gl' ||
    (host === 'goo.gl' && parsed.pathname.startsWith('/maps')) ||
    host === 'g.page';

  // Ensure google.com URLs point to maps unless it's a short link
  if (
    !isShortLink &&
    !host.startsWith('maps.google.') &&
    !parsed.pathname.includes('/maps') &&
    !parsed.searchParams.has('q') &&
    !parsed.searchParams.has('cid') &&
    !parsed.searchParams.has('query_place_id')
  ) {
    return {
      valid: false,
      isShortLink: false,
      normalizedUrl: trimmed,
      error:
        'A URL do Google informada não aponta para um local no Google Maps.',
    };
  }

  // Extract place_id from query params or !1sChIJ... path encoding
  let placeId =
    parsed.searchParams.get('query_place_id') ||
    parsed.searchParams.get('place_id') ||
    undefined;

  const decodedFull = decodeURIComponent(trimmed);

  if (!placeId) {
    const chijMatch = decodedFull.match(/!1s(ChIJ[a-zA-Z0-9_-]+)/);
    if (chijMatch) {
      placeId = chijMatch[1];
    }
  }

  // Extract data_id (0x...:0x...)
  let dataId = parsed.searchParams.get('data_id') || undefined;
  if (!dataId) {
    const hexMatch = decodedFull.match(/!1s(0x[0-9a-fA-F]+:0x[0-9a-fA-F]+)/);
    if (hexMatch) {
      dataId = hexMatch[1];
    }
  }

  // Extract coordinates (@lat,lng)
  let coordinates: string | undefined;
  const coordMatch = decodedFull.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  if (coordMatch) {
    coordinates = `@${coordMatch[1]},${coordMatch[2]},15z`;
  }

  // Extract place name or query
  let query =
    parsed.searchParams.get('q') ||
    parsed.searchParams.get('query') ||
    undefined;

  if (!query) {
    const placeNameMatch = parsed.pathname.match(/\/maps\/place\/([^/]+)/);
    if (placeNameMatch && placeNameMatch[1]) {
      query = decodeURIComponent(placeNameMatch[1].replace(/\+/g, ' ')).trim();
    } else {
      const searchMatch = parsed.pathname.match(/\/maps\/search\/([^/]+)/);
      if (searchMatch && searchMatch[1]) {
        query = decodeURIComponent(searchMatch[1].replace(/\+/g, ' ')).trim();
      }
    }
  }

  if (isShortLink && !placeId && !dataId && !query) {
    return {
      valid: true,
      isShortLink: true,
      normalizedUrl: trimmed,
    };
  }

  return {
    valid: true,
    isShortLink,
    normalizedUrl: trimmed,
    placeId,
    dataId,
    query,
    coordinates,
  };
}
