import {
  IMAGE_MASK_SHAPES,
  type BackgroundFrameStyle,
  type ImageMaskShape,
  type StudioDocument,
  type StudioShapeKind,
} from '@/lib/studioTemplates';

export const QUICK_COLOR_SWATCHES: Array<{ hex: string; name: string }> = [
  { hex: '#FFFFFF', name: 'White' },
  { hex: '#111214', name: 'Black' },
  { hex: '#C8A355', name: 'Gold' },
  { hex: '#0D4A31', name: 'Emerald' },
  { hex: '#D89A8A', name: 'Rose Gold' },
  { hex: '#CBD5E1', name: 'Silver' },
  { hex: '#7F1D1D', name: 'Maroon' },
  { hex: '#1E3A5F', name: 'Navy' },
  { hex: '#F5EFE0', name: 'Cream' },
  { hex: '#B87333', name: 'Copper' },
  { hex: '#B76E79', name: 'Dusty Rose' },
  { hex: '#DC2626', name: 'Crimson' },
];

/** Converts any CSS color (hex, #rgb, rgb/rgba, transparent) to a valid #rrggbb for <input type="color"> */
export function toSafeHexColor(value: string | undefined | null, fallback = '#C8A355'): string {
  if (!value) return fallback;
  const v = value.trim();
  if (/^#[0-9a-f]{6}$/i.test(v)) return v;
  if (/^#[0-9a-f]{3}$/i.test(v)) {
    return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  }
  const m = v.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (m) {
    const hex = (n: string) => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0');
    return `#${hex(m[1])}${hex(m[2])}${hex(m[3])}`;
  }
  if (/^#[0-9a-f]{8}$/i.test(v)) return v.slice(0, 7);
  return fallback;
}

export const FRAME_OPTIONS: Array<{ id: BackgroundFrameStyle; bn: string; en: string }> = [
  { id: 'none', bn: 'ফ্রেম নেই', en: 'None' },
  { id: 'gold-double', bn: 'গোল্ড ডাবল', en: 'Gold Double' },
  { id: 'corner-flourish', bn: 'কর্নার ফ্রেম', en: 'Corners' },
  { id: 'emerald-border', bn: 'এমেরাল্ড', en: 'Emerald' },
  { id: 'arch-frame', bn: 'আর্চ ফ্রেম', en: 'Arch' },
  { id: 'wave-footer', bn: 'ওয়েভ ফুটার', en: 'Wave' },
  { id: 'split-panel', bn: 'স্প্লিট', en: 'Split' },
];

export const MASK_SHAPE_OPTIONS: Array<{ id: ImageMaskShape; bn: string; en: string }> =
  IMAGE_MASK_SHAPES.map((m) => ({ id: m.id, bn: m.labelBn, en: m.labelEn }));

export const SHADOW_PRESETS: Array<{ id: string; bn: string; en: string; blur: number; opacity: number }> = [
  { id: 'none', bn: 'নেই', en: 'None', blur: 0, opacity: 0 },
  { id: 'soft', bn: 'হালকা', en: 'Soft', blur: 18, opacity: 0.2 },
  { id: 'float', bn: 'ফ্লোট', en: 'Float', blur: 32, opacity: 0.3 },
  { id: 'deep', bn: 'গভীর', en: 'Deep', blur: 48, opacity: 0.42 },
];

export const SHAPE_OPTIONS: Array<{ id: StudioShapeKind; bn: string; en: string }> = [
  { id: 'rounded', bn: 'রাউন্ড কার্ড', en: 'Card' },
  { id: 'arch', bn: 'আর্চ ফ্রেম', en: 'Arch' },
  { id: 'circle', bn: 'সার্কেল', en: 'Circle' },
  { id: 'pill', bn: 'পিল শেপ', en: 'Pill' },
  { id: 'rect', bn: 'আয়তক্ষেত্র', en: 'Rect' },
  { id: 'line', bn: 'ডিভাইডার লাইন', en: 'Line' },
  { id: 'dashed-frame', bn: 'ড্যাশ ফ্রেম', en: 'Dashed' },
  { id: 'ribbon', bn: 'রিবন ব্যানার', en: 'Ribbon' },
  { id: 'badge-star', bn: 'স্টার সিল', en: 'Star' },
  { id: 'quote-mark', bn: 'কোটেশন “”', en: 'Quote' },
];

export const TEMPLATE_CATEGORIES: Array<{
  id: 'all' | 'product' | 'sale' | 'banner' | 'story' | 'brand';
  bn: string;
  en: string;
}> = [
  { id: 'all', bn: 'সব', en: 'All' },
  { id: 'product', bn: 'প্রোডাক্ট', en: 'Product' },
  { id: 'sale', bn: 'অফার', en: 'Sale' },
  { id: 'banner', bn: 'ব্যানার', en: 'Banner' },
  { id: 'story', bn: 'স্টোরি', en: 'Story' },
  { id: 'brand', bn: 'ব্র্যান্ড', en: 'Brand' },
];

export const QUICK_PRICE_PRESETS = ['290', '350', '490', '650', '890', '1250'];
export const QUICK_BADGE_LABELS = ['', 'NEW', 'BEST SELLER', 'SAVE 20%', 'EID OFFER', 'LIMITED'];

export const MAX_HISTORY = 30;

export function cloneDoc(doc: StudioDocument): StudioDocument {
  return {
    ...doc,
    layers: doc.layers.map((l) => ({ ...l })),
  };
}
