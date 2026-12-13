# imgman 이미지 비교(Compare) 워크스페이스 구현 계획서

작성일: 2026-12-12
대상: React 19 + Vite + TypeScript + Tailwind v4 (`C:\20.HDev\imgman`)
상태: 구현 착수 전 검토용 계획서

---

## 1. 목표

헤더의 **비교 버튼**을 누르면 캔버스 편집 영역이 **전체 화면 이미지 비교 워크스페이스**로 전환된다.

이 워크스페이스는 **좌우 두 패널**로 구성되고, 각 패널에 사용자가 **이미지를 드래그 앤 드롭**하거나 **파일 열기**로 불러와 두 파일을 나란히(그리고 겹쳐서, 픽셀 단위로) 비교한다.

지원 비교 방식 3종:

| 모드 | 키 | 설명 |
|---|---|---|
| 병렬 (side-by-side) | `1` | 두 이미지를 좌우로 나란히 표시, 각각 확대/축소/팬 |
| 겹쳐보기 (overlay / onion skin) | `2` | 한 뷰포트에 두 이미지를 겹치고 불투명도 슬라이더로 전환 |
| 픽셀 차이 (diff) | `3` | 픽셀 단위 차이를 계산해 히트맵으로 강조하고 통계 표시 |

**기존 기능은 삭제·수정하지 않는다.** 비교 워크스페이스는 기존 캔버스 모드에 추가되는 별도의 뷰이며, 비교 모드에서 캔버스 모드로 돌아오면 요소·레이어·선택·히스토리·자동저장 상태가 그대로 유지된다.

---

## 2. 범위

### 2.1 포함

1. 헤더에 비교 버튼 추가 + 캔버스/비교 뷰 전환
2. 좌·우 슬롯 이미지 로딩: 드래그 앤 드롭 / 파일 열기 / 교체 / 비우기 / 되돌리기
3. 병렬 보기: 패널별 확대·축소·팬·화면 맞추기·100%
4. 확대/팬 동기화 토글, 좌우 이미지 교환
5. 겹쳐보기 모드 + 불투명도 슬라이더
6. 픽셀 디프: 임계값 조절, 히트맵 강조, 변경 영역 경계 상자, 차이 비율 통계
7. 크기 불일치 처리(정규화 후 비교 + 경고), 대용량 이미지 픽셀 상한
8. 반응형(모바일 세로 스택), 단축키, 접근성
9. 자동 검증 스크립트(`npm run verify:compare`)

### 2.2 제외 (이번 범위 밖)

- 프로젝트 JSON에 비교 상태를 저장 (기존 프로젝트 스키마 변경 금지)
- 비교 결과에 대한 편집(사각형 그리기, 주석, 도형 표시)
- 서버 업로드 / 클라우드 공유 / AI 유사도 판정
- EXIF·색상 프로파일 기반 물리 단위(ΔE) 비교 — 1단계는 sRGB 채널 정수 차이 기준
- 이미지 편집(자르기, 배경 제거 등) 결과를 비교 화면으로 불러오기 — 별도 요청 시 확장

---

## 3. 설계 원칙

1. **추가만, 삭제·수정 금지.** 기존 파일의 공개 함수 시그니처와 기존 동작은 바꾸지 않는다. 변경은 "prop 추가", "타입 추가", "조건부 렌더링 분기 추가"에 한정한다.
2. **캔버스 상태 완전 보존.** 뷰 전환은 컴포넌트 언마운트가 아니라 조건부 렌더링 분기로 구현해 `elements` / `layers` / `selectedElementIds` / `documentHistory` / 자동저장 상태에 손대지 않는다.
3. **순수 함수 분리.** 픽셀 비교 계산은 React 밖 `src/utils/imageDiff.ts`의 순수 함수로 구현해 Node에서 단위 검증한다.
4. **대용량 안전.** 픽셀 상한, 비동기 계산, 진행 표시로 UI 멈춤을 막는다.
5. **기존 유틸 재사용.** 중복 구현하지 않는다(`viewportFit.ts`, `gridImageLoader.ts`, `rasterExport.ts`, `useIsMobile.ts`, `ModalDialog.tsx`).
6. **접근성.** 키보드만으로 슬롯 로딩·모드 전환·줌·패널 이동을 모두 수행할 수 있다.
7. **되돌릴 수 있는 조작.** 슬롯 교체·교환·비우기는 직전 상태를 1단계 보관해 되돌릴 수 있다.

---

## 4. 화면 구조

### 4.1 레이아웃

```
┌───────────────────────────────────────────────────────────────┐
│ HeaderNavbar  (기존 그대로 + [비교] 버튼)                       │
├───────────────────────────────────────────────────────────────┤
│ 비교 도구바                                                    │
│  [병렬][겹쳐보기][디프] │ [좌우교환] [동기화] │ [−][100%][+]     │
│  [화면맞춤] [초기화]                            [캔버스로 돌아가기] │
├─────────────────────────────┬─────────────────────────────────┤
│ 좌 패널                     │ 우 패널                          │
│ ┌─────────────────────────┐ │ ┌─────────────────────────────┐ │
│ │ 파일명 · 1920×1080 · 1.2MB│ │ │ 파일명 · 1920×1080 · 1.1MB   │ │
│ │            [열기][교체][X]│ │ │            [열기][교체][X]   │ │
│ ├─────────────────────────┤ │ ├─────────────────────────────┤ │
│ │                         │ │ │                             │ │
│ │   뷰포트 (줌/팬)        │ │ │   뷰포트 (줌/팬)            │ │
│ │                         │ │ │                             │ │
│ └─────────────────────────┘ │ └─────────────────────────────┘ │
├─────────────────────────────┴─────────────────────────────────┤
│ 상태바: 경고/오류 메시지 │ 차이 12,480 / 2,073,600 px (0.60%)  │
└───────────────────────────────────────────────────────────────┘
```

- 데스크톱: `grid-cols-2` 좌우 2열, 가운데 구분선 1px
- 모바일(`useIsMobile()`): `grid-rows-2` 세로 2행, 각 패널 최소 높이 `40dvh`
- 빈 슬롯: 드롭존(점선 테두리) + "파일 열기" 버튼 + "여기에 이미지를 끌어다 놓으세요" 안내

### 4.2 모드별 뷰포트 동작

| 모드 | 좌 패널 | 우 패널 |
|---|---|---|
| 병렬 | A 이미지 | B 이미지 |
| 겹쳐보기 | A 이미지 (기준) | B 이미지 (불투명도 오버레이) |
| 디프 | A 이미지 | B 이미지 + 히트맵 오버레이 (임계값 초과 픽셀 강조) |

디프 모드에서도 두 이미지는 계속 좌우로 보여야 "어디가 다른지" 판단할 수 있으므로, 디프 히트맵은 **우 패널 위에 반투명 오버레이**로 얹는다.

---

## 5. 데이터 모델

`src/types.ts`에 **추가**한다 (기존 타입은 변경하지 않음).

```ts
export type CompareViewMode = 'side-by-side' | 'overlay' | 'diff';

export interface CompareImageSlot {
  /** 표시용 파일명 */
  name: string;
  /** 이미지 데이터 URL (data:image/...) */
  src: string;
  /** 원본 픽셀 크기 */
  naturalWidth: number;
  naturalHeight: number;
  /** 파일 크기 (바이트) */
  size: number;
  /** 로드 시각 (epoch ms) */
  loadedAt: number;
}

export interface CompareDiffOptions {
  /** 채널별 최대 절대 차이 임계값 (0~255) */
  threshold: number;
  /** 히트맵 강조 색 (CSS 색상 문자열) */
  highlight: string;
}

export interface CompareDiffResult {
  /** 실제로 비교한 픽셀 수 */
  totalPixels: number;
  /** 임계값을 초과한 픽셀 수 */
  diffPixels: number;
  /** diffPixels / totalPixels (0~1) */
  diffRatio: number;
  /** 변경 영역 경계 상자 (비교 좌표계). 없으면 null */
  bounds: { x: number; y: number; width: number; height: number } | null;
  /** 히트맵 PNG data URL */
  heatmapSrc: string | null;
  /** 크기 불일치로 정규화하여 비교했는지 */
  resized: boolean;
  /** 비교에 사용한 스케일 (원본 대비) */
  scale: number;
  /** 사용자에게 보여줄 경고 메시지 */
  warnings: string[];
}
```

### 5.1 컴포넌트 상태

`CompareWorkspace`가 소유하는 상태:

```ts
const [mode, setMode] = useState<CompareViewMode>('side-by-side');
const [left, setLeft] = useState<CompareImageSlot | null>(null);
const [right, setRight] = useState<CompareImageSlot | null>(null);
const [zoom, setZoom] = useState(1);
const [pan, setPan] = useState({ x: 0, y: 0 });
const [syncZoom, setSyncZoom] = useState(true);
const [overlayOpacity, setOverlayOpacity] = useState(0.5);
const [diffThreshold, setDiffThreshold] = useState(8);
const [diffResult, setDiffResult] = useState<CompareDiffResult | null>(null);
const [isDiffing, setIsDiffing] = useState(false);
const [slotError, setSlotError] = useState<{ left?: string; right?: string }>({});
```

---

## 6. 신규 파일

| 파일 | 역할 |
|---|---|
| `src/utils/imageDiff.ts` | 픽셀 디프 순수 함수 + 브라우저 디코딩 진입점 |
| `src/utils/compareSession.ts` | 비교 메타데이터 sessionStorage 저장/복원 |
| `src/components/CompareWorkspace.tsx` | 전체 화면 비교 워크스페이스 컨테이너 |
| `src/components/CompareSlotPanel.tsx` | 좌/우 슬롯 패널(헤더 + 드롭존 + 뷰포트) |
| `src/components/CompareToolbar.tsx` | 비교 전용 상단 도구바(모드 탭, 줌, 교환) |
| `scripts/verify-image-compare.ts` | 디프 계산 자동 검증 |

---

## 7. 기존 코드 수정 지점 (추가만)

| 파일 | 변경 내용 | 기존 동작 영향 |
|---|---|---|
| `src/types.ts` | 위 비교 타입 4종 추가 | 없음 |
| `src/components/HeaderNavbar.tsx` | `onOpenCompare?: () => void` prop 추가 + `GitCompare` 아이콘 버튼 추가 | 없음 (prop은 optional) |
| `src/App.tsx` | `viewMode` 상태, 비교 뷰 조건부 렌더링, 단축키, `isCompareOpen` 게이트 | 캔버스 모드 동작은 동일 |
| `package.json` | `verify:compare` 스크립트 추가 | 없음 |
| `src/components/ShortcutsGuideModal.tsx` | 비교 단축키 행 추가 | 기존 행 유지 |

### 7.1 App.tsx 렌더링 분기 구조

기존 `CanvasArea` 블록을 삭제·재배치하지 않고, **조건부 렌더링으로 감싼다**.

```tsx
{/* 3. Main Workspace */}
<div className="flex-1 min-h-0 flex overflow-hidden relative">
  {viewMode === 'compare' ? (
    <CompareWorkspace
      onExit={() => setViewMode('canvas')}
      /* ... */
    />
  ) : (
    <>
      {/* 기존 LayersPanel + CanvasArea 블록을 그대로 이동 */}
    </>
  )}
</div>
```

기존 `LayersPanel` / `CanvasArea` / `PropertiesPanel` JSX는 **한 글자도 바꾸지 않고** 위치만 옮긴다.

### 7.2 헤더의 캔버스 전용 컨트롤 처리

비교 모드에서는 캔버스가 보이지 않으므로, 헤더의 캔버스 전용 컨트롤(실행 취소/다시 실행/캔버스 비우기/눈금자/그리드/스냅/확대/축소/화면 맞추기/캔버스 맞추기)을 `hidden` 클래스로 감춘다.

- 핸들러, 상태, 조건부 렌더링 로직은 **일절 수정하지 않고** 컨테이너 div에 조건부 클래스만 붙인다.
- 비교 모드에서 비교용 확대/축소는 `CompareToolbar`의 자체 컨트롤로 제공한다.
- 캔버스 모드에서는 기존과 동일하게 전부 보인다.

> 이 항목은 사용자 검토 대상이다. 캔버스 전용 컨트롤을 숨기지 않고 "클릭해도 화면에 영향 없음"으로 두는 대안도 가능하다.

### 7.2.1 추가로 숨기는 캔버스 전용 영역

같은 이유로 아래 영역도 비교 모드에서 숨긴다(모두 조건부 렌더링이며 캔버스 모드에서는 그대로 나타난다).

- 상단 도구 팔레트(`Toolbar`) — 캔버스 그리기 도구 모음
- 오른쪽 속성 패널(`PropertiesPanel`) — 선택 객체 속성 편집
- 모바일 하단 플로팅 토글(레이어/속성) 및 모바일 드로어 배경

캔버스 데이터(`elements`/`layers`/히스토리/자동저장)는 이 과정에서 건드리지 않는다.

### 7.3 단축키 게이트

`src/utils/documentShortcuts.ts`의 **기존 함수 시그니처는 변경하지 않는다.**

`App.tsx`에서 별도 상태를 두어 결합한다.

```ts
const isAnyModalOpen = /* 기존 5개 모달 */;
const isCompareOpen = viewMode === 'compare';
/** 모달 또는 비교 워크스페이스가 열려 있으면 캔버스 단축키를 차단 */
const backgroundInputBlocked = isAnyModalOpen || isCompareOpen;
```

- `shouldBlockDocumentShortcut({ modalOpen: backgroundInputBlocked, ... })`
- `documentInputEnabled={!backgroundInputBlocked}`

→ 비교 모드에서 캔버스의 Delete/Undo/도구 전환 단축키가 캔버스 요소를 조작하지 않는다.

---

## 8. 이미지 로딩 흐름

### 8.1 드래그 앤 드롭

- 슬롯별 드롭존에 `onDragOver`(→ `e.preventDefault()`, `dropEffect='copy'`, `isDragOver` 상태 켜기) / `onDragLeave` / `onDrop` 핸들러
- `onDrop`에서 `e.dataTransfer.files`를 읽고 `e.dataTransfer.getData('text/plain')` 경로(파일명 텍스트 등)는 무시
- 기존 `CanvasArea`의 드롭 처리(`src/components/CanvasArea.tsx:2547`)와 `ClipboardGuideModal`의 드롭 처리(`src/components/ClipboardGuideModal.tsx:126`)와 동일한 패턴을 따른다

### 8.2 파일 열기

- 슬롯별 hidden `<input type="file" accept="image/*">` + "파일 열기" 버튼
- `e.target.value = ''` 리셋 (같은 파일 재선택 가능)

### 8.3 재사용할 로더

`src/utils/gridImageLoader.ts`의 기존 함수를 그대로 재사용한다.

| 함수 | 용도 |
|---|---|
| `isImageFile(file)` | 이미지 파일 필터 (드롭/선택 공통) |
| `readFileAsDataUrl(file)` | 파일 → data URL |
| `loadNaturalSize(src)` | 원본 픽셀 크기 |
| `readImageFile(file)` | 파일 → `{ id, name, src, naturalWidth, naturalHeight }` |
| `pickImageFiles(files)` | **신규 추가** — 드롭/파일 선택 공통: 이미지 파일만 골라낸다 |

`pickImageFiles`는 `FileList`·배열·`null`을 모두 받고 빈 배열을 돌려준다. 드롭 경로와
파일 열기 경로가 이 한 함수를 공유하므로 파일 필터 동작이 서로 어긋날 수 없다.

`CompareImageSlot`의 `size` / `loadedAt`은 호출부에서 `file.size` / `Date.now()`로 채운다.

### 8.3.1 파일 입력 컨트롤

슬롯의 "파일 열기"는 **네이티브 `<input type="file">` 을 그대로 노출**한다(Tailwind `file:` 변형으로
스타일링). 숨김(`display:none`) 대신 화면에 보이는 네이티브 컨트롤을 쓰므로:

- 스크린리더/키보드가 네이티브 파일 선택기를 그대로 사용할 수 있다.
- 자동화 도구(`upload_files` 등)가 대상 요소를 식별할 수 있다.

`label` + `htmlFor` 로 아이콘 버튼과 입력을 묶어 헤더를 깔끔하게 유지한다.

### 8.4 오류 처리

- 로딩 실패는 **토스트나 모달이 아니라 슬롯 내부**에 인라인 오류로 표시한다("파일을 읽지 못했습니다").
- `TableGridModal`의 "이미지 파일만 불러올 수 있습니다." 문구를 참고한다.
- 이미지 파싱 실패(`loadNaturalSize` reject)도 동일하게 슬롯에 표시하고 이전 이미지 유지.

### 8.5 슬롯 조작

| 동작 | 구현 |
|---|---|
| 교체 | 새 파일 로드 → 슬롯 교체. 직전 슬롯을 `undoBuffer`에 보관 |
| 비우기 | 슬롯을 `null`로. 직전 슬롯을 `undoBuffer`에 보관 |
| 되돌리기 | `undoBuffer`가 있으면 복원 |
| 좌우 교환 | `left`/`right` 스왑. 직전 상태를 `undoBuffer`에 보관 |

`undoBuffer`는 슬롯별 1단계이며 캔버스 히스토리(`useDocumentHistory`)와 **완전히 분리**된다.

---

## 9. 병렬 보기 구현

- 뷰포트: `overflow-hidden` 컨테이너 안에 `transform: translate(${pan.x}px, ${pan.y}px) scale(${zoom})` 적용된 `<img>`
- 줌: 휠 이벤트 → `clampManualZoom` (`src/utils/viewportFit.ts:38`) 재사용
- 팬: 포인터 이벤트 + `setPointerCapture`, 이미지 드래그 시 `pan` 갱신
- "화면에 맞추기": `computeViewportFit` (`src/utils/viewportFit.ts:80`) 재사용 — 패널 크기에 맞춰 zoom 계산
- "100%": `zoom = 1`, `pan = {x:0, y:0}`
- `syncZoom` ON: 좌우 패널의 zoom/pan을 동일 상태로 관리 (단일 상태 변수 사용)
- `syncZoom` OFF: 슬롯별 독립 zoom/pan 상태

---

## 10. 겹쳐보기(온션스킨) 구현

- 우 패널(또는 선택한 기준 패널) 위에 다른 이미지를 `opacity={overlayOpacity}` 오버레이로 렌더
- 불투명도 슬라이더 0~100% (0.01 단위)
- 기준 이미지 선택(왼쪽 기준 / 오른쪽 기준) 라디오 버튼
- 슬라이더 조작 중 히트맵/디프 계산은 트리거하지 않는다 (디프 모드 전용)

---

## 11. 픽셀 디프 구현

### 11.1 모듈 구조 (`src/utils/imageDiff.ts`)

순수 부분과 브라우저 전용 부분을 분리한다.

```ts
/** Node에서 검증 가능한 순수 비교 함수 (ImageData 유사 입력) */
export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}

export function compareImageData(
  a: RgbaImage,
  b: RgbaImage,
  options: CompareDiffOptions
): CompareDiffResult;

/** 브라우저 전용: data URL → ImageData (캔버스 디코딩) */
export async function decodeImageData(
  src: string,
  maxDimension: number
): Promise<RgbaImage>;

/** 브라우저 전용: 두 src 비교 */
export async function compareImages(
  srcA: string,
  srcB: string,
  options: CompareDiffOptions & { maxDimension?: number }
): Promise<CompareDiffResult>;
```

### 11.2 비교 절차

1. 두 슬롯이 모두 채워져 있어야 한다. 아니면 "두 이미지를 모두 불러오세요" 안내.
2. `decodeImageData(src, maxDimension)` — `maxDimension` 기본 **2048**
   - `new Image()` 로 로드 → 오프스크린 `<canvas>`에 `drawImage`
   - `getContext('2d', { willReadFrequently: true })`
   - 최대 축이 `maxDimension`을 넘으면 비율 유지 축소 후 디코딩
   - **data URL은 same-origin이므로 `crossOrigin` 설정이 필요 없고, `getImageData` taint 에러가 발생하지 않는다.** (외부 URL 이미지를 지원하게 될 경우 CORS 정책 확인 필요 — 이번 범위 밖)
3. **크기 정규화**
   - 두 이미지의 픽셀 크기가 다르면 **작은 쪽 크기**에 맞춰 정규화하여 비교한다.
   - 확대하지 않기 때문에 흐림이 생기지 않는다. (A 크기로 B를 확대하는 방식은 흐린 비교가 되므로 채택하지 않음)
   - `resized: true` + 경고 "두 이미지의 크기가 달라 정규화하여 비교했습니다."
   - 공통 비교 크기는 `computeCompareTarget()` 하나로 계산하며, 화면 표시 크기와 실제 비교 크기가
     항상 같도록 `compareImages()` 와 UI 가 같은 함수를 쓴다.
   - **표시 크기도 정규화 크기를 쓴다(병렬 모드 포함).** 두 패널이 같은 크기·같은 프레이밍으로
     표시되어야 같은 확대/이동 배율이 같은 영역을 가리킨다. 크기가 다르면 비교의 기본 조건이
     깨진다.
   - 화면 표시용 상한(`DISPLAY_MAX_DIMENSION = 4096`)과 디프 계산 상한(2048)은 다르지만
     정규화 좌표계는 같으므로 히트맵은 CSS 로_display 크기에 맞춰 확대되어 정확히 정렬된다.
4. **픽셀 비교**
   - `dr = |Ar - Br|`, `dg = |dg|`, `db = |db|`, `da = |dA|` 중 최댓값이 `threshold` 를 초과하면 차이 픽셀
   - 알파도 비교에 포함한다. (투명 검정 vs 불투명 검정 같은 차이를 놓치지 않기 위해)
5. **집계**
   - `totalPixels`, `diffPixels`, `diffRatio`
   - 변경 영역 경계 상자(`bounds`): 차이 픽셀의 최소/최대 x,y로 계산
6. **히트맵 생성**
   - 차이 픽셀을 `options.highlight` 색으로 채운 오프스크린 캔버스 → `toDataURL('image/png')`
   - 차이가 0이면 히트맵 없이 "두 이미지가 동일합니다" 표시

### 11.3 성능 · 안전장치

| 항목 | 값 / 처리 |
|---|---|
| 최대 축 픽셀 | 2048 (총 ~4.2M 픽셀) |
| 초과 시 | 자동 축소 후 비교 + "축소하여 비교 중" 배지 표시 |
| 계산 스레드 | 메인 스레드 + `setTimeout(0)` 양보로 UI 양보 (Web Worker는 선택적 후속) |
| 진행 표시 | `isDiffing` 동안 스피너 + "비교 중…" |
| 결과 캐시 | 슬롯(src·원본 크기) + 임계값이 같으면 재계산 없이 재사용 |

### 11.4 임계값 조절

- 임계값 슬라이더(0~255, 기본 8) 변경 시 디프 재계산
- 드래그 중 연속 재계산 방지를 위해 `requestAnimationFrame` + 최종값 1회 확정 계산

---

## 12. 단축키

기존 단축키 목록(확인 완료: `Ctrl+Z/Y/D/G`, `Ctrl+Shift+G`, `Ctrl+C/X`, 단독 `v/r/t/p/e/o/l/s/h/...`, `[` `]`)과 충돌하지 않는 것만 추가한다.

### 12.1 전역

| 단축키 | 동작 |
|---|---|
| `Ctrl/Cmd + Shift + V` | 비교 워크스페이스 진입 / 해제 (토글) |

> **계획 변경**: 초안은 `Ctrl+Shift+C` 였으나 Chrome 개발자도구의 "요소 선택" 예약 키와 충돌해
> 브라우저가 키를 가로챈다. 충돌하지 않는 `Ctrl+Shift+V` 로 확정했다.
> 단독 `c` 는 기존 단독 도구 키와 충돌할 수 있어 사용하지 않는다.
> `Ctrl+G` / `Ctrl+Shift+G`(그룹)와는 무관하다.

### 12.2 비교 모드 전용 (캔버스 모드에서는 무효)

| 단축키 | 동작 |
|---|---|
| `1` / `2` / `3` | 병렬 / 겹쳐보기 / 디프 모드 |
| `+` / `-` | 확대 / 축소 |
| `0` | 100% |
| `F` | 화면 맞추기 |
| `S` | 좌우 교환 |
| `Esc` | 캔버스 모드로 복귀 |

비교 모드에서 위 단축키가 캔버스 요소에 전달되지 않도록 `backgroundInputBlocked` 게이트로 차단하고, 비교 모드 전용 핸들러를 별도로 등록한다.

---

## 13. 반응형 · 접근성

### 13.1 반응형

- `useIsMobile()` (`src/hooks/useIsMobile.ts`) 사용 — Tailwind `md`(768px) breakpoint와 동일 기준
- 모바일: 세로 2행 스택, 각 패널 최소 높이 `40dvh`, 도구바 가로 스크롤
- 데스크톱: 좌우 2열, 가운데 구분선

### 13.2 접근성

| 요소 | 처리 |
|---|---|
| 모드 탭 | `role="tablist"` / `role="tab"` / `aria-selected` / `aria-controls` |
| 드롭존 | `role="button"`, `tabIndex={0}`, Enter/Space → 파일 열기, `aria-label="왼쪽 이미지 불러오기"` |
| 슬롯 이미지 | `alt="왼쪽 비교 이미지"` |
| 상태바 | `aria-live="polite"`로 로딩/오류/비교 결과 안내 |
| 포커스 | 비교 모드 진입 시 좌측 슬롯 "파일 열기" 버튼에 포커스 |
| 모달 | 이 기능은 모달이 아니므로 `ModalDialog.tsx`는 사용하지 않는다 (포커스 트랩/복원은 필요 없음) |

---

## 14. 상태 유지

- **슬롯 이미지**: 메모리에 유지 (현재 세션)
- **새로고침 후 복원**: `sessionStorage`에 슬롯 **메타데이터만** 저장 (파일명·원본 크기·파일 크기·모드·zoom·임계값·동기화 여부). data URL은 용량 제한이 있어 저장하지 않는다.
  - 복원 시 슬롯에 "이미지를 다시 불러오세요" 안내 표시 (파일 핸들은 보존 불가)
  - `src/utils/compareSession.ts`: `saveCompareMeta` / `loadCompareMeta` / `clearCompareMeta`
- **프로젝트 JSON 스키마는 변경하지 않는다** → 기존 프로젝트 저장/열기와 완전 호환

---

## 15. 구현 단계

### Phase 0 — 기반 (기능 없는 골격)

1. `src/types.ts`에 비교 타입 4종 추가
2. `src/utils/imageDiff.ts` 구현 (순수 함수 + 브라우저 진입점)
3. `scripts/verify-image-compare.ts` 작성 + `package.json`에 `verify:compare` 추가
4. `src/utils/compareSession.ts` 작성

**완료 기준**: `npm run verify:compare` 통과, `npm run lint` 통과

### Phase 1 — 워크스페이스 골격 + 병렬 보기

5. `CompareSlotPanel.tsx`, `CompareToolbar.tsx`, `CompareWorkspace.tsx` 생성
6. `HeaderNavbar.tsx`에 비교 버튼 추가 (`onOpenCompare` prop 추가)
7. `App.tsx`에 `viewMode` 상태 및 조건부 렌더링 분기 추가
8. 드롭존 + 파일 열기로 슬롯 채우기 / 교체 / 비우기 / 되돌리기
9. 줌 / 팬 / 화면 맞추기 / 100%
10. 좌우 교환, 헤더 캔버스 전용 컨트롤 숨김, `backgroundInputBlocked` 게이트

**완료 기준**: 비교 버튼 → 워크스페이스 진입, 드롭/파일 열기로 이미지 표시, 캔버스 복귀 시 상태 보존

### Phase 2 — 겹쳐보기 + 동기화 + 반응형 + 단축키

11. 겹쳐보기 모드 + 불투명도 슬라이더 + 기준 이미지 선택
12. 확대/팬 동기화 토글
13. 모바일 세로 스택, `CompareToolbar` 모바일 레이아웃
14. 전역 `Ctrl+Shift+C` 토글 + 비교 모드 전용 단축키 + `ShortcutsGuideModal` 안내 추가

### Phase 3 — 픽셀 디프

15. 디프 계산 실행 + 히트맵 오버레이 + 통계 표시
16. 임계값 슬라이더 + 결과 캐시
17. 크기 불일치 정규화 + 경고, 대용량 축소 배지

### Phase 4 — 마감

18. 히트맵 PNG 저장 (`downloadDataUrl` — `src/utils/rasterExport.ts:145` 재사용)
19. `sessionStorage` 메타데이터 저장/복원
20. `npm run lint` / `npm run build` / `npm run verify:compare` 통과
21. 기존 기능 회귀 점검 + 결과 보고서 작성

---

## 16. 수용 조건

### 16.1 기능

1. `비교` 버튼 클릭 시 캔버스 편집 영역이 전체 화면 비교 워크스페이스로 전환된다.
2. "캔버스로 돌아가기"로 복귀 시 요소·레이어·선택·히스토리·자동저장이 그대로 유지된다.
3. 좌/우 패널 각각에 파일을 드래그 앤 드롭하면 해당 슬롯에 이미지가 표시된다.
4. 좌/우 패널 각각의 "파일 열기"로 파일 선택 대화상자를 열면 동일하게 로드된다.
5. 이미지 교체가 가능하고, 직전 상태를 "되돌리기"로 복구할 수 있다.
6. 슬롯 비우기와 좌우 교환이 동작한다.
7. 병렬 모드에서 두 이미지가 좌우로 나란히 표시되고, 각각 확대·축소·팬·화면 맞추기가 동작한다.
8. `동기화` ON에서 한쪽의 확대/축소가 다른 쪽에 동일하게 반영된다.
9. 겹쳐보기 모드에서 불투명도 슬라이더로 두 이미지를 겹쳐 볼 수 있다.
10. 디프 모드에서 **동일한 두 이미지의 차이 비율이 0.00%**로 표시되고, 히트맵 없이 "두 이미지가 동일합니다"가 표시된다.
11. 디프 모드에서 **1픽셀만 다른 이미지**의 차이 픽셀 수가 정확히 `1`로 집계된다.
12. 디프 모드에서 차이 영역이 히트맵으로 강조되고, 변경 영역 경계 상자가 표시된다.
13. 두 이미지 크기가 다르면 정규화 후 비교되고 "크기가 달라 정규화하여 비교" 경고가 표시된다.
14. 이미지 로딩 실패 시 슬롯 안에 오류 메시지가 표시되고 이전 이미지가 유지된다.
15. 디프 계산 중 UI가 멈추지 않고 진행 표시가 나타난다.

### 16.2 비파괴성 (기존 기능 보존)

16. 비교 모드에서 캔버스 단축키(Delete, Undo, 도구 전환 등)가 캔버스 요소를 조작하지 않는다.
17. 캔버스 모드에서 기존 헤더 버튼, 단축키, 레이어/속성 패널, 내보내기, 프로젝트 저장/열기가 기존과 동일하게 동작한다.
18. 프로젝트 JSON 스키마가 변경되지 않아 기존 프로젝트 파일이 그대로 열린다.
19. 기존 모듈의 공개 함수 시그니처가 변경되지 않는다.

### 16.3 품질

20. `npm run lint`가 통과한다.
21. `npm run build`가 통과한다.
22. `npm run verify:compare`가 통과한다 (동일 이미지 0%, 1픽셀 차이 정확히 1, 임계값 경계 동작, 경계 상자 계산).
23. 모바일 폭에서 워크스페이스가 세로로 쌓이고 두 패널 모두 접근 가능하다.
24. 키보드만으로 이미지 로딩·모드 전환·줌이 가능하다.

---

## 17. 리스크와 대응

| 리스크 | 영향 | 대응 |
|---|---|---|
| 대용량 이미지 디프 계산으로 UI 멈춤 | 중간 | 픽셀 상한(축 2048) + 비동기 계산 + 진행 표시 + `setTimeout` 양보 |
| 대용량 data URL로 메모리 증가 | 중간 | 슬롯 교체/비우기 시 이전 참조 해제. 대용량(>8MP)만 `URL.createObjectURL` 전환 검토 |
| `getImageData` taint 에러 | 높음 | data URL만 사용하므로 발생하지 않음. 외부 URL 지원 시 CORS 확인 필요(본 범위 밖) |
| 색상 차이 판정이主观적 | 낮음 | 임계값 슬라이더로 사용자가 조절. 통계는 참고용임을 UI에 명시 |
| 크기가 다른 두 이미지 비교 | 중간 | 정규화 후 비교 + 경고. "겹치는 영역만 비교" 옵션은 범위 밖 |
| Web Worker 미도입 시 계산 지연 | 낮음 | 1단계는 동기+양보로 충분. 대용량에서 체감되면 Phase 3 후속으로 분리 |
| 기존 캔버스 기능 회귀 | 높음 | 비교는 조건부 렌더링 분기만 추가. 기존 JSX·핸들러·상태는 변경하지 않고 회귀 점검 수행 |
| 헤더 컨트롤 숨김에 대한 사용자 불만 | 낮음 | 7.2절의 대안(숨기지 않음)을 검토 항목으로 명시. 비교 모드 전용 줌 컨트롤이 도구바에 있음 |
| 프로젝트 스키마 호환 | 높음 | 스키마 무변경. 비교 상태는 sessionStorage로 분리 |

---

## 18. 작업 방식

1. 기존 파일의 공개 함수 시그니처를 바꾸지 않는다. 필요한 변경은 prop 추가·타입 추가·JSX 분기 추가뿐이다.
2. 기존 공개 함수의 호출부를 모두 검색한 뒤 시그니처를 변경한다 (이 계획에서는 변경 대상이 아니다 — 변경이 필요해지면 먼저 검색으로 영향 범위를 확인한다).
3. Phase마다 `npm run lint`를 통과시킨 뒤 다음 Phase로 넘어간다.
4. 큰 일괄 재작성보다 작은 단계로 구현하고 각 단계마다 타입을 검사한다.
5. 기존 사용자 변경을 되돌리거나 수정하지 않는다.
6. 테스트 픽스처 파일은 `tests/`에 두고 원본 파일을 변경하지 않는다.
7. 구현 완료 후 변경 파일, 설계 선택, 테스트 결과, 남은 제한을 보고한다.

---

## 19. 참고 위치

| 용도 | 경로 |
|---|---|
| 헤더(비교 버튼 추가 위치) | `src/components/HeaderNavbar.tsx:134-193` |
| 모달/패널 렌더링 관례 | `src/components/ModalDialog.tsx`, `src/components/TableGridModal.tsx` |
| 이미지 로더 재사용 | `src/utils/gridImageLoader.ts` |
| 줌/화면맞춤 재사용 | `src/utils/viewportFit.ts` |
| 캔버스 드롭 처리 관례 | `src/components/CanvasArea.tsx:2547` |
| 단축키 게이트 | `src/utils/documentShortcuts.ts`, `src/App.tsx:2595-2875` |
| 모바일 판정 | `src/hooks/useIsMobile.ts` |
| 파일 다운로드 | `src/utils/rasterExport.ts:145` |
| 검증 스크립트 관례 | `scripts/verify-image-fit.ts`, `scripts/run-node-esm.mjs` |

---

## 20. 구현 결과 (2026-12-12)

### 20.1 추가된 파일

| 파일 | 내용 |
|---|---|
| `src/utils/imageDiff.ts` | 픽셀 비교 순수 함수 + 브라우저 디코딩 + 히트맵 렌더링 |
| `src/utils/compareSession.ts` | 비교 메타데이터 sessionStorage 저장/복원 |
| `src/components/CompareWorkspace.tsx` | 비교 워크스페이스 컨테이너 (상태·단축키·디프 실행) |
| `src/components/CompareSlotPanel.tsx` | 좌/우 슬롯 패널 (헤더·드롭존·뷰포트) |
| `src/components/CompareToolbar.tsx` | 비교 전용 도구바 (모드 탭·줌·교환·슬라이더) |
| `scripts/verify-image-compare.ts` | 자동 검증 스크립트 (`npm run verify:compare`) |
| `scripts/make-compare-fixtures.ts` | 검증용 픽스처 생성기 |

### 20.2 수정한 파일 (모두 추가적 변경)

| 파일 | 변경 |
|---|---|
| `src/types.ts` | 비교 타입 4종 추가 |
| `src/components/HeaderNavbar.tsx` | 비교 버튼 추가, 캔버스 전용 컨트롤 비교 모드에서 숨김 |
| `src/components/ShortcutsGuideModal.tsx` | 비교 단축키 5행 추가 (기존 행 유지) |
| `src/App.tsx` | `viewMode` 상태, 비교 뷰 분기, `backgroundInputBlocked` 게이트, 전역 단축키 |
| `src/utils/gridImageLoader.ts` | `pickImageFiles()` 추가 |
| `package.json` | `verify:compare` 스크립트 추가 |

### 20.3 계획 대비 변경 사항

1. **단축키 `Ctrl+Shift+C` → `Ctrl+Shift+V`**
   Chrome 개발자도구가 `Ctrl+Shift+C` 를 "요소 선택"으로 예약하고 있어 키가 브라우저에 가로채인다.
2. **크기 정규화 방향을 "작은 쪽 크기"로 변경**
   A 크기로 B 를 확대하면 흐린 비교가 되므로, 두 이미지 중 작은 크기에 맞춰 **확대 없이** 정규화한다.
   화면 표시 크기와 비교 크기를 `computeCompareTarget()` 하나로 통일해 히트맵 정렬을 보장한다.
3. **알파 채널을 비교에 포함**
   "투명 검정 vs 불투명 검정" 같은 차이를 놓치지 않기 위해 R/G/B/A 중 최대 차이로 판정한다.
4. **비교 모드에서 캔버스 전용 영역 추가 숨김**
   `Toolbar`, `PropertiesPanel`, 모바일 플로팅 토글도 함께 숨긴다(§7.2.1).
5. **파일 입력을 네이티브 가시 컨트롤로 노출**
   숨김(`display:none`) 대신 `file:` 변형으로 스타일링한 네이티브 파일 입력을 노출한다(§8.3.1).
6. **두 패널은 항상 같은 크기로 정규화해 표시한다 (2026-12-12 추가)**
   초안은 겹쳐보기/차이 모드에서만 정규화 크기를 썼다. 병렬 모드에서 크기가 다른 두 이미지는
   같은 확대 배율에도 화면상 크기가 달라(예: 1920×1200 vs 3840×2500 → 좌우 2배 차이) 비교가
   성립하지 않았다. 이제 **두 이미지가 모두 로드되면 모든 모드에서** 작은 쪽 크기 기준으로
   정규화해 표시한다.
7. **`max-w-none` 적용 — 이미지 정방향 왜곡 수정 (2026-12-12 추가)**
   Tailwind Preflight 의 `img { max-width: 100% }` 때문에 이미지 너비가 패널 폭으로 잘리고
   높이는 그대로 남아 **가로로 눌린(비정상 비율) 이미지**가 렌더링되고 있었다.
   비교 슬롯의 이미지/오버레이/히트맵 `<img>` 에 `max-w-none` 을 적용해 지정한 크기가 그대로
   반영되도록 했다.

### 20.4 검증 결과

| 항목 | 결과 |
|---|---|
| `npm run lint` | 통과 |
| `npm run build` | 통과 |
| `npm run verify:compare` | 통과 (12개 테스트 블록) |
| 브라우저 실동작 | 아래 표 참조 |

브라우저 실동작 확인 기록:

| 시나리오 | 결과 |
|---|---|
| 비교 버튼 → 워크스페이스 진입 | 정상 (헤더 캔버스 전용 컨트롤 자동 숨김) |
| 파일 열기로 좌·우 슬롯 이미지 로드 | 정상 (`compare-a.png` / `compare-b.png`, 320×240 표시) |
| 로드 후 자동 화면 맞춤 | 정상 (배율 187% 산출) |
| 병렬 보기 | 정상 |
| 겹쳐보기 + 불투명도 50% | 정상 (좌상단 영역이 반투명 합성) |
| 픽셀 차이 — 다른 두 이미지 | `차이 101 / 76,800 px (0.13%)`, `변경 영역 201×121 @ (0,0)` (설계값과 일치) |
| 픽셀 차이 — 동일한 두 이미지 | `두 이미지가 동일합니다.` + `차이 0 / 76,800 px (0.00%)` |
| 크기 불일치 (320×240 vs 160×120) | `두 이미지의 크기가 달라 정규화하여 비교했습니다.` + `큰 이미지를 축소하여 비교했습니다.` 경고 표시 |
| 크기 불일치 (1920×1200 vs 3840×2500) | 두 패널이 **동일 크기·동일 비율**로 표시 (배율 31%에서 양쪽 모두 598×375px), 상태바에 `두 이미지의 크기가 달라 1920×1200 기준으로 맞추어 비교합니다` 표시 |
| 이미지 정방향 유지 | `max-w-none` 적용 후 이미지 왜곡 없음 (비교 슬롯 이미지 폭=패널폭 잘림 현상 해소) |
| 겹쳐보기 — 크기 불일치 이미지 | 50% 불투명도에서 두 이미지 정확히 겹침 |
| 히트맵 오버레이 | 우 패널 좌상단 강조 표시 확인 |
| 좌우 이미지 교환 | 정상 |
| 슬롯 비우기 → 되돌리기 | 정상 |
| 캔버스로 돌아가기 | 정상 (캔버스 UI 전체 복원, 상태 유지) |
| `Ctrl+Shift+V` 진입/해제 | 정상 |
| 비교 모드 `1`/`2`/`3`/`Esc` | 정상 |
| 새로고침 후 세션 복원 | 정상 (`이전 세션의 이미지 정보를 복원했습니다.` 안내 + 모드/설정 복원) |
| 단축키 안내 모달 | 기존 항목 유지 + 비교 항목 5개 추가 |

### 20.5 남은 제약

1. **드롭 경로의 OS 파일 드롭 자체는 헤드리스 환경에서 재현하지 못했다.**
   파일 열기 경로와 드롭 경로는 `pickImageFiles()` → `onFiles()` → `loadIntoSlot()` 체인을 공유하며,
   파일 필터 로직은 `verify:compare` 로 자동 검증된다. 다만 `e.dataTransfer.files` 에서 OS 파일이
   넘어오는 마지막 한 줄은 헤드리스 브라우저에서 실제 드롭을 재현할 수 없어 검증하지 못했다.
2. **모바일(768px 미만) 세로 스택 레이아웃은 코드 경로로만 구현했고 실제 렌더링은 확인하지 못했다.**
3. **헤더 가로 스크롤** — 원본에서도 `단축키 안내` 버튼이 22px 밀려 화면 밖에 있었고,
   비교 버튼 추가로 66px가 되었다. 헤더가 `overflow-x-auto` 이므로 스크롤하면 보이나,
   좁은 화면에서는 발견성이 떨어진다. 헤더 레이아웃 변경은 "기존 기능 수정 금지" 범위를 넘으므로
   손대지 않았다.
4. **대용량 이미지의 디프 계산은 메인 스레드에서 수행한다.** 2048 축 상한으로 제한하고 있지만,
   매우 큰 이미지에서는 Web Worker 분리가 필요하다.
