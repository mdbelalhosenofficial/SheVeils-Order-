import type { ProductCatalogSpec } from '@/types';

export const DEFAULT_PRODUCT_CATALOG: ProductCatalogSpec[] = [
  {
    id: 'cat-saudi-niqab',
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
    name: 'Premium Saudi Niqab with Pendant',
    price: '৩০০',
    sizes: '৫, ৬, ৭, ৮, ১০, ১২',
    colors: 'Pure Black',
    fabric: 'Original BMW Fabric (Saudi Imported)',
    features: 'উপরের সব সুবিধা + Elegant Pendant ডিজাইন',
  },
  {
    id: 'cat-saudi-niqab-beads',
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
    name: 'Premium Dubai Cherry Hijab',
    price: '৩৫০',
    sizes: '৮০ × ৩০ ইঞ্চি',
    colors: '১০টি কালার (নিচে বিস্তারিত)',
    fabric: 'Dubai Cherry Fabric',
    features: 'Soft ও Comfortable, Graceful Drape, Elegant Look, ডেইলি ও রেগুলার ইউজ',
  },
  {
    id: 'cat-gulnaar-floral-abaya',
    name: 'Gulnaar Floral Abaya',
    price: '১৪০০',
    sizes: '৫০, ৫২, ৫৪, ৫৬',
    colors: 'Classic Black',
    fabric: 'Premium Dubai Cherry Fabric',
    features:
      'Elegant Floral Embroidery, Sequence Embroidery Work, প্রিমিয়াম ফিনিশিং, আরামদায়ক ও স্টাইলিশ',
  },
];

export function formatCatalogRowForCopy(row: ProductCatalogSpec, lang: 'bn' | 'en'): string {
  if (lang === 'bn') {
    return [
      `প্রোডাক্ট: ${row.name}`,
      `মূল্য: ৳${row.price}`,
      `সাইজ: ${row.sizes}`,
      `কালার: ${row.colors}`,
      `ফেব্রিক: ${row.fabric}`,
      `মূল বৈশিষ্ট্য: ${row.features}`,
    ].join('\n');
  }
  return [
    `Product: ${row.name}`,
    `Price: BDT ${row.price}`,
    `Sizes: ${row.sizes}`,
    `Colors: ${row.colors}`,
    `Fabric: ${row.fabric}`,
    `Features: ${row.features}`,
  ].join('\n');
}

export function formatAllCatalogForCopy(rows: ProductCatalogSpec[], lang: 'bn' | 'en'): string {
  return rows
    .map((row, idx) => `${idx + 1}. ${formatCatalogRowForCopy(row, lang)}`)
    .join('\n\n');
}
