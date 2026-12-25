// THEADAL "career pathways" backdrop: rising routes with application milestones.
// Plain canvas, no dependencies. createBackdrop(canvas, tone) returns a cleanup function.

const TONES = {
  // full-page layer behind light screens
  light: { base: ['#FBF8F2', '#F7F1E8', '#EFE6DA'], line: '122,92,66', glow: '181,139,94', pools: ['255,255,255', '213,196,174'], strength: 1 },
  // sits on top of an existing white panel (sign in / register)
  clear: { base: null, line: '122,92,66', glow: '181,139,94', pools: null, strength: .75 },
  // espresso surfaces: landing hero, OTP screen
  dark: { base: ['#1A120E', '#2A1C14', '#3A2418'], line: '213,196,174', glow: '240,214,176', pools: ['122,86,60', '213,196,174'], strength: 1.15 },
};

// Each route is a cubic curve in 0..1 space, running lower-left to upper-right.
const ROUTES = [
  { p: [[-.05, .92], [.25, .90], [.35, .55], [1.05, .48]], period: 19, offset: .05 },
  { p: [[-.05, .74], [.30, .80], [.55, .30], [1.05, .20]], period: 24, offset: .45 },
  { p: [[.10, 1.08], [.45, .78], [.60, .85], [1.05, .66]], period: 28, offset: .75 },
  { p: [[-.05, .44], [.20, .34], [.50, .42], [1.05, .03]], period: 33, offset: .25 },
];
const STAGES = [.18, .40, .63, .86]; // applied, screening, interview, offer
const FRAME_MS = 1000 / 30;

function pointAt(p, t, w, h) {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return [
    (a * p[0][0] + b * p[1][0] + c * p[2][0] + d * p[3][0]) * w,
    (a * p[0][1] + b * p[1][1] + c * p[2][1] + d * p[3][1]) * h,
  ];
}

export function createBackdrop(canvas, tone = 'light') {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  const theme = TONES[tone] || TONES.light;
  const k = theme.strength;
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  let w = 0, h = 0, frame = 0, last = 0, clock = 8, onScreen = true;

  const rgba = (rgb, a) => `rgba(${rgb},${Math.min(a, 1)})`;

  function disc(x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  function halo(x, y, r, rgb, alpha) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba(rgb, alpha));
    g.addColorStop(1, rgba(rgb, 0));
    disc(x, y, r, g);
  }

  function drawBase(t) {
    ctx.clearRect(0, 0, w, h);
    if (!theme.base) return;
    const g = ctx.createLinearGradient(0, 0, w, h);
    theme.base.forEach((color, i) => g.addColorStop(i / 2, color));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const size = Math.max(w, h) * .55;
    halo(w * (.22 + .10 * Math.sin(t / 17)), h * (.20 + .08 * Math.cos(t / 23)), size, theme.pools[0], tone === 'dark' ? .34 : .85);
    halo(w * (.80 + .09 * Math.cos(t / 21)), h * (.72 + .10 * Math.sin(t / 19)), size, theme.pools[1], tone === 'dark' ? .16 : .42);
  }

  // Slowly turning dotted rings, echoing the globe in the Theadal mark.
  function drawOrbit(t) {
    const x = w * .88, y = h * .18, base = Math.min(w, h) * .2;
    ctx.save();
    ctx.lineWidth = 1;
    [1, 1.45, 1.95].forEach((scale, i) => {
      ctx.setLineDash(i === 1 ? [1, 9] : [1, 6]);
      ctx.lineDashOffset = (i % 2 ? 1 : -1) * t * 3;
      ctx.strokeStyle = rgba(theme.line, (.20 - i * .045) * k);
      ctx.beginPath();
      ctx.arc(x, y, base * scale, 0, Math.PI * 2);
      ctx.stroke();
    });
    ctx.restore();
  }

  function drawRoute(route, index, t) {
    const sway = Math.sin(t / 9 + index * 1.7) * .018;
    const p = [route.p[0], [route.p[1][0], route.p[1][1] + sway], [route.p[2][0], route.p[2][1] - sway], route.p[3]];
    const head = (t / route.period + route.offset) % 1.25; // the extra .25 is a pause between runs

    ctx.lineWidth = 1;
    ctx.strokeStyle = rgba(theme.line, .16 * k);
    ctx.beginPath();
    ctx.moveTo(p[0][0] * w, p[0][1] * h);
    ctx.bezierCurveTo(p[1][0] * w, p[1][1] * h, p[2][0] * w, p[2][1] * h, p[3][0] * w, p[3][1] * h);
    ctx.stroke();

    // light trail
    ctx.lineCap = 'round';
    ctx.lineWidth = 1.8;
    let previous = null;
    for (let i = 0; i <= 26; i += 1) {
      const at = head - .2 + (.2 * i) / 26;
      if (at < 0 || at > 1) { previous = null; continue; }
      const point = pointAt(p, at, w, h);
      if (previous) {
        ctx.strokeStyle = rgba(theme.glow, (i / 26) ** 2 * .75 * k);
        ctx.beginPath();
        ctx.moveTo(previous[0], previous[1]);
        ctx.lineTo(point[0], point[1]);
        ctx.stroke();
      }
      previous = point;
    }
    if (head <= 1) {
      const [x, y] = pointAt(p, head, w, h);
      halo(x, y, 16, theme.glow, .45 * k);
      disc(x, y, 2.4, rgba(theme.glow, k));
    }

    // milestones light up as the trail passes, then fade
    STAGES.forEach((stage, i) => {
      const [x, y] = pointAt(p, stage, w, h);
      const since = head - stage;
      const lit = since >= 0 && since < .3 ? 1 - since / .3 : 0;
      const offer = i === STAGES.length - 1;
      if (lit) halo(x, y, offer ? 30 : 20, theme.glow, .34 * lit * k);
      disc(x, y, offer ? 3.6 : 2.6, rgba(theme.line, (.32 + .5 * lit) * k));
      ctx.lineWidth = 1;
      ctx.strokeStyle = rgba(theme.line, (.20 + .35 * lit) * k);
      ctx.beginPath();
      ctx.arc(x, y, offer ? 8 : 6, 0, Math.PI * 2);
      ctx.stroke();
      if (offer && lit) {
        ctx.strokeStyle = rgba(theme.glow, .6 * lit * k);
        ctx.beginPath();
        ctx.arc(x, y, 8 + (1 - lit) * 24, 0, Math.PI * 2);
        ctx.stroke();
      }
    });
  }

  function draw() {
    drawBase(clock);
    drawOrbit(clock);
    const count = w < 640 ? 3 : ROUTES.length;
    ROUTES.slice(0, count).forEach((route, i) => drawRoute(route, i, clock));
  }

  function tick(now) {
    frame = requestAnimationFrame(tick);
    if (now - last < FRAME_MS - 1) return;
    clock += Math.min((now - (last || now)) / 1000, .1);
    last = now;
    draw();
  }

  function sync() {
    cancelAnimationFrame(frame);
    frame = 0;
    last = 0;
    if (!still.matches && onScreen && !document.hidden) frame = requestAnimationFrame(tick);
    else draw();
  }

  function resize() {
    const box = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    w = box.width;
    h = box.height;
    canvas.width = Math.max(1, Math.round(w * dpr));
    canvas.height = Math.max(1, Math.round(h * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }

  const resizer = 'ResizeObserver' in window ? new ResizeObserver(resize) : null;
  resizer?.observe(canvas);
  const viewer = 'IntersectionObserver' in window
    ? new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; sync(); })
    : null;
  viewer?.observe(canvas);
  document.addEventListener('visibilitychange', sync);
  still.addEventListener?.('change', sync);
  resize();
  sync();

  return () => {
    cancelAnimationFrame(frame);
    resizer?.disconnect();
    viewer?.disconnect();
    document.removeEventListener('visibilitychange', sync);
    still.removeEventListener?.('change', sync);
  };
}
