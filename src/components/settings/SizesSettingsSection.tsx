import React from 'react';
import { Ruler } from 'lucide-react';
import { SettingsAccordionHeader } from './SettingsPrimitives';

interface SizesSettingsSectionProps {
  expanded: boolean;
  onToggle: () => void;
  lang: 'bn' | 'en';
  title: string;
  sizes: Array<{ name: string }>;
  newSizeName: string;
  onChangeNewSizeName: (val: string) => void;
  onAddSize: (e: React.FormEvent) => void;
  onDeleteSize: (name: string) => void;
}

export const SizesSettingsSection: React.FC<SizesSettingsSectionProps> = ({
  expanded,
  onToggle,
  lang,
  title,
  sizes,
  newSizeName,
  onChangeNewSizeName,
  onAddSize,
  onDeleteSize,
}) => (
  <div>
    <SettingsAccordionHeader
      expanded={expanded}
      onClick={onToggle}
      icon={<Ruler className="w-4 h-4" />}
      title={title}
      subtitle={`${sizes.length} ${lang === 'bn' ? 'টি সাইজ' : 'sizes'}`}
      locked
    />

    {expanded && (
      <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--border-subtle)] space-y-2.5 bg-[var(--surface-2)]/35">
        <div className="flex flex-wrap gap-1.5">
          {sizes.map((sz) => (
            <span
              key={sz.name}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[var(--surface)] border border-[var(--border)] text-xs font-bold"
            >
              <span>{sz.name}</span>
              <button
                type="button"
                onClick={() => onDeleteSize(sz.name)}
                className="text-[var(--danger)] cursor-pointer"
              >
                ×
              </button>
            </span>
          ))}
        </div>

        <form onSubmit={onAddSize} className="flex gap-2">
          <input
            type="text"
            value={newSizeName}
            onChange={(e) => onChangeNewSizeName(e.target.value)}
            placeholder={lang === 'bn' ? 'নতুন সাইজ (যেমন: 14")' : 'New size (e.g. 14")'}
            className="flex-1 px-3 py-2 rounded-xl glass-input text-xs"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-xl bg-[var(--primary)] text-white text-xs font-bold cursor-pointer tactile"
          >
            {lang === 'bn' ? 'যোগ' : 'Add'}
          </button>
        </form>
      </div>
    )}
  </div>
);
