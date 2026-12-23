import type { ProductCatalogSpec } from '@/types';

export const DEFAULT_PRODUCT_CATALOG: ProductCatalogSpec[] = [
  {
    id: 'cat-saudi-niqab',
    sku: 'SV-NIQ-01',
    image_path: '/assets/catalog/sv-niq-01.webp',
    name: 'Premium Saudi Niqab',
    price: '২৫০',
    sizes: '৫, ৬, ৭, ৮, ১০, ১২',
    colors: 'Pure Black',
    fabric: 'Original BMW Fabric (Saudi Imported)',
    features:
      'হালকা ও ব্রিদেবল, গরমে আরামদায়ক, Two-Part, প্রিমিয়াম ফিনিশিং, ডেইলি ও পার্টি পারফেক্ট',
  },
  {
    id: 'cat-saudi-niqab-pendant',
    sku: 'SV-NIQ-02',
    image_path: '/assets/catalog/sv-niq-02.webp',
    name: 'Premium Saudi Niqab with Pendant',
    price: '৩০০',
    sizes: '৫, ৬, ৭, ৮, ১০, ১২',
    colors: 'Pure Black',
    fabric: 'Original BMW Fabric (Saudi Imported)',
    features: 'উপরের সব সুবিধা + Elegant Pendant ডিজাইন',
    variants: ['Pookie', 'Moon', 'Talwar', 'Only Corner'],
  },
  {
    id: 'cat-saudi-niqab-beads',
    sku: 'SV-NIQ-03',
    image_path: '/assets/catalog/sv-niq-03.webp',
    name: 'Premium Saudi Niqab with Black Beads',
    price: '৩৫০',
    sizes: '৫, ৬, ৭, ৮',
    colors: 'Black',
    fabric: 'Original Saudi BMW Fabric',
    features:
      'নিচের অংশে Elegant Black Beads Lace, Soft ও Lightweight, প্রিমিয়াম ফিনিশিং, স্পেশাল অকেশন ও ডেইলি ইউজ',
  },
  {
    id: 'cat-dubai-cherry-hijab',
    sku: 'SV-HIJ-01',
    image_path: '/assets/catalog/sv-hij-01.webp',
    name: 'Premium Dubai Cherry Hijab',
    price: '৩৫০',
    sizes: '৮০ × ৩০ ইঞ্চি',
    colors: '১০টি কালার (Jet Black থেকে Burgundy)',
    fabric: 'Dubai Cherry Fabric',
    features: 'Soft ও Comfortable, Graceful Drape, Elegant Look, ডেইলি ও রেগুলার ইউজ',
  },
  {
    id: 'cat-gulnaar-floral-abaya',
    sku: 'SV-ABA-01',
    image_path: '/assets/catalog/sv-aba-01.webp',
    name: 'Gulnaar Floral Abaya',
    price: '১৪০০',
    sizes: '৫০, ৫২, ৫৪, ৫৬',
    colors: 'Classic Black',
    fabric: 'Premium Dubai Cherry Fabric',
    features:
      'Elegant Floral Embroidery, Sequence Embroidery Work, প্রিমিয়াম ফিনিশিং, আরামদায়ক ও স্টাইলিশ',
  },
];

export function formatCatalogRowForCopy(
  row: ProductCatalogSpec,
  lang: 'bn' | 'en',
  selectedVariant?: string,
): string {
  const variantText = selectedVariant
    ? selectedVariant
    : row.variants && row.variants.length > 0
      ? row.variants.join(', ')
      : '';

  if (lang === 'bn') {
    const lines = [
      `প্রোডাক্ট: ${row.name}${selectedVariant ? ` (${selectedVariant})` : ''}`,
      `মূল্য: ৳${row.price}`,
      `সাইজ: ${row.sizes}`,
      `কালার: ${row.colors}`,
    ];
    if (variantText) lines.push(`ডিজাইন/ভেরিয়েন্ট: ${variantText}`);
    lines.push(`ফেব্রিক: ${row.fabric}`, `মূল বৈশিষ্ট্য: ${row.features}`);
    return lines.join('\n');
  }
  const lines = [
    `Product: ${row.name}${selectedVariant ? ` (${selectedVariant})` : ''}`,
    `Price: BDT ${row.price}`,
    `Sizes: ${row.sizes}`,
    `Colors: ${row.colors}`,
  ];
  if (variantText) lines.push(`Variants: ${variantText}`);
  lines.push(`Fabric: ${row.fabric}`, `Features: ${row.features}`);
  return lines.join('\n');
}

export function formatAllCatalogForCopy(rows: ProductCatalogSpec[], lang: 'bn' | 'en'): string {
  return rows
    .map((row, idx) => `${idx + 1}. ${formatCatalogRowForCopy(row, lang)}`)
    .join('\n\n');
}
