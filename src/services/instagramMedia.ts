export interface InstagramMediaResult {
  instagramUrl: string;
  username: string;
  logoUrl: string | null;
  photos: string[];
  videos: string[];
  warning?: string;
}

export function isInstagramInput(raw: string): boolean {
  const input = raw.trim();
  if (!input) return false;
  if (/^@[a-zA-Z0-9._]{1,30}$/.test(input)) return true;
  try {
    const parsed = new URL(input.startsWith('http') ? input : `https://${input}`);
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'instagram.com' ||
      host.endsWith('.instagram.com') ||
      host.endsWith('.cdninstagram.com') ||
      host.endsWith('.fbcdn.net')
    );
  } catch {
    return false;
  }
}

export async function fetchInstagramMedia(
  input: string
): Promise<InstagramMediaResult> {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error('Informe o @usuário ou URL do Instagram.');
  }

  let response: Response;
  try {
    response = await fetch('/api/prospect/instagram-media', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input: trimmed }),
    });
  } catch {
    throw new Error('Falha de conexão com o servidor ao consultar o Instagram.');
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(
      'Endpoint do Instagram indisponível neste ambiente. Tente enviar as imagens manualmente.'
    );
  }

  const data = (await response.json().catch(() => ({}))) as Partial<InstagramMediaResult> & {
    error?: string;
  };

  if (!response.ok) {
    throw new Error(data.error || 'Não foi possível buscar mídia deste Instagram.');
  }

  return {
    instagramUrl: data.instagramUrl || trimmed,
    username: data.username || '',
    logoUrl: data.logoUrl || null,
    photos: Array.isArray(data.photos) ? data.photos : [],
    videos: Array.isArray(data.videos) ? data.videos : [],
    warning: data.warning,
  };
}
