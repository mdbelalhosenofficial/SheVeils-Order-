import type { CompanySettings, Order } from '@/types';
import type { Lang } from '@/i18n';
import { capitalizeMethod, getDueAmount, getPaidAmount } from './format';
import { saveOrShareDataUrl } from './native';
import { CATALOG_BRAND_SLOGAN, CATALOG_LOGO_DARK_URL } from './catalogExporter';

function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
}

export function buildReceiptHtml(
  order: Order,
  company: CompanySettings,
  lang: Lang,
): string {
  const orderDate = new Date(order.created_at).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const orderNoStr = order.order_no > 0 ? `#${Number(order.order_no) || 0}` : 'Pending';

  const paidAmount = getPaidAmount(order);
  const dueAmount = getDueAmount(order);
  const total = Number(order.total) || 0;
  const isPaid = total > 0 && paidAmount >= total;
  const isPartial = paidAmount > 0 && dueAmount > 0;
  const methodText = order.advance_method ? capitalizeMethod(order.advance_method) : '';

  const badgeText = isPaid ? 'PAID (COD)' : isPartial ? 'PARTIAL PAID' : 'UNPAID (COD)';
  const badgeStyle = isPaid
    ? 'background:#E9F7EC; color:#2E7D32;'
    : isPartial
      ? 'background:#FFF4E5; color:#E65100;'
      : 'background:#FFEBEE; color:#C62828;';

  const origin =
    typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '';
  const officialLogoUrl = `${origin}${CATALOG_LOGO_DARK_URL}`;
  const logoFallbackName = esc(company.name || 'SheVeils');
  const logoHtml = `<img src="${esc(officialLogoUrl)}" crossorigin="anonymous" alt="${logoFallbackName}" data-receipt-logo="1" style="height:56px;width:auto;max-width:210px;display:block;object-fit:contain;background:transparent;"><span data-receipt-logo-fallback="1" style="display:none;font-size:24px;font-weight:800;color:#144530;line-height:1;">${logoFallbackName}</span>`;

  const itemsHtml = (order.items || [])
    .map((it) => {
      const varText = it.variant ? ` (${it.variant})` : '';
      const returnBadge =
        it.kind === 'return'
          ? `<span style="margin-left:6px;padding:1px 6px;border-radius:4px;background:#FFF4E5;color:#E65100;font-size:9.5px;font-weight:700;">RETURN</span>`
          : '';
      const desc = `<div style="font-weight:600;color:#1a1a1a;font-size:12px;line-height:1.35;">${esc(it.name)}${esc(varText)}${returnBadge}</div><div style="font-size:10.5px;color:#8a8a8a;margin-top:2px;">Size: ${esc(it.size || '—')}</div>`;
      return `<tr>
        <td style="padding:11px 12px;border-bottom:1px solid #eee;vertical-align:top;">${desc}</td>
        <td style="padding:11px 12px;border-bottom:1px solid #eee;font-size:12px;text-align:right;vertical-align:top;color:#555;font-variant-numeric:tabular-nums;">৳${esc(it.unit_price)}</td>
        <td style="padding:11px 12px;border-bottom:1px solid #eee;font-size:12px;text-align:center;vertical-align:top;color:#555;font-variant-numeric:tabular-nums;">${esc(it.qty)}</td>
        <td style="padding:11px 12px;border-bottom:1px solid #eee;font-size:12px;text-align:right;font-weight:700;vertical-align:top;color:#1a1a1a;font-variant-numeric:tabular-nums;">৳${esc(it.subtotal)}</td>
      </tr>`;
    })
    .join('');

  const subtotal = order.product_total || 0;
  const delivery = order.is_free_delivery ? 0 : order.delivery_charge || 0;
  const discount = order.discount || 0;
  const notesText = order.notes ? esc(order.notes) : '';

  const thankYouLine =
    lang === 'bn'
      ? `${esc(company.name || 'SheVeils')}-এর সঙ্গে থাকার জন্য আন্তরিক ধন্যবাদ 🌸`
      : `Thank you for choosing ${esc(company.name || 'SheVeils')} 🌸`;

  const dueColor = dueAmount > 0 ? '#E65100' : '#2E7D32';
  const dueBg = dueAmount > 0 ? '#FFF4E5' : '#E9F7EC';
  const dueBorder = dueAmount > 0 ? '#FFD9A8' : '#B8E0BE';

  const paymentMethodText = isPaid
    ? methodText || 'Cash On Delivery'
    : isPartial
      ? methodText
        ? `${methodText} + Cash On Delivery`
        : 'Advance + Cash On Delivery'
      : 'Cash On Delivery';

  return `
    <div id="receipt-render-area" style="font-family:'Noto Sans Bengali',system-ui,-apple-system,sans-serif; background:#ffffff; color:#1a1a1a; width:794px; padding:36px 44px 32px; box-sizing:border-box; font-size:12px; line-height:1.5;">
      <div style="display:flex; align-items:center; gap:18px; padding-bottom:18px; border-bottom:2px solid #144530;">
        <div style="flex-shrink:0;">${logoHtml}</div>
        <div style="flex:1; min-width:0;">
          <div style="font-size:11px; color:#555; margin-top:2px;">${esc(company.address || '')}</div>
          ${company.phone ? `<div style="font-size:11px; color:#555; margin-top:2px;">${esc(company.phone)}</div>` : ''}
        </div>
        <div style="text-align:right; flex-shrink:0;">
          <div style="font-size:16px; font-weight:800; color:#144530; font-variant-numeric:tabular-nums;">${orderNoStr}</div>
          <div style="font-size:9.5px; color:#999; text-transform:uppercase; letter-spacing:1.5px; font-weight:700; margin-top:4px;">Date</div>
          <div style="font-size:13px; font-weight:700; color:#1a1a1a; margin-top:2px;">${orderDate}</div>
          <div style="margin-top:8px; display:inline-block; padding:4px 10px; border-radius:20px; font-size:10px; font-weight:700; letter-spacing:0.5px; ${badgeStyle}">
            ${badgeText}
          </div>
        </div>
      </div>

      <div style="display:flex; gap:24px; padding:18px 0; border-bottom:1px solid #eee;">
        <div style="flex:1; min-width:0;">
          <div style="font-size:9.5px; color:#999; text-transform:uppercase; letter-spacing:1.5px; font-weight:700; margin-bottom:8px;">Bill To</div>
          <div style="font-size:14px; font-weight:700; color:#1a1a1a;">${esc(order.name)}</div>
          <div style="font-size:11.5px; color:#555; margin-top:4px;">${esc(order.phone)}</div>
          <div style="font-size:11.5px; color:#555; margin-top:2px; line-height:1.45;">${esc(order.address)}</div>
        </div>
        ${
          notesText
            ? `<div style="flex:1; min-width:0;">
          <div style="font-size:9.5px; color:#999; text-transform:uppercase; letter-spacing:1.5px; font-weight:700; margin-bottom:8px;">Notes</div>
          <div style="font-size:11.5px; color:#555; line-height:1.5; white-space:pre-wrap; word-break:break-word;">${notesText}</div>
        </div>`
            : ''
        }
      </div>

      <table style="width:100%; border-collapse:collapse; margin-top:14px;">
        <thead>
          <tr>
            <th style="padding:10px 12px; text-align:left; font-size:9.5px; text-transform:uppercase; letter-spacing:1.2px; color:#4b554e; font-weight:700; background:#f3f7f4; border-bottom:2px solid #144530;">Description</th>
            <th style="padding:10px 12px; text-align:right; font-size:9.5px; text-transform:uppercase; letter-spacing:1.2px; color:#4b554e; font-weight:700; background:#f3f7f4; border-bottom:2px solid #144530; width:90px;">Unit Price</th>
            <th style="padding:10px 12px; text-align:center; font-size:9.5px; text-transform:uppercase; letter-spacing:1.2px; color:#4b554e; font-weight:700; background:#f3f7f4; border-bottom:2px solid #144530; width:55px;">Qty</th>
            <th style="padding:10px 12px; text-align:right; font-size:9.5px; text-transform:uppercase; letter-spacing:1.2px; color:#4b554e; font-weight:700; background:#f3f7f4; border-bottom:2px solid #144530; width:105px;">Amount</th>
          </tr>
        </thead>
        <tbody>${itemsHtml}</tbody>
      </table>

      <div style="display:flex; justify-content:flex-end; margin-top:16px;">
        <div style="width:330px;">
          <div style="display:flex; justify-content:space-between; padding:6px 0; font-size:12px; color:#555;">
            <span>Sub Total</span><span style="font-weight:600; color:#1a1a1a;">৳${subtotal}</span>
          </div>
          <div style="display:flex; justify-content:space-between; padding:6px 0; font-size:12px; color:#555; border-top:1px solid #f0f0f0;">
            <span>Delivery Charge</span><span style="font-weight:600; color:#1a1a1a;">${order.is_free_delivery ? 'Free' : '৳' + delivery}</span>
          </div>
          ${
            discount > 0
              ? `<div style="display:flex; justify-content:space-between; padding:6px 0; font-size:12px; color:#555; border-top:1px solid #f0f0f0;">
            <span>Discount</span><span style="font-weight:600; color:#2E7D32;">− ৳${discount}</span>
          </div>`
              : ''
          }
          <div style="display:flex; justify-content:space-between; padding:12px 0 8px; margin-top:6px; border-top:2px solid #1a1a1a; font-size:16px; font-weight:700; color:#144530;">
            <span>Total Amount</span><span>৳${total}</span>
          </div>
          <div style="display:flex; justify-content:space-between; padding:6px 0; font-size:12px; color:#555;">
            <span>Paid Amount</span><span style="font-weight:600; color:#2E7D32;">৳${paidAmount}${methodText ? ` <span style="font-size:10.5px;color:#8a8a8a;">(${esc(methodText)})</span>` : ''}</span>
          </div>
          <div style="display:flex; justify-content:space-between; align-items:center; padding:9px 12px; margin-top:6px; background:${dueBg}; border:1px solid ${dueBorder}; border-radius:8px; font-size:12.5px; font-weight:700; color:${dueColor};">
            <span>Due Amount</span><span style="font-size:14px;">৳${dueAmount}</span>
          </div>
          <div style="display:flex; justify-content:space-between; padding:6px 0; font-size:10.5px; color:#888; margin-top:6px;">
            <span>Payment Method</span><span>${esc(paymentMethodText)}</span>
          </div>
        </div>
      </div>

      <div style="margin-top:26px; padding-top:18px; border-top:1px dashed #d0d0d0; text-align:center;">
        <div style="font-size:13px; font-weight:600; color:#144530; letter-spacing:0.2px;">${thankYouLine}</div>
        <div style="font-size:10.5px; font-weight:700; color:#555; margin-top:6px;">
          ${esc(CATALOG_BRAND_SLOGAN)}
        </div>
        <div style="font-size:10px; color:#888; margin-top:4px;">
          ${esc(company.name || 'SheVeils')}${company.phone ? ' · ' + esc(company.phone) : ''}${company.address ? ' · ' + esc(company.address) : ''}
        </div>
      </div>
    </div>
  `;
}

async function renderReceiptCanvas(order: Order, company: CompanySettings, lang: Lang, scale = 3) {
  try {
    if (document.fonts?.ready) await document.fonts.ready;
  } catch {
    // ignore
  }
  const { default: html2canvas } = await import('html2canvas');
  const wrapper = document.createElement('div');
  wrapper.style.cssText = 'position:fixed;left:-9999px;top:0;pointer-events:none;';
  wrapper.innerHTML = buildReceiptHtml(order, company, lang);
  wrapper.querySelectorAll<HTMLImageElement>('img[data-receipt-logo="1"]').forEach((img) => {
    const showFallback = () => {
      img.style.display = 'none';
      const fallback = img.nextElementSibling as HTMLElement | null;
      if (fallback) fallback.style.display = 'inline-block';
    };
    img.addEventListener('error', showFallback, { once: true });
    if (img.complete && img.naturalWidth === 0) showFallback();
  });
  document.body.appendChild(wrapper);
  try {
    return await html2canvas(wrapper.firstElementChild as HTMLElement, {
      scale,
      backgroundColor: '#ffffff',
      useCORS: true,
      logging: false,
      windowWidth: 900,
    });
  } finally {
    if (wrapper.parentNode) document.body.removeChild(wrapper);
  }
}

export async function downloadReceiptImage(
  order: Order,
  company: CompanySettings,
  lang: Lang,
  preferShare = false,
): Promise<'shared' | 'downloaded'> {
  const canvas = await renderReceiptCanvas(order, company, lang, 3);
  const dataUrl = canvas.toDataURL('image/png');
  const safeName = (order.name || 'customer').replace(/\s+/g, '_');
  const fileName = `SheVeils_Invoice_${order.order_no || order.id}_${safeName}.png`;
  return saveOrShareDataUrl({
    dataUrl,
    fileName,
    mimeType: 'image/png',
    shareTitle: `SheVeils Receipt #${order.order_no}`,
    preferShare,
  });
}

export function printSingleReceipt(order: Order, company: CompanySettings, lang: Lang): void {
  const receiptMarkup = buildReceiptHtml(order, company, lang);
  const html = `<!doctype html>
  <html>
    <head>
      <meta charset="utf-8" />
      <title>Receipt #${esc(order.order_no)}</title>
      <style>
        body { margin: 0; padding: 16px; background: #fff; font-family: 'Noto Sans Bengali', system-ui, sans-serif; }
        #receipt-render-area { width: 100% !important; max-width: 760px; margin: 0 auto; padding: 16px !important; }
        @media print {
          body { padding: 0; }
          @page { size: A4 portrait; margin: 10mm; }
        }
      </style>
    </head>
    <body>${receiptMarkup}</body>
  </html>`;

  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(iframe);
  const doc = iframe.contentWindow?.document;
  if (!doc) {
    iframe.remove();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();

  const imgs = Array.from(doc.querySelectorAll<HTMLImageElement>('img'));
  imgs.forEach((img) => {
    if (img.dataset.receiptLogo === '1') {
      const showFallback = () => {
        img.style.display = 'none';
        const fallback = img.nextElementSibling as HTMLElement | null;
        if (fallback) fallback.style.display = 'inline-block';
      };
      img.addEventListener('error', showFallback, { once: true });
      if (img.complete && img.naturalWidth === 0) showFallback();
    }
  });

  let printed = false;
  const triggerPrint = () => {
    if (printed) return;
    printed = true;
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
    window.setTimeout(() => {
      iframe.remove();
    }, 1500);
  };

  if (imgs.length === 0) {
    window.setTimeout(triggerPrint, 250);
    return;
  }

  let pending = imgs.length;
  const onSettled = () => {
    pending -= 1;
    if (pending <= 0) window.setTimeout(triggerPrint, 100);
  };
  imgs.forEach((img) => {
    if (img.complete) {
      onSettled();
    } else {
      img.addEventListener('load', onSettled, { once: true });
      img.addEventListener('error', onSettled, { once: true });
    }
  });
  window.setTimeout(triggerPrint, 1500);
}
