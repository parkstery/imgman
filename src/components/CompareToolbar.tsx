import React from 'react';
import {
  ArrowLeftRight,
  Columns2,
  Layers,
  Link2,
  Link2Off,
  Maximize2,
  Scan,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { CompareViewMode } from '../types';

interface CompareToolbarProps {
  mode: CompareViewMode;
  onModeChange: (mode: CompareViewMode) => void;
  /** 현재 표시 배율 (두 패널 동기화 시 공통 값) */
  zoom: number;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomReset: () => void;
  onFit: () => void;
  syncZoom: boolean;
  onSyncZoomChange: (sync: boolean) => void;
  onSwap: () => void;
  /** 겹쳐보기 불투명도 (0~1) */
  overlayOpacity: number;
  onOverlayOpacityChange: (value: number) => void;
  /** 픽셀 차이 임계값 (0~255) */
  diffThreshold: number;
  onDiffThresholdChange: (value: number) => void;
  /** 캔버스 모드로 돌아가기 */
  onExit: () => void;
}

const MODES: { id: CompareViewMode; label: string; icon: React.ReactNode; hint: string }[] = [
  { id: 'side-by-side', label: '병렬', icon: <Columns2 className="w-3.5 h-3.5" />, hint: '나란히 비교' },
  { id: 'overlay', label: '겹쳐보기', icon: <Layers className="w-3.5 h-3.5" />, hint: '불투명도로 겹쳐 비교' },
  { id: 'diff', label: '차이', icon: <Scan className="w-3.5 h-3.5" />, hint: '픽셀 단위 차이 표시' },
];

export const CompareToolbar: React.FC<CompareToolbarProps> = ({
  mode,
  onModeChange,
  zoom,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  onFit,
  syncZoom,
  onSyncZoomChange,
  onSwap,
  overlayOpacity,
  onOverlayOpacityChange,
  diffThreshold,
  onDiffThresholdChange,
  onExit,
}) => {
  return (
    <div className="flex items-center gap-2 px-2 md:px-3 py-1.5 bg-stone-900/70 border-b border-stone-800 shrink-0 overflow-x-auto no-scrollbar-mobile">
      {/* 모드 탭 */}
      <div role="tablist" aria-label="비교 방식" className="flex items-center gap-1 shrink-0">
        {MODES.map((m) => {
          const active = mode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onModeChange(m.id)}
              title={m.hint}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-medium transition-colors ${
                active
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                  : 'text-stone-400 hover:text-stone-100 hover:bg-stone-800 border border-transparent'
              }`}
            >
              {m.icon}
              {m.label}
            </button>
          );
        })}
      </div>

      <div className="w-px h-5 bg-stone-700 shrink-0" />

      {/* 줌 */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onZoomOut}
          className="p-1.5 rounded text-stone-400 hover:text-white hover:bg-stone-800 transition-colors"
          title="축소"
          aria-label="축소"
        >
          <ZoomOut className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onZoomReset}
          className="text-[11px] font-mono text-stone-300 hover:text-white px-1.5 py-1 rounded hover:bg-stone-800 min-w-[52px]"
          title="100% 배율"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          type="button"
          onClick={onZoomIn}
          className="p-1.5 rounded text-stone-400 hover:text-white hover:bg-stone-800 transition-colors"
          title="확대"
          aria-label="확대"
        >
          <ZoomIn className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={onFit}
          className="p-1.5 rounded text-stone-400 hover:text-white hover:bg-stone-800 transition-colors"
          title="화면에 맞추기"
          aria-label="화면에 맞추기"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="w-px h-5 bg-stone-700 shrink-0" />

      {/* 교환 / 동기화 */}
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          onClick={onSwap}
          className="p-1.5 rounded text-stone-400 hover:text-white hover:bg-stone-800 transition-colors"
          title="좌우 이미지 교환"
          aria-label="좌우 이미지 교환"
        >
          <ArrowLeftRight className="w-3.5 h-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onSyncZoomChange(!syncZoom)}
          className={`p-1.5 rounded transition-colors ${
            syncZoom
              ? 'bg-blue-500/20 text-blue-300'
              : 'text-stone-400 hover:text-white hover:bg-stone-800'
          }`}
          title={syncZoom ? '확대/이동 동기화 켜짐' : '확대/이동 동기화 꺼짐'}
          aria-label="확대/이동 동기화 전환"
          aria-pressed={syncZoom}
        >
          {syncZoom ? <Link2 className="w-3.5 h-3.5" /> : <Link2Off className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* 모드별 옵션 */}
      {mode === 'overlay' ? (
        <label className="flex items-center gap-2 text-[11px] text-stone-400 shrink-0">
          불투명도
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={Math.round(overlayOpacity * 100)}
            onChange={(e) => onOverlayOpacityChange(Number(e.target.value) / 100)}
            className="w-24 accent-amber-500"
            aria-label="겹쳐보기 불투명도"
          />
          <span className="font-mono text-stone-300 w-8 text-right">
            {Math.round(overlayOpacity * 100)}%
          </span>
        </label>
      ) : null}

      {mode === 'diff' ? (
        <label className="flex items-center gap-2 text-[11px] text-stone-400 shrink-0">
          임계값
          <input
            type="range"
            min={0}
            max={255}
            step={1}
            value={diffThreshold}
            onChange={(e) => onDiffThresholdChange(Number(e.target.value))}
            className="w-24 accent-amber-500"
            aria-label="픽셀 차이 임계값"
          />
          <span className="font-mono text-stone-300 w-7 text-right">{diffThreshold}</span>
        </label>
      ) : null}

      {/* 캔버스로 돌아가기 */}
      <button
        type="button"
        onClick={onExit}
        className="ml-auto shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-stone-600 text-[11px] text-stone-300 hover:bg-stone-800 hover:text-white transition-colors"
        title="캔버스 편집으로 돌아가기 (Esc)"
      >
        <Undo2 className="w-3.5 h-3.5" />
        캔버스로 돌아가기
      </button>
    </div>
  );
};
