/**
 * 이미지 비교(Compare) 워크스페이스의 픽셀 차이 계산.
 *
 * 브라우저 전용 코드(decode / heatmap)와 순수 코드(pixel compare)를 분리한다.
 * 순수 부분은 DOM 없이 동작하므로 Node 검증 스크립트에서 그대로 테스트할 수 있다.
 *
 * - `compareImageData` / `computeDiffMask` / `scaleRgbaImage`: 순수 함수 (Node OK)
 * - `decodeImageData` / `compareImages` / `renderHeatmap`: 브라우저 전용
 */

import type { CompareDiffOptions, CompareDiffResult } from '../types';
import { parseHex } from './colorPicker';

/** RGBA 픽셀 버퍼 (ImageData와 호환되는 최소 형태) */
export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}

/** 비교에 사용하는 최대 축 픽셀 (이 값을 넘으면 축소 후 비교) */
export const DEFAULT_MAX_DIMENSION = 2048;

/** 기본 차이 임계값 (채널별 절대 차이) */
export const DEFAULT_DIFF_THRESHOLD = 8;

/** 기본 히트맵 강조 색 */
export const DEFAULT_DIFF_HIGHLIGHT = '#FF3B30';

/** 차이 픽셀 마스크 (1 = 다른 픽셀) */
export interface DiffMask {
  width: number;
  height: number;
  /** width * height 길이, 값이 1이면 임계값 초과 */
  mask: Uint8Array;
}

function clampChannel(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(255, Math.max(0, value));
}

/** 임계값을 0~255 정수로 정규화한다. */
export function clampDiffThreshold(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_DIFF_THRESHOLD;
  return Math.min(255, Math.max(0, Math.round(value)));
}

function clampIndex(value: number, max: number): number {
  if (max <= 0) return 0;
  return Math.min(max - 1, Math.max(0, value));
}

/**
 * RGBA 버퍼를 다른 크기로 스케일한다 ( bilinear).
 * 확대/축소 모두 지원하며 알파도 함께 보간한다.
 */
export function scaleRgbaImage(
  src: RgbaImage,
  targetWidth: number,
  targetHeight: number
): RgbaImage {
  const tw = Math.max(1, Math.round(targetWidth));
  const th = Math.max(1, Math.round(targetHeight));
  if (tw === src.width && th === src.height) return src;

  const out = new Uint8ClampedArray(tw * th * 4);
  const xRatio = src.width / tw;
  const yRatio = src.height / th;

  for (let y = 0; y < th; y++) {
    const sy = (y + 0.5) * yRatio - 0.5;
    const y0 = Math.floor(sy);
    const fy = sy - y0;
    const y0c = clampIndex(y0, src.height);
    const y1c = clampIndex(y0 + 1, src.height);

    for (let x = 0; x < tw; x++) {
      const sx = (x + 0.5) * xRatio - 0.5;
      const x0 = Math.floor(sx);
      const fx = sx - x0;
      const x0c = clampIndex(x0, src.width);
      const x1c = clampIndex(x0 + 1, src.width);

      const i00 = (y0c * src.width + x0c) * 4;
      const i01 = (y0c * src.width + x1c) * 4;
      const i10 = (y1c * src.width + x0c) * 4;
      const i11 = (y1c * src.width + x1c) * 4;
      const o = (y * tw + x) * 4;

      for (let c = 0; c < 4; c++) {
        const top = src.data[i00 + c] * (1 - fx) + src.data[i01 + c] * fx;
        const bottom = src.data[i10 + c] * (1 - fx) + src.data[i11 + c] * fx;
        out[o + c] = clampChannel(top * (1 - fy) + bottom * fy);
      }
    }
  }

  return { width: tw, height: th, data: out };
}

/**
 * 두 RGBA 버퍼의 픽셀 차이를 계산한다.
 *
 * 판정 기준: R/G/B/A 채널 중 최대 절대 차이가 임계값을 **초과**하면 차이 픽셀.
 * 알파도 비교에 포함하므로 "투명 검정 vs 불투명 검정" 같은 차이를 놓치지 않는다.
 *
 * 두 버퍼의 크기가 다르면 `b`를 `a` 크기로 스케일하여 비교한다.
 */
export function computeDiffMask(
  a: RgbaImage,
  b: RgbaImage,
  options: CompareDiffOptions
): { diff: DiffMask; result: CompareDiffResult } {
  const threshold = clampDiffThreshold(options.threshold);
  const resized = a.width !== b.width || a.height !== b.height;

  const left = a;
  const right = resized ? scaleRgbaImage(b, a.width, a.height) : b;

  const width = left.width;
  const height = left.height;
  const total = width * height;
  const mask = new Uint8Array(total);

  const ad = left.data;
  const bd = right.data;

  let diffPixels = 0;
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (let i = 0, p = 0; i < total; i++, p += 4) {
    const dr = Math.abs(ad[p] - bd[p]);
    const dg = Math.abs(ad[p + 1] - bd[p + 1]);
    const db = Math.abs(ad[p + 2] - bd[p + 2]);
    const da = Math.abs(ad[p + 3] - bd[p + 3]);
    let d = dr > dg ? dr : dg;
    if (db > d) d = db;
    if (da > d) d = da;

    if (d > threshold) {
      mask[i] = 1;
      diffPixels++;
      const x = i % width;
      const y = (i - x) / width;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }

  const bounds =
    diffPixels > 0
      ? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 }
      : null;

  const warnings: string[] = [];
  if (resized) {
    warnings.push('두 이미지의 크기가 달라 정규화하여 비교했습니다.');
  }

  const result: CompareDiffResult = {
    totalPixels: total,
    diffPixels,
    diffRatio: total > 0 ? diffPixels / total : 0,
    bounds,
    heatmapSrc: null,
    resized,
    scale: 1,
    warnings,
  };

  return { diff: { width, height, mask }, result };
}

/**
 * 두 RGBA 버퍼의 픽셀 차이 요약 (히트맵 없음).
 * 크기가 다르면 `b`를 `a` 크기로 스케일하여 비교한다.
 */
export function compareImageData(
  a: RgbaImage,
  b: RgbaImage,
  options: CompareDiffOptions
): CompareDiffResult {
  return computeDiffMask(a, b, options).result;
}

/* ------------------------------------------------------------------ *
 * 브라우저 전용
 * ------------------------------------------------------------------ */

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('이미지를 불러오지 못했습니다.'));
    img.src = src;
  });
}

/**
 * 이미지 src를 지정한 크기로 디코딩한다.
 * data URL은 same-origin이므로 `crossOrigin` 설정이 필요 없고 `getImageData` taint도 없다.
 */
export async function decodeImageData(
  src: string,
  targetWidth: number,
  targetHeight: number
): Promise<RgbaImage> {
  const img = await loadHtmlImage(src);
  const tw = Math.max(1, Math.round(targetWidth));
  const th = Math.max(1, Math.round(targetHeight));

  const canvas = document.createElement('canvas');
  canvas.width = tw;
  canvas.height = th;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('캔버스 컨텍스트를 만들지 못했습니다.');
  ctx.drawImage(img, 0, 0, tw, th);
  const data = ctx.getImageData(0, 0, tw, th);
  return { width: tw, height: th, data: data.data };
}

/** 원본 픽셀 크기를 읽는다. */
export function loadNaturalImageSize(src: string): Promise<{ width: number; height: number }> {
  return loadHtmlImage(src).then((img) => ({
    width: img.naturalWidth || img.width || 1,
    height: img.naturalHeight || img.height || 1,
  }));
}

/**
 * 차이 마스크를 강조색 PNG data URL로 렌더링한다.
 * 차이 픽셀은 강조색으로, 나머지는 투명하게 채운다.
 */
export function renderHeatmap(
  diff: DiffMask,
  highlight: string = DEFAULT_DIFF_HIGHLIGHT
): string | null {
  if (typeof document === 'undefined') return null;
  const rgb = parseHex(highlight) ?? parseHex(DEFAULT_DIFF_HIGHLIGHT);
  if (!rgb) return null;

  const canvas = document.createElement('canvas');
  canvas.width = diff.width;
  canvas.height = diff.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const image = ctx.createImageData(diff.width, diff.height);
  for (let i = 0; i < diff.mask.length; i++) {
    if (!diff.mask[i]) continue;
    const p = i * 4;
    image.data[p] = rgb[0];
    image.data[p + 1] = rgb[1];
    image.data[p + 2] = rgb[2];
    image.data[p + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas.toDataURL('image/png');
}

export interface CompareImagesOptions extends CompareDiffOptions {
  /** 비교에 사용할 최대 축 픽셀 (기본 2048) */
  maxDimension?: number;
}

/** 두 이미지를 비교할 때 사용할 공통 픽셀 크기 */
export interface CompareTarget {
  width: number;
  height: number;
  /** 원본 대비 축소 배율 (1 = 축소 없음) */
  scale: number;
  /** 두 원본의 크기가 서로 다른지 */
  resized: boolean;
}

/**
 * 두 이미지의 공통 비교 크기를 계산한다 (순수 함수).
 *
 * - 크기가 다르면 **작은 쪽 크기**에 맞춰 정규화한다 (확대하지 않는다).
 * - 최대 축 픽셀(`maxDimension`)을 넘으면 비율을 유지한 채 축소한다.
 *
 * 화면 렌더링과 `compareImages`가 같은 크기를 쓰도록 이 함수 하나만 사용한다.
 */
export function computeCompareTarget(
  sizeA: { width: number; height: number },
  sizeB: { width: number; height: number },
  maxDimension: number = DEFAULT_MAX_DIMENSION
): CompareTarget {
  const nwA = Math.max(1, sizeA.width);
  const nhA = Math.max(1, sizeA.height);
  const nwB = Math.max(1, sizeB.width);
  const nhB = Math.max(1, sizeB.height);

  const resized = nwA !== nwB || nhA !== nhB;

  let targetW = Math.min(nwA, nwB);
  let targetH = Math.min(nhA, nhB);
  const maxSide = Math.max(targetW, targetH);
  const cap = Math.max(1, Math.round(maxDimension));
  const capScale = maxSide > cap ? cap / maxSide : 1;
  targetW = Math.max(1, Math.round(targetW * capScale));
  targetH = Math.max(1, Math.round(targetH * capScale));

  const scale = Math.min(1, targetW / nwA, targetH / nhA, targetW / nwB, targetH / nhB);

  return { width: targetW, height: targetH, scale, resized };
}

/**
 * 두 이미지 src를 픽셀 단위로 비교한다 (브라우저 전용).
 *
 * 두 이미지의 크기가 다르면 **작은 쪽 크기**에 맞춰 정규화하여 비교한다.
 * 확대하지 않기 때문에 확대로 인한 흐림이 없고, 원본 크기가 다르면
 * `resized = true` 와 경고 메시지가 함께 기록된다.
 */
export async function compareImages(
  srcA: string,
  srcB: string,
  options: CompareImagesOptions
): Promise<CompareDiffResult> {
  const maxDimension = Math.max(1, Math.round(options.maxDimension ?? DEFAULT_MAX_DIMENSION));

  const [imgA, imgB] = await Promise.all([loadHtmlImage(srcA), loadHtmlImage(srcB)]);
  const nwA = imgA.naturalWidth || imgA.width || 1;
  const nhA = imgA.naturalHeight || imgA.height || 1;
  const nwB = imgB.naturalWidth || imgB.width || 1;
  const nhB = imgB.naturalHeight || imgB.height || 1;

  // 공통 비교 크기: 화면 표시와 동일한 규칙을 사용한다.
  const target = computeCompareTarget(
    { width: nwA, height: nhA },
    { width: nwB, height: nhB },
    maxDimension
  );

  const [a, b] = await Promise.all([
    decodeImageData(srcA, target.width, target.height),
    decodeImageData(srcB, target.width, target.height),
  ]);

  const { diff, result } = computeDiffMask(a, b, options);

  if (target.resized && !result.warnings.includes('두 이미지의 크기가 달라 정규화하여 비교했습니다.')) {
    result.warnings.unshift('두 이미지의 크기가 달라 정규화하여 비교했습니다.');
  }
  result.resized = target.resized;
  result.scale = target.scale;
  if (target.scale < 1 && !result.warnings.some((w) => w.includes('축소'))) {
    result.warnings.push('큰 이미지를 축소하여 비교했습니다.');
  }

  result.heatmapSrc = renderHeatmap(diff, options.highlight ?? DEFAULT_DIFF_HIGHLIGHT);
  return result;
}
