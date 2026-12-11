import { useEffect, useState, type ChangeEvent } from 'react';
import {
  Film,
  ImagePlus,
  Instagram,
  Link2,
  Loader2,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { fetchInstagramMedia, isInstagramInput } from '../services/instagramMedia';
import { parseSafeVideoSource } from '../services/videoEmbed';
import type { LogoConfig } from '../types/siteprospec';
import { getBrandInitials } from '../utils/format';
export { getBrandInitials };

interface MediaEditorModalProps {
  open: boolean;
  onClose: () => void;
  businessName: string;
  logo: LogoConfig;
  gallery: string[];
  videos?: string[];
  onChangeLogo: (next: LogoConfig) => void;
  onChangeGallery: (next: string[]) => void;
  onChangeVideos?: (next: string[]) => void;
}

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const MAX_VIDEO_FILE_BYTES = 4 * 1024 * 1024; // 4 MB

function validateHttpUrl(value: string): boolean {
  try {
    const parsed = new URL(value.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function readImageFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error(`O arquivo "${file.name}" não é uma imagem válida.`));
      return;
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      reject(
        new Error(`O arquivo "${file.name}" ultrapassa o limite de 5 MB.`)
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Falha ao ler arquivo de imagem.'));
      }
    };
    reader.onerror = () => reject(new Error('Erro ao ler arquivo de imagem.'));
    reader.readAsDataURL(file);
  });
}

function readVideoFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!/^video\/(mp4|webm|ogg)$/i.test(file.type)) {
      reject(
        new Error(`O arquivo "${file.name}" precisa ser MP4, WebM ou OGG.`)
      );
      return;
    }
    if (file.size > MAX_VIDEO_FILE_BYTES) {
      reject(
        new Error(
          `O vídeo "${file.name}" ultrapassa 4 MB. Para vídeos maiores, cole o link do YouTube, Vimeo ou MP4.`
        )
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Falha ao ler arquivo de vídeo.'));
      }
    };
    reader.onerror = () => reject(new Error('Erro ao ler arquivo de vídeo.'));
    reader.readAsDataURL(file);
  });
}

export function MediaEditorModal({
  open,
  onClose,
  businessName,
  logo,
  gallery,
  videos = [],
  onChangeLogo,
  onChangeGallery,
  onChangeVideos,
}: MediaEditorModalProps) {
  const [logoUrlInput, setLogoUrlInput] = useState(
    logo.url && logo.url.startsWith('http') ? logo.url : ''
  );
  const [newPhotoUrl, setNewPhotoUrl] = useState('');
  const [newVideoUrl, setNewVideoUrl] = useState('');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingUrlValue, setEditingUrlValue] = useState('');
  const [loadingLogoInsta, setLoadingLogoInsta] = useState(false);
  const [loadingPhotoInsta, setLoadingPhotoInsta] = useState(false);
  const [infoNotice, setInfoNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setLogoUrlInput(logo.url && logo.url.startsWith('http') ? logo.url : '');
      setError(null);
      setInfoNotice(null);
    }
  }, [open, logo.url]);

  if (!open) return null;

  async function handleLogoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setInfoNotice(null);
    try {
      const dataUrl = await readImageFileAsDataUrl(file);
      onChangeLogo({ url: dataUrl, source: 'upload' });
      setLogoUrlInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro no upload da logo.');
    }
  }

  async function handleApplyLogoUrl() {
    setError(null);
    setInfoNotice(null);
    const trimmed = logoUrlInput.trim();
    if (!trimmed) {
      setError('Informe uma URL HTTP/HTTPS de imagem ou @usuário / link do Instagram.');
      return;
    }

    if (isInstagramInput(trimmed)) {
      setLoadingLogoInsta(true);
      try {
        const result = await fetchInstagramMedia(trimmed);
        const extractedLogo = result.logoUrl || result.photos[0] || null;
        if (!extractedLogo) {
          setError(
            result.warning ||
              'Não foi possível extrair a foto de perfil desse Instagram automaticamente. Salve a logo e envie pelo botão "Enviar arquivo".'
          );
          return;
        }
        onChangeLogo({ url: extractedLogo, source: 'url' });
        setLogoUrlInput('');
        setInfoNotice(
          result.username
            ? `Foto de perfil de @${result.username} aplicada como logo.`
            : 'Imagem extraída do Instagram e aplicada como logo.'
        );
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Não foi possível buscar a logo pelo link do Instagram.'
        );
      } finally {
        setLoadingLogoInsta(false);
      }
      return;
    }

    if (!validateHttpUrl(trimmed)) {
      setError('Informe uma URL HTTP ou HTTPS válida (ou link/@usuário do Instagram) para a logo.');
      return;
    }
    onChangeLogo({ url: trimmed, source: 'url' });
  }

  function handleRemoveLogo() {
    setError(null);
    setInfoNotice(null);
    setLogoUrlInput('');
    onChangeLogo({ url: null, source: 'none' });
  }

  async function handleMultiplePhotosUpload(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    setError(null);
    setInfoNotice(null);

    try {
      const results = await Promise.all(files.map(readImageFileAsDataUrl));
      onChangeGallery([...gallery, ...results].slice(0, 12));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao carregar imagens enviadas.'
      );
    }
  }

  async function handleAddPhotoUrl() {
    setError(null);
    setInfoNotice(null);
    const trimmed = newPhotoUrl.trim();
    if (!trimmed) {
      setError('Informe uma URL HTTP/HTTPS de foto ou link/@usuário do Instagram.');
      return;
    }

    if (isInstagramInput(trimmed)) {
      setLoadingPhotoInsta(true);
      try {
        const result = await fetchInstagramMedia(trimmed);
        const fetchedPhotos =
          result.photos.length > 0
            ? result.photos
            : result.logoUrl
              ? [result.logoUrl]
              : [];

        if (fetchedPhotos.length === 0) {
          setError(
            result.warning ||
              'Nenhuma foto pública foi retornada pelo Instagram para este link. Envie as fotos pelo botão de upload.'
          );
          return;
        }

        const merged = [...gallery];
        for (const p of fetchedPhotos) {
          if (!merged.includes(p)) merged.push(p);
        }
        onChangeGallery(merged.slice(0, 12));

        let extraVideoMsg = '';
        if (result.videos.length > 0 && onChangeVideos) {
          const mergedVideos = [...videos];
          for (const v of result.videos) {
            if (!mergedVideos.includes(v)) mergedVideos.push(v);
          }
          onChangeVideos(mergedVideos.slice(0, 6));
          extraVideoMsg = ` e ${result.videos.length} vídeo(s)`;
        }

        setNewPhotoUrl('');
        setInfoNotice(
          `${fetchedPhotos.length} foto(s)${extraVideoMsg} importada(s) do Instagram.`
        );
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Erro ao importar fotos do Instagram.'
        );
      } finally {
        setLoadingPhotoInsta(false);
      }
      return;
    }

    if (!validateHttpUrl(trimmed)) {
      setError('Informe uma URL HTTP ou HTTPS válida para adicionar à galeria.');
      return;
    }
    onChangeGallery([...gallery, trimmed].slice(0, 12));
    setNewPhotoUrl('');
  }

  async function handleSaveEditedPhotoUrl(index: number) {
    setError(null);
    setInfoNotice(null);
    const trimmed = editingUrlValue.trim();
    if (!trimmed) {
      setError('Informe uma URL válida.');
      return;
    }

    let resolvedUrl = trimmed;
    if (isInstagramInput(trimmed)) {
      setLoadingPhotoInsta(true);
      try {
        const result = await fetchInstagramMedia(trimmed);
        const firstImage = result.photos[0] || result.logoUrl;
        if (!firstImage) {
          setError(
            result.warning ||
              'Não foi possível obter a imagem desse link do Instagram.'
          );
          return;
        }
        resolvedUrl = firstImage;
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : 'Não foi possível obter a imagem desse link do Instagram.'
        );
        return;
      } finally {
        setLoadingPhotoInsta(false);
      }
    } else if (!validateHttpUrl(trimmed)) {
      setError('A URL editada precisa ser HTTP ou HTTPS.');
      return;
    }

    const next = [...gallery];
    next[index] = resolvedUrl;
    onChangeGallery(next);
    setEditingIndex(null);
    setEditingUrlValue('');
  }

  async function handleReplacePhotoUpload(
    index: number,
    e: ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setInfoNotice(null);
    try {
      const dataUrl = await readImageFileAsDataUrl(file);
      const next = [...gallery];
      next[index] = dataUrl;
      onChangeGallery(next);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao substituir foto.'
      );
    }
  }

  function handleRemovePhoto(index: number) {
    setError(null);
    onChangeGallery(gallery.filter((_, i) => i !== index));
    if (editingIndex === index) {
      setEditingIndex(null);
    }
  }

  function handleAddVideoUrl() {
    if (!onChangeVideos) return;
    setError(null);
    setInfoNotice(null);
    const trimmed = newVideoUrl.trim();
    const parsed = parseSafeVideoSource(trimmed);
    if (!parsed) {
      setError(
        'URL de vídeo inválida. Use link do YouTube, Vimeo ou arquivo direto (.mp4, .webm, .ogg).'
      );
      return;
    }
    if (videos.includes(trimmed)) {
      setNewVideoUrl('');
      return;
    }
    onChangeVideos([...videos, trimmed].slice(0, 6));
    setNewVideoUrl('');
  }

  async function handleVideoUpload(e: ChangeEvent<HTMLInputElement>) {
    if (!onChangeVideos) return;
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setInfoNotice(null);
    try {
      const dataUrl = await readVideoFileAsDataUrl(file);
      onChangeVideos([...videos, dataUrl].slice(0, 6));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao carregar arquivo de vídeo.'
      );
    }
  }

  function handleRemoveVideo(index: number) {
    if (!onChangeVideos) return;
    setError(null);
    onChangeVideos(videos.filter((_, i) => i !== index));
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/60 dark:bg-black/70 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="media-editor-title"
    >
      <div className="w-full max-w-3xl max-h-[88vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
          <div>
            <h2
              id="media-editor-title"
              className="font-display text-base font-bold text-slate-900 dark:text-slate-100"
            >
              Editar logo, fotos e vídeos
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Todas as alterações refletem na hora na prévia e no HTML exportado.
              Aceita URL direta, link/@ do Instagram ou upload local.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar editor de mídia"
            className="p-1.5 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {error && (
            <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 rounded-lg text-xs text-red-800 dark:text-red-200">
              {error}
            </div>
          )}

          {infoNotice && (
            <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 rounded-lg text-xs text-emerald-800 dark:text-emerald-200">
              {infoNotice}
            </div>
          )}

          {/* Logo Editor */}
          <section className="border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  Logo do estabelecimento
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {logo.source === 'favicon'
                    ? 'Sugestão aproximada obtida pelo favicon do domínio (pode ser substituída).'
                    : logo.url
                      ? 'Logo personalizada aplicada. Cole URL de imagem, link/@ do Instagram ou envie arquivo.'
                      : 'Nenhuma logo definida — exibindo iniciais da marca.'}
                </p>
              </div>

              <div className="h-12 w-12 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 flex items-center justify-center overflow-hidden shrink-0">
                {logo.url ? (
                  <img
                    src={logo.url}
                    alt={`Logo ${businessName}`}
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-contain p-1"
                  />
                ) : (
                  <span className="font-display text-sm font-bold text-slate-700 dark:text-slate-200">
                    {getBrandInitials(businessName)}
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={logoUrlInput}
                onChange={(e) => setLogoUrlInput(e.target.value)}
                placeholder="https://exemplo.com/logo.png ou https://instagram.com/empresa"
                className="flex-1 min-w-[200px] px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-600"
              />
              <button
                type="button"
                disabled={loadingLogoInsta}
                onClick={handleApplyLogoUrl}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                {loadingLogoInsta ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : isInstagramInput(logoUrlInput) ? (
                  <Instagram className="h-3.5 w-3.5 text-pink-600 dark:text-pink-400" />
                ) : (
                  <Link2 className="h-3.5 w-3.5" />
                )}
                <span>
                  {loadingLogoInsta
                    ? 'Buscando logo...'
                    : isInstagramInput(logoUrlInput)
                      ? 'Puxar do Instagram'
                      : 'Aplicar URL'}
                </span>
              </button>

              <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg hover:bg-slate-800 dark:hover:bg-blue-700 cursor-pointer whitespace-nowrap">
                <Upload className="h-3.5 w-3.5" />
                <span>Enviar arquivo</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleLogoUpload}
                  className="hidden"
                />
              </label>

              {logo.url && (
                <button
                  type="button"
                  onClick={handleRemoveLogo}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 rounded-lg hover:bg-red-100 dark:hover:bg-red-900/50 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Usar iniciais</span>
                </button>
              )}
            </div>
          </section>

          {/* Gallery Editor */}
          <section className="border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  Fotos da galeria ({gallery.length}/12)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Adicione por upload, URL direta de imagem ou cole um link/@ do Instagram.
                </p>
              </div>

              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 cursor-pointer whitespace-nowrap">
                <ImagePlus className="h-3.5 w-3.5" />
                <span>Adicionar fotos (Upload)</span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={handleMultiplePhotosUpload}
                  className="hidden"
                />
              </label>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={newPhotoUrl}
                onChange={(e) => setNewPhotoUrl(e.target.value)}
                placeholder="https://exemplo.com/foto.jpg ou https://instagram.com/empresa"
                className="flex-1 px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-600"
              />
              <button
                type="button"
                disabled={loadingPhotoInsta}
                onClick={handleAddPhotoUrl}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                {loadingPhotoInsta && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                <span>
                  {loadingPhotoInsta
                    ? 'Importando...'
                    : isInstagramInput(newPhotoUrl)
                      ? 'Puxar do Instagram'
                      : 'Adicionar URL'}
                </span>
              </button>
            </div>

            {gallery.length === 0 ? (
              <div className="p-6 text-center bg-slate-50 dark:bg-slate-800/50 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-500 dark:text-slate-400">
                Nenhuma foto na galeria. Adicione por upload ou URL acima.
              </div>
            ) : (
              <div className="space-y-3">
                {gallery.map((photoUrl, idx) => (
                  <div
                    key={`${idx}-${photoUrl.slice(0, 24)}`}
                    className="p-3 border border-slate-200 dark:border-slate-800 rounded-lg flex flex-col sm:flex-row sm:items-center gap-3"
                  >
                    <img
                      src={photoUrl}
                      alt={`Foto ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="h-16 w-24 object-cover rounded border border-slate-200 dark:border-slate-700 shrink-0 bg-slate-100 dark:bg-slate-800"
                    />

                    <div className="flex-1 min-w-0">
                      {editingIndex === idx ? (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={editingUrlValue}
                            onChange={(e) => setEditingUrlValue(e.target.value)}
                            placeholder="https://... ou @instagram"
                            className="flex-1 px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-blue-500 rounded text-slate-900 dark:text-slate-100"
                          />
                          <button
                            type="button"
                            disabled={loadingPhotoInsta}
                            onClick={() => handleSaveEditedPhotoUrl(idx)}
                            className="px-2.5 py-1.5 text-xs font-semibold text-white bg-blue-600 rounded disabled:opacity-60 cursor-pointer"
                          >
                            Salvar
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingIndex(null)}
                            className="px-2 py-1.5 text-xs text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <div className="space-y-1">
                          <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                            Imagem {idx + 1}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                            {photoUrl.startsWith('data:')
                              ? 'Imagem incorporada localmente (Data URL)'
                              : photoUrl}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingIndex(idx);
                          setEditingUrlValue(
                            photoUrl.startsWith('data:') ? '' : photoUrl
                          );
                        }}
                        className="px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Editar URL
                      </button>

                      <label className="px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 rounded hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer">
                        Substituir
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => handleReplacePhotoUpload(idx, e)}
                          className="hidden"
                        />
                      </label>

                      <button
                        type="button"
                        onClick={() => handleRemovePhoto(idx)}
                        aria-label={`Remover foto ${idx + 1}`}
                        className="p-1.5 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900/70 rounded hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Videos Editor */}
          {onChangeVideos && (
            <section className="border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                    Vídeos do site ({videos.length}/6)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Adicione links do YouTube, Vimeo, URL direta (.mp4/.webm) ou envie um vídeo curto (até 4 MB).
                  </p>
                </div>

                <label className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg hover:bg-slate-800 dark:hover:bg-blue-700 cursor-pointer whitespace-nowrap">
                  <Film className="h-3.5 w-3.5" />
                  <span>Enviar vídeo</span>
                  <input
                    type="file"
                    accept="video/mp4,video/webm,video/ogg"
                    onChange={handleVideoUpload}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="url"
                  value={newVideoUrl}
                  onChange={(e) => setNewVideoUrl(e.target.value)}
                  placeholder="https://www.youtube.com/watch?v=... ou https://.../video.mp4"
                  className="flex-1 px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-600"
                />
                <button
                  type="button"
                  onClick={handleAddVideoUrl}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
                >
                  Adicionar vídeo
                </button>
              </div>

              {videos.length === 0 ? (
                <div className="p-5 text-center bg-slate-50 dark:bg-slate-800/50 border border-dashed border-slate-300 dark:border-slate-700 rounded-lg text-xs text-slate-500 dark:text-slate-400">
                  Nenhum vídeo adicionado. Use o campo acima para incluir YouTube, Vimeo ou MP4.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {videos.map((videoUrl, idx) => {
                    const parsed = parseSafeVideoSource(videoUrl);
                    return (
                      <div
                        key={`${idx}-${videoUrl.slice(0, 24)}`}
                        className="p-3 border border-slate-200 dark:border-slate-800 rounded-lg flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="h-10 w-10 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                            <Film className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                              Vídeo {idx + 1} · {parsed?.label || 'Vídeo'}
                            </div>
                            <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                              {videoUrl.startsWith('data:')
                                ? 'Vídeo enviado localmente (Data URL)'
                                : videoUrl}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleRemoveVideo(idx)}
                          aria-label={`Remover vídeo ${idx + 1}`}
                          className="p-1.5 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-900/70 rounded hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer shrink-0"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 text-xs font-semibold text-white bg-slate-900 dark:bg-blue-600 rounded-lg hover:bg-slate-800 dark:hover:bg-blue-700 cursor-pointer"
          >
            Concluir edição
          </button>
        </div>
      </div>
    </div>
  );
}
