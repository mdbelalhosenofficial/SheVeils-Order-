import type { CompanySettings, Order } from '@/types';
import type { Lang } from '@/i18n';
import { formatCompactItemCode, getPaymentBreakdown } from './format';
import { ORDER_STATUSES, getOrderStatusLabel, normalizeOrderStatus } from './orderStatus';
import { saveTextFileNativeOrWeb } from './native';
import { maskPhoneNumber } from './permissions';
import { getMediaUrl } from './supabase';
import { CATALOG_BRAND_SLOGAN, CATALOG_LOGO_DARK_URL } from './catalogExporter';

declare global {
  interface Window {
    AndroidPrint?: {
      printHtml?: (html: string, jobName?: string) => void;
    };
  }
}

export function hasNativePrintBridge(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.AndroidPrint?.printHtml === 'function';
  } catch {
    return false;
  }
}

function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}

const SOURCE_LABELS: Record<string, string> = {
  messenger: 'Messenger',
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  facebook: 'Facebook',
  phone: 'Phone',
  other: 'Other',
};

export function buildOrdersPrintHtml(params: {
  orders: Order[];
  company: CompanySettings;
  dateFilterLabel: string;
  searchQuery?: string;
  lang: Lang;
  maskPhone?: boolean;
}): string {
  const { orders, company, dateFilterLabel, searchQuery, lang, maskPhone = false } = params;
  const isBn = lang === 'bn';

  let totalPcs = 0;
  let totalAmount = 0;
  let totalAdvance = 0;
  let totalCod = 0;
  let totalDue = 0;
  const statusCounts: Record<string, number> = {};

  const statusText = (st: Order['status']) => getOrderStatusLabel(st, lang);

  const payText = (o: Order) => {
    if (isBn) {
      return { unpaid: 'আনপেইড', partial: 'আংশিক', paid: 'পেইড' }[o.payment_status];
    }
    return { unpaid: 'Unpaid', partial: 'Partial', paid: 'Paid' }[o.payment_status];
  };

  const rowsHtml = orders
    .map((o, idx) => {
      const normStatus = normalizeOrderStatus(o.status);
      statusCounts[normStatus] = (statusCounts[normStatus] || 0) + 1;
      const { advancePaid, codCollected, dueAmount } = getPaymentBreakdown(o);
      totalAmount += Number(o.total) || 0;
      totalAdvance += advancePaid;
      totalCod += codCollected;
      totalDue += dueAmount;

      const compactCodes = (o.items || []).map((it) => {
        if (it.kind !== 'return') totalPcs += Number(it.qty) || 0;
        return `<span class="code-chip">${esc(formatCompactItemCode(it))}</span>`;
      });

      const dt = new Date(o.created_at);
      const dateStr = dt.toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
      });
      const timeStr = dt.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
      });
      const zebra = idx % 2 === 1 ? 'background:#f5f5f5;' : 'background:#ffffff;';
      const staffName = o.created_by_name ? esc(o.created_by_name) : '—';
      const sourceLabel = esc(SOURCE_LABELS[o.source] || o.source);

      const displayPhone = maskPhone ? maskPhoneNumber(o.phone) : o.phone;

      return `<tr style="${zebra}">
        <td class="num bold col-id">#${o.order_no > 0 ? o.order_no : 'Q'}</td>
        <td class="num col-date"><div>${dateStr}</div><div class="sub">${timeStr}</div></td>
        <td class="col-cust"><strong>${esc(o.name)}</strong><div class="sub num">${esc(displayPhone)}</div></td>
        <td class="col-addr">${esc(o.address)}${o.notes ? `<div class="sub">Note: ${esc(o.notes)}</div>` : ''}</td>
        <td class="codes-cell col-codes">${compactCodes.join(' ')}</td>
        <td class="col-staff"><strong>${staffName}</strong><div class="sub">${sourceLabel}</div></td>
        <td class="right num col-bill">
          <div><strong>৳${o.total}</strong></div>
          ${advancePaid > 0 ? `<div class="sub">Adv: ৳${advancePaid}</div>` : ''}
          ${codCollected > 0 ? `<div class="sub">COD: ৳${codCollected}</div>` : ''}
          ${dueAmount > 0 ? `<div class="sub bold">Due: ৳${dueAmount}</div>` : ''}
        </td>
        <td class="center bold col-status"><div>${esc(statusText(o.status))}</div><div class="sub">${esc(payText(o))}</div></td>
      </tr>`;
    })
    .join('');

  const origin =
    typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
  const officialLogoUrl = `${origin}${CATALOG_LOGO_DARK_URL}`;
  const rawLogoUrl = getMediaUrl(company.logo_path);
  const resolvedLogoUrl =
    rawLogoUrl &&
    (rawLogoUrl.startsWith('/') ||
      rawLogoUrl.startsWith('https://') ||
      rawLogoUrl.startsWith('http://') ||
      rawLogoUrl.startsWith('data:image/'))
      ? rawLogoUrl.startsWith('/')
        ? `${origin}${rawLogoUrl}`
        : rawLogoUrl
      : officialLogoUrl;
  const logoHtml = `<img src="${esc(resolvedLogoUrl)}" crossorigin="anonymous" alt="${esc(company.name || 'SheVeils')}" style="height:40px;width:auto;max-width:160px;object-fit:contain;display:block;" onerror="this.onerror=null;this.src='${esc(officialLogoUrl)}';" />`;

  const printedAt = new Date().toLocaleString(isBn ? 'bn-BD' : 'en-GB');
  const headers = `<tr>
    <th class="col-id">#</th>
    <th class="col-date">${isBn ? 'তারিখ' : 'Date'}</th>
    <th class="col-cust">${isBn ? 'কাস্টমার' : 'Customer'}</th>
    <th class="col-addr">${isBn ? 'ঠিকানা' : 'Address'}</th>
    <th class="col-codes">${isBn ? 'কোড ও সাইজ' : 'Codes'}</th>
    <th class="col-staff">${isBn ? 'স্টাফ' : 'Added By'}</th>
    <th class="right col-bill">${isBn ? 'বিল' : 'Bill'}</th>
    <th class="center col-status">${isBn ? 'স্ট্যাটাস' : 'Status'}</th>
  </tr>`;

  return `<!doctype html>
  <html lang="${isBn ? 'bn' : 'en'}">
    <head>
      <meta charset="utf-8" />
      <title>${esc(company.name || 'SheVeils')} — ${isBn ? 'অর্ডার রিপোর্ট' : 'Order Report'}</title>
      <style>
        * {
          box-sizing: border-box;
          letter-spacing: 0 !important;
        }
        html, body {
          margin: 0;
          padding: 0;
          background: #ffffff;
          color: #000000;
          font-family: 'Noto Sans Bengali', 'SolaimanLipi', 'Kalpurush', sans-serif;
          font-size: 7.7pt;
          line-height: 1.28;
          letter-spacing: 0 !important;
        }
        .sheet {
          width: 100%;
          max-width: 100%;
          padding: 8px;
        }
        .header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          border-bottom: 2px solid #000000;
          padding-bottom: 6px;
          margin-bottom: 7px;
          gap: 10px;
        }
        .brand-wrap { display: flex; align-items: center; gap: 8px; }
        .brand-title { font-size: 13.5pt; font-weight: 800; color: #000000; margin: 0; }
        .brand-sub { font-size: 7.5pt; color: #000000; margin-top: 1px; }
        .meta { text-align: right; font-size: 7.5pt; color: #000000; }
        table {
          width: 100%;
          border-collapse: collapse;
          table-layout: auto;
        }
        thead { display: table-header-group; }
        tr { break-inside: avoid; page-break-inside: avoid; }
        th, td {
          border: 1px solid #000000;
          padding: 4px 5px;
          text-align: left;
          vertical-align: top;
          color: #000000;
          overflow-wrap: anywhere;
          word-break: break-word;
        }
        th {
          background: #ebebeb;
          color: #000000;
          font-weight: 800;
          font-size: 7.4pt;
          white-space: normal;
        }
        .col-id { width: 7%; min-width: 42px; white-space: nowrap; }
        .col-date { width: 11%; min-width: 58px; }
        .col-cust { width: 16%; }
        .col-addr { width: 21%; }
        .col-codes { width: 16%; }
        .col-staff { width: 9%; }
        .col-bill { width: 11%; min-width: 64px; }
        .col-status { width: 9%; min-width: 56px; }
        .codes-cell {
          line-height: 1.35;
        }
        .code-chip {
          display: inline-block;
          font-weight: 700;
          font-size: 7.3pt;
          margin-right: 4px;
        }
        .num { font-variant-numeric: tabular-nums; }
        .right { text-align: right; }
        .center { text-align: center; }
        .bold { font-weight: 700; }
        .sub { font-size: 6.8pt; font-weight: 400; color: #111111; line-height: 1.25; }
        .summary-box {
          margin-top: 9px;
          padding: 7px 10px;
          border: 1.5px solid #000000;
          background: #ffffff;
          color: #000000;
          display: flex;
          flex-wrap: wrap;
          justify-content: space-between;
          gap: 8px;
          font-size: 7.8pt;
          break-inside: avoid;
        }
        @media print {
          html, body {
            height: auto !important;
            overflow: visible !important;
            background: #ffffff !important;
            color: #000000 !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .sheet { padding: 0; overflow: visible !important; }
          table { page-break-inside: auto !important; break-inside: auto !important; }
          thead { display: table-header-group !important; }
          tbody { display: table-row-group !important; }
          tr { page-break-inside: avoid !important; break-inside: avoid !important; page-break-after: auto; }
          th { background: #ebebeb !important; color: #000000 !important; }
          @page {
            size: A4 portrait;
            margin: 8mm;
            @bottom-right {
              content: "${isBn ? 'পাতা ' : 'Page '}" counter(page) " / " counter(pages);
              font-size: 7.5pt;
              color: #000000;
            }
          }
        }
      </style>
    </head>
    <body>
      <div class="sheet">
        <div class="header">
          <div class="brand-wrap">
            ${logoHtml}
            <div>
              <div class="brand-sub"><strong>${isBn ? 'অর্ডার রিপোর্ট' : 'Order Report'}</strong> · ${esc(company.phone?.trim() || '+8801329205695')}${company.address?.trim() ? ` · ${esc(company.address.trim())}` : ''}</div>
            </div>
          </div>
          <div class="meta">
            <div><strong>${isBn ? 'সময়সীমা:' : 'Period:'}</strong> ${esc(dateFilterLabel)}${searchQuery ? ` · "${esc(searchQuery)}"` : ''}</div>
            <div><strong>${isBn ? 'প্রিন্ট:' : 'Printed:'}</strong> ${esc(printedAt)}</div>
          </div>
        </div>

        <table>
          <thead>${headers}</thead>
          <tbody>${rowsHtml}</tbody>
        </table>

        <div class="summary-box">
          <div><strong>${isBn ? 'মোট অর্ডার:' : 'Orders:'}</strong> <span class="num">${orders.length}</span></div>
          <div><strong>${isBn ? 'মোট পিস:' : 'Pcs:'}</strong> <span class="num">${totalPcs}</span></div>
          <div><strong>${isBn ? 'মোট বিল:' : 'Total:'}</strong> <span class="num">৳${totalAmount.toLocaleString('en-IN')}</span></div>
          <div><strong>${isBn ? 'অগ্রিম:' : 'Advance:'}</strong> <span class="num">৳${totalAdvance.toLocaleString('en-IN')}</span></div>
          <div><strong>${isBn ? 'COD আদায়:' : 'COD:'}</strong> <span class="num">৳${totalCod.toLocaleString('en-IN')}</span></div>
          <div><strong>${isBn ? 'বাকি:' : 'Due:'}</strong> <span class="num">৳${totalDue.toLocaleString('en-IN')}</span></div>
          <div>
            <strong>${isBn ? 'স্ট্যাটাস:' : 'Status:'}</strong>
            ${ORDER_STATUSES.filter((s) => (statusCounts[s.value] || 0) > 0)
              .map((s) => `${esc(isBn ? s.labelBn : s.labelEn)} ${statusCounts[s.value]}`)
              .join(' · ') || '—'}
          </div>
        </div>

        <div style="margin-top:8px;text-align:center;font-size:7.2pt;font-weight:700;color:#111111;">
          ${esc(CATALOG_BRAND_SLOGAN)}
        </div>
      </div>
    </body>
  </html>`;
}

export function printOrdersHtmlDirect(html: string, jobName = 'SheVeils-Order-Report'): boolean {
  if (hasNativePrintBridge()) {
    window.AndroidPrint!.printHtml!(html, jobName);
    return true;
  }

  const iframe = document.createElement('iframe');
  // Keep offscreen with real A4 width so browser paginates all rows properly without clipping
  iframe.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px;height:1123px;border:0;visibility:hidden;';
  document.body.appendChild(iframe);
  const win = iframe.contentWindow;
  const doc = win?.document;
  if (!doc || !win) return false;
  doc.open();
  doc.write(html);
  doc.close();
  const cleanup = () => {
    setTimeout(() => {
      if (iframe.parentNode) document.body.removeChild(iframe);
    }, 1000);
  };
  win.onafterprint = cleanup;
  setTimeout(() => {
    try {
      win.focus();
      win.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) document.body.removeChild(iframe);
      }, 60_000);
    }
  }, 500);
  return true;
}

export function printOrdersTable(params: {
  orders: Order[];
  company: CompanySettings;
  dateFilterLabel: string;
  searchQuery?: string;
  lang: Lang;
  maskPhone?: boolean;
}): void {
  const html = buildOrdersPrintHtml(params);
  const stamp = new Date().toISOString().slice(0, 10);
  printOrdersHtmlDirect(html, `SheVeils-Orders-${stamp}`);
}

export async function shareOrdersPrintSheetNative(params: {
  orders: Order[];
  company: CompanySettings;
  dateFilterLabel: string;
  searchQuery?: string;
  lang: Lang;
  maskPhone?: boolean;
}): Promise<'shared' | 'downloaded'> {
  const html = buildOrdersPrintHtml(params);
  const stamp = new Date().toISOString().slice(0, 10);
  return saveTextFileNativeOrWeb({
    content: html,
    fileName: `sheveils_order_report_${stamp}.html`,
    mimeType: 'text/html;charset=utf-8',
    shareTitle: params.lang === 'bn' ? 'অর্ডার রিপোর্ট প্রিন্ট' : 'Order Report Print',
  });
}
