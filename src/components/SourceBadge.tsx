import React, { useId } from 'react';
import type { OrderSource } from '@/types';

export const ORDER_SOURCES: Array<{
  id: OrderSource;
  labelBn: string;
  labelEn: string;
}> = [
  { id: 'messenger', labelBn: 'Messenger', labelEn: 'Messenger' },
  { id: 'whatsapp', labelBn: 'WhatsApp', labelEn: 'WhatsApp' },
  { id: 'instagram', labelBn: 'Instagram', labelEn: 'Instagram' },
  { id: 'tiktok', labelBn: 'TikTok', labelEn: 'TikTok' },
  { id: 'facebook', labelBn: 'Facebook', labelEn: 'Facebook' },
  { id: 'phone', labelBn: 'ফোন', labelEn: 'Phone' },
  { id: 'other', labelBn: 'অন্যান্য', labelEn: 'Other' },
];

const MessengerLogo: React.FC<{ className?: string }> = ({ className }) => {
  const gradId = useId();
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <defs>
        <radialGradient id={gradId} cx="19%" cy="99%" r="108%">
          <stop offset="0%" stopColor="#0099FF" />
          <stop offset="60%" stopColor="#A033FF" />
          <stop offset="93%" stopColor="#FF5280" />
          <stop offset="100%" stopColor="#FF7061" />
        </radialGradient>
      </defs>
      <path
        fill={`url(#${gradId})`}
        d="M12 2C6.36 2 2 6.13 2 11.7c0 2.91 1.19 5.44 3.14 7.17.16.14.26.35.27.57l.05 1.78a.8.8 0 0 0 1.12.71l1.98-.87c.17-.08.36-.09.54-.04.92.25 1.9.38 2.9.38 5.64 0 10-4.13 10-9.7S17.64 2 12 2Z"
      />
      <path
        fill="#FFFFFF"
        d="m13.02 14.43-2.55-2.72-4.97 2.72 5.47-5.8 2.61 2.72 4.91-2.72-5.47 5.8Z"
      />
    </svg>
  );
};

const WhatsAppLogo: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="#25D366"
      d="M12 2a9.93 9.93 0 0 0-8.6 14.9L2.2 21.8l5.03-1.18A9.95 9.95 0 1 0 12 2Z"
    />
    <path
      fill="#FFFFFF"
      d="M17.34 14.5c-.27-.14-1.6-.79-1.85-.88-.25-.09-.43-.14-.61.14-.18.27-.7.88-.86 1.06-.16.18-.32.2-.59.07a7.4 7.4 0 0 1-2.19-1.35 8.2 8.2 0 0 1-1.52-1.89c-.16-.27-.02-.42.12-.55.12-.12.27-.32.41-.48.14-.16.18-.27.27-.45.09-.18.05-.34-.02-.48-.07-.14-.61-1.47-.84-2.01-.22-.53-.44-.46-.61-.47h-.52c-.18 0-.48.07-.73.34-.25.27-.95.93-.95 2.27s.98 2.63 1.11 2.81c.14.18 1.92 2.94 4.66 4.12.65.28 1.16.45 1.56.57.65.21 1.25.18 1.72.11.52-.08 1.6-.65 1.83-1.29.23-.63.23-1.18.16-1.29-.07-.11-.25-.18-.52-.32Z"
    />
  </svg>
);

const InstagramLogo: React.FC<{ className?: string }> = ({ className }) => {
  const gradId = useId();
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <defs>
        <radialGradient id={gradId} cx="30%" cy="107%" r="150%">
          <stop offset="0%" stopColor="#FDF497" />
          <stop offset="8%" stopColor="#FDF497" />
          <stop offset="45%" stopColor="#FD5949" />
          <stop offset="62%" stopColor="#D6249F" />
          <stop offset="92%" stopColor="#285AEB" />
        </radialGradient>
      </defs>
      <rect x="2" y="2" width="20" height="20" rx="6" fill={`url(#${gradId})`} />
      <rect
        x="5.3"
        y="5.3"
        width="13.4"
        height="13.4"
        rx="3.9"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="1.65"
      />
      <circle cx="12" cy="12" r="3.2" fill="none" stroke="#FFFFFF" strokeWidth="1.65" />
      <circle cx="15.8" cy="8.2" r="1.05" fill="#FFFFFF" />
    </svg>
  );
};

const TikTokLogo: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <rect x="2" y="2" width="20" height="20" rx="6" fill="#111111" />
    <path
      fill="#25F4EE"
      d="M14.15 5.4h1.7c.18 1.38.98 2.4 2.35 2.66v1.77a5.1 5.1 0 0 1-2.35-.74v4.78a4.25 4.25 0 1 1-3.65-4.2v1.87a2.4 2.4 0 1 0 1.95 2.33V5.4Z"
      transform="translate(-0.55 -0.35)"
    />
    <path
      fill="#FE2C55"
      d="M14.15 5.4h1.7c.18 1.38.98 2.4 2.35 2.66v1.77a5.1 5.1 0 0 1-2.35-.74v4.78a4.25 4.25 0 1 1-3.65-4.2v1.87a2.4 2.4 0 1 0 1.95 2.33V5.4Z"
      transform="translate(0.55 0.35)"
    />
    <path
      fill="#FFFFFF"
      d="M14.15 5.4h1.7c.18 1.38.98 2.4 2.35 2.66v1.77a5.1 5.1 0 0 1-2.35-.74v4.78a4.25 4.25 0 1 1-3.65-4.2v1.87a2.4 2.4 0 1 0 1.95 2.33V5.4Z"
    />
  </svg>
);

const FacebookLogo: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10" fill="#1877F2" />
    <path
      fill="#FFFFFF"
      d="M15.36 15.27 15.8 12.4h-2.75v-1.86c0-.79.38-1.56 1.62-1.56h1.26V6.53s-1.14-.2-2.23-.2c-2.27 0-3.75 1.38-3.75 3.87V12.4H7.43v2.87h2.52V22a10.1 10.1 0 0 0 3.1 0v-6.73h2.31Z"
    />
  </svg>
);

const PhoneLogo: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10" fill="#10B981" />
    <path
      fill="#FFFFFF"
      d="M16.1 14.37a7.3 7.3 0 0 1-2.27-.36.64.64 0 0 0-.64.16l-1.15.9a9.6 9.6 0 0 1-4.12-4.12l.88-1.13c.16-.17.22-.42.16-.65a7.3 7.3 0 0 1-.36-2.27.64.64 0 0 0-.64-.64H6.15c-.38 0-.75.18-.75.64a11.35 11.35 0 0 0 11.35 11.35c.44 0 .64-.35.64-.73v-1.8a.64.64 0 0 0-.64-.64l-.65-.11Z"
    />
  </svg>
);

const OtherLogo: React.FC<{ className?: string }> = ({ className }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10" fill="#6366F1" />
    <circle cx="12" cy="12" r="6.3" fill="none" stroke="#FFFFFF" strokeWidth="1.4" />
    <ellipse cx="12" cy="12" rx="2.9" ry="6.3" fill="none" stroke="#FFFFFF" strokeWidth="1.3" />
    <path stroke="#FFFFFF" strokeWidth="1.3" d="M5.8 12h12.4" />
  </svg>
);

export const SourceIcon: React.FC<{ source: OrderSource; className?: string }> = ({
  source,
  className = 'w-4 h-4',
}) => {
  switch (source) {
    case 'messenger':
      return <MessengerLogo className={className} />;
    case 'whatsapp':
      return <WhatsAppLogo className={className} />;
    case 'instagram':
      return <InstagramLogo className={className} />;
    case 'tiktok':
      return <TikTokLogo className={className} />;
    case 'facebook':
      return <FacebookLogo className={className} />;
    case 'phone':
      return <PhoneLogo className={className} />;
    default:
      return <OtherLogo className={className} />;
  }
};

export function getSourceLabel(source: OrderSource, lang: 'bn' | 'en'): string {
  const found = ORDER_SOURCES.find((s) => s.id === source);
  if (!found) return source;
  return lang === 'bn' ? found.labelBn : found.labelEn;
}

export const SourceLabelInline: React.FC<{
  source: OrderSource;
  lang: 'bn' | 'en';
  iconOnly?: boolean;
}> = ({ source, lang, iconOnly = false }) => {
  const label = getSourceLabel(source, lang);
  return (
    <span
      className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-soft)]"
      title={label}
      aria-label={label}
    >
      <SourceIcon source={source} className="w-4 h-4 shrink-0" />
      {!iconOnly && <span>{label}</span>}
    </span>
  );
};
