import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { triggerHaptic } from '@/lib/haptics';

export interface PortalSelectOption<T extends string = string> {
  value: T;
  label: string;
  /** Optional subtle color indicator class for the dot/swatch, e.g. 'bg-amber-500' */
  dotClass?: string;
  /** Optional text color class when selected, e.g. 'text-amber-700 dark:text-amber-300' */
  activeTextClass?: string;
  /** Optional solid highlight background class when selected, e.g. 'bg-amber-50 dark:bg-amber-500/15' */
  activeBgClass?: string;
  /** Optional checkmark color class when selected */
  checkClass?: string;
  /** Optional icon rendered to the left of label */
  icon?: React.ReactNode;
}

interface PortalSelectProps<T extends string = string> {
  value: T;
  options: PortalSelectOption<T>[];
  onChange: (value: T) => void;
  ariaLabel?: string;
  className?: string;
  menuMinWidth?: number;
  compact?: boolean;
}

interface MenuCoords {
  top?: number;
  bottom?: number;
  left: number;
  width: number;
  maxHeight: number;
  openUpward: boolean;
}

export function PortalSelect<T extends string = string>({
  value,
  options,
  onChange,
  ariaLabel,
  className = '',
  menuMinWidth = 190,
  compact = false,
}: PortalSelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<MenuCoords | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  const selectedOption = options.find((o) => o.value === value) || options[0];

  const computePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    // Reserve space at bottom on mobile so menu never fights floating nav bar
    const bottomReserve = vw < 768 ? 96 : 16;
    const topReserve = 16;
    const gap = 6;

    const spaceBelow = Math.max(0, vh - bottomReserve - rect.bottom - gap);
    const spaceAbove = Math.max(0, rect.top - topReserve - gap);
    const estimatedMenuHeight = Math.min(280, options.length * 42 + 12);

    const openUpward = spaceBelow < Math.min(180, estimatedMenuHeight) && spaceAbove > spaceBelow;
    const maxHeight = Math.max(140, Math.min(300, openUpward ? spaceAbove : spaceBelow));

    const width = Math.min(vw - 16, Math.max(rect.width, menuMinWidth));
    let left = rect.left;
    if (left + width > vw - 8) {
      left = Math.max(8, rect.right - width);
    }
    if (left < 8) left = 8;

    setCoords({
      top: openUpward ? undefined : rect.bottom + gap,
      bottom: openUpward ? vh - rect.top + gap : undefined,
      left,
      width,
      maxHeight,
      openUpward,
    });
  };

  useLayoutEffect(() => {
    if (!open) return;
    computePosition();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;
    const onResizeOrScroll = () => computePosition();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('resize', onResizeOrScroll);
    window.addEventListener('scroll', onResizeOrScroll, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('resize', onResizeOrScroll);
      window.removeEventListener('scroll', onResizeOrScroll, true);
      window.removeEventListener('keydown', onKeyDown);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          triggerHaptic('light');
          setOpen((prev) => !prev);
        }}
        className={`flex items-center justify-between gap-2 text-left cursor-pointer tactile ${
          compact ? 'px-2.5 py-1.5 rounded-xl text-xs' : 'w-full px-3.5 py-2.5 rounded-2xl text-xs'
        } glass-input font-semibold text-[var(--text)] ${
          open ? 'ring-2 ring-[var(--primary)]/35 border-[var(--primary)]' : ''
        } ${className}`}
      >
        <span className="flex items-center gap-2 min-w-0">
          {selectedOption?.icon ? (
            <span className="shrink-0 flex items-center">{selectedOption.icon}</span>
          ) : selectedOption?.dotClass ? (
            <span className={`w-2 h-2 rounded-full shrink-0 ${selectedOption.dotClass}`} />
          ) : null}
          <span className="truncate">{selectedOption?.label || ''}</span>
        </span>
        <ChevronDown
          className={`w-3.5 h-3.5 text-[var(--text-soft)] shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180 text-[var(--primary)]' : ''
          }`}
        />
      </button>

      {open &&
        coords &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[9999]"
            aria-modal="false"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Click-away transparent backdrop */}
            <div
              className="fixed inset-0 z-[9998] bg-black/15"
              onClick={() => setOpen(false)}
              aria-hidden="true"
            />

            {/* Solid opaque menu panel rendered on document.body above everything */}
            <div
              ref={menuRef}
              role="listbox"
              aria-label={ariaLabel}
              style={{
                position: 'fixed',
                top: coords.top,
                bottom: coords.bottom,
                left: coords.left,
                width: coords.width,
                maxHeight: coords.maxHeight,
              }}
              className="z-[9999] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-1.5 space-y-0.5"
            >
              {options.map((opt) => {
                const isSelected = opt.value === value;
                const activeBg =
                  opt.activeBgClass || 'bg-blue-50 dark:bg-blue-500/20';
                const activeText =
                  opt.activeTextClass || 'text-blue-700 dark:text-blue-300';
                const checkColor =
                  opt.checkClass || 'text-blue-600 dark:text-blue-400';

                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      triggerHaptic('light');
                      onChange(opt.value);
                      setOpen(false);
                    }}
                    className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between gap-2 text-left text-xs font-bold cursor-pointer transition-colors ${
                      isSelected
                        ? `${activeBg} ${activeText}`
                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {opt.icon ? (
                        <span className="shrink-0 flex items-center">{opt.icon}</span>
                      ) : opt.dotClass ? (
                        <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${opt.dotClass}`} />
                      ) : null}
                      <span className="truncate">{opt.label}</span>
                    </span>

                    {isSelected && (
                      <Check className={`w-4 h-4 shrink-0 stroke-[2.75] ${checkColor}`} />
                    )}
                  </button>
                );
              })}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
