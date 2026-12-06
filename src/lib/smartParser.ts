import {
  BD_AREAS,
  BD_DISTRICTS,
  BD_DIVISIONS,
  normalizeLocationText,
  type BdAreaEntry,
  type BdDistrictEntry,
} from './bdLocations';
import { getProductSizes } from './format';
import type { AppSettings, OrderLocation, Product, SizeOption } from '@/types';
import type { Lang } from '@/i18n';

export function bnToEnDigits(input: string): string {
  return input.replace(/[০-৯]/g, (d) => String('০১২৩৪৫৬৭৮৯'.indexOf(d)));
}

/**
 * Bounded Damerau-Levenshtein distance for fuzzy spelling tolerance (both EN & BN)
 */
function editDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  if (Math.abs(m - n) > 3) return Math.abs(m - n);

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[m][n];
}

const STOPWORDS = new Set([
  'road', 'rd', 'house', 'block', 'sec', 'sector', 'flat', 'floor', 'lane', 'goli',
  'gram', 'village', 'para', 'bazar', 'market', 'thana', 'upazila', 'district', 'dist',
  'division', 'dhaka', 'bangladesh', 'near', 'beside', 'opposite', 'front', 'back',
  'main', 'new', 'old', 'east', 'west', 'north', 'south', 'post', 'office', 'po', 'ps',
  'রোড', 'বাড়ি', 'বাড়ি', 'বাসা', 'ব্লক', 'সেক্টর', 'ফ্ল্যাট', 'তলা', 'লেন', 'গলি',
  'গ্রাম', 'পাড়া', 'পাড়া', 'বাজার', 'থানা', 'উপজেলা', 'জেলা', 'বিভাগ', 'পোস্ট', 'ডাকঘর',
  'নিকট', 'পাশে', 'সামনে', 'নং', 'নাম্বার', 'নম্বর', 'নাম', 'ঠিকানা', 'ফোন', 'মোবাইল',
]);

function tokenizeForLocation(norm: string): { unigrams: string[]; bigrams: string[] } {
  const cleaned = norm.replace(/[,.;:/()\[\]{}|\\!?\-–—\n\r]+/g, ' ').replace(/\s+/g, ' ').trim();
  const rawTokens = cleaned ? cleaned.split(' ') : [];
  const unigrams = rawTokens.filter((t) => t.length >= 2);
  const bigrams: string[] = [];
  for (let i = 0; i < rawTokens.length - 1; i++) {
    bigrams.push(`${rawTokens[i]} ${rawTokens[i + 1]}`);
  }
  return { unigrams, bigrams };
}

function fuzzyMatchAliases(
  textNorm: string,
  tokens: { unigrams: string[]; bigrams: string[] },
  aliases: string[],
  allowFuzzy: boolean,
): number {
  let bestScore = 0;
  for (const rawAlias of aliases) {
    const alias = normalizeLocationText(rawAlias);
    if (!alias) continue;

    // 1. Exact phrase/token match
    if (alias.includes(' ')) {
      if (textNorm.includes(alias)) {
        bestScore = Math.max(bestScore, 100);
        continue;
      }
    } else {
      if (tokens.unigrams.includes(alias)) {
        bestScore = Math.max(bestScore, 100);
        continue;
      }
      // Also check prefix/attached suffix like "mirpur-10" -> "mirpur10" or "ঢাকাই"
      if (alias.length >= 4 && tokens.unigrams.some((t) => t.startsWith(alias) && t.length <= alias.length + 2)) {
        bestScore = Math.max(bestScore, 92);
        continue;
      }
    }

    if (!allowFuzzy || alias.length < 4) continue;

    const candidates = alias.includes(' ') ? tokens.bigrams : tokens.unigrams;
    const maxAllowed = alias.length >= 7 ? 2 : 1;
    for (const cand of candidates) {
      if (cand.length < 4 || STOPWORDS.has(cand)) continue;
      // Only compare tokens of same script (ASCII vs Bengali)
      const aliasIsAscii = /^[a-z0-9\s.-]+$/.test(alias);
      const candIsAscii = /^[a-z0-9\s.-]+$/.test(cand);
      if (aliasIsAscii !== candIsAscii) continue;

      const dist = editDistance(cand, alias);
      if (dist <= maxAllowed) {
        const sim = Math.round((1 - dist / Math.max(cand.length, alias.length)) * 88);
        if (sim > bestScore) bestScore = sim;
      }
    }
  }
  return bestScore;
}

export interface AddressAnalysis {
  hasContent: boolean;
  matchedArea: BdAreaEntry | null;
  matchedDistrict: BdDistrictEntry | null;
  matchedDivision: string | null;
  suggestedLocation: OrderLocation | null;
  missingThana: boolean;
  missingDistrict: boolean;
  hasExplicitThanaLabel: boolean;
  hasExplicitDistrictLabel: boolean;
}

export function analyzeAddressCompleteness(rawAddress: string): AddressAnalysis {
  const trimmed = rawAddress.trim();
  if (!trimmed) {
    return {
      hasContent: false,
      matchedArea: null,
      matchedDistrict: null,
      matchedDivision: null,
      suggestedLocation: null,
      missingThana: false,
      missingDistrict: false,
      hasExplicitThanaLabel: false,
      hasExplicitDistrictLabel: false,
    };
  }

  const norm = normalizeLocationText(trimmed);

  // Strip "X বিভাগ" / "X division" when scanning districts so "রাজশাহী বিভাগ" is NOT mistaken for District
  const normWithoutDivisions = norm
    .replace(/([a-z\u0980-\u09ff]+)\s+(?:division|বিভাগ)/g, ' ')
    .replace(/(?:division|বিভাগ)\s*[:\-–=]?\s*([a-z\u0980-\u09ff]+)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const hasExplicitThanaLabel =
    /(?:thana|upazila|upazilla|thana\/ps|p\.s\.|থানা|উপজেলা)\s*[:\-–=]?\s*[^\s,]{2,}/i.test(norm);
  const hasExplicitDistrictLabel =
    /(?:district|dist|জেলা)\s*[:\-–=]?\s*[^\s,]{2,}/i.test(normWithoutDivisions);

  const areaTokens = tokenizeForLocation(norm);
  const distTokens = tokenizeForLocation(normWithoutDivisions);

  // Detect division
  let matchedDivision: string | null = null;
  for (const div of BD_DIVISIONS) {
    for (const al of div.aliases) {
      if (norm.includes(normalizeLocationText(al))) {
        matchedDivision = div.en;
        break;
      }
    }
    if (matchedDivision) break;
  }

  // Match districts
  let matchedDistrict: BdDistrictEntry | null = null;
  let bestDistScore = 0;
  for (const dist of BD_DISTRICTS) {
    const score = fuzzyMatchAliases(
      normWithoutDivisions,
      distTokens,
      [dist.en, dist.bn, ...dist.aliases],
      true,
    );
    if (score > bestDistScore) {
      bestDistScore = score;
      matchedDistrict = dist;
    }
  }
  if (bestDistScore < 70) matchedDistrict = null;

  // Match Dhaka City areas & Outside Thanas/Upazilas
  let matchedArea: BdAreaEntry | null = null;
  let bestAreaScore = 0;
  for (const area of BD_AREAS) {
    const aliases = [area.en, area.bn, ...(area.aliases || [])];
    const score = fuzzyMatchAliases(norm, areaTokens, aliases, true);
    // Prefer inside Dhaka or non-Dhaka exact district alignment on ties
    const districtBonus = matchedDistrict && matchedDistrict.id === area.districtId ? 5 : 0;
    const totalScore = score > 0 ? score + districtBonus : 0;
    if (totalScore > bestAreaScore) {
      bestAreaScore = totalScore;
      matchedArea = area;
    }
  }
  if (bestAreaScore < 72) matchedArea = null;

  // Determine inside vs outside Dhaka
  let suggestedLocation: OrderLocation | null = null;
  if (matchedArea?.zone === 'outside') {
    suggestedLocation = 'outside';
  } else if (matchedDistrict && matchedDistrict.id !== 'dhaka') {
    suggestedLocation = 'outside';
  } else if (matchedArea?.zone === 'inside') {
    suggestedLocation = 'inside';
  } else if (matchedDistrict?.id === 'dhaka') {
    suggestedLocation = 'inside';
  } else if (matchedDivision && matchedDivision !== 'Dhaka') {
    suggestedLocation = 'outside';
  }

  // Completeness alerts
  const missingThana = !matchedArea && !hasExplicitThanaLabel;

  // For Dhaka City Metro areas (inside zone), Dhaka city itself acts as district
  const isDhakaMetroArea = matchedArea?.zone === 'inside';
  const missingDistrict = isDhakaMetroArea
    ? false
    : !matchedDistrict && !hasExplicitDistrictLabel;

  return {
    hasContent: true,
    matchedArea,
    matchedDistrict,
    matchedDivision,
    suggestedLocation,
    missingThana,
    missingDistrict,
    hasExplicitThanaLabel,
    hasExplicitDistrictLabel,
  };
}

export function buildMissingAddressMessage(params: {
  missingThana: boolean;
  missingDistrict: boolean;
  customerName?: string;
  lang: Lang;
}): string {
  const { missingThana, missingDistrict, customerName, lang } = params;
  const cleanName = (customerName || '').trim();
  const greetingBn = cleanName ? `আসসালামু আলাইকুম ${cleanName} আপু/ভাইয়া` : 'আসসালামু আলাইকুম';
  const greetingEn = cleanName ? `Assalamu Alaikum ${cleanName}` : 'Assalamu Alaikum';

  if (lang === 'bn') {
    if (missingThana && missingDistrict) {
      return `${greetingBn}, আপনার ঠিকানাটি অসম্পূর্ণ রয়েছে। পার্সেল পাঠানোর জন্য দয়া করে আপনার থানা/উপজেলা এবং জেলার নাম জানাবেন কি? 🌸`;
    }
    if (missingThana) {
      return `${greetingBn}, পার্সেলটি সঠিকভাবে পাঠানোর জন্য দয়া করে আপনার ঠিকানার থানা/উপজেলার নাম জানাবেন কি? 🌸`;
    }
    return `${greetingBn}, পার্সেলটি সঠিকভাবে পাঠানোর জন্য দয়া করে আপনার জেলার নাম জানাবেন কি? 🌸`;
  }

  if (missingThana && missingDistrict) {
    return `${greetingEn}, your delivery address seems incomplete. Could you please share your Thana/Upazila and District name so we can ship your parcel? 🌸`;
  }
  if (missingThana) {
    return `${greetingEn}, could you please confirm your Thana/Upazila name so we can dispatch your parcel smoothly? 🌸`;
  }
  return `${greetingEn}, could you please confirm your District name so we can dispatch your parcel smoothly? 🌸`;
}

export interface ParsedOrderMessage {
  phone: string;
  rawPhoneCandidate: string;
  phoneWarning: 'missing' | 'invalid_length' | null;
  phoneDigitCount: number;
  name: string;
  address: string;
  addressAnalysis: AddressAnalysis;
  suggestedLocation: OrderLocation | null;
  matchedProduct: Product | null;
  matchedVariant: string;
  matchedSize: string;
  matchedQty: number;
  filledFields: string[];
}

function extractPhoneFromText(rawText: string): {
  phone: string;
  rawCandidate: string;
  warning: 'missing' | 'invalid_length' | null;
  digitCount: number;
  matchedRanges: string[];
} {
  const enText = bnToEnDigits(rawText);
  // Look for phone-like patterns (allows +880, 880, 01..., spaces, hyphens)
  const candidates = Array.from(
    enText.matchAll(/(?:\+?88[\s.-]?)?0?1[3-9](?:[\s.-]*\d){4,12}|\b\d[\d\s.-]{6,15}\d\b/g),
  ).map((m) => m[0]);

  for (const cand of candidates) {
    let digits = cand.replace(/\D/g, '');
    if (digits.startsWith('8801') && digits.length >= 13) {
      digits = digits.slice(2);
    } else if (digits.startsWith('881') && digits.length === 12) {
      digits = '0' + digits.slice(2);
    }
    if (/^1[3-9]\d{8}$/.test(digits)) {
      digits = '0' + digits;
    }

    if (/^01[3-9]\d{8}$/.test(digits)) {
      return {
        phone: digits,
        rawCandidate: cand,
        warning: null,
        digitCount: 11,
        matchedRanges: [cand],
      };
    }
  }

  // Check if user provided a broken/incomplete BD mobile number (e.g. 9, 10, 12+ digits starting with 01/8801)
  for (const cand of candidates) {
    let digits = cand.replace(/\D/g, '');
    if (digits.startsWith('880')) digits = digits.slice(2);
    if (digits.startsWith('01') || (digits.startsWith('1') && digits.length >= 8)) {
      return {
        phone: digits,
        rawCandidate: cand,
        warning: 'invalid_length',
        digitCount: digits.length,
        matchedRanges: [cand],
      };
    }
  }

  return {
    phone: '',
    rawCandidate: '',
    warning: 'missing',
    digitCount: 0,
    matchedRanges: [],
  };
}

function matchProductVariantAndSize(
  rawText: string,
  products: Product[],
  globalSizes: SizeOption[],
  settings?: AppSettings,
): {
  product: Product | null;
  variant: string;
  size: string;
  qty: number;
  consumedFragments: string[];
} {
  const activeProducts = products.filter((p) => p.active !== false);
  const enText = bnToEnDigits(rawText);
  const norm = normalizeLocationText(enText);
  const consumedFragments: string[] = [];

  let bestProduct: Product | null = null;
  let bestScore = 0;
  let bestVariant = '';

  const wordTokens = norm.split(/[^a-z0-9\u0980-\u09ff]+/).filter(Boolean);

  for (const p of activeProducts) {
    let score = 0;
    let foundVariant = '';
    const pName = normalizeLocationText(p.name);
    const pShort = normalizeLocationText(p.short);

    // 1. Exact short code token match
    if (pShort && wordTokens.includes(pShort)) {
      score += 120;
      consumedFragments.push(p.short);
    }

    // 2. Full product name substring match (longer name gets bonus so "PSN with Pendant" > "PSN")
    if (pName && norm.includes(pName)) {
      score += 130 + pName.length;
      consumedFragments.push(p.name);
    } else if (pName) {
      // Partial token overlap with product name
      const pWords = pName
        .split(/\s+/)
        .filter((w) => w.length >= 3 && !['with', 'and', 'for', 'the'].includes(w));
      let hitCount = 0;
      for (const pw of pWords) {
        if (wordTokens.includes(pw) || norm.includes(pw)) {
          hitCount += 1;
        } else if (pw.length >= 4 && wordTokens.some((wt) => editDistance(wt, pw) <= 1)) {
          hitCount += 0.8;
        }
      }
      if (hitCount >= 1.5 || (pWords.length === 1 && hitCount >= 0.8)) {
        score += Math.round((hitCount / Math.max(1, pWords.length)) * 85) + pName.length * 0.2;
      }
    }

    // 3. Variant match (also boosts parent product!)
    for (const vr of p.variants || []) {
      const vNorm = normalizeLocationText(vr);
      if (!vNorm) continue;
      if (norm.includes(vNorm)) {
        score += 90 + vNorm.length;
        foundVariant = vr;
        consumedFragments.push(vr);
        break;
      }
      const vWords = vNorm.split(/\s+/).filter((w) => w.length >= 3);
      if (
        vWords.length > 0 &&
        vWords.every((vw) => wordTokens.some((wt) => wt === vw || editDistance(wt, vw) <= 1))
      ) {
        score += 75;
        foundVariant = vr;
        consumedFragments.push(vr);
        break;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestProduct = p;
      bestVariant = foundVariant;
    }
  }

  if (bestScore < 45) {
    bestProduct = null;
    bestVariant = '';
  }

  // Size detection dynamically from DB configured sizes
  const allowedSizes = bestProduct
    ? getProductSizes(bestProduct, settings, globalSizes)
    : Array.from(
        new Set([
          ...globalSizes.map((s) => s.name),
          ...activeProducts.flatMap((p) => getProductSizes(p, settings, globalSizes)),
        ]),
      );

  let matchedSize = '';
  if (allowedSizes.length > 0) {
    // Pass 1: explicit size marker ("size 8", "সাইজ ১০", "sz: 6", "10 inch", '10"')
    const explicitPatterns = [
      /(?:size|sz|সাইজ|লম্বা|length)\s*[:.\-#=]?\s*([0-9]+|[a-z]{1,4})/gi,
      /\b([0-9]{1,2})\s*(?:inch|inches|ইঞ্চি|")\b/gi,
    ];
    for (const pat of explicitPatterns) {
      for (const m of enText.matchAll(pat)) {
        const cand = m[1].trim().toLowerCase();
        const hit = allowedSizes.find((s) => s.toLowerCase() === cand);
        if (hit) {
          matchedSize = hit;
          consumedFragments.push(m[0]);
          break;
        }
      }
      if (matchedSize) break;
    }

    // Pass 2: standalone size token NOT near address/price words
    if (!matchedSize) {
      const addrContextBefore =
        /\b(?:mirpur|মিরপুর|uttara|উত্তরা|sector|সেক্টর|road|রোড|rd|house|বাড়ি|বাড়ি|বাসা|block|ব্লক|plot|প্লট|flat|ফ্ল্যাট|floor|তলা|ward|ওয়ার্ড|lane|গলি|avenue|area|dhanmondi|ধানমন্ডি|gulshan|গুলশান|banani|বনানী|mohammadpur|মোহাম্মদপুর|bashundhara|বসুন্ধরা|badda|বাড্ডা|pabna|dhaka|noakhali)\s*[:.\-#]?\s*$/i;
      const priceContextAfter = /^\s*(?:tk|taka|bdt|টাকা|৳|pcs|pc|টি|টা|পিস)\b/i;

      for (const sz of allowedSizes) {
        const escaped = sz.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const re = new RegExp(`(^|[^0-9a-z])${escaped}(?=$|[^0-9a-z])`, 'gi');
        for (const m of enText.matchAll(re)) {
          const idx = (m.index ?? 0) + (m[1]?.length || 0);
          const before = enText.slice(Math.max(0, idx - 32), idx);
          const after = enText.slice(idx + sz.length, idx + sz.length + 18);
          if (addrContextBefore.test(before) || priceContextAfter.test(after)) {
            continue;
          }
          // Skip digits embedded in phone-like strings
          if (/\d{4,}/.test(before.slice(-6) + sz + after.slice(0, 6))) continue;
          matchedSize = sz;
          break;
        }
        if (matchedSize) break;
      }
    }
  }

  // Quantity extraction
  let matchedQty = 1;
  const qtyMatch =
    enText.match(/(?:qty|quantity|পরিমাণ|পিস)\s*[:=\-]?\s*(\d{1,2})\b/i) ||
    enText.match(/\b(\d{1,2})\s*(?:pcs|pc|piece|pieces|টি|টা|পিস)\b/i);
  if (qtyMatch) {
    const q = parseInt(qtyMatch[1], 10);
    if (q >= 1 && q <= 50) {
      matchedQty = q;
      consumedFragments.push(qtyMatch[0]);
    }
  }

  return {
    product: bestProduct,
    variant: bestVariant,
    size: matchedSize,
    qty: matchedQty,
    consumedFragments,
  };
}

function cleanLinePrefix(line: string, pattern: RegExp): string {
  return line.replace(pattern, '').trim();
}

export function parseCustomerOrderMessage(
  rawText: string,
  products: Product[],
  globalSizes: SizeOption[],
  settings?: AppSettings,
): ParsedOrderMessage {
  const normalizedInput = rawText.replace(/\r/g, '').trim();
  const phoneRes = extractPhoneFromText(normalizedInput);
  const prodRes = matchProductVariantAndSize(normalizedInput, products, globalSizes, settings);

  // Split into meaningful lines (or comma-parts if single line)
  const lines = normalizedInput
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  let explicitName = '';
  let explicitAddressLines: string[] = [];

  const NAME_LABEL_RE = /^(?:customer\s*name|name|নাম|নামে|কাস্টমারের?\s*নাম|প্রাপক)\s*[:\-–=]\s*(.+)$/i;
  const PHONE_LABEL_RE = /^(?:phone|mobile|cell|contact|number|phn|ফোন|মোবাইল|নাম্বার|নম্বর)\s*[:\-–=]?\s*/i;
  const ADDR_LABEL_RE = /^(?:full\s*address|delivery\s*address|address|ঠিকানা|ডেলিভারি\s*ঠিকানা|বাসা)\s*[:\-–=]\s*(.+)$/i;
  const PROD_LABEL_RE = /^(?:product|item|order|প্রোডাক্ট|পণ্য|সাইজ|size)\s*[:\-–=]/i;

  const remainingLines: string[] = [];

  for (const line of lines) {
    const enLine = bnToEnDigits(line);
    const nameHit = line.match(NAME_LABEL_RE);
    if (nameHit && nameHit[1].trim()) {
      explicitName = nameHit[1].trim();
      continue;
    }

    const addrHit = line.match(ADDR_LABEL_RE);
    if (addrHit && addrHit[1].trim()) {
      explicitAddressLines.push(addrHit[1].trim());
      continue;
    }

    // Remove isolated phone number from line
    let stripped = line;
    if (phoneRes.rawCandidate) {
      const esc = phoneRes.rawCandidate.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      stripped = stripped.replace(new RegExp(esc, 'g'), ' ');
      // Also strip if Bangla digits version was in original line
      const enStripped = bnToEnDigits(line).replace(new RegExp(esc, 'g'), ' ').trim();
      if (!enStripped || enStripped.replace(PHONE_LABEL_RE, '').trim().length <= 1) {
        continue;
      }
    }

    stripped = cleanLinePrefix(stripped, PHONE_LABEL_RE);
    // If line is purely a phone label + digits or empty
    if (!stripped || /^[\d০-৯\s+\-.,()]+$/.test(stripped)) continue;

    // Skip lines that are purely product + size/qty instructions
    const strippedWithoutProduct = prodRes.consumedFragments
      .reduce((acc, frag) => {
        if (!frag) return acc;
        const esc = frag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return acc.replace(new RegExp(esc, 'gi'), ' ');
      }, bnToEnDigits(stripped))
      .replace(PROD_LABEL_RE, '')
      .replace(/\b(?:size|sz|qty|pcs|pc|inch|tk|taka)\b/gi, '')
      .replace(/[\d.,:\-#×x]+/g, ' ')
      .trim();

    if (PROD_LABEL_RE.test(enLine) && strippedWithoutProduct.length < 3) {
      continue;
    }
    if (prodRes.consumedFragments.length > 0 && strippedWithoutProduct.length < 3) {
      continue;
    }

    remainingLines.push(stripped);
  }

  // Classify remaining lines into Name vs Address
  const ADDRESS_HINT_RE =
    /(?:house|road|rd\.?|block|sector|sec\.?|flat|floor|lane|goli|village|gram|para|thana|upazila|district|dist|bazar|market|mor|point|school|college|mosque|hospital|বাড়ি|বাড়ি|বাসা|রোড|ব্লক|সেক্টর|ফ্ল্যাট|তলা|গ্রাম|পাড়া|পাড়া|থানা|উপজেলা|জেলা|বাজার|মোড়|মোড়|রাস্তা|এলাকা|ঢাকা|dhaka|mirpur|মিরপুর|uttara|উত্তরা|dhanmondi|ধানমন্ডি|chattogram|চট্টগ্রাম|sylhet|সিলেট|rajshahi|রাজশাহী|khulna|খুলনা|barishal|বরিশাল|rangpur|রংপুর|comilla|cumilla|কুমিল্লা|gazipur|গাজীপুর|savar|সাভার|\d{1,3})/i;

  const autoAddressLines: string[] = [...explicitAddressLines];
  let autoName = explicitName;

  for (const line of remainingLines) {
    const lineAnalysis = analyzeAddressCompleteness(line);
    const looksLikeAddress =
      Boolean(lineAnalysis.matchedArea || lineAnalysis.matchedDistrict || lineAnalysis.matchedDivision) ||
      ADDRESS_HINT_RE.test(line) ||
      line.includes(',');

    if (!autoName && !looksLikeAddress && line.split(/\s+/).length <= 5) {
      autoName = line.replace(/[,;:\-]+$/g, '').trim();
    } else {
      autoAddressLines.push(line);
    }
  }

  // Handle single-line comma-separated messages when no explicit name/address lines split cleanly
  if (lines.length === 1 && !autoName && autoAddressLines.length === 1) {
    const segs = autoAddressLines[0]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (segs.length >= 2) {
      const firstAnalysis = analyzeAddressCompleteness(segs[0]);
      if (
        !firstAnalysis.matchedArea &&
        !firstAnalysis.matchedDistrict &&
        !ADDRESS_HINT_RE.test(segs[0]) &&
        segs[0].split(/\s+/).length <= 4
      ) {
        autoName = segs[0];
        autoAddressLines.splice(0, 1, segs.slice(1).join(', '));
      }
    }
  }

  const finalAddress = autoAddressLines.join(', ').replace(/\s*,\s*,+/g, ', ').trim();
  const addressAnalysis = analyzeAddressCompleteness(finalAddress);

  const filledFields: string[] = [];
  if (phoneRes.phone) filledFields.push('phone');
  if (autoName) filledFields.push('name');
  if (finalAddress) filledFields.push('address');
  if (addressAnalysis.suggestedLocation) filledFields.push('location');
  if (prodRes.product) filledFields.push('product');
  if (prodRes.size) filledFields.push('size');

  return {
    phone: phoneRes.phone,
    rawPhoneCandidate: phoneRes.rawCandidate,
    phoneWarning: phoneRes.warning,
    phoneDigitCount: phoneRes.digitCount,
    name: autoName,
    address: finalAddress,
    addressAnalysis,
    suggestedLocation: addressAnalysis.suggestedLocation,
    matchedProduct: prodRes.product,
    matchedVariant: prodRes.variant,
    matchedSize: prodRes.size,
    matchedQty: prodRes.qty,
    filledFields,
  };
}
