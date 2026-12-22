import React, { useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  ImagePlus,
  Layers,
  Maximize2,
  Palette,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  BACKGROUND_GRADIENT_PRESETS,
  BACKGROUND_PATTERN_OPTIONS,
  STUDIO_BG_PRESETS,
  type BackgroundFrameStyle,
  type BackgroundGradientType,
  type BackgroundPatternKind,
  type StudioDocument,
} from '@/lib/studioTemplates';

type BgSubTab = 'color' | 'gradient' | 'image' | 'effects';

export interface StudioBackgroundPanelProps {
  doc: StudioDocument;
  lang: 'bn' | 'en';
  frameOptions: Array<{ id: BackgroundFrameStyle; bn: string; en: string }>;
  onUpdateDoc: (patch: Partial<StudioDocument>, recordHistory?: boolean) => void;
  onUploadBgImage: () => void;
  onPickFormat: () => void;
}

const SOLID_SWATCHES = [
  '#FFFFFF',
  '#F5F4F0',
  '#E5E3DD',
  '#9CA3AF',
  '#374151',
  '#17191A',
  '#000000',
  '#FFFDF6',
  '#EFE2C6',
  '#C8A355',
  '#166241',
  '#0D3F2A',
  '#701834',
  '#1B2D63',
  '#F2D2DA',
  '#F5D3B4',
];

const QUICK_ANGLES: Array<{ angle: number; label: string }> = [
  { angle: 180, label: '→' },
  { angle: 90, label: '↓' },
  { angle: 135, label: '↘' },
  { angle: 45, label: '↗' },
];

const BgSlider: React.FC<{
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
      <span className="text-[var(--st-text-muted)] tabular-nums font-medium">
        {Number.isInteger(step) ? Math.round(value) : value.toFixed(1)}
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
      className="studio-slider w-full cursor-pointer"
    />
  </div>
);

function normalizeHexInput(raw: string): string | null {
  const cleaned = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return (
      '#' +
      cleaned
        .split('')
        .map((c) => c + c)
        .join('')
        .toUpperCase()
    );
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return '#' + cleaned.toUpperCase();
  }
  return null;
}

const StudioBackgroundPanel: React.FC<StudioBackgroundPanelProps> = ({
  doc,
  lang,
  frameOptions,
  onUpdateDoc,
  onUploadBgImage,
  onPickFormat,
}) => {
  const currentPreset = STUDIO_BG_PRESETS.find((p) => p.id === doc.bgPresetId);
  const resolvedMode =
    doc.bgMode || (currentPreset?.type === 'transparent' ? 'transparent' : 'preset');

  const initialTab: BgSubTab =
    resolvedMode === 'gradient'
      ? 'gradient'
      : resolvedMode === 'image'
        ? 'image'
        : 'color';

  const [subTab, setSubTab] = useState<BgSubTab>(initialTab);
  const activeColor = (
    resolvedMode === 'solid'
      ? doc.customBgColor
      : currentPreset?.colorA && currentPreset.colorA !== 'transparent'
        ? currentPreset.colorA
        : doc.customBgColor || '#FFFFFF'
  ).toUpperCase();

  const [hexDraft, setHexDraft] = useState(activeColor);

  useEffect(() => {
    setHexDraft(activeColor);
  }, [activeColor]);

  const isWhite =
    resolvedMode === 'solid'
      ? activeColor === '#FFFFFF'
      : resolvedMode === 'preset' && doc.bgPresetId === 'pure-white';
  const isBlack =
    resolvedMode === 'solid'
      ? activeColor === '#000000'
      : resolvedMode === 'preset' && doc.bgPresetId === 'pure-black';
  const isTransparent =
    resolvedMode === 'transparent' ||
    (!doc.bgMode && doc.bgPresetId === 'transparent');

  const gradType: BackgroundGradientType = doc.bgGradientType || 'linear';
  const gradA = doc.bgGradientColorA || currentPreset?.colorA || '#FFFFFF';
  const gradB = doc.bgGradientColorB || currentPreset?.colorB || '#D9DCE2';
  const gradAngle = typeof doc.bgGradientAngle === 'number' ? doc.bgGradientAngle : 155;

  const patternKind: BackgroundPatternKind = doc.bgPattern || 'none';
  const patternOpacity = typeof doc.bgPatternOpacity === 'number' ? doc.bgPatternOpacity : 14;
  const patternColor =
    doc.bgPatternColor ||
    (isBlack ||
    doc.bgPresetId === 'obsidian-gold' ||
    doc.bgPresetId === 'royal-emerald' ||
    doc.bgPresetId === 'midnight-navy' ||
    doc.bgPresetId === 'maroon-eid' ||
    doc.bgPresetId === 'charcoal-matte'
      ? '#FFFFFF'
      : '#111111');

  const glowIntensity = typeof doc.bgGlowIntensity === 'number' ? doc.bgGlowIntensity : 0;
  const glowColor = doc.bgGlowColor || '#FFFFFF';
  const vignette = typeof doc.bgVignette === 'number' ? doc.bgVignette : 0;

  const applySolidColor = (hex: string, recordHistory = true) => {
    const presetMatch =
      hex.toUpperCase() === '#FFFFFF'
        ? 'pure-white'
        : hex.toUpperCase() === '#000000'
          ? 'pure-black'
          : doc.bgPresetId === 'transparent'
            ? 'pure-white'
            : doc.bgPresetId;
    onUpdateDoc(
      {
        bgMode: 'solid',
        bgPresetId: presetMatch,
        customBgColor: hex.toUpperCase(),
      },
      recordHistory,
    );
  };

  const applyGradient = (
    patch: Partial<{
      bgGradientType: BackgroundGradientType;
      bgGradientColorA: string;
      bgGradientColorB: string;
      bgGradientAngle: number;
    }>,
    recordHistory = false,
  ) => {
    onUpdateDoc(
      {
        bgMode: 'gradient',
        bgPresetId: doc.bgPresetId === 'transparent' ? 'pure-white' : doc.bgPresetId,
        bgGradientType: patch.bgGradientType ?? gradType,
        bgGradientColorA: patch.bgGradientColorA ?? gradA,
        bgGradientColorB: patch.bgGradientColorB ?? gradB,
        bgGradientAngle: patch.bgGradientAngle ?? gradAngle,
      },
      recordHistory,
    );
  };

  const handleHexCommit = () => {
    const parsed = normalizeHexInput(hexDraft);
    if (parsed) {
      applySolidColor(parsed, true);
    } else {
      setHexDraft(activeColor);
    }
  };

  const subTabs: Array<{
    id: BgSubTab;
    labelBn: string;
    labelEn: string;
    Icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'color', labelBn: 'রঙ', labelEn: 'Color', Icon: Palette },
    { id: 'gradient', labelBn: 'গ্রেডিয়েন্ট', labelEn: 'Gradient', Icon: Layers },
    { id: 'image', labelBn: 'ছবি', labelEn: 'Image', Icon: ImagePlus },
    { id: 'effects', labelBn: 'ইফেক্ট', labelEn: 'Effects', Icon: Sparkles },
  ];

  return (
    <div className="space-y-3.5">
      {/* Quick 1-Tap Default Controls: White / Black / Transparent */}
      <div>
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className="text-[11px] font-medium text-[var(--st-text-muted)]">
            {lang === 'bn' ? 'দ্রুত ব্যাকগ্রাউন্ড' : 'Quick Canvas'}
          </span>
          <button
            type="button"
            onClick={onPickFormat}
            className="text-[10.5px] font-medium text-[var(--st-gold)] hover:underline flex items-center gap-1 cursor-pointer"
          >
            <Maximize2 className="w-3 h-3" />
            <span>{lang === 'bn' ? 'সাইজ' : 'Size'}</span>
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => {
              onUpdateDoc(
                {
                  bgMode: 'solid',
                  bgPresetId: 'pure-white',
                  customBgColor: '#FFFFFF',
                },
                true,
              );
              setSubTab('color');
            }}
            className={`px-2 py-2 rounded-lg border flex items-center justify-center gap-1.5 text-[11px] font-medium cursor-pointer transition-all ${
              isWhite
                ? 'bg-[var(--st-gold-soft)] border-[var(--st-gold)] text-[var(--st-text)]'
                : 'bg-[var(--st-elev)] border-[var(--st-border)] text-[var(--st-text-soft)] hover:border-[var(--st-border-strong)]'
            }`}
          >
            <span className="w-3.5 h-3.5 rounded-full bg-white border border-black/20 shrink-0" />
            <span>{lang === 'bn' ? 'সাদা' : 'White'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onUpdateDoc(
                {
                  bgMode: 'solid',
                  bgPresetId: 'pure-black',
                  customBgColor: '#000000',
                },
                true,
              );
              setSubTab('color');
            }}
            className={`px-2 py-2 rounded-lg border flex items-center justify-center gap-1.5 text-[11px] font-medium cursor-pointer transition-all ${
              isBlack
                ? 'bg-[var(--st-gold-soft)] border-[var(--st-gold)] text-[var(--st-text)]'
                : 'bg-[var(--st-elev)] border-[var(--st-border)] text-[var(--st-text-soft)] hover:border-[var(--st-border-strong)]'
            }`}
          >
            <span className="w-3.5 h-3.5 rounded-full bg-black border border-white/25 shrink-0" />
            <span>{lang === 'bn' ? 'কালো' : 'Black'}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onUpdateDoc(
                {
                  bgMode: 'transparent',
                  bgPresetId: 'transparent',
                },
                true,
              )
            }
            className={`px-2 py-2 rounded-lg border flex items-center justify-center gap-1.5 text-[11px] font-medium cursor-pointer transition-all ${
              isTransparent
                ? 'bg-[var(--st-gold-soft)] border-[var(--st-gold)] text-[var(--st-text)]'
                : 'bg-[var(--st-elev)] border-[var(--st-border)] text-[var(--st-text-soft)] hover:border-[var(--st-border-strong)]'
            }`}
          >
            <span
              className="w-3.5 h-3.5 rounded-full border border-black/20 shrink-0"
              style={{
                background:
                  'repeating-conic-gradient(#d1d5db 0% 25%, #f9fafb 0% 50%) 50% / 6px 6px',
              }}
            />
            <span>{lang === 'bn' ? 'স্বচ্ছ' : 'PNG'}</span>
          </button>
        </div>
      </div>

      {/* Mode Switcher Tabs */}
      <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[var(--st-elev)] border border-[var(--st-border)]">
        {subTabs.map(({ id, labelBn, labelEn, Icon }) => {
          const active = subTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`py-1.5 px-1 rounded-lg flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium cursor-pointer transition-colors ${
                active
                  ? 'bg-[var(--st-surface)] text-[var(--st-gold)] border border-[var(--st-border-strong)]'
                  : 'text-[var(--st-text-muted)] hover:text-[var(--st-text)] border border-transparent'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="truncate max-w-full">{lang === 'bn' ? labelBn : labelEn}</span>
            </button>
          );
        })}
      </div>

      {/* ==================== TAB 1: SOLID COLOR & PRESETS ==================== */}
      {subTab === 'color' && (
        <div className="space-y-3.5">
          {/* Manual Color Picker + Editable Hex Input */}
          <div className="p-2.5 rounded-xl bg-[var(--st-elev)] border border-[var(--st-border)] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[var(--st-text-soft)]">
                {lang === 'bn' ? 'নিজের পছন্দের রঙ' : 'Custom Color'}
              </span>
              <span className="text-[10px] text-[var(--st-text-muted)] tabular-nums">
                {resolvedMode === 'solid'
                  ? lang === 'bn' ? 'সলিড' : 'Solid'
                  : resolvedMode === 'gradient'
                    ? lang === 'bn' ? 'গ্রেডিয়েন্ট' : 'Gradient'
                    : resolvedMode === 'image'
                      ? lang === 'bn' ? 'ছবি' : 'Image'
                      : resolvedMode === 'transparent'
                        ? 'PNG'
                        : lang === 'bn' ? 'প্রিসেট' : 'Preset'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <label className="relative w-10 h-9 rounded-lg border border-[var(--st-border-strong)] overflow-hidden cursor-pointer shrink-0">
                <input
                  type="color"
                  value={/^#[0-9A-Fa-f]{6}$/.test(activeColor) ? activeColor : '#FFFFFF'}
                  onChange={(e) => applySolidColor(e.target.value, false)}
                  className="absolute -inset-2 w-14 h-14 cursor-pointer opacity-100"
                />
              </label>
              <input
                type="text"
                value={hexDraft}
                onChange={(e) => setHexDraft(e.target.value)}
                onBlur={handleHexCommit}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleHexCommit();
                }}
                maxLength={7}
                spellCheck={false}
                className="flex-1 min-w-0 h-9 px-2.5 rounded-lg bg-[var(--st-surface)] border border-[var(--st-border)] text-[12px] font-mono text-[var(--st-text)] focus:outline-none focus:border-[var(--st-gold)]"
                placeholder="#FFFFFF"
              />
              <button
                type="button"
                onClick={handleHexCommit}
                className="h-9 px-3 rounded-lg bg-[var(--st-emerald)] hover:bg-[var(--st-emerald-hover)] text-white text-[11px] font-semibold cursor-pointer shrink-0"
              >
                {lang === 'bn' ? 'দিন' : 'Set'}
              </button>
            </div>
          </div>

          {/* Grayscale & Brand Solid Swatches */}
          <div>
            <span className="block text-[11px] font-medium text-[var(--st-text-muted)] mb-1.5">
              {lang === 'bn' ? 'সলিড কালার সোয়াচ' : 'Solid Swatches'}
            </span>
            <div className="grid grid-cols-8 gap-1.5">
              {SOLID_SWATCHES.map((hex) => {
                const selected = resolvedMode === 'solid' && activeColor === hex.toUpperCase();
                return (
                  <button
                    key={hex}
                    type="button"
                    title={hex}
                    onClick={() => applySolidColor(hex, true)}
                    className={`aspect-square rounded-md border cursor-pointer transition-transform ${
                      selected
                        ? 'border-[var(--st-gold)] ring-1 ring-[var(--st-gold)] scale-110'
                        : 'border-[var(--st-border-strong)] hover:scale-105'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                );
              })}
            </div>
          </div>

          {/* Studio Curated Background Presets */}
          <div className="pt-2 border-t border-[var(--st-border)]">
            <span className="block text-[11px] font-medium text-[var(--st-text-muted)] mb-2">
              {lang === 'bn' ? 'স্টুডিও প্রিসেট' : 'Studio Presets'}
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {STUDIO_BG_PRESETS.map((bg) => {
                const selected =
                  (bg.type === 'transparent' && isTransparent) ||
                  (resolvedMode === 'preset' && doc.bgPresetId === bg.id);
                return (
                  <button
                    key={bg.id}
                    type="button"
                    onClick={() =>
                      onUpdateDoc(
                        {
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
                        },
                        true,
                      )
                    }
                    className={`p-1.5 rounded-lg border flex items-center gap-2 text-left cursor-pointer transition-colors ${
                      selected
                        ? 'bg-[var(--st-gold-soft)] border-[var(--st-gold)]'
                        : 'bg-[var(--st-elev)] border-[var(--st-border)] hover:border-[var(--st-border-strong)]'
                    }`}
                  >
                    <span
                      className="w-7 h-7 rounded-md border border-black/15 shrink-0"
                      style={{ background: bg.preview }}
                    />
                    <span className="text-[11px] font-medium text-[var(--st-text)] truncate">
                      {lang === 'bn' ? bg.labelBn : bg.labelEn}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: GRADIENT ==================== */}
      {subTab === 'gradient' && (
        <div className="space-y-3.5">
          {/* Live Gradient Preview */}
          <div
            className="h-14 rounded-xl border border-[var(--st-border-strong)]"
            style={{
              background:
                gradType === 'radial'
                  ? `radial-gradient(circle at 50% 44%, ${gradA}, ${gradB})`
                  : `linear-gradient(${gradAngle}deg, ${gradA}, ${gradB})`,
            }}
          />

          {/* Linear vs Radial */}
          <div className="grid grid-cols-2 gap-1.5">
            {(['linear', 'radial'] as BackgroundGradientType[]).map((t) => {
              const active = gradType === t;
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => applyGradient({ bgGradientType: t }, true)}
                  className={`py-2 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                    active
                      ? 'bg-[var(--st-emerald)] border-[var(--st-emerald)] text-white'
                      : 'bg-[var(--st-elev)] border-[var(--st-border)] text-[var(--st-text-soft)] hover:border-[var(--st-border-strong)]'
                  }`}
                >
                  {t === 'linear'
                    ? lang === 'bn' ? 'লিনিয়ার' : 'Linear'
                    : lang === 'bn' ? 'রেডিয়াল' : 'Radial'}
                </button>
              );
            })}
          </div>

          {/* Start / Swap / End Colors */}
          <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2 p-2.5 rounded-xl bg-[var(--st-elev)] border border-[var(--st-border)]">
            <label className="space-y-1 cursor-pointer">
              <span className="block text-[10px] text-[var(--st-text-muted)]">
                {lang === 'bn' ? 'প্রথম রঙ' : 'Color A'}
              </span>
              <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-[var(--st-surface)] border border-[var(--st-border)]">
                <input
                  type="color"
                  value={gradA}
                  onChange={(e) => applyGradient({ bgGradientColorA: e.target.value }, false)}
                  className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent p-0"
                />
                <span className="text-[10.5px] font-mono text-[var(--st-text)] truncate">
                  {gradA.toUpperCase()}
                </span>
              </div>
            </label>

            <button
              type="button"
              title={lang === 'bn' ? 'রঙ অদলবদল' : 'Swap colors'}
              onClick={() =>
                applyGradient(
                  { bgGradientColorA: gradB, bgGradientColorB: gradA },
                  true,
                )
              }
              className="w-8 h-8 rounded-lg bg-[var(--st-surface)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] flex items-center justify-center text-[var(--st-text-soft)] cursor-pointer mb-0.5"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
            </button>

            <label className="space-y-1 cursor-pointer">
              <span className="block text-[10px] text-[var(--st-text-muted)]">
                {lang === 'bn' ? 'দ্বিতীয় রঙ' : 'Color B'}
              </span>
              <div className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-[var(--st-surface)] border border-[var(--st-border)]">
                <input
                  type="color"
                  value={gradB}
                  onChange={(e) => applyGradient({ bgGradientColorB: e.target.value }, false)}
                  className="w-5 h-5 rounded cursor-pointer border-0 bg-transparent p-0"
                />
                <span className="text-[10.5px] font-mono text-[var(--st-text)] truncate">
                  {gradB.toUpperCase()}
                </span>
              </div>
            </label>
          </div>

          {/* Angle Control (Linear only) */}
          {gradType === 'linear' && (
            <div className="space-y-2">
              <BgSlider
                label={lang === 'bn' ? 'গ্রেডিয়েন্ট অ্যাঙ্গেল' : 'Angle'}
                value={gradAngle}
                min={0}
                max={360}
                suffix="°"
                onChange={(val) => applyGradient({ bgGradientAngle: val }, false)}
              />
              <div className="grid grid-cols-4 gap-1.5">
                {QUICK_ANGLES.map((a) => (
                  <button
                    key={a.angle}
                    type="button"
                    onClick={() => applyGradient({ bgGradientAngle: a.angle }, true)}
                    className={`py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                      Math.round(gradAngle) === a.angle
                        ? 'bg-[var(--st-gold-soft)] border-[var(--st-gold)] text-[var(--st-text)]'
                        : 'bg-[var(--st-elev)] border-[var(--st-border)] text-[var(--st-text-soft)] hover:border-[var(--st-border-strong)]'
                    }`}
                  >
                    {a.label} {a.angle}°
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Curated Gradient Presets */}
          <div className="pt-2 border-t border-[var(--st-border)]">
            <span className="block text-[11px] font-medium text-[var(--st-text-muted)] mb-2">
              {lang === 'bn' ? 'প্রিমিয়াম গ্রেডিয়েন্ট' : 'Curated Gradients'}
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {BACKGROUND_GRADIENT_PRESETS.map((gp) => {
                const bgCss =
                  gp.type === 'radial'
                    ? `radial-gradient(circle at 50% 44%, ${gp.colorA}, ${gp.colorB})`
                    : `linear-gradient(${gp.angle}deg, ${gp.colorA}, ${gp.colorB})`;
                const active =
                  resolvedMode === 'gradient' &&
                  gradType === gp.type &&
                  gradA.toUpperCase() === gp.colorA.toUpperCase() &&
                  gradB.toUpperCase() === gp.colorB.toUpperCase();
                return (
                  <button
                    key={gp.id}
                    type="button"
                    onClick={() =>
                      onUpdateDoc(
                        {
                          bgMode: 'gradient',
                          bgPresetId: doc.bgPresetId === 'transparent' ? 'pure-white' : doc.bgPresetId,
                          bgGradientType: gp.type,
                          bgGradientColorA: gp.colorA,
                          bgGradientColorB: gp.colorB,
                          bgGradientAngle: gp.angle,
                        },
                        true,
                      )
                    }
                    className={`p-1.5 rounded-lg border flex items-center gap-2 text-left cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--st-gold-soft)] border-[var(--st-gold)]'
                        : 'bg-[var(--st-elev)] border-[var(--st-border)] hover:border-[var(--st-border-strong)]'
                    }`}
                  >
                    <span
                      className="w-7 h-7 rounded-md border border-black/15 shrink-0"
                      style={{ background: bgCss }}
                    />
                    <span className="text-[11px] font-medium text-[var(--st-text)] truncate">
                      {lang === 'bn' ? gp.labelBn : gp.labelEn}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ==================== TAB 3: IMAGE BACKGROUND ==================== */}
      {subTab === 'image' && (
        <div className="space-y-3.5">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onUploadBgImage}
              className="flex-1 py-2.5 px-3 rounded-xl bg-[var(--st-emerald)] hover:bg-[var(--st-emerald-hover)] text-white text-[12px] font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <Upload className="w-4 h-4" />
              <span>
                {doc.bgImageSrc
                  ? lang === 'bn' ? 'অন্য ছবি দিন' : 'Change Photo'
                  : lang === 'bn' ? 'ব্যাকগ্রাউন্ড ছবি আপলোড' : 'Upload Background'}
              </span>
            </button>
            {doc.bgImageSrc && (
              <button
                type="button"
                title={lang === 'bn' ? 'ছবি সরান' : 'Remove image'}
                onClick={() =>
                  onUpdateDoc(
                    {
                      bgImageSrc: null,
                      bgMode: 'solid',
                      bgPresetId: doc.customBgColor === '#000000' ? 'pure-black' : 'pure-white',
                    },
                    true,
                  )
                }
                className="w-10 h-10 rounded-xl bg-[var(--st-danger-soft)] border border-[var(--st-danger)]/30 text-[var(--st-danger)] flex items-center justify-center cursor-pointer shrink-0"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>

          {!doc.bgImageSrc ? (
            <div className="p-4 rounded-xl bg-[var(--st-elev)] border border-dashed border-[var(--st-border-strong)] text-center space-y-1.5">
              <ImagePlus className="w-6 h-6 mx-auto text-[var(--st-text-muted)]" />
              <p className="text-[11.5px] font-medium text-[var(--st-text-soft)]">
                {lang === 'bn'
                  ? 'যেকোনো ছবি ব্যাকগ্রাউন্ডে বসান'
                  : 'Use any photo as backdrop'}
              </p>
              <p className="text-[10.5px] text-[var(--st-text-muted)]">
                {lang === 'bn'
                  ? 'ব্লার, জুম, ব্রাইটনেস ও ডার্ক ওভারলে নিয়ন্ত্রণ করুন।'
                  : 'Adjust blur, zoom, brightness, and tint overlay.'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Thumbnail + Use button */}
              <div className="flex items-center gap-2.5 p-2 rounded-xl bg-[var(--st-elev)] border border-[var(--st-border)]">
                <img
                  src={doc.bgImageSrc}
                  alt="Background"
                  className="w-12 h-12 rounded-lg object-cover border border-[var(--st-border-strong)] shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-[11.5px] font-medium text-[var(--st-text)] truncate">
                    {lang === 'bn' ? 'ব্যাকগ্রাউন্ড ছবি' : 'Active Backdrop'}
                  </div>
                  <div className="text-[10px] text-[var(--st-text-muted)]">
                    {resolvedMode === 'image'
                      ? lang === 'bn' ? 'ক্যানভাসে সক্রিয় আছে' : 'Showing on canvas'
                      : lang === 'bn' ? 'দেখাতে নিচে ক্লিক করুন' : 'Click to activate'}
                  </div>
                </div>
                {resolvedMode !== 'image' && (
                  <button
                    type="button"
                    onClick={() => onUpdateDoc({ bgMode: 'image' }, true)}
                    className="px-2.5 py-1.5 rounded-lg bg-[var(--st-gold-soft)] border border-[var(--st-gold)] text-[10.5px] font-semibold text-[var(--st-text)] cursor-pointer shrink-0"
                  >
                    {lang === 'bn' ? 'দেখান' : 'Apply'}
                  </button>
                )}
              </div>

              {/* Fit mode */}
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'cover', bn: 'কভার', en: 'Cover' },
                    { id: 'contain', bn: 'ফিট', en: 'Fit' },
                    { id: 'stretch', bn: 'স্ট্রেচ', en: 'Stretch' },
                  ] as const
                ).map((m) => {
                  const active = (doc.bgImageFit || 'cover') === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onUpdateDoc({ bgMode: 'image', bgImageFit: m.id }, true)}
                      className={`py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                        active
                          ? 'bg-[var(--st-emerald)] border-[var(--st-emerald)] text-white'
                          : 'bg-[var(--st-elev)] border-[var(--st-border)] text-[var(--st-text-soft)] hover:border-[var(--st-border-strong)]'
                      }`}
                    >
                      {lang === 'bn' ? m.bn : m.en}
                    </button>
                  );
                })}
              </div>

              <div className="p-2.5 rounded-xl bg-[var(--st-elev)] border border-[var(--st-border)] space-y-2.5">
                <BgSlider
                  label={lang === 'bn' ? 'জুম' : 'Zoom'}
                  value={doc.bgImageZoom ?? 1}
                  min={1}
                  max={2.5}
                  step={0.05}
                  suffix="×"
                  onChange={(v) => onUpdateDoc({ bgMode: 'image', bgImageZoom: v }, false)}
                />
                <BgSlider
                  label={lang === 'bn' ? 'ডানে / বামে' : 'Pan X'}
                  value={Math.round((doc.bgImagePanX ?? 0) * 100)}
                  min={-100}
                  max={100}
                  suffix="%"
                  onChange={(v) => onUpdateDoc({ bgMode: 'image', bgImagePanX: v / 100 }, false)}
                />
                <BgSlider
                  label={lang === 'bn' ? 'উপরে / নিচে' : 'Pan Y'}
                  value={Math.round((doc.bgImagePanY ?? 0) * 100)}
                  min={-100}
                  max={100}
                  suffix="%"
                  onChange={(v) => onUpdateDoc({ bgMode: 'image', bgImagePanY: v / 100 }, false)}
                />
                <BgSlider
                  label={lang === 'bn' ? 'ব্লার' : 'Blur'}
                  value={doc.bgImageBlur ?? 0}
                  min={0}
                  max={40}
                  suffix="px"
                  onChange={(v) => onUpdateDoc({ bgMode: 'image', bgImageBlur: v }, false)}
                />
                <BgSlider
                  label={lang === 'bn' ? 'ব্রাইটনেস' : 'Brightness'}
                  value={doc.bgImageBrightness ?? 0}
                  min={-60}
                  max={60}
                  suffix="%"
                  onChange={(v) => onUpdateDoc({ bgMode: 'image', bgImageBrightness: v }, false)}
                />
                <BgSlider
                  label={lang === 'bn' ? 'কনট্রাস্ট' : 'Contrast'}
                  value={doc.bgImageContrast ?? 0}
                  min={-50}
                  max={50}
                  suffix="%"
                  onChange={(v) => onUpdateDoc({ bgMode: 'image', bgImageContrast: v }, false)}
                />
              </div>

              {/* Color Tint / Dim Overlay */}
              <div className="p-2.5 rounded-xl bg-[var(--st-elev)] border border-[var(--st-border)] space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-medium text-[var(--st-text-soft)]">
                    {lang === 'bn' ? 'টিণ্ট / ডার্ক ওভারলে' : 'Tint Overlay'}
                  </span>
                  <input
                    type="color"
                    value={doc.bgOverlayColor || '#000000'}
                    onChange={(e) =>
                      onUpdateDoc({ bgMode: 'image', bgOverlayColor: e.target.value }, false)
                    }
                    className="w-6 h-5 rounded cursor-pointer border-0 bg-transparent p-0"
                  />
                </div>
                <BgSlider
                  label={lang === 'bn' ? 'ওভারলে গাঢ়ত্ব' : 'Opacity'}
                  value={doc.bgOverlayOpacity ?? 0}
                  min={0}
                  max={85}
                  suffix="%"
                  onChange={(v) => onUpdateDoc({ bgMode: 'image', bgOverlayOpacity: v }, false)}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 4: PATTERNS, GLOW, VIGNETTE & FRAMES ==================== */}
      {subTab === 'effects' && (
        <div className="space-y-3.5">
          {/* Procedural Pattern */}
          <div className="space-y-2.5">
            <span className="block text-[11px] font-medium text-[var(--st-text-muted)]">
              {lang === 'bn' ? 'টেক্সচার ও প্যাটার্ন' : 'Texture Pattern'}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {BACKGROUND_PATTERN_OPTIONS.map((p) => {
                const active = patternKind === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onUpdateDoc({ bgPattern: p.id }, true)}
                    className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                      active
                        ? 'bg-[var(--st-emerald)] border-[var(--st-emerald)] text-white'
                        : 'bg-[var(--st-elev)] border-[var(--st-border)] text-[var(--st-text-soft)] hover:border-[var(--st-border-strong)]'
                    }`}
                  >
                    {lang === 'bn' ? p.labelBn : p.labelEn}
                  </button>
                );
              })}
            </div>

            {patternKind !== 'none' && (
              <div className="p-2.5 rounded-xl bg-[var(--st-elev)] border border-[var(--st-border)] space-y-2">
                <BgSlider
                  label={lang === 'bn' ? 'প্যাটার্ন স্বচ্ছতা' : 'Pattern Opacity'}
                  value={patternOpacity}
                  min={2}
                  max={65}
                  suffix="%"
                  onChange={(v) => onUpdateDoc({ bgPatternOpacity: v }, false)}
                />
                {patternKind !== 'paper-grain' && (
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[11px] text-[var(--st-text-soft)]">
                      {lang === 'bn' ? 'প্যাটার্নের রঙ' : 'Pattern Color'}
                    </span>
                    <input
                      type="color"
                      value={patternColor}
                      onChange={(e) => onUpdateDoc({ bgPatternColor: e.target.value }, false)}
                      className="w-7 h-6 rounded cursor-pointer border-0 bg-transparent p-0"
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Studio Glow & Vignette */}
          <div className="p-2.5 rounded-xl bg-[var(--st-elev)] border border-[var(--st-border)] space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[var(--st-text-soft)]">
                {lang === 'bn' ? 'লাইটিং ও ভিন্যেট' : 'Lighting & Vignette'}
              </span>
              <button
                type="button"
                onClick={() =>
                  onUpdateDoc(
                    { bgGlowIntensity: 0, bgVignette: 0, bgPattern: 'none' },
                    true,
                  )
                }
                className="text-[10.5px] text-[var(--st-text-muted)] hover:text-[var(--st-text)] flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{lang === 'bn' ? 'রিসেট' : 'Reset'}</span>
              </button>
            </div>

            <BgSlider
              label={lang === 'bn' ? 'সেন্টার গ্লো' : 'Center Glow'}
              value={glowIntensity}
              min={0}
              max={100}
              suffix="%"
              onChange={(v) => onUpdateDoc({ bgGlowIntensity: v, bgGlowColor: glowColor }, false)}
            />
            {glowIntensity > 0 && (
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-[var(--st-text-soft)]">
                  {lang === 'bn' ? 'গ্লো রঙ' : 'Glow Color'}
                </span>
                <input
                  type="color"
                  value={glowColor}
                  onChange={(e) => onUpdateDoc({ bgGlowColor: e.target.value }, false)}
                  className="w-7 h-6 rounded cursor-pointer border-0 bg-transparent p-0"
                />
              </div>
            )}

            <BgSlider
              label={lang === 'bn' ? 'এজ ভিন্যেট' : 'Edge Vignette'}
              value={vignette}
              min={0}
              max={85}
              suffix="%"
              onChange={(v) => onUpdateDoc({ bgVignette: v }, false)}
            />
          </div>

          {/* Decorative Frame Overlays */}
          <div className="pt-2 border-t border-[var(--st-border)]">
            <span className="block text-[11px] font-medium text-[var(--st-text-muted)] mb-2">
              {lang === 'bn' ? 'ফ্রেম ওভারলে' : 'Frame Overlay'}
            </span>
            <div className="flex flex-wrap gap-1.5">
              {frameOptions.map((f) => {
                const active = doc.frameStyle === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onUpdateDoc({ frameStyle: f.id }, true)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium cursor-pointer border transition-colors ${
                      active
                        ? 'bg-[var(--st-emerald)] border-[var(--st-emerald)] text-white'
                        : 'bg-[var(--st-elev)] border-[var(--st-border)] text-[var(--st-text-soft)] hover:border-[var(--st-border-strong)]'
                    }`}
                  >
                    {lang === 'bn' ? f.bn : f.en}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default StudioBackgroundPanel;
