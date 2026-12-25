/**
 * 100% Local, Lossless Binary AI & Metadata Inspector + Stripper for PNG, JPEG, and WebP.
 * Parses real EXIF, GPS, XMP, C2PA/JUMBF Content Credentials, AI prompts, text chunks,
 * and hidden trailing bytes, reports whether the image shows AI evidence, and strips
 * metadata WITHOUT re-encoding pixels (or via deep re-encode in Deep Clean mode).
 */

export type StripImageFormat = 'png' | 'jpeg' | 'webp' | 'unknown';

export type AiVerdictKind = 'confirmed_ai' | 'possible_ai' | 'likely_camera' | 'no_markers';

export interface DetectedMetadataTag {
  category: 'c2pa' | 'ai' | 'xmp' | 'exif' | 'iptc' | 'text';
  label: string;
  detail?: string;
}

export interface ChunkDetail {
  name: string;
  sizeBytes: number;
  category: 'c2pa' | 'ai' | 'xmp' | 'exif' | 'iptc' | 'text' | 'trailing' | 'other';
  summary?: string;
}

export interface ExifSummary {
  make?: string;
  model?: string;
  software?: string;
  dateTime?: string;
  artist?: string;
  copyright?: string;
  description?: string;
  userComment?: string;
  exposureTime?: string;
  fNumber?: string;
  iso?: string;
  focalLength?: string;
  orientation?: string;
  gps?: {
    lat: number;
    lon: number;
    formatted: string;
  };
}

export interface XmpSummary {
  creatorTool?: string;
  digitalSourceType?: string;
  claimGenerator?: string;
  softwareAgent?: string;
  credit?: string;
  description?: string;
  createDate?: string;
  modifyDate?: string;
  actions: string[];
}

export interface TextEntry {
  source: string;
  keyword: string;
  value: string;
  isAiRelated: boolean;
}

export interface C2paSummary {
  present: boolean;
  sources: string[];
  claimGenerators: string[];
  digitalSourceTypes: string[];
  actions: string[];
  softwareAgents: string[];
}

export interface ForensicReason {
  bn: string;
  en: string;
  level: 'ai' | 'warn' | 'camera' | 'info';
}

export interface ForensicReport {
  verdict: AiVerdictKind;
  detectedTools: string[];
  reasons: ForensicReason[];
  filenameHint?: string;
  hasIccProfile: boolean;
  hasTrailingData: boolean;
  trailingBytes: number;
  width?: number;
  height?: number;
  exif: ExifSummary;
  xmp: XmpSummary;
  c2pa: C2paSummary;
  textEntries: TextEntry[];
  chunkDetails: ChunkDetail[];
  totalHiddenItems: number;
  hasCameraInfo: boolean;
  hasGps: boolean;
  hasEditorInfo: boolean;
}

export type StripMode = 'lossless' | 'deep';

export interface StripResult {
  format: StripImageFormat;
  mode: StripMode;
  mimeType: string;
  extension: string;
  originalBytes: number;
  cleanBytes: number;
  removedBytes: number;
  removedChunks: string[];
  detectedTags: DetectedMetadataTag[];
  hasAiMarkers: boolean;
  verifiedClean: boolean;
  remainingChunks: number;
  cleanBuffer: Uint8Array;
  cleanBlob: Blob;
  report: ForensicReport;
}

const PNG_SIG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const AI_TOOL_PATTERNS: Array<{ pattern: RegExp; label: string; isEditor?: boolean }> = [
  { pattern: /\b(gemini|imagen|synthid|nano\s*banana|whisk)\b|google\s*c2pa|google\s*deepmind/i, label: 'Google Gemini / Imagen' },
  { pattern: /\b(dall-?e|openai|gpt-image|gpt-4o|chatgpt|sora)\b/i, label: 'OpenAI / ChatGPT / DALL·E' },
  { pattern: /\b(midjourney|mj\s*v\d)\b/i, label: 'Midjourney' },
  { pattern: /\b(firefly|adobe\s*firefly|generative\s*fill|generative\s*expand)\b/i, label: 'Adobe Firefly / Gen Fill' },
  { pattern: /\b(stable\s*diffusion|sdxl|automatic1111|a1111|stability\.ai)\b/i, label: 'Stable Diffusion' },
  { pattern: /\bcomfyui\b|"workflow"\s*:|comfy_workflow/i, label: 'ComfyUI Workflow' },
  { pattern: /\b(invokeai|fooocus|leonardo\.?ai|ideogram|recraft|kling|runway|flux\b|black\s*forest|grok|aurora|meta\s*ai|microsoft\s*designer|bing\s*image|copilot)\b/i, label: 'AI Image Generator' },
  { pattern: /\b(adobe\s*photoshop|adobe\s*lightroom|canva|gimp|picsart|snapseed|meitu|remini|faceapp)\b/i, label: 'Photo Editor / Retouch App', isEditor: true },
];

const AI_PROMPT_KEYWORD_RE =
  /(negative\s*prompt|"prompt"\s*:|\bsteps:\s*\d+|\bsampler:|\bcfg\s*scale:|\bmodel\s*hash:|\bseed:\s*\d+)/i;

const DIGITAL_SOURCE_AI_RE =
  /trainedalgorithmicmedia|compositewithtrainedalgorithmicmedia|compositesynthetic|algorithmicmedia/i;

const DIGITAL_SOURCE_CODE_RE =
  /(?:digitalsourcetype\/|digitalsourcetype["']?\s*[:=]\s*["']?(?:http[^"']+\/)?)([a-zA-Z0-9_-]{4,48})/gi;

const FILENAME_AI_PATTERNS: Array<{ re: RegExp; label: string }> = [
  { re: /gemini_generated|imagen[_-]/i, label: 'Google Gemini / Imagen filename' },
  { re: /chatgpt[\s_-]?image|openai|dall-?e/i, label: 'OpenAI / ChatGPT filename' },
  { re: /midjourney|_mj[_-]/i, label: 'Midjourney filename' },
  { re: /firefly/i, label: 'Adobe Firefly filename' },
  { re: /comfyui|stable[_-]?diffusion|sdxl/i, label: 'Stable Diffusion / ComfyUI filename' },
  { re: /ideogram|leonardo[_-]?ai|recraft|flux[_-]/i, label: 'AI Generator filename' },
  { re: /^file_[0-9a-f]{12,}/i, label: 'OpenAI file hash filename' },
];

const ASCII_DECODER = new TextDecoder('latin1');
const UTF8_DECODER = new TextDecoder('utf-8', { fatal: false });

function sanitizePrintable(raw: string, maxLen = 400): string {
  const cleaned = raw
    .replace(/\u0000/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\x01-\x08\x0b\x0c\x0e-\x1f\x7f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen).trim()}…`;
}

function readUint16(buf: Uint8Array, off: number, le: boolean): number {
  if (off < 0 || off + 2 > buf.length) return 0;
  return le ? buf[off] | (buf[off + 1] << 8) : (buf[off] << 8) | buf[off + 1];
}

function readUint32(buf: Uint8Array, off: number, le: boolean): number {
  if (off < 0 || off + 4 > buf.length) return 0;
  return le
    ? (buf[off] + (buf[off + 1] << 8) + (buf[off + 2] << 16) + ((buf[off + 3] << 24) >>> 0)) >>> 0
    : (((buf[off] << 24) >>> 0) + (buf[off + 1] << 16) + (buf[off + 2] << 8) + buf[off + 3]) >>> 0;
}

function readUint32BE(buf: Uint8Array, offset: number): number {
  return readUint32(buf, offset, false);
}

function readUint32LE(buf: Uint8Array, offset: number): number {
  return readUint32(buf, offset, true);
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

function pushUnique(arr: string[], val?: string | null, maxLen = 120): void {
  if (!val) return;
  const clean = sanitizePrintable(val, maxLen);
  if (!clean || clean.length < 2) return;
  if (!arr.some((x) => x.toLowerCase() === clean.toLowerCase())) {
    arr.push(clean);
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

interface InternalScanCtx {
  detectedTags: DetectedMetadataTag[];
  tagSeen: Set<string>;
  chunkDetails: ChunkDetail[];
  detectedTools: string[];
  editorTools: string[];
  exif: ExifSummary;
  xmp: XmpSummary;
  c2pa: C2paSummary;
  textEntries: TextEntry[];
  hasIccProfile: boolean;
  hasTrailingData: boolean;
  trailingBytes: number;
  hasAiPrompt: boolean;
  width?: number;
  height?: number;
}

function createScanCtx(): InternalScanCtx {
  return {
    detectedTags: [],
    tagSeen: new Set(),
    chunkDetails: [],
    detectedTools: [],
    editorTools: [],
    exif: {},
    xmp: { actions: [] },
    c2pa: {
      present: false,
      sources: [],
      claimGenerators: [],
      digitalSourceTypes: [],
      actions: [],
      softwareAgents: [],
    },
    textEntries: [],
    hasIccProfile: false,
    hasTrailingData: false,
    trailingBytes: 0,
    hasAiPrompt: false,
  };
}

// ---------------------------------------------------------------------------
// Real EXIF / TIFF Binary Parser (IFD0 + ExifIFD + GPS IFD)
// ---------------------------------------------------------------------------
function readRationalValue(
  buf: Uint8Array,
  off: number,
  le: boolean,
): { num: number; den: number; val: number } | null {
  if (off < 0 || off + 8 > buf.length) return null;
  const num = readUint32(buf, off, le);
  const den = readUint32(buf, off + 4, le);
  if (den === 0) return null;
  return { num, den, val: num / den };
}

function readTiffTagString(
  tiff: Uint8Array,
  valueOffsetBytes: number,
  type: number,
  count: number,
  le: boolean,
): string {
  if (count <= 0 || count > 2048) return '';
  if (type !== 2 && type !== 7) return '';
  const start = count <= 4 ? valueOffsetBytes : readUint32(tiff, valueOffsetBytes, le);
  if (start < 0 || start >= tiff.length) return '';
  const end = Math.min(tiff.length, start + count);
  let slice = tiff.subarray(start, end);
  // Handle EXIF UserComment encoding prefix
  if (type === 7 && slice.length >= 8) {
    const prefix = ASCII_DECODER.decode(slice.subarray(0, 8));
    if (prefix.startsWith('ASCII')) {
      slice = slice.subarray(8);
    } else if (prefix.startsWith('UNICODE')) {
      slice = slice.subarray(8);
    } else {
      return '';
    }
  }
  return sanitizePrintable(UTF8_DECODER.decode(slice), 260);
}

function parseExifBuffer(raw: Uint8Array, exifOut: ExifSummary): void {
  if (raw.length < 8) return;
  let tiffStart = 0;
  // Skip JPEG "Exif\0\0" header when present
  if (
    raw.length >= 14 &&
    raw[0] === 0x45 &&
    raw[1] === 0x78 &&
    raw[2] === 0x69 &&
    raw[3] === 0x66 &&
    raw[4] === 0x00 &&
    raw[5] === 0x00
  ) {
    tiffStart = 6;
  }
  const tiff = raw.subarray(tiffStart);
  if (tiff.length < 8) return;
  const bo = (tiff[0] << 8) | tiff[1];
  const le = bo === 0x4949;
  if (!le && bo !== 0x4d4d) return;
  if (readUint16(tiff, 2, le) !== 0x002a) return;

  const ifd0Offset = readUint32(tiff, 4, le);
  if (ifd0Offset < 8 || ifd0Offset + 2 > tiff.length) return;

  let exifIfdOff = 0;
  let gpsIfdOff = 0;

  const walkIfd = (
    offset: number,
    onEntry: (tag: number, type: number, count: number, valOff: number) => void,
  ) => {
    if (offset < 8 || offset + 2 > tiff.length) return;
    const entries = Math.min(readUint16(tiff, offset, le), 160);
    for (let i = 0; i < entries; i++) {
      const eOff = offset + 2 + i * 12;
      if (eOff + 12 > tiff.length) break;
      const tag = readUint16(tiff, eOff, le);
      const type = readUint16(tiff, eOff + 2, le);
      const count = readUint32(tiff, eOff + 4, le);
      onEntry(tag, type, count, eOff + 8);
    }
  };

  walkIfd(ifd0Offset, (tag, type, count, valOff) => {
    if (tag === 0x010e && !exifOut.description) {
      exifOut.description = readTiffTagString(tiff, valOff, type, count, le) || undefined;
    } else if (tag === 0x010f && !exifOut.make) {
      exifOut.make = readTiffTagString(tiff, valOff, type, count, le) || undefined;
    } else if (tag === 0x0110 && !exifOut.model) {
      exifOut.model = readTiffTagString(tiff, valOff, type, count, le) || undefined;
    } else if (tag === 0x0131 && !exifOut.software) {
      exifOut.software = readTiffTagString(tiff, valOff, type, count, le) || undefined;
    } else if (tag === 0x0132 && !exifOut.dateTime) {
      exifOut.dateTime = readTiffTagString(tiff, valOff, type, count, le) || undefined;
    } else if (tag === 0x013b && !exifOut.artist) {
      exifOut.artist = readTiffTagString(tiff, valOff, type, count, le) || undefined;
    } else if (tag === 0x8298 && !exifOut.copyright) {
      exifOut.copyright = readTiffTagString(tiff, valOff, type, count, le) || undefined;
    } else if (tag === 0x0112 && type === 3) {
      const orient = readUint16(tiff, valOff, le);
      if (orient >= 1 && orient <= 8) exifOut.orientation = `Orientation ${orient}`;
    } else if (tag === 0x8769) {
      exifIfdOff = readUint32(tiff, valOff, le);
    } else if (tag === 0x8825) {
      gpsIfdOff = readUint32(tiff, valOff, le);
    }
  });

  if (exifIfdOff > 0) {
    walkIfd(exifIfdOff, (tag, type, count, valOff) => {
      if (tag === 0x9003) {
        const dt = readTiffTagString(tiff, valOff, type, count, le);
        if (dt) exifOut.dateTime = dt;
      } else if (tag === 0x9286 && !exifOut.userComment) {
        const c = readTiffTagString(tiff, valOff, type, count, le);
        if (c) exifOut.userComment = c;
      } else if (tag === 0x829a && type === 5) {
        const r = readRationalValue(tiff, readUint32(tiff, valOff, le), le);
        if (r) {
          exifOut.exposureTime =
            r.val >= 1 ? `${r.val.toFixed(1)}s` : `1/${Math.max(1, Math.round(1 / r.val))}s`;
        }
      } else if (tag === 0x829d && type === 5) {
        const r = readRationalValue(tiff, readUint32(tiff, valOff, le), le);
        if (r && r.val > 0 && r.val < 128) {
          exifOut.fNumber = `f/${r.val.toFixed(1).replace(/\.0$/, '')}`;
        }
      } else if (tag === 0x8827 && type === 3) {
        const iso = readUint16(tiff, valOff, le);
        if (iso > 0 && iso < 500000) exifOut.iso = `ISO ${iso}`;
      } else if (tag === 0x920a && type === 5) {
        const r = readRationalValue(tiff, readUint32(tiff, valOff, le), le);
        if (r && r.val > 0 && r.val < 2000) {
          exifOut.focalLength = `${r.val.toFixed(1).replace(/\.0$/, '')}mm`;
        }
      }
    });
  }

  if (gpsIfdOff > 0) {
    let latRef = '';
    let lonRef = '';
    let latParts: number[] | null = null;
    let lonParts: number[] | null = null;

    const readGpsTriple = (off: number): number[] | null => {
      const d = readRationalValue(tiff, off, le);
      const m = readRationalValue(tiff, off + 8, le);
      const s = readRationalValue(tiff, off + 16, le);
      if (!d || !m || !s) return null;
      return [d.val, m.val, s.val];
    };

    walkIfd(gpsIfdOff, (tag, type, count, valOff) => {
      if (tag === 0x0001 && type === 2) {
        latRef = readTiffTagString(tiff, valOff, type, count, le).toUpperCase().slice(0, 1);
      } else if (tag === 0x0003 && type === 2) {
        lonRef = readTiffTagString(tiff, valOff, type, count, le).toUpperCase().slice(0, 1);
      } else if (tag === 0x0002 && type === 5 && count >= 3) {
        latParts = readGpsTriple(readUint32(tiff, valOff, le));
      } else if (tag === 0x0004 && type === 5 && count >= 3) {
        lonParts = readGpsTriple(readUint32(tiff, valOff, le));
      }
    });

    if (latParts && lonParts) {
      const lp = latParts as number[];
      const np = lonParts as number[];
      let lat = lp[0] + lp[1] / 60 + lp[2] / 3600;
      let lon = np[0] + np[1] / 60 + np[2] / 3600;
      if (latRef === 'S') lat = -lat;
      if (lonRef === 'W') lon = -lon;
      if (Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        exifOut.gps = {
          lat,
          lon,
          formatted: `${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? 'N' : 'S'}, ${Math.abs(lon).toFixed(4)}° ${lon >= 0 ? 'E' : 'W'}`,
        };
      }
    }
  }
}

// ---------------------------------------------------------------------------
// XMP / C2PA / AI Keyword Deep Scanner
// ---------------------------------------------------------------------------
function extractXmlTag(txt: string, tagName: string): string | undefined {
  const re = new RegExp(`<${tagName}[^>]*>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const m = txt.match(re);
  if (m?.[1]) {
    const inner = m[1].replace(/<[^>]+>/g, ' ');
    const cleaned = sanitizePrintable(inner, 200);
    if (cleaned) return cleaned;
  }
  const attrRe = new RegExp(`${tagName}\\s*=\\s*["']([^"']{1,200})["']`, 'i');
  const am = txt.match(attrRe);
  return am?.[1] ? sanitizePrintable(am[1], 200) : undefined;
}

function scanPayloadForensics(
  slice: Uint8Array,
  sourceLabel: string,
  ctx: InternalScanCtx,
  isC2paChunk = false,
): void {
  const sample = slice.length > 524288 ? slice.subarray(0, 524288) : slice;
  const txt = ASCII_DECODER.decode(sample);

  // Detect C2PA presence & metadata details
  const hasC2pa = isC2paChunk || /c2pa|content\s*credentials|urn:c2pa|jumb|c2pa\.actions/i.test(txt);
  if (hasC2pa) {
    ctx.c2pa.present = true;
    pushUnique(ctx.c2pa.sources, sourceLabel, 60);
    addUniqueTag(ctx.detectedTags, ctx.tagSeen, {
      category: 'c2pa',
      label: 'C2PA / Content Credentials',
      detail: sourceLabel,
    });

    // Extract claim_generator
    const genMatches = txt.matchAll(/claim_generator["']?\s*[:=]?\s*["']?([A-Za-z0-9._\s/-]{3,80})/gi);
    for (const m of genMatches) {
      const val = sanitizePrintable(m[1], 80).replace(/["',{}[\]]+$/g, '').trim();
      if (val && !/^info$/i.test(val)) pushUnique(ctx.c2pa.claimGenerators, val, 80);
    }

    // Extract readable name after softwareAgent / claim_generator_info
    const agentMatches = txt.matchAll(
      /(?:softwareAgent|claim_generator_info)[\s\S]{0,60}?(?:name["']?\s*[:=]?\s*["']?)([A-Za-z0-9._\s()/-]{3,70})/gi,
    );
    for (const m of agentMatches) {
      const val = sanitizePrintable(m[1], 70).replace(/["',{}[\]]+$/g, '').trim();
      if (val && !/^(type|version|icon|org)$/i.test(val)) {
        pushUnique(ctx.c2pa.softwareAgents, val, 70);
      }
    }

    // Extract C2PA actions
    const actionMatches = txt.matchAll(/c2pa\.([a-z_]{3,24})/gi);
    for (const m of actionMatches) {
      pushUnique(ctx.c2pa.actions, `c2pa.${m[1].toLowerCase()}`, 40);
    }
  }

  // Extract IPTC digitalSourceType codes
  const dsMatches = txt.matchAll(DIGITAL_SOURCE_CODE_RE);
  for (const m of dsMatches) {
    const code = m[1];
    if (code) {
      pushUnique(ctx.c2pa.digitalSourceTypes, code, 60);
      if (!ctx.xmp.digitalSourceType) ctx.xmp.digitalSourceType = code;
      if (DIGITAL_SOURCE_AI_RE.test(code)) {
        addUniqueTag(ctx.detectedTags, ctx.tagSeen, {
          category: 'ai',
          label: `IPTC AI DigitalSourceType (${code})`,
          detail: sourceLabel,
        });
      }
    }
  }

  // XMP specific structured fields
  if (/adobe\.com\/xap|<x:xmpmeta|<rdf:RDF/i.test(txt)) {
    if (!ctx.xmp.creatorTool) ctx.xmp.creatorTool = extractXmlTag(txt, 'xmp:CreatorTool');
    if (!ctx.xmp.createDate) ctx.xmp.createDate = extractXmlTag(txt, 'xmp:CreateDate');
    if (!ctx.xmp.modifyDate) ctx.xmp.modifyDate = extractXmlTag(txt, 'xmp:ModifyDate');
    if (!ctx.xmp.credit) ctx.xmp.credit = extractXmlTag(txt, 'photoshop:Credit');
    if (!ctx.xmp.description) ctx.xmp.description = extractXmlTag(txt, 'dc:description');
    if (!ctx.xmp.digitalSourceType) {
      ctx.xmp.digitalSourceType = extractXmlTag(txt, 'Iptc4xmpExt:DigitalSourceType');
    }
    const actionXml = txt.matchAll(/stEvt:action="([^"]{2,32})"/gi);
    for (const m of actionXml) {
      pushUnique(ctx.xmp.actions, m[1], 32);
    }
  }

  // Match known AI tools vs photo editors
  for (const kw of AI_TOOL_PATTERNS) {
    if (kw.pattern.test(txt)) {
      if (kw.isEditor) {
        pushUnique(ctx.editorTools, kw.label, 60);
      } else {
        pushUnique(ctx.detectedTools, kw.label, 60);
        addUniqueTag(ctx.detectedTags, ctx.tagSeen, {
          category: 'ai',
          label: kw.label,
          detail: sourceLabel,
        });
      }
    }
  }

  // Detect AI generation prompt syntax
  if (AI_PROMPT_KEYWORD_RE.test(txt)) {
    ctx.hasAiPrompt = true;
    addUniqueTag(ctx.detectedTags, ctx.tagSeen, {
      category: 'ai',
      label: 'AI Generation Prompt / Parameters',
      detail: sourceLabel,
    });
  }
}

// ---------------------------------------------------------------------------
// PNG Lossless Chunk Stripper + Inspector
// ---------------------------------------------------------------------------
const PNG_STRIP_CHUNKS = new Set([
  'tEXt',
  'zTXt',
  'iTXt',
  'eXIf',
  'caBX',
  'jumb',
  'c2pa',
  'tIME',
  'dSIG',
  'iDOT',
  'mkBF',
  'mkBS',
  'mkBT',
  'mkTS',
  'prVW',
  'oFFs',
  'vpAg',
  'pCAL',
  'sCAL',
  'sTER',
]);

function stripPng(bytes: Uint8Array): {
  clean: Uint8Array;
  removedChunks: string[];
  ctx: InternalScanCtx;
} {
  const kept: Uint8Array[] = [bytes.subarray(0, 8)];
  const removedChunks: string[] = [];
  const ctx = createScanCtx();

  let offset = 8;
  while (offset + 12 <= bytes.length) {
    const length = readUint32BE(bytes, offset);
    const chunkEnd = offset + 12 + length;
    if (chunkEnd > bytes.length) {
      kept.push(bytes.subarray(offset));
      break;
    }

    const type = ASCII_DECODER.decode(bytes.subarray(offset + 4, offset + 8));
    const data = bytes.subarray(offset + 8, offset + 8 + length);

    if (type === 'IHDR' && data.length >= 8) {
      ctx.width = readUint32BE(data, 0);
      ctx.height = readUint32BE(data, 4);
    }
    if (type === 'iCCP') {
      ctx.hasIccProfile = true;
    }

    if (PNG_STRIP_CHUNKS.has(type)) {
      removedChunks.push(type);
      const isC2pa = type === 'caBX' || type === 'jumb' || type === 'c2pa';

      if (isC2pa) {
        ctx.chunkDetails.push({
          name: `PNG ${type}`,
          sizeBytes: length,
          category: 'c2pa',
          summary: 'C2PA Content Credentials container',
        });
        addUniqueTag(ctx.detectedTags, ctx.tagSeen, {
          category: 'c2pa',
          label: 'C2PA Content Credentials',
          detail: `PNG ${type} (${length} B)`,
        });
      } else if (type === 'eXIf') {
        parseExifBuffer(data, ctx.exif);
        ctx.chunkDetails.push({
          name: 'PNG eXIf',
          sizeBytes: length,
          category: 'exif',
          summary: [ctx.exif.make, ctx.exif.model, ctx.exif.software].filter(Boolean).join(' ') || 'EXIF camera/software block',
        });
        addUniqueTag(ctx.detectedTags, ctx.tagSeen, {
          category: 'exif',
          label: 'EXIF Metadata',
          detail: `PNG eXIf (${length} B)`,
        });
      } else if (type === 'iTXt' || type === 'tEXt' || type === 'zTXt') {
        const nullIdx = data.indexOf(0);
        const keyword =
          nullIdx > 0 && nullIdx < 80
            ? UTF8_DECODER.decode(data.subarray(0, nullIdx))
            : type;
        let extractedValue = '';
        if (type === 'tEXt' && nullIdx > 0 && nullIdx + 1 < data.length) {
          extractedValue = sanitizePrintable(
            UTF8_DECODER.decode(data.subarray(nullIdx + 1, Math.min(data.length, nullIdx + 420))),
            320,
          );
        } else if (type === 'iTXt' && nullIdx > 0 && nullIdx + 5 < data.length) {
          // Skip compressionFlag (1) + compressionMethod (1) + languageTag\0 + translatedKeyword\0
          const compFlag = data[nullIdx + 1];
          let p = nullIdx + 3;
          const langEnd = data.indexOf(0, p);
          if (langEnd >= 0) p = langEnd + 1;
          const transEnd = data.indexOf(0, p);
          if (transEnd >= 0) p = transEnd + 1;
          if (compFlag === 0 && p < data.length) {
            extractedValue = sanitizePrintable(
              UTF8_DECODER.decode(data.subarray(p, Math.min(data.length, p + 420))),
              320,
            );
          } else {
            extractedValue = '(compressed text)';
          }
        } else if (type === 'zTXt') {
          extractedValue = '(compressed text)';
        }

        const isAiKw = /parameters|prompt|workflow|negative|comfy|generation|a1111/i.test(
          `${keyword} ${extractedValue}`,
        );
        if (isAiKw) ctx.hasAiPrompt = true;

        if (/xmp/i.test(keyword)) {
          ctx.chunkDetails.push({
            name: `PNG ${type}`,
            sizeBytes: length,
            category: 'xmp',
            summary: keyword,
          });
          addUniqueTag(ctx.detectedTags, ctx.tagSeen, {
            category: 'xmp',
            label: 'XMP Metadata',
            detail: keyword,
          });
        } else {
          ctx.chunkDetails.push({
            name: `PNG ${type} (${keyword})`,
            sizeBytes: length,
            category: isAiKw ? 'ai' : 'text',
            summary: extractedValue ? extractedValue.slice(0, 80) : keyword,
          });
          if (extractedValue) {
            ctx.textEntries.push({
              source: `PNG ${type}`,
              keyword,
              value: extractedValue,
              isAiRelated: isAiKw,
            });
          }
          addUniqueTag(ctx.detectedTags, ctx.tagSeen, {
            category: isAiKw ? 'ai' : 'text',
            label: isAiKw ? `AI Prompt (${keyword})` : `PNG ${keyword}`,
            detail: `${length} B`,
          });
        }
      } else {
        ctx.chunkDetails.push({
          name: `PNG ${type}`,
          sizeBytes: length,
          category: 'other',
          summary: type === 'tIME' ? 'Last modification timestamp' : 'Extra metadata chunk',
        });
      }

      scanPayloadForensics(data, `PNG ${type}`, ctx, isC2pa);
    } else {
      kept.push(bytes.subarray(offset, chunkEnd));
    }

    offset = chunkEnd;
    if (type === 'IEND') {
      if (offset < bytes.length) {
        const tailLen = bytes.length - offset;
        const tail = bytes.subarray(offset);
        ctx.hasTrailingData = true;
        ctx.trailingBytes = tailLen;
        removedChunks.push(`TRAILING(${tailLen}B)`);
        ctx.chunkDetails.push({
          name: 'Trailing Data',
          sizeBytes: tailLen,
          category: 'trailing',
          summary: 'Hidden bytes after PNG IEND marker',
        });
        addUniqueTag(ctx.detectedTags, ctx.tagSeen, {
          category: 'c2pa',
          label: 'Hidden Trailing Data',
          detail: `After PNG IEND (${tailLen} B)`,
        });
        scanPayloadForensics(tail, 'PNG Trailing Data', ctx, false);
        const tailPreview = sanitizePrintable(
          ASCII_DECODER.decode(tail.subarray(0, Math.min(200, tail.length))),
          160,
        );
        if (tailPreview.length >= 6 && /[A-Za-z]{4,}/.test(tailPreview)) {
          ctx.textEntries.push({
            source: 'PNG Trailing',
            keyword: 'Hidden Tail',
            value: tailPreview,
            isAiRelated: /c2pa|ai|gemini|openai|prompt|midjourney/i.test(tailPreview),
          });
        }
      }
      break;
    }
  }

  return {
    clean: concatChunks(kept),
    removedChunks,
    ctx,
  };
}

// ---------------------------------------------------------------------------
// JPEG Lossless Segment Stripper + Inspector
// ---------------------------------------------------------------------------
function stripJpeg(bytes: Uint8Array): {
  clean: Uint8Array;
  removedChunks: string[];
  ctx: InternalScanCtx;
} {
  const kept: Uint8Array[] = [bytes.subarray(0, 2)];
  const removedChunks: string[] = [];
  const ctx = createScanCtx();

  let offset = 2;
  let colorComponents = 3;

  while (offset + 1 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      kept.push(bytes.subarray(offset));
      break;
    }
    while (offset < bytes.length && bytes[offset] === 0xff) {
      offset++;
    }
    if (offset >= bytes.length) break;

    const marker = bytes[offset];
    offset++;

    if (marker === 0xda) {
      kept.push(new Uint8Array([0xff, 0xda]));
      let scanEnd = bytes.length;
      if (offset + 2 <= bytes.length) {
        const sosHeaderLen = (bytes[offset] << 8) | bytes[offset + 1];
        let pos = offset + Math.max(2, sosHeaderLen);
        while (pos + 1 < bytes.length) {
          if (bytes[pos] === 0xff) {
            const next = bytes[pos + 1];
            if (next === 0x00 || (next >= 0xd0 && next <= 0xd7) || next === 0xff) {
              pos += next === 0xff ? 1 : 2;
              continue;
            }
            if (next === 0xd9) {
              scanEnd = pos + 2;
              break;
            }
            pos += 2;
            continue;
          }
          pos++;
        }
      }
      kept.push(bytes.subarray(offset, scanEnd));
      if (scanEnd < bytes.length) {
        const tailLen = bytes.length - scanEnd;
        const tail = bytes.subarray(scanEnd);
        ctx.hasTrailingData = true;
        ctx.trailingBytes = tailLen;
        removedChunks.push(`TRAILING(${tailLen}B)`);
        ctx.chunkDetails.push({
          name: 'Trailing Data',
          sizeBytes: tailLen,
          category: 'trailing',
          summary: 'Hidden bytes after JPEG EOI marker',
        });
        addUniqueTag(ctx.detectedTags, ctx.tagSeen, {
          category: 'c2pa',
          label: 'Hidden Trailing Data',
          detail: `After JPEG EOI (${tailLen} B)`,
        });
        scanPayloadForensics(tail, 'JPEG Trailing Data', ctx, false);
      }
      break;
    }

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

    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      if (payload.length >= 6) {
        ctx.height = (payload[1] << 8) | payload[2];
        ctx.width = (payload[3] << 8) | payload[4];
        colorComponents = payload[5];
      }
    }

    let shouldStrip = false;
    let isC2pa = false;
    let chunkName = `0xFF${marker.toString(16).toUpperCase()}`;
    let chunkCat: ChunkDetail['category'] = 'other';
    let chunkSummary = '';

    if (marker === 0xe1) {
      shouldStrip = true;
      const headTxt = ASCII_DECODER.decode(payload.subarray(0, Math.min(32, payload.length)));
      if (headTxt.startsWith('Exif')) {
        chunkName = 'APP1(EXIF)';
        chunkCat = 'exif';
        parseExifBuffer(payload, ctx.exif);
        chunkSummary =
          [ctx.exif.make, ctx.exif.model, ctx.exif.software].filter(Boolean).join(' ') ||
          'Camera & device metadata';
        addUniqueTag(ctx.detectedTags, ctx.tagSeen, {
          category: 'exif',
          label: 'EXIF Metadata',
          detail: `APP1 (${segLen} B)`,
        });
      } else if (headTxt.includes('adobe.com/xap')) {
        chunkName = 'APP1(XMP)';
        chunkCat = 'xmp';
        chunkSummary = 'XMP / Editing history XML';
        addUniqueTag(ctx.detectedTags, ctx.tagSeen, {
          category: 'xmp',
          label: 'XMP Metadata',
          detail: `APP1 (${segLen} B)`,
        });
      } else {
        chunkName = 'APP1';
        chunkCat = 'text';
        chunkSummary = 'Extended application data';
        addUniqueTag(ctx.detectedTags, ctx.tagSeen, {
          category: 'text',
          label: 'APP1 Metadata',
          detail: `${segLen} B`,
        });
      }
    } else if (marker === 0xeb) {
      shouldStrip = true;
      isC2pa = true;
      chunkName = 'APP11(C2PA/JUMBF)';
      chunkCat = 'c2pa';
      chunkSummary = 'C2PA Content Credentials box';
      addUniqueTag(ctx.detectedTags, ctx.tagSeen, {
        category: 'c2pa',
        label: 'C2PA Content Credentials',
        detail: `JPEG APP11 (${segLen} B)`,
      });
    } else if (marker === 0xec) {
      shouldStrip = true;
      chunkName = 'APP12(Ducky)';
      chunkCat = 'iptc';
      chunkSummary = 'Picture info / quality tag';
      addUniqueTag(ctx.detectedTags, ctx.tagSeen, {
        category: 'iptc',
        label: 'Picture Info (APP12)',
        detail: `${segLen} B`,
      });
    } else if (marker === 0xed) {
      shouldStrip = true;
      chunkName = 'APP13(IPTC)';
      chunkCat = 'iptc';
      chunkSummary = 'IPTC / Photoshop metadata';
      addUniqueTag(ctx.detectedTags, ctx.tagSeen, {
        category: 'iptc',
        label: 'IPTC / Photoshop Metadata',
        detail: `APP13 (${segLen} B)`,
      });
    } else if (marker === 0xee) {
      if (colorComponents < 4) {
        shouldStrip = true;
        chunkName = 'APP14(Adobe)';
        chunkCat = 'other';
        chunkSummary = 'Adobe color transform header';
      }
    } else if (marker === 0xe2) {
      const headTxt = ASCII_DECODER.decode(payload.subarray(0, Math.min(20, payload.length)));
      const hasIcc = headTxt.startsWith('ICC_PROFILE');
      const hasDanger = /c2pa|jumb|xmp|exif/i.test(
        ASCII_DECODER.decode(payload.subarray(0, Math.min(4096, payload.length))),
      );
      if (hasIcc && !hasDanger) {
        ctx.hasIccProfile = true;
      } else {
        shouldStrip = true;
        isC2pa = hasDanger;
        chunkName = 'APP2';
        chunkCat = hasDanger ? 'c2pa' : 'exif';
        chunkSummary = hasDanger ? 'Embedded C2PA / XMP inside APP2' : 'APP2 extension data';
        addUniqueTag(ctx.detectedTags, ctx.tagSeen, {
          category: hasDanger ? 'c2pa' : 'exif',
          label: hasDanger ? 'Embedded C2PA/XMP (APP2)' : 'APP2 Extension Data',
          detail: `${segLen} B`,
        });
      }
    } else if (marker >= 0xe3 && marker <= 0xea) {
      shouldStrip = true;
      chunkName = `APP${marker - 0xe0}`;
      chunkSummary = 'Vendor / application extension';
    } else if (marker === 0xef) {
      shouldStrip = true;
      chunkName = 'APP15';
      chunkSummary = 'Application extension';
    } else if (marker === 0xfe) {
      shouldStrip = true;
      chunkName = 'COM';
      chunkCat = 'text';
      const commentTxt = sanitizePrintable(
        UTF8_DECODER.decode(payload.subarray(0, Math.min(payload.length, 320))),
        280,
      );
      const isAi = AI_PROMPT_KEYWORD_RE.test(commentTxt);
      if (isAi) ctx.hasAiPrompt = true;
      chunkSummary = commentTxt ? commentTxt.slice(0, 80) : 'JPEG comment';
      if (commentTxt) {
        ctx.textEntries.push({
          source: 'JPEG COM',
          keyword: 'Comment',
          value: commentTxt,
          isAiRelated: isAi,
        });
      }
      addUniqueTag(ctx.detectedTags, ctx.tagSeen, {
        category: isAi ? 'ai' : 'text',
        label: 'JPEG Comment',
        detail: `${segLen} B`,
      });
    }

    if (shouldStrip) {
      removedChunks.push(chunkName);
      ctx.chunkDetails.push({
        name: chunkName,
        sizeBytes: segLen,
        category: chunkCat,
        summary: chunkSummary,
      });
      scanPayloadForensics(payload, chunkName, ctx, isC2pa);
    } else {
      kept.push(new Uint8Array([0xff, marker]));
      kept.push(bytes.subarray(offset, segEnd));
    }

    offset = segEnd;
  }

  return {
    clean: concatChunks(kept),
    removedChunks,
    ctx,
  };
}

// ---------------------------------------------------------------------------
// WebP Lossless RIFF Chunk Stripper + Inspector
// ---------------------------------------------------------------------------
const WEBP_STRIP_FOURCCS = new Set(['EXIF', 'XMP ', 'C2PA', 'caBX', 'JUMB', 'jumb', 'c2pa']);

function stripWebp(bytes: Uint8Array): {
  clean: Uint8Array;
  removedChunks: string[];
  ctx: InternalScanCtx;
} {
  const keptBody: Uint8Array[] = [];
  const removedChunks: string[] = [];
  const ctx = createScanCtx();

  let offset = 12;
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

    if (fourCC === 'VP8X' && chunkSize >= 10) {
      ctx.width = 1 + (payload[4] | (payload[5] << 8) | (payload[6] << 16));
      ctx.height = 1 + (payload[7] | (payload[8] << 8) | (payload[9] << 16));
    } else if (fourCC === 'VP8 ' && chunkSize >= 10 && !ctx.width) {
      ctx.width = (payload[6] | (payload[7] << 8)) & 0x3fff;
      ctx.height = (payload[8] | (payload[9] << 8)) & 0x3fff;
    } else if (fourCC === 'VP8L' && chunkSize >= 5 && !ctx.width) {
      const b0 = payload[1];
      const b1 = payload[2];
      const b2 = payload[3];
      const b3 = payload[4];
      ctx.width = 1 + (((b1 & 0x3f) << 8) | b0);
      ctx.height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
    }

    if (WEBP_STRIP_FOURCCS.has(fourCC)) {
      const name = fourCC.trim();
      const isC2pa = /c2pa|cabx|jumb/i.test(fourCC);
      removedChunks.push(name);
      if (isC2pa) {
        ctx.chunkDetails.push({
          name: `WebP ${name}`,
          sizeBytes: chunkSize,
          category: 'c2pa',
          summary: 'C2PA Content Credentials container',
        });
        addUniqueTag(ctx.detectedTags, ctx.tagSeen, {
          category: 'c2pa',
          label: 'C2PA Content Credentials',
          detail: `WebP ${name} (${chunkSize} B)`,
        });
      } else if (fourCC === 'EXIF') {
        parseExifBuffer(payload, ctx.exif);
        ctx.chunkDetails.push({
          name: 'WebP EXIF',
          sizeBytes: chunkSize,
          category: 'exif',
          summary:
            [ctx.exif.make, ctx.exif.model, ctx.exif.software].filter(Boolean).join(' ') ||
            'EXIF camera/device metadata',
        });
        addUniqueTag(ctx.detectedTags, ctx.tagSeen, {
          category: 'exif',
          label: 'EXIF Metadata',
          detail: `WebP EXIF (${chunkSize} B)`,
        });
      } else if (fourCC === 'XMP ') {
        ctx.chunkDetails.push({
          name: 'WebP XMP',
          sizeBytes: chunkSize,
          category: 'xmp',
          summary: 'XMP / Editing history XML',
        });
        addUniqueTag(ctx.detectedTags, ctx.tagSeen, {
          category: 'xmp',
          label: 'XMP Metadata',
          detail: `WebP XMP (${chunkSize} B)`,
        });
      }
      scanPayloadForensics(payload, `WebP ${name}`, ctx, isC2pa);
    } else if (fourCC === 'ICCP') {
      const hasDanger = /c2pa|jumb|xmp|exif|trainedalgorithmic/i.test(
        ASCII_DECODER.decode(payload.subarray(0, Math.min(4096, payload.length))),
      );
      if (hasDanger) {
        removedChunks.push('ICCP(suspicious)');
        ctx.chunkDetails.push({
          name: 'WebP ICCP',
          sizeBytes: chunkSize,
          category: 'c2pa',
          summary: 'Embedded C2PA / XMP inside ICCP',
        });
        addUniqueTag(ctx.detectedTags, ctx.tagSeen, {
          category: 'c2pa',
          label: 'Embedded C2PA/XMP (ICCP)',
          detail: `WebP ICCP (${chunkSize} B)`,
        });
        scanPayloadForensics(payload, 'WebP ICCP', ctx, true);
      } else {
        ctx.hasIccProfile = true;
        keptBody.push(bytes.subarray(offset, Math.min(chunkEnd, bytes.length)));
      }
    } else if (fourCC === 'VP8X' && chunkSize >= 10) {
      const copy = new Uint8Array(bytes.subarray(offset, Math.min(chunkEnd, bytes.length)));
      copy[8] = copy[8] & ~(0x08 | 0x04);
      keptBody.push(copy);
    } else {
      keptBody.push(bytes.subarray(offset, Math.min(chunkEnd, bytes.length)));
    }

    offset = chunkEnd;
  }

  const declaredRiffEnd = Math.min(bytes.length, 8 + readUint32LE(bytes, 4));
  if (declaredRiffEnd < bytes.length) {
    const tailLen = bytes.length - declaredRiffEnd;
    ctx.hasTrailingData = true;
    ctx.trailingBytes = tailLen;
    removedChunks.push(`TRAILING(${tailLen}B)`);
    ctx.chunkDetails.push({
      name: 'Trailing Data',
      sizeBytes: tailLen,
      category: 'trailing',
      summary: 'Hidden bytes after WebP RIFF end',
    });
    addUniqueTag(ctx.detectedTags, ctx.tagSeen, {
      category: 'c2pa',
      label: 'Hidden Trailing Data',
      detail: `After WebP RIFF (${tailLen} B)`,
    });
    scanPayloadForensics(bytes.subarray(declaredRiffEnd), 'WebP Trailing Data', ctx, false);
  }

  const header = new Uint8Array(12);
  header.set([0x52, 0x49, 0x46, 0x46], 0);
  header.set([0x57, 0x45, 0x42, 0x50], 8);
  let bodyLen = 0;
  for (const part of keptBody) bodyLen += part.length;
  writeUint32LE(header, 4, 4 + bodyLen);

  return {
    clean: concatChunks([header, ...keptBody]),
    removedChunks,
    ctx,
  };
}

// ---------------------------------------------------------------------------
// Verdict & Human-Readable Forensic Report Builder
// ---------------------------------------------------------------------------
function buildForensicReport(ctx: InternalScanCtx, fileName?: string): ForensicReport {
  let filenameHint: string | undefined;
  if (fileName) {
    const base = fileName.replace(/\.[^.]+$/, '');
    const hit = FILENAME_AI_PATTERNS.find((p) => p.re.test(base));
    if (hit) filenameHint = hit.label;
  }

  const hasAiDigitalSource =
    ctx.c2pa.digitalSourceTypes.some((c) => DIGITAL_SOURCE_AI_RE.test(c)) ||
    Boolean(ctx.xmp.digitalSourceType && DIGITAL_SOURCE_AI_RE.test(ctx.xmp.digitalSourceType));

  const hasAiClaimGen = ctx.c2pa.claimGenerators.some((g) =>
    /gemini|imagen|openai|chatgpt|dall|midjourney|firefly|stability|comfy|ideogram|leonardo|recraft|flux|grok|meta\s*ai|designer|bing/i.test(
      g,
    ),
  );

  const hasCameraInfo = Boolean(
    ctx.exif.make ||
      ctx.exif.model ||
      (ctx.exif.exposureTime && ctx.exif.fNumber) ||
      (ctx.exif.iso && ctx.exif.focalLength),
  );
  const hasGps = Boolean(ctx.exif.gps);
  const hasEditorInfo = ctx.editorTools.length > 0;

  // Build transparent, factual reasons list
  const reasons: ForensicReason[] = [];
  if (ctx.detectedTools.length > 0) {
    reasons.push({
      level: 'ai',
      bn: `ছবির ভেতরে সরাসরি AI টুলের নাম পাওয়া গেছে: ${ctx.detectedTools.join(', ')}`,
      en: `Explicit AI tool signature found: ${ctx.detectedTools.join(', ')}`,
    });
  }
  if (hasAiDigitalSource) {
    const code =
      ctx.c2pa.digitalSourceTypes.find((c) => DIGITAL_SOURCE_AI_RE.test(c)) ||
      ctx.xmp.digitalSourceType ||
      'trainedAlgorithmicMedia';
    reasons.push({
      level: 'ai',
      bn: `IPTC / C2PA ট্যাগে এটি AI/সিনথেটিক মিডিয়া হিসেবে চিহ্নিত (${code})`,
      en: `Marked as AI/synthetic media in IPTC/C2PA (${code})`,
    });
  }
  if (ctx.hasAiPrompt) {
    reasons.push({
      level: 'ai',
      bn: 'ছবির ভেতরে লুকানো AI প্রম্পট বা জেনারেশন প্যারামিটার (steps/workflow/prompt) পাওয়া গেছে',
      en: 'Hidden AI prompt or generation parameters found inside file',
    });
  }
  if (hasAiClaimGen && ctx.detectedTools.length === 0) {
    reasons.push({
      level: 'ai',
      bn: `C2PA claim_generator-এ AI সার্ভিসের প্রমাণ মিলেছে (${ctx.c2pa.claimGenerators.join(', ')})`,
      en: `AI service found in C2PA claim_generator (${ctx.c2pa.claimGenerators.join(', ')})`,
    });
  }
  if (ctx.c2pa.present && !hasAiDigitalSource && !hasAiClaimGen && ctx.detectedTools.length === 0) {
    reasons.push({
      level: 'warn',
      bn: 'ছবিতে C2PA Content Credentials বক্স আছে (AI বা এডিট করা ছবিতে সাধারণত থাকে)',
      en: 'Contains C2PA Content Credentials metadata container',
    });
  }
  if (filenameHint) {
    reasons.push({
      level: ctx.detectedTools.length > 0 ? 'ai' : 'warn',
      bn: `ফাইলের নাম দেখে এটি AI জেনারেট করা মনে হচ্ছে (${filenameHint})`,
      en: `Filename matches common AI generator pattern (${filenameHint})`,
    });
  }
  if (ctx.hasTrailingData) {
    reasons.push({
      level: 'warn',
      bn: `ছবির শেষে ${ctx.trailingBytes} বাইট লুকানো ট্রেইলিং ডেটা পাওয়া গেছে`,
      en: `Found ${ctx.trailingBytes} bytes of hidden trailing data past image end`,
    });
  }
  if (hasGps && ctx.exif.gps) {
    reasons.push({
      level: 'warn',
      bn: `ছবিতে গোপন GPS লোকেশন ছিল (${ctx.exif.gps.formatted}) — ক্লিন করে মুছে ফেলা হয়েছে`,
      en: `Hidden GPS coordinates found (${ctx.exif.gps.formatted}) — removed`,
    });
  }
  if (hasEditorInfo) {
    reasons.push({
      level: 'info',
      bn: `এডিটিং সফটওয়্যার চিহ্ন পাওয়া গেছে: ${ctx.editorTools.join(', ')}`,
      en: `Editing software detected: ${ctx.editorTools.join(', ')}`,
    });
  }
  if (hasCameraInfo) {
    const camLabel = [ctx.exif.make, ctx.exif.model].filter(Boolean).join(' ') || 'Camera/Phone';
    reasons.push({
      level: 'camera',
      bn: `আসল ক্যামেরা/ফোনের EXIF তথ্য পাওয়া গেছে (${camLabel})`,
      en: `Real camera/phone EXIF metadata found (${camLabel})`,
    });
  }

  let verdict: AiVerdictKind;
  if (ctx.detectedTools.length > 0 || hasAiDigitalSource || ctx.hasAiPrompt || hasAiClaimGen) {
    verdict = 'confirmed_ai';
  } else if (ctx.c2pa.present || filenameHint || ctx.hasTrailingData) {
    verdict = 'possible_ai';
  } else if (hasCameraInfo) {
    verdict = 'likely_camera';
  } else {
    verdict = 'no_markers';
    reasons.push({
      level: 'info',
      bn: 'ফাইলের হেডারে কোনো AI ট্যাগ, C2PA, প্রম্পট বা ক্যামেরা তথ্য পাওয়া যায়নি।',
      en: 'No AI tags, C2PA, prompts, or camera metadata were found in this file header.',
    });
  }

  const allTools = Array.from(new Set([...ctx.detectedTools, ...ctx.editorTools]));
  const totalHiddenItems =
    ctx.chunkDetails.length +
    ctx.textEntries.length +
    (hasGps ? 1 : 0) +
    (filenameHint ? 1 : 0);

  return {
    verdict,
    detectedTools: allTools,
    reasons,
    filenameHint,
    hasIccProfile: ctx.hasIccProfile,
    hasTrailingData: ctx.hasTrailingData,
    trailingBytes: ctx.trailingBytes,
    width: ctx.width,
    height: ctx.height,
    exif: ctx.exif,
    xmp: ctx.xmp,
    c2pa: ctx.c2pa,
    textEntries: ctx.textEntries,
    chunkDetails: ctx.chunkDetails,
    totalHiddenItems,
    hasCameraInfo,
    hasGps,
    hasEditorInfo,
  };
}

/**
 * Inspects and losslessly strips all AI/C2PA/EXIF/XMP/IPTC/text metadata
 * from a PNG, JPEG, or WebP File or ArrayBuffer directly in the browser.
 */
export async function stripAiMetadataLossless(input: File | ArrayBuffer): Promise<StripResult> {
  const fileName = input instanceof File ? input.name : undefined;
  const rawBuffer = input instanceof File ? await input.arrayBuffer() : input;
  const bytes = new Uint8Array(rawBuffer);
  const format = detectImageFormat(bytes);

  if (format === 'unknown') {
    throw new Error('Only PNG, JPEG, and WebP images are supported');
  }

  const { clean, removedChunks, ctx } =
    format === 'png'
      ? stripPng(bytes)
      : format === 'jpeg'
        ? stripJpeg(bytes)
        : stripWebp(bytes);

  const report = buildForensicReport(ctx, fileName);
  const mimeType =
    format === 'png' ? 'image/png' : format === 'jpeg' ? 'image/jpeg' : 'image/webp';
  const extension = format === 'jpeg' ? 'jpg' : format;
  const hasAiMarkers = report.verdict === 'confirmed_ai' || report.verdict === 'possible_ai';

  const safeCopy = new Uint8Array(clean.byteLength);
  safeCopy.set(clean);
  const cleanBlob = new Blob([safeCopy], { type: mimeType });

  const verifyPass =
    format === 'png'
      ? stripPng(clean)
      : format === 'jpeg'
        ? stripJpeg(clean)
        : stripWebp(clean);
  const remainingChunks = verifyPass.removedChunks.length;

  return {
    format,
    mode: 'lossless',
    mimeType,
    extension,
    originalBytes: bytes.byteLength,
    cleanBytes: clean.byteLength,
    removedBytes: Math.max(0, bytes.byteLength - clean.byteLength),
    removedChunks,
    detectedTags: ctx.detectedTags,
    hasAiMarkers,
    verifiedClean: remainingChunks === 0,
    remainingChunks,
    cleanBuffer: clean,
    cleanBlob,
    report,
  };
}

/**
 * Deep clean mode: scans & builds full forensic report first, then decodes onto an
 * offscreen canvas and re-encodes fresh pixels with zero container history.
 */
export async function stripAiMetadataDeep(file: File): Promise<StripResult> {
  const initial = await stripAiMetadataLossless(file);
  const bitmap = await new Promise<HTMLImageElement>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to decode image for deep clean'));
    };
    img.src = url;
  });

  const canvas = document.createElement('canvas');
  canvas.width = bitmap.naturalWidth || bitmap.width;
  canvas.height = bitmap.naturalHeight || bitmap.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return initial;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0);

  const mimeType = initial.mimeType;
  const quality = initial.format === 'png' ? undefined : 0.96;
  const reencodedBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Re-encode failed'))),
      mimeType,
      quality,
    );
  });

  const reBytes = new Uint8Array(await reencodedBlob.arrayBuffer());
  const verify =
    initial.format === 'png'
      ? stripPng(reBytes)
      : initial.format === 'jpeg'
        ? stripJpeg(reBytes)
        : stripWebp(reBytes);
  const finalBytes = verify.removedChunks.length > 0 ? verify.clean : reBytes;
  const safeCopy = new Uint8Array(finalBytes.byteLength);
  safeCopy.set(finalBytes);
  const finalBlob = new Blob([safeCopy], { type: mimeType });

  const postCheck =
    initial.format === 'png'
      ? stripPng(finalBytes)
      : initial.format === 'jpeg'
        ? stripJpeg(finalBytes)
        : stripWebp(finalBytes);

  return {
    ...initial,
    mode: 'deep',
    cleanBytes: finalBytes.byteLength,
    removedBytes: Math.max(0, initial.originalBytes - finalBytes.byteLength),
    removedChunks: Array.from(new Set([...initial.removedChunks, 'FRESH_PIXELS'])),
    verifiedClean: postCheck.removedChunks.length === 0,
    remainingChunks: postCheck.removedChunks.length,
    cleanBuffer: finalBytes,
    cleanBlob: finalBlob,
    report: {
      ...initial.report,
      width: initial.report.width || canvas.width,
      height: initial.report.height || canvas.height,
    },
  };
}

/** Strips AI generator hints from downloaded filenames. */
export function sanitizeCleanFilename(originalName: string | undefined, ext: string): string {
  const base = (originalName || '').replace(/\.[^.]+$/, '');
  const looksAiNamed =
    /gemini|imagen|chatgpt|openai|dall-?e|midjourney|firefly|comfyui|stable.?diffusion|sdxl|file_[0-9a-f]{12,}/i.test(
      base,
    );
  if (!base || looksAiNamed) {
    const stamp = Date.now().toString(36).slice(-5).toUpperCase();
    return `SheVeils-Clean-${stamp}.${ext}`;
  }
  const safe = base.replace(/[^\w\-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'photo';
  return `${safe}-clean.${ext}`;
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
