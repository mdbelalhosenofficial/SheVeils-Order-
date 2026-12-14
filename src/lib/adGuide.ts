import type { Lang } from '@/i18n';
import { getSourceLabel } from '@/components/SourceBadge';
import { fmtBDT } from '@/lib/format';
import type { Order, OrderSource, ProfitSummary, SalesSummary } from '@/types';

export interface AdGuideCard {
  id: 'product' | 'platform' | 'location' | 'schedule' | 'budget';
  label: string;
  headline: string;
  detail: string;
  metricBadge?: string;
}

export interface AdGuideResult {
  hasEnoughData: boolean;
  summaryLine: string;
  cards: AdGuideCard[];
}

const WEEKDAYS_BN = ['রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার', 'শনিবার'];
const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function getDhakaHour(iso: string): number | null {
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return null;
  const dhakaDate = new Date(ms + 6 * 60 * 60 * 1000);
  return dhakaDate.getUTCHours();
}

function getDhakaWeekdayFromDayStr(dayStr: string): number | null {
  const ms = new Date(`${dayStr}T12:00:00Z`).getTime();
  if (Number.isNaN(ms)) return null;
  return new Date(ms).getUTCDay();
}

function formatPct(value: number): string {
  return `${Math.round(value)}%`;
}

export function buildAutoAdGuide(params: {
  sales: SalesSummary;
  profit?: ProfitSummary | null;
  orders?: Order[];
  pFrom?: string | null;
  pTo?: string | null;
  lang: Lang;
}): AdGuideResult {
  const { sales, profit, orders = [], pFrom, pTo, lang } = params;
  const isBn = lang === 'bn';

  const activeOrders = Math.max(0, Number(sales.totals.total_orders) || 0);
  const cancelledOrders = Math.max(0, Number(sales.totals.cancelled_orders) || 0);
  const returnedOrders = Math.max(0, Number(sales.totals.returned_orders) || 0);
  const totalOrders = activeOrders + cancelledOrders + returnedOrders;
  const revenue = Math.max(0, Number(sales.totals.revenue) || 0);

  if (totalOrders === 0) {
    return {
      hasEnoughData: false,
      summaryLine: isBn
        ? 'এই সময়ে কোনো অর্ডার ডাটা পাওয়া যায়নি। অন্য সময়কাল (যেমন: এই মাস বা সব অর্ডার) সিলেক্ট করুন।'
        : 'No orders in this range yet. Select a wider period to generate ad guidance.',
      cards: [],
    };
  }

  const cards: AdGuideCard[] = [];

  // 1. Best Winning Product(s)
  const topProd = sales.by_product[0];
  const secondProd = sales.by_product[1];
  if (topProd) {
    const topVariant = [...(topProd.breakdown || [])].sort((a, b) => b.qty - a.qty)[0];
    const variantStr = topVariant
      ? [topVariant.variant, topVariant.size ? `${topVariant.size}` : ''].filter(Boolean).join(' · ')
      : '';
    const runnerStr = secondProd
      ? isBn
        ? ` দ্বিতীয় অপশন হিসেবে "${secondProd.name}" (${secondProd.total_qty} পিস) রিটার্গেটিং বা ক্যারোসেল অ্যাডে রাখুন।`
        : ` Pair "${secondProd.name}" (${secondProd.total_qty} pcs) as secondary creative.`
      : '';

    cards.push({
      id: 'product',
      label: isBn ? 'সেরা প্রোডাক্ট (কী বুস্ট করবেন)' : 'Winning Product',
      headline: topProd.name,
      metricBadge: `${topProd.total_qty} ${isBn ? 'পিস' : 'pcs'} · ${fmtBDT(topProd.total_revenue)}`,
      detail: isBn
        ? `${variantStr ? `সবচেয়ে বেশি চাহিদা "${variantStr}" ভ্যারিয়েন্টে — এটি প্রথম ভিডিও/ছবিতে রাখুন।` : 'এই প্রোডাক্টে অর্ডার ও বিক্রি সবচেয়ে বেশি — সিঙ্গেল ভিডিও বা রিলস অ্যাড চালান।'}${runnerStr}`
        : `${variantStr ? `Top demand on "${variantStr}" — feature it first in creative.` : 'Highest demand and revenue — lead with short video or photo ad.'}${runnerStr}`,
    });
  }

  // 2. Best Platform / Channel
  const scoredSources = [...sales.by_source]
    .filter((s) => s.total_orders > 0 || s.cancelled_orders > 0)
    .map((s) => {
      const validOrders = Math.max(0, Number(s.total_orders) || 0);
      const totalSrc = validOrders + (Number(s.cancelled_orders) || 0);
      const cancelRate = totalSrc > 0 ? s.cancelled_orders / totalSrc : 0;
      const score = validOrders * (1 - cancelRate * 0.5) + s.revenue / 5000;
      return { ...s, cancelRate, validOrders, totalSrc, score };
    })
    .sort((a, b) => b.score - a.score);

  const bestSrc = scoredSources[0];
  const riskySrc = scoredSources.find((s) => s.totalSrc >= 3 && s.cancelRate >= 0.25);

  if (bestSrc) {
    const sharePct = activeOrders > 0 ? (bestSrc.validOrders / activeOrders) * 100 : 0;
    const bestLabel = getSourceLabel(bestSrc.source as OrderSource, lang);
    let platformAdvice = '';

    if (bestSrc.source === 'facebook' || bestSrc.source === 'messenger') {
      platformAdvice = isBn
        ? `মোট অর্ডারের ${formatPct(sharePct)} এখান থেকে এসেছে। Meta Ads Manager-এ "Engagement (Messages)" ও "Sales (Conversions)" ক্যাম্পেইন চালান।`
        : `${formatPct(sharePct)} of orders come from here. Focus Meta Messages + Sales conversion ads.`;
    } else if (bestSrc.source === 'tiktok') {
      platformAdvice = isBn
        ? `মোট অর্ডারের ${formatPct(sharePct)} TikTok থেকে এসেছে। ১৫–২০ সেকেন্ডের ড্রেস/হিজাব ট্রাই-অন শর্ট ভিডিও বুস্ট করলে ভালো রেজাল্ট পাবেন।`
        : `${formatPct(sharePct)} of orders are from TikTok. Scale 15–20s product try-on clips.`;
    } else if (bestSrc.source === 'instagram') {
      platformAdvice = isBn
        ? `Instagram থেকে ${formatPct(sharePct)} অর্ডার এসেছে। Reels ও Story placement অন রেখে মেসেজ/ওয়েবসাইট অ্যাড চালান।`
        : `${formatPct(sharePct)} orders from Instagram. Prioritize Reels & Story placements.`;
    } else if (bestSrc.source === 'whatsapp') {
      platformAdvice = isBn
        ? `WhatsApp থেকে ${formatPct(sharePct)} অর্ডার এসেছে। Meta Ads-এ সরাসরি "Click to WhatsApp" বাটন ব্যবহার করুন।`
        : `${formatPct(sharePct)} orders via WhatsApp. Use Click-to-WhatsApp ad CTA.`;
    } else {
      platformAdvice = isBn
        ? `এই চ্যানেল থেকে ${formatPct(sharePct)} অর্ডার এসেছে (${fmtBDT(bestSrc.revenue)})। এখানে বাজেট বেশি রাখুন।`
        : `${formatPct(sharePct)} order share (${fmtBDT(bestSrc.revenue)}). Allocate primary budget here.`;
    }

    if (riskySrc && riskySrc.source !== bestSrc.source) {
      const riskyLabel = getSourceLabel(riskySrc.source as OrderSource, lang);
      platformAdvice += isBn
        ? ` সতর্কতা: ${riskyLabel}-এ ক্যানসেল রেট ${formatPct(riskySrc.cancelRate * 100)} — এখানে অ্যাডভান্স বা কনফার্মেশন বাড়ান।`
        : ` Watch out: ${riskyLabel} has ${formatPct(riskySrc.cancelRate * 100)} cancel rate.`;
    }

    cards.push({
      id: 'platform',
      label: isBn ? 'কোন প্ল্যাটফর্মে অ্যাড চালাবেন' : 'Best Ad Channel',
      headline: bestLabel,
      metricBadge: `${bestSrc.total_orders} ${isBn ? 'অর্ডার' : 'orders'} · ${formatPct(sharePct)}`,
      detail: platformAdvice,
    });
  }

  // 3. Best Geographic Targeting
  const insideCount = Math.max(0, Number(sales.totals.inside_count) || 0);
  const outsideCount = Math.max(0, Number(sales.totals.outside_count) || 0);
  const zoneTotal = insideCount + outsideCount;
  if (zoneTotal > 0) {
    const insidePct = (insideCount / zoneTotal) * 100;
    const outsidePct = (outsideCount / zoneTotal) * 100;
    let headline = '';
    let detail = '';

    if (insidePct >= 58) {
      headline = isBn ? 'ঢাকা সিটি (প্রাধান্য)' : 'Dhaka City Focus';
      detail = isBn
        ? `ঢাকার ভেতরে ${formatPct(insidePct)} এবং বাইরে ${formatPct(outsidePct)} অর্ডার। Meta-তে ৭০% বাজেট Dhaka (+25km) ও ৩০% ঢাকার বাইরে দিন; ক্যাপশনে দ্রুত হোম ডেলিভারি লিখুন।`
        : `${formatPct(insidePct)} Inside Dhaka vs ${formatPct(outsidePct)} Outside. Allocate ~70% budget to Dhaka metro with fast delivery highlight.`;
    } else if (outsidePct >= 58) {
      headline = isBn ? 'সারা বাংলাদেশ (ঢাকার বাইরে বেশি)' : 'Nationwide / Outside Dhaka';
      detail = isBn
        ? `ঢাকার বাইরে ${formatPct(outsidePct)} অর্ডার! কাস্টমাররা ঢাকার বাইরে থেকে বেশি কিনছেন — "Whole Bangladesh" টার্গেট করে চট্টগ্রাম, সিলেট, কুমিল্লা, রাজশাহী ও খুলনায় আলাদা অ্যাড সেট দিন।`
        : `${formatPct(outsidePct)} orders are Outside Dhaka. Target Bangladesh nationwide and highlight reliable district courier delivery.`;
    } else {
      headline = isBn ? 'ঢাকা ও সারা দেশ (দুই জোন)' : 'Balanced Dhaka & Nationwide';
      detail = isBn
        ? `ঢাকার ভেতরে ${formatPct(insidePct)} ও বাইরে ${formatPct(outsidePct)} অর্ডার। দুইটি আলাদা Ad Set (একটি Dhaka City, আরেকটি Outside Dhaka) করলে কম খরচে বেশি অর্ডার পাবেন।`
        : `Balanced split (${formatPct(insidePct)} Inside / ${formatPct(outsidePct)} Outside). Split into 2 Ad Sets so algorithm optimizes each zone.`;
    }

    cards.push({
      id: 'location',
      label: isBn ? 'লোকেশন টার্গেটিং' : 'Target Location',
      headline,
      metricBadge: isBn
        ? `ঢাকা ${formatPct(insidePct)} · বাইরে ${formatPct(outsidePct)}`
        : `Inside ${formatPct(insidePct)} · Out ${formatPct(outsidePct)}`,
      detail,
    });
  }

  // 4. Peak Order Hours & Best Day
  const fromMs = pFrom ? new Date(pFrom).getTime() : null;
  const toMs = pTo ? new Date(pTo).getTime() : null;
  const rangedOrders = orders.filter((o) => {
    if (o.deleted_at) return false;
    const ms = new Date(o.created_at).getTime();
    if (Number.isNaN(ms)) return false;
    if (fromMs !== null && ms < fromMs) return false;
    if (toMs !== null && ms > toMs) return false;
    return true;
  });
  const timeSample = rangedOrders.length >= 5 ? rangedOrders : orders.filter((o) => !o.deleted_at);

  const buckets = [
    { id: 'morning', bn: 'সকাল ৮টা – দুপুর ১২টা', en: '8 AM – 12 PM', count: 0 },
    { id: 'afternoon', bn: 'দুপুর ১২টা – বিকাল ৪টা', en: '12 PM – 4 PM', count: 0 },
    { id: 'evening', bn: 'বিকাল ৪টা – রাত ৮টা', en: '4 PM – 8 PM', count: 0 },
    { id: 'night', bn: 'রাত ৮টা – রাত ১২টা', en: '8 PM – 12 AM', count: 0 },
    { id: 'latenight', bn: 'রাত ১২টা – সকাল ৮টা', en: '12 AM – 8 AM', count: 0 },
  ];

  for (const ord of timeSample) {
    const h = getDhakaHour(ord.created_at);
    if (h === null) continue;
    if (h >= 8 && h < 12) buckets[0].count += 1;
    else if (h >= 12 && h < 16) buckets[1].count += 1;
    else if (h >= 16 && h < 20) buckets[2].count += 1;
    else if (h >= 20 && h < 24) buckets[3].count += 1;
    else buckets[4].count += 1;
  }

  const topBucket = [...buckets].sort((a, b) => b.count - a.count)[0];
  const dayAgg = new Map<number, { orders: number; days: number }>();
  for (const row of sales.daily_series || []) {
    const wd = getDhakaWeekdayFromDayStr(row.day);
    if (wd === null) continue;
    const cur = dayAgg.get(wd) || { orders: 0, days: 0 };
    dayAgg.set(wd, { orders: cur.orders + (Number(row.total_orders) || 0), days: cur.days + 1 });
  }
  const bestWeekday = Array.from(dayAgg.entries())
    .map(([wd, val]) => ({ wd, avg: val.days > 0 ? val.orders / val.days : 0, orders: val.orders }))
    .sort((a, b) => b.avg - a.avg)[0];

  const dayText = bestWeekday
    ? isBn
      ? `সাপ্তাহিক সেরা দিন: ${WEEKDAYS_BN[bestWeekday.wd]}।`
      : `Best weekday: ${WEEKDAYS_EN[bestWeekday.wd]}.`
    : '';

  if (topBucket && topBucket.count > 0) {
    const peakPct = (topBucket.count / Math.max(1, timeSample.length)) * 100;
    cards.push({
      id: 'schedule',
      label: isBn ? 'কখন অ্যাড ও রিপ্লাই সক্রিয় রাখবেন' : 'Peak Ad & Reply Window',
      headline: isBn ? topBucket.bn : topBucket.en,
      metricBadge: `${formatPct(peakPct)} ${isBn ? 'অর্ডার' : 'of orders'}`,
      detail: isBn
        ? `${topBucket.bn} সময়ে সবচেয়ে বেশি অর্ডার আসে। নতুন অ্যাড সাধারণত সকাল ১০–১১টায় চালু করলে এই পিক সময়ে লার্নিং ও রিপ্লাই সেরা হয়। ${dayText}`
        : `Most orders arrive during ${topBucket.en}. Publish campaigns around 10–11 AM so delivery peaks smoothly then. ${dayText}`,
    });
  } else {
    cards.push({
      id: 'schedule',
      label: isBn ? 'কখন অ্যাড চালু করবেন' : 'Best Ad Timing',
      headline: bestWeekday
        ? isBn
          ? `${WEEKDAYS_BN[bestWeekday.wd]} · সন্ধ্যা–রাত`
          : `${WEEKDAYS_EN[bestWeekday.wd]} · Evening`
        : isBn
          ? 'বিকাল ৪টা – রাত ১১টা'
          : '4 PM – 11 PM',
      detail: isBn
        ? `অ্যাড সকাল ১০–১১টার দিকে চালু রাখুন এবং সন্ধ্যা ৬টা থেকে রাত ১১টার মধ্যে ইনবক্স/কমেন্টে দ্রুত রিপ্লাই নিশ্চিত করুন। ${dayText}`
        : `Launch ads around 10–11 AM and staff fast inbox replies between 6 PM and 11 PM. ${dayText}`,
    });
  }

  // 5. Budget, AOV & Safe Cost-Per-Order (CPA)
  const aov = activeOrders > 0 ? Math.round(revenue / activeOrders) : 0;
  const cancelRatePct = totalOrders > 0 ? (cancelledOrders / totalOrders) * 100 : 0;
  let safeCpa = aov > 0 ? Math.max(40, Math.round(aov * 0.14)) : 120;
  let budgetHeadline = '';
  let budgetDetail = '';

  if (profit && profit.revenue > 0 && activeOrders > 0) {
    const grossBeforeAds = profit.revenue - profit.cogs - profit.courier_cost;
    const perOrderGross = Math.max(0, Math.round(grossBeforeAds / activeOrders));
    safeCpa = Math.max(40, Math.round(perOrderGross * 0.35));
    const currentAdSpend = Math.max(0, Number(profit.ad_cost) || 0);
    const actualCpa = currentAdSpend > 0 ? Math.round(currentAdSpend / activeOrders) : 0;
    budgetHeadline = isBn
      ? `প্রতি অর্ডারে নিরাপদ অ্যাড খরচ ≤ ${fmtBDT(safeCpa)}`
      : `Max Safe Cost/Order ≤ ${fmtBDT(safeCpa)}`;
    budgetDetail = isBn
      ? `গড় অর্ডার ভ্যালু ${fmtBDT(aov)} এবং অর্ডারপ্রতি গ্রস মার্জিন ~${fmtBDT(perOrderGross)}।${actualCpa > 0 ? ` বর্তমান অ্যাড খরচ প্রতি অর্ডারে ~${fmtBDT(actualCpa)}।` : ''} প্রতি অর্ডারে ${fmtBDT(safeCpa)}-এর মধ্যে থাকলে ভালো লাভ থাকবে।`
      : `Avg order ${fmtBDT(aov)}, gross margin/order ~${fmtBDT(perOrderGross)}.${actualCpa > 0 ? ` Current ad CPA ~${fmtBDT(actualCpa)}.` : ''} Keep CPA under ${fmtBDT(safeCpa)} for healthy profit.`;
  } else {
    budgetHeadline = isBn
      ? `গড় অর্ডার ${fmtBDT(aov)} · টার্গেট CPA ≤ ${fmtBDT(safeCpa)}`
      : `AOV ${fmtBDT(aov)} · Target CPA ≤ ${fmtBDT(safeCpa)}`;
    budgetDetail = isBn
      ? `একই সাথে সর্বোচ্চ ২–৩টি সেরা প্রোডাক্টে বাজেট ভাগ করে দিন। ক্যানসেল রেট ${formatPct(cancelRatePct)} — ${
          cancelRatePct >= 20
            ? 'ক্যানসেল কমাতে অ্যাডে পরিষ্কার দাম ও ডেলিভারি চার্জ উল্লেখ করুন।'
            : 'কনভার্সন স্থিতিশীল আছে, ৩ দিন পর পর বাজেট ২০% করে বাড়ান।'
        }`
      : `Focus budget on your top 2–3 products. Cancel rate is ${formatPct(cancelRatePct)} — ${
          cancelRatePct >= 20
            ? 'state price and delivery charge upfront in ad copy to filter non-serious buyers.'
            : 'healthy rate — scale winning ad set budgets by 20% every 3 days.'
        }`;
  }

  cards.push({
    id: 'budget',
    label: isBn ? 'বাজেট ও খরচ নিয়ন্ত্রণ' : 'Budget & CPA Guardrail',
    headline: budgetHeadline,
    metricBadge: isBn ? `গড় বিল ${fmtBDT(aov)}` : `AOV ${fmtBDT(aov)}`,
    detail: budgetDetail,
  });

  const cancelWarn =
    cancelRatePct >= 22
      ? isBn
        ? ` · ক্যানসেল রেট ${formatPct(cancelRatePct)} (দাম ক্যাপশনে দিন)`
        : ` · ${formatPct(cancelRatePct)} cancel rate`
      : '';

  return {
    hasEnoughData: true,
    summaryLine: isBn
      ? `${totalOrders}টি অর্ডারের ডাটা বিশ্লেষণ করে স্বয়ংক্রিয়ভাবে তৈরি${cancelWarn}`
      : `Generated automatically from ${totalOrders} orders${cancelWarn}`,
    cards,
  };
}
