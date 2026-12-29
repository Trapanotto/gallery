'use client';

import { useEffect, useRef } from 'react';
import type { PointerEvent } from 'react';

interface StickProps {
  label: string;
  onChange: (x: number, y: number) => void;
}

export function AnalogStick({ label, onChange }: StickProps) {
  const pointer = useRef<number | null>(null);
  const bounds = useRef<DOMRect | null>(null);
  const thumbRef = useRef<HTMLSpanElement>(null);
  const change = useRef(onChange);
  change.current = onChange;

  const reset = () => {
    pointer.current = null;
    bounds.current = null;
    if (thumbRef.current) thumbRef.current.style.transform = 'translate3d(0px, 0px, 0)';
    change.current(0, 0);
  };

  useEffect(() => {
    const hidden = () => { if (document.hidden) reset(); };
    const invalidate = () => { bounds.current = null; };
    window.addEventListener('blur', reset);
    document.addEventListener('visibilitychange', hidden);
    window.addEventListener('resize', invalidate);
    window.visualViewport?.addEventListener('resize', invalidate);
    return () => {
      window.removeEventListener('blur', reset);
      document.removeEventListener('visibilitychange', hidden);
      window.removeEventListener('resize', invalidate);
      window.visualViewport?.removeEventListener('resize', invalidate);
      change.current(0, 0);
    };
  }, []);

  const move = (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (e.cancelable) e.preventDefault();
    if (pointer.current !== e.pointerId) return;

    // The fixed stick does not move with its thumb. Avoid a synchronous layout
    // read after every transform, especially while both sticks are active.
    const box = bounds.current ??= e.currentTarget.getBoundingClientRect();
    const radius = box.width * 0.3;
    if (!radius) return reset();
    const x = (e.clientX - box.left - box.width / 2) / radius;
    const y = (e.clientY - box.top - box.height / 2) / radius;
    const length = Math.hypot(x, y);
    const offset = radius / Math.max(1, length);
    if (thumbRef.current) {
      thumbRef.current.style.transform = `translate3d(${x * offset}px, ${y * offset}px, 0)`;
    }
    const scale = length <= 0.12 ? 0 : (Math.min(1, length) - 0.12) / (0.88 * length);
    change.current(x * scale, y * scale);
  };

  const end = (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (pointer.current !== e.pointerId) return;
    reset();
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  };

  return (
    <div
      className="analog-stick"
      aria-label={label}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.preventDefault();
        if (pointer.current !== null) return;
        pointer.current = e.pointerId;
        e.currentTarget.setPointerCapture(e.pointerId);
        move(e);
      }}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
    >
      <span ref={thumbRef} className="analog-thumb" style={{ transform: 'translate3d(0px, 0px, 0)' }} />
      <span className="analog-label">{label}</span>
    </div>
  );
}
