import React from 'react';
import { X } from 'lucide-react';
import { STUDIO_FORMATS, type StudioFormatId } from '@/lib/studioTemplates';

interface StudioFormatModalProps {
  currentFormatId: StudioFormatId;
  lang: 'bn' | 'en';
  onSelect: (formatId: StudioFormatId) => void;
  onClose: () => void;
}

const GROUPS: Array<{ id: 'social' | 'banner' | 'print'; bn: string; en: string }> = [
  { id: 'social', bn: 'সোশ্যাল মিডিয়া ও স্টোরি', en: 'Social & Stories' },
  { id: 'banner', bn: 'ব্যানার ও অ্যাডস', en: 'Banners & Ads' },
  { id: 'print', bn: 'প্রিন্ট ও ফ্লায়ার', en: 'Print & Flyers' },
];

export const StudioFormatModal: React.FC<StudioFormatModalProps> = ({
  currentFormatId,
  lang,
  onSelect,
  onClose,
}) => {
  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[70] bg-[var(--st-backdrop)] backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4 text-[var(--st-text)]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-[700px] max-h-[86vh] bg-[var(--st-surface)] border border-[var(--st-border-strong)] rounded-t-2xl sm:rounded-2xl shadow-[var(--st-shadow)] flex flex-col overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-[var(--st-border)] flex items-center justify-between gap-2 shrink-0">
          <div>
            <h2 className="text-sm font-semibold">
              {lang === 'bn' ? 'ক্যানভাস সাইজ বেছে নিন' : 'Canvas Size'}
            </h2>
            <p className="text-[11px] text-[var(--st-text-muted)]">
              {lang === 'bn' ? 'যেকোনো প্ল্যাটফর্মের জন্য নির্ভুল অনুপাত' : 'Exact aspect ratios for every platform'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-lg hover:bg-[var(--st-elev)] flex items-center justify-center cursor-pointer text-[var(--st-text-muted)] hover:text-[var(--st-text)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {GROUPS.map((grp) => {
            const list = STUDIO_FORMATS.filter((f) => f.category === grp.id);
            return (
              <div key={grp.id} className="space-y-2.5">
                <h3 className="text-[11.5px] font-medium text-[var(--st-text-muted)]">
                  {lang === 'bn' ? grp.bn : grp.en}
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {list.map((fmt) => {
                    const active = fmt.id === currentFormatId;
                    const ratio = fmt.width / fmt.height;
                    let boxW = 46;
                    let boxH = 46;
                    if (ratio >= 1) {
                      boxW = 58;
                      boxH = Math.max(18, Math.round(58 / ratio));
                    } else {
                      boxH = 54;
                      boxW = Math.max(22, Math.round(54 * ratio));
                    }
                    return (
                      <button
                        key={fmt.id}
                        type="button"
                        onClick={() => {
                          onSelect(fmt.id);
                          onClose();
                        }}
                        className={`p-3 rounded-xl border text-left flex flex-col gap-2.5 cursor-pointer transition-colors ${
                          active
                            ? 'bg-[var(--st-gold-soft)] border-[var(--st-gold)] text-[var(--st-text)]'
                            : 'bg-[var(--st-elev)] border-[var(--st-border)] hover:border-[var(--st-border-strong)] text-[var(--st-text-soft)]'
                        }`}
                      >
                        <div className="h-[60px] flex items-center justify-center">
                          <div
                            style={{ width: `${boxW}px`, height: `${boxH}px` }}
                            className={`rounded-sm border transition-colors ${
                              active
                                ? 'border-[var(--st-gold)] bg-[var(--st-gold-soft)]'
                                : 'border-[var(--st-text-muted)]/60 bg-[var(--st-surface)]'
                            }`}
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-[var(--st-text)] truncate">
                            {lang === 'bn' ? fmt.labelBn : fmt.labelEn}
                          </div>
                          <div className="text-[10.5px] text-[var(--st-text-muted)] tabular-nums">
                            {fmt.tag} · {fmt.width}×{fmt.height}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default StudioFormatModal;
