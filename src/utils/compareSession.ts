/**
 * 이미지 비교 워크스페이스의 세션 메타데이터 저장.
 *
 * 이미지 픽셀 데이터(data URL)는 저장하지 않는다 — 세션 스토리지 용량(수 MB)을
 * 초과하면 저장이 조용히 실패한다. 파일명·크기·표시 설정만 남겨 새로고침 후
 * "이미지를 다시 불러오세요" 안내를 띄울 수 있게 한다.
 */

import type { CompareViewMode } from '../types';

export const COMPARE_SESSION_KEY = 'imgman.compare.meta.v1';

/** 슬롯 이미지 자체를 제외한 표시 정보 */
export interface CompareSlotMeta {
  name: string;
  naturalWidth: number;
  naturalHeight: number;
  size: number;
  loadedAt: number;
}

export interface CompareSessionMeta {
  mode: CompareViewMode;
  zoom: number;
  pan: { x: number; y: number };
  syncZoom: boolean;
  overlayOpacity: number;
  diffThreshold: number;
  left: CompareSlotMeta | null;
  right: CompareSlotMeta | null;
}

function getStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    return window.sessionStorage;
  } catch {
    // 사생활 보호 모드 등으로 접근이 막힌 경우
    return null;
  }
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function readSlotMeta(raw: unknown): CompareSlotMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.name !== 'string') return null;
  return {
    name: o.name,
    naturalWidth: isFiniteNumber(o.naturalWidth) ? o.naturalWidth : 0,
    naturalHeight: isFiniteNumber(o.naturalHeight) ? o.naturalHeight : 0,
    size: isFiniteNumber(o.size) ? o.size : 0,
    loadedAt: isFiniteNumber(o.loadedAt) ? o.loadedAt : 0,
  };
}

/** 세션 메타데이터를 저장한다. 실패해도 예외를 던지지 않는다. */
export function saveCompareMeta(meta: CompareSessionMeta): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(COMPARE_SESSION_KEY, JSON.stringify(meta));
  } catch {
    // 용량 초과 등 — 저장 실패는 기능 중단 사유가 아니다
  }
}

/** 세션 메타데이터를 읽는다. 없거나 형식이 깨졌으면 null. */
export function loadCompareMeta(): CompareSessionMeta | null {
  const storage = getStorage();
  if (!storage) return null;
  let raw: string | null = null;
  try {
    raw = storage.getItem(COMPARE_SESSION_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;

  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;
    const mode = parsed.mode;
    const pan = parsed.pan as Record<string, unknown> | undefined;
    return {
      mode: mode === 'overlay' || mode === 'diff' ? mode : 'side-by-side',
      zoom: isFiniteNumber(parsed.zoom) ? parsed.zoom : 1,
      pan: {
        x: isFiniteNumber(pan?.x) ? (pan?.x as number) : 0,
        y: isFiniteNumber(pan?.y) ? (pan?.y as number) : 0,
      },
      syncZoom: parsed.syncZoom !== false,
      overlayOpacity: isFiniteNumber(parsed.overlayOpacity) ? parsed.overlayOpacity : 0.5,
      diffThreshold: isFiniteNumber(parsed.diffThreshold) ? parsed.diffThreshold : 8,
      left: readSlotMeta(parsed.left),
      right: readSlotMeta(parsed.right),
    };
  } catch {
    return null;
  }
}

/** 세션 메타데이터를 지운다. */
export function clearCompareMeta(): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(COMPARE_SESSION_KEY);
  } catch {
    // 무시
  }
}
