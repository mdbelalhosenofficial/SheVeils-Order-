import type { CompanySettings, Order } from '@/types';
import type { Lang } from '@/i18n';
import { getDueAmount, getPaidAmount } from './format';
import { getMediaUrl } from './supabase';
import { saveOrShareDataUrl } from './native';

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
  orientation: 'landscape' | 'portrait';
  company: CompanySettings;
  dateFilterLabel: string;
  searchQuery?: string;
  lang: Lang;
  forPdfCanvas?: boolean;
}): string {
  const { orders, orientation, company, dateFilterLabel, searchQuery, lang, forPdfCanvas } = params;
  const isPortrait = orientation === 'portrait';
  const isBn = lang === 'bn';

  let totalPcs = 0;
  let totalAmount = 0;
  let totalAdvance = 0;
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
      const paid = getPaidAmount(o);
      const due = getDueAmount(o);
      totalAmount += Number(o.total) || 0;
      totalAdvance += paid;
      totalDue += due;

      const itemsList = (o.items || []).map((it) => {
        if (it.kind !== 'return') totalPcs += Number(it.qty) || 0;
        const vr = it.variant ? ` (${it.variant})` : '';
        const sz = it.size ? ` [${it.size}]` : '';
        const ret = it.kind === 'return' ? (isBn ? ' ↩ফেরত' : ' ↩Ret') : '';
        return `${esc(it.name)}${esc(vr)}${esc(sz)} × ${it.qty}${ret}`;
      });

      const dt = new Date(o.created_at);
      const dateStr = dt.toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: '2-digit',
      });
      const timeStr = dt.toLocaleTimeString('en-US', {
        hour: '2-digit',
        minute: '2-digit',
      });
      const zebra = idx % 2 === 1 ? 'background:#f7f8fb;' : 'background:#ffffff;';

      if (isPortrait) {
        return `<tr style="${zebra}">
          <td class="num bold">#${o.order_no}</td>
          <td>${dateStr}<br><span class="muted">${timeStr}</span></td>
          <td><strong>${esc(o.name)}</strong><br><span class="muted">${esc(o.phone)}</span></td>
          <td>${esc(o.address)}</td>
          <td>${itemsList.join('<br>')}</td>
          <td class="right num">
            <strong>৳${o.total}</strong>
            ${paid > 0 ? `<br><span class="muted">Adv: ৳${paid}</span>` : ''}
            ${due > 0 ? `<br><span class="bold">Due: ৳${due}</span>` : ''}
          </td>
          <td class="center">${esc(statusText(o.status))}<br><span class="muted">${esc(payText(o))}</span></td>
        </tr>`;
      }

      return `<tr style="${zebra}">
        <td class="num bold">#${o.order_no}</td>
        <td>${dateStr}<br><span class="muted">${timeStr}</span></td>
        <td><strong>${esc(o.name)}</strong></td>
        <td class="num">${esc(o.phone)}</td>
        <td>${esc(o.address)}</td>
        <td>${itemsList.join('<br>')}</td>
        <td class="right num">৳${o.product_total}</td>
        <td class="right num">${o.is_free_delivery ? 'Free' : `৳${o.delivery_charge}`}</td>
        <td class="right num">${o.discount > 0 ? `৳${o.discount}` : '—'}</td>
        <td class="right num bold">৳${o.total}</td>
        <td class="right num">৳${paid}</td>
        <td class="right num bold">৳${due}</td>
        <td class="center">${esc(payText(o))}<br><span class="muted">${esc(statusText(o.status))}</span></td>
        <td>${esc(SOURCE_LABELS[o.source] || o.source)}<br><span class="muted">${esc(o.created_by_name || '—')}</span></td>
      </tr>`;
    })
    .join('');

  const logoUrl = getMediaUrl(company.logo_path);
  const logoHtml = logoUrl
    ? `<img src="${esc(logoUrl)}" crossorigin="anonymous" alt="Logo" style="height:36px;width:36px;object-fit:contain;border-radius:4px;" />`
    : '';

  const printedAt = new Date().toLocaleString(isBn ? 'bn-BD' : 'en-GB');
  const headers = isPortrait
    ? `<tr>
        <th style="width:7%">#</th>
        <th style="width:11%">${isBn ? 'তারিখ' : 'Date'}</th>
        <th style="width:17%">${isBn ? 'কাস্টমার' : 'Customer'}</th>
        <th style="width:21%">${isBn ? 'ঠিকানা' : 'Address'}</th>
        <th style="width:23%">${isBn ? 'আইটেম' : 'Items'}</th>
        <th class="right" style="width:11%">${isBn ? 'বিল' : 'Bill'}</th>
        <th class="center" style="width:10%">${isBn ? 'স্ট্যাটাস' : 'Status'}</th>
      </tr>`
    : `<tr>
        <th style="width:5%">#</th>
        <th style="width:8%">${isBn ? 'তারিখ-সময়' : 'Date/Time'}</th>
        <th style="width:9%">${isBn ? 'নাম' : 'Customer'}</th>
        <th style="width:9%">${isBn ? 'ফোন' : 'Phone'}</th>
        <th style="width:14%">${isBn ? 'ঠিকানা' : 'Address'}</th>
        <th style="width:17%">${isBn ? 'আইটেম' : 'Items'}</th>
        <th class="right" style="width:5.5%">${isBn ? 'পণ্য' : 'Prod'}</th>
        <th class="right" style="width:5%">${isBn ? 'ডেলি.' : 'Del'}</th>
        <th class="right" style="width:4.5%">${isBn ? 'ছাড়' : 'Disc'}</th>
        <th class="right" style="width:6%">${isBn ? 'মোট' : 'Total'}</th>
        <th class="right" style="width:5.5%">${isBn ? 'অগ্রিম' : 'Adv'}</th>
        <th class="right" style="width:5.5%">${isBn ? 'বাকি' : 'Due'}</th>
        <th class="center" style="width:8%">${isBn ? 'পেমেন্ট/স্ট্যাটাস' : 'Pay / Status'}</th>
        <th style="width:7%">${isBn ? 'উৎস/স্টাফ' : 'Source/Staff'}</th>
      </tr>`;

  return `<!doctype html>
  <html lang="${isBn ? 'bn' : 'en'}">
    <head>
      <meta charset="utf-8" />
      <title>${esc(company.name || 'SheVeils')} — Order Manifest</title>
      <style>
        * { box-sizing: border-box; }
        body {
          font-family: 'Noto Sans Bengali', system-ui, -apple-system, sans-serif;
          color: #111827;
          background: #ffffff;
          margin: 0;
          padding: ${forPdfCanvas ? '18px' : '12px'};
          font-size: ${isPortrait ? '9.5pt' : '9pt'};
          line-height: 1.35;
        }
        .header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          border-bottom: 2px solid #111827;
          padding-bottom: 8px;
          margin-bottom: 10px;
          gap: 12px;
        }
        .brand-wrap { display: flex; align-items: center; gap: 10px; }
        .brand-title { font-size: 16pt; font-weight: 800; color: #111827; margin: 0; }
        .brand-sub { font-size: 8.5pt; color: #4b5563; margin-top: 2px; }
        .meta { text-align: right; font-size: 8.5pt; color: #374151; }
        table {
          width: 100%;
          border-collapse: collapse;
          table-layout: fixed;
        }
        thead { display: table-header-group; }
        tr { break-inside: avoid; page-break-inside: avoid; }
        th, td {
          border: 1px solid #cbd5e1;
          padding: 5px 6px;
          text-align: left;
          vertical-align: top;
          word-wrap: break-word;
          overflow-wrap: break-word;
        }
        th {
          background: #e2e8f0 !important;
          color: #0f172a;
          font-weight: 700;
          font-size: 8.5pt;
        }
        .num { font-variant-numeric: tabular-nums; }
        .right { text-align: right; }
        .center { text-align: center; }
        .bold { font-weight: 700; }
        .muted { font-size: 8pt; color: #475569; }
        .summary-box {
          margin-top: 12px;
          padding: 10px 12px;
          border: 1.5px solid #111827;
          background: #f8fafc;
          display: flex;
          flex-wrap: wrap;
          justify-content: space-between;
          gap: 10px;
          font-size: 9.5pt;
          break-inside: avoid;
        }
        @media print {
          body { padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          @page {
            size: A4 ${orientation};
            margin: 10mm;
            @bottom-right {
              content: "${isBn ? 'পাতা ' : 'Page '}" counter(page) " / " counter(pages);
              font-size: 8.5pt;
              color: #475569;
            }
          }
        }
      </style>
    </head>
    <body>
      <div class="header">
        <div class="brand-wrap">
          ${logoHtml}
          <div>
            <h1 class="brand-title">${esc(company.name || 'SheVeils')}</h1>
            <div class="brand-sub">${isBn ? 'অর্ডার রিপোর্ট ও কুরিয়ার ম্যানিফেস্ট' : 'Order Report & Manifest'}${company.phone ? ` · ${esc(company.phone)}` : ''}</div>
          </div>
        </div>
        <div class="meta">
          <div><strong>${isBn ? 'সময়সীমা:' : 'Period:'}</strong> ${esc(dateFilterLabel)}${searchQuery ? ` · "${esc(searchQuery)}"` : ''}</div>
          <div><strong>${isBn ? 'প্রিন্টের সময়:' : 'Printed:'}</strong> ${esc(printedAt)}</div>
        </div>
      </div>

      <table>
        <thead>${headers}</thead>
        <tbody>${rowsHtml}</tbody>
      </table>

      <div class="summary-box">
        <div><strong>${isBn ? 'মোট অর্ডার:' : 'Total Orders:'}</strong> <span class="num">${orders.length}</span></div>
        <div><strong>${isBn ? 'মোট পিস:' : 'Total Pcs:'}</strong> <span class="num">${totalPcs}</span></div>
        <div><strong>${isBn ? 'মোট টাকা:' : 'Total Amount:'}</strong> <span class="num">৳${totalAmount.toLocaleString('en-IN')}</span></div>
        <div><strong>${isBn ? 'মোট অগ্রিম:' : 'Total Advance:'}</strong> <span class="num">৳${totalAdvance.toLocaleString('en-IN')}</span></div>
        <div><strong>${isBn ? 'মোট বাকি:' : 'Total Due:'}</strong> <span class="num">৳${totalDue.toLocaleString('en-IN')}</span></div>
        <div>
          <strong>${isBn ? 'স্ট্যাটাস:' : 'Status:'}</strong>
          ${isBn ? 'পেন্ডিং' : 'Pending'} ${statusCounts.pending} ·
          ${isBn ? 'কনফার্মড' : 'Confirmed'} ${statusCounts.confirmed} ·
          ${isBn ? 'ডেলিভারড' : 'Delivered'} ${statusCounts.delivered} ·
          ${isBn ? 'ক্যানসেল' : 'Cancelled'} ${statusCounts.cancelled}
        </div>
      </div>
    </body>
  </html>`;
}

export function printOrdersTable(params: {
  orders: Order[];
  orientation: 'landscape' | 'portrait';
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
  }, 500);
}

export async function downloadOrdersTablePdf(params: {
  orders: Order[];
  orientation: 'landscape' | 'portrait';
  company: CompanySettings;
  dateFilterLabel: string;
  searchQuery?: string;
  lang: Lang;
}): Promise<'shared' | 'downloaded'> {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([
    import('html2canvas'),
    import('jspdf'),
  ]);

  const html = buildOrdersPrintHtml({ ...params, forPdfCanvas: true });
  const parser = new DOMParser();
  const parsed = parser.parseFromString(html, 'text/html');

  const container = document.createElement('div');
  const widthPx = params.orientation === 'landscape' ? 1122 : 794;
  container.style.cssText = `position:fixed;left:-9999px;top:0;width:${widthPx}px;background:#fff;`;
  const styleEl = parsed.querySelector('style');
  if (styleEl) container.appendChild(styleEl.cloneNode(true));
  const bodyContent = document.createElement('div');
  bodyContent.innerHTML = parsed.body.innerHTML;
  container.appendChild(bodyContent);
  document.body.appendChild(container);

  try {
    const canvas = await html2canvas(container, {
      scale: 2,
      backgroundColor: '#ffffff',
      useCORS: true,
      logging: false,
      windowWidth: widthPx,
    });
    const pdf = new jsPDF({
      orientation: params.orientation === 'landscape' ? 'l' : 'p',
      unit: 'mm',
      format: 'a4',
    });
    const pageW = pdf.internal.pageSize.getWidth();
    const pageH = pdf.internal.pageSize.getHeight();
    const margin = 8;
    const usableW = pageW - margin * 2;
    const usableH = pageH - margin * 2;

    const imgW = usableW;
    const imgH = (canvas.height * imgW) / canvas.width;
    const totalPages = Math.ceil(imgH / usableH);

    for (let page = 0; page < totalPages; page++) {
      if (page > 0) pdf.addPage();
      const srcY = Math.floor((page * usableH * canvas.width) / imgW);
      const srcH = Math.min(
        canvas.height - srcY,
        Math.ceil((usableH * canvas.width) / imgW),
      );
      const sliceCanvas = document.createElement('canvas');
      sliceCanvas.width = canvas.width;
      sliceCanvas.height = srcH;
      const ctx = sliceCanvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(canvas, 0, srcY, canvas.width, srcH, 0, 0, canvas.width, srcH);
        const sliceData = sliceCanvas.toDataURL('image/jpeg', 0.92);
        const sliceHmm = (srcH * imgW) / canvas.width;
        pdf.addImage(sliceData, 'JPEG', margin, margin, imgW, sliceHmm);
      }
      pdf.setFontSize(8);
      pdf.text(
        `${params.lang === 'bn' ? 'Page' : 'Page'} ${page + 1} / ${totalPages}`,
        pageW - margin,
        pageH - 4,
        { align: 'right' },
      );
    }

    const dataUrl = pdf.output('datauristring');
    return await saveOrShareDataUrl({
      dataUrl,
      fileName: `SheVeils_Orders_${Date.now()}.pdf`,
      mimeType: 'application/pdf',
      shareTitle: 'SheVeils Order Manifest',
      preferShare: true,
    });
  } finally {
    if (container.parentNode) document.body.removeChild(container);
  }
}
