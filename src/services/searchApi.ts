import type { MapsPlaceData, MapsReviewItem } from '../types/siteprospec';
import { parseGoogleMapsUrl, type ParsedMapsUrl } from './mapsParser';

const SEARCHAPI_ENDPOINT = 'https://www.searchapi.io/api/v1/search';

async function callSearchApi(
  params: Record<string, string>,
  apiKey: string
): Promise<Record<string, unknown>> {
  const qs = new URLSearchParams(params).toString();
  const directUrl = `${SEARCHAPI_ENDPOINT}?${qs}`;

  let response: Response;
  try {
    response = await fetch(directUrl, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
    });
  } catch {
    // Fallback to same-origin proxy to SearchApi.io when browser CORS blocks direct fetch
    response = await fetch(`/api/searchapi/search?${qs}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
    });
  }

  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    const apiError =
      typeof data.error === 'string'
        ? data.error
        : typeof data.message === 'string'
          ? data.message
          : `Erro ${response.status} ao consultar SearchApi.io.`;
    if (response.status === 401 || response.status === 403) {
      throw new Error(
        'Chave SearchApi.io inválida ou sem autorização. Verifique sua chave em "Chaves API".'
      );
    }
    throw new Error(`SearchApi.io: ${apiError}`);
  }

  if (typeof data.error === 'string' && data.error) {
    throw new Error(`SearchApi.io: ${data.error}`);
  }

  return data;
}

function buildFaviconSuggestion(website?: string): string | undefined {
  if (!website) return undefined;
  try {
    const url = new URL(website.startsWith('http') ? website : `https://${website}`);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
    return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(url.hostname)}&sz=128`;
  } catch {
    return undefined;
  }
}

function extractPlaceFromPayload(
  rawPlace: Record<string, unknown>,
  fallbackUrl: string
): MapsPlaceData {
  const name = typeof rawPlace.title === 'string'
    ? rawPlace.title
    : typeof rawPlace.name === 'string'
      ? rawPlace.name
      : '';

  const category =
    typeof rawPlace.type === 'string'
      ? rawPlace.type
      : Array.isArray(rawPlace.types) && typeof rawPlace.types[0] === 'string'
        ? rawPlace.types[0]
        : typeof rawPlace.category === 'string'
          ? rawPlace.category
          : undefined;

  const description =
    typeof rawPlace.description === 'string' ? rawPlace.description : undefined;
  const address =
    typeof rawPlace.address === 'string' ? rawPlace.address : undefined;
  const phone =
    typeof rawPlace.phone === 'string' ? rawPlace.phone : undefined;
  const website =
    typeof rawPlace.website === 'string' ? rawPlace.website : undefined;
  const country =
    typeof rawPlace.country === 'string' ? rawPlace.country : undefined;
  const coordinates =
    rawPlace.gps_coordinates && typeof rawPlace.gps_coordinates === 'object'
      ? (rawPlace.gps_coordinates as Record<string, unknown>)
      : {};
  const latitude =
    typeof coordinates.latitude === 'number' ? coordinates.latitude : undefined;
  const longitude =
    typeof coordinates.longitude === 'number' ? coordinates.longitude : undefined;

  const rating =
    typeof rawPlace.rating === 'number' ? rawPlace.rating : undefined;
  const reviewsCount =
    typeof rawPlace.reviews === 'number'
      ? rawPlace.reviews
      : typeof rawPlace.reviews_count === 'number'
        ? rawPlace.reviews_count
        : undefined;

  const placeId =
    typeof rawPlace.place_id === 'string' ? rawPlace.place_id : undefined;
  const dataId =
    typeof rawPlace.data_id === 'string' ? rawPlace.data_id : undefined;

  let hours: string | undefined;
  if (typeof rawPlace.open_state === 'string') {
    hours = rawPlace.open_state;
  } else if (typeof rawPlace.hours === 'string') {
    hours = rawPlace.hours;
  }

  const rawReviews = Array.isArray(rawPlace.user_reviews)
    ? rawPlace.user_reviews
    : Array.isArray(rawPlace.reviews_results)
      ? rawPlace.reviews_results
      : [];

  const reviews: MapsReviewItem[] = [];
  for (const item of rawReviews.slice(0, 6)) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    const author =
      typeof r.name === 'string'
        ? r.name
        : typeof r.user === 'object' && r.user && typeof (r.user as Record<string, unknown>).name === 'string'
          ? String((r.user as Record<string, unknown>).name)
          : 'Cliente Google Maps';
    const text =
      typeof r.snippet === 'string'
        ? r.snippet
        : typeof r.description === 'string'
          ? r.description
          : typeof r.text === 'string'
            ? r.text
            : '';
    if (!text.trim()) continue;
    reviews.push({
      author,
      rating: typeof r.rating === 'number' ? r.rating : undefined,
      text: text.trim(),
      date: typeof r.date === 'string' ? r.date : undefined,
    });
  }

  let initialPhotos: string[] = [];
  for (const field of [
    rawPlace.thumbnail,
    rawPlace.serpapi_thumbnail,
    rawPlace.photo,
  ]) {
    if (typeof field === 'string') {
      const normalized = normalizePhotoUrl(field);
      if (normalized && !initialPhotos.includes(normalized)) {
        initialPhotos.push(normalized);
      }
    }
  }
  initialPhotos = collectDedupedPhotos(rawPlace.photos, initialPhotos);
  initialPhotos = collectDedupedPhotos(rawPlace.images, initialPhotos);

  return {
    placeId,
    dataId,
    mapsUrl: fallbackUrl,
    name,
    category,
    description,
    address,
    phone,
    website,
    country,
    latitude,
    longitude,
    rating,
    reviewsCount,
    hours,
    photos: initialPhotos,
    suggestedFaviconLogo: buildFaviconSuggestion(website),
    reviews,
  };
}

function normalizePhotoUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const normalized = trimmed.startsWith('//') ? `https:${trimmed}` : trimmed;
  return normalized.startsWith('http://') || normalized.startsWith('https://')
    ? normalized
    : null;
}

function collectDedupedPhotos(
  rawPhotos: unknown,
  existing: string[] = []
): string[] {
  const seen = new Set<string>(existing);
  const result = [...existing];

  if (Array.isArray(rawPhotos)) {
    for (const item of rawPhotos) {
      let candidate: string | null = null;
      if (typeof item === 'string') {
        candidate = normalizePhotoUrl(item);
      } else if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        candidate =
          normalizePhotoUrl(obj.image) ||
          normalizePhotoUrl(obj.original) ||
          normalizePhotoUrl(obj.url) ||
          normalizePhotoUrl(obj.photo) ||
          normalizePhotoUrl(obj.thumbnail);
      }
      if (candidate && !seen.has(candidate)) {
        seen.add(candidate);
        result.push(candidate);
        if (result.length >= 12) break;
      }
    }
  }

  return result.slice(0, 12);
}

export async function fetchGoogleMapsPlace(
  mapsUrl: string,
  searchApiKey: string
): Promise<MapsPlaceData> {
  let parsed: ParsedMapsUrl = parseGoogleMapsUrl(mapsUrl);
  if (!parsed.valid) {
    throw new Error(parsed.error || 'Link do Google Maps inválido.');
  }

  // If it's a shortened Google Maps link without extractable identifiers, try expanding via safe server resolver
  if (parsed.isShortLink && !parsed.placeId && !parsed.dataId && !parsed.query) {
    try {
      const resolveRes = await fetch(
        `/api/maps/expand-short-url?url=${encodeURIComponent(parsed.normalizedUrl)}`
      );
      const contentType = resolveRes.headers.get('content-type') || '';
      if (resolveRes.ok && contentType.includes('application/json')) {
        const expanded = (await resolveRes.json()) as { expandedUrl?: string };
        if (expanded.expandedUrl) {
          const reParsed = parseGoogleMapsUrl(expanded.expandedUrl);
          if (reParsed.valid) {
            parsed = reParsed;
          }
        }
      }
    } catch {
      // Fall through to informative message below if still without identifiers
    }
  }

  if (!parsed.placeId && !parsed.dataId && !parsed.query) {
    throw new Error(
      'Não foi possível extrair identificador (place_id/data_id) ou nome do local a partir deste link. Links encurtados podem não conter os identificadores necessários — abra o link no Google Maps e cole a URL completa da barra de endereço.'
    );
  }

  let placeData: MapsPlaceData | null = null;

  // 1. Direct lookup via google_maps_place when identifier is present
  if (parsed.placeId || parsed.dataId) {
    const params: Record<string, string> = {
      engine: 'google_maps_place',
      hl: 'pt',
      gl: 'br',
    };
    if (parsed.placeId) params.place_id = parsed.placeId;
    if (parsed.dataId) params.data_id = parsed.dataId;

    const payload = await callSearchApi(params, searchApiKey);
    const rawPlace =
      (payload.place_results as Record<string, unknown> | undefined) ||
      (payload.place_result as Record<string, unknown> | undefined) ||
      (Array.isArray(payload.local_results)
        ? (payload.local_results[0] as Record<string, unknown> | undefined)
        : undefined);

    if (rawPlace) {
      placeData = extractPlaceFromPayload(rawPlace, parsed.normalizedUrl);
      placeData.photos = collectDedupedPhotos(
        payload.photos ?? payload.images,
        placeData.photos
      );
    }
  }

  // 2. Fallback or query-based lookup via google_maps
  if (!placeData && parsed.query) {
    const searchParams: Record<string, string> = {
      engine: 'google_maps',
      q: parsed.query,
      hl: 'pt',
      gl: 'br',
    };
    if (parsed.coordinates) {
      searchParams.ll = parsed.coordinates;
    }

    const searchPayload = await callSearchApi(searchParams, searchApiKey);
    const firstResult =
      (searchPayload.place_results as Record<string, unknown> | undefined) ||
      (Array.isArray(searchPayload.local_results)
        ? (searchPayload.local_results[0] as Record<string, unknown> | undefined)
        : undefined);

    if (!firstResult) {
      throw new Error(
        'Nenhum estabelecimento foi encontrado na SearchApi.io para este link do Google Maps.'
      );
    }

    placeData = extractPlaceFromPayload(firstResult, parsed.normalizedUrl);

    // Enrich with google_maps_place if we obtained place_id or data_id
    if (placeData.placeId || placeData.dataId) {
      try {
        const detailParams: Record<string, string> = {
          engine: 'google_maps_place',
          hl: 'pt',
          gl: 'br',
        };
        if (placeData.placeId) detailParams.place_id = placeData.placeId;
        else if (placeData.dataId) detailParams.data_id = placeData.dataId;

        const detailPayload = await callSearchApi(detailParams, searchApiKey);
        const detailPlace =
          (detailPayload.place_results as Record<string, unknown> | undefined) ||
          (detailPayload.place_result as Record<string, unknown> | undefined);

        if (detailPlace) {
          const enriched = extractPlaceFromPayload(detailPlace, parsed.normalizedUrl);
          placeData = {
            ...placeData,
            ...enriched,
            name: enriched.name || placeData.name,
            photos: collectDedupedPhotos(
              detailPayload.photos ?? detailPayload.images,
              placeData.photos
            ),
          };
        }
      } catch {
        // Keep search result data if enrichment fails
      }
    }
  }

  if (!placeData || !placeData.name) {
    throw new Error(
      'A SearchApi.io não retornou dados suficientes do estabelecimento para este link.'
    );
  }

  // 3. Fetch gallery photos via google_maps_photos when place_id or data_id is available
  if (placeData.placeId || placeData.dataId) {
    try {
      const photoParams: Record<string, string> = {
        engine: 'google_maps_photos',
        hl: 'pt',
      };
      if (placeData.placeId) photoParams.place_id = placeData.placeId;
      else if (placeData.dataId) photoParams.data_id = placeData.dataId;

      const photoPayload = await callSearchApi(photoParams, searchApiKey);
      placeData.photos = collectDedupedPhotos(
        photoPayload.photos ?? photoPayload.images,
        placeData.photos
      );
    } catch (err) {
      // Keep place data even if photos lookup fails
      placeData.photoFetchError =
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar as fotos do local.';
    }
  }

  return placeData;
}
