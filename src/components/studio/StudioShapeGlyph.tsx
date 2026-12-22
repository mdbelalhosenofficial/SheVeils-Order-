import React from 'react';
import type { ImageMaskShape, StickerKind } from '@/lib/studioTemplates';

export const MaskShapeGlyph: React.FC<{ shape: ImageMaskShape; className?: string }> = ({
  shape,
  className = 'w-5 h-5',
}) => {
  switch (shape) {
    case 'none':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor">
          <rect x="3" y="4" width="18" height="16" rx="1" />
        </svg>
      );
    case 'rounded':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor">
          <rect x="3" y="4" width="18" height="16" rx="4" />
        </svg>
      );
    case 'squircle':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor">
          <rect x="3" y="3" width="18" height="18" rx="6.5" />
        </svg>
      );
    case 'circle':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor">
          <circle cx="12" cy="12" r="9" />
        </svg>
      );
    case 'arch':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor">
          <path d="M4 21V11a8 8 0 0 1 16 0v10H4z" />
        </svg>
      );
    case 'pill':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor">
          <rect x="5" y="2.5" width="14" height="19" rx="7" />
        </svg>
      );
    case 'diamond':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor">
          <path d="M12 2.5 21.5 12 12 21.5 2.5 12z" />
        </svg>
      );
    case 'hexagon':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor">
          <path d="M12 2.5 20.2 7.25v9.5L12 21.5l-8.2-4.75v-9.5z" />
        </svg>
      );
    case 'octagon':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor">
          <path d="M8.1 3h7.8L21 8.1v7.8L15.9 21H8.1L3 15.9V8.1z" />
        </svg>
      );
    case 'heart':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor">
          <path d="M12 20.6C7 16.5 3 13 3 8.8A4.8 4.8 0 0 1 12 6.5a4.8 4.8 0 0 1 9 2.3c0 4.2-4 7.7-9 11.8z" />
        </svg>
      );
    case 'star':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor">
          <path d="m12 2.4 2.9 5.9 6.5.9-4.7 4.6 1.1 6.5L12 17.2l-5.8 3.1 1.1-6.5-4.7-4.6 6.5-.9z" />
        </svg>
      );
    case 'leaf':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor">
          <path d="M5 3h7a9 9 0 0 1 9 9v7a2 2 0 0 1-2 2h-7a9 9 0 0 1-9-9V5a2 2 0 0 1 2-2z" />
        </svg>
      );
    case 'teardrop':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor">
          <path d="M12 2.4C15.5 7 19.5 11.4 19.5 14.8a7.5 7.5 0 1 1-15 0C4.5 11.4 8.5 7 12 2.4z" />
        </svg>
      );
  }
};

export const StickerThumbGlyph: React.FC<{
  kind: StickerKind;
  color: string;
  accent: string;
  className?: string;
}> = ({ kind, color, accent, className = 'w-9 h-9' }) => {
  if (kind === 'five-star') {
    return (
      <svg viewBox="0 0 60 22" className="w-11 h-5">
        {[6, 18, 30, 42, 54].map((cx) => (
          <path
            key={cx}
            d={`M${cx} 4l1.9 3.8 4.2.6-3 3 .7 4.2-3.8-2-3.8 2 .7-4.2-3-3 4.2-.6z`}
            fill={color}
          />
        ))}
      </svg>
    );
  }
  if (kind === 'crescent-star') {
    return (
      <svg viewBox="0 0 36 36" className={className}>
        <path
          d="M21 5.5A12.5 12.5 0 1 0 28.5 25 10.2 10.2 0 1 1 21 5.5z"
          fill={color}
        />
        <path
          d="m25 10 1.4 2.8 3.1.5-2.2 2.2.5 3.1-2.8-1.5-2.8 1.5.5-3.1-2.2-2.2 3.1-.5z"
          fill={accent}
        />
      </svg>
    );
  }
  if (kind === 'botanical-leaf') {
    return (
      <svg viewBox="0 0 36 36" className={className} fill="none">
        <path d="M18 32Q20 18 18 4" stroke={color} strokeWidth="2" strokeLinecap="round" />
        <ellipse cx="12" cy="12" rx="5" ry="2.2" transform="rotate(-35 12 12)" fill={color} />
        <ellipse cx="24" cy="12" rx="5" ry="2.2" transform="rotate(35 24 12)" fill={color} />
        <ellipse cx="11.5" cy="20" rx="5.5" ry="2.4" transform="rotate(-32 11.5 20)" fill={color} />
        <ellipse cx="24.5" cy="20" rx="5.5" ry="2.4" transform="rotate(32 24.5 20)" fill={color} />
      </svg>
    );
  }
  if (kind === 'free-delivery' || kind === 'cod-available') {
    return (
      <svg viewBox="0 0 54 26" className="w-12 h-6">
        <rect x="2" y="2" width="50" height="22" rx="6" fill={color} stroke={accent} strokeWidth="2" />
        <rect x="5" y="5" width="44" height="16" rx="4" fill="none" stroke={accent} strokeWidth="0.9" strokeDasharray="3 2" />
        <text x="27" y="16" textAnchor="middle" fill="#FFFDF8" fontSize="6.6" fontWeight="800" fontFamily="sans-serif">
          {kind === 'free-delivery' ? 'FREE DEL.' : 'COD OK'}
        </text>
      </svg>
    );
  }
  if (kind === 'discount-burst') {
    return (
      <svg viewBox="0 0 36 36" className={className}>
        <polygon
          points="18,2 22,6 27,4 28,9 33,10 31,15 34,19 30,22 31,27 26,28 24,33 19,31 15,34 12,30 7,31 6,26 2,23 5,18 2,13 7,10 8,5 13,6"
          fill={color}
          stroke={accent}
          strokeWidth="1.5"
        />
        <text x="18" y="21" textAnchor="middle" fill="#FFF" fontSize="8" fontWeight="800" fontFamily="sans-serif">
          -20%
        </text>
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 36 36" className={className}>
      <circle cx="18" cy="18" r="15" fill={color} stroke={accent} strokeWidth="2" />
      <circle cx="18" cy="18" r="11.5" fill="none" stroke={accent} strokeWidth="0.9" strokeDasharray="2.5 2" />
      <path d="m18 8.5 1.3 2.6 2.9.4-2.1 2 .5 2.9L18 15l-2.6 1.4.5-2.9-2.1-2 2.9-.4z" fill={accent} />
      <text x="18" y="23.5" textAnchor="middle" fill="#FFFDF8" fontSize="5" fontWeight="800" fontFamily="sans-serif">
        {kind === 'verified-original'
          ? 'ORIG.'
          : kind === 'new-arrival'
            ? 'NEW'
            : kind === 'premium-fabric'
              ? 'PREM.'
              : kind === 'best-seller'
                ? 'BEST'
                : kind === 'limited-edition'
                  ? 'LTD.'
                  : 'CRAFT'}
      </text>
    </svg>
  );
};
