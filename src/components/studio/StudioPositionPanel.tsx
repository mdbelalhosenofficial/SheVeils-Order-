import React from 'react';
import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Copy,
  Trash2,
} from 'lucide-react';
import type { LogoLayer, ShapeLayer, StudioLayer } from '@/lib/studioTemplates';

interface StudioSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (v: number) => void;
}

interface StudioPositionPanelProps {
  lang: 'bn' | 'en';
  selectedLayer: StudioLayer | null;
  nudgeStepPx: 1 | 5 | 15;
  onNudgeStepChange: (step: 1 | 5 | 15) => void;
  onNudge: (dx: number, dy: number) => void;
  onAlign: (mode: 'left' | 'cx' | 'right' | 'top' | 'cy' | 'bottom') => void;
  onUpdateLayer: (id: string, patch: Partial<StudioLayer>) => void;
  onDuplicateSelected: () => void;
  onDeleteLayer: (id: string) => void;
  renderLogoColorControls: (layer: LogoLayer) => React.ReactNode;
  renderShapeColorControls: (layer: ShapeLayer) => React.ReactNode;
  SliderComponent: React.FC<StudioSliderProps>;
}

export const StudioPositionPanel: React.FC<StudioPositionPanelProps> = ({
  lang,
  selectedLayer,
  nudgeStepPx,
  onNudgeStepChange,
  onNudge,
  onAlign,
  onUpdateLayer,
  onDuplicateSelected,
  onDeleteLayer,
  renderLogoColorControls,
  renderShapeColorControls,
  SliderComponent,
}) => (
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
            onClick={() => onNudgeStepChange(s)}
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
        onClick={() => onNudge(0, -nudgeStepPx)}
        className="h-10 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] flex items-center justify-center cursor-pointer"
      >
        <ArrowUp className="w-4 h-4" />
      </button>
      <div />
      <button
        type="button"
        onClick={() => onNudge(-nudgeStepPx, 0)}
        className="h-10 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] flex items-center justify-center cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
      </button>
      <button
        type="button"
        onClick={() => onAlign('cx')}
        className="h-10 rounded-lg bg-[var(--st-emerald-soft)] border border-[#166241]/60 text-emerald-200 text-[10px] font-semibold cursor-pointer"
      >
        MID
      </button>
      <button
        type="button"
        onClick={() => onNudge(nudgeStepPx, 0)}
        className="h-10 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] flex items-center justify-center cursor-pointer"
      >
        <ArrowRight className="w-4 h-4" />
      </button>
      <div />
      <button
        type="button"
        onClick={() => onNudge(0, nudgeStepPx)}
        className="h-10 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] flex items-center justify-center cursor-pointer"
      >
        <ArrowDown className="w-4 h-4" />
      </button>
      <div />
    </div>

    {selectedLayer && (
      <>
        <div className="grid grid-cols-6 gap-1">
          <button
            type="button"
            onClick={() => onAlign('left')}
            title="Left"
            className="h-8 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] flex items-center justify-center cursor-pointer"
          >
            <AlignLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onAlign('cx')}
            title="Center X"
            className="h-8 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] flex items-center justify-center cursor-pointer"
          >
            <AlignCenterHorizontal className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onAlign('right')}
            title="Right"
            className="h-8 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] flex items-center justify-center cursor-pointer"
          >
            <AlignRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onAlign('top')}
            title="Top"
            className="h-8 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] text-[10px] font-semibold cursor-pointer"
          >
            T
          </button>
          <button
            type="button"
            onClick={() => onAlign('cy')}
            title="Middle Y"
            className="h-8 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] flex items-center justify-center cursor-pointer"
          >
            <AlignCenterVertical className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onAlign('bottom')}
            title="Bottom"
            className="h-8 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] text-[10px] font-semibold cursor-pointer"
          >
            B
          </button>
        </div>

        <div className="space-y-3 pt-2 border-t border-[var(--st-border)]">
          <SliderComponent
            label={lang === 'bn' ? 'সাইজ (Scale)' : 'Scale'}
            value={Math.round(selectedLayer.scale * 100)}
            min={20}
            max={280}
            suffix="%"
            onChange={(v) => onUpdateLayer(selectedLayer.id, { scale: v / 100 })}
          />
          <SliderComponent
            label={lang === 'bn' ? 'ঘোরান (Rotate)' : 'Rotate'}
            value={selectedLayer.rotation}
            min={-180}
            max={180}
            suffix="°"
            onChange={(v) => onUpdateLayer(selectedLayer.id, { rotation: v })}
          />
          <SliderComponent
            label={lang === 'bn' ? 'অপাসিটি' : 'Opacity'}
            value={Math.round(selectedLayer.opacity * 100)}
            min={10}
            max={100}
            suffix="%"
            onChange={(v) => onUpdateLayer(selectedLayer.id, { opacity: v / 100 })}
          />
        </div>

        <div className="grid grid-cols-2 gap-2 pt-2">
          <button
            type="button"
            onClick={onDuplicateSelected}
            className="h-9 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'কপি' : 'Duplicate'}</span>
          </button>
          <button
            type="button"
            onClick={() => onDeleteLayer(selectedLayer.id)}
            className="h-9 rounded-lg bg-[#B84242]/18 hover:bg-[#B84242]/30 border border-[#B84242]/40 text-[var(--st-danger)] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'মুছুন' : 'Delete'}</span>
          </button>
        </div>
      </>
    )}
  </div>
);
