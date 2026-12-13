import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import {
  clampDiffThreshold,
  compareImageData,
  computeCompareTarget,
  computeDiffMask,
  scaleRgbaImage,
  DEFAULT_DIFF_THRESHOLD,
} from '../src/utils/imageDiff';
import type { RgbaImage } from '../src/utils/imageDiff';
import {
  clearCompareMeta,
  loadCompareMeta,
  saveCompareMeta,
} from '../src/utils/compareSession';
import { pickImageFiles } from '../src/utils/gridImageLoader';

const OPTIONS = { threshold: 8, highlight: '#FF3B30' };

function makeImage(width: number, height: number, fill: [number, number, number, number] = [10, 20, 30, 255]): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = fill[0];
    data[i * 4 + 1] = fill[1];
    data[i * 4 + 2] = fill[2];
    data[i * 4 + 3] = fill[3];
  }
  return { width, height, data };
}

function setPixel(img: RgbaImage, x: number, y: number, rgba: [number, number, number, number]): void {
  const p = (y * img.width + x) * 4;
  img.data[p] = rgba[0];
  img.data[p + 1] = rgba[1];
  img.data[p + 2] = rgba[2];
  img.data[p + 3] = rgba[3];
}

function getPixel(img: RgbaImage, x: number, y: number): [number, number, number, number] {
  const p = (y * img.width + x) * 4;
  return [img.data[p], img.data[p + 1], img.data[p + 2], img.data[p + 3]];
}

/* 1. 동일한 두 이미지는 차이가 0이다. */
{
  const a = makeImage(16, 12);
  const b = makeImage(16, 12);
  const result = compareImageData(a, b, OPTIONS);
  assert.equal(result.diffPixels, 0, 'identical images must have 0 diff pixels');
  assert.equal(result.totalPixels, 16 * 12);
  assert.equal(result.diffRatio, 0);
  assert.equal(result.bounds, null, 'identical images must have no bounds');
  assert.equal(result.resized, false);
  assert.deepEqual(result.warnings, []);
}

/* 2. 1픽셀만 다르면 정확히 1 픽셀로 집계된다. */
{
  const a = makeImage(16, 12);
  const b = makeImage(16, 12);
  setPixel(b, 5, 7, [255, 255, 255, 255]);
  const result = compareImageData(a, b, OPTIONS);
  assert.equal(result.diffPixels, 1, 'single changed pixel must be counted as 1');
  assert.equal(result.totalPixels, 16 * 12);
  assert.deepEqual(result.bounds, { x: 5, y: 7, width: 1, height: 1 });
  const expectedRatio = 1 / (16 * 12);
  assert.ok(Math.abs(result.diffRatio - expectedRatio) < 1e-12, 'diff ratio must match');
}

/* 3. 임계값 경계: 차이가 임계값과 같으면 "같음", 초과하면 "다름". */
{
  const a = makeImage(4, 4, [100, 100, 100, 255]);
  const b = makeImage(4, 4, [100, 100, 100, 255]);
  setPixel(b, 1, 1, [108, 100, 100, 255]); // 차이 8 == threshold
  assert.equal(compareImageData(a, b, { threshold: 8, highlight: '#fff' }).diffPixels, 0);

  const c = makeImage(4, 4, [100, 100, 100, 255]);
  setPixel(c, 1, 1, [109, 100, 100, 255]); // 차이 9 > threshold
  assert.equal(compareImageData(a, c, { threshold: 8, highlight: '#fff' }).diffPixels, 1);

  // 임계값 0 이면 1이라도 차이로 판정된다.
  assert.equal(compareImageData(a, c, { threshold: 0, highlight: '#fff' }).diffPixels, 1);
}

/* 4. 알파 차이도 검출된다 (투명 검정 vs 불투명 검정). */
{
  const a = makeImage(4, 4, [0, 0, 0, 0]);
  const b = makeImage(4, 4, [0, 0, 0, 255]);
  const result = compareImageData(a, b, OPTIONS);
  assert.equal(result.diffPixels, 16, 'alpha difference must be detected');
}

/* 5. 사각형 영역 변경 시 경계 상자가 정확하다. */
{
  const a = makeImage(20, 20);
  const b = makeImage(20, 20);
  for (let y = 4; y < 9; y++) {
    for (let x = 6; x < 11; x++) {
      setPixel(b, x, y, [250, 250, 250, 255]);
    }
  }
  const result = compareImageData(a, b, OPTIONS);
  assert.equal(result.diffPixels, 5 * 5);
  assert.deepEqual(result.bounds, { x: 6, y: 4, width: 5, height: 5 });
}

/* 6. 크기가 다르면 정규화하여 비교하고 경고를 남긴다. */
{
  const a = makeImage(20, 20);
  const b = makeImage(10, 10);
  const result = compareImageData(a, b, OPTIONS);
  assert.equal(result.resized, true);
  assert.ok(
    result.warnings.some((w) => w.includes('크기가 달라')),
    'size mismatch must produce a warning'
  );
  assert.equal(result.totalPixels, 20 * 20, 'comparison runs at the first image size');
}

/* 7. 스케일 함수는 크기를 맞추고 픽셀 값을 보간한다. */
{
  const src = makeImage(2, 2, [0, 0, 0, 255]);
  setPixel(src, 0, 0, [200, 200, 200, 255]);
  const upscaled = scaleRgbaImage(src, 4, 4);
  assert.equal(upscaled.width, 4);
  assert.equal(upscaled.height, 4);
  assert.equal(upscaled.data.length, 4 * 4 * 4);

  const downscaled = scaleRgbaImage(src, 1, 1);
  assert.equal(downscaled.width, 1);
  assert.equal(downscaled.height, 1);

  // 동일 크기 요청 시 원본을 그대로 반환한다.
  assert.equal(scaleRgbaImage(src, 2, 2), src);

  // 단색 이미지 축소는 색을 유지한다.
  const flat = makeImage(8, 8, [12, 34, 56, 255]);
  const flatScaled = scaleRgbaImage(flat, 4, 4);
  assert.deepEqual(getPixel(flatScaled, 2, 2), [12, 34, 56, 255]);
}

/* 8. 마스크는 차이 픽셀 위치와 일치한다. */
{
  const a = makeImage(5, 3);
  const b = makeImage(5, 3);
  setPixel(b, 4, 2, [255, 255, 255, 255]);
  const { diff, result } = computeDiffMask(a, b, OPTIONS);
  assert.equal(diff.width, 5);
  assert.equal(diff.height, 3);
  assert.equal(diff.mask.length, 15);
  assert.equal(diff.mask[2 * 5 + 4], 1);
  assert.equal(result.diffPixels, 1);
}

/* 9. 임계값 정규화 */
{
  assert.equal(clampDiffThreshold(-5), 0);
  assert.equal(clampDiffThreshold(300), 255);
  assert.equal(clampDiffThreshold(12.6), 13);
  assert.equal(clampDiffThreshold(Number.NaN), DEFAULT_DIFF_THRESHOLD);
}

/* 10. 세션 메타데이터는 스토리지가 없으면 예외 없이 무시된다. */
{
  assert.doesNotThrow(() =>
    saveCompareMeta({
      mode: 'diff',
      zoom: 1,
      pan: { x: 0, y: 0 },
      syncZoom: true,
      overlayOpacity: 0.5,
      diffThreshold: 8,
      left: null,
      right: null,
    })
  );
  assert.doesNotThrow(() => clearCompareMeta());
  const loaded = loadCompareMeta();
  assert.ok(loaded === null || typeof loaded === 'object');
}

/* 11. 실제 PNG 왕복 후 비교 — 픽셀 개수가 정확히 집계되는지 확인한다. */{
  const W = 40;
  const H = 30;
  const paint = (mutate: (x: number, y: number) => boolean) => {
    const png = new PNG({ width: W, height: H });
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const idx = (W * y + x) << 2;
        png.data[idx] = x * 6;
        png.data[idx + 1] = y * 8;
        png.data[idx + 2] = 30;
        png.data[idx + 3] = 255;
        if (mutate(x, y)) {
          png.data[idx] = 255 - x * 6;
          png.data[idx + 1] = 255 - y * 8;
          png.data[idx + 2] = 200;
        }
      }
    }
    return png;
  };
  const decode = (png: PNG): RgbaImage => {
    const decoded = PNG.sync.read(PNG.sync.write(png));
    return { width: decoded.width, height: decoded.height, data: decoded.data };
  };

  const a = decode(paint(() => false));
  const b = decode(paint((x, y) => x < 4 && y < 3)); // 4x3 = 12 픽셀
  const result = compareImageData(a, b, OPTIONS);
  assert.equal(result.totalPixels, W * H);
  assert.equal(result.diffPixels, 12, 'changed rectangle must be counted exactly');
  assert.deepEqual(result.bounds, { x: 0, y: 0, width: 4, height: 3 });

  // 동일 PNG끼리 비교하면 차이가 없어야 한다.
  const same = compareImageData(a, decode(paint(() => false)), OPTIONS);
  assert.equal(same.diffPixels, 0);
}

/* 12. 드롭 / 파일 선택 공통 파일 선택 헬퍼 — 이미지만 골라낸다. */
{
  const png = new File([new Uint8Array([0x89, 0x50])], 'shot.png', { type: 'image/png' });
  const jpg = new File([new Uint8Array([0xff, 0xd8])], 'photo.JPG', { type: 'image/jpeg' });
  const txt = new File([new Uint8Array([0x61])], 'note.txt', { type: 'text/plain' });
  const noExtButImage = new File([new Uint8Array([0x89])], 'blob', { type: 'image/webp' });

  assert.deepEqual(pickImageFiles(null), []);
  assert.deepEqual(pickImageFiles(undefined), []);
  assert.deepEqual(pickImageFiles([]), []);

  const picked = pickImageFiles([png, jpg, txt, noExtButImage]);
  assert.equal(picked.length, 3, 'image files must be kept, others dropped');
  assert.deepEqual(
    picked.map((f) => f.name),
    ['shot.png', 'photo.JPG', 'blob']
  );

  // FileList 처럼 배열형(length + 인덱스)이어도 동일하게 동작해야 한다.
  const fileListLike = {
    length: 2,
    0: png,
    1: txt,
  } as unknown as FileList;
  const pickedFromList = pickImageFiles(fileListLike);
  assert.equal(pickedFromList.length, 1);
  assert.equal(pickedFromList[0].name, 'shot.png');
}

/* 13. 정규화 기준 크기 — 두 패널이 같은 크기로 표시되어야 비교가 성립한다. */
{
  // 크기가 다르면 작은 쪽 크기(축대 없음)로 맞춘다.
  const target = computeCompareTarget(
    { width: 1920, height: 1200 },
    { width: 3840, height: 2500 },
    4096
  );
  assert.equal(target.width, 1920, 'normalization must use the smaller width');
  assert.equal(target.height, 1200, 'normalization must use the smaller height');
  assert.equal(target.resized, true, 'size mismatch must be reported');

  // 크기가 같으면 그대로 유지한다.
  const same = computeCompareTarget(
    { width: 320, height: 240 },
    { width: 320, height: 240 },
    4096
  );
  assert.deepEqual(
    { width: same.width, height: same.height, resized: same.resized },
    { width: 320, height: 240, resized: false }
  );

  // 픽셀 상한을 넘으면 비율을 유지한 채 축소한다.
  const capped = computeCompareTarget(
    { width: 4000, height: 3000 },
    { width: 8000, height: 6000 },
    2048
  );
  assert.equal(capped.width, 2048);
  assert.equal(capped.height, 1536);
  assert.ok(capped.scale < 1, 'capped target must report the reduction factor');
}

console.log(
  'PASS: image diff compares pixels exactly, respects threshold bounds, detects alpha changes, ' +
    'reports change bounds, normalizes mismatched sizes, scales buffers, verifies real PNG round trips, ' +
    'filters drop/picker file lists, computes a shared comparison size, and degrades safely without session storage.'
);