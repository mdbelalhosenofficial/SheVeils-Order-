export type StudioFormatId =
  | 'ig_post'
  | 'ig_portrait'
  | 'story'
  | 'fb_cover'
  | 'wide_banner'
  | 'fb_ad'
  | 'wa_status'
  | 'product_hd'
  | 'landscape_43'
  | 'pinterest'
  | 'a4_flyer'
  | 'x_header';

export interface StudioFormat {
  id: StudioFormatId;
  labelBn: string;
  labelEn: string;
  category: 'social' | 'banner' | 'print';
  width: number;
  height: number;
  tag: string;
}

export const STUDIO_FORMATS: StudioFormat[] = [
  { id: 'ig_post', labelBn: 'FB / IG পোস্ট', labelEn: 'FB / IG Post', category: 'social', width: 1080, height: 1080, tag: '1:1' },
  { id: 'ig_portrait', labelBn: 'পোর্ট্রেট পোস্ট', labelEn: 'Portrait Post', category: 'social', width: 1080, height: 1350, tag: '4:5' },
  { id: 'story', labelBn: 'স্টোরি / রিলস', labelEn: 'Story / Reel', category: 'social', width: 1080, height: 1920, tag: '9:16' },
  { id: 'fb_cover', labelBn: 'FB পেজ কভার', labelEn: 'FB Cover', category: 'banner', width: 1640, height: 624, tag: '820×312' },
  { id: 'wide_banner', labelBn: 'ব্যানার / YouTube', labelEn: 'Wide Banner', category: 'banner', width: 1920, height: 1080, tag: '16:9' },
  { id: 'fb_ad', labelBn: 'FB অ্যাড লিংক', labelEn: 'FB Ad Card', category: 'banner', width: 1200, height: 628, tag: '1.91:1' },
  { id: 'wa_status', labelBn: 'WhatsApp স্ট্যাটাস', labelEn: 'WA Status', category: 'social', width: 1080, height: 1920, tag: '9:16' },
  { id: 'product_hd', labelBn: 'প্রোডাক্ট কার্ড HD', labelEn: 'Product HD', category: 'social', width: 1200, height: 1200, tag: '1:1 HD' },
  { id: 'landscape_43', labelBn: 'ল্যান্ডস্কেপ ৪:৩', labelEn: 'Landscape 4:3', category: 'banner', width: 1200, height: 900, tag: '4:3' },
  { id: 'pinterest', labelBn: 'পিন্টারেস্ট পিন', labelEn: 'Pinterest Pin', category: 'social', width: 1000, height: 1500, tag: '2:3' },
  { id: 'a4_flyer', labelBn: 'A4 ফ্লায়ার / পোস্টার', labelEn: 'A4 Flyer', category: 'print', width: 1240, height: 1754, tag: 'A4' },
  { id: 'x_header', labelBn: 'হেডার ব্যানার', labelEn: 'Header Banner', category: 'banner', width: 1500, height: 500, tag: '3:1' },
];

export interface StudioFontOption {
  id: string;
  label: string;
  family: string;
  lang: 'bn' | 'en' | 'both';
  weightDefault: number;
  isCustom?: boolean;
}

export const STUDIO_FONTS: StudioFontOption[] = [
  { id: 'noto-bn', label: 'Noto Sans Bengali', family: '"Noto Sans Bengali", sans-serif', lang: 'both', weightDefault: 700 },
  { id: 'hind-siliguri', label: 'Hind Siliguri', family: '"Hind Siliguri", "Noto Sans Bengali", sans-serif', lang: 'both', weightDefault: 700 },
  { id: 'noto-serif-bn', label: 'Noto Serif Bengali', family: '"Noto Serif Bengali", Georgia, serif', lang: 'bn', weightDefault: 700 },
  { id: 'tiro-bangla', label: 'Tiro Bangla', family: '"Tiro Bangla", Georgia, serif', lang: 'bn', weightDefault: 400 },
  { id: 'baloo-da-2', label: 'Baloo Da 2', family: '"Baloo Da 2", sans-serif', lang: 'bn', weightDefault: 700 },
  { id: 'anek-bangla', label: 'Anek Bangla', family: '"Anek Bangla", sans-serif', lang: 'bn', weightDefault: 700 },
  { id: 'mina', label: 'Mina Bold', family: '"Mina", sans-serif', lang: 'bn', weightDefault: 700 },
  { id: 'galada', label: 'Galada (স্টাইলিশ)', family: '"Galada", cursive', lang: 'bn', weightDefault: 400 },
  { id: 'atma', label: 'Atma (মডার্ন)', family: '"Atma", cursive', lang: 'bn', weightDefault: 700 },
  { id: 'playfair', label: 'Playfair Display', family: '"Playfair Display", Georgia, serif', lang: 'en', weightDefault: 700 },
  { id: 'cormorant', label: 'Cormorant Garamond', family: '"Cormorant Garamond", Georgia, serif', lang: 'en', weightDefault: 700 },
  { id: 'cinzel', label: 'Cinzel Luxury', family: '"Cinzel", Georgia, serif', lang: 'en', weightDefault: 700 },
  { id: 'oswald', label: 'Oswald Condensed', family: '"Oswald", sans-serif', lang: 'en', weightDefault: 700 },
  { id: 'bebas', label: 'Bebas Neue', family: '"Bebas Neue", sans-serif', lang: 'en', weightDefault: 400 },
  { id: 'jakarta', label: 'Plus Jakarta Sans', family: '"Plus Jakarta Sans", sans-serif', lang: 'en', weightDefault: 800 },
  { id: 'pacifico', label: 'Pacifico Script', family: '"Pacifico", cursive', lang: 'en', weightDefault: 400 },
];

// Registry for user-uploaded custom fonts so Canvas renderer resolves them synchronously
const customFontRegistry = new Map<string, StudioFontOption>();

export function setRegisteredCustomFonts(fonts: StudioFontOption[]): void {
  customFontRegistry.clear();
  for (const f of fonts) {
    customFontRegistry.set(f.id, f);
  }
}

export function getAllStudioFonts(): StudioFontOption[] {
  return [...Array.from(customFontRegistry.values()), ...STUDIO_FONTS];
}

let fontsRequested = false;

export function loadStudioFontsOnce(onLoaded?: () => void): void {
  if (typeof document === 'undefined') return;
  if (!fontsRequested) {
    fontsRequested = true;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.id = 'sheveils-studio-fonts';
    link.href =
      'https://fonts.googleapis.com/css2?family=Anek+Bangla:wght@600;700;800&family=Atma:wght@600;700&family=Baloo+Da+2:wght@600;700;800&family=Bebas+Neue&family=Cinzel:wght@600;700;800&family=Cormorant+Garamond:ital,wght@0,600;0,700;1,600&family=Galada&family=Hind+Siliguri:wght@500;600;700&family=Mina:wght@400;700&family=Noto+Serif+Bengali:wght@600;700;800&family=Oswald:wght@500;600;700&family=Pacifico&family=Playfair+Display:ital,wght@0,600;0,700;0,800;1,600&family=Plus+Jakarta+Sans:wght@500;700;800&family=Tiro+Bangla:ital@0;1&display=swap';
    link.onload = () => {
      if (document.fonts && typeof document.fonts.ready?.then === 'function') {
        void document.fonts.ready.then(() => onLoaded?.());
      } else {
        onLoaded?.();
      }
    };
    document.head.appendChild(link);
  } else if (onLoaded && document.fonts && typeof document.fonts.ready?.then === 'function') {
    void document.fonts.ready.then(() => onLoaded());
  }
}

export type PriceBadgeVariant =
  | 'emerald-pill'
  | 'luxury-gold'
  | 'discount-slash'
  | 'starburst'
  | 'ribbon-corner'
  | 'circle-seal'
  | 'hanging-tag'
  | 'minimal-card'
  | 'bold-banner'
  | 'glass-pill';

export interface PriceBadgeVariantMeta {
  id: PriceBadgeVariant;
  labelBn: string;
  labelEn: string;
  defaultBg: string;
  defaultAccent: string;
  defaultText: string;
}

export const PRICE_BADGE_VARIANTS: PriceBadgeVariantMeta[] = [
  { id: 'emerald-pill', labelBn: 'এমেরাল্ড পিল', labelEn: 'Emerald Pill', defaultBg: '#114A31', defaultAccent: '#D4AF37', defaultText: '#FFFFFF' },
  { id: 'luxury-gold', labelBn: 'লাক্সারি গোল্ড', labelEn: 'Luxury Gold', defaultBg: '#1A1C1B', defaultAccent: '#DFB660', defaultText: '#F8E3A6' },
  { id: 'discount-slash', labelBn: 'ডিসকাউন্ট স্ল্যাশ', labelEn: 'Discount Slash', defaultBg: '#0E432C', defaultAccent: '#F59E0B', defaultText: '#FFFFFF' },
  { id: 'starburst', labelBn: 'স্টারবার্স্ট সেল', labelEn: 'Starburst Sale', defaultBg: '#B91C1C', defaultAccent: '#FCD34D', defaultText: '#FFFFFF' },
  { id: 'ribbon-corner', labelBn: 'রিবন ট্যাগ', labelEn: 'Ribbon Tag', defaultBg: '#7F1D1D', defaultAccent: '#FDE68A', defaultText: '#FFFFFF' },
  { id: 'circle-seal', labelBn: 'সার্কেল সিল', labelEn: 'Circle Seal', defaultBg: '#0F3D29', defaultAccent: '#E2BA64', defaultText: '#FFFFFF' },
  { id: 'hanging-tag', labelBn: 'প্রাইস ট্যাগ', labelEn: 'Swing Tag', defaultBg: '#FFFDF8', defaultAccent: '#114A31', defaultText: '#114A31' },
  { id: 'minimal-card', labelBn: 'মিনিমাল কার্ড', labelEn: 'Minimal Card', defaultBg: '#FFFFFF', defaultAccent: '#C69A42', defaultText: '#111827' },
  { id: 'bold-banner', labelBn: 'বোল্ড অফার', labelEn: 'Bold Promo', defaultBg: '#111827', defaultAccent: '#F59E0B', defaultText: '#FFFFFF' },
  { id: 'glass-pill', labelBn: 'ডার্ক গ্লাস', labelEn: 'Dark Glass', defaultBg: '#0B1712', defaultAccent: '#E7C572', defaultText: '#FFFFFF' },
];

export type BackgroundPresetId =
  | 'pure-white'
  | 'pure-black'
  | 'cream-luxury'
  | 'royal-emerald'
  | 'obsidian-gold'
  | 'warm-sand'
  | 'soft-rose'
  | 'slate-studio'
  | 'mint-mist'
  | 'midnight-navy'
  | 'maroon-eid'
  | 'peach-glow'
  | 'charcoal-matte'
  | 'transparent';

export interface BackgroundPreset {
  id: BackgroundPresetId;
  labelBn: string;
  labelEn: string;
  type: 'solid' | 'gradient' | 'transparent';
  colorA: string;
  colorB?: string;
  angle?: number;
  glow?: string;
  preview: string;
}

export const STUDIO_BG_PRESETS: BackgroundPreset[] = [
  { id: 'pure-white', labelBn: 'পিওর সাদা', labelEn: 'Pure White', type: 'solid', colorA: '#FFFFFF', preview: '#FFFFFF' },
  { id: 'pure-black', labelBn: 'পিওর কালো', labelEn: 'Pure Black', type: 'solid', colorA: '#000000', preview: '#000000' },
  { id: 'cream-luxury', labelBn: 'ক্রিম লাক্সারি', labelEn: 'Cream Luxury', type: 'gradient', colorA: '#FFFDF8', colorB: '#EFE2C6', angle: 160, glow: 'rgba(255,255,255,0.65)', preview: 'linear-gradient(160deg,#FFFDF8,#EFE2C6)' },
  { id: 'royal-emerald', labelBn: 'রয়্যাল এমেরাল্ড', labelEn: 'Royal Emerald', type: 'gradient', colorA: '#135437', colorB: '#062014', angle: 150, glow: 'rgba(212,175,55,0.12)', preview: 'linear-gradient(150deg,#135437,#062014)' },
  { id: 'obsidian-gold', labelBn: 'ব্ল্যাক ও গোল্ড', labelEn: 'Obsidian', type: 'gradient', colorA: '#232524', colorB: '#090A0A', angle: 160, glow: 'rgba(223,182,96,0.16)', preview: 'linear-gradient(160deg,#232524,#090A0A)' },
  { id: 'warm-sand', labelBn: 'ওয়ার্ম স্যান্ড', labelEn: 'Warm Sand', type: 'gradient', colorA: '#F7EFE2', colorB: '#DEC9AA', angle: 150, glow: 'rgba(255,252,245,0.5)', preview: 'linear-gradient(150deg,#F7EFE2,#DEC9AA)' },
  { id: 'soft-rose', labelBn: 'সফট রোজ', labelEn: 'Soft Rose', type: 'gradient', colorA: '#FFF6F8', colorB: '#F2D2DA', angle: 150, glow: 'rgba(255,255,255,0.6)', preview: 'linear-gradient(150deg,#FFF6F8,#F2D2DA)' },
  { id: 'mint-mist', labelBn: 'মিন্ট মিস্ট', labelEn: 'Mint Mist', type: 'gradient', colorA: '#F3FBF6', colorB: '#CBE6D7', angle: 160, glow: 'rgba(255,255,255,0.55)', preview: 'linear-gradient(160deg,#F3FBF6,#CBE6D7)' },
  { id: 'slate-studio', labelBn: 'স্টুডিও গ্রে', labelEn: 'Studio Gray', type: 'gradient', colorA: '#F8FAFC', colorB: '#D8DFE7', angle: 180, glow: 'rgba(255,255,255,0.7)', preview: 'linear-gradient(180deg,#F8FAFC,#D8DFE7)' },
  { id: 'midnight-navy', labelBn: 'মিডনাইট নেভি', labelEn: 'Midnight Navy', type: 'gradient', colorA: '#1B2D63', colorB: '#080D1F', angle: 145, glow: 'rgba(147,197,253,0.12)', preview: 'linear-gradient(145deg,#1B2D63,#080D1F)' },
  { id: 'maroon-eid', labelBn: 'রয়্যাল মেরুন', labelEn: 'Royal Maroon', type: 'gradient', colorA: '#701834', colorB: '#280611', angle: 155, glow: 'rgba(245,214,142,0.16)', preview: 'linear-gradient(155deg,#701834,#280611)' },
  { id: 'peach-glow', labelBn: 'পিচ গ্লো', labelEn: 'Peach Glow', type: 'gradient', colorA: '#FFF8F0', colorB: '#F5D3B4', angle: 155, glow: 'rgba(255,255,255,0.55)', preview: 'linear-gradient(155deg,#FFF8F0,#F5D3B4)' },
  { id: 'charcoal-matte', labelBn: 'চারকোল ম্যাট', labelEn: 'Charcoal', type: 'solid', colorA: '#17191A', glow: 'rgba(255,255,255,0.06)', preview: '#17191A' },
  { id: 'transparent', labelBn: 'স্বচ্ছ (PNG)', labelEn: 'Transparent', type: 'transparent', colorA: 'transparent', preview: 'repeating-conic-gradient(#d1d5db 0% 25%,#f9fafb 0% 50%) 50%/12px 12px' },
];

export type BackgroundFrameStyle =
  | 'none'
  | 'gold-double'
  | 'emerald-border'
  | 'arch-frame'
  | 'wave-footer'
  | 'corner-flourish'
  | 'split-panel';

export type StudioShapeKind =
  | 'rect'
  | 'rounded'
  | 'circle'
  | 'pill'
  | 'line'
  | 'arch'
  | 'badge-star'
  | 'dashed-frame'
  | 'ribbon'
  | 'quote-mark';

export interface BaseLayer {
  id: string;
  name: string;
  type: 'image' | 'text' | 'badge' | 'shape' | 'logo' | 'sticker';
  x: number;
  y: number;
  scale: number;
  rotation: number;
  opacity: number;
  visible: boolean;
  locked: boolean;
}

export type ImageMaskShape =
  | 'none'
  | 'rounded'
  | 'squircle'
  | 'circle'
  | 'arch'
  | 'pill'
  | 'diamond'
  | 'hexagon'
  | 'octagon'
  | 'heart'
  | 'star'
  | 'leaf'
  | 'teardrop';

export interface ImageMaskMeta {
  id: ImageMaskShape;
  labelBn: string;
  labelEn: string;
}

export const IMAGE_MASK_SHAPES: ImageMaskMeta[] = [
  { id: 'none', labelBn: 'নরমাল', labelEn: 'Normal' },
  { id: 'rounded', labelBn: 'রাউন্ডেড', labelEn: 'Rounded' },
  { id: 'squircle', labelBn: 'স্কুইর্কল', labelEn: 'Squircle' },
  { id: 'circle', labelBn: 'সার্কেল', labelEn: 'Circle' },
  { id: 'arch', labelBn: 'আর্চ', labelEn: 'Arch' },
  { id: 'pill', labelBn: 'পিল', labelEn: 'Pill' },
  { id: 'diamond', labelBn: 'ডায়মন্ড', labelEn: 'Diamond' },
  { id: 'hexagon', labelBn: 'হেক্সাগন', labelEn: 'Hexagon' },
  { id: 'octagon', labelBn: 'অক্টাগন', labelEn: 'Octagon' },
  { id: 'heart', labelBn: 'হার্ট', labelEn: 'Heart' },
  { id: 'star', labelBn: 'স্টার', labelEn: 'Star' },
  { id: 'leaf', labelBn: 'লিফ', labelEn: 'Leaf' },
  { id: 'teardrop', labelBn: 'টিয়ারড্রপ', labelEn: 'Drop' },
];

export interface ImageLayer extends BaseLayer {
  type: 'image';
  src: string;
  aspect: number;
  widthFrac: number;
  flipH: boolean;
  flipV: boolean;
  brightness: number;
  contrast: number;
  saturation: number;
  blacks: number;
  warmth: number;
  sharpness: number;
  bgRemoveEnabled: boolean;
  bgRemoveMode?: 'auto' | 'light' | 'dark' | 'custom';
  bgTargetColor?: string;
  bgTolerance: number;
  bgFeather: number;
  /** 0 to 4 px morphological edge trim to shave off thin leftover backdrop fringes */
  bgEdgeShrink?: number;
  bgRemoveHoles?: boolean;
  bgDecontaminate?: boolean;
  shadowBlur: number;
  shadowOpacity: number;
  shadowColor?: string;
  shadowOffsetY?: number;
  cornerRadius: number;
  maskShape?: ImageMaskShape;
  maskZoom?: number;
  maskPanX?: number;
  maskPanY?: number;
  borderWidth?: number;
  borderColor?: string;
  maskDataUrl?: string | null;
  maskW?: number;
  maskH?: number;
}

export interface TextLayer extends BaseLayer {
  type: 'text';
  text: string;
  fontId: string;
  fontSizeFrac: number;
  color: string;
  useGradient: boolean;
  gradientEnd: string;
  bold: boolean;
  italic: boolean;
  align: 'left' | 'center' | 'right';
  letterSpacing: number;
  lineHeight: number;
  strokeEnabled: boolean;
  strokeColor: string;
  strokeWidth: number;
  shadowEnabled: boolean;
  shadowColor: string;
  shadowBlur: number;
  bgEnabled: boolean;
  bgColor: string;
  bgPadding: number;
  bgRadius: number;
  maxWidthFrac: number;
  /** Circular arc text curve in degrees (-180..180, 0 = straight) */
  curveAngle?: number;
}

export interface BadgeLayer extends BaseLayer {
  type: 'badge';
  variant: PriceBadgeVariant;
  price: string;
  oldPrice: string;
  label: string;
  currency: string;
  bgColor: string;
  accentColor: string;
  textColor: string;
  widthFrac: number;
  fontId?: string;
  heightScale?: number;
  shadowEnabled?: boolean;
  borderWidth?: number;
}

export interface ShapeLayer extends BaseLayer {
  type: 'shape';
  shape: StudioShapeKind;
  widthFrac: number;
  heightFrac: number;
  fillColor: string;
  strokeColor: string;
  strokeWidth: number;
  cornerRadius: number;
  shadowEnabled: boolean;
}

export interface LogoLayer extends BaseLayer {
  type: 'logo';
  variant: 'dark' | 'light' | 'custom';
  src: string;
  widthFrac: number;
  /** Optional solid hex color to recolor any transparent PNG logo via source-in compositing */
  tintColor?: string | null;
  /** Optional second hex color for metallic/luxury diagonal gradient logo fills */
  tintGradientEnd?: string | null;
  /** Optional soft drop shadow beneath the logo */
  shadowEnabled?: boolean;
  shadowColor?: string;
  shadowBlur?: number;
}

export type StickerKind =
  | 'new-arrival'
  | 'verified-original'
  | 'free-delivery'
  | 'cod-available'
  | 'premium-fabric'
  | 'best-seller'
  | 'limited-edition'
  | 'handcrafted'
  | 'five-star'
  | 'crescent-star'
  | 'botanical-leaf'
  | 'discount-burst';

export interface StickerMeta {
  id: StickerKind;
  labelBn: string;
  labelEn: string;
  defaultColor: string;
  defaultAccent: string;
  defaultText: string;
  category: 'trust' | 'promo' | 'ornament';
}

export const STICKER_CATALOG: StickerMeta[] = [
  { id: 'verified-original', labelBn: 'অরিজিনাল সিল', labelEn: 'Authentic Seal', defaultColor: '#114A31', defaultAccent: '#D8B35B', defaultText: 'AUTHENTIC', category: 'trust' },
  { id: 'new-arrival', labelBn: 'নিউ অ্যারাইভাল', labelEn: 'New Arrival', defaultColor: '#141619', defaultAccent: '#DFB660', defaultText: 'NEW', category: 'promo' },
  { id: 'free-delivery', labelBn: 'ফ্রি ডেলিভারি', labelEn: 'Free Delivery', defaultColor: '#135437', defaultAccent: '#E8CF8E', defaultText: 'FREE DELIVERY', category: 'promo' },
  { id: 'cod-available', labelBn: 'ক্যাশ অন ডেলিভারি', labelEn: 'Cash On Del.', defaultColor: '#1E293B', defaultAccent: '#D8B35B', defaultText: 'COD AVAILABLE', category: 'trust' },
  { id: 'premium-fabric', labelBn: 'প্রিমিয়াম ফ্যাব্রিক', labelEn: 'Premium Fabric', defaultColor: '#5B2333', defaultAccent: '#E8C6B0', defaultText: 'PREMIUM', category: 'trust' },
  { id: 'best-seller', labelBn: 'বেস্ট সেলার', labelEn: 'Best Seller', defaultColor: '#7F1D1D', defaultAccent: '#F3D27A', defaultText: 'BEST SELLER', category: 'promo' },
  { id: 'limited-edition', labelBn: 'লিমিটেড এডিশন', labelEn: 'Limited Ed.', defaultColor: '#181A1D', defaultAccent: '#C8A355', defaultText: 'LIMITED', category: 'promo' },
  { id: 'handcrafted', labelBn: 'হ্যান্ডক্রাফটেড', labelEn: 'Handcrafted', defaultColor: '#3B2F2F', defaultAccent: '#E2BA64', defaultText: 'ATELIER', category: 'trust' },
  { id: 'five-star', labelBn: '৫ স্টার রেটিং', labelEn: '5 Star Rating', defaultColor: '#D4AF37', defaultAccent: '#114A31', defaultText: '5.0', category: 'trust' },
  { id: 'crescent-star', labelBn: 'ঈদ চাঁদ ও তারা', labelEn: 'Crescent & Star', defaultColor: '#E8CF8E', defaultAccent: '#C8A355', defaultText: '', category: 'ornament' },
  { id: 'botanical-leaf', labelBn: 'বোটানিক্যাল পাতা', labelEn: 'Botanical Leaf', defaultColor: '#C8A355', defaultAccent: '#166241', defaultText: '', category: 'ornament' },
  { id: 'discount-burst', labelBn: 'অফার বার্স্ট', labelEn: 'Offer Burst', defaultColor: '#991B1B', defaultAccent: '#FCD34D', defaultText: '-20%', category: 'promo' },
];

export interface StickerLayer extends BaseLayer {
  type: 'sticker';
  kind: StickerKind;
  color: string;
  accentColor: string;
  text: string;
  widthFrac: number;
  shadowEnabled: boolean;
  strokeWidth?: number;
  strokeColor?: string;
}

export type StudioLayer = ImageLayer | TextLayer | BadgeLayer | ShapeLayer | LogoLayer | StickerLayer;

export type MagnifierStyle =
  | 'gold-ring'
  | 'dark-glass'
  | 'round-silver'
  | 'minimal-clean'
  | 'emerald-brass'
  | 'rounded-card';

export interface MagnifierStyleMeta {
  id: MagnifierStyle;
  labelBn: string;
  labelEn: string;
  swatch: string;
}

export const MAGNIFIER_STYLES: MagnifierStyleMeta[] = [
  { id: 'gold-ring', labelBn: 'গোল্ডেন রিং', labelEn: 'Gold Ring', swatch: 'linear-gradient(135deg,#FBE9B7,#B88935)' },
  { id: 'dark-glass', labelBn: 'ডার্ক গ্লাস', labelEn: 'Dark Glass', swatch: 'linear-gradient(135deg,#3A3F47,#0D0F12)' },
  { id: 'round-silver', labelBn: 'সিলভার লুপ', labelEn: 'Silver Loupe', swatch: 'linear-gradient(135deg,#F8FAFC,#64748B)' },
  { id: 'emerald-brass', labelBn: 'এমেরাল্ড ব্রাস', labelEn: 'Emerald Brass', swatch: 'linear-gradient(135deg,#166241,#C8A355)' },
  { id: 'minimal-clean', labelBn: 'মিনিমাল ক্লিন', labelEn: 'Minimal Clean', swatch: 'linear-gradient(135deg,#FFFFFF,#D6D3CD)' },
  { id: 'rounded-card', labelBn: 'রাউন্ডেড কার্ড', labelEn: 'Rounded Card', swatch: 'linear-gradient(135deg,#DFB660,#141619)' },
];

export interface MagnifierState {
  enabled: boolean;
  /** Render the razor-sharp loupe directly into the exported HD image */
  bakeToExport: boolean;
  /** Normalized 0..1 position of the loupe lens */
  x: number;
  y: number;
  /** Radius relative to min(canvasW, canvasH) */
  sizeFrac: number;
  zoom: number;
  shape: 'circle' | 'rounded';
  bezel: 'gold' | 'silver' | 'dark';
  style?: MagnifierStyle;
  showHandle?: boolean;
  showZoomTag?: boolean;
  /** Optional offset for callout source point (0,0 means directly beneath lens) */
  srcOffsetX: number;
  srcOffsetY: number;
}

export const DEFAULT_MAGNIFIER_STATE: MagnifierState = {
  enabled: false,
  bakeToExport: true,
  x: 0.72,
  y: 0.44,
  sizeFrac: 0.165,
  zoom: 2.8,
  shape: 'circle',
  bezel: 'gold',
  style: 'gold-ring',
  showHandle: true,
  showZoomTag: true,
  srcOffsetX: 0,
  srcOffsetY: 0,
};

export type BackgroundMode = 'preset' | 'solid' | 'gradient' | 'image' | 'transparent';
export type BackgroundGradientType = 'linear' | 'radial';
export type BackgroundPatternKind =
  | 'none'
  | 'paper-grain'
  | 'linen'
  | 'dots'
  | 'grid'
  | 'diagonal'
  | 'lattice';

export const BACKGROUND_GRADIENT_PRESETS: Array<{
  id: string;
  labelBn: string;
  labelEn: string;
  type: BackgroundGradientType;
  colorA: string;
  colorB: string;
  angle: number;
}> = [
  { id: 'bw-studio', labelBn: 'সাদা-গ্রে', labelEn: 'Soft White', type: 'linear', colorA: '#FFFFFF', colorB: '#DCDFE4', angle: 165 },
  { id: 'obsidian', labelBn: 'ম্যাট ব্ল্যাক', labelEn: 'Obsidian', type: 'radial', colorA: '#2B2D30', colorB: '#08090A', angle: 160 },
  { id: 'champagne', labelBn: 'ক্রিম গোল্ড', labelEn: 'Champagne', type: 'linear', colorA: '#FFFDF7', colorB: '#E7D5B3', angle: 155 },
  { id: 'emerald-deep', labelBn: 'রয়্যাল এমেরাল্ড', labelEn: 'Emerald', type: 'radial', colorA: '#176642', colorB: '#051F13', angle: 150 },
  { id: 'maroon-silk', labelBn: 'রয়্যাল মেরুন', labelEn: 'Maroon', type: 'radial', colorA: '#7A1B39', colorB: '#260510', angle: 155 },
  { id: 'midnight', labelBn: 'মিডনাইট নেভি', labelEn: 'Midnight', type: 'linear', colorA: '#1F356E', colorB: '#070B1A', angle: 150 },
  { id: 'blush-rose', labelBn: 'সফট রোজ', labelEn: 'Blush Rose', type: 'linear', colorA: '#FFF7F9', colorB: '#EAC6D0', angle: 160 },
  { id: 'warm-taupe', labelBn: 'ওয়ার্ম স্যান্ড', labelEn: 'Warm Sand', type: 'linear', colorA: '#F5EFE4', colorB: '#CBB89D', angle: 155 },
];

export const BACKGROUND_PATTERN_OPTIONS: Array<{
  id: BackgroundPatternKind;
  labelBn: string;
  labelEn: string;
}> = [
  { id: 'none', labelBn: 'নেই', labelEn: 'None' },
  { id: 'paper-grain', labelBn: 'পেপার', labelEn: 'Grain' },
  { id: 'linen', labelBn: 'লিনেন', labelEn: 'Linen' },
  { id: 'dots', labelBn: 'ডট', labelEn: 'Dots' },
  { id: 'grid', labelBn: 'গ্রিড', labelEn: 'Grid' },
  { id: 'diagonal', labelBn: 'লাইন', labelEn: 'Lines' },
  { id: 'lattice', labelBn: 'ল্যাটিস', labelEn: 'Lattice' },
];

export interface StudioDocument {
  formatId: StudioFormatId;
  bgPresetId: BackgroundPresetId;
  customBgColor: string;
  bgMode?: BackgroundMode;
  bgGradientType?: BackgroundGradientType;
  bgGradientColorA?: string;
  bgGradientColorB?: string;
  bgGradientAngle?: number;
  bgImageSrc?: string | null;
  bgImageFit?: 'cover' | 'contain' | 'stretch';
  bgImageZoom?: number;
  bgImagePanX?: number;
  bgImagePanY?: number;
  bgImageBlur?: number;
  bgImageBrightness?: number;
  bgImageContrast?: number;
  bgOverlayColor?: string;
  bgOverlayOpacity?: number;
  bgPattern?: BackgroundPatternKind;
  bgPatternOpacity?: number;
  bgPatternColor?: string;
  bgGlowIntensity?: number;
  bgGlowColor?: string;
  bgVignette?: number;
  frameStyle: BackgroundFrameStyle;
  layers: StudioLayer[];
}

export interface StudioTemplateMeta {
  id: string;
  labelBn: string;
  labelEn: string;
  category: 'product' | 'sale' | 'banner' | 'story' | 'brand';
  formatId: StudioFormatId;
  previewBg: string;
  accent: string;
  tagBn?: string;
  tagEn?: string;
  defaultMagnifier?: Partial<MagnifierState>;
  build: (opts: {
    productSrc?: string;
    productTitle?: string;
    productPrice?: string;
    companyPhone?: string;
  }) => StudioDocument;
}

let idCounter = 1;
export function makeLayerId(prefix: string): string {
  idCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${idCounter}`;
}

export function createDefaultTextLayer(overrides: Partial<TextLayer> = {}): TextLayer {
  return {
    id: makeLayerId('txt'),
    name: overrides.text?.slice(0, 18) || 'Text',
    type: 'text',
    x: 0.5,
    y: 0.5,
    scale: 1,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    text: 'SheVeils Collection',
    fontId: 'hind-siliguri',
    fontSizeFrac: 0.055,
    color: '#114A31',
    useGradient: false,
    gradientEnd: '#C69A42',
    bold: true,
    italic: false,
    align: 'center',
    letterSpacing: 0,
    lineHeight: 1.25,
    strokeEnabled: false,
    strokeColor: '#FFFFFF',
    strokeWidth: 4,
    shadowEnabled: false,
    shadowColor: 'rgba(0,0,0,0.35)',
    shadowBlur: 10,
    bgEnabled: false,
    bgColor: '#114A31',
    bgPadding: 14,
    bgRadius: 12,
    maxWidthFrac: 0.86,
    ...overrides,
  };
}

export function createDefaultBadgeLayer(overrides: Partial<BadgeLayer> = {}): BadgeLayer {
  const variant = overrides.variant || 'emerald-pill';
  const meta = PRICE_BADGE_VARIANTS.find((v) => v.id === variant) || PRICE_BADGE_VARIANTS[0];
  return {
    id: makeLayerId('bdg'),
    name: 'Price Badge',
    type: 'badge',
    x: 0.5,
    y: 0.82,
    scale: 1,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    variant,
    price: '350',
    oldPrice: '',
    label: '',
    currency: '৳',
    bgColor: meta.defaultBg,
    accentColor: meta.defaultAccent,
    textColor: meta.defaultText,
    widthFrac: 0.3,
    fontId: 'jakarta',
    heightScale: 1,
    shadowEnabled: true,
    borderWidth: 2,
    ...overrides,
  };
}

export function createDefaultImageLayer(src: string, overrides: Partial<ImageLayer> = {}): ImageLayer {
  return {
    id: makeLayerId('img'),
    name: 'Photo',
    type: 'image',
    src,
    aspect: 1,
    x: 0.5,
    y: 0.48,
    scale: 1,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    widthFrac: 0.62,
    flipH: false,
    flipV: false,
    brightness: 0,
    contrast: 0,
    saturation: 0,
    blacks: 0,
    warmth: 0,
    sharpness: 0,
    bgRemoveEnabled: false,
    bgTolerance: 36,
    bgFeather: 14,
    shadowBlur: 0,
    shadowOpacity: 0.25,
    shadowColor: '#000000',
    shadowOffsetY: 10,
    cornerRadius: 0,
    maskShape: 'none',
    maskZoom: 1,
    maskPanX: 0,
    maskPanY: 0,
    borderWidth: 0,
    borderColor: '#C8A355',
    maskDataUrl: null,
    ...overrides,
  };
}

export function createDefaultStickerLayer(
  kind: StickerKind = 'verified-original',
  overrides: Partial<StickerLayer> = {},
): StickerLayer {
  const meta = STICKER_CATALOG.find((s) => s.id === kind) || STICKER_CATALOG[0];
  return {
    id: makeLayerId('stk'),
    name: meta.labelEn,
    type: 'sticker',
    kind,
    x: 0.78,
    y: 0.22,
    scale: 1,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    color: meta.defaultColor,
    accentColor: meta.defaultAccent,
    text: meta.defaultText,
    widthFrac: kind === 'five-star' ? 0.26 : kind === 'crescent-star' || kind === 'botanical-leaf' ? 0.16 : 0.19,
    shadowEnabled: true,
    strokeWidth: 0,
    strokeColor: '#FFFFFF',
    ...overrides,
  };
}

export interface BrandColorPalette {
  id: string;
  labelBn: string;
  labelEn: string;
  colors: string[];
}

export const BRAND_COLOR_PALETTES: BrandColorPalette[] = [
  {
    id: 'sheveils-signature',
    labelBn: 'SheVeils সিগনেচার',
    labelEn: 'Signature',
    colors: ['#0D3F2A', '#166241', '#C8A355', '#E8CF8E', '#F8F4EA', '#141619'],
  },
  {
    id: 'midnight-gold',
    labelBn: 'মিডনাইট গোল্ড',
    labelEn: 'Midnight',
    colors: ['#0F172A', '#1E293B', '#D4AF37', '#F5E4B8', '#FFFFFF', '#94A3B8'],
  },
  {
    id: 'rose-atelier',
    labelBn: 'রোজ অ্যাটেলিয়ার',
    labelEn: 'Rose',
    colors: ['#5B2333', '#8C3B4E', '#DFB6A5', '#F8ECE9', '#FFFDFB', '#2A1D21'],
  },
  {
    id: 'royal-maroon',
    labelBn: 'রয়্যাল মেরুন',
    labelEn: 'Maroon',
    colors: ['#4C1022', '#701834', '#D6B05C', '#F7E7BD', '#FCF9F2', '#1C1014'],
  },
  {
    id: 'minimal-stone',
    labelBn: 'মিনিমাল স্টোন',
    labelEn: 'Stone',
    colors: ['#1C1C1C', '#4A4946', '#8E887E', '#C9C2B6', '#F4F1EA', '#FFFFFF'],
  },
];

export interface ImageLookPreset {
  id: string;
  labelBn: string;
  labelEn: string;
  swatch: string;
  values: Pick<
    ImageLayer,
    'brightness' | 'contrast' | 'saturation' | 'blacks' | 'warmth' | 'sharpness'
  >;
}

export const IMAGE_LOOK_PRESETS: ImageLookPreset[] = [
  {
    id: 'original',
    labelBn: 'অরিজিনাল',
    labelEn: 'Original',
    swatch: 'linear-gradient(135deg,#9ca3af,#e5e7eb)',
    values: { brightness: 0, contrast: 0, saturation: 0, blacks: 0, warmth: 0, sharpness: 0 },
  },
  {
    id: 'velvet-black',
    labelBn: 'ভেলভেট ব্ল্যাক',
    labelEn: 'Velvet Black',
    swatch: 'linear-gradient(135deg,#090a0b,#2c2f33)',
    values: { brightness: -4, contrast: 24, saturation: 6, blacks: 70, warmth: -2, sharpness: 40 },
  },
  {
    id: 'studio-light',
    labelBn: 'স্টুডিও লাইট',
    labelEn: 'Studio Light',
    swatch: 'linear-gradient(135deg,#e7e5e0,#ffffff)',
    values: { brightness: 14, contrast: 14, saturation: 4, blacks: 22, warmth: 4, sharpness: 25 },
  },
  {
    id: 'crisp-detail',
    labelBn: 'ক্রিস্প ডিটেল',
    labelEn: 'Crisp Detail',
    swatch: 'linear-gradient(135deg,#1f3a2e,#a3b5aa)',
    values: { brightness: 4, contrast: 28, saturation: 0, blacks: 42, warmth: 0, sharpness: 75 },
  },
  {
    id: 'warm-gold',
    labelBn: 'ওয়ার্ম গোল্ড',
    labelEn: 'Warm Gold',
    swatch: 'linear-gradient(135deg,#b88c3e,#f5e4be)',
    values: { brightness: 6, contrast: 14, saturation: 12, blacks: 26, warmth: 20, sharpness: 20 },
  },
  {
    id: 'editorial-matte',
    labelBn: 'ম্যাট লুক',
    labelEn: 'Matte',
    swatch: 'linear-gradient(135deg,#5a5650,#cfc9be)',
    values: { brightness: 2, contrast: -10, saturation: -18, blacks: -18, warmth: 8, sharpness: 12 },
  },
  {
    id: 'cool-porcelain',
    labelBn: 'কুল টোন',
    labelEn: 'Cool',
    swatch: 'linear-gradient(135deg,#64748b,#e2e8f0)',
    values: { brightness: 8, contrast: 10, saturation: -10, blacks: 15, warmth: -22, sharpness: 28 },
  },
  {
    id: 'drama',
    labelBn: 'ড্রামা',
    labelEn: 'Drama',
    swatch: 'linear-gradient(135deg,#18181b,#71717a)',
    values: { brightness: -6, contrast: 42, saturation: 10, blacks: 55, warmth: 4, sharpness: 50 },
  },
];

export interface TextStylePreset {
  id: string;
  labelBn: string;
  labelEn: string;
  sample: string;
  patch: Partial<TextLayer>;
}

export const TEXT_STYLE_PRESETS: TextStylePreset[] = [
  {
    id: 'royal-serif',
    labelBn: 'রয়্যাল সেরিফ',
    labelEn: 'Royal Serif',
    sample: 'SheVeils',
    patch: {
      fontId: 'playfair',
      bold: true,
      italic: false,
      letterSpacing: 1,
      useGradient: false,
      color: '#F4EFE4',
      strokeEnabled: false,
      shadowEnabled: true,
      shadowColor: 'rgba(0,0,0,0.4)',
      shadowBlur: 14,
      bgEnabled: false,
    },
  },
  {
    id: 'eid-gold',
    labelBn: 'গোল্ড ফয়েল',
    labelEn: 'Gold Foil',
    sample: 'EID LUXE',
    patch: {
      fontId: 'cinzel',
      bold: true,
      italic: false,
      letterSpacing: 3,
      useGradient: true,
      color: '#F6E09E',
      gradientEnd: '#B88935',
      strokeEnabled: false,
      shadowEnabled: true,
      shadowColor: 'rgba(0,0,0,0.45)',
      shadowBlur: 12,
      bgEnabled: false,
    },
  },
  {
    id: 'bn-headline',
    labelBn: 'বাংলা শিরোনাম',
    labelEn: 'BN Title',
    sample: 'নতুন কালেকশন',
    patch: {
      fontId: 'noto-serif-bn',
      bold: true,
      italic: false,
      letterSpacing: 0,
      useGradient: false,
      color: '#0D3F2A',
      strokeEnabled: false,
      shadowEnabled: false,
      bgEnabled: false,
    },
  },
  {
    id: 'emerald-pill',
    labelBn: 'এমেরাল্ড ব্যাজ',
    labelEn: 'Tag Label',
    sample: 'Limited Stock',
    patch: {
      fontId: 'jakarta',
      bold: true,
      italic: false,
      letterSpacing: 1.5,
      useGradient: false,
      color: '#F8F4EA',
      strokeEnabled: false,
      shadowEnabled: false,
      bgEnabled: true,
      bgColor: '#114A31',
      bgPadding: 14,
      bgRadius: 999,
    },
  },
  {
    id: 'outlined-promo',
    labelBn: 'বোল্ড অফার',
    labelEn: 'Bold Offer',
    sample: 'SALE 20%',
    patch: {
      fontId: 'oswald',
      bold: true,
      italic: false,
      letterSpacing: 2,
      useGradient: false,
      color: '#FFFFFF',
      strokeEnabled: true,
      strokeColor: '#0D3F2A',
      strokeWidth: 6,
      shadowEnabled: true,
      shadowColor: 'rgba(0,0,0,0.35)',
      shadowBlur: 10,
      bgEnabled: false,
    },
  },
  {
    id: 'script-quote',
    labelBn: 'স্টাইলিশ বাংলা',
    labelEn: 'Script',
    sample: 'প্রিমিয়াম নেকাব',
    patch: {
      fontId: 'galada',
      bold: false,
      italic: false,
      letterSpacing: 0,
      useGradient: false,
      color: '#C8A355',
      strokeEnabled: false,
      shadowEnabled: false,
      bgEnabled: false,
    },
  },
];

export const TEXT_GRADIENT_PRESETS: Array<{ id: string; label: string; from: string; to: string }> = [
  { id: 'gold-foil', label: 'Gold', from: '#FBE8A6', to: '#B7872E' },
  { id: 'emerald-silk', label: 'Emerald', from: '#4ADE80', to: '#0D442B' },
  { id: 'rose-gold', label: 'Rose', from: '#F9D8CE', to: '#B46B62' },
];

export function createDefaultShapeLayer(
  shape: StudioShapeKind = 'rounded',
  overrides: Partial<ShapeLayer> = {},
): ShapeLayer {
  return {
    id: makeLayerId('shp'),
    name: `Shape (${shape})`,
    type: 'shape',
    shape,
    x: 0.5,
    y: 0.5,
    scale: 1,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    widthFrac: 0.42,
    heightFrac: shape === 'line' ? 0.006 : shape === 'arch' ? 0.56 : 0.14,
    fillColor: shape === 'line' ? '#C69A42' : shape === 'dashed-frame' ? 'transparent' : '#114A31',
    strokeColor: '#C69A42',
    strokeWidth: shape === 'line' ? 0 : 2,
    cornerRadius: 24,
    shadowEnabled: false,
    ...overrides,
  };
}

export function createDefaultLogoLayer(
  variant: 'dark' | 'light' | 'custom' = 'dark',
  overrides: Partial<LogoLayer> = {},
): LogoLayer {
  return {
    id: makeLayerId('logo'),
    name: 'SheVeils Logo',
    type: 'logo',
    variant,
    src:
      variant === 'light'
        ? '/assets/catalog/sheveils-logo-light.png'
        : '/assets/catalog/sheveils-logo-dark.png',
    x: 0.5,
    y: 0.11,
    scale: 1,
    rotation: 0,
    opacity: 1,
    visible: true,
    locked: false,
    widthFrac: 0.34,
    ...overrides,
  };
}

const cleanPriceNum = (p?: string, fallback = '350') => {
  const s = (p || '').replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d))).replace(/[^\d.]/g, '');
  return s || fallback;
};

export const STUDIO_TEMPLATES: StudioTemplateMeta[] = [
  // 1. Clean Studio White (1:1 Default Product Card)
  {
    id: 'clean-studio-card',
    labelBn: 'ক্লিন হোয়াইট',
    labelEn: 'Clean White',
    category: 'product',
    formatId: 'ig_post',
    previewBg: 'linear-gradient(180deg,#FFFFFF,#F1F3F6)',
    accent: '#166241',
    tagBn: 'জনপ্রিয়',
    tagEn: 'Popular',
    build: ({ productSrc, productTitle, productPrice, companyPhone }) => {
      const price = cleanPriceNum(productPrice, '450');
      const layers: StudioLayer[] = [
        createDefaultLogoLayer('dark', { x: 0.5, y: 0.08, widthFrac: 0.23 }),
      ];
      if (productSrc) {
        layers.push(
          createDefaultImageLayer(productSrc, {
            x: 0.5,
            y: 0.44,
            widthFrac: 0.72,
            maskShape: 'rounded',
            maskZoom: 1,
            borderWidth: 0,
            shadowBlur: 26,
            shadowOpacity: 0.14,
            shadowOffsetY: 10,
          }),
        );
      }
      layers.push(
        createDefaultTextLayer({
          text: productTitle || 'প্রিমিয়াম জর্জেট নেকাব',
          fontId: 'hind-siliguri',
          x: 0.5,
          y: 0.77,
          fontSizeFrac: 0.052,
          color: '#16181A',
          maxWidthFrac: 0.86,
        }),
        createDefaultBadgeLayer({
          variant: 'emerald-pill',
          x: 0.5,
          y: 0.875,
          widthFrac: 0.34,
          price,
          label: 'PRICE',
          currency: '৳',
          bgColor: '#114A31',
          accentColor: '#C8A355',
          textColor: '#FFFFFF',
        }),
      );
      if (companyPhone) {
        layers.push(
          createDefaultTextLayer({
            text: `Order: ${companyPhone}`,
            fontId: 'jakarta',
            x: 0.5,
            y: 0.955,
            fontSizeFrac: 0.022,
            letterSpacing: 0.8,
            color: '#6B7280',
            bold: false,
          }),
        );
      }
      return {
        formatId: 'ig_post',
        bgPresetId: 'pure-white',
        bgMode: 'solid',
        customBgColor: '#FFFFFF',
        frameStyle: 'none',
        layers,
      };
    },
  },

  // 2. Dark Luxury Product (4:5 Pure Black & Gold)
  {
    id: 'dark-luxury-drop',
    labelBn: 'ডার্ক লাক্সারি',
    labelEn: 'Dark Luxe',
    category: 'product',
    formatId: 'ig_portrait',
    previewBg: 'linear-gradient(160deg,#202226,#07080A)',
    accent: '#DFB660',
    tagBn: 'প্রিমিয়াম',
    tagEn: 'Luxury',
    build: ({ productSrc, productTitle, productPrice, companyPhone }) => {
      const price = cleanPriceNum(productPrice, '550');
      const layers: StudioLayer[] = [
        createDefaultLogoLayer('light', { x: 0.5, y: 0.072, widthFrac: 0.25 }),
      ];
      if (productSrc) {
        layers.push(
          createDefaultImageLayer(productSrc, {
            x: 0.5,
            y: 0.435,
            widthFrac: 0.78,
            maskShape: 'rounded',
            maskZoom: 1,
            borderWidth: 2,
            borderColor: '#C8A355',
            shadowBlur: 36,
            shadowOpacity: 0.42,
            shadowOffsetY: 16,
          }),
        );
      }
      layers.push(
        createDefaultTextLayer({
          text: productTitle || 'সিগনেচার লাক্সারি কালেকশন',
          fontId: 'noto-serif-bn',
          x: 0.5,
          y: 0.785,
          fontSizeFrac: 0.048,
          color: '#F5F2EB',
          maxWidthFrac: 0.86,
        }),
        createDefaultBadgeLayer({
          variant: 'luxury-gold',
          x: 0.5,
          y: 0.88,
          widthFrac: 0.36,
          price,
          label: 'ONLY',
          currency: '৳',
          bgColor: '#17191C',
          accentColor: '#DFB660',
          textColor: '#FBE8B0',
        }),
      );
      if (companyPhone) {
        layers.push(
          createDefaultTextLayer({
            text: `WhatsApp: ${companyPhone}`,
            fontId: 'jakarta',
            x: 0.5,
            y: 0.955,
            fontSizeFrac: 0.02,
            letterSpacing: 1,
            color: '#9CA3AF',
            bold: false,
          }),
        );
      }
      return {
        formatId: 'ig_portrait',
        bgPresetId: 'pure-black',
        bgMode: 'solid',
        customBgColor: '#0B0C0E',
        frameStyle: 'none',
        layers,
      };
    },
  },

  // 3. Soft Cream Arch (4:5 Clean Boutique Arch)
  {
    id: 'cream-arch-boutique',
    labelBn: 'ক্রিম আর্চ',
    labelEn: 'Cream Arch',
    category: 'product',
    formatId: 'ig_portrait',
    previewBg: 'linear-gradient(160deg,#FFFDF8,#ECE1C9)',
    accent: '#9A7426',
    tagBn: 'আর্চ',
    tagEn: 'Arch',
    build: ({ productSrc, productTitle, productPrice }) => {
      const price = cleanPriceNum(productPrice, '490');
      const layers: StudioLayer[] = [
        createDefaultLogoLayer('dark', { x: 0.5, y: 0.072, widthFrac: 0.24 }),
      ];
      if (productSrc) {
        layers.push(
          createDefaultImageLayer(productSrc, {
            x: 0.5,
            y: 0.445,
            widthFrac: 0.68,
            maskShape: 'arch',
            maskZoom: 1.04,
            borderWidth: 3,
            borderColor: '#C8A355',
            shadowBlur: 28,
            shadowOpacity: 0.16,
            shadowOffsetY: 12,
          }),
        );
      }
      layers.push(
        createDefaultTextLayer({
          text: productTitle || 'এলিগ্যান্ট শিমার হিজাব',
          fontId: 'noto-serif-bn',
          x: 0.5,
          y: 0.805,
          fontSizeFrac: 0.05,
          color: '#1A2B22',
          maxWidthFrac: 0.84,
        }),
        createDefaultBadgeLayer({
          variant: 'minimal-card',
          x: 0.5,
          y: 0.905,
          widthFrac: 0.34,
          price,
          label: 'PRICE',
          currency: '৳',
          bgColor: '#FFFFFF',
          accentColor: '#166241',
          textColor: '#111827',
        }),
      );
      return {
        formatId: 'ig_portrait',
        bgPresetId: 'cream-luxury',
        customBgColor: '#FFFDF8',
        frameStyle: 'none',
        layers,
      };
    },
  },

  // 4. Offer Slash Card (1:1 Old Price -> New Price)
  {
    id: 'minimal-offer-slash',
    labelBn: 'অফার প্রাইস',
    labelEn: 'Offer Price',
    category: 'sale',
    formatId: 'ig_post',
    previewBg: 'linear-gradient(155deg,#FAF6EF,#E8DFCE)',
    accent: '#114A31',
    tagBn: 'অফার',
    tagEn: 'Sale',
    build: ({ productSrc, productTitle, productPrice, companyPhone }) => {
      const price = cleanPriceNum(productPrice, '490');
      const oldNum = Math.round(((parseInt(price.replace(/\D/g, ''), 10) || 490) * 1.25) / 10) * 10;
      const layers: StudioLayer[] = [
        createDefaultLogoLayer('dark', { x: 0.19, y: 0.08, widthFrac: 0.22 }),
      ];
      if (productSrc) {
        layers.push(
          createDefaultImageLayer(productSrc, {
            x: 0.5,
            y: 0.44,
            widthFrac: 0.72,
            maskShape: 'rounded',
            shadowBlur: 24,
            shadowOpacity: 0.18,
            shadowOffsetY: 12,
          }),
        );
      }
      layers.push(
        createDefaultBadgeLayer({
          variant: 'discount-slash',
          x: 0.5,
          y: 0.81,
          widthFrac: 0.46,
          price,
          oldPrice: String(oldNum),
          label: 'OFFER',
          currency: '৳',
          bgColor: '#114A31',
          accentColor: '#E8B949',
          textColor: '#FFFFFF',
        }),
        createDefaultTextLayer({
          text: productTitle || 'স্পেশাল অফার প্রাইস',
          fontId: 'hind-siliguri',
          x: 0.5,
          y: 0.915,
          fontSizeFrac: 0.04,
          color: '#1F2937',
          maxWidthFrac: 0.86,
        }),
      );
      if (companyPhone) {
        layers.push(
          createDefaultTextLayer({
            text: `ইনবক্স / কল: ${companyPhone}`,
            fontId: 'hind-siliguri',
            x: 0.5,
            y: 0.965,
            fontSizeFrac: 0.021,
            color: '#6B7280',
            bold: false,
          }),
        );
      }
      return {
        formatId: 'ig_post',
        bgPresetId: 'warm-sand',
        customBgColor: '#FAF6EF',
        frameStyle: 'none',
        layers,
      };
    },
  },

  // 5. Flash Sale Rosette (1:1 Maroon Retail Promo)
  {
    id: 'flash-sale-poster',
    labelBn: 'ফ্ল্যাশ সেল',
    labelEn: 'Flash Sale',
    category: 'sale',
    formatId: 'ig_post',
    previewBg: 'linear-gradient(155deg,#6F1832,#2A0712)',
    accent: '#F5D37E',
    tagBn: 'সেল',
    tagEn: 'Promo',
    build: ({ productSrc, productTitle, productPrice }) => {
      const price = cleanPriceNum(productPrice, '390');
      const oldNum = Math.round(((parseInt(price.replace(/\D/g, ''), 10) || 390) * 1.3) / 10) * 10;
      const layers: StudioLayer[] = [
        createDefaultTextLayer({
          text: 'FLASH SALE',
          fontId: 'oswald',
          x: 0.5,
          y: 0.085,
          fontSizeFrac: 0.056,
          letterSpacing: 4,
          color: '#F5D37E',
        }),
      ];
      if (productSrc) {
        layers.push(
          createDefaultImageLayer(productSrc, {
            x: 0.5,
            y: 0.48,
            widthFrac: 0.68,
            maskShape: 'rounded',
            borderWidth: 3,
            borderColor: '#F5D37E',
            shadowBlur: 32,
            shadowOpacity: 0.38,
            shadowOffsetY: 14,
          }),
        );
      }
      layers.push(
        createDefaultBadgeLayer({
          variant: 'starburst',
          x: 0.81,
          y: 0.23,
          widthFrac: 0.25,
          price,
          oldPrice: String(oldNum),
          label: 'SALE',
          currency: '৳',
          bgColor: '#991B1B',
          accentColor: '#FDE68A',
          textColor: '#FFFFFF',
          rotation: -8,
        }),
        createDefaultTextLayer({
          text: productTitle || 'সীমিত সময়ের বিশেষ ছাড়',
          fontId: 'hind-siliguri',
          x: 0.5,
          y: 0.875,
          fontSizeFrac: 0.048,
          color: '#FFF8F1',
          maxWidthFrac: 0.88,
        }),
      );
      return {
        formatId: 'ig_post',
        bgPresetId: 'maroon-eid',
        customBgColor: '#4E1124',
        frameStyle: 'none',
        layers,
      };
    },
  },

  // 6. Detail Loupe Zoom (1:1 Fabric Zoom Spotlight)
  {
    id: 'detail-loupe-spotlight',
    labelBn: 'জুম ডিটেইল',
    labelEn: 'Loupe Zoom',
    category: 'product',
    formatId: 'ig_post',
    previewBg: 'linear-gradient(180deg,#FFFFFF,#E4E8EE)',
    accent: '#C8A355',
    tagBn: 'জুম',
    tagEn: 'Zoom',
    defaultMagnifier: {
      enabled: true,
      bakeToExport: true,
      x: 0.72,
      y: 0.38,
      sizeFrac: 0.165,
      zoom: 2.6,
      style: 'gold-ring',
      showHandle: true,
      showZoomTag: true,
      srcOffsetX: -0.05,
      srcOffsetY: 0.02,
    },
    build: ({ productSrc, productTitle, productPrice }) => {
      const price = cleanPriceNum(productPrice, '480');
      const layers: StudioLayer[] = [];
      if (productSrc) {
        layers.push(
          createDefaultImageLayer(productSrc, {
            x: 0.5,
            y: 0.45,
            widthFrac: 0.86,
            maskShape: 'rounded',
            shadowBlur: 24,
            shadowOpacity: 0.15,
            shadowOffsetY: 10,
          }),
        );
      }
      layers.push(
        createDefaultLogoLayer('dark', { x: 0.19, y: 0.08, widthFrac: 0.22 }),
        createDefaultBadgeLayer({
          variant: 'bold-banner',
          x: 0.25,
          y: 0.885,
          widthFrac: 0.34,
          price,
          label: 'QUALITY',
          currency: '৳',
          bgColor: '#111827',
          accentColor: '#DFB660',
          textColor: '#FFFFFF',
        }),
        createDefaultTextLayer({
          text: productTitle || 'কাপড়ের ফিনিশিং দেখুন',
          fontId: 'hind-siliguri',
          x: 0.71,
          y: 0.885,
          fontSizeFrac: 0.036,
          color: '#111827',
          align: 'right',
          maxWidthFrac: 0.48,
        }),
      );
      return {
        formatId: 'ig_post',
        bgPresetId: 'slate-studio',
        customBgColor: '#F5F7FA',
        frameStyle: 'none',
        layers,
      };
    },
  },

  // 7. Story Vertical Offer (9:16 Clean Mobile Story)
  {
    id: 'story-minimal-drop',
    labelBn: 'স্টোরি পোস্ট',
    labelEn: 'Story Post',
    category: 'story',
    formatId: 'story',
    previewBg: 'linear-gradient(165deg,#135437,#072216)',
    accent: '#E2BA64',
    tagBn: '9:16',
    tagEn: '9:16',
    build: ({ productSrc, productTitle, productPrice, companyPhone }) => {
      const price = cleanPriceNum(productPrice, '490');
      const layers: StudioLayer[] = [
        createDefaultLogoLayer('light', { x: 0.5, y: 0.075, widthFrac: 0.32 }),
      ];
      if (productSrc) {
        layers.push(
          createDefaultImageLayer(productSrc, {
            x: 0.5,
            y: 0.455,
            widthFrac: 0.84,
            maskShape: 'rounded',
            borderWidth: 2,
            borderColor: '#E2BA64',
            shadowBlur: 36,
            shadowOpacity: 0.35,
            shadowOffsetY: 16,
          }),
        );
      }
      layers.push(
        createDefaultTextLayer({
          text: productTitle || 'নতুন কালেকশন এসেছে',
          fontId: 'hind-siliguri',
          x: 0.5,
          y: 0.775,
          fontSizeFrac: 0.06,
          color: '#FFFFFF',
          maxWidthFrac: 0.86,
        }),
        createDefaultBadgeLayer({
          variant: 'glass-pill',
          x: 0.5,
          y: 0.855,
          widthFrac: 0.42,
          price,
          label: 'PRICE',
          currency: '৳',
          bgColor: '#0A2519',
          accentColor: '#E2BA64',
          textColor: '#FFFFFF',
        }),
      );
      if (companyPhone) {
        layers.push(
          createDefaultTextLayer({
            text: `Order Now • ${companyPhone}`,
            fontId: 'jakarta',
            x: 0.5,
            y: 0.935,
            fontSizeFrac: 0.028,
            color: '#D1FAE5',
            bold: false,
          }),
        );
      }
      return {
        formatId: 'story',
        bgPresetId: 'royal-emerald',
        customBgColor: '#0F432C',
        frameStyle: 'none',
        layers,
      };
    },
  },

  // 8. Clean FB Cover Banner (1640x624)
  {
    id: 'fb-cover-clean',
    labelBn: 'FB কভার ব্যানার',
    labelEn: 'FB Cover',
    category: 'banner',
    formatId: 'fb_cover',
    previewBg: 'linear-gradient(125deg,#181A1D,#090A0C)',
    accent: '#C8A355',
    tagBn: 'ব্যানার',
    tagEn: 'Cover',
    build: ({ productSrc, companyPhone }) => {
      const layers: StudioLayer[] = [
        createDefaultLogoLayer('light', { x: 0.27, y: 0.29, widthFrac: 0.24 }),
        createDefaultTextLayer({
          text: 'Modest Elegance, Every Day',
          fontId: 'playfair',
          x: 0.34,
          y: 0.53,
          fontSizeFrac: 0.044,
          italic: true,
          color: '#F3DF9F',
          maxWidthFrac: 0.5,
        }),
        createDefaultTextLayer({
          text: companyPhone ? `WhatsApp: ${companyPhone}` : 'সারা দেশে ক্যাশ অন ডেলিভারি',
          fontId: 'hind-siliguri',
          x: 0.34,
          y: 0.72,
          fontSizeFrac: 0.022,
          color: '#CBD5E1',
          bold: false,
          maxWidthFrac: 0.52,
        }),
      ];
      if (productSrc) {
        layers.push(
          createDefaultImageLayer(productSrc, {
            x: 0.79,
            y: 0.5,
            widthFrac: 0.27,
            maskShape: 'rounded',
            borderWidth: 3,
            borderColor: '#C8A355',
            shadowBlur: 28,
            shadowOpacity: 0.4,
            shadowOffsetY: 10,
          }),
        );
      }
      return {
        formatId: 'fb_cover',
        bgPresetId: 'obsidian-gold',
        customBgColor: '#121417',
        frameStyle: 'none',
        layers,
      };
    },
  },

  // 9. Minimal Review Card (1:1 Clean White Testimonial)
  {
    id: 'review-minimal-card',
    labelBn: 'রিভিউ কার্ড',
    labelEn: 'Review',
    category: 'brand',
    formatId: 'ig_post',
    previewBg: 'linear-gradient(160deg,#FFFFFF,#F3F1EC)',
    accent: '#C8A355',
    tagBn: 'রিভিউ',
    tagEn: '5★',
    build: ({ productSrc }) => {
      const layers: StudioLayer[] = [
        createDefaultLogoLayer('dark', { x: 0.5, y: 0.1, widthFrac: 0.24 }),
        createDefaultStickerLayer('five-star', {
          x: 0.5,
          y: 0.27,
          widthFrac: 0.28,
          color: '#C8A355',
          accentColor: '#114A31',
        }),
        createDefaultTextLayer({
          text: '“কাপড়ের মান অসাধারণ, খুব সফট ও আরামদায়ক। ডেলিভারিও সময়মতো পেয়েছি!”',
          fontId: 'noto-serif-bn',
          x: 0.5,
          y: 0.46,
          fontSizeFrac: 0.046,
          lineHeight: 1.48,
          color: '#16181A',
          maxWidthFrac: 0.8,
        }),
        createDefaultTextLayer({
          text: '— Happy Customer',
          fontId: 'jakarta',
          x: 0.5,
          y: 0.64,
          fontSizeFrac: 0.026,
          color: '#166241',
          bold: true,
        }),
      ];
      if (productSrc) {
        layers.push(
          createDefaultImageLayer(productSrc, {
            x: 0.5,
            y: 0.81,
            widthFrac: 0.21,
            maskShape: 'circle',
            borderWidth: 3,
            borderColor: '#C8A355',
            shadowBlur: 18,
            shadowOpacity: 0.15,
            shadowOffsetY: 8,
          }),
        );
      }
      return {
        formatId: 'ig_post',
        bgPresetId: 'pure-white',
        bgMode: 'solid',
        customBgColor: '#FFFFFF',
        frameStyle: 'gold-double',
        layers,
      };
    },
  },

  // 10. Transparent Cutout Sticker Card (1:1 PNG)
  {
    id: 'png-sticker-cutout',
    labelBn: 'PNG প্রাইস কার্ড',
    labelEn: 'PNG Tag',
    category: 'sale',
    formatId: 'ig_post',
    previewBg: 'repeating-conic-gradient(#d1d5db 0% 25%,#f9fafb 0% 50%) 50%/12px 12px',
    accent: '#166241',
    tagBn: 'PNG',
    tagEn: 'PNG',
    build: ({ productSrc, productPrice }) => {
      const price = cleanPriceNum(productPrice, '420');
      const layers: StudioLayer[] = [];
      if (productSrc) {
        layers.push(
          createDefaultImageLayer(productSrc, {
            x: 0.5,
            y: 0.45,
            widthFrac: 0.72,
            maskShape: 'rounded',
            shadowBlur: 24,
            shadowOpacity: 0.2,
            shadowOffsetY: 12,
          }),
        );
      }
      layers.push(
        createDefaultBadgeLayer({
          variant: 'hanging-tag',
          x: 0.5,
          y: 0.86,
          widthFrac: 0.38,
          price,
          label: 'PRICE',
          currency: '৳',
          bgColor: '#FFFFFF',
          accentColor: '#114A31',
          textColor: '#114A31',
        }),
      );
      return {
        formatId: 'ig_post',
        bgPresetId: 'transparent',
        bgMode: 'transparent',
        customBgColor: '#FFFFFF',
        frameStyle: 'none',
        layers,
      };
    },
  },
];

export function createBlankDocument(
  formatId: StudioFormatId = 'ig_post',
  bgPresetId: BackgroundPresetId = 'pure-white',
): StudioDocument {
  const bg = STUDIO_BG_PRESETS.find((b) => b.id === bgPresetId) || STUDIO_BG_PRESETS[0];
  return {
    formatId,
    bgPresetId,
    bgMode: bg.type === 'transparent' ? 'transparent' : bg.type === 'solid' ? 'solid' : 'preset',
    customBgColor: bg.colorA === 'transparent' ? '#FFFFFF' : bg.colorA,
    frameStyle: 'none',
    layers: [],
  };
}

export function getFormatById(id: StudioFormatId): StudioFormat {
  return STUDIO_FORMATS.find((f) => f.id === id) || STUDIO_FORMATS[0];
}

export function getFontById(id: string): StudioFontOption {
  return (
    customFontRegistry.get(id) ||
    STUDIO_FONTS.find((f) => f.id === id) ||
    STUDIO_FONTS[0]
  );
}
