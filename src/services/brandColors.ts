import type { MapsPlaceData, PaletteColors } from '../types/siteprospec';

export interface BrandColorExtractionResult {
  colors: PaletteColors;
  swatches: string[];
  source: 'website' | 'media';
  sourceLabel: string;
}

function clampByte(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function rgbToHex(r: number, g: number, b: number): string {
  return `#${clampByte(r).toString(16).padStart(2, '0')}${clampByte(g)
    .toString(16)
    .padStart(2, '0')}${clampByte(b).toString(16).padStart(2, '0')}`.toUpperCase();
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return [h / 6, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return rgbToHex(
    hue2rgb(p, q, h + 1 / 3) * 255,
    hue2rgb(p, q, h) * 255,
    hue2rgb(p, q, h - 1 / 3) * 255
  );
}

async function sampleImagePalette(imageUrl: string): Promise<BrandColorExtractionResult | null> {
  if (typeof window === 'undefined' || !imageUrl) return null;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.referrerPolicy = 'no-referrer';

    const timer = window.setTimeout(() => resolve(null), 3500);

    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const size = 48;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, size, size);
        const { data } = ctx.getImageData(0, 0, size, size);

        const buckets = new Map<
          string,
          { rSum: number; gSum: number; bSum: number; count: number; sat: number; lum: number; hue: number }
        >();

        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];
          const a = data[i + 3];
          if (a < 180) continue;

          const [hue, sat, lum] = rgbToHsl(r, g, b);
          if (lum > 0.94 || lum < 0.06) continue;

          const qKey = `${Math.round(r / 28)}:${Math.round(g / 28)}:${Math.round(b / 28)}`;
          const entry = buckets.get(qKey);
          if (entry) {
            entry.rSum += r;
            entry.gSum += g;
            entry.bSum += b;
            entry.count += 1;
          } else {
            buckets.set(qKey, {
              rSum: r,
              gSum: g,
              bSum: b,
              count: 1,
              sat,
              lum,
              hue,
            });
          }
        }

        const ranked = Array.from(buckets.values())
          .map((b) => {
            const r = b.rSum / b.count;
            const g = b.gSum / b.count;
            const blue = b.bSum / b.count;
            const [hue, sat, lum] = rgbToHsl(r, g, blue);
            return {
              hex: rgbToHex(r, g, blue),
              score: b.count * (0.4 + sat * 1.8),
              sat,
              lum,
              hue,
            };
          })
          .filter((c) => c.lum >= 0.1 && c.lum <= 0.85)
          .sort((a, b) => b.score - a.score);

        const primaryItem = ranked.find((c) => c.sat >= 0.18) || ranked[0];
        if (!primaryItem) {
          resolve(null);
          return;
        }

        const secondaryItem = ranked.find(
          (c) => c.hex !== primaryItem.hex && c.lum < 0.42
        );

        const primary = primaryItem.hex;
        const secondary = secondaryItem
          ? secondaryItem.hex
          : hslToHex(primaryItem.hue, Math.min(0.45, primaryItem.sat * 0.6), 0.16);
        const tertiary = hslToHex(
          primaryItem.hue,
          Math.min(0.55, Math.max(0.2, primaryItem.sat * 0.5)),
          0.94
        );

        const swatches = [
          primary,
          secondary,
          tertiary,
          ...ranked.slice(0, 4).map((r) => r.hex),
        ].filter((hex, i, arr) => arr.indexOf(hex) === i);

        resolve({
          colors: { primary, secondary, tertiary },
          swatches: swatches.slice(0, 6),
          source: 'media',
          sourceLabel: 'Logo / fotos do local',
        });
      } catch {
        resolve(null);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };

    img.src = imageUrl;
  });
}

export async function extractBrandColorsForPlace(
  place: MapsPlaceData,
  extraImageUrls: string[] = []
): Promise<BrandColorExtractionResult | null> {
  if (place.website?.trim()) {
    try {
      const resp = await fetch('/api/prospect/brand-colors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: place.website }),
        signal: AbortSignal.timeout(6000),
      });
      const contentType = resp.headers.get('content-type') || '';
      if (resp.ok && contentType.includes('application/json')) {
        const data = (await resp.json()) as {
          colors?: PaletteColors | null;
          swatches?: string[];
        };
        if (data.colors?.primary && data.colors?.secondary && data.colors?.tertiary) {
          return {
            colors: data.colors,
            swatches: Array.isArray(data.swatches)
              ? data.swatches
              : [data.colors.primary, data.colors.secondary, data.colors.tertiary],
            source: 'website',
            sourceLabel: 'Site oficial',
          };
        }
      }
    } catch {
      // Fall back to visual sampling from favicon/photos
    }
  }

  const imageCandidates = [
    ...extraImageUrls,
    place.suggestedFaviconLogo,
    ...(place.photos || []).slice(0, 4),
  ].filter((u, idx, arr): u is string => Boolean(u) && arr.indexOf(u) === idx);

  for (const candidate of imageCandidates) {
    const sampled = await sampleImagePalette(candidate);
    if (sampled) return sampled;
  }

  return null;
}
