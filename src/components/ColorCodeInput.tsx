import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ColorInputFormat, RGB, parseColorInput, rgbToHex } from '../utils/colorPicker';

interface ColorCodeInputProps {
  /** Current picker color (hex) — the field follows it while it isn't being edited. */
  color: string;
  /** Called with the parsed color when the typed code is confirmed. */
  onApply: (rgb: RGB) => void;
}

const FORMAT_LABEL: Record<ColorInputFormat, string> = { hex: 'HEX', rgb: 'RGB', hsl: 'HSL' };

const normalizeHex = (color: string) => {
  const hex = color.trim().toUpperCase();
  return hex.startsWith('#') ? hex : `#${hex}`;
};

/**
 * Reverse lookup: type a color code (HEX / RGB / HSL) and the matching color
 * is shown as a live preview swatch with its RGB + HEX readout.
 * The typed code is applied to the picker with Enter or the 적용 button.
 */
export const ColorCodeInput: React.FC<ColorCodeInputProps> = ({ color, onApply }) => {
  const [text, setText] = useState(() => normalizeHex(color));
  const focusedRef = useRef(false);
  /** true while the text is something the user typed (don't overwrite it). */
  const dirtyRef = useRef(false);
  /** Last color that parsed cleanly — keeps the preview stable while typing. */
  const lastValidRef = useRef(normalizeHex(color));

  const parsed = useMemo(() => parseColorInput(text), [text]);
  const previewHex = parsed ? rgbToHex(parsed.rgb) : lastValidRef.current;

  useEffect(() => {
    if (parsed) lastValidRef.current = rgbToHex(parsed.rgb);
  }, [parsed]);

  // Follow the picked color while the field isn't being edited.
  useEffect(() => {
    if (focusedRef.current || dirtyRef.current) return;
    setText(normalizeHex(color));
  }, [color]);

  const apply = () => {
    if (!parsed) return;
    dirtyRef.current = false;
    setText(rgbToHex(parsed.rgb));
    onApply(parsed.rgb);
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[10px] text-stone-400">
        <span>색상 코드 입력</span>
        {parsed ? (
          <span className="font-mono text-stone-300">{FORMAT_LABEL[parsed.format]}</span>
        ) : (
          <span className="font-mono text-amber-400">형식 오류</span>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        <div
          className={`w-7 h-7 shrink-0 rounded border-2 transition-colors ${
            parsed ? 'border-stone-600' : 'border-amber-500/70'
          }`}
          style={{ backgroundColor: previewHex }}
          title="입력한 색 미리보기"
          aria-label="입력한 색 미리보기"
        />
        <input
          id="color-code-input"
          type="text"
          value={text}
          spellCheck={false}
          placeholder="#4472C4 · 68,114,196"
          aria-label="색상 코드 입력 (HEX, RGB, HSL)"
          onFocus={() => {
            focusedRef.current = true;
          }}
          onBlur={() => {
            focusedRef.current = false;
          }}
          onChange={(e) => {
            dirtyRef.current = true;
            setText(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              apply();
            }
          }}
          className="flex-1 min-w-0 bg-stone-800 border border-stone-700 rounded px-1.5 py-1 font-mono text-[11px] text-stone-100 placeholder:text-stone-600 focus:border-amber-500 focus:outline-none"
        />
        <button
          type="button"
          id="color-code-apply"
          onClick={apply}
          disabled={!parsed}
          title="입력한 색상 코드를 적용"
          className="h-7 shrink-0 px-2 rounded bg-amber-500 text-stone-950 text-[10px] font-semibold hover:bg-amber-400 disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
        >
          적용
        </button>
      </div>

      <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
        {parsed ? (
          <>
            <span className="text-stone-400 truncate">
              R {parsed.rgb[0]} · G {parsed.rgb[1]} · B {parsed.rgb[2]}
            </span>
            <span className="text-amber-300 shrink-0">{rgbToHex(parsed.rgb)}</span>
          </>
        ) : (
          <span className="text-stone-500">HEX · RGB · HSL 형식으로 입력하세요</span>
        )}
      </div>
    </div>
  );
};
