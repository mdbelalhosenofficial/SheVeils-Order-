import type { CompanySettings, Order } from '@/types';
import type { Lang } from '@/i18n';
import { formatCompactItemCode, getPaymentBreakdown } from './format';
import { saveTextFileNativeOrWeb } from './native';
import { getMediaUrl } from './supabase';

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
}): string {
  const { orders, company, dateFilterLabel, searchQuery, lang } = params;
  const isBn = lang === 'bn';

  let totalPcs = 0;
  let totalAmount = 0;
  let totalAdvance = 0;
  let totalCod = 0;
  let totalDue = 0;
  const statusCounts = { pending: 0, confirmed: 0, delivered: 0, cancelled: 0 };

  const statusText = (st: Order['status']) => {
    if (isBn) {
      return {
        pending: 'পেন্ডিং',
        confirmed: 'কনফার্মড',
        delivered: 'ডেলিভারড',
        cancelled: 'ক্যানসেল',
      }[st];
    }
    return {
      pending: 'Pending',
      confirmed: 'Confirmed',
      delivered: 'Delivered',
      cancelled: 'Cancelled',
    }[st];
  };

  const payText = (o: Order) => {
    if (isBn) {
      return { unpaid: 'আনপেইড', partial: 'আংশিক', paid: 'পেইড' }[o.payment_status];
    }
    return { unpaid: 'Unpaid', partial: 'Partial', paid: 'Paid' }[o.payment_status];
  };

  const rowsHtml = orders
    .map((o, idx) => {
      statusCounts[o.status] = (statusCounts[o.status] || 0) + 1;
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

      return `<tr style="${zebra}">
        <td class="num bold nowrap">#${o.order_no > 0 ? o.order_no : 'Q'}</td>
        <td class="num nowrap">${dateStr}<br><span class="sub">${timeStr}</span></td>
        <td><strong>${esc(o.name)}</strong><br><span class="sub num">${esc(o.phone)}</span></td>
        <td>${esc(o.address)}${o.notes ? `<br><span class="sub">Note: ${esc(o.notes)}</span>` : ''}</td>
        <td class="codes-cell">${compactCodes.join(' ')}</td>
        <td class="nowrap"><strong>${staffName}</strong><br><span class="sub">${sourceLabel}</span></td>
        <td class="right num nowrap">
          <strong>৳${o.total}</strong>
          ${advancePaid > 0 ? `<br><span class="sub">Adv: ৳${advancePaid}</span>` : ''}
          ${codCollected > 0 ? `<br><span class="sub">COD: ৳${codCollected}</span>` : ''}
          ${dueAmount > 0 ? `<br><span class="bold">Due: ৳${dueAmount}</span>` : ''}
        </td>
        <td class="center bold nowrap">${esc(statusText(o.status))}<br><span class="sub">${esc(payText(o))}</span></td>
      </tr>`;
    })
    .join('');

  const logoUrl = getMediaUrl(company.logo_path);
  const logoHtml = logoUrl
    ? `<img src="${esc(logoUrl)}" crossorigin="anonymous" alt="Logo" style="height:32px;width:32px;object-fit:contain;border-radius:4px;" />`
    : '';

  const printedAt = new Date().toLocaleString(isBn ? 'bn-BD' : 'en-GB');
  const headers = `<tr>
    <th style="width:7%">#</th>
    <th style="width:9%">${isBn ? 'তারিখ' : 'Date'}</th>
    <th style="width:16%">${isBn ? 'কাস্টমার' : 'Customer'}</th>
    <th style="width:21%">${isBn ? 'ঠিকানা' : 'Address'}</th>
    <th style="width:18%">${isBn ? 'কোড ও সাইজ' : 'Codes'}</th>
    <th style="width:10%">${isBn ? 'স্টাফ' : 'Added By'}</th>
    <th class="right" style="width:10%">${isBn ? 'বিল' : 'Bill'}</th>
    <th class="center" style="width:9%">${isBn ? 'স্ট্যাটাস' : 'Status'}</th>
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
          font-size: 8.2pt;
          line-height: 1.3;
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
        .brand-title { font-size: 14pt; font-weight: 800; color: #000000; margin: 0; }
        .brand-sub { font-size: 7.8pt; color: #000000; margin-top: 1px; }
        .meta { text-align: right; font-size: 7.8pt; color: #000000; }
        table {
          width: 100%;
          border-collapse: collapse;
          table-layout: fixed;
        }
        thead { display: table-header-group; }
        tr { break-inside: avoid; page-break-inside: avoid; }
        th, td {
          border: 1px solid #000000;
          padding: 3.5px 4.5px;
          text-align: left;
          vertical-align: top;
          color: #000000;
          word-wrap: break-word;
          overflow-wrap: break-word;
        }
        th {
          background: #ebebeb;
          color: #000000;
          font-weight: 800;
          font-size: 7.8pt;
        }
        .codes-cell {
          line-height: 1.35;
        }
        .code-chip {
          display: inline-block;
          font-weight: 700;
          font-size: 7.8pt;
          white-space: nowrap;
          margin-right: 4px;
        }
        .nowrap { white-space: nowrap; }
        .num { font-variant-numeric: tabular-nums; }
        .right { text-align: right; }
        .center { text-align: center; }
        .bold { font-weight: 700; }
        .sub { font-size: 7.2pt; font-weight: 400; color: #111111; }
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
          font-size: 8.2pt;
          break-inside: avoid;
        }
        @media print {
          html, body {
            background: #ffffff !important;
            color: #000000 !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .sheet { padding: 0; }
          th { background: #ebebeb !important; color: #000000 !important; }
          @page {
            size: A4 portrait;
            margin: 8mm;
            @bottom-right {
              content: "${isBn ? 'পাতা ' : 'Page '}" counter(page) " / " counter(pages);
              font-size: 8pt;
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
              <h1 class="brand-title">${esc(company.name || 'SheVeils')}</h1>
              <div class="brand-sub">${isBn ? 'অর্ডার রিপোর্ট' : 'Order Report'} · ${esc(company.phone?.trim() || '+8801329205695')}${company.address?.trim() ? ` · ${esc(company.address.trim())}` : ''}</div>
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
            ${isBn ? 'পেন্ডিং' : 'Pending'} ${statusCounts.pending} ·
            ${isBn ? 'কনফার্মড' : 'Confirmed'} ${statusCounts.confirmed} ·
            ${isBn ? 'ডেলিভারড' : 'Delivered'} ${statusCounts.delivered} ·
            ${isBn ? 'ক্যানসেল' : 'Cancelled'} ${statusCounts.cancelled}
          </div>
        </div>
      </div>
    </body>
  </html>`;
}

export function printOrdersTable(params: {
  orders: Order[];
  company: CompanySettings;
  dateFilterLabel: string;
  searchQuery?: string;
  lang: Lang;
}): void {
  const html = buildOrdersPrintHtml(params);
  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow?.document;
  if (!doc) return;
  doc.open();
  doc.write(html);
  doc.close();
  setTimeout(() => {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    setTimeout(() => {
      if (iframe.parentNode) document.body.removeChild(iframe);
    }, 1500);
  }, 450);
}

export async function shareOrdersPrintSheetNative(params: {
  orders: Order[];
  company: CompanySettings;
  dateFilterLabel: string;
  searchQuery?: string;
  lang: Lang;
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
