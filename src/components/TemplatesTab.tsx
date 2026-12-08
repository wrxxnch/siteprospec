import { useState, type FormEvent } from 'react';
import { Check, Copy, Eye, Palette, Plus, Trash2 } from 'lucide-react';
import type { LayoutId, PaletteColors, SiteTemplate } from '../types/siteprospec';
import apiMarkdown from '../../api.md?raw';
import {
  CUSTOM_HTML_EXAMPLE,
  CUSTOM_HTML_PREVIEW_DATA,
  renderCustomHtmlTemplate,
} from '../services/customHtmlTemplate';

interface TemplatesTabProps {
  templates: SiteTemplate[];
  selectedTemplateId: string;
  selectedLayout: LayoutId;
  colors: PaletteColors;
  onSelectTemplate: (template: SiteTemplate) => void;
  onChangeLayout: (layout: LayoutId) => void;
  onChangeColor: (key: keyof PaletteColors, value: string) => void;
  onCreateCustomTemplate: (template: Omit<SiteTemplate, 'id' | 'isCustom' | 'createdAt'>) => void;
  onDeleteCustomTemplate: (id: string) => void;
}

export const LAYOUT_OPTIONS: Array<{
  id: LayoutId;
  label: string;
  summary: string;
}> = [
  { id: 'moderno', label: 'Moderno', summary: 'Cartões definidos e foco em conversão.' },
  { id: 'elegante', label: 'Elegante', summary: 'Espaçamento amplo e tipografia refinada.' },
  { id: 'minimalista', label: 'Minimalista', summary: 'Linhas finas, leitura limpa e direta.' },
  {
    id: 'glassmorfismo',
    label: 'Glassmorfismo',
    summary: 'Superfícies translúcidas com desfoque e gradientes suaves.',
  },
  { id: 'bento', label: 'Bento grid', summary: 'Blocos modulares assimétricos em grade.' },
  {
    id: 'hero_dividido',
    label: 'Hero dividido',
    summary: 'Texto e imagem lado a lado, adaptável ao celular.',
  },
];

export function TemplatesTab({
  templates,
  selectedTemplateId,
  selectedLayout,
  colors,
  onSelectTemplate,
  onChangeLayout,
  onChangeColor,
  onCreateCustomTemplate,
  onDeleteCustomTemplate,
}: TemplatesTabProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [newLayout, setNewLayout] = useState<LayoutId>('moderno');
  const [newColors, setNewColors] = useState<PaletteColors>({
    primary: '#1D4ED8',
    secondary: '#0F172A',
    tertiary: '#EFF6FF',
  });
  const [prompt, setPrompt] = useState('');
  const [htmlTemplate, setHtmlTemplate] = useState(CUSTOM_HTML_EXAMPLE);
  const [formMsg, setFormMsg] = useState<string | null>(null);
  const [copyMsg, setCopyMsg] = useState<string | null>(null);

  function handleCreate(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !prompt.trim()) return;
    onCreateCustomTemplate({
      name: name.trim(),
      description:
        description.trim() || 'Template personalizado salvo neste navegador.',
      layout: newLayout,
      colors: { ...newColors },
      prompt: prompt.trim(),
      htmlTemplate: htmlTemplate.trim() || undefined,
    });
    setName('');
    setDescription('');
    setPrompt('');
    setHtmlTemplate(CUSTOM_HTML_EXAMPLE);
    setFormMsg('Template personalizado criado e salvo localmente.');
    window.setTimeout(() => setFormMsg(null), 3000);
  }

  async function handleCopyHtml() {
    try {
      await navigator.clipboard.writeText(htmlTemplate || CUSTOM_HTML_EXAMPLE);
      setCopyMsg('HTML copiado. Você pode colar e adaptar o exemplo.');
    } catch {
      setCopyMsg('Selecione o código no campo e copie com Ctrl+C ou Cmd+C.');
    }
    window.setTimeout(() => setCopyMsg(null), 3500);
  }

  async function handleCopyApiMarkdown() {
    try {
      await navigator.clipboard.writeText(apiMarkdown);
      setCopyMsg('Conteúdo de api.md copiado para a área de transferência.');
    } catch {
      setCopyMsg('Não foi possível acessar a área de transferência neste navegador.');
    }
    window.setTimeout(() => setCopyMsg(null), 3500);
  }

  return (
    <div className="space-y-8">
      {/* Top Controls: Layout + Independent 3-Color Palette */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-100">
              Layout e Paleta Ativa
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Trocar o layout mantém suas três cores intactas. Cada cor é ajustada de
              forma independente.
            </p>
          </div>
        </div>

        {/* 6 Layouts */}
        <div className="space-y-2.5">
          <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
            6 Layouts Prontos
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {LAYOUT_OPTIONS.map((item) => {
              const active = selectedLayout === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChangeLayout(item.id)}
                  className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                    active
                      ? 'border-blue-600 bg-blue-50/40 dark:bg-blue-950/30'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                      {item.label}
                    </span>
                    {active && (
                      <Check className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    )}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                    {item.summary}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* 3 Independent Palette Controls */}
        <div className="border-t border-slate-100 dark:border-slate-800 pt-5 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
            <Palette className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
            <span>Paleta Independente (3 cores)</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {(
              [
                { key: 'primary', label: 'Cor Primária', hint: 'Botões e destaques' },
                { key: 'secondary', label: 'Cor Secundária', hint: 'Títulos e rodapé' },
                { key: 'tertiary', label: 'Cor Terciária', hint: 'Fundos suaves e detalhes' },
              ] as const
            ).map((c) => (
              <div
                key={c.key}
                className="flex items-center gap-3 p-3 border border-slate-200 dark:border-slate-800 rounded-lg bg-slate-50/50 dark:bg-slate-800/50"
              >
                <input
                  type="color"
                  aria-label={c.label}
                  value={colors[c.key]}
                  onChange={(e) => onChangeColor(c.key, e.target.value)}
                  className="h-9 w-11 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {c.label}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {c.hint}
                  </div>
                </div>
                <input
                  type="text"
                  value={colors[c.key]}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (/^#[0-9A-Fa-f]{0,6}$/.test(val)) {
                      onChangeColor(c.key, val);
                    }
                  }}
                  aria-label={`Hex ${c.label}`}
                  className="w-20 px-2 py-1 text-xs font-mono bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded text-slate-800 dark:text-slate-200"
                />
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Template Gallery (Default + Custom) */}
      <section className="space-y-3">
        <div>
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
            Biblioteca de Templates
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            O template selecionado define o direcionamento de texto e estilo visual
            aplicado na geração por IA.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {templates.map((tpl) => {
            const isSelected = tpl.id === selectedTemplateId;
            return (
              <div
                key={tpl.id}
                className={`bg-white dark:bg-slate-900 border rounded-xl p-5 flex flex-col justify-between gap-4 transition-colors ${
                  isSelected
                    ? 'border-blue-600 ring-1 ring-blue-600/20'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h4 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                        {tpl.name}
                      </h4>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {LAYOUT_OPTIONS.find((l) => l.id === tpl.layout)?.label || tpl.layout}
                        {' · '}
                        {tpl.isCustom ? 'Personalizado' : 'Padrão'}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0" aria-label="Cores do template">
                      <span
                        className="h-4 w-4 rounded border border-slate-200 dark:border-slate-700"
                        style={{ backgroundColor: tpl.colors.primary }}
                      />
                      <span
                        className="h-4 w-4 rounded border border-slate-200 dark:border-slate-700"
                        style={{ backgroundColor: tpl.colors.secondary }}
                      />
                      <span
                        className="h-4 w-4 rounded border border-slate-200 dark:border-slate-700"
                        style={{ backgroundColor: tpl.colors.tertiary }}
                      />
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {tpl.description}
                  </p>
                  <div className="p-2.5 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-lg text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      Diretriz IA:{' '}
                    </span>
                    {tpl.prompt}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => onSelectTemplate(tpl)}
                    className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-slate-900 dark:bg-blue-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {isSelected ? 'Selecionado' : 'Usar Template'}
                  </button>

                  {tpl.isCustom && (
                    <button
                      type="button"
                      onClick={() => onDeleteCustomTemplate(tpl.id)}
                      aria-label={`Remover template ${tpl.name}`}
                      className="p-1.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Create Custom Template */}
      <form
        onSubmit={handleCreate}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5"
      >
        <div>
          <h3 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
            Criar Template Personalizado
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Salve novas combinações de layout, paleta de três cores e prompt de geração
            no navegador.
          </p>
        </div>

        {formMsg && (
          <div className="p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg text-xs text-emerald-800 dark:text-emerald-200">
            {formMsg}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Nome do template *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex.: Clínicas Premium"
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Layout base
            </label>
            <select
              value={newLayout}
              onChange={(e) => setNewLayout(e.target.value as LayoutId)}
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 focus:outline-none focus:border-blue-600"
            >
              {LAYOUT_OPTIONS.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Descrição
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Resumo de quando usar este template"
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-600"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Três cores do template
            </label>
            <div className="flex items-center gap-3">
              {(['primary', 'secondary', 'tertiary'] as const).map((k) => (
                <label
                  key={k}
                  className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300"
                >
                  <input
                    type="color"
                    value={newColors[k]}
                    onChange={(e) =>
                      setNewColors((prev) => ({ ...prev, [k]: e.target.value }))
                    }
                    className="h-8 w-10 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 cursor-pointer"
                  />
                  <span>
                    {k === 'primary'
                      ? '1ª'
                      : k === 'secondary'
                        ? '2ª'
                        : '3ª'}
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Prompt de orientação para conteúdo e imagens *
            </label>
            <textarea
              required
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Ex.: Destaque acolhimento humano, clareza de horários e agendamento rápido pelo WhatsApp."
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-blue-600"
            />
          </div>
        </div>

        <section className="space-y-3 border-t border-slate-100 dark:border-slate-800 pt-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                HTML da página
              </h4>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                O exemplo com placeholders já está no campo. Edite ou copie o HTML;
                limpe o campo se quiser usar apenas o prompt.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setHtmlTemplate(CUSTOM_HTML_EXAMPLE)}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Eye className="h-3.5 w-3.5" />
                Restaurar exemplo
              </button>
              <button
                type="button"
                onClick={handleCopyHtml}
                className="inline-flex items-center gap-2 rounded-lg border border-blue-300 dark:border-blue-800 px-3 py-2 text-xs font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40"
              >
                <Copy className="h-3.5 w-3.5" />
                Copiar HTML
              </button>
              <button
                type="button"
                onClick={handleCopyApiMarkdown}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <Copy className="h-3.5 w-3.5" />
                Copiar api.md
              </button>
            </div>
          </div>
          {copyMsg && (
            <p role="status" aria-live="polite" className="text-xs text-emerald-700 dark:text-emerald-300">
              {copyMsg}
            </p>
          )}

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <textarea
              value={htmlTemplate}
              onChange={(event) => setHtmlTemplate(event.target.value)}
              rows={18}
              spellCheck={false}
              aria-label="HTML personalizado do template"
              placeholder={'<!doctype html>\n<html lang="pt-BR">\n  <!-- Cole aqui seu HTML com $nomeempresa, $location, $foto1... -->\n</html>'}
              className="w-full min-h-[360px] resize-y rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-950 p-3 font-mono text-xs leading-relaxed text-emerald-100 placeholder:text-slate-500 focus:outline-none focus:border-blue-600"
            />
            <div className="min-w-0 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950">
              <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <Eye className="h-3.5 w-3.5" />
                Prévia com dados de exemplo
              </div>
              {htmlTemplate.trim() ? (
                <iframe
                  title="Prévia do template HTML"
                  sandbox=""
                  srcDoc={renderCustomHtmlTemplate(htmlTemplate, CUSTOM_HTML_PREVIEW_DATA)}
                  className="h-[420px] w-full bg-white"
                />
              ) : (
                <div className="flex h-[420px] items-center justify-center p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  Cole HTML ou carregue o exemplo para ver a prévia aqui.
                </div>
              )}
            </div>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            O preview é isolado e não executa scripts. O HTML salvo é aplicado quando
            você gera e exporta a página.
          </p>
        </section>

        <button
          type="submit"
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-lg hover:bg-blue-700 transition-colors cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          <span>Salvar Template Personalizado</span>
        </button>
      </form>
    </div>
  );
}
