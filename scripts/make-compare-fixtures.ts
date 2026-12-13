/**
 * 이미지 비교 기능 검증용 픽스처 생성기.
 *
 * - compare-a.png / compare-b.png: 크기가 같고 일부 픽셀만 다른 두 이미지
 * - compare-same.png: compare-a.png 와 완전히 동일한 이미지
 * - compare-small.png: 크기가 다른 작은 이미지 (크기 불일치 경고 확인용)
 */
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const outDir = path.resolve('tests');
fs.mkdirSync(outDir, { recursive: true });

const W = 320;
const H = 240;

function makePng(width: number, height: number, painter: (x: number, y: number) => number[]): PNG {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (width * y + x) << 2;
      const [r, g, b, a] = painter(x, y);
      png.data[idx] = r;
      png.data[idx + 1] = g;
      png.data[idx + 2] = b;
      png.data[idx + 3] = a;
    }
  }
  return png;
}

const base = (x: number, y: number): number[] => {
  const r = Math.round((x / (W - 1)) * 255);
  const g = Math.round((y / (H - 1)) * 255);
  const b = (x >> 4) % 2 === 0 ? 40 : 200;
  return [r, g, b, 255];
};

const a = makePng(W, H, base);
fs.writeFileSync(path.join(outDir, 'compare-a.png'), PNG.sync.write(a));

// B는 좌측 상단 10x10 영역과 몇 픽셀만 다르다.
const b = makePng(W, H, (x, y) => {
  const [r, g, bl, al] = base(x, y);
  if (x < 10 && y < 10) return [255 - r, 255 - g, 255 - bl, al];
  if (x === 200 && y === 120) return [0, 255, 0, al];
  return [r, g, bl, al];
});
fs.writeFileSync(path.join(outDir, 'compare-b.png'), PNG.sync.write(b));

// A와 완전히 동일
fs.writeFileSync(path.join(outDir, 'compare-same.png'), PNG.sync.write(a));

// 크기가 다른 이미지 (160x120)
const small = makePng(160, 120, (x, y) => {
  const r = Math.round((x / 159) * 255);
  const g = Math.round((y / 119) * 255);
  return [r, g, 90, 255];
});
fs.writeFileSync(path.join(outDir, 'compare-small.png'), PNG.sync.write(small));

// 크기 불일치 재현용 — 1920x1200 과 3840x2500 (서로 비율이 다르다)
const bigA = makePng(1920, 1200, (x, y) => {
  const r = Math.round((x / 1919) * 255);
  const g = Math.round((y / 1199) * 255);
  return [r, g, 70, 255];
});
fs.writeFileSync(path.join(outDir, 'compare-1920x1200.png'), PNG.sync.write(bigA));

const bigB = makePng(3840, 2500, (x, y) => {
  const r = Math.round((x / 3839) * 255);
  const g = Math.round((y / 2499) * 255);
  return [r, g, 70, 255];
});
fs.writeFileSync(path.join(outDir, 'compare-3840x2500.png'), PNG.sync.write(bigB));

console.log(
  'fixtures written to tests/: compare-a.png, compare-b.png, compare-same.png, compare-small.png, ' +
    'compare-1920x1200.png, compare-3840x2500.png'
);
