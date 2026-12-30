import React, { useState } from 'react';
import { Check, Copy, Download, Plus, Share2, Trash2, Upload, X } from 'lucide-react';
import {
  deleteCustomStudioTemplate,
  encodeTemplateSharePayload,
  importCustomTemplateFromJson,
  loadCustomStudioTemplates,
  saveCustomStudioTemplate,
  type CustomStudioTemplate,
} from '@/lib/studioCustomTemplates';
import { copyTextNativeOrWeb } from '@/lib/native';
import { triggerHaptic } from '@/lib/haptics';
import type { StudioDocument } from '@/lib/studioTemplates';

interface CustomTemplatesPanelProps {
  open: boolean;
  onClose: () => void;
  lang: 'bn' | 'en';
  currentDoc: StudioDocument;
  authorName: string;
  onApplyTemplate: (doc: StudioDocument, name: string) => void;
  showToast: (msg: string, opts?: { variant?: 'success' | 'error' | 'info' }) => void;
}

export const CustomTemplatesPanel: React.FC<CustomTemplatesPanelProps> = ({
  open,
  onClose,
  lang,
  currentDoc,
  authorName,
  onApplyTemplate,
  showToast,
}) => {
  const isBn = lang === 'bn';
  const [templates, setTemplates] = useState<CustomStudioTemplate[]>(() =>
    loadCustomStudioTemplates(),
  );
  const [newName, setNewName] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [importJson, setImportJson] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!open) return null;

  const handleSaveCurrent = () => {
    const clean = newName.trim();
    if (!clean) {
      showToast(isBn ? 'টেমপ্লেটের নাম লিখুন' : 'Enter a template name', { variant: 'error' });
      return;
    }
    const created = saveCustomStudioTemplate({
      name: clean,
      authorName,
      doc: currentDoc,
    });
    setTemplates((prev) => [created, ...prev]);
    setNewName('');
    triggerHaptic('success');
    showToast(isBn ? 'টিম টেমপ্লেট সেভ হয়েছে ✓' : 'Team template saved ✓');
  };

  const handleShareCopy = async (tpl: CustomStudioTemplate) => {
    const payload = encodeTemplateSharePayload(tpl);
    await copyTextNativeOrWeb(payload);
    setCopiedId(tpl.id);
    window.setTimeout(() => setCopiedId((cur) => (cur === tpl.id ? null : cur)), 2000);
    triggerHaptic('light');
    showToast(
      isBn
        ? 'শেয়ার কোড কপি হয়েছে — টিমের যেকোনো সদস্যকে পাঠান'
        : 'Share code copied — paste to share with your team',
    );
  };

  const handleImport = () => {
    const res = importCustomTemplateFromJson(importJson);
    if (!res.ok || !res.template) {
      showToast(res.error || (isBn ? 'সঠিক টেমপ্লেট কোড দিন' : 'Invalid template code'), {
        variant: 'error',
      });
      return;
    }
    setTemplates((prev) => [res.template!, ...prev]);
    setImportJson('');
    setImportOpen(false);
    triggerHaptic('success');
    showToast(isBn ? 'টেমপ্লেট সফলভাবে ইম্পোর্ট হয়েছে ✓' : 'Template imported ✓');
  };

  const handleDelete = (id: string) => {
    setTemplates(deleteCustomStudioTemplate(id));
    triggerHaptic('warning');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md max-h-[85dvh] flex flex-col bg-[var(--st-surface,var(--surface))] border border-[var(--st-border,var(--border))] rounded-t-3xl sm:rounded-3xl text-[var(--st-text,var(--text))] shadow-2xl overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-[var(--st-border,var(--border))] flex items-center justify-between gap-2 shrink-0">
          <h3 className="text-sm font-extrabold flex items-center gap-1.5">
            <Share2 className="w-4 h-4 text-[#C8A355]" />
            <span>{isBn ? 'টিমের শেয়ারযোগ্য টেমপ্লেট' : 'Shareable Team Templates'}</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={isBn ? 'বন্ধ করুন' : 'Close'}
            className="w-8 h-8 rounded-full bg-[var(--st-elev,var(--surface-2))] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {/* Save Current Design */}
          <div className="p-3 rounded-2xl bg-[var(--st-elev,var(--surface-2))] space-y-2">
            <div className="text-[11.5px] font-bold">
              {isBn ? 'বর্তমান ডিজাইন টেমপ্লেট হিসেবে রাখুন' : 'Save current design as template'}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={isBn ? 'যেমন: ঈদ অফার ফ্রেম' : 'e.g. Eid Offer Frame'}
                className="flex-1 h-9 px-3 rounded-xl bg-[var(--st-surface,var(--surface))] border border-[var(--st-border,var(--border))] text-xs focus:outline-none"
              />
              <button
                type="button"
                onClick={handleSaveCurrent}
                className="h-9 px-3 rounded-xl bg-[#166241] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isBn ? 'সেভ' : 'Save'}</span>
              </button>
            </div>
          </div>

          {/* Import Shared Code Toggle */}
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setImportOpen((v) => !v)}
              className="w-full h-9 rounded-xl border border-dashed border-[var(--st-border-strong,var(--border-strong))] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-[#C8A355]" />
              <span>{isBn ? 'টিমমেটের শেয়ার কোড ইম্পোর্ট করুন' : 'Import teammate share code'}</span>
            </button>

            {importOpen && (
              <div className="p-3 rounded-2xl bg-[var(--st-elev,var(--surface-2))] space-y-2">
                <textarea
                  rows={4}
                  value={importJson}
                  onChange={(e) => setImportJson(e.target.value)}
                  placeholder={isBn ? 'এখানে টেমপ্লেট JSON কোড পেস্ট করুন...' : 'Paste template JSON code here...'}
                  className="w-full p-2.5 rounded-xl bg-[var(--st-surface,var(--surface))] border border-[var(--st-border,var(--border))] text-[11px] font-mono resize-none focus:outline-none"
                />
                <button
                  type="button"
                  onClick={handleImport}
                  className="w-full h-9 rounded-xl bg-[#C8A355] text-black text-xs font-extrabold cursor-pointer"
                >
                  {isBn ? 'ইম্পোর্ট সম্পন্ন করুন' : 'Import Template'}
                </button>
              </div>
            )}
          </div>

          {/* Saved Templates List */}
          {templates.length === 0 ? (
            <div className="py-6 text-center text-xs text-[var(--st-text-muted,var(--text-muted))]">
              {isBn
                ? 'এখনো কোনো কাস্টম টেমপ্লেট সেভ করা হয়নি।'
                : 'No custom templates saved yet.'}
            </div>
          ) : (
            <div className="space-y-2">
              {templates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="p-3 rounded-2xl bg-[var(--st-elev,var(--surface-2))] border border-[var(--st-border,var(--border))] flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold truncate">{tpl.name}</div>
                    <div className="text-[10.5px] text-[var(--st-text-muted,var(--text-muted))] truncate">
                      {tpl.authorName} · {tpl.doc.layers.length} {isBn ? 'লেয়ার' : 'layers'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        onApplyTemplate(tpl.doc, tpl.name);
                        onClose();
                      }}
                      className="h-8 px-2.5 rounded-lg bg-[#166241] text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>{isBn ? 'প্রয়োগ' : 'Use'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleShareCopy(tpl)}
                      aria-label={isBn ? 'শেয়ার কোড কপি' : 'Copy share code'}
                      className="w-8 h-8 rounded-lg bg-[var(--st-surface,var(--surface))] border border-[var(--st-border,var(--border))] flex items-center justify-center cursor-pointer"
                    >
                      {copiedId === tpl.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(tpl.id)}
                      aria-label={isBn ? 'মুছুন' : 'Delete'}
                      className="w-8 h-8 rounded-lg bg-rose-500/12 text-rose-500 flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
