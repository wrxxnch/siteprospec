import { useEffect, useMemo, useState } from 'react';
import { FileCode2, Plus, RotateCcw, Save, Trash2 } from 'lucide-react';
import {
  CUSTOM_HTML_EXAMPLE,
  DEFAULT_HTML_EXAMPLES,
  renderCustomHtmlTemplate,
} from '../services/customHtmlTemplate';
import { useResolvedSamplePreviewData } from '../services/samplePhotos';
import type { HtmlTemplateExample } from '../types/siteprospec';

interface HtmlExamplesManagerProps {
  htmlExamples: HtmlTemplateExample[];
  loading: boolean;
  error: string | null;
  onSaveHtmlExamples: (examples: HtmlTemplateExample[]) => Promise<HtmlTemplateExample[]>;
  onLoadIntoTemplateEditor?: (example: HtmlTemplateExample) => void;
}

export function HtmlExamplesManager({
  htmlExamples,
  loading,
  error,
  onSaveHtmlExamples,
  onLoadIntoTemplateEditor,
}: HtmlExamplesManagerProps) {
  const availableExamples = useMemo(
    () => (htmlExamples.length > 0 ? htmlExamples : DEFAULT_HTML_EXAMPLES),
    [htmlExamples]
  );

  const [selectedId, setSelectedId] = useState(availableExamples[0].id);
  const [name, setName] = useState(availableExamples[0].name);
  const [description, setDescription] = useState(availableExamples[0].description);
  const [html, setHtml] = useState(availableExamples[0].html);
  const [isNew, setIsNew] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const resolvedPreviewData = useResolvedSamplePreviewData();

  useEffect(() => {
    if (dirty || isNew) return;
    const selected =
      availableExamples.find((ex) => ex.id === selectedId) || availableExamples[0];
    if (!selected) return;
    setSelectedId(selected.id);
    setName(selected.name);
    setDescription(selected.description);
    setHtml(selected.html);
  }, [availableExamples, dirty, isNew, selectedId]);

  function handleSelect(id: string) {
    const selected = availableExamples.find((ex) => ex.id === id);
    if (!selected) return;
    setSelectedId(selected.id);
    setName(selected.name);
    setDescription(selected.description);
    setHtml(selected.html);
    setIsNew(false);
    setDirty(false);
    setStatus(null);
  }

  function handleStartNew() {
    setSelectedId('');
    setName('');
    setDescription('');
    setHtml(CUSTOM_HTML_EXAMPLE);
    setIsNew(true);
    setDirty(true);
    setStatus(null);
  }

  async function handleSave() {
    if (!name.trim() || !html.trim()) {
      setStatus('Informe o nome e o código HTML do exemplo antes de salvar.');
      return;
    }

    const id = isNew ? `html-example-${Date.now()}` : selectedId;
    if (!id) {
      setStatus('Selecione um exemplo existente ou crie um novo.');
      return;
    }

    const baseList = htmlExamples.length > 0 ? htmlExamples : DEFAULT_HTML_EXAMPLES;
    const draft: HtmlTemplateExample = {
      id,
      name: name.trim(),
      description: description.trim(),
      html,
    };

    const nextExamples = isNew
      ? [...baseList, draft]
      : baseList.map((ex) => (ex.id === id ? draft : ex));

    setSaving(true);
    setStatus(null);
    try {
      const savedList = await onSaveHtmlExamples(nextExamples);
      const saved = savedList.find((ex) => ex.id === id) || draft;
      setSelectedId(saved.id);
      setName(saved.name);
      setDescription(saved.description);
      setHtml(saved.html);
      setIsNew(false);
      setDirty(false);
      setStatus('Exemplos atualizados e publicados para todos os usuários.');
    } catch (err) {
      setStatus(
        err instanceof Error ? err.message : 'Não foi possível publicar o exemplo HTML.'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (isNew || availableExamples.length <= 1) return;
    const nextExamples = availableExamples.filter((ex) => ex.id !== selectedId);
    setSaving(true);
    setStatus(null);
    try {
      const savedList = await onSaveHtmlExamples(nextExamples);
      const next = savedList[0] || DEFAULT_HTML_EXAMPLES[0];
      setSelectedId(next.id);
      setName(next.name);
      setDescription(next.description);
      setHtml(next.html);
      setIsNew(false);
      setDirty(false);
      setStatus('Exemplo removido da biblioteca compartilhada.');
    } catch (err) {
      setStatus(
        err instanceof Error ? err.message : 'Não foi possível remover o exemplo.'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleRestoreDefaults() {
    setSaving(true);
    setStatus(null);
    try {
      const savedList = await onSaveHtmlExamples(DEFAULT_HTML_EXAMPLES);
      const first = savedList[0] || DEFAULT_HTML_EXAMPLES[0];
      setSelectedId(first.id);
      setName(first.name);
      setDescription(first.description);
      setHtml(first.html);
      setIsNew(false);
      setDirty(false);
      setStatus('Biblioteca padrão restaurada e publicada para todos os usuários.');
    } catch (err) {
      setStatus(
        err instanceof Error ? err.message : 'Não foi possível restaurar os exemplos padrão.'
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-slate-900 dark:text-slate-100">
            <FileCode2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <h3 className="font-display text-base font-bold">
              Exemplos HTML Compartilhados
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Adicione ou edite exemplos HTML. Todos os exemplos publicados ficam
            imediatamente disponíveis na aba Templates para todos os usuários editarem.
          </p>
        </div>

        <button
          type="button"
          disabled={saving}
          onClick={handleRestoreDefaults}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Restaurar exemplos padrão</span>
        </button>
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
        >
          Não foi possível carregar a biblioteca remota: {error}
        </p>
      )}
      {loading && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Carregando exemplos compartilhados…
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <select
          value={isNew ? '__new' : selectedId}
          onChange={(e) => handleSelect(e.target.value)}
          aria-label="Selecionar exemplo HTML compartilhado"
          className="min-w-64 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
        >
          {isNew && <option value="__new">Novo exemplo não publicado</option>}
          {availableExamples.map((ex) => (
            <option key={ex.id} value={ex.id}>
              {ex.name}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={handleStartNew}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Novo exemplo</span>
        </button>

        {onLoadIntoTemplateEditor && html.trim() && (
          <button
            type="button"
            onClick={() =>
              onLoadIntoTemplateEditor({
                id: selectedId || 'preview-draft',
                name: name.trim() || 'Exemplo HTML',
                description: description.trim(),
                html,
              })
            }
            className="rounded-lg border border-blue-300 px-3 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-50 dark:border-blue-800 dark:text-blue-300 dark:hover:bg-blue-950/40 cursor-pointer"
          >
            Usar no editor de template
          </button>
        )}

        <button
          type="button"
          onClick={handleDelete}
          disabled={saving || isNew || availableExamples.length <= 1}
          className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-red-900 dark:text-red-300 dark:hover:bg-red-950/40 cursor-pointer"
        >
          <Trash2 className="h-3.5 w-3.5" />
          <span>Remover</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
            Nome do exemplo *
          </label>
          <input
            value={name}
            maxLength={100}
            onChange={(e) => {
              setName(e.target.value);
              setDirty(true);
            }}
            placeholder="Ex.: Restaurante Moderno"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
            Descrição
          </label>
          <input
            value={description}
            maxLength={300}
            onChange={(e) => {
              setDescription(e.target.value);
              setDirty(true);
            }}
            placeholder="Quando os usuários devem usar este exemplo"
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
        </div>

        <div className="md:col-span-2 grid grid-cols-1 xl:grid-cols-2 gap-4">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
              Código HTML *
            </label>
            <textarea
              value={html}
              rows={16}
              spellCheck={false}
              onChange={(e) => {
                setHtml(e.target.value);
                setDirty(true);
              }}
              aria-label="HTML do exemplo compartilhado"
              className="w-full h-[360px] resize-y rounded-lg border border-slate-300 bg-slate-950 p-3 font-mono text-xs leading-relaxed text-emerald-100 focus:outline-none focus:border-blue-600"
            />
          </div>

          <div className="min-w-0 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950">
            <div className="border-b border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 dark:border-slate-800 dark:text-slate-300">
              Prévia com dados de exemplo
            </div>
            {html.trim() ? (
              <iframe
                title="Prévia do exemplo HTML compartilhado"
                sandbox=""
                srcDoc={renderCustomHtmlTemplate(html, resolvedPreviewData)}
                className="h-[360px] w-full bg-white"
              />
            ) : (
              <div className="flex h-[360px] items-center justify-center text-xs text-slate-500">
                Digite HTML para visualizar a prévia.
              </div>
            )}
          </div>
        </div>
      </div>

      {status && (
        <p
          role="status"
          aria-live="polite"
          className="text-xs font-medium text-slate-700 dark:text-slate-300"
        >
          {status}
        </p>
      )}

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:cursor-wait disabled:opacity-60 cursor-pointer"
        >
          <Save className="h-3.5 w-3.5" />
          <span>
            {saving
              ? 'Publicando…'
              : isNew
                ? 'Publicar exemplo para todos'
                : 'Salvar e publicar alterações'}
          </span>
        </button>
      </div>
    </div>
  );
}
