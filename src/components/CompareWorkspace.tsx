import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Download, Loader2 } from 'lucide-react';
import type { CompareDiffResult, CompareImageSlot, CompareViewMode } from '../types';
import { useIsMobile } from '../hooks/useIsMobile';
import { isImageFile, readImageFile } from '../utils/gridImageLoader';
import { isEditableTarget } from '../utils/documentShortcuts';
import {
  DEFAULT_DIFF_HIGHLIGHT,
  DEFAULT_DIFF_THRESHOLD,
  compareImages,
  computeCompareTarget,
} from '../utils/imageDiff';
import { downloadDataUrl } from '../utils/rasterExport';
import {
  loadCompareMeta,
  saveCompareMeta,
  type CompareSlotMeta,
} from '../utils/compareSession';
import { computeViewportFit } from '../utils/viewportFit';
import { CompareSlotPanel, DEFAULT_COMPARE_VIEWPORT, type CompareViewport } from './CompareSlotPanel';
import { CompareToolbar } from './CompareToolbar';

interface CompareWorkspaceProps {
  /** 캔버스 편집 모드로 돌아가기 */
  onExit: () => void;
}

const FIT_PADDING = 16;

/**
 * 화면 표시용 정규화 크기의 최대 축 픽셀.
 * 디프 계산 상한(2048)과 달리 화면 표시는 원본 해상도를 최대한 유지한다.
 */
const DISPLAY_MAX_DIMENSION = 4096;

/** src 문자열에서 값 변경을 감지하기 위한 저렴한 해시 */
function hashSrc(src: string): string {
  let h = 2166136261;
  for (let i = 0; i < src.length; i += 7) {
    h ^= src.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${(h >>> 0).toString(36)}:${src.length}`;
}

function slotToMeta(slot: CompareImageSlot | null): CompareSlotMeta | null {
  if (!slot) return null;
  return {
    name: slot.name,
    naturalWidth: slot.naturalWidth,
    naturalHeight: slot.naturalHeight,
    size: slot.size,
    loadedAt: slot.loadedAt,
  };
}

export const CompareWorkspace: React.FC<CompareWorkspaceProps> = ({ onExit }) => {
  const isMobile = useIsMobile();

  const [mode, setMode] = useState<CompareViewMode>('side-by-side');
  const [left, setLeft] = useState<CompareImageSlot | null>(null);
  const [right, setRight] = useState<CompareImageSlot | null>(null);
  const [errors, setErrors] = useState<{ left: string | null; right: string | null }>({
    left: null,
    right: null,
  });
  /** 되돌리기 버퍼 — undefined = 되돌릴 없음, null = 비운 상태로 복구 */
  const [undoLeft, setUndoLeft] = useState<CompareImageSlot | null | undefined>(undefined);
  const [undoRight, setUndoRight] = useState<CompareImageSlot | null | undefined>(undefined);

  const [viewports, setViewports] = useState<{ left: CompareViewport; right: CompareViewport }>({
    left: DEFAULT_COMPARE_VIEWPORT,
    right: DEFAULT_COMPARE_VIEWPORT,
  });
  const [syncZoom, setSyncZoom] = useState(true);
  const [overlayOpacity, setOverlayOpacity] = useState(0.5);
  const [diffThreshold, setDiffThreshold] = useState(DEFAULT_DIFF_THRESHOLD);

  const [diffResult, setDiffResult] = useState<CompareDiffResult | null>(null);
  const [diffError, setDiffError] = useState<string | null>(null);
  const [isDiffing, setIsDiffing] = useState(false);

  const [panelSize, setPanelSize] = useState({ width: 0, height: 0 });
  const [fitNonce, setFitNonce] = useState(0);
  const [restoredNotice, setRestoredNotice] = useState<string | null>(null);

  const loadSeqRef = useRef(0);

  /* -------------------------------------------------- 세션 복원 */
  useEffect(() => {
    const meta = loadCompareMeta();
    if (!meta) return;
    setMode(meta.mode);
    setSyncZoom(meta.syncZoom);
    setOverlayOpacity(meta.overlayOpacity);
    setDiffThreshold(meta.diffThreshold);
    if (meta.left || meta.right) {
      setRestoredNotice('이전 세션의 이미지 정보를 복원했습니다. 이미지를 다시 불러오세요.');
    }
  }, []);

  /* -------------------------------------------------- 세션 저장 */
  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveCompareMeta({
        mode,
        zoom: viewports.left.zoom,
        pan: viewports.left.pan,
        syncZoom,
        overlayOpacity,
        diffThreshold,
        left: slotToMeta(left),
        right: slotToMeta(right),
      });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [mode, viewports.left, syncZoom, overlayOpacity, diffThreshold, left, right]);

  /**
   * 화면 표시용 정규화 크기.
   *
   * 두 이미지가 모두 올라오면 **항상** 같은 크기로 맞춘다. 크기가 다르면 비교의
   * 기본 조건(같은 배율 · 같은 프레이밍)이 깨져, 같은 확대/이동 배율이 같은 영역을
   * 가리키지 못하기 때문이다. 작은 쪽 크기 기준(확대 없음)으로 맞춘다.
   */
  const displayTarget = useMemo(() => {
    if (!left || !right) return null;
    return computeCompareTarget(
      { width: left.naturalWidth, height: left.naturalHeight },
      { width: right.naturalWidth, height: right.naturalHeight },
      DISPLAY_MAX_DIMENSION
    );
  }, [left, right]);

  const leftDisplaySize = useMemo(() => {
    if (!left) return null;
    if (displayTarget) {
      return { width: displayTarget.width, height: displayTarget.height };
    }
    return { width: left.naturalWidth, height: left.naturalHeight };
  }, [left, displayTarget]);

  const rightDisplaySize = useMemo(() => {
    if (!right) return null;
    if (displayTarget) {
      return { width: displayTarget.width, height: displayTarget.height };
    }
    return { width: right.naturalWidth, height: right.naturalHeight };
  }, [right, displayTarget]);

  /** 두 이미지 크기가 다를 때 사용자에게 보여줄 안내 */
  const sizeNotice = useMemo(() => {
    if (!left || !right || !displayTarget) return null;
    if (
      left.naturalWidth === right.naturalWidth &&
      left.naturalHeight === right.naturalHeight
    ) {
      return null;
    }
    return `두 이미지의 크기가 달라 ${displayTarget.width}×${displayTarget.height} 기준으로 맞추어 비교합니다`;
  }, [left, right, displayTarget]);

  /* -------------------------------------------------- 뷰포트 */
  const updateViewport = useCallback(
    (side: 'left' | 'right', next: CompareViewport) => {
      setViewports((prev) => {
        if (syncZoom) return { left: next, right: next };
        return { ...prev, [side]: next };
      });
    },
    [syncZoom]
  );

  const applyZoom = useCallback(
    (factor: number) => {
      setViewports((prev) => {
        const current = prev.left.zoom;
        const nextZoom = Math.min(4, Math.max(0.01, current * factor));
        if (nextZoom === current) return prev;
        const next = { zoom: nextZoom, pan: { ...prev.left.pan } };
        return syncZoom ? { left: next, right: next } : { ...prev, left: next };
      });
    },
    [syncZoom]
  );

  const zoomIn = useCallback(() => applyZoom(1.1), [applyZoom]);
  const zoomOut = useCallback(() => applyZoom(1 / 1.1), [applyZoom]);

  const zoomReset = useCallback(() => {
    const next = { zoom: 1, pan: { x: 0, y: 0 } };
    setViewports({ left: next, right: next });
  }, []);

  /** 화면에 맞추기 — 두 패널에 같은 배율을 적용한다. */
  const fitToScreen = useCallback(() => {
    if (panelSize.width <= 0 || panelSize.height <= 0) return;
    const sizes: { width: number; height: number }[] = [];
    if (leftDisplaySize) sizes.push(leftDisplaySize);
    if (rightDisplaySize) sizes.push(rightDisplaySize);
    if (sizes.length === 0) return;
    const target = sizes.reduce(
      (acc, s) => ({
        width: Math.max(acc.width, s.width),
        height: Math.max(acc.height, s.height),
      }),
      { width: 1, height: 1 }
    );
    const { zoom, pan } = computeViewportFit({
      viewportWidth: panelSize.width,
      viewportHeight: panelSize.height,
      canvasWidth: target.width,
      canvasHeight: target.height,
      showRulers: false,
      padding: FIT_PADDING,
    });
    const next = { zoom, pan: { x: pan.x + FIT_PADDING, y: pan.y + FIT_PADDING } };
    setViewports({ left: next, right: next });
  }, [panelSize, leftDisplaySize, rightDisplaySize]);

  /* 이미지 로드/교체 후 자동 화면 맞춤 */
  useEffect(() => {
    if (fitNonce === 0) return;
    if (panelSize.width <= 0) return;
    fitToScreen();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitNonce]);

  /* -------------------------------------------------- 슬롯 로딩 */
  const loadIntoSlot = useCallback(
    async (side: 'left' | 'right', files: File[]) => {
      const imageFiles = files.filter(isImageFile);
      if (imageFiles.length === 0) {
        setErrors((prev) => ({ ...prev, [side]: '이미지 파일만 불러올 수 있습니다.' }));
        return;
      }
      try {
        const loaded = await readImageFile(imageFiles[0]);
        loadSeqRef.current += 1;
        const slot: CompareImageSlot = {
          name: loaded.name,
          src: loaded.src,
          naturalWidth: loaded.naturalWidth,
          naturalHeight: loaded.naturalHeight,
          size: imageFiles[0].size,
          loadedAt: Date.now(),
        };
        const seq = loadSeqRef.current;
        setErrors((prev) => ({ ...prev, [side]: null }));
        setRestoredNotice(null);
        if (side === 'left') {
          setUndoLeft(left);
          setLeft(slot);
        } else {
          setUndoRight(right);
          setRight(slot);
        }
        void seq;
        setFitNonce((n) => n + 1);
      } catch {
        setErrors((prev) => ({
          ...prev,
          [side]: '파일을 읽지 못했습니다. 다른 이미지를 시도해 보세요.',
        }));
      }
    },
    [left, right]
  );

  const clearSlot = useCallback(
    (side: 'left' | 'right') => {
      if (side === 'left') {
        setUndoLeft(left);
        setLeft(null);
      } else {
        setUndoRight(right);
        setRight(null);
      }
      setErrors((prev) => ({ ...prev, [side]: null }));
    },
    [left, right]
  );

  const undoSlot = useCallback((side: 'left' | 'right') => {
    if (side === 'left') {
      if (undoLeft === undefined) return;
      setLeft(undoLeft);
      setUndoLeft(undefined);
    } else {
      if (undoRight === undefined) return;
      setRight(undoRight);
      setUndoRight(undefined);
    }
    setFitNonce((n) => n + 1);
  }, [undoLeft, undoRight]);

  const swapSlots = useCallback(() => {
    setUndoLeft(left);
    setUndoRight(right);
    setLeft(right);
    setRight(left);
    setFitNonce((n) => n + 1);
  }, [left, right]);

  /* -------------------------------------------------- 픽셀 디프 */
  const diffKey = useMemo(() => {
    if (mode !== 'diff' || !left || !right) return null;
    return `${hashSrc(left.src)}|${hashSrc(right.src)}|${diffThreshold}`;
  }, [mode, left, right, diffThreshold]);

  useEffect(() => {
    if (!diffKey || !left || !right) {
      setDiffResult(null);
      setDiffError(null);
      setIsDiffing(false);
      return;
    }
    let cancelled = false;
    setIsDiffing(true);
    setDiffError(null);
    const timer = window.setTimeout(() => {
      compareImages(left.src, right.src, {
        threshold: diffThreshold,
        highlight: DEFAULT_DIFF_HIGHLIGHT,
      })
        .then((result) => {
          if (!cancelled) setDiffResult(result);
        })
        .catch(() => {
          if (!cancelled) {
            setDiffResult(null);
            setDiffError('비교에 실패했습니다. 다른 이미지를 시도해 보세요.');
          }
        })
        .finally(() => {
          if (!cancelled) setIsDiffing(false);
        });
    }, 120);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [diffKey, left, right, diffThreshold]);

  /* -------------------------------------------------- 단축키 */
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return;
      const key = e.key;
      if (key === 'Escape') {
        e.preventDefault();
        onExit();
        return;
      }
      if (key === '1') {
        setMode('side-by-side');
        return;
      }
      if (key === '2') {
        setMode('overlay');
        return;
      }
      if (key === '3') {
        setMode('diff');
        return;
      }
      if (key === '+' || key === '=') {
        zoomIn();
        return;
      }
      if (key === '-' || key === '_') {
        zoomOut();
        return;
      }
      if (key === '0') {
        zoomReset();
        return;
      }
      const lower = key.toLowerCase();
      if (lower === 'f') {
        fitToScreen();
        return;
      }
      if (lower === 's') {
        swapSlots();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onExit, zoomIn, zoomOut, zoomReset, fitToScreen, swapSlots]);

  /* -------------------------------------------------- 상태바 메시지 */
  const statusMessage = useMemo(() => {
    if (diffError) return diffError;
    // 디프 결과가 있으면 세션 복원 안내보다 우선한다.
    if (mode === 'diff') {
      if (!left || !right) return '두 이미지를 모두 불러오면 픽셀 차이를 계산합니다.';
      if (isDiffing) return '픽셀 차이를 계산하는 중…';
      if (diffResult) {
        return diffResult.diffPixels === 0 ? '두 이미지가 동일합니다.' : null;
      }
      return null;
    }
    if (restoredNotice) return restoredNotice;
    if (!left && !right) return '좌우 패널에 이미지를 불러오세요 (드래그 앤 드롭 또는 파일 열기).';
    if (!left) return '왼쪽 이미지를 불러오세요.';
    if (!right) return '오른쪽 이미지를 불러오세요.';
    return null;
  }, [diffError, restoredNotice, mode, left, right, isDiffing, diffResult]);

  const warnings = diffResult?.warnings ?? [];

  const overlayForRight =
    mode === 'overlay' && left && right ? { src: left.src, opacity: overlayOpacity } : null;

  const handleSaveHeatmap = useCallback(() => {
    if (!diffResult?.heatmapSrc) return;
    downloadDataUrl(diffResult.heatmapSrc, `imgman-diff-${Date.now()}.png`);
  }, [diffResult]);

  const displayZoom = viewports.left.zoom;

  return (
    <div className="flex flex-col min-w-0 min-h-0 h-full bg-stone-950">
      <CompareToolbar
        mode={mode}
        onModeChange={setMode}
        zoom={displayZoom}
        onZoomIn={zoomIn}
        onZoomOut={zoomOut}
        onZoomReset={zoomReset}
        onFit={fitToScreen}
        syncZoom={syncZoom}
        onSyncZoomChange={setSyncZoom}
        onSwap={swapSlots}
        overlayOpacity={overlayOpacity}
        onOverlayOpacityChange={setOverlayOpacity}
        diffThreshold={diffThreshold}
        onDiffThresholdChange={setDiffThreshold}
        onExit={onExit}
      />

      {/* 좌우 패널 */}
      <div
        className={`flex-1 min-h-0 grid gap-px bg-stone-800 ${
          isMobile ? 'grid-rows-2 grid-cols-1' : 'grid-cols-2 grid-rows-1'
        }`}
      >
        <CompareSlotPanel
          side="left"
          title="왼쪽"
          slot={left}
          error={errors.left}
          canUndo={undoLeft !== undefined}
          onFiles={(files) => void loadIntoSlot('left', files)}
          onClear={() => clearSlot('left')}
          onUndo={() => undoSlot('left')}
          viewport={viewports.left}
          onViewportChange={(v) => updateViewport('left', v)}
          onSizeChange={(size) => setPanelSize(size)}
          displaySize={leftDisplaySize}
          overlay={null}
          heatmap={null}
          isBusy={mode === 'diff' && isDiffing}
        />
        <CompareSlotPanel
          side="right"
          title="오른쪽"
          slot={right}
          error={errors.right}
          canUndo={undoRight !== undefined}
          onFiles={(files) => void loadIntoSlot('right', files)}
          onClear={() => clearSlot('right')}
          onUndo={() => undoSlot('right')}
          viewport={viewports.right}
          onViewportChange={(v) => updateViewport('right', v)}
          displaySize={rightDisplaySize}
          overlay={overlayForRight}
          heatmap={mode === 'diff' ? diffResult?.heatmapSrc ?? null : null}
          isBusy={mode === 'diff' && isDiffing}
        />
      </div>

      {/* 상태바 */}
      <div
        aria-live="polite"
        className="flex items-center gap-2 px-2 md:px-3 py-1.5 bg-stone-900/70 border-t border-stone-800 text-[11px] text-stone-400 shrink-0 min-h-[30px] overflow-x-auto no-scrollbar-mobile"
      >
        {isDiffing ? <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" /> : null}
        {statusMessage ? (
          <span className="shrink-0">{statusMessage}</span>
        ) : null}
        {mode !== 'diff' && sizeNotice ? (
          <span className="inline-flex items-center gap-1 shrink-0 text-amber-400/90">
            <AlertTriangle className="w-3 h-3" />
            {sizeNotice}
          </span>
        ) : null}
        {warnings.map((w) => (
          <span
            key={w}
            className="inline-flex items-center gap-1 shrink-0 text-amber-400/90"
          >
            <AlertTriangle className="w-3 h-3" />
            {w}
          </span>
        ))}
        {mode === 'diff' && diffResult ? (
          <span className="shrink-0 font-mono text-stone-300">
            차이 {diffResult.diffPixels.toLocaleString()} / {diffResult.totalPixels.toLocaleString()} px (
            {(diffResult.diffRatio * 100).toFixed(2)}%)
          </span>
        ) : null}
        {mode === 'diff' && diffResult?.bounds ? (
          <span className="shrink-0 font-mono text-stone-500">
            변경 영역 {diffResult.bounds.width}×{diffResult.bounds.height} @ ({diffResult.bounds.x},
            {diffResult.bounds.y})
          </span>
        ) : null}
        {mode === 'diff' && diffResult?.heatmapSrc ? (
          <button
            type="button"
            onClick={handleSaveHeatmap}
            className="ml-auto inline-flex items-center gap-1 px-2 py-1 rounded border border-stone-600 text-[11px] text-stone-300 hover:bg-stone-800 hover:text-white transition-colors shrink-0"
            title="차이 영역 PNG 저장"
          >
            <Download className="w-3 h-3" />
            차이 PNG 저장
          </button>
        ) : null}
      </div>
    </div>
  );
};
