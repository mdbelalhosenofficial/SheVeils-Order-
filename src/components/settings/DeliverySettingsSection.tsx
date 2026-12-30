import React from 'react';
import { Save, Truck } from 'lucide-react';
import { SettingsAccordionHeader } from './SettingsPrimitives';

interface DeliverySettingsSectionProps {
  expanded: boolean;
  onToggle: () => void;
  lang: 'bn' | 'en';
  title: string;
  teamVisibilityLabel: string;
  insideDhakaLabel: string;
  outsideDhakaLabel: string;
  saveLabel: string;
  teamVisible: boolean;
  onToggleTeamVisible: (checked: boolean) => void;
  delInside: number;
  delOutside: number;
  onChangeDelInside: (val: number) => void;
  onChangeDelOutside: (val: number) => void;
  busy: boolean;
  onSave: () => void;
}

export const DeliverySettingsSection: React.FC<DeliverySettingsSectionProps> = ({
  expanded,
  onToggle,
  lang,
  title,
  teamVisibilityLabel,
  insideDhakaLabel,
  outsideDhakaLabel,
  saveLabel,
  teamVisible,
  onToggleTeamVisible,
  delInside,
  delOutside,
  onChangeDelInside,
  onChangeDelOutside,
  busy,
  onSave,
}) => (
  <div>
    <SettingsAccordionHeader
      expanded={expanded}
      onClick={onToggle}
      icon={<Truck className="w-4 h-4" />}
      title={title}
      subtitle={
        lang === 'bn'
          ? `ঢাকা ৳${delInside} · বাইরে ৳${delOutside}`
          : `Dhaka ৳${delInside} · Outside ৳${delOutside}`
      }
      locked
    />

    {expanded && (
      <div className="px-3.5 pb-3.5 pt-2.5 border-t border-[var(--border-subtle)] space-y-3 bg-[var(--surface-2)]/35">
        <label
          className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border cursor-pointer ${
            teamVisible
              ? 'bg-blue-500/10 border-[var(--primary)]/40 text-[var(--text)]'
              : 'bg-[var(--surface)] border-[var(--border-subtle)] text-[var(--text)]'
          }`}
        >
          <span className="text-xs font-semibold">{teamVisibilityLabel}</span>
          <input
            type="checkbox"
            checked={teamVisible}
            onChange={(e) => onToggleTeamVisible(e.target.checked)}
            className="w-4 h-4 accent-[var(--primary)]"
          />
        </label>

        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] font-semibold text-[var(--text-soft)] mb-1">
              {insideDhakaLabel} (৳)
            </label>
            <input
              type="number"
              value={delInside}
              onChange={(e) => onChangeDelInside(Math.max(0, Number(e.target.value) || 0))}
              className="w-full px-3 py-2 rounded-xl glass-input text-sm font-bold tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[var(--text-soft)] mb-1">
              {outsideDhakaLabel} (৳)
            </label>
            <input
              type="number"
              value={delOutside}
              onChange={(e) => onChangeDelOutside(Math.max(0, Number(e.target.value) || 0))}
              className="w-full px-3 py-2 rounded-xl glass-input text-sm font-bold tabular-nums"
            />
          </div>
        </div>

        <button
          type="button"
          disabled={busy}
          onClick={onSave}
          className="w-full py-2.5 rounded-xl bg-[var(--primary)] text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer tactile"
        >
          <Save className="w-4 h-4" />
          <span>{saveLabel}</span>
        </button>
      </div>
    )}
  </div>
);
