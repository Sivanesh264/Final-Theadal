import { useEffect, useRef } from 'react';
import { createGlobe, LAYOUTS } from '../backdrop/globe';

/** Animated search globe. layout: "hero", "banner", "homePage" or "dashboardPage". */
export default function SearchGlobe({ layout, fixed = false }) {
  const ref = useRef(null);
  useEffect(() => createGlobe(ref.current, LAYOUTS[layout]), [layout]);
  return <canvas ref={ref} aria-hidden="true" className={`career-backdrop ${fixed ? 'career-backdrop-fixed' : ''}`} />;
}
