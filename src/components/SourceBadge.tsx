import React from 'react';
import {
  MessageCircle,
  Phone,
  Instagram,
  Share2,
  Globe,
  Facebook,
  Video,
} from 'lucide-react';
import type { OrderSource } from '@/types';

export const ORDER_SOURCES: Array<{
  id: OrderSource;
  labelBn: string;
  labelEn: string;
  colorClass: string;
}> = [
  {
    id: 'messenger',
    labelBn: 'Messenger',
    labelEn: 'Messenger',
    colorClass: 'text-[#0084FF]',
  },
  {
    id: 'whatsapp',
    labelBn: 'WhatsApp',
    labelEn: 'WhatsApp',
    colorClass: 'text-[#25D366]',
  },
  {
    id: 'instagram',
    labelBn: 'Instagram',
    labelEn: 'Instagram',
    colorClass: 'text-[#E1306C]',
  },
  {
    id: 'tiktok',
    labelBn: 'TikTok',
    labelEn: 'TikTok',
    colorClass: 'text-[var(--text)]',
  },
  {
    id: 'facebook',
    labelBn: 'Facebook',
    labelEn: 'Facebook',
    colorClass: 'text-[#1877F2]',
  },
  {
    id: 'phone',
    labelBn: 'ফোন',
    labelEn: 'Phone',
    colorClass: 'text-[#059669]',
  },
  {
    id: 'other',
    labelBn: 'অন্যান্য',
    labelEn: 'Other',
    colorClass: 'text-[var(--text-soft)]',
  },
];

export const SourceIcon: React.FC<{ source: OrderSource; className?: string }> = ({
  source,
  className = 'w-3.5 h-3.5',
}) => {
  switch (source) {
    case 'messenger':
      return <MessageCircle className={className} />;
    case 'whatsapp':
      return <MessageCircle className={className} />;
    case 'instagram':
      return <Instagram className={className} />;
    case 'tiktok':
      return <Video className={className} />;
    case 'facebook':
      return <Facebook className={className} />;
    case 'phone':
      return <Phone className={className} />;
    default:
      return <Globe className={className} />;
  }
};

export function getSourceLabel(source: OrderSource, lang: 'bn' | 'en'): string {
  const found = ORDER_SOURCES.find((s) => s.id === source);
  if (!found) return source;
  return lang === 'bn' ? found.labelBn : found.labelEn;
}

export const SourceLabelInline: React.FC<{ source: OrderSource; lang: 'bn' | 'en' }> = ({
  source,
  lang,
}) => {
  const found = ORDER_SOURCES.find((s) => s.id === source);
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-soft)]">
      <span className={found?.colorClass || ''}>
        <SourceIcon source={source} className="w-3.5 h-3.5" />
      </span>
      <span>{getSourceLabel(source, lang)}</span>
    </span>
  );
};

export { Share2 };
