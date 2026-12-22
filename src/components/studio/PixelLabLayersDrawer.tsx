import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Lock,
  Pencil,
  Plus,
  Shapes,
  Sparkles,
  Tag,
  Trash2,
  Type,
  Unlock,
  X,
} from 'lucide-react';
import type { StudioLayer } from '@/lib/studioTemplates';

export interface PixelLabLayersDrawerProps {
  open: boolean;
  lang: 'bn' | 'en';
  layers: StudioLayer[];
  selectedId: string | null;
  onClose: () => void;
  onSelect: (id: string) => void;
  onEdit: (layer: StudioLayer) => void;
  onToggleLock: (id: string) => void;
  onToggleVisible: (id: string) => void;
  onDelete: (id: string) => void;
  onMove: (id: string, dir: 'up' | 'down') => void;
  onQuickAdd: (kind: 'text' | 'badge' | 'photo') => void;
}

function getLayerIcon(type: StudioLayer['type']) {
  if (type === 'text') return Type;
  if (type === 'badge') return Tag;
  if (type === 'image') return ImageIcon;
  if (type === 'sticker') return Sparkles;
  return Shapes;
}

function getLayerLabel(layer: StudioLayer): string {
  if (layer.type === 'text') return layer.text.replace(/\n/g, ' ').slice(0, 26) || 'Text';
  if (layer.type === 'badge') return `${layer.currency || ''}${layer.price || '0'}${layer.label ? ` · ${layer.label}` : ''}`;
  return layer.name || layer.type;
}

const PixelLabLayersDrawer: React.FC<PixelLabLayersDrawerProps> = ({
  open,
  lang,
  layers,
  selectedId,
  onClose,
  onSelect,
  onEdit,
  onToggleLock,
  onToggleVisible,
  onDelete,
  onMove,
  onQuickAdd,
}) => {
  if (!open) return null;

  const reversed = [...layers].reverse();

  return (
    <div
      className="fixed inset-0 z-40 flex"
      onClick={onClose}
    >
      {/* Subtle scrim so canvas remains visible on the right */}
      <div className="flex-1 bg-black/28 backdrop-blur-[1px] order-2" />

      {/* PixelLab-style Left Overlay Drawer */}
      <aside
        className="order-1 w-[274px] sm:w-[300px] max-w-[82vw] h-full bg-[var(--st-surface)] border-r border-[var(--st-border-strong)] shadow-2xl flex flex-col z-10"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Blue Header strip matching PixelLab */}
        <div className="shrink-0 h-11 px-3 bg-[#2D70E8] text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-semibold tracking-wide truncate">
              {lang === 'bn' ? `লেয়ার (${layers.length})` : `Layers (${layers.length})`}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close layers"
            className="w-7 h-7 rounded-md hover:bg-white/15 flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Quick Add Strip */}
        <div className="shrink-0 px-2.5 py-2 border-b border-[var(--st-border)] grid grid-cols-3 gap-1.5 bg-[var(--st-surface-2)]">
          <button
            type="button"
            onClick={() => onQuickAdd('text')}
            className="h-8 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] text-[11px] font-medium text-[var(--st-text)] flex items-center justify-center gap-1 cursor-pointer"
          >
            <Plus className="w-3 h-3 text-[#2D70E8]" />
            <span>{lang === 'bn' ? 'টেক্সট' : 'Text'}</span>
          </button>
          <button
            type="button"
            onClick={() => onQuickAdd('badge')}
            className="h-8 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] text-[11px] font-medium text-[var(--st-text)] flex items-center justify-center gap-1 cursor-pointer"
          >
            <Plus className="w-3 h-3 text-[#2D70E8]" />
            <span>{lang === 'bn' ? 'প্রাইস' : 'Price'}</span>
          </button>
          <button
            type="button"
            onClick={() => onQuickAdd('photo')}
            className="h-8 rounded-lg bg-[var(--st-elev)] hover:bg-[var(--st-elev-hover)] border border-[var(--st-border)] text-[11px] font-medium text-[var(--st-text)] flex items-center justify-center gap-1 cursor-pointer"
          >
            <Plus className="w-3 h-3 text-[#2D70E8]" />
            <span>{lang === 'bn' ? 'ছবি' : 'Photo'}</span>
          </button>
        </div>

        {/* Layer Cards List (Topmost layer at top, just like PixelLab) */}
        <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
          {reversed.length === 0 ? (
            <div className="py-12 px-4 text-center text-[var(--st-text-muted)] text-xs space-y-1">
              <p className="font-medium text-[var(--st-text-soft)]">
                {lang === 'bn' ? 'কোনো লেয়ার নেই' : 'No layers yet'}
              </p>
              <p className="text-[11px]">
                {lang === 'bn' ? 'উপর থেকে টেক্সট, প্রাইস বা ছবি যোগ করুন।' : 'Add text, price tag, or photo above.'}
              </p>
            </div>
          ) : (
            reversed.map((layer, revIdx) => {
              const Icon = getLayerIcon(layer.type);
              const selected = layer.id === selectedId;
              const isTop = revIdx === 0;
              const isBottom = revIdx === reversed.length - 1;

              return (
                <div
                  key={layer.id}
                  onClick={() => onSelect(layer.id)}
                  className={`rounded-xl border transition-colors cursor-pointer overflow-hidden ${
                    selected
                      ? 'bg-[var(--st-blue-soft)] border-[#2D70E8]'
                      : 'bg-[var(--st-elev)] border-[var(--st-border)] hover:border-[var(--st-border-strong)]'
                  }`}
                >
                  <div className="flex items-stretch">
                    {/* Left Vertical Reorder Grip */}
                    <div
                      className="w-7 shrink-0 border-r border-[var(--st-border)] flex flex-col items-center justify-center bg-[var(--st-surface-2)]/60"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        disabled={isTop}
                        onClick={() => onMove(layer.id, 'up')}
                        aria-label="Bring forward"
                        className="w-7 h-6 flex items-center justify-center text-[var(--st-text-muted)] hover:text-[var(--st-text)] disabled:opacity-20 cursor-pointer"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={isBottom}
                        onClick={() => onMove(layer.id, 'down')}
                        aria-label="Send backward"
                        className="w-7 h-6 flex items-center justify-center text-[var(--st-text-muted)] hover:text-[var(--st-text)] disabled:opacity-20 cursor-pointer"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    </div>

                    {/* Preview Name */}
                    <div className="flex-1 min-w-0 px-2.5 py-2 flex items-center gap-2">
                      {layer.type === 'image' ? (
                        <img
                          src={layer.src}
                          alt=""
                          className="w-7 h-7 rounded-md object-cover border border-[var(--st-border-strong)] shrink-0"
                        />
                      ) : (
                        <span className="w-7 h-7 rounded-md bg-[var(--st-surface)] border border-[var(--st-border)] flex items-center justify-center shrink-0">
                          <Icon className="w-3.5 h-3.5 text-[var(--st-text-soft)]" />
                        </span>
                      )}
                      <span
                        className={`text-[11.5px] font-medium truncate ${
                          layer.visible ? 'text-[var(--st-text)]' : 'text-[var(--st-text-muted)] line-through'
                        }`}
                      >
                        {getLayerLabel(layer)}
                      </span>
                    </div>

                    {/* 2x2 Action Grid matching PixelLab screenshot #8 */}
                    <div
                      className="w-[62px] shrink-0 grid grid-cols-2 border-l border-[var(--st-border)]"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => onToggleLock(layer.id)}
                        title={layer.locked ? 'Unlock' : 'Lock'}
                        className={`h-7 flex items-center justify-center border-r border-b border-[var(--st-border)] cursor-pointer hover:bg-[var(--st-elev-hover)] ${
                          layer.locked ? 'text-[#2D70E8]' : 'text-[var(--st-text-muted)]'
                        }`}
                      >
                        {layer.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => onEdit(layer)}
                        title="Edit"
                        className="h-7 flex items-center justify-center border-b border-[var(--st-border)] text-[var(--st-text-muted)] hover:text-[#2D70E8] hover:bg-[var(--st-elev-hover)] cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleVisible(layer.id)}
                        title={layer.visible ? 'Hide' : 'Show'}
                        className={`h-7 flex items-center justify-center border-r border-[var(--st-border)] cursor-pointer hover:bg-[var(--st-elev-hover)] ${
                          !layer.visible ? 'text-amber-500' : 'text-[var(--st-text-muted)]'
                        }`}
                      >
                        {layer.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => onDelete(layer.id)}
                        title="Delete"
                        className="h-7 flex items-center justify-center text-[var(--st-text-muted)] hover:text-[var(--st-danger)] hover:bg-[var(--st-danger-soft)] cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
};

export default PixelLabLayersDrawer;
