import React from 'react';
import { Check, Minus, Plus, X } from 'lucide-react';
import {
  PRICE_BADGE_VARIANTS,
  type BadgeLayer,
  type PriceBadgeVariant,
} from '@/lib/studioTemplates';

export interface StudioPriceEditModalProps {
  layer: BadgeLayer | null;
  lang: 'bn' | 'en';
  onClose: () => void;
  onUpdate: (patch: Partial<BadgeLayer>, recordHistory?: boolean) => void;
}

const CURRENCY_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '৳', label: '৳' },
  { value: 'Tk ', label: 'Tk' },
  { value: 'BDT ', label: 'BDT' },
  { value: '$', label: '$' },
  { value: '', label: 'নেই' },
];

const LABEL_PRESETS = ['', 'PRICE', 'ONLY', 'OFFER', 'SALE', 'NEW', 'দাম'];
const PRICE_DELTAS = [-100, -50, -10, 10, 50, 100];

const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

function stepPriceValue(raw: string, delta: number): string {
  const isBangla = /[০-৯]/.test(raw);
  const ascii = raw.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d))).replace(/[^\d]/g, '');
  const current = parseInt(ascii || '0', 10);
  const next = Math.max(0, current + delta);
  const str = String(next);
  return isBangla ? str.replace(/\d/g, (d) => BN_DIGITS[Number(d)]) : str;
}

const StudioPriceEditModal: React.FC<StudioPriceEditModalProps> = ({
  layer,
  lang,
  onClose,
  onUpdate,
}) => {
  if (!layer) return null;

  const selectVariant = (variant: PriceBadgeVariant) => {
    const meta = PRICE_BADGE_VARIANTS.find((v) => v.id === variant);
    if (!meta) return;
    onUpdate(
      {
        variant,
        bgColor: meta.defaultBg,
        accentColor: meta.defaultAccent,
        textColor: meta.defaultText,
      },
      true,
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[var(--st-backdrop)] flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-[var(--st-surface)] border border-[var(--st-border-strong)] shadow-2xl overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 bg-[#2D70E8] text-white flex items-center justify-between gap-2">
          <span className="font-semibold text-[13px]">
            {lang === 'bn' ? 'প্রাইস ট্যাগ এডিট করুন' : 'Edit Price Tag'}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-7 h-7 rounded-md hover:bg-white/15 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3.5 max-h-[75vh] overflow-y-auto">
          {/* Main Price Input + +/- Controls */}
          <div className="space-y-2">
            <label className="block text-[11px] font-medium text-[var(--st-text-muted)]">
              {lang === 'bn' ? 'মূল্য (যে কোনো সংখ্যা লিখুন)' : 'Current Price'}
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onUpdate({ price: stepPriceValue(layer.price, -10) }, true)}
                className="w-10 h-11 rounded-xl bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] flex items-center justify-center cursor-pointer text-[var(--st-text)] shrink-0"
              >
                <Minus className="w-4 h-4" />
              </button>
              <input
                type="text"
                autoFocus
                value={layer.price}
                onChange={(e) => onUpdate({ price: e.target.value }, false)}
                placeholder="450"
                className="flex-1 min-w-0 h-11 px-3 rounded-xl bg-[var(--st-elev)] border border-[var(--st-border-strong)] text-center text-lg font-bold text-[var(--st-text)] tabular-nums focus:outline-none focus:border-[#2D70E8]"
              />
              <button
                type="button"
                onClick={() => onUpdate({ price: stepPriceValue(layer.price, 10) }, true)}
                className="w-10 h-11 rounded-xl bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] flex items-center justify-center cursor-pointer text-[var(--st-text)] shrink-0"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-6 gap-1">
              {PRICE_DELTAS.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => onUpdate({ price: stepPriceValue(layer.price, d) }, true)}
                  className="py-1.5 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] text-[10.5px] font-semibold tabular-nums text-[var(--st-text-soft)] cursor-pointer"
                >
                  {d > 0 ? `+${d}` : d}
                </button>
              ))}
            </div>
          </div>

          {/* Old Price + Label */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-medium text-[var(--st-text-muted)]">
                  {lang === 'bn' ? 'আগের দাম (কাটা)' : 'Old Price'}
                </label>
                {layer.oldPrice && (
                  <button
                    type="button"
                    onClick={() => onUpdate({ oldPrice: '' }, true)}
                    className="text-[10px] text-[var(--st-danger)] hover:underline cursor-pointer"
                  >
                    {lang === 'bn' ? 'মুছুন' : 'Clear'}
                  </button>
                )}
              </div>
              <input
                type="text"
                value={layer.oldPrice}
                onChange={(e) => onUpdate({ oldPrice: e.target.value }, false)}
                placeholder={lang === 'bn' ? 'যেমন: 550' : 'e.g. 550'}
                className="w-full h-9 px-2.5 rounded-lg bg-[var(--st-elev)] border border-[var(--st-border)] text-[var(--st-text)] focus:outline-none focus:border-[#2D70E8]"
              />
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-[var(--st-text-muted)]">
                {lang === 'bn' ? 'ট্যাগ লেখা' : 'Label Text'}
              </label>
              <input
                type="text"
                value={layer.label}
                onChange={(e) => onUpdate({ label: e.target.value }, false)}
                placeholder={lang === 'bn' ? 'যেমন: OFFER' : 'e.g. OFFER'}
                className="w-full h-9 px-2.5 rounded-lg bg-[var(--st-elev)] border border-[var(--st-border)] text-[var(--st-text)] focus:outline-none focus:border-[#2D70E8]"
              />
            </div>
          </div>

          {/* Quick Label Chips */}
          <div className="flex flex-wrap gap-1.5">
            {LABEL_PRESETS.map((lbl) => (
              <button
                key={lbl || 'none'}
                type="button"
                onClick={() => onUpdate({ label: lbl }, true)}
                className={`px-2.5 py-1 rounded-md border text-[10.5px] font-medium cursor-pointer ${
                  layer.label === lbl
                    ? 'bg-[#2D70E8] border-[#2D70E8] text-white'
                    : 'bg-[var(--st-elev)] border-[var(--st-border)] text-[var(--st-text-soft)]'
                }`}
              >
                {lbl || (lang === 'bn' ? 'লেখা নেই' : 'None')}
              </button>
            ))}
          </div>

          {/* Currency Chips */}
          <div className="space-y-1">
            <span className="block text-[11px] font-medium text-[var(--st-text-muted)]">
              {lang === 'bn' ? 'কারেন্সি চিহ্ন' : 'Currency'}
            </span>
            <div className="flex gap-1.5">
              {CURRENCY_OPTIONS.map((c) => (
                <button
                  key={c.label}
                  type="button"
                  onClick={() => onUpdate({ currency: c.value }, true)}
                  className={`flex-1 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                    layer.currency === c.value
                      ? 'bg-[#2D70E8] border-[#2D70E8] text-white'
                      : 'bg-[var(--st-elev)] border-[var(--st-border)] text-[var(--st-text-soft)]'
                  }`}
                >
                  {c.value === '' ? (lang === 'bn' ? 'নেই' : 'Off') : c.label}
                </button>
              ))}
            </div>
          </div>

          {/* Variant Selector */}
          <div className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[var(--st-text-muted)]">
              {lang === 'bn' ? 'ডিজাইন স্টাইল' : 'Tag Style'}
            </span>
            <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              {PRICE_BADGE_VARIANTS.map((v) => {
                const active = layer.variant === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => selectVariant(v.id)}
                    className={`shrink-0 px-2.5 py-2 rounded-lg border text-[10.5px] font-semibold cursor-pointer transition-all ${
                      active
                        ? 'ring-2 ring-[#2D70E8] border-[#2D70E8]'
                        : 'border-[var(--st-border)] opacity-85 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: v.defaultBg, color: v.defaultText }}
                  >
                    {lang === 'bn' ? v.labelBn : v.labelEn}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quick Colors */}
          <div className="grid grid-cols-3 gap-2">
            <label className="p-2 rounded-lg bg-[var(--st-elev)] border border-[var(--st-border)] flex items-center justify-between gap-1 cursor-pointer">
              <span className="text-[10.5px] text-[var(--st-text-soft)]">{lang === 'bn' ? 'বডি' : 'Fill'}</span>
              <input
                type="color"
                value={layer.bgColor}
                onChange={(e) => onUpdate({ bgColor: e.target.value }, false)}
                className="w-6 h-5 rounded cursor-pointer border-0 bg-transparent p-0"
              />
            </label>
            <label className="p-2 rounded-lg bg-[var(--st-elev)] border border-[var(--st-border)] flex items-center justify-between gap-1 cursor-pointer">
              <span className="text-[10.5px] text-[var(--st-text-soft)]">{lang === 'bn' ? 'বর্ডার' : 'Border'}</span>
              <input
                type="color"
                value={layer.accentColor}
                onChange={(e) => onUpdate({ accentColor: e.target.value }, false)}
                className="w-6 h-5 rounded cursor-pointer border-0 bg-transparent p-0"
              />
            </label>
            <label className="p-2 rounded-lg bg-[var(--st-elev)] border border-[var(--st-border)] flex items-center justify-between gap-1 cursor-pointer">
              <span className="text-[10.5px] text-[var(--st-text-soft)]">{lang === 'bn' ? 'লেখা' : 'Text'}</span>
              <input
                type="color"
                value={layer.textColor}
                onChange={(e) => onUpdate({ textColor: e.target.value }, false)}
                className="w-6 h-5 rounded cursor-pointer border-0 bg-transparent p-0"
              />
            </label>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-full h-10 rounded-xl bg-[#2D70E8] hover:bg-[#1D57C2] text-white font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>{lang === 'bn' ? 'সম্পন্ন' : 'Done'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default StudioPriceEditModal;
