import React from 'react';
import { Palette } from 'lucide-react';
import type { ShapeLayer } from '@/lib/studioTemplates';
import { QUICK_COLOR_SWATCHES, toSafeHexColor } from './studioPageConstants';

interface StudioShapeColorPanelProps {
  layer: ShapeLayer;
  lang: 'bn' | 'en';
  onUpdate: (patch: Partial<ShapeLayer>, pushUndo?: boolean) => void;
  SliderComponent: React.FC<{
    label: string;
    value: number;
    min: number;
    max: number;
    suffix?: string;
    onChange: (value: number) => void;
  }>;
}

export const StudioShapeColorPanel: React.FC<StudioShapeColorPanelProps> = ({
  layer,
  lang,
  onUpdate,
  SliderComponent,
}) => {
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
            onClick={() => onUpdate({ fillColor: 'transparent' }, true)}
            className="text-[10px] font-medium text-[var(--st-text-muted)] hover:text-[#C8A355] cursor-pointer"
          >
            {lang === 'bn' ? 'ভিতর স্বচ্ছ' : 'No Fill'}
          </button>
        )}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[10px] text-[var(--st-text-muted)]">
          <span>{lang === 'bn' ? 'ভিতরের রঙ (Fill)' : 'Fill Color'}</span>
          <span className="font-mono uppercase">
            {isTransparentFill ? (lang === 'bn' ? 'স্বচ্ছ' : 'NONE') : fillHex}
          </span>
        </div>
        <div className="grid grid-cols-6 gap-1.5">
          {QUICK_COLOR_SWATCHES.map((sw) => {
            const active = !isTransparentFill && fillHex.toLowerCase() === sw.hex.toLowerCase();
            return (
              <button
                key={sw.hex}
                type="button"
                title={sw.name}
                onClick={() => onUpdate({ fillColor: sw.hex }, true)}
                style={{ backgroundColor: sw.hex }}
                className={`h-7 rounded-md border cursor-pointer transition-transform active:scale-95 ${
                  active ? 'border-[#C8A355] ring-2 ring-[#C8A355]/75' : 'border-white/25'
                }`}
              />
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="flex items-center justify-between bg-[var(--st-surface)] border border-[var(--st-border)] px-2.5 py-1.5 rounded-lg cursor-pointer">
          <span className="text-[10.5px] text-[var(--st-text-soft)]">
            {lang === 'bn' ? 'কাস্টম ফিল' : 'Fill Picker'}
          </span>
          <input
            type="color"
            value={fillHex}
            onChange={(e) => onUpdate({ fillColor: e.target.value })}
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
              onUpdate({
                strokeColor: e.target.value,
                strokeWidth: layer.strokeWidth > 0 ? layer.strokeWidth : 2,
              })
            }
            className="w-6 h-5 bg-transparent cursor-pointer border-0 p-0"
          />
        </label>
      </div>

      <div className="grid grid-cols-6 gap-1.5">
        {QUICK_COLOR_SWATCHES.slice(0, 6).map((sw) => {
          const active = strokeHex.toLowerCase() === sw.hex.toLowerCase();
          return (
            <button
              key={`st-${sw.hex}`}
              type="button"
              title={`Stroke ${sw.name}`}
              onClick={() =>
                onUpdate(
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

      <SliderComponent
        label={lang === 'bn' ? 'বর্ডার পুরুত্ব' : 'Stroke Width'}
        value={layer.strokeWidth}
        min={0}
        max={20}
        suffix="px"
        onChange={(v) => onUpdate({ strokeWidth: v })}
      />
      <SliderComponent
        label={lang === 'bn' ? 'কর্নার রাউন্ড' : 'Corner Radius'}
        value={layer.cornerRadius}
        min={0}
        max={120}
        suffix="px"
        onChange={(v) => onUpdate({ cornerRadius: v })}
      />
      <button
        type="button"
        onClick={() => onUpdate({ shadowEnabled: !layer.shadowEnabled }, true)}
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
