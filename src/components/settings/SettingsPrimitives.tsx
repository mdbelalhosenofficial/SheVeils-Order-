import React from 'react';
import { ChevronDown, Lock } from 'lucide-react';

export function parseCommaList(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(',')
        .map((v) => v.trim())
        .filter(Boolean),
    ),
  );
}

export const SwitchPill: React.FC<{ checked: boolean }> = ({ checked }) => (
  <span
    className={`w-10 h-5.5 rounded-full p-0.5 flex items-center shrink-0 ${
      checked
        ? 'bg-[var(--primary)] justify-end'
        : 'bg-slate-300 dark:bg-slate-600 justify-start'
    }`}
  >
    <span className="w-4.5 h-4.5 rounded-full bg-white shadow-xs" />
  </span>
);

export const SettingsAccordionHeader: React.FC<{
  expanded: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  locked?: boolean;
}> = ({ expanded, onClick, icon, title, subtitle, locked }) => (
  <button
    type="button"
    aria-expanded={expanded}
    onClick={onClick}
    className="w-full min-h-[54px] px-3.5 py-2.5 flex items-center justify-between gap-3 cursor-pointer text-left"
  >
    <span className="flex items-center gap-3 min-w-0">
      <span className="w-8 h-8 rounded-xl bg-[var(--surface-2)] text-[var(--primary)] flex items-center justify-center shrink-0">
        {icon}
      </span>
      <span className="min-w-0">
        <span className="flex items-center gap-1.5 text-[13.5px] font-bold text-[var(--text)] truncate">
          <span className="truncate">{title}</span>
          {locked && <Lock className="w-3 h-3 text-[var(--primary)] shrink-0" />}
        </span>
        <span className="block text-[11px] text-[var(--text-soft)] tabular-nums truncate">
          {subtitle}
        </span>
      </span>
    </span>
    <ChevronDown
      className={`w-4 h-4 text-[var(--text-soft)] shrink-0 ${
        expanded ? 'rotate-180 text-[var(--primary)]' : ''
      }`}
    />
  </button>
);
