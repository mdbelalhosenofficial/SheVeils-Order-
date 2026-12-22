/**
 * 100% Local, Lossless Binary AI & Metadata Stripper for PNG, JPEG, and WebP.
 * Removes hidden C2PA Content Credentials, AI prompts, model names, XMP, EXIF, IPTC,
 * and text/comment chunks WITHOUT re-encoding or changing a single pixel!
 */

export type StripImageFormat = 'png' | 'jpeg' | 'webp' | 'unknown';

export interface DetectedMetadataTag {
  category: 'c2pa' | 'ai' | 'xmp' | 'exif' | 'iptc' | 'text';
  label: string;
  detail?: string;
}

export interface StripResult {
  format: StripImageFormat;
  mimeType: string;
  extension: string;
  originalBytes: number;
  cleanBytes: number;
  removedBytes: number;
  removedChunks: string[];
  detectedTags: DetectedMetadataTag[];
  hasAiMarkers: boolean;
  cleanBuffer: Uint8Array;
  cleanBlob: Blob;
}

const PNG_SIG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const AI_KEYWORDS: Array<{ pattern: RegExp; label: string }> = [
  { pattern: /c2pa|content\s*credentials|urn:c2pa|jumb/i, label: 'C2PA / Content Credentials' },
  { pattern: /trainedalgorithmicmedia|compositewithtrainedalgorithmicmedia/i, label: 'IPTC AI DigitalSourceType' },
  { pattern: /algorithmicmedia|synthetic\s*media/i, label: 'Algorithmic / Synthetic Media' },
  { pattern: /\b(gemini|imagen|synthid)\b/i, label: 'Google Gemini / Imagen' },
  { pattern: /\b(dall-?e|openai|gpt-image)\b/i, label: 'OpenAI / DALL·E' },
  { pattern: /\b(midjourney|mj\s*v\d)\b/i, label: 'Midjourney' },
  { pattern: /\b(firefly|adobe\s*firefly|generative\s*fill)\b/i, label: 'Adobe Firefly / Gen Fill' },
  { pattern: /\b(stable\s*diffusion|sdxl|automatic1111|a1111)\b/i, label: 'Stable Diffusion' },
  { pattern: /\b(comfyui|invokeai|fooocus|leonardo\.?ai|ideogram|flux\b|grok|aurora)\b/i, label: 'AI Generator Tag' },
  { pattern: /(negative\s*prompt|"prompt"\s*:|\bsteps:\s*\d+|\bsampler:|\bcfg\s*scale:)/i, label: 'AI Generation Prompt' },
  { pattern: /"workflow"\s*:|comfy_workflow/i, label: 'Workflow / Node Metadata' },
];

const ASCII_DECODER = new TextDecoder('latin1');
const UTF8_DECODER = new TextDecoder('utf-8', { fatal: false });

function readUint32BE(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset] << 24) >>> 0) +
    (buf[offset + 1] << 16) +
    (buf[offset + 2] << 8) +
    buf[offset + 3]
  );
}

function readUint32LE(buf: Uint8Array, offset: number): number {
  return (
    (buf[offset] +
      (buf[offset + 1] << 8) +
      (buf[offset + 2] << 16) +
      ((buf[offset + 3] << 24) >>> 0)) >>>
    0
  );
}

function writeUint32LE(buf: Uint8Array, offset: number, val: number): void {
  buf[offset] = val & 0xff;
  buf[offset + 1] = (val >>> 8) & 0xff;
  buf[offset + 2] = (val >>> 16) & 0xff;
  buf[offset + 3] = (val >>> 24) & 0xff;
}

function concatChunks(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}

function detectImageFormat(bytes: Uint8Array): StripImageFormat {
  if (bytes.length >= 8) {
    let isPng = true;
    for (let i = 0; i < 8; i++) {
      if (bytes[i] !== PNG_SIG[i]) {
        isPng = false;
        break;
      }
    }
    if (isPng) return 'png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'webp';
  }
  return 'unknown';
}

function scanBytesForAiKeywords(
  slice: Uint8Array,
  sourceLabel: string,
  tags: DetectedMetadataTag[],
  seen: Set<string>,
) {
  const sample = slice.length > 262144 ? slice.subarray(0, 262144) : slice;
  const txt = ASCII_DECODER.decode(sample);
  for (const kw of AI_KEYWORDS) {
    if (kw.pattern.test(txt)) {
      const key = `${kw.label}`;
      if (!seen.has(key)) {
        seen.add(key);
        const category = /c2pa|jumb/i.test(kw.label)
          ? 'c2pa'
          : 'ai';
        tags.push({ category, label: kw.label, detail: sourceLabel });
      }
    }
  }
}

function addUniqueTag(
  tags: DetectedMetadataTag[],
  seen: Set<string>,
  tag: DetectedMetadataTag,
) {
  const key = `${tag.category}:${tag.label}:${tag.detail || ''}`;
  if (!seen.has(key)) {
    seen.add(key);
    tags.push(tag);
  }
}

// ---------------------------------------------------------------------------
// PNG Lossless Chunk Stripper
// ---------------------------------------------------------------------------
const PNG_STRIP_CHUNKS = new Set([
  'tEXt',
  'zTXt',
  'iTXt',
  'eXIf',
  'caBX', // C2PA JUMBF container inside PNG!
  'jumb',
  'c2pa',
  'tIME',
  'dSIG',
]);

function stripPng(bytes: Uint8Array): {
  clean: Uint8Array;
  removedChunks: string[];
  detectedTags: DetectedMetadataTag[];
} {
  const kept: Uint8Array[] = [bytes.subarray(0, 8)];
  const removedChunks: string[] = [];
  const detectedTags: DetectedMetadataTag[] = [];
  const seen = new Set<string>();

  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = readUint32BE(bytes, offset);
    const chunkEnd = offset + 12 + length;
    if (chunkEnd > bytes.length) {
      // Malformed tail — preserve remainder safely to avoid corrupting file
      kept.push(bytes.subarray(offset));
      break;
    }

    const type = ASCII_DECODER.decode(bytes.subarray(offset + 4, offset + 8));
    const data = bytes.subarray(offset + 8, offset + 8 + length);

    if (PNG_STRIP_CHUNKS.has(type)) {
      removedChunks.push(type);
      if (type === 'caBX' || type === 'jumb' || type === 'c2pa') {
        addUniqueTag(detectedTags, seen, {
          category: 'c2pa',
          label: 'C2PA Content Credentials',
          detail: `PNG ${type} (${length} B)`,
        });
      } else if (type === 'eXIf') {
        addUniqueTag(detectedTags, seen, {
          category: 'exif',
          label: 'EXIF Metadata',
          detail: `PNG eXIf (${length} B)`,
        });
      } else if (type === 'iTXt' || type === 'tEXt' || type === 'zTXt') {
        // Check PNG keyword before first null byte
        const nullIdx = data.indexOf(0);
        const keyword =
          nullIdx > 0 && nullIdx < 80
            ? UTF8_DECODER.decode(data.subarray(0, nullIdx))
            : type;
        if (/xmp/i.test(keyword)) {
          addUniqueTag(detectedTags, seen, {
            category: 'xmp',
            label: 'XMP Metadata',
            detail: keyword,
          });
        } else if (/parameters|prompt|workflow|comment|software|description/i.test(keyword)) {
          addUniqueTag(detectedTags, seen, {
            category: 'text',
            label: `PNG ${keyword}`,
            detail: `${length} B`,
          });
        } else {
          addUniqueTag(detectedTags, seen, {
            category: 'text',
            label: `Text Chunk (${type})`,
            detail: keyword,
          });
        }
      }
      scanBytesForAiKeywords(data, `PNG ${type}`, detectedTags, seen);
    } else {
      kept.push(bytes.subarray(offset, chunkEnd));
    }

    offset = chunkEnd;
    if (type === 'IEND') break;
  }

  return {
    clean: concatChunks(kept),
    removedChunks,
    detectedTags,
  };
}

// ---------------------------------------------------------------------------
// JPEG Lossless Segment Stripper
// ---------------------------------------------------------------------------
function stripJpeg(bytes: Uint8Array): {
  clean: Uint8Array;
  removedChunks: string[];
  detectedTags: DetectedMetadataTag[];
} {
  const kept: Uint8Array[] = [bytes.subarray(0, 2)]; // SOI (FF D8)
  const removedChunks: string[] = [];
  const detectedTags: DetectedMetadataTag[] = [];
  const seen = new Set<string>();

  let offset = 2;
  let colorComponents = 3;

  while (offset + 1 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      // Unexpected stream — keep everything from here to preserve pixels
      kept.push(bytes.subarray(offset));
      break;
    }

    // Skip any fill 0xFF bytes
    while (offset < bytes.length && bytes[offset] === 0xff) {
      offset++;
    }
    if (offset >= bytes.length) break;

    const marker = bytes[offset];
    offset++;

    // Start of Scan (SOS) — copy header + ALL entropy-coded image bytes verbatim!
    if (marker === 0xda) {
      kept.push(new Uint8Array([0xff, 0xda]));
      kept.push(bytes.subarray(offset));
      break;
    }

    // EOI or standalone restart markers
    if (marker === 0xd9) {
      kept.push(new Uint8Array([0xff, 0xd9]));
      break;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      kept.push(new Uint8Array([0xff, marker]));
      continue;
    }

    if (offset + 2 > bytes.length) {
      kept.push(bytes.subarray(offset - 2));
      break;
    }

    const segLen = (bytes[offset] << 8) | bytes[offset + 1];
    const segEnd = offset + segLen;
    if (segLen < 2 || segEnd > bytes.length) {
      kept.push(bytes.subarray(offset - 2));
      break;
    }

    const payload = bytes.subarray(offset + 2, segEnd);

    // Track SOF component count so we keep Adobe APP14 only if 4-channel CMYK
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      if (payload.length >= 6) colorComponents = payload[5];
    }

    // Determine whether this marker is metadata that should be stripped
    let shouldStrip = false;
    let chunkName = `0xFF${marker.toString(16).toUpperCase()}`;

    if (marker === 0xe1) {
      // APP1: EXIF or XMP
      shouldStrip = true;
      const headTxt = ASCII_DECODER.decode(payload.subarray(0, Math.min(32, payload.length)));
      if (headTxt.startsWith('Exif')) {
        chunkName = 'APP1(EXIF)';
        addUniqueTag(detectedTags, seen, {
          category: 'exif',
          label: 'EXIF Metadata',
          detail: `APP1 (${segLen} B)`,
        });
      } else if (headTxt.includes('adobe.com/xap')) {
        chunkName = 'APP1(XMP)';
        addUniqueTag(detectedTags, seen, {
          category: 'xmp',
          label: 'XMP Metadata',
          detail: `APP1 (${segLen} B)`,
        });
      } else {
        chunkName = 'APP1';
        addUniqueTag(detectedTags, seen, {
          category: 'text',
          label: 'APP1 Metadata',
          detail: `${segLen} B`,
        });
      }
    } else if (marker === 0xeb) {
      // APP11: JPEG C2PA / JUMBF Content Credentials!
      shouldStrip = true;
      chunkName = 'APP11(C2PA/JUMBF)';
      addUniqueTag(detectedTags, seen, {
        category: 'c2pa',
        label: 'C2PA Content Credentials',
        detail: `JPEG APP11 (${segLen} B)`,
      });
    } else if (marker === 0xec) {
      shouldStrip = true;
      chunkName = 'APP12(Ducky)';
      addUniqueTag(detectedTags, seen, {
        category: 'iptc',
        label: 'Picture Info (APP12)',
        detail: `${segLen} B`,
      });
    } else if (marker === 0xed) {
      shouldStrip = true;
      chunkName = 'APP13(IPTC)';
      addUniqueTag(detectedTags, seen, {
        category: 'iptc',
        label: 'IPTC / Photoshop Metadata',
        detail: `APP13 (${segLen} B)`,
      });
    } else if (marker === 0xee) {
      // APP14 Adobe — strip unless CMYK 4-channel
      if (colorComponents < 4) {
        shouldStrip = true;
        chunkName = 'APP14(Adobe)';
      }
    } else if (marker === 0xe2) {
      // APP2: Preserve clean ICC color profile; strip if MPF/FPXR/C2PA/XMP
      const headTxt = ASCII_DECODER.decode(payload.subarray(0, Math.min(20, payload.length)));
      const hasIcc = headTxt.startsWith('ICC_PROFILE');
      const hasDanger = /c2pa|jumb|xmp|exif/i.test(ASCII_DECODER.decode(payload.subarray(0, Math.min(4096, payload.length))));
      if (!hasIcc || hasDanger) {
        shouldStrip = true;
        chunkName = 'APP2';
        addUniqueTag(detectedTags, seen, {
          category: hasDanger ? 'c2pa' : 'exif',
          label: hasDanger ? 'Embedded C2PA/XMP (APP2)' : 'APP2 Extension Data',
          detail: `${segLen} B`,
        });
      }
    } else if (marker >= 0xe3 && marker <= 0xea) {
      shouldStrip = true;
      chunkName = `APP${marker - 0xe0}`;
    } else if (marker === 0xef) {
      shouldStrip = true;
      chunkName = 'APP15';
    } else if (marker === 0xfe) {
      shouldStrip = true;
      chunkName = 'COM';
      addUniqueTag(detectedTags, seen, {
        category: 'text',
        label: 'JPEG Comment',
        detail: `${segLen} B`,
      });
    }

    if (shouldStrip) {
      removedChunks.push(chunkName);
      scanBytesForAiKeywords(payload, chunkName, detectedTags, seen);
    } else {
      kept.push(new Uint8Array([0xff, marker]));
      kept.push(bytes.subarray(offset, segEnd));
    }

    offset = segEnd;
  }

  return {
    clean: concatChunks(kept),
    removedChunks,
    detectedTags,
  };
}

// ---------------------------------------------------------------------------
// WebP Lossless RIFF Chunk Stripper
// ---------------------------------------------------------------------------
const WEBP_STRIP_FOURCCS = new Set(['EXIF', 'XMP ', 'C2PA', 'caBX', 'JUMB', 'jumb', 'c2pa']);

function stripWebp(bytes: Uint8Array): {
  clean: Uint8Array;
  removedChunks: string[];
  detectedTags: DetectedMetadataTag[];
} {
  const keptBody: Uint8Array[] = [];
  const removedChunks: string[] = [];
  const detectedTags: DetectedMetadataTag[] = [];
  const seen = new Set<string>();

  let offset = 12; // Skip RIFF + size + WEBP
  while (offset + 8 <= bytes.length) {
    const fourCC = ASCII_DECODER.decode(bytes.subarray(offset, offset + 4));
    const chunkSize = readUint32LE(bytes, offset + 4);
    const paddedSize = chunkSize + (chunkSize & 1);
    const chunkEnd = offset + 8 + paddedSize;
    if (offset + 8 + chunkSize > bytes.length) {
      keptBody.push(bytes.subarray(offset));
      break;
    }

    const payload = bytes.subarray(offset + 8, offset + 8 + chunkSize);

    if (WEBP_STRIP_FOURCCS.has(fourCC)) {
      removedChunks.push(fourCC.trim());
      if (/c2pa|cabx|jumb/i.test(fourCC)) {
        addUniqueTag(detectedTags, seen, {
          category: 'c2pa',
          label: 'C2PA Content Credentials',
          detail: `WebP ${fourCC.trim()} (${chunkSize} B)`,
        });
      } else if (fourCC === 'EXIF') {
        addUniqueTag(detectedTags, seen, {
          category: 'exif',
          label: 'EXIF Metadata',
          detail: `WebP EXIF (${chunkSize} B)`,
        });
      } else if (fourCC === 'XMP ') {
        addUniqueTag(detectedTags, seen, {
          category: 'xmp',
          label: 'XMP Metadata',
          detail: `WebP XMP (${chunkSize} B)`,
        });
      }
      scanBytesForAiKeywords(payload, `WebP ${fourCC.trim()}`, detectedTags, seen);
    } else if (fourCC === 'VP8X' && chunkSize >= 10) {
      // Clear EXIF (0x08) and XMP (0x04) bits in VP8X flags byte!
      const copy = new Uint8Array(bytes.subarray(offset, Math.min(chunkEnd, bytes.length)));
      copy[8] = copy[8] & ~(0x08 | 0x04);
      keptBody.push(copy);
    } else {
      keptBody.push(bytes.subarray(offset, Math.min(chunkEnd, bytes.length)));
    }

    offset = chunkEnd;
  }

  const header = new Uint8Array(12);
  header.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  header.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
  let bodyLen = 0;
  for (const part of keptBody) bodyLen += part.length;
  writeUint32LE(header, 4, 4 + bodyLen); // "WEBP" + chunks

  return {
    clean: concatChunks([header, ...keptBody]),
    removedChunks,
    detectedTags,
  };
}

/**
 * Inspects and losslessly strips all AI/C2PA/EXIF/XMP/IPTC/text metadata
 * from a PNG, JPEG, or WebP File or ArrayBuffer directly in the browser.
 */
export async function stripAiMetadataLossless(input: File | ArrayBuffer): Promise<StripResult> {
  const rawBuffer = input instanceof File ? await input.arrayBuffer() : input;
  const bytes = new Uint8Array(rawBuffer);
  const format = detectImageFormat(bytes);

  if (format === 'unknown') {
    throw new Error('Only PNG, JPEG, and WebP images are supported');
  }

  const { clean, removedChunks, detectedTags } =
    format === 'png'
      ? stripPng(bytes)
      : format === 'jpeg'
        ? stripJpeg(bytes)
        : stripWebp(bytes);

  const mimeType =
    format === 'png' ? 'image/png' : format === 'jpeg' ? 'image/jpeg' : 'image/webp';
  const extension = format === 'jpeg' ? 'jpg' : format;
  const hasAiMarkers = detectedTags.some((t) => t.category === 'c2pa' || t.category === 'ai');

  const safeCopy = new Uint8Array(clean.byteLength);
  safeCopy.set(clean);
  const cleanBlob = new Blob([safeCopy], { type: mimeType });

  return {
    format,
    mimeType,
    extension,
    originalBytes: bytes.byteLength,
    cleanBytes: clean.byteLength,
    removedBytes: Math.max(0, bytes.byteLength - clean.byteLength),
    removedChunks,
    detectedTags,
    hasAiMarkers,
    cleanBuffer: clean,
    cleanBlob,
  };
}

export function formatBytesCompact(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read cleaned file'));
    reader.readAsDataURL(blob);
  });
}
