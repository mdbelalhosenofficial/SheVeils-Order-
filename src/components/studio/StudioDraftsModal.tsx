import React, { useEffect, useState } from 'react';
import { FolderOpen, Loader2, Plus, Trash2, X } from 'lucide-react';
import {
  deleteStudioDraft,
  listStudioDrafts,
  type StudioDraft,
} from '@/lib/studioDrafts';
import { getFormatById, type StudioFormatId } from '@/lib/studioTemplates';

interface StudioDraftsModalProps {
  lang: 'bn' | 'en';
  currentTitle: string;
  onSaveCurrent: () => Promise<void>;
  onLoadDraft: (draft: StudioDraft) => void;
  onClose: () => void;
}

export const StudioDraftsModal: React.FC<StudioDraftsModalProps> = ({
  lang,
  currentTitle,
  onSaveCurrent,
  onLoadDraft,
  onClose,
}) => {
  const [drafts, setDrafts] = useState<StudioDraft[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const refresh = async () => {
    setLoading(true);
    const items = await listStudioDrafts();
    setDrafts(items);
    setLoading(false);
  };

  useEffect(() => {
    void refresh();
  }, []);

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await onSaveCurrent();
      await refresh();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    await deleteStudioDraft(id);
    setDrafts((prev) => prev.filter((d) => d.id !== id));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[70] bg-[var(--st-backdrop)] backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4 text-[var(--st-text)]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-[740px] max-h-[86vh] bg-[var(--st-surface)] border border-[var(--st-border-strong)] rounded-t-2xl sm:rounded-2xl shadow-[var(--st-shadow)] flex flex-col overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-[var(--st-border)] flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-sm font-semibold">
              {lang === 'bn' ? 'সংরক্ষিত ডিজাইন (ড্রাফট)' : 'Saved Designs'}
            </h2>
            <p className="text-[11px] text-[var(--st-text-muted)]">
              {lang === 'bn'
                ? 'এই ডিভাইসে স্থায়ীভাবে সেভ থাকে — পরে আবার এডিট করতে পারবেন'
                : 'Stored on this device so you can continue editing anytime'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="h-8 px-3 rounded-lg bg-[var(--st-emerald)] hover:bg-[var(--st-emerald-hover)] text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
              <span>{lang === 'bn' ? 'বর্তমানটি সেভ' : 'Save Current'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="w-8 h-8 rounded-lg hover:bg-[var(--st-elev)] flex items-center justify-center cursor-pointer text-[var(--st-text-muted)] hover:text-[var(--st-text)]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          <div className="mb-4 text-[11px] text-[var(--st-text-muted)]">
            {lang === 'bn' ? 'চলমান প্রজেক্ট:' : 'Current project:'}{' '}
            <span className="text-[var(--st-text)] font-medium">{currentTitle}</span>
          </div>

          {loading ? (
            <div className="py-12 flex items-center justify-center text-[var(--st-text-muted)] gap-2 text-xs">
              <Loader2 className="w-4 h-4 animate-spin text-[var(--st-gold)]" />
              <span>{lang === 'bn' ? 'লোড হচ্ছে...' : 'Loading drafts...'}</span>
            </div>
          ) : drafts.length === 0 ? (
            <div className="py-12 flex flex-col items-center justify-center text-center gap-2">
              <FolderOpen className="w-8 h-8 text-[var(--st-text-muted)]" />
              <div className="text-xs font-medium text-[var(--st-text-soft)]">
                {lang === 'bn' ? 'এখনো কোনো ডিজাইন সেভ করা হয়নি' : 'No saved designs yet'}
              </div>
              <p className="text-[11px] text-[var(--st-text-muted)] max-w-xs">
                {lang === 'bn'
                  ? 'উপরের “বর্তমানটি সেভ” বাটনে ক্লিক করে আপনার ডিজাইনটি রেখে দিন।'
                  : 'Tap "Save Current" above to keep this design for later editing.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {drafts.map((draft) => {
                const fmt = getFormatById(draft.formatId as StudioFormatId);
                const dateStr = new Date(draft.updatedAt).toLocaleDateString(
                  lang === 'bn' ? 'bn-BD' : 'en-US',
                  { month: 'short', day: 'numeric' },
                );
                return (
                  <div
                    key={draft.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      onLoadDraft(draft);
                      onClose();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onLoadDraft(draft);
                        onClose();
                      }
                    }}
                    className="group rounded-xl bg-[var(--st-elev)] border border-[var(--st-border)] hover:border-[var(--st-gold)] overflow-hidden text-left cursor-pointer transition-colors"
                  >
                    <div className="h-36 studio-drafting-bg p-2.5 flex items-center justify-center relative">
                      {draft.thumbnailDataUrl ? (
                        <img
                          src={draft.thumbnailDataUrl}
                          alt={draft.title}
                          className="max-w-full max-h-full object-contain rounded shadow-md"
                        />
                      ) : (
                        <FolderOpen className="w-6 h-6 text-[var(--st-text-muted)]" />
                      )}
                      <button
                        type="button"
                        onClick={(e) => void handleDelete(draft.id, e)}
                        title={lang === 'bn' ? 'মুছে ফেলুন' : 'Delete'}
                        className="absolute top-2 right-2 w-7 h-7 rounded-md bg-black/70 hover:bg-[#B84242] text-stone-200 flex items-center justify-center opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="px-3 py-2 border-t border-[var(--st-border)]">
                      <div className="text-xs font-medium text-[var(--st-text)] truncate">
                        {draft.title}
                      </div>
                      <div className="text-[10.5px] text-[var(--st-text-muted)] tabular-nums">
                        {fmt.tag} · {dateStr}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default StudioDraftsModal;
