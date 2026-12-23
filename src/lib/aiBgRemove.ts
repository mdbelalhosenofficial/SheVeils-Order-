/**
 * Real Neural Subject-Segmentation Background Removal Engine.
 * Powered by BRIA RMBG-1.4 (quantized ONNX q8, ~44MB) running 100% locally in the browser
 * via @huggingface/transformers on rock-solid single-threaded SIMD WebAssembly.
 *
 * Intentionally avoids WebGPU because ONNX Runtime WebGPU throws device-lost /
 * GPUBuffer.mapAsync errors (wgpu::MapAsyncStatus: 4) on many Android & Chrome GPUs.
 * Standard SIMD WASM is only ~2.7MB compressed over CDN, cached permanently by the browser,
 * and produces deterministic, crash-free studio-grade cutouts on every device.
 */

export type AiBgStage =
  | 'downloading'
  | 'initializing'
  | 'analyzing'
  | 'refining'
  | 'done';

export interface AiBgProgress {
  stage: AiBgStage;
  /** 0..100 */
  progress: number;
  statusBn: string;
  statusEn: string;
}

export interface AiBgMaskResult {
  maskDataUrl: string;
  width: number;
  height: number;
  device: 'wasm';
}

interface LoadedEngine {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  model: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  processor: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  RawImage: any;
  device: 'wasm';
}

const MODEL_ID = 'briaai/RMBG-1.4';
let cachedEngine: LoadedEngine | null = null;
let loadingPromise: Promise<LoadedEngine> | null = null;

export function isAiBgModelReady(): boolean {
  return cachedEngine !== null;
}

async function loadWasmEngine(
  variant: 'standard' | 'asyncify',
  onProgress?: (p: AiBgProgress) => void,
): Promise<LoadedEngine> {
  onProgress?.({
    stage: 'initializing',
    progress: 5,
    statusBn: 'AI ইঞ্জিন প্রস্তুত হচ্ছে...',
    statusEn: 'Preparing AI engine...',
  });

  const transformers = await import('@huggingface/transformers');
  const { AutoModel, AutoProcessor, RawImage, env } = transformers;

  // Never fetch from app's own /models path; cache downloaded model weights in Browser Cache API
  env.allowLocalModels = false;
  env.useBrowserCache = true;

  // Force crash-free single-threaded SIMD WASM (no COOP/COEP SharedArrayBuffer needed,
  // no WebGPU GPUBuffer.mapAsync device-lost crashes, and no 26MB bundled WASM in APK).
  if (env.backends?.onnx?.wasm) {
    env.backends.onnx.wasm.numThreads = 1;
    env.backends.onnx.wasm.proxy = false;
    const ortVer = (env.backends.onnx as { versions?: { web?: string } }).versions?.web;
    if (ortVer) {
      const prefix = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ortVer}/dist/`;
      const suffix = variant === 'asyncify' ? '.asyncify' : '';
      env.backends.onnx.wasm.wasmPaths = {
        mjs: `${prefix}ort-wasm-simd-threaded${suffix}.mjs`,
        wasm: `${prefix}ort-wasm-simd-threaded${suffix}.wasm`,
      };
    }
  }

  const fileProgress = new Map<string, { loaded: number; total: number }>();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const handleModelProgress = (info: any) => {
    if (!info) return;
    if (info.status === 'progress' && info.file) {
      fileProgress.set(String(info.file), {
        loaded: Number(info.loaded) || 0,
        total: Math.max(1, Number(info.total) || 1),
      });
      let sumLoaded = 0;
      let sumTotal = 0;
      for (const v of fileProgress.values()) {
        sumLoaded += v.loaded;
        sumTotal += v.total;
      }
      const pct = sumTotal > 0 ? Math.min(99, Math.round((sumLoaded / sumTotal) * 100)) : 10;
      onProgress?.({
        stage: 'downloading',
        progress: Math.max(6, Math.round(pct * 0.84)),
        statusBn: `AI মডেল ডাউনলোড হচ্ছে (${pct}%)...`,
        statusEn: `Downloading AI model (${pct}%)...`,
      });
    } else if (info.status === 'initiate') {
      onProgress?.({
        stage: 'downloading',
        progress: 6,
        statusBn: 'AI মডেল যুক্ত হচ্ছে...',
        statusEn: 'Connecting AI model...',
      });
    }
  };

  // Exact official preprocessor_config.json for briaai/RMBG-1.4
  const processor = await AutoProcessor.from_pretrained(MODEL_ID, {
    config: {
      do_normalize: true,
      do_pad: false,
      do_rescale: true,
      do_resize: true,
      image_mean: [0.5, 0.5, 0.5],
      image_std: [1, 1, 1],
      resample: 2,
      rescale_factor: 0.00392156862745098,
      size: { width: 1024, height: 1024 },
    },
  });

  const model = await AutoModel.from_pretrained(MODEL_ID, {
    config: { model_type: 'custom' } as unknown as Parameters<typeof AutoModel.from_pretrained>[1] extends { config?: infer C } ? C : never,
    device: 'wasm',
    dtype: 'q8',
    progress_callback: handleModelProgress,
  });

  return { model, processor, RawImage, device: 'wasm' };
}

async function getEngine(onProgress?: (p: AiBgProgress) => void): Promise<LoadedEngine> {
  if (cachedEngine) return cachedEngine;
  if (loadingPromise) return loadingPromise;

  loadingPromise = (async () => {
    try {
      const engine = await loadWasmEngine('standard', onProgress);
      cachedEngine = engine;
      return engine;
    } catch (err) {
      console.warn('[aiBgRemove] Standard SIMD WASM failed, retrying asyncify WASM...', err);
      const engine = await loadWasmEngine('asyncify', onProgress);
      cachedEngine = engine;
      return engine;
    }
  })();

  try {
    return await loadingPromise;
  } finally {
    loadingPromise = null;
  }
}

async function loadSourceCanvas(
  src: string,
  maxEdge = 1280,
): Promise<{
  canvas: HTMLCanvasElement;
  origW: number;
  origH: number;
  outW: number;
  outH: number;
}> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Could not read image for AI analysis'));
    img.src = src;
  });

  const origW = img.naturalWidth || img.width || 1024;
  const origH = img.naturalHeight || img.height || 1024;
  const scale = Math.min(1, maxEdge / Math.max(origW, origH));
  const outW = Math.max(64, Math.round(origW * scale));
  const outH = Math.max(64, Math.round(origH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, outW, outH);

  return { canvas, origW, origH, outW, outH };
}

/**
 * Runs real RMBG-1.4 neural segmentation on the provided image source using
 * crash-free single-threaded SIMD WASM and returns a high-resolution grayscale
 * alpha matte (white = main subject, black = background).
 */
export async function runAiSubjectSegmentation(
  src: string,
  onProgress?: (p: AiBgProgress) => void,
): Promise<AiBgMaskResult> {
  const { canvas: srcCanvas, outW, outH } = await loadSourceCanvas(src, 1280);
  const engine = await getEngine(onProgress);

  onProgress?.({
    stage: 'analyzing',
    progress: 86,
    statusBn: 'ছবি বিশ্লেষণ করে মূল অংশ শনাক্ত হচ্ছে...',
    statusEn: 'Analyzing image & detecting subject...',
  });

  // Yield a frame so the progress bar paints smoothly before CPU inference
  await new Promise((resolve) => setTimeout(resolve, 32));

  // Always pass exact 3-channel RGB image matching RMBG-1.4 training input
  const rawInput = await engine.RawImage.fromCanvas(srcCanvas);
  const rgbInput = rawInput.rgb();
  const { pixel_values } = await engine.processor(rgbInput);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let outputTensor: any = null;
  let maskDataUrl = '';

  try {
    const res = await engine.model({ input: pixel_values });
    outputTensor = res.output ?? res[Object.keys(res)[0]];

    onProgress?.({
      stage: 'refining',
      progress: 96,
      statusBn: 'ধার ও সূক্ষ্ম অংশ নিখুঁত করা হচ্ছে...',
      statusEn: 'Refining edges & fine details...',
    });

    // Extract float32 alpha matte safely from [1, 1, H, W] or [1, H, W] tensor
    const dims: number[] = Array.from(outputTensor.dims || []);
    const mh = dims[dims.length - 2] || 1024;
    const mw = dims[dims.length - 1] || 1024;
    const raw = outputTensor.data as Float32Array | number[];
    const count = mw * mh;

    // Sample range so we only gently normalize when compressed, avoiding amplifying faint background haze
    let minV = Infinity;
    let maxV = -Infinity;
    for (let i = 0; i < count; i++) {
      const v = Number(raw[i]);
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }

    const useNorm = maxV - minV > 0.08 && (minV < -0.02 || maxV > 1.02 || maxV - minV < 0.88);
    const span = maxV - minV;

    // Build 1024x1024 grayscale matte canvas
    const rawCanvas = document.createElement('canvas');
    rawCanvas.width = mw;
    rawCanvas.height = mh;
    const rctx = rawCanvas.getContext('2d');
    if (!rctx) throw new Error('Canvas 2D unavailable');

    const imgData = rctx.createImageData(mw, mh);
    const px = imgData.data;
    for (let i = 0; i < count; i++) {
      let norm = useNorm ? (Number(raw[i]) - minV) / span : Number(raw[i]);
      if (norm < 0) norm = 0;
      else if (norm > 1) norm = 1;
      // Crush ultra-faint model residual haze (< 0.025) to pure 0 and near-solid (> 0.975) to pure 255
      if (norm < 0.025) norm = 0;
      else if (norm > 0.975) norm = 1;
      const g = Math.round(norm * 255);
      const o = i * 4;
      px[o] = g;
      px[o + 1] = g;
      px[o + 2] = g;
      px[o + 3] = 255;
    }
    rctx.putImageData(imgData, 0, 0);

    // Resize smoothly to match natural photo aspect ratio (max 1280px)
    const finalCanvas = document.createElement('canvas');
    finalCanvas.width = outW;
    finalCanvas.height = outH;
    const fctx = finalCanvas.getContext('2d');
    if (!fctx) throw new Error('Canvas 2D unavailable');
    fctx.imageSmoothingEnabled = true;
    fctx.imageSmoothingQuality = 'high';
    fctx.drawImage(rawCanvas, 0, 0, outW, outH);

    maskDataUrl = finalCanvas.toDataURL('image/png');
  } finally {
    // Release WASM memory promptly so repeated runs stay lean on mobile devices
    try {
      pixel_values?.dispose?.();
    } catch {
      // ignore disposal failures
    }
    try {
      outputTensor?.dispose?.();
    } catch {
      // ignore disposal failures
    }
  }

  onProgress?.({
    stage: 'done',
    progress: 100,
    statusBn: 'AI কাটআউট সম্পন্ন!',
    statusEn: 'AI cutout complete!',
  });

  return {
    maskDataUrl,
    width: outW,
    height: outH,
    device: 'wasm',
  };
}
