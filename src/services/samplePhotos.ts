import { useEffect, useMemo, useState } from 'react';
import {
  CUSTOM_HTML_PREVIEW_DATA,
  type CustomHtmlTemplateData,
} from './customHtmlTemplate';

let cachedResolvedPhotos: string[] | null = null;
let inflightResolution: Promise<string[]> | null = null;

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Falha ao converter imagem.'));
      }
    };
    reader.onerror = () => reject(new Error('Erro ao ler blob de imagem.'));
    reader.readAsDataURL(blob);
  });
}

async function resolveSingleSamplePhoto(path: string): Promise<string> {
  const absoluteFallback =
    typeof window !== 'undefined' && path.startsWith('/')
      ? `${window.location.origin}${path}`
      : path;

  try {
    const response = await fetch(path, { credentials: 'same-origin' });
    if (!response.ok) return absoluteFallback;
    const contentType = (response.headers.get('content-type') || '').toLowerCase();
    if (!contentType.startsWith('image/')) {
      return absoluteFallback;
    }
    const blob = await response.blob();
    if (!blob.size) return absoluteFallback;
    return await blobToDataUrl(blob);
  } catch {
    return absoluteFallback;
  }
}

export async function preloadSamplePhotos(): Promise<string[]> {
  if (cachedResolvedPhotos) return cachedResolvedPhotos;
  if (inflightResolution) return inflightResolution;

  const basePhotos = CUSTOM_HTML_PREVIEW_DATA.photos;
  inflightResolution = Promise.all(basePhotos.map(resolveSingleSamplePhoto))
    .then((resolved) => {
      cachedResolvedPhotos = resolved;
      return resolved;
    })
    .finally(() => {
      inflightResolution = null;
    });

  return inflightResolution;
}

if (typeof window !== 'undefined') {
  void preloadSamplePhotos();
}

export function useResolvedSamplePreviewData(): CustomHtmlTemplateData {
  const [photos, setPhotos] = useState<string[]>(() => {
    if (cachedResolvedPhotos) return cachedResolvedPhotos;
    if (typeof window !== 'undefined') {
      return CUSTOM_HTML_PREVIEW_DATA.photos.map((p) =>
        p.startsWith('/') ? `${window.location.origin}${p}` : p
      );
    }
    return CUSTOM_HTML_PREVIEW_DATA.photos;
  });

  useEffect(() => {
    if (cachedResolvedPhotos) {
      setPhotos(cachedResolvedPhotos);
      return;
    }
    let active = true;
    void preloadSamplePhotos().then((resolved) => {
      if (active) setPhotos(resolved);
    });
    return () => {
      active = false;
    };
  }, []);

  return useMemo(
    () => ({
      ...CUSTOM_HTML_PREVIEW_DATA,
      photos,
    }),
    [photos]
  );
}
