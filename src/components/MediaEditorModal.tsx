import { useState, type ChangeEvent } from 'react';
import {
  ImagePlus,
  Link2,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { LogoConfig } from '../types/siteprospec';

interface MediaEditorModalProps {
  open: boolean;
  onClose: () => void;
  businessName: string;
  logo: LogoConfig;
  gallery: string[];
  onChangeLogo: (next: LogoConfig) => void;
  onChangeGallery: (next: string[]) => void;
}

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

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

export function getBrandInitials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return 'SP';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export function MediaEditorModal({
  open,
  onClose,
  businessName,
  logo,
  gallery,
  onChangeLogo,
  onChangeGallery,
}: MediaEditorModalProps) {
  const [logoUrlInput, setLogoUrlInput] = useState(
    logo.url && logo.url.startsWith('http') ? logo.url : ''
  );
  const [newPhotoUrl, setNewPhotoUrl] = useState('');
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingUrlValue, setEditingUrlValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  async function handleLogoUpload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    try {
      const dataUrl = await readImageFileAsDataUrl(file);
      onChangeLogo({ url: dataUrl, source: 'upload' });
      setLogoUrlInput('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro no upload da logo.');
    }
  }

  function handleApplyLogoUrl() {
    setError(null);
    const trimmed = logoUrlInput.trim();
    if (!validateHttpUrl(trimmed)) {
      setError('Informe uma URL HTTP ou HTTPS válida para a logo.');
      return;
    }
    onChangeLogo({ url: trimmed, source: 'url' });
  }

  function handleRemoveLogo() {
    setError(null);
    setLogoUrlInput('');
    onChangeLogo({ url: null, source: 'none' });
  }

  async function handleMultiplePhotosUpload(e: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (files.length === 0) return;
    setError(null);

    try {
      const results = await Promise.all(files.map(readImageFileAsDataUrl));
      onChangeGallery([...gallery, ...results]);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Erro ao carregar imagens enviadas.'
      );
    }
  }

  function handleAddPhotoUrl() {
    setError(null);
    const trimmed = newPhotoUrl.trim();
    if (!validateHttpUrl(trimmed)) {
      setError('Informe uma URL HTTP ou HTTPS válida para adicionar à galeria.');
      return;
    }
    onChangeGallery([...gallery, trimmed]);
    setNewPhotoUrl('');
  }

  function handleSaveEditedPhotoUrl(index: number) {
    setError(null);
    const trimmed = editingUrlValue.trim();
    if (!validateHttpUrl(trimmed)) {
      setError('A URL editada precisa ser HTTP ou HTTPS.');
      return;
    }
    const next = [...gallery];
    next[index] = trimmed;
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
              Editar logo e fotos
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Todas as alterações refletem na hora na prévia e no HTML exportado.
              Uploads até 5 MB são incorporados em Data URL.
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
                      ? 'Logo personalizada aplicada.'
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
                type="url"
                value={logoUrlInput}
                onChange={(e) => setLogoUrlInput(e.target.value)}
                placeholder="https://exemplo.com/logo.png"
                className="flex-1 min-w-[200px] px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-600"
              />
              <button
                type="button"
                onClick={handleApplyLogoUrl}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>Aplicar URL</span>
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
                  Fotos da galeria ({gallery.length})
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Adicione várias fotos por upload ou informe uma URL HTTP/HTTPS.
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
                type="url"
                value={newPhotoUrl}
                onChange={(e) => setNewPhotoUrl(e.target.value)}
                placeholder="https://exemplo.com/foto.jpg"
                className="flex-1 px-3 py-2 text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-600"
              />
              <button
                type="button"
                onClick={handleAddPhotoUrl}
                className="px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
              >
                Adicionar URL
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
                            type="url"
                            value={editingUrlValue}
                            onChange={(e) => setEditingUrlValue(e.target.value)}
                            placeholder="https://..."
                            className="flex-1 px-2.5 py-1.5 text-xs bg-white dark:bg-slate-950 border border-blue-500 rounded text-slate-900 dark:text-slate-100"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveEditedPhotoUrl(idx)}
                            className="px-2.5 py-1.5 text-xs font-semibold text-white bg-blue-600 rounded cursor-pointer"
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
                              ? 'Arquivo enviado localmente (Data URL)'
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
