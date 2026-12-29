/**
 * Real-time client-side face presence, framing, lighting, and stability detector.
 * Uses the native browser FaceDetector API when available, with a lightweight
 * canvas-based fallback so auto-capture works smoothly across desktop and mobile browsers
 * without blocking on large external model downloads.
 */

export type FaceEngineType = 'native' | 'smart-vision';

export interface NormalizedFaceBox {
  x: number; // 0..1
  y: number; // 0..1
  width: number; // 0..1
  height: number; // 0..1
}

export interface DetectedFaceItem {
  boundingBox: NormalizedFaceBox;
  centered: boolean;
  ready: boolean;
}

export interface LiveFaceAnalysis {
  faceDetected: boolean;
  faceCount: number;
  boundingBox: NormalizedFaceBox | null;
  detectedFaces?: DetectedFaceItem[];
  lightingQuality: 'Baik' | 'Cukup' | 'Kurang';
  brightness: number; // 0..255
  stability: number; // 0..100
  sharpness: number; // 0..100
  centered: boolean;
  readyForCapture: boolean;
  statusMessage: string;
  engine: FaceEngineType;
}

interface NativeDetectedFace {
  boundingBox: DOMRectReadOnly;
}

interface NativeFaceDetector {
  detect: (source: HTMLVideoElement | HTMLCanvasElement) => Promise<NativeDetectedFace[]>;
}

type FaceDetectorCtor = new (options?: {
  maxDetectedFaces?: number;
  fastMode?: boolean;
}) => NativeFaceDetector;

function getNativeFaceDetector(): NativeFaceDetector | null {
  try {
    const win = window as unknown as { FaceDetector?: FaceDetectorCtor };
    if (typeof win.FaceDetector === 'function') {
      return new win.FaceDetector({ maxDetectedFaces: 10, fastMode: true });
    }
  } catch {
    // Fallback to smart-vision analyzer
  }
  return null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function classifyLighting(brightness: number): 'Baik' | 'Cukup' | 'Kurang' {
  if (brightness < 62 || brightness > 238) return 'Kurang';
  if (brightness < 90 || brightness > 220) return 'Cukup';
  return 'Baik';
}

function isLikelySkinTone(r: number, g: number, b: number): boolean {
  // Broad YCbCr-inspired skin range covering diverse lighting and Southeast Asian skin tones
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  const y = 0.299 * r + 0.587 * g + 0.114 * b;
  return y > 45 && y < 245 && cb >= 76 && cb <= 129 && cr >= 132 && cr <= 178;
}

export class AutoFaceDetector {
  private nativeDetector: NativeFaceDetector | null;
  private workCanvas: HTMLCanvasElement;
  private workCtx: CanvasRenderingContext2D | null;
  private prevLuma: Uint8Array | null = null;
  private readonly sampleWidth = 160;
  private readonly sampleHeight = 120;

  constructor() {
    this.nativeDetector = getNativeFaceDetector();
    this.workCanvas = document.createElement('canvas');
    this.workCanvas.width = this.sampleWidth;
    this.workCanvas.height = this.sampleHeight;
    this.workCtx = this.workCanvas.getContext('2d', { willReadFrequently: true });
  }

  public get engine(): FaceEngineType {
    return this.nativeDetector ? 'native' : 'smart-vision';
  }

  public resetMotionHistory(): void {
    this.prevLuma = null;
  }

  public async analyzeFrame(video: HTMLVideoElement): Promise<LiveFaceAnalysis> {
    if (!video || video.readyState < 2 || !video.videoWidth || !video.videoHeight || !this.workCtx) {
      return {
        faceDetected: false,
        faceCount: 0,
        boundingBox: null,
        lightingQuality: 'Kurang',
        brightness: 0,
        stability: 0,
        sharpness: 0,
        centered: false,
        readyForCapture: false,
        statusMessage: 'Menyiapkan aliran kamera...',
        engine: this.engine,
      };
    }

    const w = this.sampleWidth;
    const h = this.sampleHeight;
    this.workCtx.drawImage(video, 0, 0, w, h);
    const frame = this.workCtx.getImageData(0, 0, w, h);
    const pixels = frame.data;

    // Center ROI metrics (brightness, sharpness, skin-presence, frame-to-frame stability)
    const xStart = Math.floor(w * 0.28);
    const xEnd = Math.floor(w * 0.72);
    const yStart = Math.floor(h * 0.16);
    const yEnd = Math.floor(h * 0.84);

    let lumaSum = 0;
    let lumaCount = 0;
    let skinCount = 0;
    let edgeSum = 0;
    let diffSum = 0;
    let minSkinX = w;
    let maxSkinX = 0;
    let minSkinY = h;
    let maxSkinY = 0;

    const currentLuma = new Uint8Array(w * h);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const r = pixels[idx];
        const g = pixels[idx + 1];
        const b = pixels[idx + 2];
        const luma = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
        currentLuma[y * w + x] = luma;

        if (x >= xStart && x < xEnd && y >= yStart && y < yEnd) {
          lumaSum += luma;
          lumaCount++;

          if (this.prevLuma) {
            diffSum += Math.abs(luma - this.prevLuma[y * w + x]);
          }

          if (x > xStart && y > yStart) {
            const left = currentLuma[y * w + (x - 1)];
            const up = currentLuma[(y - 1) * w + x];
            edgeSum += Math.abs(luma - left) + Math.abs(luma - up);
          }

          if (isLikelySkinTone(r, g, b)) {
            skinCount++;
            if (x < minSkinX) minSkinX = x;
            if (x > maxSkinX) maxSkinX = x;
            if (y < minSkinY) minSkinY = y;
            if (y > maxSkinY) maxSkinY = y;
          }
        }
      }
    }

    const avgBrightness = lumaCount > 0 ? lumaSum / lumaCount : 0;
    const lightingQuality = classifyLighting(avgBrightness);
    const avgDiff = this.prevLuma && lumaCount > 0 ? diffSum / lumaCount : 18;
    const stability = Math.round(clamp(100 - avgDiff * 4.5, 0, 100));
    const avgEdge = lumaCount > 0 ? edgeSum / lumaCount : 0;
    const sharpness = Math.round(clamp(avgEdge * 4.2, 0, 100));
    const skinRatio = lumaCount > 0 ? skinCount / lumaCount : 0;

    this.prevLuma = currentLuma;

    // Full-frame brightness & horizontal column skin projection for multi-face fallback
    const colSkinCount = new Uint16Array(w);
    const colMinY = new Uint16Array(w).fill(h);
    const colMaxY = new Uint16Array(w);
    let fullLumaSum = 0;
    let fullLumaCount = 0;
    let fullDiffSum = 0;
    let fullEdgeSum = 0;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const r = pixels[idx];
        const g = pixels[idx + 1];
        const b = pixels[idx + 2];
        const luma = currentLuma[y * w + x];

        fullLumaSum += luma;
        fullLumaCount++;
        if (this.prevLuma) {
          fullDiffSum += Math.abs(luma - this.prevLuma[y * w + x]);
        }
        if (x > 0 && y > 0) {
          const left = currentLuma[y * w + (x - 1)];
          const up = currentLuma[(y - 1) * w + x];
          fullEdgeSum += Math.abs(luma - left) + Math.abs(luma - up);
        }

        if (y >= Math.floor(h * 0.06) && y < Math.floor(h * 0.92) && isLikelySkinTone(r, g, b)) {
          colSkinCount[x]++;
          if (y < colMinY[x]) colMinY[x] = y;
          if (y > colMaxY[x]) colMaxY[x] = y;
        }
      }
    }

    const effectiveBrightness = fullLumaCount > 0 ? fullLumaSum / fullLumaCount : avgBrightness;
    const effectiveLighting = classifyLighting(effectiveBrightness);
    const effectiveDiff = this.prevLuma && fullLumaCount > 0 ? fullDiffSum / fullLumaCount : avgDiff;
    const effectiveStability = Math.round(clamp(100 - effectiveDiff * 4.5, 0, 100));
    const effectiveSharpness = Math.round(
      clamp((fullLumaCount > 0 ? fullEdgeSum / fullLumaCount : avgEdge) * 4.2, 0, 100)
    );

    // 1. Prefer native FaceDetector API (supports multiple simultaneous faces up to 10)
    if (this.nativeDetector) {
      try {
        const rawFaces = await this.nativeDetector.detect(video);
        const litOk = effectiveLighting !== 'Kurang';
        const steadyOk = effectiveStability >= 44;

        const validFaces: DetectedFaceItem[] = rawFaces
          .map((face) => {
            const p = face.boundingBox;
            const normBox: NormalizedFaceBox = {
              x: clamp(p.x / video.videoWidth, 0, 1),
              y: clamp(p.y / video.videoHeight, 0, 1),
              width: clamp(p.width / video.videoWidth, 0.06, 1),
              height: clamp(p.height / video.videoHeight, 0.08, 1),
            };
            const cx = normBox.x + normBox.width / 2;
            const cy = normBox.y + normBox.height / 2;
            const centered = cx >= 0.08 && cx <= 0.92 && cy >= 0.08 && cy <= 0.92;
            return {
              boundingBox: normBox,
              centered,
              ready: centered && litOk && steadyOk && normBox.width >= 0.08,
            };
          })
          .filter((f) => f.boundingBox.width >= 0.07 && f.boundingBox.height >= 0.09)
          .sort((a, b) => a.boundingBox.x - b.boundingBox.x)
          .slice(0, 10);

        if (validFaces.length > 0) {
          const primary = validFaces[0];
          const anyReady = validFaces.some((f) => f.ready);

          let statusMessage =
            validFaces.length > 1
              ? `Terdeteksi ${validFaces.length} wajah sekaligus`
              : 'Wajah terdeteksi — tahan 1 detik...';
          if (!litOk) {
            statusMessage = 'Pencahayaan kurang. Hadap ke sumber cahaya.';
          } else if (!steadyOk) {
            statusMessage = 'Tahan sebentar agar deteksi tajam.';
          } else if (anyReady) {
            statusMessage =
              validFaces.length > 1
                ? `${validFaces.length} wajah terkunci — simpan cepat 1 detik`
                : 'Wajah terkunci — simpan cepat 1 detik';
          }

          return {
            faceDetected: true,
            faceCount: validFaces.length,
            boundingBox: primary.boundingBox,
            detectedFaces: validFaces,
            lightingQuality: effectiveLighting,
            brightness: Math.round(effectiveBrightness),
            stability: effectiveStability,
            sharpness: effectiveSharpness,
            centered: primary.centered,
            readyForCapture: anyReady,
            statusMessage,
            engine: 'native',
          };
        }

        return {
          faceDetected: false,
          faceCount: 0,
          boundingBox: null,
          detectedFaces: [],
          lightingQuality: effectiveLighting,
          brightness: Math.round(effectiveBrightness),
          stability: effectiveStability,
          sharpness: effectiveSharpness,
          centered: false,
          readyForCapture: false,
          statusMessage:
            effectiveLighting === 'Kurang'
              ? 'Cahaya terlalu gelap/terang. Dekatkan wajah ke cahaya.'
              : 'Arahkan satu atau beberapa wajah ke kamera.',
          engine: 'native',
        };
      } catch {
        // Native detector failed at runtime; switch permanently to smart-vision fallback
        this.nativeDetector = null;
      }
    }

    // 2. Smart-vision multi-face fallback: group separate vertical skin-tone clusters across full width
    const minColSkin = Math.max(8, Math.floor(h * 0.09));
    const maxGapCols = 5;
    const clusters: Array<{ startX: number; endX: number; minY: number; maxY: number; totalSkin: number }> = [];

    let active: { startX: number; endX: number; minY: number; maxY: number; totalSkin: number } | null = null;
    let gap = 0;

    for (let x = 2; x < w - 2; x++) {
      if (colSkinCount[x] >= minColSkin) {
        if (!active) {
          active = {
            startX: x,
            endX: x,
            minY: colMinY[x],
            maxY: colMaxY[x],
            totalSkin: colSkinCount[x],
          };
        } else {
          active.endX = x;
          active.minY = Math.min(active.minY, colMinY[x]);
          active.maxY = Math.max(active.maxY, colMaxY[x]);
          active.totalSkin += colSkinCount[x];
        }
        gap = 0;
      } else if (active) {
        gap++;
        if (gap > maxGapCols) {
          clusters.push(active);
          active = null;
          gap = 0;
        }
      }
    }
    if (active) clusters.push(active);

    const litOk = effectiveLighting !== 'Kurang';
    const steadyOk = effectiveStability >= 46;

    const multiFaces: DetectedFaceItem[] =
      effectiveSharpness >= 14
        ? clusters
            .filter((c) => {
              const cw = c.endX - c.startX + 1;
              const ch = c.maxY - c.minY + 1;
              const density = cw > 0 && ch > 0 ? c.totalSkin / (cw * ch) : 0;
              return cw >= 12 && ch >= 16 && density >= 0.22;
            })
            .map((c) => {
              const cw = c.endX - c.startX + 1;
              const ch = c.maxY - c.minY + 1;
              const padX = cw * 0.12;
              const padY = ch * 0.14;
              const box: NormalizedFaceBox = {
                x: clamp((c.startX - padX) / w, 0.02, 0.9),
                y: clamp((c.minY - padY) / h, 0.02, 0.88),
                width: clamp((cw + padX * 2) / w, 0.1, 0.68),
                height: clamp((ch + padY * 2) / h, 0.16, 0.82),
              };
              return {
                boundingBox: box,
                centered: true,
                ready: litOk && steadyOk,
              };
            })
            .slice(0, 6)
        : [];

    // Fallback to center-ROI single cluster when column projection didn't split cleanly
    if (
      multiFaces.length === 0 &&
      skinRatio >= 0.13 &&
      skinRatio <= 0.88 &&
      maxSkinX > minSkinX &&
      maxSkinY > minSkinY &&
      sharpness >= 18
    ) {
      const padX = (maxSkinX - minSkinX) * 0.12;
      const padY = (maxSkinY - minSkinY) * 0.15;
      const box: NormalizedFaceBox = {
        x: clamp((minSkinX - padX) / w, 0.05, 0.72),
        y: clamp((minSkinY - padY) / h, 0.05, 0.72),
        width: clamp((maxSkinX - minSkinX + padX * 2) / w, 0.16, 0.65),
        height: clamp((maxSkinY - minSkinY + padY * 2) / h, 0.22, 0.78),
      };
      multiFaces.push({
        boundingBox: box,
        centered: true,
        ready: litOk && steadyOk,
      });
    }

    const hasFace = multiFaces.length > 0;
    const anyReady = multiFaces.some((f) => f.ready);

    let statusMessage = 'Arahkan satu atau beberapa wajah ke kamera.';
    if (hasFace) {
      if (!litOk) {
        statusMessage = 'Pencahayaan kurang memadai. Perbaiki posisi cahaya.';
      } else if (!steadyOk) {
        statusMessage = 'Tahan posisi wajah agar pemindaian stabil...';
      } else {
        statusMessage =
          multiFaces.length > 1
            ? `Terdeteksi ${multiFaces.length} wajah sekaligus — proses 1 detik`
            : 'Wajah terdeteksi — proses cepat 1 detik...';
      }
    } else if (!litOk) {
      statusMessage = 'Ruangan terlalu gelap atau silau.';
    }

    return {
      faceDetected: hasFace,
      faceCount: multiFaces.length,
      boundingBox: hasFace ? multiFaces[0].boundingBox : null,
      detectedFaces: multiFaces,
      lightingQuality: effectiveLighting,
      brightness: Math.round(effectiveBrightness),
      stability: effectiveStability,
      sharpness: effectiveSharpness,
      centered: hasFace,
      readyForCapture: anyReady,
      statusMessage,
      engine: 'smart-vision',
    };
  }
}

export interface FaceOverlayLabel {
  title: string;
  subtitle?: string;
  tone?: 'idle' | 'locking' | 'matched' | 'warn';
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
): void {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let trimmed = text;
  while (trimmed.length > 3 && ctx.measureText(`${trimmed}...`).width > maxWidth) {
    trimmed = trimmed.slice(0, -1);
  }
  return `${trimmed}...`;
}

/**
 * Draw sleek corner brackets, scanning reticle, and anchored student name label over a transparent overlay canvas.
 */
export function drawFaceOverlay(
  canvas: HTMLCanvasElement,
  analysis: LiveFaceAnalysis | null,
  lockProgress: number,
  mirrored: boolean,
  isBusy: boolean,
  label?: FaceOverlayLabel
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Subtle oval guide frame in the center
  const cx = w / 2;
  const cy = h / 2;
  const rx = Math.min(w, h) * 0.28;
  const ry = Math.min(w, h) * 0.37;

  ctx.save();
  ctx.strokeStyle = isBusy
    ? 'rgba(251, 191, 36, 0.9)'
    : analysis?.readyForCapture
      ? 'rgba(52, 211, 153, 0.9)'
      : analysis?.faceDetected
        ? 'rgba(56, 189, 248, 0.85)'
        : 'rgba(255, 255, 255, 0.42)';
  ctx.lineWidth = analysis?.readyForCapture ? 3 : 2;
  ctx.setLineDash(analysis?.readyForCapture || isBusy ? [] : [8, 8]);
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Animated progress arc around oval while locking onto face
  if (lockProgress > 0 && !isBusy) {
    ctx.setLineDash([]);
    ctx.strokeStyle = lockProgress >= 1 ? '#10b981' : '#f59e0b';
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.ellipse(
      cx,
      cy,
      rx + 7,
      ry + 7,
      0,
      -Math.PI / 2,
      -Math.PI / 2 + Math.PI * 2 * clamp(lockProgress, 0, 1)
    );
    ctx.stroke();
  }
  ctx.restore();

  let anchorX = cx;
  let anchorTop = cy - ry;
  let anchorBottom = cy + ry;
  const accentColor = isBusy
    ? '#fbbf24'
    : label?.tone === 'matched' || analysis?.readyForCapture
      ? '#34d399'
      : label?.tone === 'warn'
        ? '#fb7185'
        : label?.tone === 'locking'
          ? '#fbbf24'
          : '#38bdf8';

  // Draw dynamic face bounding box corner brackets
  if (analysis?.boundingBox) {
    const b = analysis.boundingBox;
    const rawX = b.x * w;
    const bw = b.width * w;
    const bh = b.height * h;
    const bx = mirrored ? w - rawX - bw : rawX;
    const by = b.y * h;
    const corner = Math.max(14, Math.min(bw, bh) * 0.22);

    anchorX = bx + bw / 2;
    anchorTop = by;
    anchorBottom = by + bh;

    ctx.save();
    ctx.fillStyle =
      accentColor === '#34d399'
        ? 'rgba(16, 185, 129, 0.08)'
        : accentColor === '#fbbf24'
          ? 'rgba(245, 158, 11, 0.08)'
          : accentColor === '#fb7185'
            ? 'rgba(244, 63, 94, 0.08)'
            : 'rgba(56, 189, 248, 0.07)';
    drawRoundedRectPath(ctx, bx, by, bw, bh, Math.min(18, corner));
    ctx.fill();

    ctx.strokeStyle = accentColor;
    ctx.lineWidth = Math.max(2.5, w * 0.0045);
    ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 4;

    // Top-left
    ctx.beginPath();
    ctx.moveTo(bx, by + corner);
    ctx.lineTo(bx, by);
    ctx.lineTo(bx + corner, by);
    // Top-right
    ctx.moveTo(bx + bw - corner, by);
    ctx.lineTo(bx + bw, by);
    ctx.lineTo(bx + bw, by + corner);
    // Bottom-left
    ctx.moveTo(bx, by + bh - corner);
    ctx.lineTo(bx, by + bh);
    ctx.lineTo(bx + corner, by + bh);
    // Bottom-right
    ctx.moveTo(bx + bw - corner, by + bh);
    ctx.lineTo(bx + bw, by + bh);
    ctx.lineTo(bx + bw, by + bh - corner);
    ctx.stroke();
    ctx.restore();
  }

  // Draw crisp floating student name / detection badge anchored to the face box
  if (label && label.title.trim()) {
    const scale = clamp(w / 640, 0.72, 1.45);
    const titleFontSize = Math.round(14 * scale);
    const subtitleFontSize = Math.round(11 * scale);
    const padX = Math.round(12 * scale);
    const padY = Math.round(7 * scale);
    const dotRadius = Math.round(4.5 * scale);
    const dotGap = Math.round(8 * scale);
    const maxPillWidth = Math.max(160, w - 20);
    const maxTextWidth = maxPillWidth - padX * 2 - dotRadius * 2 - dotGap;

    ctx.save();
    ctx.font = `800 ${titleFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
    const titleText = truncateText(ctx, label.title.trim(), maxTextWidth);
    const titleWidth = ctx.measureText(titleText).width;

    let subtitleText = '';
    let subtitleWidth = 0;
    if (label.subtitle && label.subtitle.trim()) {
      ctx.font = `600 ${subtitleFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
      subtitleText = truncateText(ctx, label.subtitle.trim(), maxTextWidth);
      subtitleWidth = ctx.measureText(subtitleText).width;
    }

    const contentWidth = Math.max(titleWidth, subtitleWidth);
    const pillW = Math.min(maxPillWidth, padX * 2 + dotRadius * 2 + dotGap + contentWidth);
    const lineGap = subtitleText ? Math.round(3 * scale) : 0;
    const textHeight = titleFontSize + (subtitleText ? lineGap + subtitleFontSize : 0);
    const pillH = padY * 2 + textHeight;

    const pillX = clamp(anchorX - pillW / 2, 10, w - pillW - 10);
    const marginY = Math.round(10 * scale);
    let pillY = anchorTop - pillH - marginY;
    if (pillY < 46 * scale) {
      // If close to the top edge (HUD bar area), place neatly below the face box
      pillY = anchorBottom + marginY;
    }
    pillY = clamp(pillY, 10, h - pillH - 10);

    const toneBorder =
      label.tone === 'matched'
        ? '#34d399'
        : label.tone === 'warn'
          ? '#fb7185'
          : label.tone === 'locking'
            ? '#fbbf24'
            : accentColor;
    const toneBg =
      label.tone === 'matched'
        ? 'rgba(6, 78, 59, 0.90)'
        : label.tone === 'warn'
          ? 'rgba(136, 19, 55, 0.90)'
          : label.tone === 'locking'
            ? 'rgba(15, 23, 42, 0.90)'
            : 'rgba(15, 23, 42, 0.86)';

    // Pill shadow + background
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = toneBg;
    drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, Math.round(12 * scale));
    ctx.fill();

    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.strokeStyle = toneBorder;
    ctx.lineWidth = Math.max(1.5, 1.8 * scale);
    drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, Math.round(12 * scale));
    ctx.stroke();

    // Accent status dot
    const dotCx = pillX + padX + dotRadius;
    const dotCy = pillY + pillH / 2;
    ctx.beginPath();
    ctx.fillStyle = toneBorder;
    ctx.arc(dotCx, dotCy, dotRadius, 0, Math.PI * 2);
    ctx.fill();

    // Text
    const textX = dotCx + dotRadius + dotGap;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${titleFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillText(titleText, textX, pillY + padY);

    if (subtitleText) {
      ctx.fillStyle =
        label.tone === 'matched'
          ? '#a7f3d0'
          : label.tone === 'warn'
            ? '#fecdd3'
            : label.tone === 'locking'
              ? '#fde68a'
              : '#bae6fd';
      ctx.font = `600 ${subtitleFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.fillText(subtitleText, textX, pillY + padY + titleFontSize + lineGap);
    }

    ctx.restore();
  }
}

export interface MultiFaceDrawItem {
  boundingBox: NormalizedFaceBox;
  progress: number; // 0..1
  label: FaceOverlayLabel;
}

/**
 * Draw bounding corner brackets, mini lock progress bar, and anchored student name badges
 * for multiple detected faces simultaneously on the live video canvas.
 */
export function drawMultiFaceOverlay(
  canvas: HTMLCanvasElement,
  faces: MultiFaceDrawItem[],
  mirrored: boolean
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // When no faces are present, show a subtle wide scanning frame hinting multi-face support
  if (faces.length === 0) {
    const padX = w * 0.1;
    const padY = h * 0.14;
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 10]);
    drawRoundedRectPath(ctx, padX, padY, w - padX * 2, h - padY * 2, 24);
    ctx.stroke();
    ctx.restore();
    return;
  }

  const scale = clamp(w / 640, 0.68, 1.35);

  for (const face of faces) {
    const b = face.boundingBox;
    const rawX = b.x * w;
    const bw = b.width * w;
    const bh = b.height * h;
    const bx = mirrored ? w - rawX - bw : rawX;
    const by = b.y * h;
    const corner = Math.max(12, Math.min(bw, bh) * 0.22);

    const tone = face.label.tone || 'idle';
    const accentColor =
      tone === 'matched'
        ? '#34d399'
        : tone === 'warn'
          ? '#fb7185'
          : tone === 'locking'
            ? '#fbbf24'
            : '#38bdf8';

    // Face bounding box glow & corner brackets
    ctx.save();
    ctx.fillStyle =
      tone === 'matched'
        ? 'rgba(16, 185, 129, 0.09)'
        : tone === 'locking'
          ? 'rgba(245, 158, 11, 0.09)'
          : tone === 'warn'
            ? 'rgba(244, 63, 94, 0.09)'
            : 'rgba(56, 189, 248, 0.07)';
    drawRoundedRectPath(ctx, bx, by, bw, bh, Math.min(16, corner));
    ctx.fill();

    ctx.strokeStyle = accentColor;
    ctx.lineWidth = Math.max(2.5, 3 * scale);
    ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 4;

    ctx.beginPath();
    ctx.moveTo(bx, by + corner);
    ctx.lineTo(bx, by);
    ctx.lineTo(bx + corner, by);
    ctx.moveTo(bx + bw - corner, by);
    ctx.lineTo(bx + bw, by);
    ctx.lineTo(bx + bw, by + corner);
    ctx.moveTo(bx, by + bh - corner);
    ctx.lineTo(bx, by + bh);
    ctx.lineTo(bx + corner, by + bh);
    ctx.moveTo(bx + bw - corner, by + bh);
    ctx.lineTo(bx + bw, by + bh);
    ctx.lineTo(bx + bw, by + bh - corner);
    ctx.stroke();

    // Per-face 1-second progress bar right inside bottom edge of face box while locking
    if (face.progress > 0 && face.progress < 1 && tone === 'locking') {
      const barH = Math.max(4, Math.round(5 * scale));
      const barW = Math.max(36, bw - 12);
      const barX = bx + (bw - barW) / 2;
      const barY = by + bh - barH - 6;
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      drawRoundedRectPath(ctx, barX, barY, barW, barH, barH / 2);
      ctx.fill();
      ctx.fillStyle = '#34d399';
      drawRoundedRectPath(
        ctx,
        barX,
        barY,
        Math.max(barH, barW * clamp(face.progress, 0, 1)),
        barH,
        barH / 2
      );
      ctx.fill();
    }
    ctx.restore();

    // Anchored floating student name badge for this specific face
    const titleFontSize = Math.round(13 * scale);
    const subtitleFontSize = Math.round(10 * scale);
    const padX = Math.round(10 * scale);
    const padY = Math.round(6 * scale);
    const dotRadius = Math.round(4 * scale);
    const dotGap = Math.round(7 * scale);
    const maxPillWidth = Math.min(w - 16, Math.max(150, bw + 90 * scale));
    const maxTextWidth = maxPillWidth - padX * 2 - dotRadius * 2 - dotGap;

    ctx.save();
    ctx.font = `800 ${titleFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
    const titleText = truncateText(ctx, face.label.title.trim(), maxTextWidth);
    const titleWidth = ctx.measureText(titleText).width;

    let subtitleText = '';
    let subtitleWidth = 0;
    if (face.label.subtitle && face.label.subtitle.trim()) {
      ctx.font = `600 ${subtitleFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
      subtitleText = truncateText(ctx, face.label.subtitle.trim(), maxTextWidth);
      subtitleWidth = ctx.measureText(subtitleText).width;
    }

    const contentWidth = Math.max(titleWidth, subtitleWidth);
    const pillW = Math.min(maxPillWidth, padX * 2 + dotRadius * 2 + dotGap + contentWidth);
    const lineGap = subtitleText ? Math.round(2.5 * scale) : 0;
    const textHeight = titleFontSize + (subtitleText ? lineGap + subtitleFontSize : 0);
    const pillH = padY * 2 + textHeight;

    const pillX = clamp(bx + bw / 2 - pillW / 2, 8, w - pillW - 8);
    const marginY = Math.round(8 * scale);
    let pillY = by - pillH - marginY;
    if (pillY < 44 * scale) {
      pillY = by + bh + marginY;
    }
    pillY = clamp(pillY, 8, h - pillH - 8);

    const toneBg =
      tone === 'matched'
        ? 'rgba(6, 78, 59, 0.90)'
        : tone === 'warn'
          ? 'rgba(136, 19, 55, 0.90)'
          : tone === 'locking'
            ? 'rgba(15, 23, 42, 0.90)'
            : 'rgba(15, 23, 42, 0.85)';

    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 2;
    ctx.fillStyle = toneBg;
    drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, Math.round(10 * scale));
    ctx.fill();

    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = Math.max(1.5, 1.7 * scale);
    drawRoundedRectPath(ctx, pillX, pillY, pillW, pillH, Math.round(10 * scale));
    ctx.stroke();

    const dotCx = pillX + padX + dotRadius;
    const dotCy = pillY + pillH / 2;
    ctx.beginPath();
    ctx.fillStyle = accentColor;
    ctx.arc(dotCx, dotCy, dotRadius, 0, Math.PI * 2);
    ctx.fill();

    const textX = dotCx + dotRadius + dotGap;
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = `800 ${titleFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
    ctx.fillText(titleText, textX, pillY + padY);

    if (subtitleText) {
      ctx.fillStyle =
        tone === 'matched'
          ? '#a7f3d0'
          : tone === 'warn'
            ? '#fecdd3'
            : tone === 'locking'
              ? '#fde68a'
              : '#bae6fd';
      ctx.font = `600 ${subtitleFontSize}px "Plus Jakarta Sans", system-ui, sans-serif`;
      ctx.fillText(subtitleText, textX, pillY + padY + titleFontSize + lineGap);
    }
    ctx.restore();
  }
}

export interface CropFaceOptions {
  paddingX?: number;
  paddingY?: number;
  outputSize?: number;
  quality?: number;
  mirrored?: boolean;
}

/**
 * Crop tightly around the detected face region from a live HTMLVideoElement
 * into a clean square JPEG portrait data URL.
 */
export function cropFaceFromVideo(
  video: HTMLVideoElement,
  box: NormalizedFaceBox | null,
  options: CropFaceOptions = {}
): string | null {
  if (!video || !video.videoWidth || !video.videoHeight) return null;

  const {
    paddingX = 0.28,
    paddingY = 0.34,
    outputSize = 256,
    quality = 0.85,
    mirrored = true,
  } = options;

  const vw = video.videoWidth;
  const vh = video.videoHeight;

  let sx: number;
  let sy: number;
  let sw: number;
  let sh: number;

  if (box && box.width > 0.05 && box.height > 0.05) {
    const rawW = box.width * vw;
    const rawH = box.height * vh;
    const cx = (box.x + box.width / 2) * vw;
    const cy = (box.y + box.height / 2) * vh;

    // Expand comfortably around face so forehead, chin, and ears stay framed, then make square
    const side = Math.min(Math.max(rawW * (1 + paddingX * 2), rawH * (1 + paddingY * 2)), vw, vh);
    sw = side;
    sh = side;
    sx = clamp(cx - side / 2, 0, Math.max(0, vw - side));
    sy = clamp(cy - side * 0.52, 0, Math.max(0, vh - side));
  } else {
    // Fallback center square portrait crop when bounding box is unavailable
    const side = Math.min(vw, vh) * 0.72;
    sw = side;
    sh = side;
    sx = (vw - side) / 2;
    sy = Math.max(0, (vh - side) * 0.35);
  }

  const out = document.createElement('canvas');
  out.width = outputSize;
  out.height = outputSize;
  const ctx = out.getContext('2d');
  if (!ctx) return null;

  if (mirrored) {
    ctx.translate(outputSize, 0);
    ctx.scale(-1, 1);
  }

  ctx.drawImage(video, sx, sy, sw, sh, 0, 0, outputSize, outputSize);
  return out.toDataURL('image/jpeg', quality);
}

export function playCaptureChime(type: 'success' | 'warn' | 'lock'): void {
  try {
    const AudioCtx =
      window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);

    if (type === 'success') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.setValueAtTime(880, ctx.currentTime + 0.09);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.25);
      osc.start();
      osc.stop(ctx.currentTime + 0.25);
    } else if (type === 'lock') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, ctx.currentTime);
      gain.gain.setValueAtTime(0.05, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
      osc.start();
      osc.stop(ctx.currentTime + 0.12);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(280, ctx.currentTime);
      gain.gain.setValueAtTime(0.04, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.2);
      osc.start();
      osc.stop(ctx.currentTime + 0.2);
    }
    osc.onended = () => {
      ctx.close().catch(() => {});
    };
  } catch {
    // Ignore audio errors on restricted devices
  }
}
