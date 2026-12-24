import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlignCenter,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpToLine,
  Bold,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleDot,
  Copy,
  Crop,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FilePlus2,
  FlipHorizontal2,
  FlipVertical2,
  FolderOpen,
  Grid3X3,
  Hexagon,
  Image as ImageIcon,
  ImageOff,
  ImagePlus,
  Italic,
  Layers,
  LayoutGrid,
  LayoutTemplate,
  Loader2,
  Lock,
  Magnet,
  Maximize2,
  Minus,
  Moon,
  MoreVertical,
  Move,
  Paintbrush,
  Palette,
  Pencil,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Search,
  Shapes,
  Share2,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
  Sparkles,
  SplitSquareHorizontal,
  Sun,
  Tag,
  Trash2,
  Type,
  Undo2,
  Unlock,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { useI18n } from '@/i18n';
import { useToast } from '@/hooks/useToast';
import { useProducts, useSettings } from '@/hooks/useAppData';
import { consumeStudioLaunchPayload, type StudioLaunchTab } from '@/lib/studioBridge';
import {
  BRAND_COLOR_PALETTES,
  createBlankDocument,
  createDefaultBadgeLayer,
  createDefaultImageLayer,
  createDefaultLogoLayer,
  createDefaultShapeLayer,
  createDefaultStickerLayer,
  createDefaultTextLayer,
  DEFAULT_MAGNIFIER_STATE,
  getAllStudioFonts,
  getFormatById,
  IMAGE_LOOK_PRESETS,
  IMAGE_MASK_SHAPES,
  loadStudioFontsOnce,
  MAGNIFIER_STYLES,
  PRICE_BADGE_VARIANTS,
  setRegisteredCustomFonts,
  STICKER_CATALOG,
  STUDIO_BG_PRESETS,
  STUDIO_TEMPLATES,
  TEXT_GRADIENT_PRESETS,
  TEXT_STYLE_PRESETS,
  type BackgroundFrameStyle,
  type BadgeLayer,
  type ImageLayer,
  type ImageMaskShape,
  type LogoLayer,
  type MagnifierState,
  type MagnifierStyle,
  type PriceBadgeVariant,
  type ShapeLayer,
  type StickerKind,
  type StickerLayer,
  type StudioDocument,
  type StudioFontOption,
  type StudioFormatId,
  type StudioLayer,
  type StudioShapeKind,
  type StudioTemplateMeta,
  type TextLayer,
} from '@/lib/studioTemplates';
import {
  addCustomStudioFont,
  loadCustomStudioFontsOnce,
  removeCustomStudioFont,
} from '@/lib/studioFonts';
import {
  clearStudioCaches,
  hitTestGizmo,
  hitTestLayers,
  hitTestMagnifier,
  preloadImageSync,
  renderStudioDocument,
  type LayerBounds,
} from '@/lib/studioRenderer';
import {
  isAndroidMlKitBgAvailable,
  runAndroidMlKitSubjectSegment,
  saveFullResTransparentPngNative,
  type AndroidBgRemoveProgress,
} from '@/lib/androidBgRemove';
import {
  cleanMaskEdges,
  preloadImglyLibrary,
  runImglyBackgroundRemoval,
  type EdgeCleanStrength,
  type ImglyBgModel,
  type ImglyBgProgress,
} from '@/lib/imglyBgRemove';
import {
  makeDraftThumbnail,
  saveStudioDraft,
  type StudioDraft,
} from '@/lib/studioDrafts';
import {
  blobToDataUrl,
  formatBytesCompact,
  sanitizeCleanFilename,
  stripAiMetadataDeep,
  stripAiMetadataLossless,
  type StripMode,
  type StripResult,
} from '@/lib/metadataStripper';
import { saveOrShareDataUrl } from '@/lib/native';
import { triggerHaptic } from '@/lib/haptics';
import TemplatePreviewThumb from '@/components/TemplatePreviewThumb';
import ImageCropModal from '@/components/ImageCropModal';
import StudioExportModal from '@/components/studio/StudioExportModal';
import StudioFormatModal from '@/components/studio/StudioFormatModal';
import StudioDraftsModal from '@/components/studio/StudioDraftsModal';
import StudioBackgroundPanel from '@/components/studio/StudioBackgroundPanel';
import PixelLabLayersDrawer from '@/components/studio/PixelLabLayersDrawer';
import StudioPriceEditModal from '@/components/studio/StudioPriceEditModal';
import StudioProductPickerModal, {
  type StudioProductSelection,
} from '@/components/studio/StudioProductPickerModal';
import { MaskShapeGlyph, StickerThumbGlyph } from '@/components/studio/StudioShapeGlyph';

type StudioTab = StudioLaunchTab;

const QUICK_COLOR_SWATCHES: Array<{ hex: string; name: string }> = [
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
function toSafeHexColor(value: string | undefined | null, fallback = '#C8A355'): string {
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

const FRAME_OPTIONS: Array<{ id: BackgroundFrameStyle; bn: string; en: string }> = [
  { id: 'none', bn: 'ফ্রেম নেই', en: 'None' },
  { id: 'gold-double', bn: 'গোল্ড ডাবল', en: 'Gold Double' },
  { id: 'corner-flourish', bn: 'কর্নার ফ্রেম', en: 'Corners' },
  { id: 'emerald-border', bn: 'এমেরাল্ড', en: 'Emerald' },
  { id: 'arch-frame', bn: 'আর্চ ফ্রেম', en: 'Arch' },
  { id: 'wave-footer', bn: 'ওয়েভ ফুটার', en: 'Wave' },
  { id: 'split-panel', bn: 'স্প্লিট', en: 'Split' },
];

const MASK_SHAPE_OPTIONS: Array<{ id: ImageMaskShape; bn: string; en: string }> =
  IMAGE_MASK_SHAPES.map((m) => ({ id: m.id, bn: m.labelBn, en: m.labelEn }));

const SHADOW_PRESETS: Array<{ id: string; bn: string; en: string; blur: number; opacity: number }> = [
  { id: 'none', bn: 'নেই', en: 'None', blur: 0, opacity: 0 },
  { id: 'soft', bn: 'হালকা', en: 'Soft', blur: 18, opacity: 0.2 },
  { id: 'float', bn: 'ফ্লোট', en: 'Float', blur: 32, opacity: 0.3 },
  { id: 'deep', bn: 'গভীর', en: 'Deep', blur: 48, opacity: 0.42 },
];

const SHAPE_OPTIONS: Array<{ id: StudioShapeKind; bn: string; en: string }> = [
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

const TEMPLATE_CATEGORIES: Array<{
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

const QUICK_PRICE_PRESETS = ['290', '350', '490', '650', '890', '1250'];
const QUICK_BADGE_LABELS = ['', 'NEW', 'BEST SELLER', 'SAVE 20%', 'EID OFFER', 'LIMITED'];

const MAX_HISTORY = 30;

function cloneDoc(doc: StudioDocument): StudioDocument {
  return {
    ...doc,
    layers: doc.layers.map((l) => ({ ...l })),
  };
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

const SectionLabel: React.FC<{ children: React.ReactNode; action?: React.ReactNode }> = ({
  children,
  action,
}) => (
  <div className="flex items-center justify-between gap-2 mb-2">
    <span className="text-[11px] font-medium text-[var(--st-text-muted)]">{children}</span>
    {action}
  </div>
);

const StudioSlider: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (value: number) => void;
}> = ({ label, value, min, max, step = 1, suffix = '', onChange }) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between text-[11px]">
      <span className="text-[var(--st-text-soft)]">{label}</span>
      <span className="tabular-nums text-[#C8A355] font-medium">
        {value}
        {suffix}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="studio-slider"
    />
  </div>
);

export const PhotoStudioPage: React.FC = () => {
  const { lang } = useI18n();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const { data: settings } = useSettings();
  const { data: liveProducts = [] } = useProducts();
  const companyPhone = settings?.company?.phone || '+8801329205695';

  // Read launch context once on mount
  const launchRef = useRef(consumeStudioLaunchPayload());
  const onSaveToProductRef = useRef(launchRef.current?.onSaveToProduct || null);
  const returnTo = launchRef.current?.returnTo || '/';

  // Dual-theme (Light / Dark) studio mode persisted per user preference
  const [studioTheme, setStudioTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem('sheveils_studio_theme');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // ignore storage errors
    }
    return 'dark';
  });

  const toggleStudioTheme = () => {
    setStudioTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem('sheveils_studio_theme', next);
      } catch {
        // ignore storage errors
      }
      return next;
    });
    triggerHaptic('light');
  };

  // Project metadata (for drafts library & clean export filename)
  const [draftId, setDraftId] = useState<string>(() => `draft-${Date.now().toString(36)}`);
  const [projectTitle, setProjectTitle] = useState<string>(() =>
    launchRef.current?.initialTitle || (lang === 'bn' ? 'নতুন ডিজাইন' : 'Untitled Design'),
  );
  const [editingTitle, setEditingTitle] = useState(false);

  const [doc, setDoc] = useState<StudioDocument>(() => {
    const launch = launchRef.current;
    const blank = createBlankDocument('ig_post', 'pure-white');
    if (launch?.startBlank || !launch?.initialImageUrl) {
      return blank;
    }
    // Place only the user's photo on a clean white canvas without forcing any template
    return {
      ...blank,
      layers: [
        createDefaultImageLayer(launch.initialImageUrl, {
          name: launch.initialTitle?.slice(0, 18) || 'Photo',
          x: 0.5,
          y: 0.5,
          widthFrac: 0.78,
        }),
      ],
    };
  });

  const [selectedId, setSelectedId] = useState<string | null>(() => {
    const img = doc.layers.find((l) => l.type === 'image');
    return img?.id || doc.layers[0]?.id || null;
  });

  const [activeTab, setActiveTab] = useState<StudioTab>(
    launchRef.current?.initialTab || (launchRef.current?.initialImageUrl && !launchRef.current?.startBlank ? 'image' : 'background'),
  );
  const [pixTab, setPixTab] = useState<'templates' | 'text' | 'objects' | 'bg' | 'fx'>(() => {
    const t = launchRef.current?.initialTab;
    if (t === 'text') return 'text';
    if (t === 'background') return 'bg';
    if (t === 'ai-clean') return 'fx';
    if (t === 'templates') return 'templates';
    if (t === 'image' || t === 'badge' || t === 'stickers' || t === 'add' || t === 'eraser' || t === 'magnifier') {
      return 'objects';
    }
    if (launchRef.current?.initialImageUrl && !launchRef.current?.startBlank) {
      return 'objects';
    }
    return 'bg';
  });
  const [sheetOpen, setSheetOpen] = useState(false);
  const [layersDrawerOpen, setLayersDrawerOpen] = useState(false);
  const [showAddMenu, setShowAddMenu] = useState(false);
  const [mobileInspectorCollapsed, setMobileInspectorCollapsed] = useState(false);
  const [templateCategory, setTemplateCategory] = useState<
    'all' | 'product' | 'sale' | 'banner' | 'story' | 'brand'
  >('all');
  const [templateSearch, setTemplateSearch] = useState('');
  const [templateApplyMode, setTemplateApplyMode] = useState<'full' | 'style'>('full');
  const [activePaletteId, setActivePaletteId] = useState<string>('sheveils-signature');

  // Workspace view controls
  const [viewZoom, setViewZoom] = useState<number>(1);
  const [showGrid, setShowGrid] = useState(false);
  const [compareOriginal, setCompareOriginal] = useState(false);
  const [dragReadout, setDragReadout] = useState<string | null>(null);

  // Modals / Popovers
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [showResetMenu, setShowResetMenu] = useState(false);
  const [showFormatModal, setShowFormatModal] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showDraftsModal, setShowDraftsModal] = useState(false);
  const [croppingLayerId, setCroppingLayerId] = useState<string | null>(null);
  const [quickEditTextId, setQuickEditTextId] = useState<string | null>(null);
  const [quickEditBadgeId, setQuickEditBadgeId] = useState<string | null>(null);
  const [productPickerOpen, setProductPickerOpen] = useState<boolean>(() =>
    Boolean(launchRef.current?.openProducts),
  );

  const [nudgeStepPx, setNudgeStepPx] = useState<1 | 5 | 15>(5);
  const [savingProduct, setSavingProduct] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);

  // Fonts state (built-in + custom uploaded fonts persisted in IndexedDB)
  const [customFonts, setCustomFonts] = useState<StudioFontOption[]>([]);
  const [fontsVersion, setFontsVersion] = useState(0);
  const [uploadingFont, setUploadingFont] = useState(false);

  // Realistic Magnifier Loupe
  const [magnifier, setMagnifier] = useState<MagnifierState>(() => ({
    ...DEFAULT_MAGNIFIER_STATE,
    enabled: launchRef.current?.initialTab === 'magnifier',
  }));

  // Undo / Redo history
  const historyRef = useRef<StudioDocument[]>([]);
  const futureRef = useRef<StudioDocument[]>([]);
  const [, setHistoryTick] = useState(0);

  // Eraser / Restore brush state (explicitly armed so canvas never traps user in erase mode)
  const [eraserBrushArmed, setEraserBrushArmed] = useState(false);
  const [brushMode, setBrushMode] = useState<'erase' | 'restore'>('erase');
  const [brushSize, setBrushSize] = useState(42);
  const [brushSoftness, setBrushSoftness] = useState(40);
  const [brushOpacity, setBrushOpacity] = useState(100);
  const [brushCursor, setBrushCursor] = useState<{ x: number; y: number } | null>(null);
  const liveMaskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveMaskLayerIdRef = useRef<string | null>(null);
  const isDrawingMaskRef = useRef(false);

  // Runtime-CDN ISNet background removal state (from bg-remove-pro, zero bundled model)
  const [imglyModel, setImglyModel] = useState<ImglyBgModel>('isnet_fp16');
  const [imglyBusyLayerId, setImglyBusyLayerId] = useState<string | null>(null);
  const [imglyProgress, setImglyProgress] = useState<ImglyBgProgress | null>(null);
  const [imglyError, setImglyError] = useState<string | null>(null);
  const [cleaningEdges, setCleaningEdges] = useState(false);
  const [imageSubTab, setImageSubTab] = useState<'adjust' | 'mask' | 'style'>('adjust');

  // Native Android ML Kit Subject Segmentation state (optional secondary engine inside APK)
  const [mlkitBusyLayerId, setMlkitBusyLayerId] = useState<string | null>(null);
  const [mlkitProgress, setMlkitProgress] = useState<AndroidBgRemoveProgress | null>(null);
  const [mlkitError, setMlkitError] = useState<string | null>(null);
  const [mlkitCutoutLayerId, setMlkitCutoutLayerId] = useState<string | null>(null);
  const [savingCutoutPng, setSavingCutoutPng] = useState(false);

  // AI Label Metadata Stripper state
  const [aiMode, setAiMode] = useState<StripMode>('lossless');
  const [aiFile, setAiFile] = useState<File | null>(null);
  const [aiPreviewUrl, setAiPreviewUrl] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<StripResult | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Canvas & interaction refs
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const boundsRef = useRef<Map<string, LayerBounds>>(new Map());
  const lastTapRef = useRef<{ id: string; time: number } | null>(null);
  const dragRef = useRef<{
    mode: 'move' | 'scale' | 'rotate' | 'magnifier';
    layerId: string;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origScale: number;
    origRot: number;
    startDist: number;
    startAngle: number;
    cx: number;
    cy: number;
    snapshotSaved: boolean;
  } | null>(null);
  const [snapX, setSnapX] = useState(false);
  const [snapY, setSnapY] = useState(false);
  const rafRef = useRef<number | null>(null);
  const [renderTick, setRenderTick] = useState(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const replaceImgInputRef = useRef<HTMLInputElement | null>(null);
  const customLogoInputRef = useRef<HTMLInputElement | null>(null);
  const fontInputRef = useRef<HTMLInputElement | null>(null);
  const bgImageInputRef = useRef<HTMLInputElement | null>(null);
  const aiInputRef = useRef<HTMLInputElement | null>(null);

  const format = useMemo(() => getFormatById(doc.formatId), [doc.formatId]);
  const selectedLayer = useMemo(
    () => doc.layers.find((l) => l.id === selectedId) || null,
    [doc.layers, selectedId],
  );
  const isMagnifierMode = activeTab === 'magnifier' && magnifier.enabled;
  const isEraserActive =
    sheetOpen &&
    activeTab === 'eraser' &&
    eraserBrushArmed &&
    selectedLayer?.type === 'image' &&
    !isMagnifierMode;
  const croppingLayer = useMemo(
    () =>
      croppingLayerId
        ? ((doc.layers.find((l) => l.id === croppingLayerId && l.type === 'image') as ImageLayer) || null)
        : null,
    [croppingLayerId, doc.layers],
  );
  const quickEditTextLayer = useMemo(
    () =>
      quickEditTextId
        ? ((doc.layers.find((l) => l.id === quickEditTextId && l.type === 'text') as TextLayer) || null)
        : null,
    [quickEditTextId, doc.layers],
  );
  const quickEditBadgeLayer = useMemo(
    () =>
      quickEditBadgeId
        ? ((doc.layers.find((l) => l.id === quickEditBadgeId && l.type === 'badge') as BadgeLayer) || null)
        : null,
    [quickEditBadgeId, doc.layers],
  );

  const activePalette = useMemo(
    () => BRAND_COLOR_PALETTES.find((p) => p.id === activePaletteId) || BRAND_COLOR_PALETTES[0],
    [activePaletteId],
  );

  const activeUserPhotoSrc = useMemo(() => {
    const img = doc.layers.find((l) => l.type === 'image') as ImageLayer | undefined;
    return img?.src || launchRef.current?.initialImageUrl || undefined;
  }, [doc.layers]);

  const allFonts = useMemo(() => {
    void customFonts;
    return getAllStudioFonts();
  }, [customFonts]);

  const filteredTemplates = useMemo(() => {
    const q = templateSearch.trim().toLowerCase();
    return STUDIO_TEMPLATES.filter((t) => {
      if (templateCategory !== 'all' && t.category !== templateCategory) return false;
      if (!q) return true;
      return (
        t.labelBn.toLowerCase().includes(q) ||
        t.labelEn.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q)
      );
    });
  }, [templateCategory, templateSearch]);

  useEffect(() => {
    loadStudioFontsOnce(() => setFontsVersion((v) => v + 1));
    void loadCustomStudioFontsOnce().then((list) => {
      setRegisteredCustomFonts(list);
      setCustomFonts(list);
      setFontsVersion((v) => v + 1);
    });
    return () => {
      clearStudioCaches();
    };
  }, []);

  const pushHistory = useCallback(
    (snapshot?: StudioDocument) => {
      const snap = cloneDoc(snapshot || doc);
      historyRef.current.push(snap);
      if (historyRef.current.length > MAX_HISTORY) {
        historyRef.current.shift();
      }
      futureRef.current = [];
      setHistoryTick((t) => t + 1);
    },
    [doc],
  );

  const handleUndo = useCallback(() => {
    if (historyRef.current.length === 0) return;
    const prev = historyRef.current.pop()!;
    futureRef.current.push(cloneDoc(doc));
    liveMaskCanvasRef.current = null;
    liveMaskLayerIdRef.current = null;
    setDoc(prev);
    setHistoryTick((t) => t + 1);
    triggerHaptic('light');
  }, [doc]);

  const handleRedo = useCallback(() => {
    if (futureRef.current.length === 0) return;
    const next = futureRef.current.pop()!;
    historyRef.current.push(cloneDoc(doc));
    liveMaskCanvasRef.current = null;
    liveMaskLayerIdRef.current = null;
    setDoc(next);
    setHistoryTick((t) => t + 1);
    triggerHaptic('light');
  }, [doc]);

  const updateLayer = useCallback(
    <T extends StudioLayer>(id: string, patch: Partial<T>, recordHistory = false) => {
      if (recordHistory) pushHistory();
      setDoc((prev) => ({
        ...prev,
        layers: prev.layers.map((l) => (l.id === id ? ({ ...l, ...patch } as StudioLayer) : l)),
      }));
    },
    [pushHistory],
  );

  const requestRedraw = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      setRenderTick((t) => t + 1);
    });
  }, []);

  const previewDims = useMemo(() => {
    const maxEdge = 1080;
    const ratio = format.width / format.height;
    if (format.width >= format.height) {
      const w = Math.min(maxEdge, format.width);
      return { w, h: Math.max(100, Math.round(w / ratio)) };
    }
    const h = Math.min(maxEdge, format.height);
    return { w: Math.max(100, Math.round(h * ratio)), h };
  }, [format.height, format.width]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    boundsRef.current = renderStudioDocument({
      canvas,
      doc,
      width: previewDims.w,
      height: previewDims.h,
      isExport: false,
      selectedLayerId: isEraserActive ? null : selectedId,
      activeMaskLayerId: liveMaskLayerIdRef.current,
      liveMaskCanvas: liveMaskCanvasRef.current,
      showCenterSnapX: snapX,
      showCenterSnapY: snapY,
      showGrid,
      compareOriginal,
      magnifier,
      hideSelectionGizmo: isEraserActive || isMagnifierMode || compareOriginal,
      onImageLoaded: requestRedraw,
    });
  }, [
    compareOriginal,
    doc,
    fontsVersion,
    isEraserActive,
    isMagnifierMode,
    magnifier,
    previewDims.h,
    previewDims.w,
    renderTick,
    requestRedraw,
    selectedId,
    showGrid,
    snapX,
    snapY,
  ]);

  // Reset compareOriginal when deselecting or switching away from image
  useEffect(() => {
    if (selectedLayer?.type !== 'image' && compareOriginal) {
      setCompareOriginal(false);
    }
  }, [compareOriginal, selectedLayer?.type]);

  // Always disarm eraser brush when switching layers
  useEffect(() => {
    setEraserBrushArmed(false);
  }, [selectedId]);

  // Silently pre-warm the runtime BG Remove CDN library when opening the BG Remove panel
  useEffect(() => {
    if (activeTab === 'eraser') {
      preloadImglyLibrary();
    }
  }, [activeTab]);

  // Clear brush cursor / drawing state whenever eraser mode is disarmed
  useEffect(() => {
    if (!isEraserActive) {
      setBrushCursor(null);
      isDrawingMaskRef.current = false;
    }
  }, [isEraserActive]);

  // Live eraser mask initialization
  useEffect(() => {
    if (!isEraserActive || !selectedLayer || selectedLayer.type !== 'image') return;
    if (liveMaskLayerIdRef.current === selectedLayer.id && liveMaskCanvasRef.current) return;

    const mc = document.createElement('canvas');
    const mw = selectedLayer.maskW || 800;
    const mh =
      selectedLayer.maskH ||
      Math.max(200, Math.round(800 / Math.max(0.25, selectedLayer.aspect || 1)));
    mc.width = mw;
    mc.height = mh;
    const mctx = mc.getContext('2d');
    if (mctx) {
      mctx.fillStyle = '#FFFFFF';
      mctx.fillRect(0, 0, mw, mh);
      if (selectedLayer.maskDataUrl) {
        const img = new Image();
        img.onload = () => {
          mctx.clearRect(0, 0, mw, mh);
          mctx.drawImage(img, 0, 0, mw, mh);
          requestRedraw();
        };
        img.src = selectedLayer.maskDataUrl;
      }
    }
    liveMaskCanvasRef.current = mc;
    liveMaskLayerIdRef.current = selectedLayer.id;
    requestRedraw();
  }, [isEraserActive, requestRedraw, selectedLayer]);

  const toCanvasCoords = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const sx = canvas.width / Math.max(1, rect.width);
    const sy = canvas.height / Math.max(1, rect.height);
    return {
      x: (clientX - rect.left) * sx,
      y: (clientY - rect.top) * sy,
    };
  };

  const stampEraserAt = useCallback(
    (px: number, py: number) => {
      if (!selectedLayer || selectedLayer.type !== 'image') return;
      const mc = liveMaskCanvasRef.current;
      const b = boundsRef.current.get(selectedLayer.id);
      if (!mc || !b) return;

      const dx = px - b.cx;
      const dy = py - b.cy;
      const cos = Math.cos(-b.rotationRad);
      const sin = Math.sin(-b.rotationRad);
      const lx = dx * cos - dy * sin;
      const ly = dx * sin + dy * cos;

      const u = (lx + b.w / 2) / Math.max(1, b.w);
      const v = (ly + b.h / 2) / Math.max(1, b.h);
      if (u < -0.1 || u > 1.1 || v < -0.1 || v > 1.1) return;

      const mx = u * mc.width;
      const my = v * mc.height;
      const radius = (brushSize / 2) * (mc.width / Math.max(1, b.w));
      const mctx = mc.getContext('2d');
      if (!mctx) return;

      mctx.save();
      mctx.globalCompositeOperation = brushMode === 'erase' ? 'destination-out' : 'source-over';
      const alpha = Math.max(0.05, Math.min(1, brushOpacity / 100));
      const softStop = Math.max(0, 1 - brushSoftness / 100);
      const grad = mctx.createRadialGradient(mx, my, radius * softStop, mx, my, radius);
      if (brushMode === 'erase') {
        grad.addColorStop(0, `rgba(0,0,0,${alpha})`);
        grad.addColorStop(1, 'rgba(0,0,0,0)');
      } else {
        grad.addColorStop(0, `rgba(255,255,255,${alpha})`);
        grad.addColorStop(1, 'rgba(255,255,255,0)');
      }
      mctx.fillStyle = grad;
      mctx.beginPath();
      mctx.arc(mx, my, radius, 0, Math.PI * 2);
      mctx.fill();
      mctx.restore();
      requestRedraw();
    },
    [brushMode, brushOpacity, brushSize, brushSoftness, requestRedraw, selectedLayer],
  );

  const commitMaskToLayer = useCallback(() => {
    if (!selectedLayer || selectedLayer.type !== 'image') return;
    const mc = liveMaskCanvasRef.current;
    if (!mc) return;
    const dataUrl = mc.toDataURL('image/png');
    updateLayer<ImageLayer>(selectedLayer.id, {
      maskDataUrl: dataUrl,
      maskW: mc.width,
      maskH: mc.height,
    });
  }, [selectedLayer, updateLayer]);

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = toCanvasCoords(e.clientX, e.clientY);
    e.currentTarget.setPointerCapture(e.pointerId);

    if (isMagnifierMode && hitTestMagnifier(pt.x, pt.y, magnifier, previewDims.w, previewDims.h)) {
      dragRef.current = {
        mode: 'magnifier',
        layerId: '__magnifier__',
        startX: pt.x,
        startY: pt.y,
        origX: magnifier.x,
        origY: magnifier.y,
        origScale: 1,
        origRot: 0,
        startDist: 100,
        startAngle: 0,
        cx: pt.x,
        cy: pt.y,
        snapshotSaved: true,
      };
      return;
    }

    if (isEraserActive && selectedLayer?.type === 'image') {
      pushHistory();
      isDrawingMaskRef.current = true;
      setBrushCursor(pt);
      stampEraserAt(pt.x, pt.y);
      return;
    }

    const minDim = Math.min(previewDims.w, previewDims.h);
    if (!isMagnifierMode && selectedLayer && !selectedLayer.locked && selectedLayer.visible) {
      const sb = boundsRef.current.get(selectedLayer.id);
      if (sb) {
        const hit = hitTestGizmo(pt.x, pt.y, sb, minDim);
        if (hit) {
          dragRef.current = {
            mode: hit,
            layerId: selectedLayer.id,
            startX: pt.x,
            startY: pt.y,
            origX: selectedLayer.x,
            origY: selectedLayer.y,
            origScale: selectedLayer.scale,
            origRot: selectedLayer.rotation,
            startDist: Math.max(10, Math.hypot(pt.x - sb.cx, pt.y - sb.cy)),
            startAngle: Math.atan2(pt.y - sb.cy, pt.x - sb.cx),
            cx: sb.cx,
            cy: sb.cy,
            snapshotSaved: false,
          };
          return;
        }
      }
    }

    const hitLayer = !isMagnifierMode
      ? hitTestLayers(pt.x, pt.y, doc.layers, boundsRef.current, minDim)
      : null;

    if (hitLayer) {
      // Detect quick double-tap on text or price badge to open instant inline editor
      const now = Date.now();
      if (
        (hitLayer.type === 'text' || hitLayer.type === 'badge') &&
        lastTapRef.current &&
        lastTapRef.current.id === hitLayer.id &&
        now - lastTapRef.current.time < 340
      ) {
        if (hitLayer.type === 'text') setQuickEditTextId(hitLayer.id);
        else setQuickEditBadgeId(hitLayer.id);
        lastTapRef.current = null;
        return;
      }
      lastTapRef.current = { id: hitLayer.id, time: now };

      setSelectedId(hitLayer.id);
      if (hitLayer.type === 'text') setPixTab('text');
      else if (hitLayer.type === 'badge' || hitLayer.type === 'image' || hitLayer.type === 'sticker' || hitLayer.type === 'shape' || hitLayer.type === 'logo') {
        setPixTab('objects');
      }
      const b = boundsRef.current.get(hitLayer.id)!;
      dragRef.current = {
        mode: 'move',
        layerId: hitLayer.id,
        startX: pt.x,
        startY: pt.y,
        origX: hitLayer.x,
        origY: hitLayer.y,
        origScale: hitLayer.scale,
        origRot: hitLayer.rotation,
        startDist: 100,
        startAngle: 0,
        cx: b.cx,
        cy: b.cy,
        snapshotSaved: false,
      };
    } else if (isMagnifierMode) {
      setMagnifier((prev) => ({
        ...prev,
        x: Math.max(0.05, Math.min(0.95, pt.x / previewDims.w)),
        y: Math.max(0.05, Math.min(0.95, pt.y / previewDims.h)),
      }));
    } else if (
      magnifier.enabled &&
      hitTestMagnifier(pt.x, pt.y, magnifier, previewDims.w, previewDims.h)
    ) {
      dragRef.current = {
        mode: 'magnifier',
        layerId: '__magnifier__',
        startX: pt.x,
        startY: pt.y,
        origX: magnifier.x,
        origY: magnifier.y,
        origScale: 1,
        origRot: 0,
        startDist: 100,
        startAngle: 0,
        cx: pt.x,
        cy: pt.y,
        snapshotSaved: true,
      };
    } else {
      setSelectedId(null);
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = toCanvasCoords(e.clientX, e.clientY);
    if (isEraserActive) {
      setBrushCursor(pt);
      if (isDrawingMaskRef.current) {
        stampEraserAt(pt.x, pt.y);
      }
      return;
    }

    const d = dragRef.current;
    if (!d) return;

    if (d.mode === 'magnifier') {
      const nx = Math.max(0.03, Math.min(0.97, d.origX + (pt.x - d.startX) / previewDims.w));
      const ny = Math.max(0.03, Math.min(0.97, d.origY + (pt.y - d.startY) / previewDims.h));
      setMagnifier((prev) => ({ ...prev, x: nx, y: ny }));
      return;
    }

    if (!d.snapshotSaved) {
      pushHistory();
      d.snapshotSaved = true;
    }

    if (d.mode === 'move') {
      let nx = d.origX + (pt.x - d.startX) / previewDims.w;
      let ny = d.origY + (pt.y - d.startY) / previewDims.h;
      const sx = Math.abs(nx - 0.5) < 0.015;
      const sy = Math.abs(ny - 0.5) < 0.015;
      if (sx) nx = 0.5;
      if (sy) ny = 0.5;
      setSnapX(sx);
      setSnapY(sy);
      const clampedX = Math.max(0, Math.min(1, nx));
      const clampedY = Math.max(0, Math.min(1, ny));
      setDragReadout(`${Math.round(clampedX * format.width)} , ${Math.round(clampedY * format.height)}`);
      updateLayer(d.layerId, { x: clampedX, y: clampedY });
    } else if (d.mode === 'scale') {
      const dist = Math.max(10, Math.hypot(pt.x - d.cx, pt.y - d.cy));
      const nextScale = Math.max(0.2, Math.min(3.5, d.origScale * (dist / d.startDist)));
      setDragReadout(`${Math.round(nextScale * 100)}%`);
      updateLayer(d.layerId, { scale: Number(nextScale.toFixed(3)) });
    } else if (d.mode === 'rotate') {
      const ang = Math.atan2(pt.y - d.cy, pt.x - d.cx);
      let deg = d.origRot + ((ang - d.startAngle) * 180) / Math.PI;
      if (Math.abs(((deg + 360) % 90)) < 4) {
        deg = Math.round(deg / 90) * 90;
      }
      const rounded = Math.round(deg);
      setDragReadout(`${rounded}°`);
      updateLayer(d.layerId, { rotation: rounded });
    }
  };

  const handleCanvasPointerUp = () => {
    if (isDrawingMaskRef.current) {
      isDrawingMaskRef.current = false;
      commitMaskToLayer();
    }
    dragRef.current = null;
    setSnapX(false);
    setSnapY(false);
    setDragReadout(null);
  };

  // Layer creation & manipulation helpers
  const addImageFromSrc = async (src: string, name = 'Photo') => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve) => {
      img.onload = () => resolve();
      img.onerror = () => resolve();
      img.src = src;
    });
    const aspect = img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 1;
    const layer = createDefaultImageLayer(src, { name, aspect, widthFrac: 0.56 });
    pushHistory();
    setDoc((prev) => ({ ...prev, layers: [...prev.layers, layer] }));
    setSelectedId(layer.id);
    setActiveTab('image');
    setMobileInspectorCollapsed(false);
    triggerHaptic('success');
  };

  const handleAddPhotoFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      await addImageFromSrc(dataUrl, file.name.slice(0, 18) || 'Photo');
    } catch {
      showToast(lang === 'bn' ? 'ছবি লোড করা যায়নি' : 'Failed to load image', { variant: 'error' });
    }
  };

  const handleReplacePhotoFile = async (file: File | undefined) => {
    if (!file || !selectedLayer || selectedLayer.type !== 'image') return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const img = new Image();
      await new Promise<void>((resolve) => {
        img.onload = () => resolve();
        img.onerror = () => resolve();
        img.src = dataUrl;
      });
      const aspect = img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 1;
      liveMaskCanvasRef.current = null;
      liveMaskLayerIdRef.current = null;
      updateLayer<ImageLayer>(
        selectedLayer.id,
        {
          src: dataUrl,
          aspect,
          maskDataUrl: null,
          bgRemoveEnabled: false,
          bgEdgeShrink: 0,
        },
        true,
      );
      setMlkitCutoutLayerId((cur) => (cur === selectedLayer.id ? null : cur));
      clearStudioCaches();
      triggerHaptic('success');
    } catch {
      showToast(lang === 'bn' ? 'ছবি পরিবর্তন করা যায়নি' : 'Failed to replace photo', { variant: 'error' });
    }
  };

  const handleQuickCanvasBgCheck = (preset: 'transparent' | 'pure-white' | 'pure-black') => {
    pushHistory();
    setDoc((prev) => ({
      ...prev,
      bgMode: preset === 'transparent' ? 'transparent' : 'solid',
      bgPresetId: preset,
      customBgColor: preset === 'pure-black' ? '#000000' : '#FFFFFF',
    }));
    triggerHaptic('light');
  };

  const handleRunImglyBgRemove = async (layer: ImageLayer) => {
    if (imglyBusyLayerId || mlkitBusyLayerId) return;
    setImglyError(null);
    setMlkitError(null);
    setImglyBusyLayerId(layer.id);
    setImglyProgress({
      progress: null,
      key: 'init',
      message:
        lang === 'bn'
          ? 'AI কাজ করছে… প্রথমবার মডেল ডাউনলোডে কয়েক মিনিট লাগতে পারে।'
          : 'AI is working… First-time model download may take a few minutes.',
    });
    setEraserBrushArmed(false);
    try {
      const result = await runImglyBackgroundRemoval(layer.src, imglyModel, (p) => {
        setImglyProgress(p);
      });
      await new Promise<void>((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        const ready = preloadImageSync(result.maskDataUrl, done);
        if (ready) done();
        else setTimeout(done, 4000);
      });

      liveMaskCanvasRef.current = null;
      liveMaskLayerIdRef.current = null;
      setMlkitCutoutLayerId((cur) => (cur === layer.id ? null : cur));
      clearStudioCaches();
      updateLayer<ImageLayer>(
        layer.id,
        {
          bgRemoveEnabled: false,
          maskDataUrl: result.maskDataUrl,
          maskW: result.width,
          maskH: result.height,
        },
        true,
      );
      requestRedraw();
      triggerHaptic('success');
      showToast(
        lang === 'bn'
          ? 'হয়ে গেছে। ভুল থাকলে ব্রাশ দিয়ে ঠিক করুন।'
          : 'Done. Refine with Erase/Restore brushes if needed.',
      );
    } catch (err) {
      const detail = err instanceof Error && err.message ? err.message : 'অজানা ত্রুটি';
      const msg =
        lang === 'bn'
          ? `AI চালানো যায়নি: ${detail} — ইন্টারনেট দেখে "আবার AI চালান" চাপুন।`
          : `AI failed: ${detail} — check internet and tap Retry.`;
      setImglyError(msg);
      showToast(
        lang === 'bn' ? 'AI চালানো যায়নি — আবার চেষ্টা করুন' : 'AI failed — please retry',
        { variant: 'error' },
      );
    } finally {
      setImglyBusyLayerId(null);
      setImglyProgress(null);
    }
  };

  const handleCleanMaskEdges = async (layer: ImageLayer, strength: EdgeCleanStrength = 'medium') => {
    if (!layer.maskDataUrl || cleaningEdges || imglyBusyLayerId || mlkitBusyLayerId) return;
    setCleaningEdges(true);
    try {
      const cleaned = await cleanMaskEdges(layer.maskDataUrl, strength);
      await new Promise<void>((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        const ready = preloadImageSync(cleaned.maskDataUrl, done);
        if (ready) done();
        else setTimeout(done, 3000);
      });

      liveMaskCanvasRef.current = null;
      liveMaskLayerIdRef.current = null;
      clearStudioCaches();
      updateLayer<ImageLayer>(
        layer.id,
        {
          maskDataUrl: cleaned.maskDataUrl,
          maskW: cleaned.width,
          maskH: cleaned.height,
        },
        true,
      );
      requestRedraw();
      triggerHaptic('light');
      showToast(
        lang === 'bn'
          ? 'কিনারা পরিষ্কার হয়েছে। পছন্দ না হলে আনডু চাপুন।'
          : 'Edges cleaned. Tap Undo to revert.',
      );
    } catch {
      showToast(
        lang === 'bn' ? 'কিনারা পরিষ্কার করা যায়নি' : 'Failed to clean edges',
        { variant: 'error' },
      );
    } finally {
      setCleaningEdges(false);
    }
  };

  const handleRunMlKitBgRemove = async (layer: ImageLayer) => {
    if (mlkitBusyLayerId || imglyBusyLayerId) return;
    setMlkitError(null);
    setImglyError(null);
    setMlkitBusyLayerId(layer.id);
    setMlkitProgress({
      state: 'checking',
      progress: 5,
      message: lang === 'bn' ? 'মডেল যাচাই করা হচ্ছে...' : 'Checking ML Kit model...',
    });
    setEraserBrushArmed(false);
    try {
      const result = await runAndroidMlKitSubjectSegment(layer.src, (p) => {
        setMlkitProgress(p);
      });
      await new Promise<void>((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        const ready = preloadImageSync(result.maskDataUrl, done);
        if (ready) done();
        else setTimeout(done, 4000);
      });

      const maskImg = new Image();
      await new Promise<void>((resolve) => {
        maskImg.onload = () => resolve();
        maskImg.onerror = () => resolve();
        maskImg.src = result.maskDataUrl;
      });

      liveMaskCanvasRef.current = null;
      liveMaskLayerIdRef.current = null;
      clearStudioCaches();
      updateLayer<ImageLayer>(
        layer.id,
        {
          bgRemoveEnabled: false,
          maskDataUrl: result.maskDataUrl,
          maskW: maskImg.naturalWidth || result.width || 1024,
          maskH: maskImg.naturalHeight || result.height || 1024,
        },
        true,
      );
      setMlkitCutoutLayerId(layer.id);
      requestRedraw();
      triggerHaptic('success');
      showToast(
        lang === 'bn'
          ? 'ব্যাকগ্রাউন্ড রিমুভ সম্পন্ন হয়েছে ✓'
          : 'Background removed with ML Kit ✓',
      );
    } catch (err) {
      const msg =
        err instanceof Error && err.message
          ? err.message
          : lang === 'bn'
            ? 'ব্যাকগ্রাউন্ড রিমুভ সম্পন্ন হয়নি'
            : 'Background removal failed';
      setMlkitError(msg);
      showToast(
        lang === 'bn' ? 'ব্যর্থ হয়েছে — আবার চেষ্টা করুন' : 'Failed — please retry',
        { variant: 'error' },
      );
    } finally {
      setMlkitBusyLayerId(null);
      setMlkitProgress(null);
    }
  };

  const handleSaveTransparentPng = async (layer: ImageLayer) => {
    if (savingCutoutPng) return;
    setSavingCutoutPng(true);
    try {
      const fileName = `SheVeils-Cutout-${Date.now()}.png`;
      if (isAndroidMlKitBgAvailable() && mlkitCutoutLayerId === layer.id) {
        const savedName = await saveFullResTransparentPngNative(fileName, layer.maskDataUrl);
        triggerHaptic('success');
        showToast(
          lang === 'bn'
            ? `স্বচ্ছ PNG গ্যালারিতে সেভ হয়েছে (${savedName})`
            : `Saved transparent PNG to Gallery (${savedName})`,
        );
        return;
      }

      // Fallback: full natural image resolution transparent PNG export
      const srcImg = new Image();
      if (/^https?:\/\//i.test(layer.src)) {
        srcImg.crossOrigin = 'anonymous';
      }
      await new Promise<void>((resolve, reject) => {
        srcImg.onload = () => resolve();
        srcImg.onerror = () => reject(new Error('Failed to load original image'));
        srcImg.src = layer.src;
      });
      const nw = srcImg.naturalWidth || 1000;
      const nh = srcImg.naturalHeight || 1000;
      const outCanvas = document.createElement('canvas');
      outCanvas.width = nw;
      outCanvas.height = nh;
      const ctx = outCanvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');
      ctx.drawImage(srcImg, 0, 0, nw, nh);

      const maskUrl = layer.maskDataUrl;
      if (maskUrl) {
        const maskImg = new Image();
        await new Promise<void>((resolve) => {
          maskImg.onload = () => resolve();
          maskImg.onerror = () => resolve();
          maskImg.src = maskUrl;
        });
        if (maskImg.naturalWidth > 0) {
          ctx.globalCompositeOperation = 'destination-in';
          ctx.drawImage(maskImg, 0, 0, nw, nh);
          ctx.globalCompositeOperation = 'source-over';
        }
      }

      const dataUrl = outCanvas.toDataURL('image/png');
      await saveOrShareDataUrl({
        dataUrl,
        fileName,
        mimeType: 'image/png',
        shareTitle: 'SheVeils Cutout',
        preferShare: false,
      });
      triggerHaptic('success');
      showToast(
        lang === 'bn'
          ? 'স্বচ্ছ PNG গ্যালারিতে সেভ হয়েছে'
          : 'Saved transparent PNG to Gallery',
      );
    } catch {
      showToast(
        lang === 'bn' ? 'PNG সেভ করা যায়নি' : 'Failed to save transparent PNG',
        { variant: 'error' },
      );
    } finally {
      setSavingCutoutPng(false);
    }
  };

  const renderBgRemoveControls = (layer: ImageLayer) => {
    const mlkitReady = isAndroidMlKitBgAvailable();
    const isRunningImgly = imglyBusyLayerId === layer.id;
    const isRunningMlkit = mlkitBusyLayerId === layer.id;
    const isAnyBusy = Boolean(imglyBusyLayerId || mlkitBusyLayerId);
    const hasCutout = Boolean(layer.maskDataUrl);

    return (
      <div className="p-2.5 rounded-xl bg-[var(--st-elev)] border border-[var(--st-border)] space-y-2.5">
        {/* Header + Reset */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <Wand2 className="w-3.5 h-3.5 text-[#C8A355] shrink-0" />
            <span className="text-[11.5px] font-semibold text-[var(--st-text)] truncate">
              {lang === 'bn' ? 'ব্যাকগ্রাউন্ড রিমুভ' : 'Background Remove'}
            </span>
          </div>
          {hasCutout && (
            <button
              type="button"
              disabled={isAnyBusy}
              onClick={() => {
                setEraserBrushArmed(false);
                liveMaskCanvasRef.current = null;
                liveMaskLayerIdRef.current = null;
                setMlkitCutoutLayerId((cur) => (cur === layer.id ? null : cur));
                clearStudioCaches();
                updateLayer<ImageLayer>(
                  layer.id,
                  {
                    bgRemoveEnabled: false,
                    maskDataUrl: null,
                  },
                  true,
                );
                triggerHaptic('light');
              }}
              className="px-2.5 py-1 rounded-md text-[10px] font-semibold border cursor-pointer shrink-0 transition-colors bg-[var(--st-surface)] border-[var(--st-border)] text-[var(--st-text-muted)] hover:text-[var(--st-text)] disabled:opacity-50"
            >
              {lang === 'bn' ? 'রিসেট' : 'Reset'}
            </button>
          )}
        </div>

        {/* Working ISNet (@imgly/background-removal@1.7.0) Controls */}
        <div className="space-y-2.5">
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[10px] font-medium text-[var(--st-text-muted)]">
              <span>{lang === 'bn' ? 'AI কোয়ালিটি ও স্পিড' : 'AI Quality & Speed'}</span>
              <span className="text-[9.5px] opacity-80">
                {imglyModel === 'isnet_quint8'
                  ? lang === 'bn' ? 'সবচেয়ে দ্রুত' : 'Fastest'
                  : imglyModel === 'isnet'
                    ? lang === 'bn' ? 'সর্বোচ্চ ডিটেল' : 'Max Detail'
                    : lang === 'bn' ? 'ব্যালেন্সড (সেরা)' : 'Recommended'}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-[var(--st-surface)] border border-[var(--st-border)]">
              {(
                [
                  { id: 'isnet_quint8', bn: 'দ্রুত', en: 'Fast' },
                  { id: 'isnet_fp16', bn: 'ভালো', en: 'Balanced' },
                  { id: 'isnet', bn: 'সর্বোচ্চ', en: 'Highest' },
                ] as const
              ).map((m) => {
                const active = imglyModel === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    disabled={isAnyBusy}
                    onClick={() => setImglyModel(m.id)}
                    className={`h-7 rounded-md text-[10.5px] font-semibold transition-all cursor-pointer disabled:opacity-50 ${
                      active
                        ? 'bg-[#166241] text-white shadow-sm'
                        : 'text-[var(--st-text-muted)] hover:text-[var(--st-text)]'
                    }`}
                  >
                    {lang === 'bn' ? m.bn : m.en}
                  </button>
                );
              })}
            </div>
          </div>

          {isRunningImgly && imglyProgress ? (
            <div className="p-2.5 rounded-xl bg-[var(--st-surface)] border border-[#166241]/45 space-y-2 shadow-inner">
              <div className="flex items-center justify-between gap-2 text-[11px] font-medium text-[var(--st-text)]">
                <div className="flex items-center gap-2 min-w-0">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#C8A355] shrink-0" />
                  <span className="truncate">{imglyProgress.message}</span>
                </div>
                {imglyProgress.progress !== null && (
                  <span className="text-[10.5px] font-semibold tabular-nums text-[#C8A355] shrink-0">
                    {imglyProgress.progress}%
                  </span>
                )}
              </div>
              <div className="w-full h-2 rounded-full bg-black/20 overflow-hidden">
                {imglyProgress.progress !== null ? (
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#166241] via-[#229563] to-[#C8A355] transition-all duration-200"
                    style={{ width: `${Math.max(4, imglyProgress.progress)}%` }}
                  />
                ) : (
                  <div className="h-full w-2/3 rounded-full bg-gradient-to-r from-[#166241] via-[#C8A355] to-[#166241] animate-pulse" />
                )}
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={isAnyBusy}
              onClick={() => void handleRunImglyBgRemove(layer)}
              className="w-full h-9 rounded-lg bg-[#166241] hover:bg-[#1C754E] text-white font-semibold text-[11.5px] flex items-center justify-center gap-1.5 cursor-pointer shadow-sm disabled:opacity-60"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#F3D58D]" />
              <span>
                {lang === 'bn'
                  ? layer.maskDataUrl
                    ? 'আবার AI চালান'
                    : 'ব্যাকগ্রাউন্ড রিমুভ (AI)'
                  : layer.maskDataUrl
                    ? 'Re-run AI Cutout'
                    : 'Remove Background (AI)'}
              </span>
            </button>
          )}

          {imglyError && (
            <p className="text-[10.5px] text-[var(--st-danger)] leading-snug">
              {imglyError}
            </p>
          )}

          {mlkitReady && (
            <div className="space-y-1.5">
              {isRunningMlkit && mlkitProgress ? (
                <div className="p-2 rounded-lg bg-[var(--st-surface)] border border-[#166241]/40 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[10.5px] font-medium text-[var(--st-text)]">
                    <span className="truncate">
                      {mlkitProgress.state === 'downloading'
                        ? lang === 'bn'
                          ? `ML Kit মডেল ডাউনলোড ${mlkitProgress.progress}%`
                          : `Downloading ML Kit ${mlkitProgress.progress}%`
                        : lang === 'bn'
                          ? 'ML Kit কাজ করছে...'
                          : 'Running ML Kit...'}
                    </span>
                    <span className="tabular-nums text-[var(--st-text-muted)]">
                      {mlkitProgress.progress}%
                    </span>
                  </div>
                  <progress max={100} value={mlkitProgress.progress} className="w-full h-1.5 accent-[#C8A355]" />
                </div>
              ) : (
                <button
                  type="button"
                  disabled={isAnyBusy}
                  onClick={() => void handleRunMlKitBgRemove(layer)}
                  className="w-full h-7 rounded-lg bg-[var(--st-surface)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] text-[var(--st-text-soft)] text-[10.5px] font-medium flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Wand2 className="w-3 h-3 text-[#C8A355]" />
                  <span>
                    {lang === 'bn'
                      ? 'বিকল্প: অ্যান্ড্রয়েড নেটিভ (ML Kit)'
                      : 'Alternative: Android Native (ML Kit)'}
                  </span>
                </button>
              )}
              {mlkitError && (
                <p className="text-[10px] text-[var(--st-danger)] leading-snug">
                  {mlkitError}
                </p>
              )}
            </div>
          )}
        </div>

        {/* Clean Edges (3 levels) + Hold-to-Compare + Cutout Edge Inspection Strip + Transparent PNG Save */}
        {hasCutout && (
          <div className="pt-2 border-t border-[var(--st-border)] space-y-2">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[10px] text-[var(--st-text-muted)]">
                <span className="flex items-center gap-1 font-medium">
                  <Sparkles className="w-3 h-3 text-[#C8A355]" />
                  {lang === 'bn' ? 'কিনারা পরিষ্কার (হ্যালো দূর)' : 'Clean Edges (Remove Halo)'}
                </span>
                {cleaningEdges && <Loader2 className="w-3 h-3 animate-spin text-[#C8A355]" />}
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'soft', bn: 'হালকা', en: 'Soft' },
                    { id: 'medium', bn: 'মাঝারি', en: 'Medium' },
                    { id: 'tight', bn: 'টাইট', en: 'Tight' },
                  ] as const
                ).map((lvl) => (
                  <button
                    key={lvl.id}
                    type="button"
                    disabled={!layer.maskDataUrl || cleaningEdges || isAnyBusy}
                    onClick={() => void handleCleanMaskEdges(layer, lvl.id)}
                    className="h-7 rounded-md bg-[var(--st-surface)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] text-[var(--st-text)] text-[10px] font-medium cursor-pointer disabled:opacity-45"
                  >
                    {lang === 'bn' ? lvl.bn : lvl.en}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              onPointerDown={() => setCompareOriginal(true)}
              onPointerUp={() => setCompareOriginal(false)}
              onPointerLeave={() => setCompareOriginal(false)}
              onPointerCancel={() => setCompareOriginal(false)}
              className={`w-full h-8 px-2 rounded-lg border text-[10.5px] font-medium flex items-center justify-center gap-1.5 cursor-pointer select-none touch-none ${
                compareOriginal
                  ? 'bg-[#C8A355] border-[#C8A355] text-[#141619]'
                  : 'bg-[var(--st-surface)] hover:bg-[var(--st-elev-hover)] border-[var(--st-border)] text-[var(--st-text)]'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              <span>
                {lang === 'bn' ? 'আসল দেখুন (চেপে ধরুন)' : 'Hold to See Original'}
              </span>
            </button>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] text-[var(--st-text-muted)] whitespace-nowrap">
                {lang === 'bn' ? 'কাটআউট যাচাই:' : 'Check edge:'}
              </span>
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'transparent', bn: 'স্বচ্ছ', en: 'PNG' },
                    { id: 'pure-white', bn: 'সাদা', en: 'White' },
                    { id: 'pure-black', bn: 'কালো', en: 'Black' },
                  ] as const
                ).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleQuickCanvasBgCheck(p.id)}
                    className={`h-6 px-2 rounded text-[9.5px] font-medium border cursor-pointer ${
                      doc.bgPresetId === p.id
                        ? 'bg-[#C8A355] border-[#C8A355] text-[#141619]'
                        : 'bg-[var(--st-surface)] border-[var(--st-border)] text-[var(--st-text-muted)]'
                    }`}
                  >
                    {lang === 'bn' ? p.bn : p.en}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              disabled={savingCutoutPng}
              onClick={() => void handleSaveTransparentPng(layer)}
              className="w-full h-8 rounded-lg bg-[var(--st-surface)] hover:bg-[var(--st-elev-hover)] border border-[#166241]/50 text-emerald-400 text-[10.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
            >
              {savingCutoutPng ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>
                {lang === 'bn'
                  ? 'স্বচ্ছ PNG গ্যালারিতে সেভ'
                  : 'Save Transparent PNG to Gallery'}
              </span>
            </button>
          </div>
        )}
      </div>
    );
  };

  const renderShapeColorControls = (layer: ShapeLayer) => {
    const fillHex = toSafeHexColor(layer.fillColor, '#166241');
    const strokeHex = toSafeHexColor(layer.strokeColor, '#C8A355');
    const isTransparentFill = layer.fillColor === 'transparent';

    return (
      <div className="p-2.5 rounded-xl bg-[var(--st-elev)] border border-[var(--st-border)] space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-[11.5px] font-semibold text-[var(--st-text)] flex items-center gap-1.5">
            <Palette className="w-3.5 h-3.5 text-[#C8A355]" />
            {lang === 'bn' ? 'শেপের রঙ ও স্টাইল' : 'Shape Color & Style'}
          </span>
          {!isTransparentFill && (
            <button
              type="button"
              onClick={() => updateLayer<ShapeLayer>(layer.id, { fillColor: 'transparent' }, true)}
              className="text-[10px] font-medium text-[var(--st-text-muted)] hover:text-[#C8A355] cursor-pointer"
            >
              {lang === 'bn' ? 'ভিতর স্বচ্ছ' : 'No Fill'}
            </button>
          )}
        </div>

        {/* Fill swatches */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[10px] text-[var(--st-text-muted)]">
            <span>{lang === 'bn' ? 'ভিতরের রঙ (Fill)' : 'Fill Color'}</span>
            <span className="font-mono uppercase">
              {isTransparentFill ? (lang === 'bn' ? 'স্বচ্ছ' : 'NONE') : fillHex}
            </span>
          </div>
          <div className="grid grid-cols-6 gap-1.5">
            {QUICK_COLOR_SWATCHES.map((sw) => {
              const active =
                !isTransparentFill && fillHex.toLowerCase() === sw.hex.toLowerCase();
              return (
                <button
                  key={sw.hex}
                  type="button"
                  title={sw.name}
                  onClick={() => updateLayer<ShapeLayer>(layer.id, { fillColor: sw.hex }, true)}
                  style={{ backgroundColor: sw.hex }}
                  className={`h-7 rounded-md border cursor-pointer transition-transform active:scale-95 ${
                    active
                      ? 'border-[#C8A355] ring-2 ring-[#C8A355]/75'
                      : 'border-white/25'
                  }`}
                />
              );
            })}
          </div>
        </div>

        {/* Custom Fill & Stroke Pickers */}
        <div className="grid grid-cols-2 gap-2">
          <label className="flex items-center justify-between bg-[var(--st-surface)] border border-[var(--st-border)] px-2.5 py-1.5 rounded-lg cursor-pointer">
            <span className="text-[10.5px] text-[var(--st-text-soft)]">
              {lang === 'bn' ? 'কাস্টম ফিল' : 'Fill Picker'}
            </span>
            <input
              type="color"
              value={fillHex}
              onChange={(e) =>
                updateLayer<ShapeLayer>(layer.id, { fillColor: e.target.value })
              }
              className="w-6 h-5 bg-transparent cursor-pointer border-0 p-0"
            />
          </label>
          <label className="flex items-center justify-between bg-[var(--st-surface)] border border-[var(--st-border)] px-2.5 py-1.5 rounded-lg cursor-pointer">
            <span className="text-[10.5px] text-[var(--st-text-soft)]">
              {lang === 'bn' ? 'বর্ডার রঙ' : 'Stroke'}
            </span>
            <input
              type="color"
              value={strokeHex}
              onChange={(e) =>
                updateLayer<ShapeLayer>(layer.id, {
                  strokeColor: e.target.value,
                  strokeWidth: layer.strokeWidth > 0 ? layer.strokeWidth : 2,
                })
              }
              className="w-6 h-5 bg-transparent cursor-pointer border-0 p-0"
            />
          </label>
        </div>

        {/* Quick Stroke swatches */}
        <div className="grid grid-cols-6 gap-1.5">
          {QUICK_COLOR_SWATCHES.slice(0, 6).map((sw) => {
            const active = strokeHex.toLowerCase() === sw.hex.toLowerCase();
            return (
              <button
                key={`st-${sw.hex}`}
                type="button"
                title={`Stroke ${sw.name}`}
                onClick={() =>
                  updateLayer<ShapeLayer>(
                    layer.id,
                    {
                      strokeColor: sw.hex,
                      strokeWidth: layer.strokeWidth > 0 ? layer.strokeWidth : 2,
                    },
                    true,
                  )
                }
                style={{ backgroundColor: sw.hex }}
                className={`h-5 rounded-md border cursor-pointer ${
                  active ? 'border-[#C8A355] ring-2 ring-[#C8A355]/75' : 'border-white/25'
                }`}
              />
            );
          })}
        </div>

        <StudioSlider
          label={lang === 'bn' ? 'বর্ডার পুরুত্ব' : 'Stroke Width'}
          value={layer.strokeWidth}
          min={0}
          max={20}
          suffix="px"
          onChange={(v) => updateLayer<ShapeLayer>(layer.id, { strokeWidth: v })}
        />
        <StudioSlider
          label={lang === 'bn' ? 'কর্নার রাউন্ড' : 'Corner Radius'}
          value={layer.cornerRadius}
          min={0}
          max={120}
          suffix="px"
          onChange={(v) => updateLayer<ShapeLayer>(layer.id, { cornerRadius: v })}
        />
        <button
          type="button"
          onClick={() =>
            updateLayer<ShapeLayer>(layer.id, { shadowEnabled: !layer.shadowEnabled }, true)
          }
          className={`w-full h-8 rounded-lg text-[10.5px] font-medium border cursor-pointer transition-colors ${
            layer.shadowEnabled
              ? 'bg-[#166241]/20 border-[#166241] text-emerald-400'
              : 'bg-[var(--st-surface)] border-[var(--st-border)] text-[var(--st-text-muted)]'
          }`}
        >
          {lang === 'bn'
            ? layer.shadowEnabled
              ? 'ড্রপ শ্যাডো চালু ✓'
              : 'ড্রপ শ্যাডো যোগ করুন'
            : layer.shadowEnabled
              ? 'Drop Shadow On ✓'
              : 'Add Drop Shadow'}
        </button>
      </div>
    );
  };

  const renderLogoColorControls = (layer: LogoLayer) => {
    const safeTintHex = toSafeHexColor(layer.tintColor, '#C8A355');
    return (
      <div className="p-2.5 rounded-xl bg-[var(--st-elev)] border border-[var(--st-border)] space-y-3">
        <div className="flex items-center justify-between">
          <span className="text-[11.5px] font-semibold text-[var(--st-text)] flex items-center gap-1.5">
            <Palette className="w-3.5 h-3.5 text-[#C8A355]" />
            {lang === 'bn' ? 'লোগোর রঙ (PNG/JPG)' : 'Logo Color (PNG/JPG)'}
          </span>
          {layer.tintColor && (
            <button
              type="button"
              onClick={() =>
                updateLayer<LogoLayer>(
                  layer.id,
                  { tintColor: null, tintGradientEnd: null },
                  true,
                )
              }
              className="text-[10px] font-medium text-[#C8A355] hover:underline cursor-pointer"
            >
              {lang === 'bn' ? 'অরিজিনাল' : 'Reset'}
            </button>
          )}
        </div>

        <div className="grid grid-cols-6 gap-1.5">
          <button
            type="button"
            onClick={() =>
              updateLayer<LogoLayer>(
                layer.id,
                { tintColor: null, tintGradientEnd: null },
                true,
              )
            }
            title={lang === 'bn' ? 'অরিজিনাল রঙ' : 'Original'}
            className={`h-7 rounded-md border flex items-center justify-center text-[9px] font-semibold cursor-pointer ${
              !layer.tintColor
                ? 'border-[#C8A355] ring-1 ring-[#C8A355] bg-[var(--st-surface)] text-[var(--st-text)]'
                : 'border-[var(--st-border)] bg-[var(--st-surface)] text-[var(--st-text-muted)]'
            }`}
          >
            {lang === 'bn' ? 'মূল' : 'Ori'}
          </button>
          {QUICK_COLOR_SWATCHES.slice(0, 11).map((sw) => {
            const active =
              layer.tintColor?.toLowerCase() === sw.hex.toLowerCase() &&
              !layer.tintGradientEnd;
            return (
              <button
                key={sw.hex}
                type="button"
                title={sw.name}
                onClick={() =>
                  updateLayer<LogoLayer>(
                    layer.id,
                    { tintColor: sw.hex, tintGradientEnd: null },
                    true,
                  )
                }
                style={{ backgroundColor: sw.hex }}
                className={`h-7 rounded-md border cursor-pointer transition-transform active:scale-95 ${
                  active
                    ? 'border-[#C8A355] ring-2 ring-[#C8A355]/70'
                    : 'border-white/25'
                }`}
              />
            );
          })}
        </div>

        <label className="flex items-center justify-between bg-[var(--st-surface)] border border-[var(--st-border)] px-2.5 py-1.5 rounded-lg cursor-pointer">
          <span className="text-[11px] text-[var(--st-text-soft)]">
            {lang === 'bn' ? 'কাস্টম রঙ বাছুন' : 'Custom Color'}
          </span>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-mono text-[var(--st-text-soft)]">
              {safeTintHex.toUpperCase()}
            </span>
            <input
              type="color"
              value={safeTintHex}
              onChange={(e) =>
                updateLayer<LogoLayer>(layer.id, {
                  tintColor: e.target.value,
                  tintGradientEnd: null,
                })
              }
              className="w-6 h-5 bg-transparent cursor-pointer border-0 p-0"
            />
          </div>
        </label>

        <div className="space-y-1.5">
          <span className="text-[10.5px] font-medium text-[var(--st-text-muted)]">
            {lang === 'bn' ? 'মেটালিক ফয়েল গ্রেডিয়েন্ট' : 'Metallic Foil Gradients'}
          </span>
          <div className="grid grid-cols-2 gap-1.5">
            {[
              { id: 'gold', label: lang === 'bn' ? 'গোল্ড ফয়েল' : 'Gold Foil', start: '#9F7428', end: '#F6E29B' },
              { id: 'rose', label: lang === 'bn' ? 'রোজ গোল্ড' : 'Rose Gold', start: '#A55E58', end: '#F5D0C5' },
              { id: 'silver', label: lang === 'bn' ? 'সিলভার ফয়েল' : 'Silver Foil', start: '#64748B', end: '#F1F5F9' },
              { id: 'emerald', label: lang === 'bn' ? 'এমেরাল্ড গোল্ড' : 'Emerald Gold', start: '#0D4A31', end: '#D4B166' },
            ].map((g) => {
              const active =
                layer.tintColor === g.start && layer.tintGradientEnd === g.end;
              return (
                <button
                  key={g.id}
                  type="button"
                  onClick={() =>
                    updateLayer<LogoLayer>(
                      layer.id,
                      { tintColor: g.start, tintGradientEnd: g.end },
                      true,
                    )
                  }
                  style={{
                    backgroundImage: `linear-gradient(135deg, ${g.start} 0%, ${g.end} 55%, ${g.start} 100%)`,
                  }}
                  className={`h-8 rounded-lg text-[10.5px] font-semibold border cursor-pointer shadow-sm ${
                    g.id === 'emerald' ? 'text-white' : 'text-[#141619]'
                  } ${
                    active ? 'border-white ring-2 ring-[#C8A355]' : 'border-white/20'
                  }`}
                >
                  {g.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="space-y-2 pt-2 border-t border-[var(--st-border)]">
          <button
            type="button"
            onClick={() =>
              updateLayer<LogoLayer>(
                layer.id,
                {
                  shadowEnabled: !layer.shadowEnabled,
                  shadowColor: layer.shadowColor || 'rgba(0,0,0,0.45)',
                  shadowBlur: layer.shadowBlur ?? 10,
                },
                true,
              )
            }
            className={`w-full h-8 px-2.5 rounded-lg text-[11px] font-medium border cursor-pointer transition-colors ${
              layer.shadowEnabled
                ? 'bg-[#166241]/20 border-[#166241] text-emerald-400'
                : 'bg-[var(--st-surface)] border-[var(--st-border)] text-[var(--st-text-muted)]'
            }`}
          >
            {lang === 'bn'
              ? layer.shadowEnabled
                ? 'ড্রপ শ্যাডো চালু ✓'
                : 'ড্রপ শ্যাডো যোগ করুন'
              : layer.shadowEnabled
                ? 'Drop Shadow On ✓'
                : 'Add Drop Shadow'}
          </button>
          {layer.shadowEnabled && (
            <StudioSlider
              label={lang === 'bn' ? 'শ্যাডো সফটনেস' : 'Shadow Blur'}
              value={layer.shadowBlur ?? 10}
              min={0}
              max={30}
              suffix="px"
              onChange={(v) => updateLayer<LogoLayer>(layer.id, { shadowBlur: v })}
            />
          )}
        </div>

        <div className="space-y-1.5 pt-2 border-t border-[var(--st-border)]">
          <span className="text-[10.5px] font-medium text-[var(--st-text-muted)]">
            {lang === 'bn' ? 'লোগো বদলান' : 'Swap Logo'}
          </span>
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() =>
                updateLayer<LogoLayer>(
                  layer.id,
                  { variant: 'dark', src: '/assets/catalog/sheveils-logo-dark.png' },
                  true,
                )
              }
              className="h-8 rounded-lg bg-[#F8F4EA] text-[#141619] border border-white/15 text-[10px] font-semibold cursor-pointer"
            >
              {lang === 'bn' ? 'ডার্ক' : 'Dark'}
            </button>
            <button
              type="button"
              onClick={() =>
                updateLayer<LogoLayer>(
                  layer.id,
                  { variant: 'light', src: '/assets/catalog/sheveils-logo-light.png' },
                  true,
                )
              }
              className="h-8 rounded-lg bg-[#0D3F2A] text-white border border-white/15 text-[10px] font-semibold cursor-pointer"
            >
              {lang === 'bn' ? 'লাইট' : 'Light'}
            </button>
            <button
              type="button"
              onClick={() => customLogoInputRef.current?.click()}
              className="h-8 rounded-lg bg-[var(--st-surface)] text-[var(--st-text)] border border-[var(--st-border)] text-[10px] font-medium flex items-center justify-center gap-1 cursor-pointer"
            >
              <Upload className="w-3 h-3" />
              <span>PNG</span>
            </button>
          </div>
        </div>
      </div>
    );
  };

  const handleCustomLogoFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const layer = createDefaultLogoLayer('custom', {
        name: 'Custom Logo',
        src: dataUrl,
        x: 0.5,
        y: 0.14,
        widthFrac: 0.28,
      });
      pushHistory();
      setDoc((prev) => ({ ...prev, layers: [...prev.layers, layer] }));
      setSelectedId(layer.id);
      setActiveTab('position');
      triggerHaptic('success');
    } catch {
      showToast(lang === 'bn' ? 'লোগো লোড হয়নি' : 'Failed to load logo', { variant: 'error' });
    }
  };

  const handleUploadBgImageFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const dataUrl = await readFileAsDataUrl(file);
      pushHistory();
      setDoc((prev) => ({
        ...prev,
        bgMode: 'image',
        bgImageSrc: dataUrl,
        bgImageFit: prev.bgImageFit || 'cover',
        bgImageZoom: 1,
        bgImagePanX: 0,
        bgImagePanY: 0,
      }));
      setActiveTab('background');
      triggerHaptic('success');
      showToast(lang === 'bn' ? 'ব্যাকগ্রাউন্ড ছবি যুক্ত হয়েছে' : 'Background image set');
    } catch {
      showToast(lang === 'bn' ? 'ব্যাকগ্রাউন্ড ছবি লোড হয়নি' : 'Failed to load background', {
        variant: 'error',
      });
    }
  };

  const handleUpdateDocBg = (patch: Partial<StudioDocument>, recordHistory = false) => {
    if (recordHistory) pushHistory();
    setDoc((prev) => ({ ...prev, ...patch }));
  };

  const handleUploadCustomFont = async (file: File | undefined) => {
    if (!file) return;
    setUploadingFont(true);
    try {
      const added = await addCustomStudioFont(file);
      const updatedList = [...customFonts, added];
      setRegisteredCustomFonts(updatedList);
      setCustomFonts(updatedList);
      setFontsVersion((v) => v + 1);
      if (selectedLayer?.type === 'text') {
        updateLayer<TextLayer>(selectedLayer.id, { fontId: added.id }, true);
      }
      triggerHaptic('success');
      showToast(lang === 'bn' ? `ফন্ট "${added.label}" যোগ হয়েছে` : `Font "${added.label}" added`);
    } catch (err) {
      showToast((err as Error).message || (lang === 'bn' ? 'ফন্ট লোড হয়নি' : 'Invalid font file'), {
        variant: 'error',
      });
    } finally {
      setUploadingFont(false);
    }
  };

  const handleDeleteCustomFont = async (id: string) => {
    await removeCustomStudioFont(id);
    const updatedList = customFonts.filter((f) => f.id !== id);
    setRegisteredCustomFonts(updatedList);
    setCustomFonts(updatedList);
    setFontsVersion((v) => v + 1);
    showToast(lang === 'bn' ? 'ফন্ট মুছে ফেলা হয়েছে' : 'Font removed');
  };

  const isDarkBg = useMemo(
    () =>
      doc.bgPresetId.includes('obsidian') ||
      doc.bgPresetId.includes('emerald') ||
      doc.bgPresetId.includes('maroon') ||
      doc.bgPresetId.includes('navy') ||
      doc.bgPresetId === 'charcoal-matte',
    [doc.bgPresetId],
  );

  const handleAddText = (presetPatch?: Partial<TextLayer>) => {
    const layer = createDefaultTextLayer({
      text: lang === 'bn' ? 'নতুন লেখা লিখুন' : 'Double tap to edit',
      color: isDarkBg ? '#F3F1EC' : '#0D3F2A',
      ...presetPatch,
    });
    pushHistory();
    setDoc((prev) => ({ ...prev, layers: [...prev.layers, layer] }));
    setSelectedId(layer.id);
    setActiveTab('text');
    setMobileInspectorCollapsed(false);
    triggerHaptic('light');
  };

  const handleAddBadge = (variant: PriceBadgeVariant = 'emerald-pill') => {
    const layer = createDefaultBadgeLayer({
      variant,
      price: (launchRef.current?.initialPrice || '350').replace(/[^\d.]/g, '') || '350',
      label: variant === 'starburst' ? 'SAVE 20%' : variant === 'luxury-gold' ? 'BEST SELLER' : '',
    });
    pushHistory();
    setDoc((prev) => ({ ...prev, layers: [...prev.layers, layer] }));
    setSelectedId(layer.id);
    setActiveTab('badge');
    setMobileInspectorCollapsed(false);
    triggerHaptic('light');
  };

  const handleAddShape = (shape: StudioShapeKind) => {
    const layer = createDefaultShapeLayer(shape, {
      name: SHAPE_OPTIONS.find((s) => s.id === shape)?.en || shape,
      widthFrac:
        shape === 'arch' ? 0.56 : shape === 'dashed-frame' ? 0.72 : shape === 'quote-mark' ? 0.16 : 0.42,
      heightFrac:
        shape === 'line'
          ? 0.006
          : shape === 'arch'
            ? 0.5
            : shape === 'dashed-frame'
              ? 0.5
              : shape === 'circle'
                ? 0.34
                : shape === 'quote-mark'
                  ? 0.12
                  : 0.14,
      fillColor:
        shape === 'dashed-frame'
          ? 'transparent'
          : shape === 'line'
            ? '#C8A355'
            : shape === 'quote-mark'
              ? '#E5D3AC'
              : '#166241',
      strokeColor: '#C8A355',
      strokeWidth: shape === 'dashed-frame' ? 3 : shape === 'line' ? 0 : 2,
    });
    pushHistory();
    setDoc((prev) => ({ ...prev, layers: [...prev.layers, layer] }));
    setSelectedId(layer.id);
    setActiveTab('position');
    triggerHaptic('light');
  };

  const handleAddLogo = (variant: 'dark' | 'light') => {
    const layer = createDefaultLogoLayer(variant);
    pushHistory();
    setDoc((prev) => ({ ...prev, layers: [...prev.layers, layer] }));
    setSelectedId(layer.id);
    setActiveTab('position');
    triggerHaptic('light');
  };

  const handleAddSticker = (kind: StickerKind) => {
    const layer = createDefaultStickerLayer(kind, {
      x: 0.72 + (Math.random() - 0.5) * 0.08,
      y: 0.28 + (Math.random() - 0.5) * 0.08,
    });
    pushHistory();
    setDoc((prev) => ({ ...prev, layers: [...prev.layers, layer] }));
    setSelectedId(layer.id);
    setActiveTab('stickers');
    triggerHaptic('light');
  };

  const handleDuplicateSelected = useCallback(() => {
    if (!selectedLayer) return;
    const copy: StudioLayer = {
      ...selectedLayer,
      id: `${selectedLayer.type}-${Date.now().toString(36)}`,
      name: `${selectedLayer.name} Copy`,
      x: Math.min(0.95, selectedLayer.x + 0.04),
      y: Math.min(0.95, selectedLayer.y + 0.04),
    };
    pushHistory();
    setDoc((prev) => ({ ...prev, layers: [...prev.layers, copy] }));
    setSelectedId(copy.id);
    triggerHaptic('light');
  }, [pushHistory, selectedLayer]);

  const handleDeleteLayer = useCallback(
    (id: string) => {
      pushHistory();
      setDoc((prev) => ({ ...prev, layers: prev.layers.filter((l) => l.id !== id) }));
      if (selectedId === id) setSelectedId(null);
      if (liveMaskLayerIdRef.current === id) {
        liveMaskCanvasRef.current = null;
        liveMaskLayerIdRef.current = null;
      }
      triggerHaptic('light');
    },
    [pushHistory, selectedId],
  );

  const handleMoveLayerOrder = (id: string, dir: 'up' | 'down' | 'front' | 'back') => {
    pushHistory();
    setDoc((prev) => {
      const idx = prev.layers.findIndex((l) => l.id === id);
      if (idx < 0) return prev;
      const next = [...prev.layers];
      const [item] = next.splice(idx, 1);
      if (dir === 'front') next.push(item);
      else if (dir === 'back') next.unshift(item);
      else {
        const target = dir === 'up' ? Math.min(next.length, idx + 1) : Math.max(0, idx - 1);
        next.splice(target, 0, item);
      }
      return { ...prev, layers: next };
    });
  };

  const handleNudge = useCallback(
    (dxPx: number, dyPx: number) => {
      if (isMagnifierMode) {
        setMagnifier((prev) => ({
          ...prev,
          x: Math.max(0.03, Math.min(0.97, prev.x + dxPx / format.width)),
          y: Math.max(0.03, Math.min(0.97, prev.y + dyPx / format.height)),
        }));
        return;
      }
      if (!selectedLayer || selectedLayer.locked) return;
      pushHistory();
      updateLayer(selectedLayer.id, {
        x: Math.max(0, Math.min(1, selectedLayer.x + dxPx / format.width)),
        y: Math.max(0, Math.min(1, selectedLayer.y + dyPx / format.height)),
      });
    },
    [format.height, format.width, isMagnifierMode, pushHistory, selectedLayer, updateLayer],
  );

  const handleAlign = (pos: 'left' | 'cx' | 'right' | 'top' | 'cy' | 'bottom') => {
    if (!selectedLayer || selectedLayer.locked) return;
    pushHistory();
    if (pos === 'left') updateLayer(selectedLayer.id, { x: 0.18 });
    else if (pos === 'cx') updateLayer(selectedLayer.id, { x: 0.5 });
    else if (pos === 'right') updateLayer(selectedLayer.id, { x: 0.82 });
    else if (pos === 'top') updateLayer(selectedLayer.id, { y: 0.14 });
    else if (pos === 'cy') updateLayer(selectedLayer.id, { y: 0.5 });
    else if (pos === 'bottom') updateLayer(selectedLayer.id, { y: 0.88 });
  };

  // Desktop keyboard shortcuts (Undo/Redo, Duplicate, Delete, Arrow nudge, Escape)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (
        showExportModal ||
        showFormatModal ||
        showDraftsModal ||
        galleryOpen ||
        croppingLayerId ||
        quickEditTextId
      ) {
        if (e.key === 'Escape') {
          setShowExportModal(false);
          setShowFormatModal(false);
          setShowDraftsModal(false);
          setGalleryOpen(false);
          setCroppingLayerId(null);
          setQuickEditTextId(null);
        }
        return;
      }

      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (mod && e.key.toLowerCase() === 'd' && selectedLayer) {
        e.preventDefault();
        handleDuplicateSelected();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedLayer && !selectedLayer.locked) {
        e.preventDefault();
        handleDeleteLayer(selectedLayer.id);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        handleNudge(0, e.shiftKey ? -15 : -nudgeStepPx);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        handleNudge(0, e.shiftKey ? 15 : nudgeStepPx);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleNudge(e.shiftKey ? -15 : -nudgeStepPx, 0);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleNudge(e.shiftKey ? 15 : nudgeStepPx, 0);
      } else if (e.key === 'Escape') {
        setSelectedId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    croppingLayerId,
    galleryOpen,
    handleDeleteLayer,
    handleDuplicateSelected,
    handleNudge,
    handleRedo,
    handleUndo,
    nudgeStepPx,
    quickEditTextId,
    selectedLayer,
    showDraftsModal,
    showExportModal,
    showFormatModal,
  ]);

  const applyTemplate = (tpl: StudioTemplateMeta, mode: 'full' | 'style' = templateApplyMode) => {
    pushHistory();
    const built = tpl.build({
      productSrc: activeUserPhotoSrc,
      productTitle: launchRef.current?.initialTitle,
      productPrice: launchRef.current?.initialPrice,
      companyPhone,
    });
    liveMaskCanvasRef.current = null;
    liveMaskLayerIdRef.current = null;

    if (mode === 'style') {
      setDoc((prev) => ({
        ...prev,
        formatId: built.formatId,
        bgPresetId: built.bgPresetId,
        bgMode: built.bgMode,
        customBgColor: built.customBgColor,
        bgImageSrc: null,
        bgGlowIntensity: undefined,
        bgVignette: undefined,
        bgPattern: 'none',
        frameStyle: built.frameStyle,
      }));
      showToast(lang === 'bn' ? 'ব্যাকগ্রাউন্ড ও ফ্রেম বদলানো হয়েছে' : 'Style applied');
    } else {
      setDoc(built);
      const firstImg = built.layers.find((l) => l.type === 'image');
      setSelectedId(firstImg?.id || built.layers[0]?.id || null);
      if (tpl.defaultMagnifier) {
        setMagnifier({
          ...DEFAULT_MAGNIFIER_STATE,
          ...tpl.defaultMagnifier,
          enabled: true,
        });
      } else {
        setMagnifier((prev) => ({ ...prev, enabled: false }));
      }
      showToast(lang === 'bn' ? `"${tpl.labelBn}" প্রয়োগ হয়েছে` : `Applied ${tpl.labelEn}`);
    }
    setGalleryOpen(false);
    triggerHaptic('success');
  };

  const handleSaveDraft = async () => {
    if (savingDraft) return;
    setSavingDraft(true);
    try {
      const thumbCanvas = document.createElement('canvas');
      const maxE = 320;
      const ratio = format.width / format.height;
      const tw = format.width >= format.height ? maxE : Math.round(maxE * ratio);
      const th = format.height > format.width ? maxE : Math.round(maxE / ratio);
      renderStudioDocument({
        canvas: thumbCanvas,
        doc,
        width: Math.max(80, tw),
        height: Math.max(80, th),
        isExport: true,
        magnifier,
      });
      const draft: StudioDraft = {
        id: draftId,
        title: projectTitle.trim() || (lang === 'bn' ? 'নতুন ডিজাইন' : 'Untitled Design'),
        updatedAt: Date.now(),
        formatId: doc.formatId,
        thumbnailDataUrl: makeDraftThumbnail(thumbCanvas),
        doc: cloneDoc(doc),
        magnifier: { ...magnifier },
      };
      await saveStudioDraft(draft);
      triggerHaptic('success');
      showToast(lang === 'bn' ? 'ডিজাইন ড্রাফট হিসেবে সেভ হয়েছে' : 'Draft saved');
    } catch {
      showToast(lang === 'bn' ? 'সেভ করা যায়নি' : 'Could not save draft', { variant: 'error' });
    } finally {
      setSavingDraft(false);
    }
  };

  const handleLoadDraft = (draft: StudioDraft) => {
    pushHistory();
    clearStudioCaches();
    liveMaskCanvasRef.current = null;
    liveMaskLayerIdRef.current = null;
    setDraftId(draft.id);
    setProjectTitle(draft.title);
    setDoc(cloneDoc(draft.doc));
    setMagnifier({ ...draft.magnifier });
    setSelectedId(draft.doc.layers[0]?.id || null);
    showToast(lang === 'bn' ? `"${draft.title}" লোড হয়েছে` : `Loaded "${draft.title}"`);
  };

  const handleResetBlank = (
    bgPreset: 'pure-white' | 'pure-black' | 'cream-luxury' | 'transparent' = 'pure-white',
  ) => {
    pushHistory();
    liveMaskCanvasRef.current = null;
    liveMaskLayerIdRef.current = null;
    setDoc(createBlankDocument(doc.formatId, bgPreset));
    setSelectedId(null);
    setEraserBrushArmed(false);
    setMagnifier((prev) => ({ ...prev, enabled: false }));
    setDraftId(`draft-${Date.now().toString(36)}`);
    setShowResetMenu(false);
    clearStudioCaches();
    triggerHaptic('light');
    showToast(lang === 'bn' ? 'নতুন ক্যানভাস প্রস্তুত' : 'Canvas cleared');
  };

  const handleRemovePhotosOnly = () => {
    pushHistory();
    liveMaskCanvasRef.current = null;
    liveMaskLayerIdRef.current = null;
    setDoc((prev) => ({
      ...prev,
      layers: prev.layers.filter((l) => l.type !== 'image'),
    }));
    setSelectedId(null);
    setShowResetMenu(false);
    showToast(lang === 'bn' ? 'সব ছবি সরানো হয়েছে' : 'All photos removed');
  };

  const handleStartBrandCanvas = () => {
    pushHistory();
    const fresh = createBlankDocument(doc.formatId, 'cream-luxury');
    fresh.frameStyle = 'corner-flourish';
    fresh.layers = [
      createDefaultLogoLayer('dark', { x: 0.5, y: 0.14, widthFrac: 0.34 }),
      createDefaultTextLayer({
        name: 'Title',
        text: 'SheVeils Collection',
        fontId: 'playfair',
        fontSizeFrac: 0.056,
        color: '#0D3F2A',
        x: 0.5,
        y: 0.5,
      }),
      createDefaultTextLayer({
        name: 'Phone',
        text: companyPhone,
        fontId: 'jakarta',
        fontSizeFrac: 0.025,
        color: '#7A561E',
        x: 0.5,
        y: 0.88,
      }),
    ];
    setDoc(fresh);
    setSelectedId(fresh.layers[1].id);
    setShowResetMenu(false);
    triggerHaptic('success');
  };

  const handleInsertProduct = (item: StudioProductSelection) => {
    const numericPrice = String(item.price || '0').replace(/[^\d.]/g, '') || '0';
    pushHistory();
    clearStudioCaches();

    if (item.mode === 'photo-only') {
      if (!item.imageUrl) {
        showToast(lang === 'bn' ? 'এই প্রোডাক্টে কোনো ছবি নেই' : 'No image found for this product');
        return;
      }
      const imgLayer = createDefaultImageLayer(item.imageUrl, {
        name: item.name.slice(0, 18),
        x: 0.5,
        y: 0.5,
        widthFrac: 0.72,
      });
      setDoc((prev) => ({ ...prev, layers: [...prev.layers, imgLayer] }));
      setSelectedId(imgLayer.id);
      setProjectTitle(item.name);
      setPixTab('objects');
      setActiveTab('image');
      setProductPickerOpen(false);
      triggerHaptic('success');
      showToast(lang === 'bn' ? 'প্রোডাক্টের ছবি যোগ হয়েছে' : 'Product photo added');
      return;
    }

    if (item.mode === 'price-only') {
      const badgeLayer = createDefaultBadgeLayer({
        name: item.name.slice(0, 16),
        variant: 'emerald-pill',
        price: numericPrice,
        label: item.name.length <= 16 ? item.name.toUpperCase() : '',
        x: 0.76,
        y: 0.78,
      });
      setDoc((prev) => ({ ...prev, layers: [...prev.layers, badgeLayer] }));
      setSelectedId(badgeLayer.id);
      setPixTab('objects');
      setActiveTab('badge');
      setProductPickerOpen(false);
      triggerHaptic('success');
      showToast(lang === 'bn' ? 'প্রাইস ট্যাগ যোগ হয়েছে' : 'Price tag added');
      return;
    }

    // Full clean editable Product Card (PixelLab-style, airy studio layout)
    const fresh = createBlankDocument('ig_post', 'pure-white');
    fresh.frameStyle = 'gold-double';
    const cardLayers: StudioLayer[] = [
      createDefaultLogoLayer('dark', { x: 0.5, y: 0.085, widthFrac: 0.25 }),
    ];

    if (item.imageUrl) {
      cardLayers.push(
        createDefaultImageLayer(item.imageUrl, {
          name: item.name.slice(0, 18),
          x: 0.5,
          y: 0.43,
          widthFrac: 0.62,
          maskShape: 'rounded',
          borderWidth: 2,
          borderColor: '#E8DEC8',
        }),
      );
    }

    const titleLayer = createDefaultTextLayer({
      name: 'Product Name',
      text: item.name,
      fontId: 'playfair',
      fontSizeFrac: item.name.length > 26 ? 0.038 : 0.046,
      color: '#0D3F2A',
      bold: true,
      x: 0.5,
      y: item.imageUrl ? 0.755 : 0.44,
      maxWidthFrac: 0.82,
    });
    cardLayers.push(titleLayer);

    const metaParts: string[] = [];
    if (item.sizes) metaParts.push(`Sizes: ${item.sizes}`);
    if (item.variants && item.variants.length > 0) metaParts.push(item.variants.slice(0, 4).join(' · '));
    else if (item.details) metaParts.push(item.details);
    if (metaParts.length > 0) {
      cardLayers.push(
        createDefaultTextLayer({
          name: 'Details',
          text: metaParts.join('  |  '),
          fontId: 'jakarta',
          fontSizeFrac: 0.022,
          color: '#5A615E',
          x: 0.5,
          y: item.imageUrl ? 0.815 : 0.53,
          maxWidthFrac: 0.84,
        }),
      );
    }

    const priceBadge = createDefaultBadgeLayer({
      name: 'Price Tag',
      variant: 'luxury-gold',
      price: numericPrice,
      label: '',
      x: item.imageUrl ? 0.77 : 0.5,
      y: item.imageUrl ? 0.64 : 0.65,
      scale: 0.96,
    });
    cardLayers.push(priceBadge);

    cardLayers.push(
      createDefaultTextLayer({
        name: 'Phone',
        text: `${settings?.company?.name || 'SheVeils'} · ${companyPhone}`,
        fontId: 'jakarta',
        fontSizeFrac: 0.021,
        color: '#7A561E',
        x: 0.5,
        y: 0.915,
      }),
    );

    fresh.layers = cardLayers;
    setDoc(fresh);
    setProjectTitle(item.name);
    setSelectedId(priceBadge.id);
    setEraserBrushArmed(false);
    setPixTab('objects');
    setSheetOpen(false);
    setProductPickerOpen(false);
    triggerHaptic('success');
    showToast(
      lang === 'bn'
        ? 'প্রোডাক্ট কার্ড তৈরি হয়েছে — যেকোনো অংশ ট্যাপ করে এডিট করুন'
        : 'Product card created — tap any layer to edit',
    );
  };

  const handleExportAction = async (opts: {
    dataUrl: string;
    mime: string;
    filename: string;
    mode: 'download' | 'share';
    width: number;
    height: number;
  }) => {
    const res = await saveOrShareDataUrl({
      dataUrl: opts.dataUrl,
      fileName: opts.filename,
      mimeType: opts.mime,
      shareTitle: projectTitle || 'SheVeils Studio',
      preferShare: opts.mode === 'share',
    });
    triggerHaptic('success');
    showToast(
      res === 'shared'
        ? lang === 'bn'
          ? 'শেয়ারের জন্য প্রস্তুত'
          : 'Ready to share'
        : lang === 'bn'
          ? `${opts.width}×${opts.height} সেভ হয়েছে`
          : `Saved ${opts.width}×${opts.height}`,
    );
  };

  const handleSaveToCatalog = async () => {
    const cb = onSaveToProductRef.current;
    if (!cb || savingProduct) return;
    setSavingProduct(true);
    try {
      const off = document.createElement('canvas');
      renderStudioDocument({
        canvas: off,
        doc,
        width: format.width,
        height: format.height,
        isExport: true,
        magnifier,
      });
      const dataUrl = off.toDataURL('image/png');
      const res = await fetch(dataUrl);
      const blob = await res.blob();
      const file = new File([blob], `SheVeils-${format.id}.png`, { type: 'image/png' });
      await cb(file);
      triggerHaptic('success');
      showToast(lang === 'bn' ? 'প্রোডাক্টের ছবি আপডেট হয়েছে' : 'Product photo updated');
    } catch (err) {
      showToast((err as Error).message || 'Save failed', { variant: 'error' });
    } finally {
      setSavingProduct(false);
    }
  };

  // AI metadata cleaner (Lossless binary strip + Deep pixel re-encode)
  const handleAiFilePick = async (file: File | undefined, modeOverride?: StripMode) => {
    if (!file) return;
    const mode = modeOverride ?? aiMode;
    setAiFile(file);
    setAiError(null);
    setAiResult(null);
    setAiBusy(true);
    try {
      const prev = await readFileAsDataUrl(file);
      setAiPreviewUrl(prev);
      const result =
        mode === 'deep'
          ? await stripAiMetadataDeep(file)
          : await stripAiMetadataLossless(file);
      setAiResult(result);
      triggerHaptic('success');
    } catch (err) {
      setAiError((err as Error).message || (lang === 'bn' ? 'ফাইল পড়া যায়নি' : 'Unsupported file'));
    } finally {
      setAiBusy(false);
    }
  };

  const handleAiModeSwitch = (nextMode: StripMode) => {
    if (nextMode === aiMode) return;
    setAiMode(nextMode);
    if (aiFile) {
      void handleAiFilePick(aiFile, nextMode);
    }
  };

  const handleClearAiCleaner = () => {
    setAiFile(null);
    setAiPreviewUrl(null);
    setAiResult(null);
    setAiError(null);
  };

  const handleDownloadAiClean = async () => {
    if (!aiResult) return;
    try {
      const url = await blobToDataUrl(aiResult.cleanBlob);
      const ext = aiResult.format === 'jpeg' ? 'jpg' : aiResult.format;
      const cleanName = sanitizeCleanFilename(aiFile?.name, ext);
      const res = await saveOrShareDataUrl({
        dataUrl: url,
        fileName: cleanName,
        mimeType: aiResult.mimeType,
        shareTitle: 'Clean Image',
        preferShare: false,
      });
      triggerHaptic('success');
      showToast(
        res === 'shared'
          ? lang === 'bn'
            ? 'ক্লিন ছবি শেয়ারের জন্য প্রস্তুত'
            : 'Clean image ready'
          : aiResult.mode === 'deep'
            ? lang === 'bn'
              ? 'ডীপ ক্লিন ছবি সেভ হয়েছে'
              : 'Deep cleaned image saved'
            : lang === 'bn'
              ? 'লসলেস ক্লিন ছবি সেভ হয়েছে'
              : 'Clean image saved',
      );
    } catch (err) {
      showToast((err as Error).message || 'Download failed', { variant: 'error' });
    }
  };

  const handleUseAiCleanInStudio = async () => {
    if (!aiResult) return;
    const url = await blobToDataUrl(aiResult.cleanBlob);
    await addImageFromSrc(url, 'Clean Photo');
  };

  const tabs: Array<{
    id: StudioTab;
    labelBn: string;
    labelEn: string;
    Icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'templates', labelBn: 'টেমপ্লেট', labelEn: 'Templates', Icon: LayoutTemplate },
    { id: 'background', labelBn: 'ব্যাকগ্রাউন্ড', labelEn: 'BG', Icon: Palette },
    { id: 'image', labelBn: 'ছবি', labelEn: 'Photo', Icon: SlidersHorizontal },
    { id: 'text', labelBn: 'টেক্সট', labelEn: 'Text', Icon: Type },
    { id: 'stickers', labelBn: 'স্টিকার', labelEn: 'Stickers', Icon: Sparkles },
    { id: 'badge', labelBn: 'প্রাইস', labelEn: 'Price', Icon: Tag },
    { id: 'add', labelBn: 'এলিমেন্ট', labelEn: 'Elements', Icon: Shapes },
    { id: 'eraser', labelBn: 'BG / ইরেজার', labelEn: 'BG / Eraser', Icon: Eraser },
    { id: 'magnifier', labelBn: 'লুপ', labelEn: 'Loupe', Icon: Search },
    { id: 'position', labelBn: 'অ্যালাইন', labelEn: 'Arrange', Icon: Move },
    { id: 'layers', labelBn: 'লেয়ার', labelEn: 'Layers', Icon: Layers },
    { id: 'ai-clean', labelBn: 'ক্লিনার', labelEn: 'AI Clean', Icon: ShieldCheck },
  ];

  const openSheetTool = (tool: StudioTab) => {
    setEraserBrushArmed(false);
    setActiveTab(tool);
    if (tool === 'magnifier' && !magnifier.enabled) {
      setMagnifier((prev) => ({ ...prev, enabled: true }));
    }
    setSheetOpen(true);
    setMobileInspectorCollapsed(false);
    triggerHaptic('light');
  };

  const handleCycleZoom = () => {
    setViewZoom((z) => {
      if (z < 1.2) return 1.25;
      if (z < 1.55) return 1.6;
      return 1;
    });
    triggerHaptic('light');
  };

  return (
    <div
      data-studio-theme={studioTheme}
      className="studio-root fixed inset-0 z-50 bg-[var(--st-canvas)] text-[var(--st-text)] flex flex-col overflow-hidden select-none"
      onClick={() => {
        setShowResetMenu(false);
        setShowAddMenu(false);
      }}
    >
      {/* Hidden File Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          void handleAddPhotoFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <input
        ref={replaceImgInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          void handleReplacePhotoFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <input
        ref={customLogoInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          void handleCustomLogoFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <input
        ref={fontInputRef}
        type="file"
        accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2"
        className="hidden"
        onChange={(e) => {
          void handleUploadCustomFont(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <input
        ref={bgImageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          void handleUploadBgImageFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <input
        ref={aiInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          void handleAiFilePick(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {/* ==================== PIXELLAB 2-ROW COMPACT TOP BAR ==================== */}
      <header
        className="shrink-0 bg-[#2D70E8] text-white shadow-md z-30 select-none"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Row 1: + Add · Save · Export · Theme · More (⋮) */}
        <div className="h-10 px-2 sm:px-3 flex items-center justify-between gap-1 border-b border-white/10">
          <button
            type="button"
            onClick={() => navigate(returnTo)}
            aria-label={lang === 'bn' ? 'ফিরে যান' : 'Back'}
            className="w-9 h-9 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowAddMenu((v) => !v);
                setShowResetMenu(false);
              }}
              aria-label="Add item"
              title={lang === 'bn' ? 'নতুন যোগ করুন' : 'Add Element'}
              className={`w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${
                showAddMenu ? 'bg-white/25' : 'hover:bg-white/15'
              }`}
            >
              <Plus className="w-5 h-5" />
            </button>

            {showAddMenu && (
              <div className="absolute left-1/2 -translate-x-1/2 top-10 w-52 rounded-xl bg-[var(--st-surface)] text-[var(--st-text)] border border-[var(--st-border-strong)] shadow-2xl p-1.5 z-50 text-xs space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    handleAddText();
                    setPixTab('text');
                    setShowAddMenu(false);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-[var(--st-elev-hover)] flex items-center gap-2.5 text-left cursor-pointer"
                >
                  <Type className="w-4 h-4 text-[#2D70E8]" />
                  <span>{lang === 'bn' ? 'নতুন টেক্সট' : 'Text'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setProductPickerOpen(true);
                    setShowAddMenu(false);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-[var(--st-elev-hover)] flex items-center gap-2.5 text-left cursor-pointer"
                >
                  <ShoppingBag className="w-4 h-4 text-[#166241]" />
                  <span>{lang === 'bn' ? 'প্রোডাক্ট কার্ড / টেমপ্লেট' : 'Product Card'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleAddBadge('emerald-pill');
                    setPixTab('objects');
                    setShowAddMenu(false);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-[var(--st-elev-hover)] flex items-center gap-2.5 text-left cursor-pointer"
                >
                  <Tag className="w-4 h-4 text-emerald-500" />
                  <span>{lang === 'bn' ? 'প্রাইস ট্যাগ' : 'Price Tag'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    fileInputRef.current?.click();
                    setShowAddMenu(false);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-[var(--st-elev-hover)] flex items-center gap-2.5 text-left cursor-pointer"
                >
                  <ImagePlus className="w-4 h-4 text-amber-500" />
                  <span>{lang === 'bn' ? 'গ্যালারি থেকে ছবি' : 'From Gallery'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPixTab('objects');
                    openSheetTool('stickers');
                    setShowAddMenu(false);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-[var(--st-elev-hover)] flex items-center gap-2.5 text-left cursor-pointer"
                >
                  <Sparkles className="w-4 h-4 text-[#C8A355]" />
                  <span>{lang === 'bn' ? 'স্টিকার ও সিল' : 'Stickers'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPixTab('objects');
                    openSheetTool('add');
                    setShowAddMenu(false);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-[var(--st-elev-hover)] flex items-center gap-2.5 text-left cursor-pointer"
                >
                  <Shapes className="w-4 h-4 text-sky-500" />
                  <span>{lang === 'bn' ? 'শেপ ও লোগো' : 'Shapes & Logo'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    bgImageInputRef.current?.click();
                    setShowAddMenu(false);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-[var(--st-elev-hover)] flex items-center gap-2.5 text-left cursor-pointer"
                >
                  <Palette className="w-4 h-4 text-purple-500" />
                  <span>{lang === 'bn' ? 'ব্যাকগ্রাউন্ড ছবি' : 'BG Photo'}</span>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={savingDraft}
            onClick={() => void handleSaveDraft()}
            title={lang === 'bn' ? 'ড্রাফট সেভ করুন' : 'Save Project'}
            className="w-9 h-9 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer disabled:opacity-50"
          >
            {savingDraft ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4.5 h-4.5" />}
          </button>

          <button
            type="button"
            onClick={() => setShowExportModal(true)}
            title={lang === 'bn' ? 'শেয়ার / এক্সপোর্ট HD' : 'Export / Share HD'}
            className="w-9 h-9 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
          >
            <Share2 className="w-4.5 h-4.5" />
          </button>

          <button
            type="button"
            onClick={toggleStudioTheme}
            title={studioTheme === 'dark' ? 'Light Mode' : 'Dark Mode'}
            className="w-9 h-9 rounded-lg hover:bg-white/15 flex items-center justify-center cursor-pointer"
          >
            {studioTheme === 'dark' ? <Sun className="w-4.5 h-4.5" /> : <Moon className="w-4.5 h-4.5" />}
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setShowResetMenu((v) => !v);
                setShowAddMenu(false);
              }}
              aria-label="More options"
              className={`w-9 h-9 rounded-lg flex items-center justify-center cursor-pointer ${
                showResetMenu ? 'bg-white/25' : 'hover:bg-white/15'
              }`}
            >
              <MoreVertical className="w-5 h-5" />
            </button>

            {showResetMenu && (
              <div className="absolute right-0 top-10 w-56 rounded-xl bg-[var(--st-surface)] text-[var(--st-text)] border border-[var(--st-border-strong)] shadow-2xl p-1.5 space-y-0.5 z-50 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setShowFormatModal(true);
                    setShowResetMenu(false);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-[var(--st-elev-hover)] flex items-center gap-2 text-left cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5 text-[#2D70E8]" />
                  <span>{lang === 'bn' ? `ইমেজ সাইজ (${format.tag})` : `Image Size (${format.tag})`}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowDraftsModal(true);
                    setShowResetMenu(false);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-[var(--st-elev-hover)] flex items-center gap-2 text-left cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-[#C8A355]" />
                  <span>{lang === 'bn' ? 'সংরক্ষিত প্রজেক্ট' : 'My Projects'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowExportModal(true);
                    setShowResetMenu(false);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-[var(--st-elev-hover)] flex items-center gap-2 text-left cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-emerald-500" />
                  <span>{lang === 'bn' ? 'HD এক্সপোর্ট' : 'Export Image HD'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPixTab('fx');
                    openSheetTool('ai-clean');
                    setShowResetMenu(false);
                  }}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-[var(--st-elev-hover)] flex items-center gap-2 text-left cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-[#2D70E8]" />
                  <span>{lang === 'bn' ? 'AI লেবেল ক্লিনার' : 'AI Label Cleaner'}</span>
                </button>
                {onSaveToProductRef.current && (
                  <button
                    type="button"
                    disabled={savingProduct}
                    onClick={() => {
                      void handleSaveToCatalog();
                      setShowResetMenu(false);
                    }}
                    className="w-full px-2.5 py-2 rounded-lg hover:bg-[var(--st-elev-hover)] flex items-center gap-2 text-left cursor-pointer text-emerald-500 font-medium"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'প্রোডাক্টে সেভ করুন' : 'Save to Product'}</span>
                  </button>
                )}
                <div className="my-1 border-t border-[var(--st-border)]" />
                <button
                  type="button"
                  onClick={() => handleResetBlank('pure-white')}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-[var(--st-elev-hover)] flex items-center gap-2 text-left cursor-pointer"
                >
                  <FilePlus2 className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'নতুন ক্যানভাস (সাদা)' : 'Blank White'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleResetBlank('pure-black')}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-[var(--st-elev-hover)] flex items-center gap-2 text-left cursor-pointer"
                >
                  <FilePlus2 className="w-3.5 h-3.5 text-[var(--st-text-soft)]" />
                  <span>{lang === 'bn' ? 'নতুন ক্যানভাস (কালো)' : 'Blank Black'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleResetBlank('transparent')}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-[var(--st-elev-hover)] flex items-center gap-2 text-left cursor-pointer"
                >
                  <FilePlus2 className="w-3.5 h-3.5 text-[var(--st-text-muted)]" />
                  <span>{lang === 'bn' ? 'স্বচ্ছ PNG ক্যানভাস' : 'Transparent PNG'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleStartBrandCanvas}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-[var(--st-elev-hover)] flex items-center gap-2 text-left cursor-pointer"
                >
                  <LayoutTemplate className="w-3.5 h-3.5 text-[#C8A355]" />
                  <span>{lang === 'bn' ? 'ব্র্যান্ড স্টার্টার' : 'Brand Starter'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleRemovePhotosOnly}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-[var(--st-danger-soft)] text-[var(--st-danger)] flex items-center gap-2 text-left cursor-pointer"
                >
                  <ImageOff className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'শুধু ছবিগুলো সরান' : 'Remove Photos Only'}</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Row 2: Brand Pill · Undo · Redo · Zoom · Grid · Layers Drawer */}
        <div className="h-9.5 px-2 sm:px-3 flex items-center justify-between gap-1">
          <button
            type="button"
            onClick={() => setShowFormatModal(true)}
            className="h-7 px-3 rounded-full bg-white/15 hover:bg-white/25 text-[11.5px] font-semibold tracking-wide flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <span style={{ fontFamily: '"Playfair Display", Georgia, serif' }} className="italic">
              SheVeils
            </span>
            <span className="text-[10px] opacity-85 tabular-nums">{format.tag}</span>
          </button>

          <button
            type="button"
            disabled={historyRef.current.length === 0}
            onClick={handleUndo}
            title="Undo"
            className="w-8 h-8 rounded-full hover:bg-white/15 disabled:opacity-35 flex items-center justify-center cursor-pointer"
          >
            <Undo2 className="w-4.5 h-4.5" />
          </button>

          <button
            type="button"
            disabled={futureRef.current.length === 0}
            onClick={handleRedo}
            title="Redo"
            className="w-8 h-8 rounded-full hover:bg-white/15 disabled:opacity-35 flex items-center justify-center cursor-pointer"
          >
            <Redo2 className="w-4.5 h-4.5" />
          </button>

          <button
            type="button"
            onClick={handleCycleZoom}
            title={lang === 'bn' ? 'জুম পরিবর্তন' : 'Cycle Zoom'}
            className={`h-8 px-2 rounded-full flex items-center gap-1 cursor-pointer ${
              viewZoom > 1 ? 'bg-[#1746A2]' : 'hover:bg-white/15'
            }`}
          >
            <Search className="w-4 h-4" />
            {viewZoom > 1 && <span className="text-[10px] font-bold tabular-nums">{Math.round(viewZoom * 100)}%</span>}
          </button>

          <button
            type="button"
            onClick={() => setShowGrid((g) => !g)}
            title={lang === 'bn' ? 'গ্রিড' : 'Grid'}
            className={`w-8 h-8 rounded-full flex items-center justify-center cursor-pointer ${
              showGrid ? 'bg-[#1746A2] ring-1 ring-white/30' : 'hover:bg-white/15'
            }`}
          >
            <Grid3X3 className="w-4.5 h-4.5" />
          </button>

          <button
            type="button"
            onClick={() => setLayersDrawerOpen((v) => !v)}
            title={lang === 'bn' ? 'লেয়ার' : 'Layers'}
            className={`h-8 px-2 rounded-full flex items-center gap-1 cursor-pointer ${
              layersDrawerOpen ? 'bg-[#1746A2] ring-1 ring-white/30' : 'hover:bg-white/15'
            }`}
          >
            <Layers className="w-4.5 h-4.5" />
            {doc.layers.length > 0 && (
              <span className="text-[10px] font-bold tabular-nums">{doc.layers.length}</span>
            )}
          </button>
        </div>
      </header>

      {/* ==================== MAIN UNOBSTRUCTED WORKSPACE ==================== */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden relative">
        {/* Center Interactive Drafting Viewport (Huge clean space like PixelLab!) */}
        <main className="studio-drafting-bg relative flex-1 min-h-0 flex flex-col items-center justify-center px-3 py-2 sm:p-4 overflow-hidden">
          {/* Subtle Top-Right Floating Utilities (Compare & Loupe only — Zoom/Grid/Layers live in Row 2 header!) */}
          <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 pointer-events-none z-20">
              {/* Hold-to-Compare Original vs Edited (only when an image layer is selected) */}
              {selectedLayer?.type === 'image' && (
                <button
                  type="button"
                  onPointerDown={() => setCompareOriginal(true)}
                  onPointerUp={() => setCompareOriginal(false)}
                  onPointerLeave={() => setCompareOriginal(false)}
                  onPointerCancel={() => setCompareOriginal(false)}
                  className={`pointer-events-auto h-7 px-2 rounded-lg border text-[10.5px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${
                    compareOriginal
                      ? 'bg-[#2D70E8] border-[#2D70E8] text-white'
                      : 'bg-[var(--st-surface)]/88 border-[var(--st-border)] text-[var(--st-text-soft)] hover:bg-[var(--st-elev)]'
                  }`}
                >
                  <SplitSquareHorizontal className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">
                    {compareOriginal
                      ? lang === 'bn'
                        ? 'আসল ছবি'
                        : 'Original'
                      : lang === 'bn'
                        ? 'তুলনা'
                        : 'Compare'}
                  </span>
                </button>
              )}

              {/* Quick Loupe Visibility Toggle */}
              <button
                type="button"
                onClick={() => {
                  const nextOn = !magnifier.enabled;
                  setEraserBrushArmed(false);
                  setMagnifier((prev) => ({ ...prev, enabled: nextOn }));
                  if (nextOn) {
                    setPixTab('objects');
                    openSheetTool('magnifier');
                  } else if (activeTab === 'magnifier') {
                    setSheetOpen(false);
                  }
                  triggerHaptic('light');
                }}
                className={`pointer-events-auto h-7 px-2 rounded-lg border text-[10.5px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${
                  magnifier.enabled
                    ? 'bg-[#2D70E8] border-[#2D70E8] text-white'
                    : 'bg-[var(--st-surface)]/88 border-[var(--st-border)] text-[var(--st-text-soft)] hover:bg-[var(--st-elev)]'
                }`}
              >
                <Search className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{lang === 'bn' ? 'জুম গ্লাস' : 'Loupe'}</span>
              </button>
          </div>

          {/* Live Numeric Readout while dragging / rotating / scaling */}
          {dragReadout && (
            <div className="absolute top-13 left-1/2 -translate-x-1/2 px-2.5 py-1 rounded-md bg-[var(--st-surface)]/95 border border-[#C8A355]/50 text-[var(--st-gold)] text-[11px] font-medium tabular-nums shadow-xl z-20 pointer-events-none">
              {dragReadout}
            </div>
          )}

          {/* Canvas Frame */}
          <div className="flex-1 min-h-0 w-full flex items-center justify-center overflow-auto no-scrollbar py-2">
            <div
              className="relative flex items-center justify-center transition-transform duration-150 ease-out"
              style={{ transform: `scale(${viewZoom})`, transformOrigin: 'center center' }}
            >
              <canvas
                ref={canvasRef}
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onPointerCancel={handleCanvasPointerUp}
                onPointerLeave={() => setBrushCursor(null)}
                style={{ touchAction: 'none' }}
                className={`max-w-full w-auto h-auto rounded-[2px] ring-1 ring-black/15 shadow-[0_18px_50px_rgba(0,0,0,0.52)] ${
                  sheetOpen ? 'max-h-[42vh]' : 'max-h-[calc(100vh-260px)]'
                } lg:max-h-[calc(100vh-250px)] ${
                  isEraserActive
                    ? 'cursor-none'
                    : isMagnifierMode
                      ? 'cursor-grab active:cursor-grabbing'
                      : 'cursor-move'
                }`}
              />

              {/* Pure unobstructed blank canvas (PixelLab style — no mandatory photo/template overlay) */}

              {/* Live Brush Circle Preview */}
              {isEraserActive && brushCursor && canvasRef.current && (() => {
                const rect = canvasRef.current.getBoundingClientRect();
                const ratioX = rect.width / Math.max(1, canvasRef.current.width);
                const px = brushCursor.x * ratioX;
                const py = brushCursor.y * ratioX;
                const d = Math.max(8, brushSize * ratioX);
                return (
                  <div
                    className={`pointer-events-none absolute rounded-full border-2 ${
                      brushMode === 'erase'
                        ? 'border-red-400 bg-red-400/15'
                        : 'border-emerald-400 bg-emerald-400/15'
                    }`}
                    style={{
                      left: `${px - d / 2}px`,
                      top: `${py - d / 2}px`,
                      width: `${d}px`,
                      height: `${d}px`,
                    }}
                  />
                );
              })()}
            </div>
          </div>

          {/* Active Mode Bar (Magnifier or Manual Eraser Brush) */}
          {isMagnifierMode ? (
            <div className="mt-1 px-3 py-1.5 rounded-lg bg-[var(--st-surface)]/95 border border-[#C8A355]/45 text-[11px] flex items-center gap-2.5 shadow-lg z-20">
              <Search className="w-3.5 h-3.5 text-[#C8A355] shrink-0" />
              <span className="text-[var(--st-gold)] whitespace-nowrap">
                {lang === 'bn' ? 'লেন্স ড্র্যাগ করে বসান' : 'Drag lens to position'}
              </span>
              <button
                type="button"
                onClick={() => setActiveTab(selectedLayer?.type === 'image' ? 'image' : 'templates')}
                className="h-6 px-2.5 rounded-md bg-[#166241] hover:bg-[#1C754E] text-white font-medium cursor-pointer"
              >
                {lang === 'bn' ? 'হয়েছে' : 'Done'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMagnifier((prev) => ({ ...prev, enabled: false }));
                  setActiveTab(selectedLayer?.type === 'image' ? 'image' : 'templates');
                }}
                className="text-[var(--st-text-muted)] hover:text-[var(--st-text)] cursor-pointer"
              >
                {lang === 'bn' ? 'বন্ধ' : 'Off'}
              </button>
            </div>
          ) : isEraserActive ? (
            <div className="mt-1 px-2.5 py-1.5 rounded-lg bg-[var(--st-surface)]/95 border border-red-400/50 text-[11px] flex items-center gap-1.5 shadow-lg z-20 max-w-full overflow-x-auto no-scrollbar">
              {brushMode === 'erase' ? (
                <Eraser className="w-3.5 h-3.5 text-red-400 shrink-0" />
              ) : (
                <Paintbrush className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              )}
              <span className="text-[var(--st-text)] whitespace-nowrap">
                {brushMode === 'erase'
                  ? lang === 'bn'
                    ? 'মুছার ব্রাশ'
                    : 'Erase'
                  : lang === 'bn'
                    ? 'রিস্টোর ব্রাশ'
                    : 'Restore'}
              </span>
              <button
                type="button"
                onClick={handleCycleZoom}
                className="h-6 px-2 rounded-md bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] text-[var(--st-text)] text-[10px] font-medium cursor-pointer whitespace-nowrap tabular-nums"
              >
                {`${Math.round(viewZoom * 100)}%`}
              </button>
              <button
                type="button"
                onClick={handleUndo}
                disabled={historyRef.current.length === 0}
                title={lang === 'bn' ? 'আনডু' : 'Undo'}
                className="h-6 px-2 rounded-md bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] text-[var(--st-text)] text-[10px] font-medium cursor-pointer disabled:opacity-40 whitespace-nowrap flex items-center gap-1"
              >
                <Undo2 className="w-3 h-3" />
                <span>{lang === 'bn' ? 'আনডু' : 'Undo'}</span>
              </button>
              <button
                type="button"
                onClick={() => setEraserBrushArmed(false)}
                className="h-6 px-2.5 rounded-md bg-[#166241] hover:bg-[#1C754E] text-white font-semibold cursor-pointer whitespace-nowrap"
              >
                {lang === 'bn' ? 'হয়েছে' : 'Done'}
              </button>
            </div>
          ) : (
            /* Contextual Floating Action Bar beneath canvas */
            <div className="mt-1 flex items-center gap-1 bg-[var(--st-surface)]/92 border border-[var(--st-border)] rounded-xl px-1.5 py-1 shadow-lg max-w-full overflow-x-auto no-scrollbar z-20">
              {selectedLayer ? (
                <>
                  {selectedLayer.type === 'image' && (
                    <>
                      <button
                        type="button"
                        onClick={() => setCroppingLayerId(selectedLayer.id)}
                        className="h-7 px-2.5 rounded-lg bg-[#166241] hover:bg-[#1C754E] text-white text-[11px] font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Crop className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'ক্রপ' : 'Crop'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEraserBrushArmed(false);
                          setPixTab('objects');
                          openSheetTool('eraser');
                        }}
                        className={`h-7 px-2.5 rounded-lg text-[11px] font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                          selectedLayer.maskDataUrl
                            ? 'bg-[#C8A355] text-[#141619]'
                            : 'bg-[#166241] hover:bg-[#1C754E] text-white'
                        }`}
                      >
                        <Wand2 className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'BG রিমুভ' : 'BG Remove'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setImageSubTab('adjust');
                          setMobileInspectorCollapsed(false);
                          openSheetTool('image');
                        }}
                        className="h-7 px-2.5 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] text-[var(--st-text-soft)] text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <SlidersHorizontal className="w-3 h-3 text-[#C8A355]" />
                        <span>{lang === 'bn' ? 'ফিল্টার' : 'Adjust'}</span>
                      </button>
                      <button
                        type="button"
                        title={lang === 'bn' ? 'উল্টে দিন (Flip)' : 'Flip Horizontal'}
                        onClick={() => {
                          updateLayer<ImageLayer>(selectedLayer.id, { flipH: !selectedLayer.flipH }, true);
                          triggerHaptic('light');
                        }}
                        className="w-7 h-7 rounded-lg hover:bg-[var(--st-elev-hover)] text-[var(--st-text-soft)] flex items-center justify-center cursor-pointer shrink-0"
                      >
                        <FlipHorizontal2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title={lang === 'bn' ? '৯০° ঘোরান' : 'Rotate 90°'}
                        onClick={() => {
                          const next = ((selectedLayer.rotation || 0) + 90) % 360;
                          updateLayer<ImageLayer>(selectedLayer.id, { rotation: next > 180 ? next - 360 : next }, true);
                          triggerHaptic('light');
                        }}
                        className="h-7 px-1.5 rounded-lg hover:bg-[var(--st-elev-hover)] text-[var(--st-text-soft)] text-[10.5px] font-medium cursor-pointer whitespace-nowrap shrink-0"
                      >
                        90°
                      </button>
                    </>
                  )}
                  {selectedLayer.type === 'text' && (
                    <button
                      type="button"
                      onClick={() => setQuickEditTextId(selectedLayer.id)}
                      className="h-7 px-2.5 rounded-lg bg-[#2D70E8] hover:bg-[#1D57C2] text-white text-[11px] font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>{lang === 'bn' ? 'এডিট' : 'Edit'}</span>
                    </button>
                  )}
                  {selectedLayer.type === 'badge' && (
                    <button
                      type="button"
                      onClick={() => setQuickEditBadgeId(selectedLayer.id)}
                      className="h-7 px-2.5 rounded-lg bg-[#2D70E8] hover:bg-[#1D57C2] text-white text-[11px] font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>{lang === 'bn' ? 'দাম বদলান' : 'Edit Price'}</span>
                    </button>
                  )}
                  {selectedLayer.type === 'logo' && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('position');
                        setMobileInspectorCollapsed(false);
                        setSheetOpen(true);
                      }}
                      className="h-7 px-2.5 rounded-lg bg-[#C8A355] hover:bg-[#D4B166] text-[#141619] text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Palette className="w-3.5 h-3.5" />
                      <span>{lang === 'bn' ? 'লোগোর রঙ' : 'Logo Color'}</span>
                    </button>
                  )}
                  {selectedLayer.type === 'shape' && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('position');
                        setMobileInspectorCollapsed(false);
                        setSheetOpen(true);
                      }}
                      className="h-7 px-2.5 rounded-lg bg-[#C8A355] hover:bg-[#D4B166] text-[#141619] text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Palette className="w-3.5 h-3.5" />
                      <span>{lang === 'bn' ? 'শেপের রঙ' : 'Shape Color'}</span>
                    </button>
                  )}
                  {selectedLayer.type === 'sticker' && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('stickers');
                        setMobileInspectorCollapsed(false);
                        setSheetOpen(true);
                      }}
                      className="h-7 px-2.5 rounded-lg bg-[#C8A355] hover:bg-[#D4B166] text-[#141619] text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Palette className="w-3.5 h-3.5" />
                      <span>{lang === 'bn' ? 'স্টিকারের রঙ' : 'Color'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleDuplicateSelected}
                    title={lang === 'bn' ? 'কপি' : 'Duplicate'}
                    className="h-7 px-2 rounded-lg hover:bg-[var(--st-elev-hover)] text-[var(--st-text-soft)] text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">{lang === 'bn' ? 'কপি' : 'Duplicate'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMoveLayerOrder(selectedLayer.id, 'up')}
                    title={lang === 'bn' ? 'সামনে আনুন' : 'Bring forward'}
                    className="w-7 h-7 rounded-lg hover:bg-[var(--st-elev-hover)] text-[var(--st-text-soft)] flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleMoveLayerOrder(selectedLayer.id, 'down')}
                    title={lang === 'bn' ? 'পেছনে পাঠান' : 'Send backward'}
                    className="w-7 h-7 rounded-lg hover:bg-[var(--st-elev-hover)] text-[var(--st-text-soft)] flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => updateLayer(selectedLayer.id, { locked: !selectedLayer.locked })}
                    title={selectedLayer.locked ? 'Unlock' : 'Lock'}
                    className="w-7 h-7 rounded-lg hover:bg-[var(--st-elev-hover)] text-[var(--st-text-soft)] flex items-center justify-center cursor-pointer shrink-0"
                  >
                    {selectedLayer.locked ? (
                      <Lock className="w-3.5 h-3.5 text-[#C8A355]" />
                    ) : (
                      <Unlock className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <div className="w-px h-4 bg-[var(--st-elev)] mx-0.5 shrink-0" />
                  <button
                    type="button"
                    onClick={() => handleDeleteLayer(selectedLayer.id)}
                    title={lang === 'bn' ? 'মুছুন' : 'Delete'}
                    className="w-7 h-7 rounded-lg hover:bg-[#B84242]/25 text-[var(--st-danger)] flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-7 px-2.5 rounded-lg hover:bg-[var(--st-elev-hover)] text-[var(--st-text-soft)] text-[11px] font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <ImagePlus className="w-3.5 h-3.5 text-[#C8A355]" />
                    <span>{lang === 'bn' ? 'ছবি যোগ' : 'Add Photo'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddText()}
                    className="h-7 px-2.5 rounded-lg hover:bg-[var(--st-elev-hover)] text-[var(--st-text-soft)] text-[11px] font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Type className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'টেক্সট' : 'Text'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddBadge('emerald-pill')}
                    className="h-7 px-2.5 rounded-lg hover:bg-[var(--st-elev-hover)] text-[var(--st-text-soft)] text-[11px] font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Tag className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'প্রাইস' : 'Price'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setGalleryOpen(true)}
                    className="h-7 px-2.5 rounded-lg bg-[var(--st-gold-soft)] hover:bg-[#C8A355]/22 text-[var(--st-gold)] text-[11px] font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? `টেমপ্লেট (${STUDIO_TEMPLATES.length})` : `Templates (${STUDIO_TEMPLATES.length})`}</span>
                  </button>
                </>
              )}
            </div>
          )}
        </main>

        {/* Floating PixelLab Grid + Magnet Pill (visible when Grid is ON, just like Screenshot #6) */}
        {showGrid && (
          <div className="pointer-events-auto absolute left-1/2 -translate-x-1/2 bottom-[118px] z-20 flex items-center gap-1 px-2 py-1 rounded-t-xl bg-[#2D70E8] text-white shadow-lg">
            <button
              type="button"
              onClick={() => setShowGrid(false)}
              title={lang === 'bn' ? 'গ্রিড বন্ধ' : 'Hide Grid'}
              className="w-8 h-7 rounded-lg hover:bg-white/20 flex items-center justify-center cursor-pointer"
            >
              <Magnet className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setShowFormatModal(true)}
              title={lang === 'bn' ? 'ক্যানভাস সাইজ' : 'Canvas Size'}
              className="w-8 h-7 rounded-lg hover:bg-white/20 flex items-center justify-center cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Compact Pop-Up Inspector Sheet (only opens when user taps a tool needing sliders/pickers!) */}
        {sheetOpen && (
          <aside className="shrink-0 w-full max-h-[38vh] sm:max-h-[40vh] lg:max-h-[42vh] bg-[var(--st-surface)] border-t-2 border-[#2D70E8] shadow-[0_-12px_36px_rgba(0,0,0,0.35)] flex flex-col z-25">
            {/* Compact Confirm / Close Bar (PixelLab Style ✓ / ✕) */}
            <div className="shrink-0 px-3 py-1.5 border-b border-[var(--st-border)] flex items-center justify-between gap-2 bg-[var(--st-surface-2)]">
              <span className="text-[11.5px] font-semibold text-[var(--st-text)]">
                {(() => {
                  const t = tabs.find((x) => x.id === activeTab);
                  return lang === 'bn' ? t?.labelBn : t?.labelEn;
                })()}
              </span>
              <div className="flex items-center gap-1.5">
                {activeTab === 'templates' && (
                  <button
                    type="button"
                    onClick={() => setGalleryOpen(true)}
                    className="text-[10.5px] font-medium text-[#2D70E8] hover:underline flex items-center gap-1 cursor-pointer mr-1"
                  >
                    <LayoutGrid className="w-3 h-3" />
                    <span>{lang === 'bn' ? 'সব দেখুন' : 'All'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setEraserBrushArmed(false);
                    setSheetOpen(false);
                  }}
                  aria-label="Done"
                  className="h-6 px-2.5 rounded-md bg-[#2D70E8] hover:bg-[#1D57C2] text-white text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Check className="w-3 h-3" />
                  <span>{lang === 'bn' ? 'ঠিক আছে' : 'Done'}</span>
                </button>
              </div>
            </div>

          {/* Scrollable Inspector Content */}
          <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-4 text-xs">
            {/* ==================== TEMPLATES & BACKGROUND ==================== */}
            {activeTab === 'templates' && (
              <div className="space-y-4">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Search className="w-3.5 h-3.5 text-[var(--st-text-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      value={templateSearch}
                      onChange={(e) => setTemplateSearch(e.target.value)}
                      placeholder={lang === 'bn' ? 'টেমপ্লেট খুঁজুন...' : 'Search templates...'}
                      className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[var(--st-elev)] border border-[var(--st-border)] text-[11.5px] text-[var(--st-text)] placeholder:text-[var(--st-text-muted)] focus:outline-none focus:border-[#C8A355]/60"
                    />
                  </div>
                  <div className="inline-flex rounded-lg bg-[var(--st-elev)] p-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setTemplateApplyMode('full')}
                      className={`px-2 py-1 rounded-md text-[10.5px] font-medium cursor-pointer ${
                        templateApplyMode === 'full' ? 'bg-[#166241] text-white' : 'text-[var(--st-text-muted)]'
                      }`}
                    >
                      {lang === 'bn' ? 'পূর্ণ' : 'Full'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setTemplateApplyMode('style')}
                      className={`px-2 py-1 rounded-md text-[10.5px] font-medium cursor-pointer ${
                        templateApplyMode === 'style' ? 'bg-[#166241] text-white' : 'text-[var(--st-text-muted)]'
                      }`}
                    >
                      {lang === 'bn' ? 'স্টাইল' : 'Style'}
                    </button>
                  </div>
                </div>

                {/* Category Filter Tabs */}
                <div className="flex gap-1 overflow-x-auto no-scrollbar">
                  {TEMPLATE_CATEGORIES.map((c) => {
                    const active = templateCategory === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setTemplateCategory(c.id)}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium whitespace-nowrap cursor-pointer shrink-0 transition-colors ${
                          active
                            ? 'bg-[#C8A355] text-[#141619]'
                            : 'bg-[var(--st-elev)] text-[var(--st-text-muted)] hover:text-[var(--st-text)]'
                        }`}
                      >
                        {lang === 'bn' ? c.bn : c.en}
                      </button>
                    );
                  })}
                </div>

                {/* Rendered Template Grid */}
                <div className="grid grid-cols-2 gap-2.5">
                  {filteredTemplates.map((tpl) => {
                    const fmt = getFormatById(tpl.formatId);
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() => applyTemplate(tpl)}
                        className="group rounded-lg bg-[var(--st-elev)] border border-[var(--st-border)] hover:border-[#C8A355]/70 overflow-hidden text-left cursor-pointer transition-colors"
                      >
                        <div className="h-28 studio-drafting-bg p-2 flex items-center justify-center overflow-hidden">
                          <div className="w-full h-full flex items-center justify-center transition-transform duration-150 group-hover:scale-[1.03]">
                            <TemplatePreviewThumb
                              template={tpl}
                              productSrc={activeUserPhotoSrc}
                              productTitle={launchRef.current?.initialTitle}
                              productPrice={launchRef.current?.initialPrice}
                              companyPhone={companyPhone}
                              fontsVersion={fontsVersion}
                            />
                          </div>
                        </div>
                        <div className="px-2 py-1.5 flex items-center justify-between gap-1 border-t border-white/[0.05]">
                          <span className="text-[11px] font-medium text-[var(--st-text)] truncate">
                            {lang === 'bn' ? tpl.labelBn : tpl.labelEn}
                          </span>
                          <span className="text-[9.5px] text-[var(--st-text-muted)] tabular-nums shrink-0">
                            {fmt.tag}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Background Swatches */}
                <div className="pt-3 border-t border-[var(--st-border)]">
                  <SectionLabel
                    action={
                      <button
                        type="button"
                        onClick={() => setActiveTab('background')}
                        className="text-[10.5px] font-medium text-[var(--st-gold)] hover:underline cursor-pointer"
                      >
                        {lang === 'bn' ? 'কাস্টমাইজ →' : 'Customize →'}
                      </button>
                    }
                  >
                    {lang === 'bn' ? 'ব্যাকগ্রাউন্ড' : 'Background'}
                  </SectionLabel>
                  <div className="grid grid-cols-7 gap-1.5">
                    {STUDIO_BG_PRESETS.map((bg) => (
                      <button
                        key={bg.id}
                        type="button"
                        title={lang === 'bn' ? bg.labelBn : bg.labelEn}
                        onClick={() => {
                          pushHistory();
                          setDoc((prev) => ({
                            ...prev,
                            bgPresetId: bg.id,
                            bgMode:
                              bg.type === 'transparent'
                                ? 'transparent'
                                : bg.type === 'solid'
                                  ? 'solid'
                                  : 'preset',
                            customBgColor: bg.colorA === 'transparent' ? '#FFFFFF' : bg.colorA,
                            bgGlowIntensity: undefined,
                            bgVignette: undefined,
                          }));
                        }}
                        className={`h-8 rounded-md border cursor-pointer transition-transform ${
                          doc.bgPresetId === bg.id &&
                          (doc.bgMode === 'preset' ||
                            doc.bgMode === 'solid' ||
                            doc.bgMode === 'transparent' ||
                            !doc.bgMode)
                            ? 'border-[var(--st-gold)] ring-1 ring-[var(--st-gold)] scale-105'
                            : 'border-[var(--st-border-strong)] hover:border-[var(--st-gold-border)]'
                        }`}
                        style={{ background: bg.preview }}
                      />
                    ))}
                  </div>
                </div>

                {/* Decorative Frames */}
                <div>
                  <SectionLabel>{lang === 'bn' ? 'ফ্রেম ওভারলে' : 'Frame Overlay'}</SectionLabel>
                  <div className="flex flex-wrap gap-1.5">
                    {FRAME_OPTIONS.map((f) => {
                      const active = doc.frameStyle === f.id;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => {
                            pushHistory();
                            setDoc((prev) => ({ ...prev, frameStyle: f.id }));
                          }}
                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer border transition-colors ${
                            active
                              ? 'bg-[#166241] border-[#166241] text-white'
                              : 'bg-[var(--st-elev)] border-[var(--st-border)] text-[var(--st-text-soft)] hover:border-[var(--st-border-strong)]'
                          }`}
                        >
                          {lang === 'bn' ? f.bn : f.en}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Curated Brand Color Palettes */}
                <div className="pt-3 border-t border-[var(--st-border)]">
                  <SectionLabel>{lang === 'bn' ? 'ব্র্যান্ড কালার প্যালেট' : 'Brand Palettes'}</SectionLabel>
                  <div className="space-y-1.5">
                    {BRAND_COLOR_PALETTES.map((pal) => {
                      const active = activePaletteId === pal.id;
                      return (
                        <button
                          key={pal.id}
                          type="button"
                          onClick={() => setActivePaletteId(pal.id)}
                          className={`w-full px-2.5 py-2 rounded-lg border flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                            active
                              ? 'bg-[var(--st-elev)] border-[#C8A355]/70'
                              : 'bg-[var(--st-elev)]/50 border-[var(--st-border)] hover:border-[var(--st-border-strong)]'
                          }`}
                        >
                          <span className="text-[11px] font-medium text-[var(--st-text-soft)] truncate">
                            {lang === 'bn' ? pal.labelBn : pal.labelEn}
                          </span>
                          <div className="flex items-center -space-x-1 shrink-0">
                            {pal.colors.slice(0, 5).map((hex) => (
                              <span
                                key={hex}
                                className="w-4 h-4 rounded-full border border-[#141619]"
                                style={{ backgroundColor: hex }}
                              />
                            ))}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* ==================== PIXELLAB-STYLE MANUAL BACKGROUND ==================== */}
            {activeTab === 'background' && (
              <StudioBackgroundPanel
                doc={doc}
                lang={lang}
                frameOptions={FRAME_OPTIONS}
                onUpdateDoc={handleUpdateDocBg}
                onUploadBgImage={() => bgImageInputRef.current?.click()}
                onPickFormat={() => setShowFormatModal(true)}
              />
            )}

            {/* ==================== PHOTO EDIT / FILTERS / MASK / STYLE ==================== */}
            {activeTab === 'image' && (
              <div className="space-y-3">
                {/* Always-reachable quick action strip */}
                <div className="grid grid-cols-5 gap-1">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-9 rounded-lg bg-[#166241] hover:bg-[#1C754E] text-white font-medium flex flex-col items-center justify-center gap-0.5 cursor-pointer text-[9.5px]"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'যোগ' : 'Add'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={selectedLayer?.type !== 'image'}
                    onClick={() => {
                      if (selectedLayer?.type === 'image') setCroppingLayerId(selectedLayer.id);
                    }}
                    className="h-9 rounded-lg bg-[var(--st-gold-soft)] hover:bg-[#C8A355]/25 border border-[#C8A355]/45 text-[var(--st-gold)] font-medium flex flex-col items-center justify-center gap-0.5 disabled:opacity-30 cursor-pointer text-[9.5px]"
                  >
                    <Crop className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'ক্রপ' : 'Crop'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={selectedLayer?.type !== 'image'}
                    onClick={() => replaceImgInputRef.current?.click()}
                    className="h-9 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] text-[var(--st-text)] font-medium flex flex-col items-center justify-center gap-0.5 disabled:opacity-30 cursor-pointer text-[9.5px]"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'বদলান' : 'Replace'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={selectedLayer?.type !== 'image'}
                    onClick={() => {
                      if (selectedLayer?.type === 'image') {
                        updateLayer<ImageLayer>(selectedLayer.id, { flipH: !selectedLayer.flipH }, true);
                        triggerHaptic('light');
                      }
                    }}
                    className="h-9 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] text-[var(--st-text)] font-medium flex flex-col items-center justify-center gap-0.5 disabled:opacity-30 cursor-pointer text-[9.5px]"
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'ফ্লিপ' : 'Flip'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={selectedLayer?.type !== 'image'}
                    onClick={() => {
                      if (selectedLayer?.type === 'image') {
                        const next = ((selectedLayer.rotation || 0) + 90) % 360;
                        updateLayer<ImageLayer>(
                          selectedLayer.id,
                          { rotation: next > 180 ? next - 360 : next },
                          true,
                        );
                        triggerHaptic('light');
                      }
                    }}
                    className="h-9 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] text-[var(--st-text)] font-medium flex flex-col items-center justify-center gap-0.5 disabled:opacity-30 cursor-pointer text-[9.5px]"
                  >
                    <RotateCcw className="w-3.5 h-3.5 scale-x-[-1]" />
                    <span>90°</span>
                  </button>
                </div>

                {selectedLayer?.type === 'image' ? (
                  <>
                    {/* Clean 3-tab segmented switch for zero-scroll elegance */}
                    <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--st-elev)] border border-[var(--st-border)]">
                      {(
                        [
                          { id: 'adjust', bn: 'ফিল্টার ও আলো', en: 'Adjust' },
                          { id: 'mask', bn: 'BG ও মাস্ক', en: 'BG & Mask' },
                          { id: 'style', bn: 'শ্যাডো ও রূপ', en: 'Style' },
                        ] as const
                      ).map((t) => {
                        const active = imageSubTab === t.id;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setImageSubTab(t.id)}
                            className={`h-8 rounded-lg text-[10.5px] font-semibold transition-all cursor-pointer ${
                              active
                                ? 'bg-[#166241] text-white shadow-sm'
                                : 'text-[var(--st-text-muted)] hover:text-[var(--st-text)]'
                            }`}
                          >
                            {lang === 'bn' ? t.bn : t.en}
                          </button>
                        );
                      })}
                    </div>

                    {imageSubTab === 'adjust' && (
                      <div className="space-y-3">
                        {/* One-Tap Auto Enhance + Reset */}
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              updateLayer<ImageLayer>(
                                selectedLayer.id,
                                {
                                  brightness: 6,
                                  contrast: 16,
                                  saturation: 8,
                                  blacks: 22,
                                  warmth: 4,
                                  sharpness: 24,
                                },
                                true,
                              );
                              triggerHaptic('success');
                              showToast(
                                lang === 'bn'
                                  ? 'অটো সুন্দর প্রয়োগ হয়েছে ✨'
                                  : 'Auto enhance applied ✨',
                              );
                            }}
                            className="h-9 rounded-lg bg-[#C8A355] hover:bg-[#D4B166] text-[#141619] font-semibold text-[11px] flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>{lang === 'bn' ? 'অটো সুন্দর' : 'Auto Enhance'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateLayer<ImageLayer>(
                                selectedLayer.id,
                                {
                                  brightness: 0,
                                  contrast: 0,
                                  saturation: 0,
                                  blacks: 0,
                                  warmth: 0,
                                  sharpness: 0,
                                  opacity: 1,
                                },
                                true,
                              )
                            }
                            className="h-9 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] text-[var(--st-text-soft)] font-medium text-[11px] flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>{lang === 'bn' ? 'রিসেট' : 'Reset'}</span>
                          </button>
                        </div>

                        {/* One-Tap Look Presets */}
                        <div>
                          <SectionLabel>
                            {lang === 'bn' ? 'ওয়ান-ট্যাপ ফিল্টার' : 'Look Presets'}
                          </SectionLabel>
                          <div className="grid grid-cols-4 gap-1.5">
                            {IMAGE_LOOK_PRESETS.map((preset) => (
                              <button
                                key={preset.id}
                                type="button"
                                onClick={() =>
                                  updateLayer<ImageLayer>(
                                    selectedLayer.id,
                                    { ...preset.values },
                                    true,
                                  )
                                }
                                className="p-1 rounded-lg bg-[var(--st-elev)] border border-[var(--st-border)] hover:border-[#C8A355]/60 flex flex-col items-center gap-1 cursor-pointer transition-colors"
                              >
                                <span
                                  className="w-full h-6 rounded-sm"
                                  style={{ background: preset.swatch }}
                                />
                                <span className="text-[9.5px] text-[var(--st-text-soft)] truncate w-full text-center">
                                  {lang === 'bn' ? preset.labelBn : preset.labelEn}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>

                        {/* Tone Sliders */}
                        <div className="p-2.5 rounded-xl bg-[var(--st-elev)] border border-[var(--st-border)] space-y-2.5">
                          <StudioSlider
                            label={lang === 'bn' ? 'ব্রাইটনেস' : 'Brightness'}
                            value={selectedLayer.brightness}
                            min={-60}
                            max={60}
                            onChange={(v) =>
                              updateLayer<ImageLayer>(selectedLayer.id, { brightness: v })
                            }
                          />
                          <StudioSlider
                            label={lang === 'bn' ? 'কনট্রাস্ট' : 'Contrast'}
                            value={selectedLayer.contrast}
                            min={-50}
                            max={70}
                            onChange={(v) =>
                              updateLayer<ImageLayer>(selectedLayer.id, { contrast: v })
                            }
                          />
                          <StudioSlider
                            label={lang === 'bn' ? 'ডিপ ব্ল্যাক (Velvet)' : 'Deep Blacks'}
                            value={selectedLayer.blacks}
                            min={-60}
                            max={80}
                            onChange={(v) =>
                              updateLayer<ImageLayer>(selectedLayer.id, { blacks: v })
                            }
                          />
                          <StudioSlider
                            label={lang === 'bn' ? 'স্যাচুরেশন' : 'Saturation'}
                            value={selectedLayer.saturation}
                            min={-80}
                            max={80}
                            onChange={(v) =>
                              updateLayer<ImageLayer>(selectedLayer.id, { saturation: v })
                            }
                          />
                          <StudioSlider
                            label={lang === 'bn' ? 'ওয়ার্মথ' : 'Warmth'}
                            value={selectedLayer.warmth}
                            min={-50}
                            max={50}
                            onChange={(v) =>
                              updateLayer<ImageLayer>(selectedLayer.id, { warmth: v })
                            }
                          />
                          <StudioSlider
                            label={lang === 'bn' ? 'শার্পনেস' : 'Sharpness'}
                            value={selectedLayer.sharpness}
                            min={0}
                            max={80}
                            onChange={(v) =>
                              updateLayer<ImageLayer>(selectedLayer.id, { sharpness: v })
                            }
                          />
                          <StudioSlider
                            label={lang === 'bn' ? 'অপাসিটি' : 'Opacity'}
                            value={Math.round(selectedLayer.opacity * 100)}
                            min={10}
                            max={100}
                            suffix="%"
                            onChange={(v) =>
                              updateLayer<ImageLayer>(selectedLayer.id, { opacity: v / 100 })
                            }
                          />
                        </div>
                      </div>
                    )}

                    {imageSubTab === 'mask' && (
                      <div className="space-y-3">
                        {/* Working BG Remove engines (ISNet AI + optional Android ML Kit) */}
                        {renderBgRemoveControls(selectedLayer)}

                        {/* Shape Masking + Zoom/Pan inside Shape */}
                        <div className="pt-2 border-t border-[var(--st-border)] space-y-2.5">
                          <SectionLabel
                            action={
                              (selectedLayer.maskShape || 'none') !== 'none' ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateLayer<ImageLayer>(
                                      selectedLayer.id,
                                      { maskZoom: 1, maskPanX: 0, maskPanY: 0 },
                                      true,
                                    )
                                  }
                                  className="text-[10.5px] text-[#C8A355] hover:underline cursor-pointer"
                                >
                                  {lang === 'bn' ? 'পজিশন রিসেট' : 'Center Photo'}
                                </button>
                              ) : undefined
                            }
                          >
                            {lang === 'bn' ? 'শেপ মাস্কিং' : 'Shape Masking'}
                          </SectionLabel>
                          <div className="grid grid-cols-5 gap-1.5">
                            {MASK_SHAPE_OPTIONS.map((m) => {
                              const active = (selectedLayer.maskShape || 'none') === m.id;
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  title={lang === 'bn' ? m.bn : m.en}
                                  onClick={() =>
                                    updateLayer<ImageLayer>(
                                      selectedLayer.id,
                                      { maskShape: m.id },
                                      true,
                                    )
                                  }
                                  className={`py-1.5 px-1 rounded-lg flex flex-col items-center justify-center gap-1 cursor-pointer border transition-colors ${
                                    active
                                      ? 'bg-[#C8A355] border-[#C8A355] text-[#141619]'
                                      : 'bg-[var(--st-elev)] border-[var(--st-border)] text-[var(--st-text-soft)] hover:border-[var(--st-border-strong)]'
                                  }`}
                                >
                                  <MaskShapeGlyph shape={m.id} className="w-4 h-4" />
                                  <span className="text-[8.5px] font-medium truncate w-full text-center leading-none">
                                    {lang === 'bn' ? m.bn : m.en}
                                  </span>
                                </button>
                              );
                            })}
                          </div>

                          {(selectedLayer.maskShape || 'none') !== 'none' && (
                            <div className="p-2.5 rounded-lg bg-[var(--st-elev)] border border-[var(--st-border)] space-y-2.5">
                              <StudioSlider
                                label={lang === 'bn' ? 'শেপের ভিতরে জুম' : 'Mask Zoom'}
                                value={Number((selectedLayer.maskZoom ?? 1).toFixed(2))}
                                min={1}
                                max={3}
                                step={0.05}
                                suffix="×"
                                onChange={(v) =>
                                  updateLayer<ImageLayer>(selectedLayer.id, { maskZoom: v })
                                }
                              />
                              <div className="grid grid-cols-2 gap-2.5">
                                <StudioSlider
                                  label={lang === 'bn' ? 'ডানে-বামে' : 'Pan X'}
                                  value={Math.round((selectedLayer.maskPanX ?? 0) * 100)}
                                  min={-50}
                                  max={50}
                                  onChange={(v) =>
                                    updateLayer<ImageLayer>(selectedLayer.id, { maskPanX: v / 100 })
                                  }
                                />
                                <StudioSlider
                                  label={lang === 'bn' ? 'উপরে-নিচে' : 'Pan Y'}
                                  value={Math.round((selectedLayer.maskPanY ?? 0) * 100)}
                                  min={-50}
                                  max={50}
                                  onChange={(v) =>
                                    updateLayer<ImageLayer>(selectedLayer.id, { maskPanY: v / 100 })
                                  }
                                />
                              </div>
                            </div>
                          )}

                          <StudioSlider
                            label={lang === 'bn' ? 'কর্নার রাউন্ড' : 'Corner Radius'}
                            value={selectedLayer.cornerRadius}
                            min={0}
                            max={120}
                            suffix="px"
                            onChange={(v) =>
                              updateLayer<ImageLayer>(selectedLayer.id, { cornerRadius: v })
                            }
                          />

                          <div className="flex items-center gap-2.5">
                            <div className="flex-1">
                              <StudioSlider
                                label={lang === 'bn' ? 'বর্ডার / স্ট্রোক' : 'Stroke'}
                                value={selectedLayer.borderWidth || 0}
                                min={0}
                                max={24}
                                suffix="px"
                                onChange={(v) =>
                                  updateLayer<ImageLayer>(selectedLayer.id, { borderWidth: v })
                                }
                              />
                            </div>
                            <input
                              type="color"
                              value={toSafeHexColor(selectedLayer.borderColor, '#C8A355')}
                              onChange={(e) =>
                                updateLayer<ImageLayer>(selectedLayer.id, {
                                  borderColor: e.target.value,
                                })
                              }
                              title="Stroke color"
                              className="w-8 h-8 rounded-md bg-transparent border border-[var(--st-border-strong)] cursor-pointer mt-3 shrink-0 p-0"
                            />
                          </div>
                        </div>
                      </div>
                    )}

                    {imageSubTab === 'style' && (
                      <div className="space-y-3">
                        {/* Shadow Presets */}
                        <div className="space-y-2.5">
                          <SectionLabel>{lang === 'bn' ? 'ড্রপ শ্যাডো' : 'Drop Shadow'}</SectionLabel>
                          <div className="grid grid-cols-4 gap-1.5">
                            {SHADOW_PRESETS.map((sh) => {
                              const active = selectedLayer.shadowBlur === sh.blur;
                              return (
                                <button
                                  key={sh.id}
                                  type="button"
                                  onClick={() =>
                                    updateLayer<ImageLayer>(
                                      selectedLayer.id,
                                      { shadowBlur: sh.blur, shadowOpacity: sh.opacity },
                                      true,
                                    )
                                  }
                                  className={`h-8 rounded-lg text-[10.5px] font-medium cursor-pointer border ${
                                    active
                                      ? 'bg-[#166241] border-[#166241] text-white'
                                      : 'bg-[var(--st-elev)] border-[var(--st-border)] text-[var(--st-text-soft)]'
                                  }`}
                                >
                                  {lang === 'bn' ? sh.bn : sh.en}
                                </button>
                              );
                            })}
                          </div>
                          {selectedLayer.shadowBlur > 0 && (
                            <div className="p-2.5 rounded-xl bg-[var(--st-elev)] border border-[var(--st-border)] space-y-2">
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="text-[var(--st-text-muted)]">
                                  {lang === 'bn' ? 'শ্যাডোর রং' : 'Shadow Color'}
                                </span>
                                <input
                                  type="color"
                                  value={toSafeHexColor(selectedLayer.shadowColor, '#000000')}
                                  onChange={(e) =>
                                    updateLayer<ImageLayer>(selectedLayer.id, {
                                      shadowColor: e.target.value,
                                    })
                                  }
                                  className="w-7 h-5 bg-transparent cursor-pointer border-0 p-0"
                                />
                              </div>
                              <StudioSlider
                                label={lang === 'bn' ? 'ব্লার' : 'Blur'}
                                value={selectedLayer.shadowBlur}
                                min={0}
                                max={64}
                                suffix="px"
                                onChange={(v) =>
                                  updateLayer<ImageLayer>(selectedLayer.id, { shadowBlur: v })
                                }
                              />
                              <StudioSlider
                                label={lang === 'bn' ? 'অফসেট Y' : 'Offset Y'}
                                value={selectedLayer.shadowOffsetY ?? 10}
                                min={-20}
                                max={40}
                                suffix="px"
                                onChange={(v) =>
                                  updateLayer<ImageLayer>(selectedLayer.id, { shadowOffsetY: v })
                                }
                              />
                            </div>
                          )}
                        </div>

                        {/* Transform & Quick Fit */}
                        <div className="pt-2 border-t border-[var(--st-border)] space-y-2">
                          <SectionLabel>{lang === 'bn' ? 'ঘোরানো ও ফিট' : 'Transform & Fit'}</SectionLabel>
                          <div className="grid grid-cols-2 gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                updateLayer<ImageLayer>(
                                  selectedLayer.id,
                                  { flipH: !selectedLayer.flipH },
                                  true,
                                )
                              }
                              className="h-9 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] flex items-center justify-center gap-1.5 cursor-pointer text-[11px]"
                            >
                              <FlipHorizontal2 className="w-3.5 h-3.5" />
                              <span>{lang === 'bn' ? 'ফ্লিপ (আড়াআড়ি)' : 'Flip H'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateLayer<ImageLayer>(
                                  selectedLayer.id,
                                  { flipV: !selectedLayer.flipV },
                                  true,
                                )
                              }
                              className="h-9 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] flex items-center justify-center gap-1.5 cursor-pointer text-[11px]"
                            >
                              <FlipVertical2 className="w-3.5 h-3.5" />
                              <span>{lang === 'bn' ? 'ফ্লিপ (লম্বা)' : 'Flip V'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateLayer<ImageLayer>(
                                  selectedLayer.id,
                                  { x: 0.5, y: 0.5, rotation: 0, widthFrac: 0.85, scale: 1 },
                                  true,
                                )
                              }
                              className="h-9 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] flex items-center justify-center gap-1.5 cursor-pointer text-[11px]"
                            >
                              <AlignCenter className="w-3.5 h-3.5 text-[#C8A355]" />
                              <span>{lang === 'bn' ? 'মাঝে ফিট' : 'Fit Center'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateLayer<ImageLayer>(
                                  selectedLayer.id,
                                  { x: 0.5, y: 0.5, rotation: 0, widthFrac: 1.0, scale: 1.0 },
                                  true,
                                )
                              }
                              className="h-9 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] flex items-center justify-center gap-1.5 cursor-pointer text-[11px]"
                            >
                              <Maximize2 className="w-3.5 h-3.5 text-[#C8A355]" />
                              <span>{lang === 'bn' ? 'পুরো ক্যানভাস' : 'Fill Canvas'}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <p className="text-center text-[var(--st-text-muted)] py-8 leading-relaxed">
                    {lang === 'bn'
                      ? 'ক্যানভাসে একটি ছবি সিলেক্ট করুন অথবা “যোগ” বাটনে ট্যাপ করুন'
                      : 'Select an image on the canvas or add a new photo'}
                  </p>
                )}
              </div>
            )}

            {/* ==================== TEXT / LUXURY TYPOGRAPHY ==================== */}
            {activeTab === 'text' && (
              <div className="space-y-4">
                <button
                  type="button"
                  onClick={() => handleAddText()}
                  className="w-full h-9 rounded-lg bg-[#166241] hover:bg-[#1C754E] text-white font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'নতুন লেখা যোগ করুন' : 'Add Text Layer'}</span>
                </button>

                {/* One-Tap Typography Style Combos */}
                <div>
                  <SectionLabel>{lang === 'bn' ? 'রেডি টাইপোগ্রাফি স্টাইল' : 'Typography Styles'}</SectionLabel>
                  <div className="grid grid-cols-2 gap-1.5">
                    {TEXT_STYLE_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          if (selectedLayer?.type === 'text') {
                            updateLayer<TextLayer>(selectedLayer.id, preset.patch, true);
                          } else {
                            handleAddText({ text: preset.sample, ...preset.patch });
                          }
                        }}
                        className="h-12 px-2.5 rounded-lg bg-[var(--st-elev)] hover:border-[#C8A355]/60 border border-[var(--st-border)] flex flex-col items-center justify-center cursor-pointer transition-colors"
                      >
                        <span className="text-[12px] font-semibold text-[var(--st-text)] truncate max-w-full">
                          {preset.sample}
                        </span>
                        <span className="text-[9.5px] text-[var(--st-text-muted)]">
                          {lang === 'bn' ? preset.labelBn : preset.labelEn}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Custom Font Uploader */}
                <div className="pt-3 border-t border-[var(--st-border)] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[var(--st-text-muted)]">
                      {lang === 'bn' ? 'কাস্টম ফন্ট (.TTF / .OTF)' : 'Custom Fonts'}
                    </span>
                    <button
                      type="button"
                      disabled={uploadingFont}
                      onClick={() => fontInputRef.current?.click()}
                      className="h-7 px-2.5 rounded-md bg-[var(--st-gold-soft)] hover:bg-[#C8A355]/25 border border-[#C8A355]/50 text-[var(--st-gold)] text-[10.5px] font-medium flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      {uploadingFont ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
                      <span>{lang === 'bn' ? 'আপলোড' : 'Upload'}</span>
                    </button>
                  </div>
                  {customFonts.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {customFonts.map((cf) => (
                        <div
                          key={cf.id}
                          className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-[var(--st-elev)] border border-[var(--st-border)] text-[10.5px] text-[var(--st-gold)]"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              if (selectedLayer?.type === 'text') {
                                updateLayer<TextLayer>(selectedLayer.id, { fontId: cf.id }, true);
                              }
                            }}
                            style={{ fontFamily: cf.family }}
                            className="cursor-pointer hover:underline"
                          >
                            {cf.label}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteCustomFont(cf.id)}
                            className="text-[var(--st-text-muted)] hover:text-[var(--st-danger)] cursor-pointer"
                            aria-label="Remove font"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {selectedLayer?.type === 'text' ? (
                  <div className="space-y-3.5 pt-3 border-t border-[var(--st-border)]">
                    <textarea
                      rows={3}
                      value={selectedLayer.text}
                      onChange={(e) =>
                        updateLayer<TextLayer>(selectedLayer.id, {
                          text: e.target.value,
                          name: e.target.value.slice(0, 18) || 'Text',
                        })
                      }
                      className="w-full rounded-lg bg-[var(--st-elev)] border border-[var(--st-border-strong)] px-3 py-2 text-xs text-[var(--st-text)] focus:outline-none focus:border-[#C8A355]"
                    />

                    <div>
                      <SectionLabel>{lang === 'bn' ? 'ফন্ট' : 'Font Family'}</SectionLabel>
                      <select
                        value={selectedLayer.fontId}
                        onChange={(e) =>
                          updateLayer<TextLayer>(selectedLayer.id, { fontId: e.target.value }, true)
                        }
                        className="w-full h-9 px-2.5 rounded-lg bg-[var(--st-elev)] border border-[var(--st-border-strong)] text-xs text-[var(--st-text)]"
                      >
                        {customFonts.length > 0 && (
                          <optgroup label={lang === 'bn' ? 'কাস্টম ফন্ট' : 'Custom Fonts'}>
                            {customFonts.map((f) => (
                              <option key={f.id} value={f.id}>
                                {f.label}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        <optgroup label={lang === 'bn' ? 'বাংলা ফন্ট' : 'Bengali Fonts'}>
                          {allFonts
                            .filter((f) => !f.isCustom && (f.lang === 'bn' || f.lang === 'both'))
                            .map((f) => (
                              <option key={f.id} value={f.id}>
                                {f.label}
                              </option>
                            ))}
                        </optgroup>
                        <optgroup label={lang === 'bn' ? 'ইংরেজি ফন্ট' : 'English Display'}>
                          {allFonts
                            .filter((f) => !f.isCustom && f.lang === 'en')
                            .map((f) => (
                              <option key={f.id} value={f.id}>
                                {f.label}
                              </option>
                            ))}
                        </optgroup>
                      </select>
                    </div>

                    {/* Bold, Italic, Align, Case */}
                    <div className="grid grid-cols-6 gap-1">
                      <button
                        type="button"
                        onClick={() => updateLayer<TextLayer>(selectedLayer.id, { bold: !selectedLayer.bold }, true)}
                        className={`h-8 rounded-lg flex items-center justify-center cursor-pointer ${
                          selectedLayer.bold ? 'bg-[#166241] text-white' : 'bg-[var(--st-elev)] text-[var(--st-text-muted)]'
                        }`}
                      >
                        <Bold className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => updateLayer<TextLayer>(selectedLayer.id, { italic: !selectedLayer.italic }, true)}
                        className={`h-8 rounded-lg flex items-center justify-center cursor-pointer ${
                          selectedLayer.italic ? 'bg-[#166241] text-white' : 'bg-[var(--st-elev)] text-[var(--st-text-muted)]'
                        }`}
                      >
                        <Italic className="w-3.5 h-3.5" />
                      </button>
                      {(['left', 'center', 'right'] as const).map((al) => {
                        const Icon = al === 'left' ? AlignLeft : al === 'right' ? AlignRight : AlignCenter;
                        return (
                          <button
                            key={al}
                            type="button"
                            onClick={() => updateLayer<TextLayer>(selectedLayer.id, { align: al }, true)}
                            className={`h-8 rounded-lg flex items-center justify-center cursor-pointer ${
                              selectedLayer.align === al
                                ? 'bg-[#C8A355] text-[#141619]'
                                : 'bg-[var(--st-elev)] text-[var(--st-text-muted)]'
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        title="Toggle UPPERCASE"
                        onClick={() => {
                          const isUpper = selectedLayer.text === selectedLayer.text.toUpperCase();
                          updateLayer<TextLayer>(
                            selectedLayer.id,
                            { text: isUpper ? selectedLayer.text.toLowerCase() : selectedLayer.text.toUpperCase() },
                            true,
                          );
                        }}
                        className="h-8 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] text-[var(--st-text-soft)] text-[10.5px] font-semibold cursor-pointer"
                      >
                        AA
                      </button>
                    </div>

                    {/* Sliders */}
                    <div className="space-y-2.5">
                      <StudioSlider
                        label={lang === 'bn' ? 'ফন্ট সাইজ' : 'Size'}
                        value={Math.round(selectedLayer.fontSizeFrac * 1000)}
                        min={16}
                        max={140}
                        onChange={(v) =>
                          updateLayer<TextLayer>(selectedLayer.id, { fontSizeFrac: v / 1000 })
                        }
                      />
                      <StudioSlider
                        label={lang === 'bn' ? 'অক্ষরের ফাঁকা' : 'Letter Spacing'}
                        value={selectedLayer.letterSpacing}
                        min={-2}
                        max={18}
                        step={0.5}
                        onChange={(v) =>
                          updateLayer<TextLayer>(selectedLayer.id, { letterSpacing: v })
                        }
                      />
                      <StudioSlider
                        label={lang === 'bn' ? 'লাইন হাইট' : 'Line Height'}
                        value={Number(selectedLayer.lineHeight.toFixed(2))}
                        min={0.9}
                        max={2.2}
                        step={0.05}
                        onChange={(v) =>
                          updateLayer<TextLayer>(selectedLayer.id, { lineHeight: v })
                        }
                      />
                      <StudioSlider
                        label={lang === 'bn' ? 'টেক্সট বক্স চওড়া' : 'Box Width'}
                        value={Math.round(selectedLayer.maxWidthFrac * 100)}
                        min={25}
                        max={98}
                        suffix="%"
                        onChange={(v) =>
                          updateLayer<TextLayer>(selectedLayer.id, { maxWidthFrac: v / 100 })
                        }
                      />
                    </div>

                    {/* Brand Palette Swatches */}
                    <div>
                      <SectionLabel
                        action={
                          <input
                            type="color"
                            value={selectedLayer.color}
                            onChange={(e) =>
                              updateLayer<TextLayer>(selectedLayer.id, { color: e.target.value })
                            }
                            className="w-6 h-5 bg-transparent cursor-pointer"
                          />
                        }
                      >
                        {lang === 'bn' ? 'রং' : 'Color'}
                      </SectionLabel>
                      <div className="grid grid-cols-6 gap-1.5">
                        {activePalette.colors.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => updateLayer<TextLayer>(selectedLayer.id, { color: c })}
                            className={`h-7 rounded-md border cursor-pointer ${
                              selectedLayer.color === c ? 'border-[#C8A355] ring-1 ring-[#C8A355]' : 'border-white/[0.14]'
                            }`}
                            style={{ backgroundColor: c }}
                          />
                        ))}
                      </div>
                    </div>

                    {/* Effects with real sub-controls */}
                    <div className="space-y-2.5 pt-2 border-t border-[var(--st-border)]">
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateLayer<TextLayer>(selectedLayer.id, { useGradient: !selectedLayer.useGradient }, true)
                          }
                          className={`h-8 rounded-lg font-medium cursor-pointer border ${
                            selectedLayer.useGradient
                              ? 'bg-[#C8A355] border-[#C8A355] text-[#141619]'
                              : 'bg-[var(--st-elev)] border-[var(--st-border)] text-[var(--st-text-soft)]'
                          }`}
                        >
                          {lang === 'bn' ? 'গ্রেডিয়েন্ট' : 'Gradient'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateLayer<TextLayer>(selectedLayer.id, { strokeEnabled: !selectedLayer.strokeEnabled }, true)
                          }
                          className={`h-8 rounded-lg font-medium cursor-pointer border ${
                            selectedLayer.strokeEnabled
                              ? 'bg-[#166241] border-[#166241] text-white'
                              : 'bg-[var(--st-elev)] border-[var(--st-border)] text-[var(--st-text-soft)]'
                          }`}
                        >
                          {lang === 'bn' ? 'আউটলাইন' : 'Outline'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateLayer<TextLayer>(selectedLayer.id, { shadowEnabled: !selectedLayer.shadowEnabled }, true)
                          }
                          className={`h-8 rounded-lg font-medium cursor-pointer border ${
                            selectedLayer.shadowEnabled
                              ? 'bg-[#166241] border-[#166241] text-white'
                              : 'bg-[var(--st-elev)] border-[var(--st-border)] text-[var(--st-text-soft)]'
                          }`}
                        >
                          {lang === 'bn' ? 'শ্যাডো' : 'Shadow'}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateLayer<TextLayer>(selectedLayer.id, { bgEnabled: !selectedLayer.bgEnabled }, true)
                          }
                          className={`h-8 rounded-lg font-medium cursor-pointer border ${
                            selectedLayer.bgEnabled
                              ? 'bg-[#166241] border-[#166241] text-white'
                              : 'bg-[var(--st-elev)] border-[var(--st-border)] text-[var(--st-text-soft)]'
                          }`}
                        >
                          {lang === 'bn' ? 'ব্যাকগ্রাউন্ড' : 'Box BG'}
                        </button>
                      </div>

                      {/* Curved Text Arc Control */}
                      <div className="p-2.5 rounded-lg bg-[var(--st-elev)] border border-[var(--st-border)] space-y-2">
                        <StudioSlider
                          label={lang === 'bn' ? 'কার্ভ টেক্সট (আর্ক)' : 'Curve Text'}
                          value={selectedLayer.curveAngle || 0}
                          min={-160}
                          max={160}
                          suffix="°"
                          onChange={(v) =>
                            updateLayer<TextLayer>(selectedLayer.id, { curveAngle: v })
                          }
                        />
                        <div className="grid grid-cols-3 gap-1.5">
                          {([-75, 0, 75] as const).map((deg) => (
                            <button
                              key={deg}
                              type="button"
                              onClick={() =>
                                updateLayer<TextLayer>(selectedLayer.id, { curveAngle: deg }, true)
                              }
                              className={`h-7 rounded-md text-[10.5px] font-medium cursor-pointer border ${
                                (selectedLayer.curveAngle || 0) === deg
                                  ? 'bg-[#C8A355] border-[#C8A355] text-[#141619]'
                                  : 'bg-[var(--st-surface)] border-[var(--st-border)] text-[var(--st-text-soft)]'
                              }`}
                            >
                              {deg === 0
                                ? lang === 'bn'
                                  ? 'সোজা'
                                  : 'Flat'
                                : deg > 0
                                  ? lang === 'bn'
                                    ? 'উপরে ∩'
                                    : 'Arch ∩'
                                  : lang === 'bn'
                                    ? 'নিচে ∪'
                                    : 'Smile ∪'}
                            </button>
                          ))}
                        </div>
                      </div>

                      {selectedLayer.useGradient && (
                        <div className="space-y-2 p-2.5 rounded-lg bg-[var(--st-elev)]">
                          <div className="grid grid-cols-3 gap-1.5">
                            {TEXT_GRADIENT_PRESETS.map((gp) => (
                              <button
                                key={gp.id}
                                type="button"
                                onClick={() =>
                                  updateLayer<TextLayer>(
                                    selectedLayer.id,
                                    { color: gp.from, gradientEnd: gp.to },
                                    true,
                                  )
                                }
                                className="h-7 rounded-md text-[10.5px] font-semibold text-[#141619] cursor-pointer"
                                style={{ background: `linear-gradient(135deg, ${gp.from}, ${gp.to})` }}
                              >
                                {gp.label}
                              </button>
                            ))}
                          </div>
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-[var(--st-text-muted)]">{lang === 'bn' ? 'শেষ রং' : 'End Color'}</span>
                            <input
                              type="color"
                              value={selectedLayer.gradientEnd}
                              onChange={(e) =>
                                updateLayer<TextLayer>(selectedLayer.id, { gradientEnd: e.target.value })
                              }
                              className="w-7 h-5 bg-transparent cursor-pointer"
                            />
                          </div>
                        </div>
                      )}

                      {selectedLayer.strokeEnabled && (
                        <div className="space-y-2 p-2.5 rounded-lg bg-[var(--st-elev)]">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-[var(--st-text-muted)]">{lang === 'bn' ? 'আউটলাইন রং' : 'Outline Color'}</span>
                            <input
                              type="color"
                              value={selectedLayer.strokeColor}
                              onChange={(e) =>
                                updateLayer<TextLayer>(selectedLayer.id, { strokeColor: e.target.value })
                              }
                              className="w-7 h-5 bg-transparent cursor-pointer"
                            />
                          </div>
                          <StudioSlider
                            label={lang === 'bn' ? 'পুরুত্ব' : 'Width'}
                            value={selectedLayer.strokeWidth}
                            min={1}
                            max={18}
                            suffix="px"
                            onChange={(v) =>
                              updateLayer<TextLayer>(selectedLayer.id, { strokeWidth: v })
                            }
                          />
                        </div>
                      )}

                      {selectedLayer.shadowEnabled && (
                        <div className="space-y-2 p-2.5 rounded-lg bg-[var(--st-elev)]">
                          <StudioSlider
                            label={lang === 'bn' ? 'শ্যাডো সফটনেস' : 'Shadow Blur'}
                            value={selectedLayer.shadowBlur}
                            min={0}
                            max={36}
                            suffix="px"
                            onChange={(v) =>
                              updateLayer<TextLayer>(selectedLayer.id, { shadowBlur: v })
                            }
                          />
                        </div>
                      )}

                      {selectedLayer.bgEnabled && (
                        <div className="space-y-2 p-2.5 rounded-lg bg-[var(--st-elev)]">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="text-[var(--st-text-muted)]">{lang === 'bn' ? 'বক্সের রং' : 'Box Color'}</span>
                            <input
                              type="color"
                              value={selectedLayer.bgColor}
                              onChange={(e) =>
                                updateLayer<TextLayer>(selectedLayer.id, { bgColor: e.target.value })
                              }
                              className="w-7 h-5 bg-transparent cursor-pointer"
                            />
                          </div>
                          <StudioSlider
                            label={lang === 'bn' ? 'প্যাডিং' : 'Padding'}
                            value={selectedLayer.bgPadding}
                            min={4}
                            max={42}
                            suffix="px"
                            onChange={(v) =>
                              updateLayer<TextLayer>(selectedLayer.id, { bgPadding: v })
                            }
                          />
                          <StudioSlider
                            label={lang === 'bn' ? 'রাউন্ড' : 'Radius'}
                            value={selectedLayer.bgRadius}
                            min={0}
                            max={80}
                            suffix="px"
                            onChange={(v) =>
                              updateLayer<TextLayer>(selectedLayer.id, { bgRadius: v })
                            }
                          />
                        </div>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="text-center text-[var(--st-text-muted)] py-4">
                    {lang === 'bn'
                      ? 'উপর থেকে যেকোনো স্টাইল বেছে নিন অথবা ক্যানভাসের টেক্সট সিলেক্ট করুন'
                      : 'Pick a style above or select a text layer'}
                  </p>
                )}
              </div>
            )}

            {/* ==================== PRICE BADGE ==================== */}
            {activeTab === 'badge' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-1.5">
                  {PRICE_BADGE_VARIANTS.map((v) => {
                    const active = selectedLayer?.type === 'badge' && selectedLayer.variant === v.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => {
                          if (selectedLayer?.type === 'badge') {
                            updateLayer<BadgeLayer>(
                              selectedLayer.id,
                              {
                                variant: v.id,
                                bgColor: v.defaultBg,
                                accentColor: v.defaultAccent,
                                textColor: v.defaultText,
                              },
                              true,
                            );
                          } else {
                            handleAddBadge(v.id);
                          }
                        }}
                        className={`h-11 px-2.5 rounded-lg border text-[11px] font-medium flex items-center gap-2 cursor-pointer transition-colors ${
                          active
                            ? 'border-[#C8A355] bg-[var(--st-gold-soft)] text-[var(--st-text)]'
                            : 'border-[var(--st-border)] bg-[var(--st-elev)] text-[var(--st-text-soft)] hover:border-[var(--st-border-strong)]'
                        }`}
                      >
                        <span
                          className="px-1.5 py-0.5 rounded text-[9px] font-bold shrink-0 border"
                          style={{
                            backgroundColor: v.defaultBg,
                            borderColor: v.defaultAccent,
                            color: v.defaultText,
                          }}
                        >
                          ৳350
                        </span>
                        <span className="truncate">{lang === 'bn' ? v.labelBn : v.labelEn}</span>
                      </button>
                    );
                  })}
                </div>

                {selectedLayer?.type === 'badge' && (
                  <div className="space-y-3 pt-3 border-t border-[var(--st-border)]">
                    <button
                      type="button"
                      onClick={() => setQuickEditBadgeId(selectedLayer.id)}
                      className="w-full h-9 rounded-lg bg-[#2D70E8] hover:bg-[#1D57C2] text-white text-[11.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>{lang === 'bn' ? 'দাম ও স্টাইল এডিট (+ / −)' : 'Quick Price Editor (+ / −)'}</span>
                    </button>
                    <div className="grid grid-cols-3 gap-1.5">
                      <div>
                        <label className="text-[10.5px] text-[var(--st-text-muted)]">
                          {lang === 'bn' ? 'দাম' : 'Price'}
                        </label>
                        <input
                          value={selectedLayer.price}
                          onChange={(e) =>
                            updateLayer<BadgeLayer>(selectedLayer.id, { price: e.target.value })
                          }
                          className="w-full h-8 px-2 mt-0.5 rounded-lg bg-[var(--st-elev)] border border-[var(--st-border)] text-xs text-[var(--st-text)] tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="text-[10.5px] text-[var(--st-text-muted)]">
                          {lang === 'bn' ? 'আগের দাম' : 'Old Price'}
                        </label>
                        <input
                          value={selectedLayer.oldPrice}
                          onChange={(e) =>
                            updateLayer<BadgeLayer>(selectedLayer.id, { oldPrice: e.target.value })
                          }
                          className="w-full h-8 px-2 mt-0.5 rounded-lg bg-[var(--st-elev)] border border-[var(--st-border)] text-xs text-[var(--st-text)] tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="text-[10.5px] text-[var(--st-text-muted)]">
                          {lang === 'bn' ? 'মুদ্রা' : 'Symbol'}
                        </label>
                        <input
                          value={selectedLayer.currency}
                          onChange={(e) =>
                            updateLayer<BadgeLayer>(selectedLayer.id, { currency: e.target.value })
                          }
                          className="w-full h-8 px-2 mt-0.5 rounded-lg bg-[var(--st-elev)] border border-[var(--st-border)] text-xs text-[var(--st-text)]"
                        />
                      </div>
                    </div>

                    {/* Quick Price Tap Row */}
                    <div className="flex flex-wrap gap-1">
                      {QUICK_PRICE_PRESETS.map((p) => (
                        <button
                          key={p}
                          type="button"
                          onClick={() => updateLayer<BadgeLayer>(selectedLayer.id, { price: p }, true)}
                          className="px-2 py-1 rounded-md bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] text-[10.5px] tabular-nums text-[var(--st-text-soft)] cursor-pointer"
                        >
                          ৳{p}
                        </button>
                      ))}
                    </div>

                    <div>
                      <label className="text-[10.5px] text-[var(--st-text-muted)]">
                        {lang === 'bn' ? 'ট্যাগ লেবেল' : 'Badge Label'}
                      </label>
                      <input
                        value={selectedLayer.label}
                        onChange={(e) =>
                          updateLayer<BadgeLayer>(selectedLayer.id, { label: e.target.value })
                        }
                        placeholder="SAVE 20%"
                        className="w-full h-8 px-2 mt-0.5 rounded-lg bg-[var(--st-elev)] border border-[var(--st-border)] text-xs text-[var(--st-text)]"
                      />
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {QUICK_BADGE_LABELS.map((lbl) => (
                          <button
                            key={lbl || 'none'}
                            type="button"
                            onClick={() => updateLayer<BadgeLayer>(selectedLayer.id, { label: lbl }, true)}
                            className="px-2 py-0.5 rounded bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] text-[10px] text-[var(--st-text-muted)] cursor-pointer"
                          >
                            {lbl || (lang === 'bn' ? 'ফাঁকা' : 'None')}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <label className="flex items-center justify-between bg-[var(--st-elev)] border border-[var(--st-border)] px-2.5 py-1.5 rounded-lg cursor-pointer">
                        <span className="text-[10.5px] text-[var(--st-text-muted)]">BG</span>
                        <input
                          type="color"
                          value={selectedLayer.bgColor}
                          onChange={(e) =>
                            updateLayer<BadgeLayer>(selectedLayer.id, { bgColor: e.target.value })
                          }
                          className="w-5 h-5 bg-transparent cursor-pointer"
                        />
                      </label>
                      <label className="flex items-center justify-between bg-[var(--st-elev)] border border-[var(--st-border)] px-2.5 py-1.5 rounded-lg cursor-pointer">
                        <span className="text-[10.5px] text-[var(--st-text-muted)]">Border</span>
                        <input
                          type="color"
                          value={selectedLayer.accentColor}
                          onChange={(e) =>
                            updateLayer<BadgeLayer>(selectedLayer.id, { accentColor: e.target.value })
                          }
                          className="w-5 h-5 bg-transparent cursor-pointer"
                        />
                      </label>
                      <label className="flex items-center justify-between bg-[var(--st-elev)] border border-[var(--st-border)] px-2.5 py-1.5 rounded-lg cursor-pointer">
                        <span className="text-[10.5px] text-[var(--st-text-muted)]">Text</span>
                        <input
                          type="color"
                          value={selectedLayer.textColor}
                          onChange={(e) =>
                            updateLayer<BadgeLayer>(selectedLayer.id, { textColor: e.target.value })
                          }
                          className="w-5 h-5 bg-transparent cursor-pointer"
                        />
                      </label>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ==================== STICKERS / BOUTIQUE SEALS ==================== */}
            {activeTab === 'stickers' && (
              <div className="space-y-4">
                <div>
                  <SectionLabel>{lang === 'bn' ? 'প্রিমিয়াম স্টিকার ও সিল' : 'Boutique Stickers'}</SectionLabel>
                  <div className="grid grid-cols-3 gap-1.5">
                    {STICKER_CATALOG.map((stk) => (
                      <button
                        key={stk.id}
                        type="button"
                        onClick={() => handleAddSticker(stk.id)}
                        className="p-2 rounded-xl bg-[var(--st-elev)] border border-[var(--st-border)] hover:border-[#C8A355]/70 flex flex-col items-center gap-1 cursor-pointer transition-colors"
                      >
                        <div className="h-9 flex items-center justify-center">
                          <StickerThumbGlyph
                            kind={stk.id}
                            color={stk.defaultColor}
                            accent={stk.defaultAccent}
                          />
                        </div>
                        <span className="text-[9.5px] text-[var(--st-text-soft)] font-medium truncate w-full text-center">
                          {lang === 'bn' ? stk.labelBn : stk.labelEn}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                {selectedLayer?.type === 'sticker' && (
                  <div className="pt-3 border-t border-[var(--st-border)] space-y-3">
                    <SectionLabel>{lang === 'bn' ? 'সিলেক্টেড স্টিকার কন্ট্রোল' : 'Edit Selected Sticker'}</SectionLabel>
                    {selectedLayer.kind !== 'crescent-star' &&
                      selectedLayer.kind !== 'botanical-leaf' &&
                      selectedLayer.kind !== 'five-star' && (
                        <div>
                          <div className="text-[10.5px] text-[var(--st-text-muted)] mb-1">
                            {lang === 'bn' ? 'স্টিকার লেখা' : 'Sticker Text'}
                          </div>
                          <input
                            type="text"
                            value={selectedLayer.text}
                            onChange={(e) =>
                              updateLayer<StickerLayer>(selectedLayer.id, { text: e.target.value })
                            }
                            className="w-full h-9 px-2.5 rounded-lg bg-[var(--st-elev)] border border-[var(--st-border)] text-xs text-[var(--st-text)] focus:outline-none focus:border-[#C8A355]"
                          />
                        </div>
                      )}

                    <div className="space-y-2">
                      <div className="text-[10.5px] font-medium text-[var(--st-text-muted)]">
                        {lang === 'bn' ? 'মূল রঙ' : 'Main Color'}
                      </div>
                      <div className="grid grid-cols-6 gap-1.5">
                        {QUICK_COLOR_SWATCHES.slice(0, 6).map((sw) => (
                          <button
                            key={`sk-${sw.hex}`}
                            type="button"
                            title={sw.name}
                            onClick={() =>
                              updateLayer<StickerLayer>(selectedLayer.id, { color: sw.hex }, true)
                            }
                            style={{ backgroundColor: sw.hex }}
                            className={`h-6 rounded-md border cursor-pointer ${
                              toSafeHexColor(selectedLayer.color).toLowerCase() === sw.hex.toLowerCase()
                                ? 'border-[#C8A355] ring-2 ring-[#C8A355]/75'
                                : 'border-white/25'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                    <div className="space-y-2">
                      <div className="text-[10.5px] font-medium text-[var(--st-text-muted)]">
                        {lang === 'bn' ? 'অ্যাকসেন্ট রঙ' : 'Accent Color'}
                      </div>
                      <div className="grid grid-cols-6 gap-1.5">
                        {QUICK_COLOR_SWATCHES.slice(0, 6).map((sw) => (
                          <button
                            key={`ska-${sw.hex}`}
                            type="button"
                            title={sw.name}
                            onClick={() =>
                              updateLayer<StickerLayer>(selectedLayer.id, { accentColor: sw.hex }, true)
                            }
                            style={{ backgroundColor: sw.hex }}
                            className={`h-6 rounded-md border cursor-pointer ${
                              toSafeHexColor(selectedLayer.accentColor).toLowerCase() === sw.hex.toLowerCase()
                                ? 'border-[#C8A355] ring-2 ring-[#C8A355]/75'
                                : 'border-white/25'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="flex items-center justify-between px-2.5 py-2 rounded-lg bg-[var(--st-elev)] border border-[var(--st-border)] text-[11px] cursor-pointer">
                        <span className="text-[var(--st-text-soft)]">{lang === 'bn' ? 'মূল রং' : 'Color'}</span>
                        <input
                          type="color"
                          value={toSafeHexColor(selectedLayer.color, '#114A31')}
                          onChange={(e) =>
                            updateLayer<StickerLayer>(selectedLayer.id, { color: e.target.value })
                          }
                          className="w-6 h-5 bg-transparent cursor-pointer border-0 p-0"
                        />
                      </label>
                      <label className="flex items-center justify-between px-2.5 py-2 rounded-lg bg-[var(--st-elev)] border border-[var(--st-border)] text-[11px] cursor-pointer">
                        <span className="text-[var(--st-text-soft)]">{lang === 'bn' ? 'অ্যাকসেন্ট' : 'Accent'}</span>
                        <input
                          type="color"
                          value={toSafeHexColor(selectedLayer.accentColor, '#C8A355')}
                          onChange={(e) =>
                            updateLayer<StickerLayer>(selectedLayer.id, { accentColor: e.target.value })
                          }
                          className="w-6 h-5 bg-transparent cursor-pointer border-0 p-0"
                        />
                      </label>
                    </div>

                    <StudioSlider
                      label={lang === 'bn' ? 'সাইজ' : 'Size'}
                      value={Math.round(selectedLayer.widthFrac * 100)}
                      min={6}
                      max={55}
                      suffix="%"
                      onChange={(v) =>
                        updateLayer<StickerLayer>(selectedLayer.id, { widthFrac: v / 100 })
                      }
                    />
                    <StudioSlider
                      label={lang === 'bn' ? 'ঘোরানো (Rotation)' : 'Rotation'}
                      value={Math.round(selectedLayer.rotation)}
                      min={-180}
                      max={180}
                      suffix="°"
                      onChange={(v) =>
                        updateLayer<StickerLayer>(selectedLayer.id, { rotation: v })
                      }
                    />
                    <StudioSlider
                      label={lang === 'bn' ? 'স্ট্রোক' : 'Stroke'}
                      value={selectedLayer.strokeWidth || 0}
                      min={0}
                      max={14}
                      suffix="px"
                      onChange={(v) =>
                        updateLayer<StickerLayer>(selectedLayer.id, { strokeWidth: v })
                      }
                    />

                    <label className="flex items-center justify-between py-1 cursor-pointer">
                      <span className="text-[var(--st-text-soft)]">
                        {lang === 'bn' ? 'ড্রপ শ্যাডো' : 'Drop Shadow'}
                      </span>
                      <input
                        type="checkbox"
                        checked={selectedLayer.shadowEnabled}
                        onChange={(e) =>
                          updateLayer<StickerLayer>(
                            selectedLayer.id,
                            { shadowEnabled: e.target.checked },
                            true,
                          )
                        }
                        className="w-4 h-4 accent-[#166241]"
                      />
                    </label>
                  </div>
                )}
              </div>
            )}

            {/* ==================== ELEMENTS / LOGOS / SHAPES ==================== */}
            {activeTab === 'add' && (
              <div className="space-y-4">
                {selectedLayer?.type === 'logo' && renderLogoColorControls(selectedLayer)}
                {selectedLayer?.type === 'shape' && renderShapeColorControls(selectedLayer)}
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-14 rounded-lg bg-[var(--st-elev)] hover:border-[#C8A355]/60 border border-[var(--st-border)] flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors"
                  >
                    <ImagePlus className="w-4 h-4 text-[#C8A355]" />
                    <span className="text-[11px] font-medium text-[var(--st-text)]">
                      {lang === 'bn' ? 'ছবি আপলোড' : 'Upload Photo'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddText()}
                    className="h-14 rounded-lg bg-[var(--st-elev)] hover:border-[#C8A355]/60 border border-[var(--st-border)] flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors"
                  >
                    <Type className="w-4 h-4 text-[var(--st-text)]" />
                    <span className="text-[11px] font-medium text-[var(--st-text)]">
                      {lang === 'bn' ? 'নতুন টেক্সট' : 'Add Text'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddBadge('emerald-pill')}
                    className="h-14 rounded-lg bg-[var(--st-elev)] hover:border-[#C8A355]/60 border border-[var(--st-border)] flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors"
                  >
                    <Tag className="w-4 h-4 text-[#C8A355]" />
                    <span className="text-[11px] font-medium text-[var(--st-text)]">
                      {lang === 'bn' ? 'প্রাইস ব্যাজ' : 'Price Badge'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('stickers')}
                    className="h-14 rounded-lg bg-[var(--st-elev)] hover:border-[#C8A355]/60 border border-[var(--st-border)] flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors"
                  >
                    <Sparkles className="w-4 h-4 text-[#C8A355]" />
                    <span className="text-[11px] font-medium text-[var(--st-text)]">
                      {lang === 'bn' ? 'স্টিকার ও সিল' : 'Stickers'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => customLogoInputRef.current?.click()}
                    className="col-span-2 h-11 rounded-lg bg-[var(--st-elev)] hover:border-[#C8A355]/60 border border-[var(--st-border)] flex items-center justify-center gap-2 cursor-pointer transition-colors"
                  >
                    <Upload className="w-4 h-4 text-[var(--st-text-muted)]" />
                    <span className="text-[11px] font-medium text-[var(--st-text)]">
                      {lang === 'bn' ? 'কাস্টম লোগো আপলোড' : 'Upload Custom Logo'}
                    </span>
                  </button>
                </div>

                <div className="pt-3 border-t border-[var(--st-border)]">
                  <SectionLabel>{lang === 'bn' ? 'SheVeils লোগো' : 'Brand Logos'}</SectionLabel>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleAddLogo('dark')}
                      className="h-12 rounded-lg bg-[#F8F4EA] border border-white/10 flex items-center justify-center px-3 cursor-pointer hover:opacity-90"
                    >
                      <img
                        src="/assets/catalog/sheveils-logo-dark.png"
                        alt="SheVeils Dark Logo"
                        className="h-6 object-contain"
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAddLogo('light')}
                      className="h-12 rounded-lg bg-[#0D3F2A] border border-[var(--st-border-strong)] flex items-center justify-center px-3 cursor-pointer hover:opacity-90"
                    >
                      <img
                        src="/assets/catalog/sheveils-logo-light.png"
                        alt="SheVeils Light Logo"
                        className="h-6 object-contain"
                      />
                    </button>
                  </div>
                  <p className="mt-1.5 text-[10px] text-[var(--st-text-muted)]">
                    {lang === 'bn'
                      ? 'লোগো যোগ করে যেকোনো রঙ বা গোল্ড ফয়েল গ্রেডিয়েন্ট বদলাতে পারবেন।'
                      : 'Select any logo on canvas to recolor or apply metallic foil gradients.'}
                  </p>
                </div>

                <div className="pt-3 border-t border-[var(--st-border)]">
                  <SectionLabel>{lang === 'bn' ? 'শেপ ও ডেকোরেশন' : 'Shapes & Accents'}</SectionLabel>
                  <div className="grid grid-cols-2 gap-1.5">
                    {SHAPE_OPTIONS.map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => handleAddShape(s.id)}
                        className="h-9 px-3 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] text-[var(--st-text-soft)] font-medium text-[11px] text-left cursor-pointer"
                      >
                        + {lang === 'bn' ? s.bn : s.en}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* ==================== BG REMOVE & MANUAL ERASER ==================== */}
            {activeTab === 'eraser' && (
              <div className="space-y-4">
                {selectedLayer?.type !== 'image' ? (
                  <p className="text-center text-[var(--st-text-muted)] py-8">
                    {lang === 'bn'
                      ? 'BG রিমুভ / ইরেজার ব্যবহার করতে প্রথমে একটি ছবি লেয়ার সিলেক্ট করুন'
                      : 'Select an image layer to use BG Remove & Eraser'}
                  </p>
                ) : (
                  <>
                    {/* AI & Smart BG Removal */}
                    {renderBgRemoveControls(selectedLayer)}

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[10.5px] font-medium text-[var(--st-text-muted)]">
                        <span>{lang === 'bn' ? 'ম্যানুয়াল ব্রাশ (প্রয়োজনে চালু করুন)' : 'Manual Brush (Tap to activate)'}</span>
                        <span className={eraserBrushArmed ? 'text-red-400 font-semibold' : 'text-emerald-500 font-semibold'}>
                          {eraserBrushArmed
                            ? lang === 'bn'
                              ? 'ব্রাশ চালু'
                              : 'Brush ON'
                            : lang === 'bn'
                              ? 'মুভ মোড (নিরাপদ)'
                              : 'Move Mode'}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEraserBrushArmed(false)}
                          className={`h-10 rounded-lg font-medium flex items-center justify-center gap-1 cursor-pointer border text-[11px] ${
                            !eraserBrushArmed
                              ? 'bg-[#2D70E8] border-[#2D70E8] text-white'
                              : 'bg-[var(--st-elev)] border-[var(--st-border)] text-[var(--st-text-muted)]'
                          }`}
                        >
                          <Move className="w-3.5 h-3.5" />
                          <span>{lang === 'bn' ? 'মুভ (বন্ধ)' : 'Move'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMagnifier((prev) => ({ ...prev, enabled: false }));
                            setBrushMode('erase');
                            setEraserBrushArmed(true);
                          }}
                          className={`h-10 rounded-lg font-medium flex items-center justify-center gap-1 cursor-pointer border text-[11px] ${
                            eraserBrushArmed && brushMode === 'erase'
                              ? 'bg-[#B84242] border-[#B84242] text-white'
                              : 'bg-[var(--st-elev)] border-[var(--st-border)] text-[var(--st-text-muted)]'
                          }`}
                        >
                          <Eraser className="w-3.5 h-3.5" />
                          <span>{lang === 'bn' ? 'মুছুন' : 'Erase'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMagnifier((prev) => ({ ...prev, enabled: false }));
                            setBrushMode('restore');
                            setEraserBrushArmed(true);
                          }}
                          className={`h-10 rounded-lg font-medium flex items-center justify-center gap-1 cursor-pointer border text-[11px] ${
                            eraserBrushArmed && brushMode === 'restore'
                              ? 'bg-[#166241] border-[#166241] text-white'
                              : 'bg-[var(--st-elev)] border-[var(--st-border)] text-[var(--st-text-muted)]'
                          }`}
                        >
                          <Paintbrush className="w-3.5 h-3.5" />
                          <span>{lang === 'bn' ? 'ফিরিয়ে আনুন' : 'Restore'}</span>
                        </button>
                      </div>
                    </div>

                    {eraserBrushArmed && (
                      <div className="space-y-3">
                        <StudioSlider
                          label={lang === 'bn' ? 'ব্রাশ সাইজ' : 'Brush Size'}
                          value={brushSize}
                          min={8}
                          max={160}
                          suffix="px"
                          onChange={setBrushSize}
                        />
                        <StudioSlider
                          label={lang === 'bn' ? 'সফটনেস' : 'Softness'}
                          value={brushSoftness}
                          min={0}
                          max={95}
                          suffix="%"
                          onChange={setBrushSoftness}
                        />
                        <StudioSlider
                          label={lang === 'bn' ? 'শক্তি (Opacity)' : 'Opacity'}
                          value={brushOpacity}
                          min={10}
                          max={100}
                          suffix="%"
                          onChange={setBrushOpacity}
                        />
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        liveMaskCanvasRef.current = null;
                        liveMaskLayerIdRef.current = null;
                        setEraserBrushArmed(false);
                        updateLayer<ImageLayer>(selectedLayer.id, { maskDataUrl: null }, true);
                        showToast(lang === 'bn' ? 'ইরেজার মাস্ক রিসেট হয়েছে' : 'Mask reset');
                      }}
                      className="w-full h-9 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] text-[var(--st-text-soft)] font-medium cursor-pointer"
                    >
                      {lang === 'bn' ? 'সম্পূর্ণ ছবি ফিরিয়ে আনুন' : 'Reset Mask'}
                    </button>
                  </>
                )}
              </div>
            )}

            {/* ==================== RAZOR-SHARP MAGNIFIER LOUPE ==================== */}
            {activeTab === 'magnifier' && (
              <div className="space-y-4">
                <div className="p-3 rounded-xl bg-[var(--st-elev)] border border-[var(--st-border)] space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[var(--st-text)]">
                      {lang === 'bn' ? 'ক্রিস্প ডিটেল লুপ' : 'HD Detail Loupe'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setMagnifier((prev) => ({ ...prev, enabled: !prev.enabled }))}
                      className={`px-3 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                        magnifier.enabled
                          ? 'bg-[#C8A355] text-[#141619]'
                          : 'bg-[var(--st-elev)] text-[var(--st-text-muted)]'
                      }`}
                    >
                      {magnifier.enabled
                        ? lang === 'bn'
                          ? 'চালু'
                          : 'ON'
                        : lang === 'bn'
                          ? 'বন্ধ'
                          : 'OFF'}
                    </button>
                  </div>
                  <p className="text-[11px] text-[var(--st-text-muted)] leading-relaxed">
                    {lang === 'bn'
                      ? 'রিয়েল-টাইম ভেক্টর জুম — লেন্সটি ড্র্যাগ করে যেকোনো অংশ একদম শার্পভাবে বড় করুন।'
                      : 'Real-time razor-sharp zoom — drag the lens over any detail.'}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab(selectedLayer?.type === 'image' ? 'image' : 'templates')}
                    className="w-full h-8 rounded-lg bg-[#166241] hover:bg-[#1C754E] text-white text-[11px] font-medium cursor-pointer"
                  >
                    {lang === 'bn' ? 'এডিটিংয়ে ফিরুন (Done)' : 'Done Positioning'}
                  </button>
                </div>

                {/* 6 Premium Loupe Styles */}
                <div>
                  <SectionLabel>{lang === 'bn' ? 'লুপ স্টাইল (৬টি প্রিমিয়াম)' : 'Loupe Style'}</SectionLabel>
                  <div className="grid grid-cols-2 gap-1.5">
                    {MAGNIFIER_STYLES.map((st) => {
                      const activeStyle: MagnifierStyle =
                        magnifier.style ||
                        (magnifier.shape === 'rounded'
                          ? 'rounded-card'
                          : magnifier.bezel === 'silver'
                            ? 'round-silver'
                            : magnifier.bezel === 'dark'
                              ? 'dark-glass'
                              : 'gold-ring');
                      const active = activeStyle === st.id;
                      return (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() =>
                            setMagnifier((prev) => ({
                              ...prev,
                              style: st.id,
                              shape: st.id === 'rounded-card' ? 'rounded' : 'circle',
                              bezel:
                                st.id === 'round-silver'
                                  ? 'silver'
                                  : st.id === 'dark-glass'
                                    ? 'dark'
                                    : 'gold',
                            }))
                          }
                          className={`p-2 rounded-lg border flex items-center gap-2 cursor-pointer transition-colors ${
                            active
                              ? 'bg-[var(--st-gold-soft)] border-[#C8A355] text-[var(--st-text)]'
                              : 'bg-[var(--st-elev)] border-[var(--st-border)] text-[var(--st-text-muted)] hover:border-[var(--st-border-strong)]'
                          }`}
                        >
                          <span
                            className={`w-6 h-6 shrink-0 border border-white/20 ${
                              st.id === 'rounded-card' ? 'rounded-md' : 'rounded-full'
                            }`}
                            style={{ background: st.swatch }}
                          />
                          <span className="text-[10.5px] font-medium truncate">
                            {lang === 'bn' ? st.labelBn : st.labelEn}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2 border-t border-[var(--st-border)] pt-3">
                  <label className="flex items-center justify-between py-0.5 cursor-pointer">
                    <span className="text-[var(--st-text-soft)]">
                      {lang === 'bn' ? 'এক্সপোর্টেও লেন্স যুক্ত রাখুন' : 'Include in HD export'}
                    </span>
                    <input
                      type="checkbox"
                      checked={magnifier.bakeToExport}
                      onChange={(e) =>
                        setMagnifier((prev) => ({ ...prev, bakeToExport: e.target.checked }))
                      }
                      className="w-4 h-4 accent-[#166241]"
                    />
                  </label>
                  <label className="flex items-center justify-between py-0.5 cursor-pointer">
                    <span className="text-[var(--st-text-soft)]">
                      {lang === 'bn' ? 'মেটালিক হ্যান্ডেল দেখান' : 'Show Handle'}
                    </span>
                    <input
                      type="checkbox"
                      checked={magnifier.showHandle ?? true}
                      onChange={(e) =>
                        setMagnifier((prev) => ({ ...prev, showHandle: e.target.checked }))
                      }
                      className="w-4 h-4 accent-[#166241]"
                    />
                  </label>
                  <label className="flex items-center justify-between py-0.5 cursor-pointer">
                    <span className="text-[var(--st-text-soft)]">
                      {lang === 'bn' ? 'জুম ব্যাজ (যেমন 2.8×)' : 'Show Zoom Badge'}
                    </span>
                    <input
                      type="checkbox"
                      checked={magnifier.showZoomTag ?? true}
                      onChange={(e) =>
                        setMagnifier((prev) => ({ ...prev, showZoomTag: e.target.checked }))
                      }
                      className="w-4 h-4 accent-[#166241]"
                    />
                  </label>
                </div>

                <div className="space-y-3">
                  <StudioSlider
                    label={lang === 'bn' ? 'জুম পাওয়ার' : 'Zoom Power'}
                    value={Number(magnifier.zoom.toFixed(1))}
                    min={1.4}
                    max={5}
                    step={0.1}
                    suffix="×"
                    onChange={(v) => setMagnifier((prev) => ({ ...prev, zoom: v }))}
                  />
                  <StudioSlider
                    label={lang === 'bn' ? 'লেন্সের সাইজ' : 'Lens Size'}
                    value={Math.round(magnifier.sizeFrac * 100)}
                    min={9}
                    max={28}
                    suffix="%"
                    onChange={(v) => setMagnifier((prev) => ({ ...prev, sizeFrac: v / 100 }))}
                  />
                </div>

                <div className="pt-3 border-t border-[var(--st-border)] space-y-2.5">
                  <SectionLabel
                    action={
                      <button
                        type="button"
                        onClick={() =>
                          setMagnifier((prev) => ({ ...prev, srcOffsetX: 0, srcOffsetY: 0 }))
                        }
                        className="text-[10.5px] text-[#C8A355] hover:underline cursor-pointer"
                      >
                        {lang === 'bn' ? 'রিসেট' : 'Reset'}
                      </button>
                    }
                  >
                    {lang === 'bn' ? 'কলআউট টার্গেট অফসেট' : 'Callout Target Offset'}
                  </SectionLabel>
                  <StudioSlider
                    label="X"
                    value={Math.round(magnifier.srcOffsetX * 100)}
                    min={-35}
                    max={35}
                    onChange={(v) => setMagnifier((prev) => ({ ...prev, srcOffsetX: v / 100 }))}
                  />
                  <StudioSlider
                    label="Y"
                    value={Math.round(magnifier.srcOffsetY * 100)}
                    min={-35}
                    max={35}
                    onChange={(v) => setMagnifier((prev) => ({ ...prev, srcOffsetY: v / 100 }))}
                  />
                </div>
              </div>
            )}

            {/* ==================== ARRANGE / POSITION / SHAPE ==================== */}
            {activeTab === 'position' && (
              <div className="space-y-4">
                {selectedLayer?.type === 'logo' && renderLogoColorControls(selectedLayer)}
                {selectedLayer?.type === 'shape' && renderShapeColorControls(selectedLayer)}
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-[var(--st-text-muted)]">
                    {lang === 'bn' ? 'নাজ স্টেপ' : 'Nudge Step'}
                  </span>
                  <div className="flex gap-1">
                    {([1, 5, 15] as const).map((s) => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setNudgeStepPx(s)}
                        className={`px-2.5 py-1 rounded-md text-[10.5px] font-medium tabular-nums cursor-pointer ${
                          nudgeStepPx === s
                            ? 'bg-[#C8A355] text-[#141619]'
                            : 'bg-[var(--st-elev)] text-[var(--st-text-muted)]'
                        }`}
                      >
                        {s}px
                      </button>
                    ))}
                  </div>
                </div>

                {/* Precision D-Pad */}
                <div className="grid grid-cols-3 gap-1.5 max-w-[186px] mx-auto">
                  <div />
                  <button
                    type="button"
                    onClick={() => handleNudge(0, -nudgeStepPx)}
                    className="h-10 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] flex items-center justify-center cursor-pointer"
                  >
                    <ArrowUp className="w-4 h-4" />
                  </button>
                  <div />
                  <button
                    type="button"
                    onClick={() => handleNudge(-nudgeStepPx, 0)}
                    className="h-10 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] flex items-center justify-center cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAlign('cx')}
                    className="h-10 rounded-lg bg-[var(--st-emerald-soft)] border border-[#166241]/60 text-emerald-200 text-[10px] font-semibold cursor-pointer"
                  >
                    MID
                  </button>
                  <button
                    type="button"
                    onClick={() => handleNudge(nudgeStepPx, 0)}
                    className="h-10 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] flex items-center justify-center cursor-pointer"
                  >
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <div />
                  <button
                    type="button"
                    onClick={() => handleNudge(0, nudgeStepPx)}
                    className="h-10 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] flex items-center justify-center cursor-pointer"
                  >
                    <ArrowDown className="w-4 h-4" />
                  </button>
                  <div />
                </div>

                {selectedLayer && (
                  <>
                    <div className="grid grid-cols-6 gap-1">
                      <button type="button" onClick={() => handleAlign('left')} title="Left" className="h-8 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] flex items-center justify-center cursor-pointer"><AlignLeft className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => handleAlign('cx')} title="Center X" className="h-8 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] flex items-center justify-center cursor-pointer"><AlignCenterHorizontal className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => handleAlign('right')} title="Right" className="h-8 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] flex items-center justify-center cursor-pointer"><AlignRight className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => handleAlign('top')} title="Top" className="h-8 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] text-[10px] font-semibold cursor-pointer">T</button>
                      <button type="button" onClick={() => handleAlign('cy')} title="Middle Y" className="h-8 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] flex items-center justify-center cursor-pointer"><AlignCenterVertical className="w-3.5 h-3.5" /></button>
                      <button type="button" onClick={() => handleAlign('bottom')} title="Bottom" className="h-8 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] text-[10px] font-semibold cursor-pointer">B</button>
                    </div>

                    <div className="space-y-3 pt-2 border-t border-[var(--st-border)]">
                      <StudioSlider
                        label={lang === 'bn' ? 'সাইজ (Scale)' : 'Scale'}
                        value={Math.round(selectedLayer.scale * 100)}
                        min={20}
                        max={280}
                        suffix="%"
                        onChange={(v) => updateLayer(selectedLayer.id, { scale: v / 100 })}
                      />
                      <StudioSlider
                        label={lang === 'bn' ? 'ঘোরান (Rotate)' : 'Rotate'}
                        value={selectedLayer.rotation}
                        min={-180}
                        max={180}
                        suffix="°"
                        onChange={(v) => updateLayer(selectedLayer.id, { rotation: v })}
                      />
                      <StudioSlider
                        label={lang === 'bn' ? 'অপাসিটি' : 'Opacity'}
                        value={Math.round(selectedLayer.opacity * 100)}
                        min={10}
                        max={100}
                        suffix="%"
                        onChange={(v) => updateLayer(selectedLayer.id, { opacity: v / 100 })}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-2">
                      <button
                        type="button"
                        onClick={handleDuplicateSelected}
                        className="h-9 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'কপি' : 'Duplicate'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteLayer(selectedLayer.id)}
                        className="h-9 rounded-lg bg-[#B84242]/18 hover:bg-[#B84242]/30 border border-[#B84242]/40 text-[var(--st-danger)] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>{lang === 'bn' ? 'মুছুন' : 'Delete'}</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* ==================== LAYERS STACK ==================== */}
            {activeTab === 'layers' && (
              <div className="space-y-1.5">
                {doc.layers.length === 0 ? (
                  <p className="text-center text-[var(--st-text-muted)] py-8">
                    {lang === 'bn' ? 'কোনো লেয়ার নেই' : 'No layers yet'}
                  </p>
                ) : (
                  [...doc.layers].reverse().map((layer) => {
                    const active = layer.id === selectedId;
                    const TypeIcon =
                      layer.type === 'image'
                        ? ImageIcon
                        : layer.type === 'text'
                          ? Type
                          : layer.type === 'badge'
                            ? Tag
                            : layer.type === 'shape'
                              ? Shapes
                              : layer.type === 'sticker'
                                ? Sparkles
                                : LayoutTemplate;
                    return (
                      <div
                        key={layer.id}
                        onClick={() => setSelectedId(layer.id)}
                        className={`px-2.5 py-2 rounded-lg border flex items-center gap-2 cursor-pointer transition-colors ${
                          active
                            ? 'bg-[var(--st-emerald-soft)] border-[#C8A355]/65 text-[var(--st-text)]'
                            : 'bg-[var(--st-elev)] border-[var(--st-border)] text-[var(--st-text-soft)] hover:border-[var(--st-border-strong)]'
                        }`}
                      >
                        <TypeIcon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#C8A355]' : 'text-[var(--st-text-muted)]'}`} />
                        <div className="flex-1 min-w-0">
                          <div className="font-medium truncate text-[11.5px]">
                            {layer.name || layer.type}
                          </div>
                          <div className="text-[9.5px] text-[var(--st-text-muted)] capitalize">{layer.type}</div>
                        </div>
                        <button type="button" title="Bring to front" onClick={(e) => { e.stopPropagation(); handleMoveLayerOrder(layer.id, 'front'); }} className="p-1 hover:bg-[var(--st-elev-hover)] rounded cursor-pointer"><ArrowUpToLine className="w-3 h-3" /></button>
                        <button type="button" title="Send to back" onClick={(e) => { e.stopPropagation(); handleMoveLayerOrder(layer.id, 'back'); }} className="p-1 hover:bg-[var(--st-elev-hover)] rounded cursor-pointer"><ArrowDownToLine className="w-3 h-3" /></button>
                        <button type="button" onClick={(e) => { e.stopPropagation(); updateLayer(layer.id, { visible: !layer.visible }); }} className="p-1 hover:bg-[var(--st-elev-hover)] rounded cursor-pointer">
                          {layer.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5 opacity-40" />}
                        </button>
                        <button type="button" onClick={(e) => { e.stopPropagation(); updateLayer(layer.id, { locked: !layer.locked }); }} className="p-1 hover:bg-[var(--st-elev-hover)] rounded cursor-pointer">
                          {layer.locked ? <Lock className="w-3.5 h-3.5 text-[#C8A355]" /> : <Unlock className="w-3.5 h-3.5 opacity-45" />}
                        </button>
                        <button type="button" onClick={(e) => { e.stopPropagation(); handleDeleteLayer(layer.id); }} className="p-1 hover:bg-[#B84242]/25 text-[var(--st-danger)] rounded cursor-pointer">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            )}

            {/* ==================== AI LABEL REMOVER ==================== */}
            {activeTab === 'ai-clean' && (
              <div className="space-y-3.5">
                <div className="p-3 rounded-xl bg-[var(--st-elev)] border border-[var(--st-border)] space-y-2.5">
                  <div className="flex items-center gap-1.5 font-semibold text-[var(--st-gold)]">
                    <ShieldCheck className="w-4 h-4 text-[#C8A355]" />
                    <span>
                      {lang === 'bn'
                        ? 'AI ও লুকানো ডেটা ক্লিনার'
                        : 'AI & Hidden Data Cleaner'}
                    </span>
                  </div>

                  {/* Lossless vs Deep Clean Mode Toggle */}
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleAiModeSwitch('lossless')}
                      className={`h-8 rounded-lg text-[10.5px] font-semibold border cursor-pointer transition-colors ${
                        aiMode === 'lossless'
                          ? 'bg-[#2D70E8] border-[#2D70E8] text-white'
                          : 'bg-[var(--st-surface)] border-[var(--st-border)] text-[var(--st-text-muted)]'
                      }`}
                    >
                      {lang === 'bn' ? 'লসলেস (আসল কোয়ালিটি)' : 'Lossless Binary'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAiModeSwitch('deep')}
                      className={`h-8 rounded-lg text-[10.5px] font-semibold border cursor-pointer transition-colors ${
                        aiMode === 'deep'
                          ? 'bg-[#166241] border-[#166241] text-white'
                          : 'bg-[var(--st-surface)] border-[var(--st-border)] text-[var(--st-text-muted)]'
                      }`}
                    >
                      {lang === 'bn' ? 'ডীপ ক্লিন (রিসেভ)' : 'Deep Clean'}
                    </button>
                  </div>

                  <p className="text-[10.5px] text-[var(--st-text-muted)] leading-relaxed">
                    {aiMode === 'deep'
                      ? lang === 'bn'
                        ? 'ডীপ ক্লিন: নতুন ফ্রেশ ফাইল তৈরি করে সব C2PA, প্রম্পট, EXIF, XMP, WebP/PNG প্রাইভেট চাঙ্ক ও শেষের লুকানো বাইট সম্পূর্ণ মুছে ফেলে।'
                        : 'Deep Clean: Re-encodes fresh pixels to wipe C2PA, prompts, EXIF, XMP, private chunks, and trailing hidden bytes completely.'
                      : lang === 'bn'
                        ? 'লসলেস: পিক্সেল পরিবর্তন ছাড়াই C2PA, প্রম্পট, EXIF, XMP, IPTC ও ছবির শেষে লুকানো ডেটা সরিয়ে দেয়।'
                        : 'Lossless: Strips C2PA, prompts, EXIF, XMP, IPTC, and trailing hidden bytes without touching pixels.'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => aiInputRef.current?.click()}
                  className="w-full h-16 rounded-xl border border-dashed border-white/20 hover:border-[#C8A355] bg-[var(--st-elev)]/60 flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors"
                >
                  <Upload className="w-4 h-4 text-[#C8A355]" />
                  <span className="font-medium text-[var(--st-text-soft)] text-[11.5px]">
                    {aiFile
                      ? lang === 'bn'
                        ? 'অন্য ছবি বেছে নিন'
                        : 'Pick Another Image'
                      : lang === 'bn'
                        ? 'PNG · JPEG · WebP ছবি বেছে নিন'
                        : 'Select PNG · JPEG · WebP'}
                  </span>
                </button>

                {aiBusy && (
                  <div className="py-3 flex items-center justify-center gap-2 text-[var(--st-text-muted)]">
                    <Loader2 className="w-4 h-4 animate-spin text-[#C8A355]" />
                    <span>
                      {aiMode === 'deep'
                        ? lang === 'bn'
                          ? 'ডীপ স্ক্যান ও রিসেভ হচ্ছে...'
                          : 'Deep cleaning & verifying...'
                        : lang === 'bn'
                          ? 'স্ক্যান ও ক্লিন হচ্ছে...'
                          : 'Scanning & cleaning...'}
                    </span>
                  </div>
                )}

                {aiError && (
                  <div className="p-2.5 rounded-lg bg-[#B84242]/18 border border-[#B84242]/40 text-[var(--st-danger)]">
                    {aiError}
                  </div>
                )}

                {aiResult && (() => {
                  const formattedTags = Array.from(
                    new Set([
                      ...aiResult.detectedTags.map((t) => t.label),
                      ...aiResult.removedChunks.map((c) =>
                        c.startsWith('TRAILING(')
                          ? lang === 'bn'
                            ? 'লুকানো ট্রেইলিং বাইট'
                            : 'Hidden Trailing Bytes'
                          : c === 'FRESH_PIXELS'
                            ? lang === 'bn'
                              ? 'ফ্রেশ রিসেভ (জিরো হিস্ট্রি)'
                              : 'Fresh Re-encoded Pixels'
                            : c,
                      ),
                    ]),
                  );
                  const totalRemoved = aiResult.removedChunks.length;
                  const savedBytes = Math.max(0, aiResult.removedBytes);
                  return (
                    <div className="p-3 rounded-xl bg-[var(--st-elev)] border border-[var(--st-border)] space-y-2.5">
                      {aiPreviewUrl && (
                        <div className="flex items-center gap-2.5">
                          <img
                            src={aiPreviewUrl}
                            alt="Preview"
                            className="w-11 h-11 rounded-lg object-cover bg-black/40 shrink-0"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="font-medium text-[var(--st-text)] truncate text-[11.5px]">
                              {aiFile?.name || 'image'}
                            </div>
                            <div className="text-[10.5px] text-[var(--st-text-muted)] tabular-nums">
                              {formatBytesCompact(aiResult.originalBytes)} →{' '}
                              {formatBytesCompact(aiResult.cleanBytes)}
                              {savedBytes > 0 ? ` (−${formatBytesCompact(savedBytes)})` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={handleClearAiCleaner}
                            title={lang === 'bn' ? 'মুছে ফেলুন' : 'Clear'}
                            className="w-7 h-7 rounded-md bg-[var(--st-surface)] border border-[var(--st-border)] flex items-center justify-center text-[var(--st-text-muted)] hover:text-[var(--st-text)] cursor-pointer shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div
                          className={`flex items-center gap-1.5 font-medium text-[11px] ${
                            aiResult.verifiedClean ? 'text-emerald-400' : 'text-amber-400'
                          }`}
                        >
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>
                            {aiResult.verifiedClean
                              ? lang === 'bn'
                                ? '১০০% পরিষ্কার যাচাইকৃত'
                                : '100% Verified Clean'
                              : lang === 'bn'
                                ? `${aiResult.remainingChunks}টি চাঙ্ক বাকি — ডীপ ক্লিন চালান`
                                : `${aiResult.remainingChunks} left — try Deep Clean`}
                          </span>
                        </div>
                        <span className="px-2 py-0.5 rounded bg-[var(--st-surface)] border border-[var(--st-border)] text-[9.5px] font-medium text-[var(--st-text-muted)] uppercase">
                          {aiResult.mode === 'deep'
                            ? lang === 'bn'
                              ? 'ডীপ ক্লিন'
                              : 'Deep'
                            : lang === 'bn'
                              ? 'লসলেস'
                              : 'Lossless'}
                        </span>
                      </div>

                      <div className="text-[10.5px] text-[var(--st-text-soft)]">
                        {totalRemoved > 0
                          ? lang === 'bn'
                            ? `${totalRemoved}টি মেটাডেটা/AI ট্যাগ সরানো হয়েছে`
                            : `Removed ${totalRemoved} metadata/AI tag(s)`
                          : lang === 'bn'
                            ? 'কোনো লুকানো AI/মেটাডেটা ট্যাগ পাওয়া যায়নি'
                            : 'No hidden AI/metadata tags found'}
                      </div>

                      {formattedTags.length > 0 && (
                        <div className="text-[10px] text-[var(--st-text-muted)] max-h-20 overflow-y-auto leading-relaxed bg-[var(--st-surface)]/70 rounded-lg p-2 border border-[var(--st-border)]">
                          {formattedTags.join(' · ')}
                        </div>
                      )}

                      {!aiResult.verifiedClean && aiMode === 'lossless' && (
                        <button
                          type="button"
                          onClick={() => handleAiModeSwitch('deep')}
                          className="w-full h-8 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-300 font-semibold text-[10.5px] cursor-pointer"
                        >
                          {lang === 'bn' ? 'ডীপ ক্লিন চালিয়ে সম্পূর্ণ পরিষ্কার করুন' : 'Run Deep Clean Now'}
                        </button>
                      )}

                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleDownloadAiClean()}
                          className="h-9 rounded-lg bg-[#166241] hover:bg-[#1C754E] text-white font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>{lang === 'bn' ? 'ক্লিন সেভ' : 'Download'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleUseAiCleanInStudio()}
                          className="h-9 rounded-lg bg-[var(--st-surface)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] text-[var(--st-text)] font-medium cursor-pointer"
                        >
                          {lang === 'bn' ? 'স্টুডিওতে আনুন' : 'Add Layer'}
                        </button>
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
          </aside>
        )}

        {/* ==================== PIXELLAB 2-TIER COMPACT BOTTOM DOCK ==================== */}
        <footer
          className="shrink-0 bg-[var(--st-surface)] border-t border-[var(--st-border-strong)] z-30"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Tier 1: Sub-Tool Horizontal Icon Strip (~68px tall, EXACTLY like PixelLab!) */}
          <div className="h-[68px] border-b border-[var(--st-border)] flex items-center gap-1.5 px-2 overflow-x-auto no-scrollbar">
            {pixTab === 'templates' && (
              <>
                <button
                  type="button"
                  onClick={() => setProductPickerOpen(true)}
                  className="shrink-0 w-[64px] h-[54px] rounded-xl bg-[#166241]/12 hover:bg-[#166241]/20 border border-[#166241]/40 flex flex-col items-center justify-center gap-1 text-[9.5px] font-semibold text-[#166241] cursor-pointer"
                >
                  <ShoppingBag className="w-5 h-5" />
                  <span className="truncate max-w-full">{lang === 'bn' ? 'প্রোডাক্ট' : 'products'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowDraftsModal(true)}
                  className="shrink-0 w-[62px] h-[54px] rounded-xl hover:bg-[var(--st-elev)] flex flex-col items-center justify-center gap-1 text-[9.5px] font-medium text-[var(--st-text-soft)] cursor-pointer border border-transparent"
                >
                  <FolderOpen className="w-5 h-5 text-[var(--st-text-muted)]" />
                  <span className="truncate max-w-full">{lang === 'bn' ? 'প্রজেক্ট' : 'projects'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleResetBlank('pure-white')}
                  title={lang === 'bn' ? 'খালি সাদা ক্যানভাস' : 'Blank White'}
                  className="shrink-0 w-[56px] h-[54px] rounded-lg border border-[var(--st-border-strong)] hover:border-[#2D70E8] bg-white text-neutral-800 flex flex-col items-center justify-center gap-0.5 text-[9px] font-medium cursor-pointer"
                >
                  <FilePlus2 className="w-4 h-4 text-neutral-500" />
                  <span>{lang === 'bn' ? 'সাদা' : 'White'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleResetBlank('pure-black')}
                  title={lang === 'bn' ? 'খালি কালো ক্যানভাস' : 'Blank Black'}
                  className="shrink-0 w-[56px] h-[54px] rounded-lg border border-[var(--st-border-strong)] hover:border-[#2D70E8] bg-black text-white flex flex-col items-center justify-center gap-0.5 text-[9px] font-medium cursor-pointer"
                >
                  <FilePlus2 className="w-4 h-4 text-white/75" />
                  <span>{lang === 'bn' ? 'কালো' : 'Black'}</span>
                </button>
                <div className="w-px h-10 bg-[var(--st-border)] shrink-0" />
                {STUDIO_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => applyTemplate(tpl)}
                    title={lang === 'bn' ? tpl.labelBn : tpl.labelEn}
                    className="shrink-0 w-[64px] h-[54px] rounded-lg overflow-hidden border border-[var(--st-border-strong)] hover:border-[#2D70E8] relative cursor-pointer transition-transform active:scale-95 bg-[var(--st-elev)]"
                  >
                    <TemplatePreviewThumb
                      template={tpl}
                      productSrc={activeUserPhotoSrc}
                      productTitle={launchRef.current?.initialTitle}
                      productPrice={launchRef.current?.initialPrice}
                      companyPhone={companyPhone}
                      fontsVersion={fontsVersion}
                    />
                    <span className="absolute inset-x-0 bottom-0 bg-black/60 text-white text-[8.5px] font-medium px-1 py-0.5 truncate leading-none text-center">
                      {lang === 'bn' ? tpl.labelBn : tpl.labelEn}
                    </span>
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setGalleryOpen(true)}
                  className="shrink-0 w-[58px] h-[54px] rounded-xl bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-dashed border-[var(--st-border-strong)] flex flex-col items-center justify-center gap-1 text-[9.5px] font-medium text-[#2D70E8] cursor-pointer"
                >
                  <LayoutGrid className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'সব' : 'all'}</span>
                </button>
              </>
            )}

            {pixTab === 'text' && (
              <>
                {[
                  { id: 'add', bn: 'টেক্সট', en: 'text', Icon: Plus, onClick: () => handleAddText() },
                  {
                    id: 'edit',
                    bn: 'এডিট',
                    en: 'edit',
                    Icon: Pencil,
                    onClick: () => {
                      if (selectedLayer?.type === 'text') setQuickEditTextId(selectedLayer.id);
                      else handleAddText();
                    },
                  },
                  { id: 'font', bn: 'ফন্ট/রঙ', en: 'style', Icon: Type, onClick: () => openSheetTool('text') },
                  { id: 'arrange', bn: 'অ্যালাইন', en: 'position', Icon: Move, onClick: () => openSheetTool('position') },
                  {
                    id: 'dup',
                    bn: 'কপি',
                    en: 'copy',
                    Icon: Copy,
                    onClick: () => {
                      if (selectedLayer) handleDuplicateSelected();
                    },
                  },
                  {
                    id: 'del',
                    bn: 'মুছুন',
                    en: 'delete',
                    Icon: Trash2,
                    onClick: () => {
                      if (selectedLayer) handleDeleteLayer(selectedLayer.id);
                    },
                  },
                ].map(({ id, bn, en, Icon, onClick }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={onClick}
                    className={`shrink-0 min-w-[60px] h-[54px] px-2 rounded-xl flex flex-col items-center justify-center gap-1 text-[10px] font-medium cursor-pointer transition-colors ${
                      id === 'font' && sheetOpen && activeTab === 'text'
                        ? 'bg-[var(--st-blue-soft)] text-[#2D70E8]'
                        : 'text-[var(--st-text-soft)] hover:bg-[var(--st-elev)]'
                    }`}
                  >
                    <Icon className="w-4.5 h-4.5" />
                    <span>{lang === 'bn' ? bn : en}</span>
                  </button>
                ))}
              </>
            )}

            {pixTab === 'objects' && (
              <>
                {[
                  { id: 'products', bn: 'প্রোডাক্ট', en: 'products', Icon: ShoppingBag, active: productPickerOpen, onClick: () => setProductPickerOpen(true) },
                  { id: 'import', bn: 'ছবি আনুন', en: 'import', Icon: ImagePlus, active: false, onClick: () => fileInputRef.current?.click() },
                  {
                    id: 'bg-remove',
                    bn: 'BG রিমুভ',
                    en: 'BG Remove',
                    Icon: Wand2,
                    active: sheetOpen && activeTab === 'eraser',
                    onClick: () => {
                      if (selectedLayer?.type === 'image') {
                        setEraserBrushArmed(false);
                        openSheetTool('eraser');
                      } else {
                        showToast(lang === 'bn' ? 'আগে একটি ছবি সিলেক্ট করুন' : 'Select a photo first');
                      }
                    },
                  },
                  {
                    id: 'crop',
                    bn: 'ক্রপ',
                    en: 'crop',
                    Icon: Crop,
                    active: false,
                    onClick: () => {
                      if (selectedLayer?.type === 'image') setCroppingLayerId(selectedLayer.id);
                      else showToast(lang === 'bn' ? 'আগে একটি ছবি সিলেক্ট করুন' : 'Select a photo first');
                    },
                  },
                  {
                    id: 'price',
                    bn: 'প্রাইস ট্যাগ',
                    en: 'price tag',
                    Icon: Tag,
                    active: sheetOpen && activeTab === 'badge',
                    onClick: () => {
                      if (selectedLayer?.type === 'badge') setQuickEditBadgeId(selectedLayer.id);
                      else openSheetTool('badge');
                    },
                  },
                  { id: 'stickers', bn: 'স্টিকার', en: 'stickers', Icon: Sparkles, active: sheetOpen && activeTab === 'stickers', onClick: () => openSheetTool('stickers') },
                  { id: 'shapes', bn: 'শেপ/লোগো', en: 'shapes', Icon: Shapes, active: sheetOpen && activeTab === 'add', onClick: () => openSheetTool('add') },
                  { id: 'photo-edit', bn: 'এডিট/মাস্ক', en: 'mask', Icon: SlidersHorizontal, active: sheetOpen && activeTab === 'image', onClick: () => openSheetTool('image') },
                  { id: 'badge-styles', bn: 'ট্যাগ স্টাইল', en: 'tag style', Icon: LayoutGrid, active: false, onClick: () => openSheetTool('badge') },
                  { id: 'loupe', bn: 'লুপ জুম', en: 'loupe', Icon: Search, active: sheetOpen && activeTab === 'magnifier', onClick: () => openSheetTool('magnifier') },
                ].map(({ id, bn, en, Icon, active, onClick }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={onClick}
                    className={`shrink-0 min-w-[60px] h-[54px] px-2 rounded-xl flex flex-col items-center justify-center gap-1 text-[10px] font-medium cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--st-blue-soft)] text-[#2D70E8]'
                        : 'text-[var(--st-text-soft)] hover:bg-[var(--st-elev)]'
                    }`}
                  >
                    <Icon className="w-4.5 h-4.5" />
                    <span>{lang === 'bn' ? bn : en}</span>
                  </button>
                ))}
              </>
            )}

            {pixTab === 'bg' && (
              <>
                {[
                  { id: 'color', bn: 'রঙ/সব', en: 'color', Icon: Palette, active: sheetOpen && activeTab === 'background', onClick: () => openSheetTool('background') },
                  {
                    id: 'white',
                    bn: 'সাদা',
                    en: 'white',
                    Icon: () => <span className="w-4.5 h-4.5 rounded border border-black/25 bg-white block" />,
                    active: doc.bgPresetId === 'pure-white' && doc.bgMode !== 'transparent',
                    onClick: () => handleUpdateDocBg({ bgMode: 'solid', bgPresetId: 'pure-white', customBgColor: '#FFFFFF' }, true),
                  },
                  {
                    id: 'black',
                    bn: 'কালো',
                    en: 'black',
                    Icon: () => <span className="w-4.5 h-4.5 rounded border border-white/25 bg-black block" />,
                    active: doc.bgPresetId === 'pure-black' && doc.bgMode !== 'transparent',
                    onClick: () => handleUpdateDocBg({ bgMode: 'solid', bgPresetId: 'pure-black', customBgColor: '#000000' }, true),
                  },
                  {
                    id: 'png',
                    bn: 'স্বচ্ছ',
                    en: 'transparent',
                    Icon: () => (
                      <span
                        className="w-4.5 h-4.5 rounded border border-black/20 block"
                        style={{ background: 'repeating-conic-gradient(#d1d5db 0% 25%,#f9fafb 0% 50%) 50%/8px 8px' }}
                      />
                    ),
                    active: doc.bgMode === 'transparent' || doc.bgPresetId === 'transparent',
                    onClick: () => handleUpdateDocBg({ bgMode: 'transparent', bgPresetId: 'transparent' }, true),
                  },
                  { id: 'size', bn: 'সাইজ', en: 'image size', Icon: Maximize2, active: false, onClick: () => setShowFormatModal(true) },
                  { id: 'bg-img', bn: 'গ্যালারি', en: 'from gallery', Icon: ImagePlus, active: false, onClick: () => bgImageInputRef.current?.click() },
                  { id: 'fx-more', bn: 'গ্রেড/ফ্রেম', en: 'effects', Icon: Layers, active: false, onClick: () => openSheetTool('background') },
                ].map(({ id, bn, en, Icon, active, onClick }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={onClick}
                    className={`shrink-0 min-w-[60px] h-[54px] px-2 rounded-xl flex flex-col items-center justify-center gap-1 text-[10px] font-medium cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--st-blue-soft)] text-[#2D70E8]'
                        : 'text-[var(--st-text-soft)] hover:bg-[var(--st-elev)]'
                    }`}
                  >
                    <Icon className="w-4.5 h-4.5" />
                    <span>{lang === 'bn' ? bn : en}</span>
                  </button>
                ))}
              </>
            )}

            {pixTab === 'fx' && (
              <>
                {[
                  { id: 'bg-fx', bn: 'ভিন্যেট/প্যাটার্ন', en: 'vignette', Icon: Sparkles, active: sheetOpen && activeTab === 'background', onClick: () => openSheetTool('background') },
                  { id: 'photo-fx', bn: 'ফিল্টার/আলো', en: 'adjust', Icon: SlidersHorizontal, active: sheetOpen && activeTab === 'image', onClick: () => openSheetTool('image') },
                  { id: 'loupe', bn: 'লুপ জুম', en: 'loupe', Icon: Search, active: sheetOpen && activeTab === 'magnifier', onClick: () => openSheetTool('magnifier') },
                  { id: 'arrange', bn: 'অ্যালাইন', en: 'arrange', Icon: Move, active: sheetOpen && activeTab === 'position', onClick: () => openSheetTool('position') },
                  { id: 'ai-clean', bn: 'AI ক্লিনার', en: 'AI clean', Icon: ShieldCheck, active: sheetOpen && activeTab === 'ai-clean', onClick: () => openSheetTool('ai-clean') },
                  { id: 'export', bn: 'HD সেভ', en: 'export', Icon: Download, active: false, onClick: () => setShowExportModal(true) },
                ].map(({ id, bn, en, Icon, active, onClick }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={onClick}
                    className={`shrink-0 min-w-[64px] h-[54px] px-2 rounded-xl flex flex-col items-center justify-center gap-1 text-[10px] font-medium cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--st-blue-soft)] text-[#2D70E8]'
                        : 'text-[var(--st-text-soft)] hover:bg-[var(--st-elev)]'
                    }`}
                  >
                    <Icon className="w-4.5 h-4.5" />
                    <span>{lang === 'bn' ? bn : en}</span>
                  </button>
                ))}
              </>
            )}
          </div>

          {/* Tier 2: PixelLab Signature 5-Icon Category Bar (~48px tall) */}
          <nav
            aria-label="Studio categories"
            className="h-[48px] grid grid-cols-5 items-stretch bg-[var(--st-surface)]"
          >
            {(
              [
                { id: 'templates', label: lang === 'bn' ? 'টেমপ্লেট' : 'Style', Icon: CircleDot },
                { id: 'text', label: lang === 'bn' ? 'টেক্সট' : 'Text', Icon: Type },
                { id: 'objects', label: lang === 'bn' ? 'অবজেক্ট' : 'Objects', Icon: Hexagon },
                { id: 'bg', label: lang === 'bn' ? 'ব্যাকগ্রাউন্ড' : 'BG', Icon: Copy },
                { id: 'fx', label: lang === 'bn' ? 'ইফেক্ট' : 'FX', Icon: Wand2 },
              ] as const
            ).map(({ id, label, Icon }) => {
              const active = pixTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    setEraserBrushArmed(false);
                    setPixTab(id);
                    setSheetOpen(false);
                    triggerHaptic('light');
                  }}
                  title={label}
                  aria-label={label}
                  className={`relative flex items-center justify-center cursor-pointer transition-colors ${
                    active
                      ? 'text-[#2D70E8]'
                      : 'text-[var(--st-text-muted)] hover:text-[var(--st-text)]'
                  }`}
                >
                  {active && (
                    <span className="absolute top-0 inset-x-4 h-[2px] rounded-full bg-[#2D70E8]" />
                  )}
                  <Icon className={`w-5 h-5 ${active ? 'stroke-[2.25]' : 'stroke-[1.7]'}`} />
                </button>
              );
            })}
          </nav>
        </footer>
      </div>

      {/* ==================== PIXELLAB OVERLAY LAYERS DRAWER ==================== */}
      <PixelLabLayersDrawer
        open={layersDrawerOpen}
        lang={lang}
        layers={doc.layers}
        selectedId={selectedId}
        onClose={() => setLayersDrawerOpen(false)}
        onSelect={(id) => {
          setSelectedId(id);
          const l = doc.layers.find((x) => x.id === id);
          if (l?.type === 'text') setPixTab('text');
          else if (l) setPixTab('objects');
        }}
        onEdit={(layer) => {
          setSelectedId(layer.id);
          setLayersDrawerOpen(false);
          if (layer.type === 'text') setQuickEditTextId(layer.id);
          else if (layer.type === 'badge') setQuickEditBadgeId(layer.id);
          else if (layer.type === 'image') openSheetTool('image');
          else if (layer.type === 'sticker') openSheetTool('stickers');
          else openSheetTool('add');
        }}
        onToggleLock={(id) => {
          const l = doc.layers.find((x) => x.id === id);
          if (l) updateLayer(id, { locked: !l.locked });
        }}
        onToggleVisible={(id) => {
          const l = doc.layers.find((x) => x.id === id);
          if (l) updateLayer(id, { visible: !l.visible });
        }}
        onDelete={handleDeleteLayer}
        onMove={handleMoveLayerOrder}
        onQuickAdd={(kind) => {
          if (kind === 'text') handleAddText();
          else if (kind === 'badge') {
            handleAddBadge('emerald-pill');
            setLayersDrawerOpen(false);
          } else {
            fileInputRef.current?.click();
            setLayersDrawerOpen(false);
          }
        }}
      />

      {/* ==================== INSTANT PRICE TAG QUICK EDITOR ==================== */}
      <StudioPriceEditModal
        layer={quickEditBadgeLayer}
        lang={lang}
        onClose={() => setQuickEditBadgeId(null)}
        onUpdate={(patch, rec) => {
          if (quickEditBadgeLayer) {
            updateLayer<BadgeLayer>(quickEditBadgeLayer.id, patch, rec);
          }
        }}
      />

      {/* ==================== FULL-SCREEN TEMPLATE GALLERY ==================== */}
      {galleryOpen && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] bg-[var(--st-canvas)]/97 flex flex-col"
          onClick={() => setGalleryOpen(false)}
        >
          <div
            className="px-4 py-3 bg-[var(--st-surface)] border-b border-[var(--st-border)] flex items-center justify-between gap-2 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2">
              <LayoutTemplate className="w-4 h-4 text-[#C8A355]" />
              <h2 className="text-sm font-semibold text-[var(--st-text)]">
                {lang === 'bn'
                  ? `টেমপ্লেট গ্যালারি (${STUDIO_TEMPLATES.length})`
                  : `Templates (${STUDIO_TEMPLATES.length})`}
              </h2>
            </div>
            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-lg bg-[var(--st-elev)] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setTemplateApplyMode('full')}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    templateApplyMode === 'full' ? 'bg-[#166241] text-white' : 'text-[var(--st-text-muted)]'
                  }`}
                >
                  {lang === 'bn' ? 'পূর্ণ' : 'Full'}
                </button>
                <button
                  type="button"
                  onClick={() => setTemplateApplyMode('style')}
                  className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                    templateApplyMode === 'style' ? 'bg-[#166241] text-white' : 'text-[var(--st-text-muted)]'
                  }`}
                >
                  {lang === 'bn' ? 'শুধু স্টাইল' : 'Style'}
                </button>
              </div>
              <button
                type="button"
                onClick={() => setGalleryOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-[var(--st-elev-hover)] flex items-center justify-center cursor-pointer text-[var(--st-text-muted)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            className="px-4 py-2.5 bg-[#121417] border-b border-[var(--st-border)] flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            {TEMPLATE_CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setTemplateCategory(c.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer shrink-0 transition-colors ${
                  templateCategory === c.id
                    ? 'bg-[#C8A355] text-[#141619]'
                    : 'bg-[var(--st-elev)] text-[var(--st-text-muted)] hover:text-[var(--st-text)]'
                }`}
              >
                {lang === 'bn' ? c.bn : c.en}
              </button>
            ))}
          </div>

          <div
            className="flex-1 overflow-y-auto p-4 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5 max-w-6xl w-full mx-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => {
                handleResetBlank('pure-white');
                setGalleryOpen(false);
              }}
              className="rounded-xl border border-dashed border-white/20 hover:border-[#C8A355] bg-[var(--st-surface)] flex flex-col items-center justify-center gap-2 min-h-[210px] p-4 cursor-pointer transition-colors"
            >
              <FilePlus2 className="w-7 h-7 text-[#C8A355]" />
              <span className="text-xs font-medium text-[var(--st-text)]">
                {lang === 'bn' ? 'ব্ল্যাঙ্ক ক্যানভাস' : 'Start Blank'}
              </span>
              <span className="text-[10.5px] text-[var(--st-text-muted)] text-center">
                {lang === 'bn' ? 'শূন্য থেকে ডিজাইন তৈরি করুন' : 'Create from scratch'}
              </span>
            </button>

            {filteredTemplates.map((tpl) => {
              const fmt = getFormatById(tpl.formatId);
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => applyTemplate(tpl)}
                  className="group rounded-xl bg-[var(--st-elev)] border border-[var(--st-border)] hover:border-[#C8A355]/70 overflow-hidden text-left flex flex-col cursor-pointer transition-colors"
                >
                  <div className="h-48 studio-drafting-bg p-3 flex items-center justify-center overflow-hidden">
                    <div className="w-full h-full flex items-center justify-center transition-transform duration-150 group-hover:scale-[1.03]">
                      <TemplatePreviewThumb
                        template={tpl}
                        productSrc={activeUserPhotoSrc}
                        productTitle={launchRef.current?.initialTitle}
                        productPrice={launchRef.current?.initialPrice}
                        companyPhone={companyPhone}
                        fontsVersion={fontsVersion}
                      />
                    </div>
                  </div>
                  <div className="px-3 py-2.5 flex items-center justify-between gap-2 border-t border-[var(--st-border)]">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[var(--st-text)] truncate">
                        {lang === 'bn' ? tpl.labelBn : tpl.labelEn}
                      </div>
                      <div className="text-[10px] text-[var(--st-text-muted)] tabular-nums">
                        {fmt.width} × {fmt.height}
                      </div>
                    </div>
                    <span className="text-[10.5px] text-[#C8A355] font-medium tabular-nums shrink-0">
                      {fmt.tag}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* ==================== QUICK DOUBLE-TAP TEXT EDITOR ==================== */}
      {quickEditTextLayer && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[70] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setQuickEditTextId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-xl bg-[var(--st-surface)] border border-[var(--st-border-strong)] p-4 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--st-text)]">
                {lang === 'bn' ? 'টেক্সট এডিট করুন' : 'Edit Text'}
              </h3>
              <button
                type="button"
                onClick={() => setQuickEditTextId(null)}
                className="w-7 h-7 rounded-md hover:bg-[var(--st-elev-hover)] flex items-center justify-center cursor-pointer text-[var(--st-text-muted)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <textarea
              autoFocus
              rows={4}
              value={quickEditTextLayer.text}
              onChange={(e) =>
                updateLayer<TextLayer>(quickEditTextLayer.id, {
                  text: e.target.value,
                  name: e.target.value.slice(0, 18) || 'Text',
                })
              }
              className="w-full rounded-lg bg-[var(--st-elev)] border border-[var(--st-border-strong)] px-3 py-2.5 text-sm text-[var(--st-text)] focus:outline-none focus:border-[#C8A355]"
            />
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setQuickEditTextId(null)}
                className="h-9 px-4 rounded-lg bg-[#166241] hover:bg-[#1C754E] text-white text-xs font-semibold cursor-pointer"
              >
                {lang === 'bn' ? 'সম্পন্ন' : 'Done'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== INTERACTIVE CROP MODAL ==================== */}
      {croppingLayer && (
        <ImageCropModal
          src={croppingLayer.src}
          lang={lang}
          onCancel={() => setCroppingLayerId(null)}
          onApply={({ dataUrl, aspect }) => {
            clearStudioCaches();
            updateLayer<ImageLayer>(
              croppingLayer.id,
              {
                src: dataUrl,
                aspect,
                maskDataUrl: null,
                bgRemoveEnabled: false,
                bgEdgeShrink: 0,
              },
              true,
            );
            setMlkitCutoutLayerId((cur) => (cur === croppingLayer.id ? null : cur));
            setCroppingLayerId(null);
            showToast(lang === 'bn' ? 'ছবি ক্রপ করা হয়েছে' : 'Photo cropped');
          }}
        />
      )}

      {/* ==================== VISUAL FORMAT PICKER MODAL ==================== */}
      {showFormatModal && (
        <StudioFormatModal
          currentFormatId={doc.formatId}
          lang={lang}
          onSelect={(formatId: StudioFormatId) => {
            pushHistory();
            setDoc((prev) => ({ ...prev, formatId }));
            triggerHaptic('light');
          }}
          onClose={() => setShowFormatModal(false)}
        />
      )}

      {/* ==================== SAVED DRAFTS LIBRARY MODAL ==================== */}
      {showDraftsModal && (
        <StudioDraftsModal
          lang={lang}
          currentTitle={projectTitle}
          onSaveCurrent={handleSaveDraft}
          onLoadDraft={handleLoadDraft}
          onClose={() => setShowDraftsModal(false)}
        />
      )}

      {/* ==================== LIVE EXPORT PREVIEW MODAL ==================== */}
      {showExportModal && (
        <StudioExportModal
          doc={doc}
          format={format}
          magnifier={magnifier}
          title={projectTitle}
          lang={lang}
          onClose={() => setShowExportModal(false)}
          onExportAction={handleExportAction}
          onCopySuccess={() =>
            showToast(lang === 'bn' ? 'ছবি ক্লিপবোর্ডে কপি হয়েছে' : 'Copied to clipboard')
          }
          onCopyError={(msg) => showToast(msg, { variant: 'error' })}
        />
      )}

      {/* ==================== LIVE PRODUCT CATALOG PICKER MODAL ==================== */}
      <StudioProductPickerModal
        open={productPickerOpen}
        lang={lang}
        products={liveProducts}
        productSizesMap={settings?.company?.product_sizes}
        onClose={() => setProductPickerOpen(false)}
        onSelect={handleInsertProduct}
      />
    </div>
  );
};

export default PhotoStudioPage;
