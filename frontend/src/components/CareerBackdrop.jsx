import { useEffect, useRef } from 'react';
import { createBackdrop } from '../backdrop/engine';

/** Animated background. tone: "light" (page), "clear" (over a white panel), "dark" (espresso). */
export default function CareerBackdrop({ tone = 'light', fixed = false }) {
  const ref = useRef(null);
  useEffect(() => createBackdrop(ref.current, tone), [tone]);
  return <canvas ref={ref} aria-hidden="true" className={`career-backdrop ${fixed ? 'career-backdrop-fixed' : ''}`} />;
}
