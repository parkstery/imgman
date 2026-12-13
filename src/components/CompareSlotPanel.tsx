import React, { useCallback, useEffect, useRef, useState } from 'react';
import { FileUp, FolderOpen, RotateCcw, Trash2, Upload } from 'lucide-react';
import type { CompareImageSlot } from '../types';
import { clampManualZoom } from '../utils/viewportFit';
import { pickImageFiles } from '../utils/gridImageLoader';

/** 패널 뷰포트 상태 (줌 / 팬) */
export interface CompareViewport {
  zoom: number;
  pan: { x: number; y: number };
}

export const DEFAULT_COMPARE_VIEWPORT: CompareViewport = { zoom: 1, pan: { x: 0, y: 0 } };

/** 투명 영역을 구분하기 위한 체크무늬 배경 */
const CHECKERBOARD_BACKGROUND =
  'linear-gradient(45deg, #1c1917 25%, transparent 25%), linear-gradient(-45deg, #1c1917 25%, transparent 25%), ' +
  'linear-gradient(45deg, transparent 75%, #1c1917 75%), linear-gradient(-45deg, transparent 75%, #1c1917 75%)';

interface CompareSlotPanelProps {
  side: 'left' | 'right';
  title: string;
  slot: CompareImageSlot | null;
  /** 슬롯 로딩 실패 메시지 */
  error: string | null;
  /** 되돌릴 수 있는 이전 이미지가 있는지 */
  canUndo: boolean;
  /** 드롭 / 파일 선택으로 이미지를 불러온다 */
  onFiles: (files: File[]) => void;
  onClear: () => void;
  onUndo: () => void;
  viewport: CompareViewport;
  onViewportChange: (viewport: CompareViewport) => void;
  /** 패널 크기를 상위(화면 맞추기 계산)에 알린다 */
  onSizeChange?: (size: { width: number; height: number }) => void;
  /** 화면에 표시할 이미지 크기 (디프 모드에서는 비교 정규화 크기를 쓴다) */
  displaySize?: { width: number; height: number } | null;
  /** 겹쳐보기에서 얹는 이미지 */
  overlay?: { src: string; opacity: number } | null;
  /** 픽셀 차이 히트맵 */
  heatmap?: string | null;
  /** 로딩 중 표시 */
  isBusy?: boolean;
}

export const CompareSlotPanel: React.FC<CompareSlotPanelProps> = ({
  side,
  title,
  slot,
  error,
  canUndo,
  onFiles,
  onClear,
  onUndo,
  viewport,
  onViewportChange,
  onSizeChange,
  displaySize,
  overlay,
  heatmap,
  isBusy = false,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fileInputId = `compare-file-input-${side}`;
  const viewportRef = useRef<HTMLDivElement>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const dragDepthRef = useRef(0);

  /* -------------------------------------------------- 패널 크기 관측 */
  useEffect(() => {
    if (!onSizeChange) return;
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const { width, height } = entry.contentRect;
      onSizeChange({ width, height });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [onSizeChange]);

  /* -------------------------------------------------- 파일 열기 */
  const openFilePicker = useCallback(() => {
    fileInputRef.current?.click();
  }, []);

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = pickImageFiles(e.target.files);
      e.target.value = '';
      if (files.length > 0) onFiles(files);
    },
    [onFiles]
  );

  /* -------------------------------------------------- 드래그 앤 드롭 */
  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDragOver(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setIsDragOver(false);
  }, []);

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      dragDepthRef.current = 0;
      setIsDragOver(false);
      const files = pickImageFiles(e.dataTransfer.files);
      if (files.length > 0) onFiles(files);
    },
    [onFiles]
  );

  /* -------------------------------------------------- 줌 / 팬 */
  const handleWheel = useCallback(
    (e: React.WheelEvent) => {
      if (!slot) return;
      const container = viewportRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.1 : 1 / 1.1;
      const nextZoom = clampManualZoom(viewport.zoom * factor, viewport.zoom);
      if (nextZoom === viewport.zoom) return;
      const k = nextZoom / viewport.zoom;
      onViewportChange({
        zoom: nextZoom,
        pan: {
          x: cx - k * (cx - viewport.pan.x),
          y: cy - k * (cy - viewport.pan.y),
        },
      });
    },
    [slot, viewport, onViewportChange]
  );

  const dragStateRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (!slot || e.button !== 0) return;
      const target = e.target as HTMLElement;
      if (target.getAttribute('data-no-pan') === 'true') return;
      dragStateRef.current = {
        x: e.clientX,
        y: e.clientY,
        panX: viewport.pan.x,
        panY: viewport.pan.y,
      };
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    },
    [slot, viewport.pan]
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      const state = dragStateRef.current;
      if (!state) return;
      onViewportChange({
        zoom: viewport.zoom,
        pan: {
          x: state.panX + (e.clientX - state.x),
          y: state.panY + (e.clientY - state.y),
        },
      });
    },
    [viewport.zoom, onViewportChange]
  );

  const endDrag = useCallback((e: React.PointerEvent) => {
    if (dragStateRef.current) {
      (e.currentTarget as HTMLElement).releasePointerCapture?.(e.pointerId);
    }
    dragStateRef.current = null;
  }, []);

  /* -------------------------------------------------- 렌더 */
  const imageWidth = displaySize?.width ?? slot?.naturalWidth ?? 0;
  const imageHeight = displaySize?.height ?? slot?.naturalHeight ?? 0;

  const label = side === 'left' ? '왼쪽' : '오른쪽';

  return (
    <div className="flex flex-col min-w-0 min-h-0 h-full">
      {/* 파일 입력 — 버튼 위에 투명하게 겹쳐 둔다(네이티브 파일 대화상자 그대로 사용) */}

      {/* 패널 헤더 */}
      <div className="flex items-center gap-2 px-2 md:px-3 py-1.5 border-b border-stone-800 bg-stone-900/60 shrink-0">
        <span className="text-[11px] font-semibold text-stone-300 shrink-0">{title}</span>
        {slot ? (
          <>
            <span className="text-[11px] text-stone-400 truncate min-w-0">{slot.name}</span>
            <span className="text-[10px] text-stone-500 font-mono shrink-0 hidden sm:inline">
              {slot.naturalWidth}×{slot.naturalHeight}
            </span>
          </>
        ) : null}
        <div className="ml-auto flex items-center gap-1 shrink-0">
          <label
            htmlFor={fileInputId}
            className="inline-flex items-center gap-1 text-[11px] text-stone-400 hover:text-white transition-colors cursor-pointer shrink-0"
            title={`${label} 이미지 파일 열기`}
          >
            <FolderOpen className="w-3.5 h-3.5" aria-hidden="true" />
            <input
              id={fileInputId}
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="w-[74px] text-transparent overflow-hidden cursor-pointer file:mr-0 file:rounded-md file:border file:border-stone-600 file:bg-stone-800 file:px-1.5 file:py-0.5 file:text-[11px] file:text-stone-300 hover:file:bg-stone-700 hover:file:text-white"
              data-compare-slot={side}
              aria-label={`${label} 이미지 파일 열기`}
              onChange={handleFileChange}
            />
          </label>
          <button
            type="button"
            data-no-pan="true"
            onClick={onUndo}
            disabled={!canUndo}
            className={`p-1.5 rounded transition-colors ${
              canUndo
                ? 'text-stone-400 hover:text-white hover:bg-stone-800'
                : 'text-stone-700 cursor-not-allowed'
            }`}
            title="직전 이미지로 되돌리기"
            aria-label="직전 이미지로 되돌리기"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            data-no-pan="true"
            onClick={onClear}
            disabled={!slot}
            className={`p-1.5 rounded transition-colors ${
              slot
                ? 'text-stone-400 hover:text-rose-400 hover:bg-stone-800'
                : 'text-stone-700 cursor-not-allowed'
            }`}
            title="이미지 비우기"
            aria-label="이미지 비우기"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 본문 */}
      {slot ? (
        <div
          ref={viewportRef}
          className="relative flex-1 min-h-0 overflow-hidden bg-stone-950 cursor-grab active:cursor-grabbing touch-none"
          style={{ backgroundImage: CHECKERBOARD_BACKGROUND, backgroundSize: '16px 16px' }}
          onWheel={handleWheel}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
        >
          <div
            className="absolute left-0 top-0 will-change-transform"
            style={{
              transform: `translate(${viewport.pan.x}px, ${viewport.pan.y}px) scale(${viewport.zoom})`,
              transformOrigin: '0 0',
            }}
          >
            <img
              src={slot.src}
              alt={`${label} 비교 이미지`}
              draggable={false}
              className="block max-w-none select-none pointer-events-none"
              style={{ width: imageWidth, height: imageHeight }}
            />
            {overlay ? (
              <img
                src={overlay.src}
                alt=""
                draggable={false}
                className="absolute left-0 top-0 block max-w-none select-none pointer-events-none"
                style={{ width: imageWidth, height: imageHeight, opacity: overlay.opacity }}
              />
            ) : null}
            {heatmap ? (
              <img
                src={heatmap}
                alt="차이 영역"
                draggable={false}
                className="absolute left-0 top-0 block max-w-none select-none pointer-events-none"
                style={{ width: imageWidth, height: imageHeight, opacity: 0.85 }}
              />
            ) : null}
          </div>

          {isBusy ? (
            <div className="absolute inset-0 flex items-center justify-center bg-stone-950/40 pointer-events-none">
              <span className="px-3 py-1.5 rounded-lg bg-stone-900/90 border border-stone-700 text-[11px] text-stone-300">
                비교 중…
              </span>
            </div>
          ) : null}

          {error ? (
            <div className="absolute inset-x-2 bottom-2 rounded-lg border border-rose-500/50 bg-rose-950/90 px-2.5 py-1.5 text-[11px] text-rose-200">
              {error}
            </div>
          ) : null}
        </div>
      ) : (
        /* 빈 슬롯 — 드롭존 */
        <div
          role="button"
          tabIndex={0}
          aria-label={`${label} 이미지 불러오기`}
          onClick={openFilePicker}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              openFilePicker();
            }
          }}
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`relative flex-1 min-h-0 flex flex-col items-center justify-center gap-2 text-center px-4 cursor-pointer outline-none transition-colors ${
            isDragOver
              ? 'bg-amber-500/10 border-2 border-dashed border-amber-500'
              : 'border-2 border-dashed border-stone-700 hover:border-stone-500 hover:bg-stone-900/40'
          }`}
        >
          <Upload
            className={`w-8 h-8 ${isDragOver ? 'text-amber-400' : 'text-stone-600'}`}
            aria-hidden="true"
          />
          <p className="text-xs text-stone-400">
            {isDragOver ? '여기에 놓으세요' : '이미지를 끌어다 놓으세요'}
          </p>
          <p className="text-[11px] text-stone-600">또는 파일 열기를 누르세요</p>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openFilePicker();
            }}
            className="mt-1 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-stone-600 text-[11px] text-stone-300 hover:bg-stone-800 hover:text-white transition-colors"
          >
            <FileUp className="w-3.5 h-3.5" />
            파일 열기
          </button>
          {error ? (
            <p className="mt-2 text-[11px] text-rose-400">{error}</p>
          ) : null}
        </div>
      )}
    </div>
  );
};
