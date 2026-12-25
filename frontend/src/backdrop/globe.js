// THEADAL "search globe": a dotted globe, a sweeping search beam and job routes leaving India.
// Plain canvas, no dependencies. createGlobe(canvas, layout) returns a cleanup function.

// Simplified, stylised coastlines as [longitude, latitude] pairs (decorative, not cartographic).
const LAND = [
  // North America, Greenland, South America
  [[-168,66],[-156,71],[-125,70],[-95,69],[-82,73],[-62,60],[-56,52],[-66,45],[-75,36],[-81,31],[-80,25],[-84,30],[-97,27],[-97,21],[-90,21],[-87,16],[-83,9],[-78,8],[-86,12],[-105,20],[-115,30],[-124,40],[-124,48],[-135,58],[-152,59],[-165,55]],
  [[-45,60],[-22,70],[-18,80],[-40,83],[-65,81],[-55,70]],
  [[-78,8],[-62,11],[-50,0],[-35,-6],[-39,-15],[-48,-25],[-58,-35],[-65,-41],[-69,-52],[-75,-50],[-71,-30],[-70,-18],[-81,-6],[-80,2]],
  // Africa, Madagascar
  [[-17,15],[-10,30],[-6,36],[10,37],[20,31],[32,31],[37,22],[43,12],[51,11],[40,-3],[40,-15],[33,-26],[20,-35],[15,-27],[12,-6],[8,4],[-8,4]],
  [[44,-25],[43,-17],[49,-12],[50,-16],[47,-25]],
  // Europe and Asia
  [[-9,37],[-9,43],[-1,44],[-5,48],[2,51],[8,54],[8,58],[5,62],[15,69],[28,71],[42,66],[55,69],[70,73],[105,78],[140,73],[170,70],[190,66],[178,62],[162,58],[156,51],[155,59],[142,54],[135,44],[129,35],[122,39],[122,30],[110,21],[106,19],[109,12],[105,9],[100,13],[103,1],[98,8],[97,17],[90,22],[86,20],[80,15],[78,8],[73,17],[72,21],[67,24],[57,25],[50,30],[48,30],[56,24],[59,22],[52,16],[43,13],[35,28],[35,36],[27,37],[28,41],[23,37],[19,42],[13,45],[18,40],[16,38],[10,44],[3,43],[-2,37]],
  // Britain, Sri Lanka, Japan
  [[-5,50],[1,52],[-2,57],[-6,58],[-4,54]],
  [[80,10],[82,7],[81,6],[80,7]],
  [[130,31],[136,35],[141,36],[142,43],[145,44],[140,45],[139,38],[132,34]],
  // South-east Asia islands, Australia, New Zealand
  [[95,6],[106,-6],[102,-4]], [[109,2],[117,7],[118,1],[115,-4],[110,-3]], [[105,-6],[114,-7],[114,-8],[106,-8]], [[131,-1],[141,-3],[150,-10],[141,-9],[133,-4]],
  [[114,-22],[122,-18],[131,-12],[137,-12],[142,-11],[146,-19],[153,-28],[150,-37],[141,-38],[132,-32],[115,-34]],
  [[173,-35],[178,-38],[174,-41],[170,-46],[167,-45],[172,-41]],
];

const HOME = [80.27, 13.08]; // Chennai
const ROUTES = [
  { name: 'Berlin', kind: 'Foreign', to: [13.4, 52.5] },
  { name: 'Delhi', kind: 'Government', to: [77.2, 28.6] },
  { name: 'Singapore', kind: 'Foreign', to: [103.8, 1.35] },
  { name: 'Bengaluru', kind: 'Private', to: [77.6, 12.97] },
  { name: 'Dubai', kind: 'Foreign', to: [55.3, 25.2] },
  { name: 'London', kind: 'Foreign', to: [-0.1, 51.5] },
  { name: 'Tokyo', kind: 'Foreign', to: [139.7, 35.7] },
  { name: 'Sydney', kind: 'Foreign', to: [151.2, -33.9] },
];
const RAD = Math.PI / 180;
const FRAME_MS = 1000 / 30;

function vector([lon, lat]) {
  return [Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD), Math.cos(lat * RAD) * Math.cos(lon * RAD)];
}

function inside(lon, lat, poly) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

let cachedDots;
function landDots() {
  if (cachedDots) return cachedDots;
  cachedDots = [];
  const step = 2.4;
  for (let lat = -55; lat <= 80; lat += step) {
    const lonStep = step / Math.max(Math.cos(lat * RAD), .2);
    for (let lon = -180; lon < 180; lon += lonStep) {
      if (LAND.some(poly => inside(lon, lat, poly) || inside(lon + 360, lat, poly))) cachedDots.push({ lon, v: vector([lon, lat]) });
    }
  }
  return cachedDots;
}

// layout(width, height) -> { x, y, r, tilt, alpha, labels, base, globe }
export function createGlobe(canvas, layout) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const dots = landDots();
  const stars = Array.from({ length: 70 }, (_, i) => [(i * .6180339) % 1, (i * .7548776) % 1, i]);
  let w = 0, h = 0, view = null, frame = 0, last = 0, clock = 6, onScreen = true;

  const gold = a => `rgba(226,196,156,${Math.max(0, Math.min(a, 1))})`;
  const ink = a => `rgba(122,92,66,${Math.max(0, Math.min(a, 1))})`;

  // rotate by the current longitude and tilt, then project. z > 0 faces the viewer.
  function project(v, lon0, lift = 1) {
    const c = Math.cos(lon0 * RAD), s = Math.sin(lon0 * RAD);
    const x = v[0] * c - v[2] * s, z1 = v[2] * c + v[0] * s;
    const ct = Math.cos(view.tilt * RAD), st = Math.sin(view.tilt * RAD);
    const y = v[1] * ct - z1 * st, z = z1 * ct + v[1] * st;
    return [view.x + x * view.r * lift, view.y - y * view.r * lift, z];
  }

  function disc(x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  function halo(x, y, r, color) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, color);
    g.addColorStop(1, 'rgba(226,196,156,0)');
    disc(x, y, r, g);
  }

  function drawBase(t) {
    ctx.clearRect(0, 0, w, h);
    const dark = view.base === 'dark', light = view.base === 'light';
    if (dark || light) {
      const g = ctx.createLinearGradient(0, 0, w, h);
      (dark ? ['#1A120E', '#2A1C14', '#3A2418'] : ['#FBF8F2', '#F7F1E8', '#EFE6DA']).forEach((color, i) => g.addColorStop(i / 2, color));
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
    stars.forEach(([sx, sy, i]) => {
      const twinkle = .5 + .5 * Math.sin(t * .8 + i);
      disc(sx * w, sy * h, i % 9 ? .9 : 1.5, light ? ink(.06 + .14 * twinkle) : gold(.07 + .25 * twinkle));
    });
  }

  function drawSphere(t, lon0) {
    const { x, y, r, alpha } = view;
    const light = view.base === 'light';
    const tint = light ? ink : gold;
    halo(x, y, r * 1.35, tint(.16 * alpha));
    const body = ctx.createRadialGradient(x - r * .35, y - r * .45, r * .1, x, y, r);
    body.addColorStop(0, light ? ink(.02) : `rgba(122,86,60,${.55 * alpha})`);
    body.addColorStop(1, light ? ink(.07 * alpha) : `rgba(20,13,9,${.65 * alpha})`);
    disc(x, y, r, body);
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = tint(.4 * alpha);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();

    // the search beam: a meridian sweeping across the visible face
    const beam = lon0 - 100 + ((t * 24) % 200);
    const size = Math.max(1, r / 240);
    dots.forEach(dot => {
      const [px, py, z] = project(dot.v, lon0);
      if (z <= 0 || px < -4 || py < -4 || px > w + 4 || py > h + 4) return;
      const behind = ((beam - dot.lon) % 360 + 360) % 360;
      const found = behind < 34 ? 1 - behind / 34 : 0;
      disc(px, py, size * (.75 + .55 * z + .7 * found), tint((.14 + .42 * z + .55 * found) * alpha));
    });

    ctx.strokeStyle = tint(.55 * alpha);
    ctx.beginPath();
    let drawing = false;
    for (let lat = -88; lat <= 88; lat += 4) {
      const [px, py, z] = project(vector([beam, lat]), lon0);
      if (z <= 0) { drawing = false; continue; }
      if (drawing) ctx.lineTo(px, py); else ctx.moveTo(px, py);
      drawing = true;
    }
    ctx.stroke();

    // two tilted orbits with satellites
    [[1.14, .28, -.34, .22], [1.28, .40, .22, -.16]].forEach(([scale, squash, angle, speed], i) => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.setLineDash([2, 8]);
      ctx.strokeStyle = tint(.26 * alpha);
      ctx.beginPath();
      ctx.ellipse(0, 0, r * scale, r * scale * squash, 0, 0, Math.PI * 2);
      ctx.stroke();
      const a = t * speed + i * 2;
      const sx = Math.cos(a) * r * scale, sy = Math.sin(a) * r * scale * squash;
      halo(sx, sy, 14, tint(.6 * alpha));
      disc(sx, sy, 2.6, tint(alpha));
      ctx.restore();
    });
  }

  function label(route, x, y, a) {
    const text = `${route.name}  ·  ${route.kind}`;
    ctx.font = "600 11px 'DM Sans', Arial, sans-serif";
    const width = ctx.measureText(text).width + 20;
    // keep labels clear of the progress panel on the right
    const limit = w * (view.labelRight || 1);
    const left = x + 10 + width > limit ? x - width - 10 : x + 10, top = Math.max(y - 30, 6);
    ctx.fillStyle = `rgba(250,246,239,${.95 * a})`;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(left, top, width, 22, 11); else ctx.rect(left, top, width, 22);
    ctx.fill();
    ctx.fillStyle = `rgba(26,18,14,${a})`;
    ctx.textBaseline = 'middle';
    ctx.fillText(text, left + 10, top + 11.5);
  }

  function drawRoutes(t, lon0) {
    const tint = view.base === 'light' ? ink : gold;
    const from = vector(HOME);
    const [hx, hy, hz] = project(from, lon0);
    if (hz > 0) {
      const beat = (t % 2.4) / 2.4;
      ctx.strokeStyle = tint(.7 * (1 - beat));
      ctx.beginPath();
      ctx.arc(hx, hy, 4 + beat * 18, 0, Math.PI * 2);
      ctx.stroke();
      disc(hx, hy, 3.5, tint(1));
    }
    ROUTES.forEach((route, i) => {
      const life = ((t + i * 1.55) % 12.4) / 5; // each route: fly, arrive, rest
      if (life > 1) return;
      const to = vector(route.to);
      const angle = Math.acos(Math.min(1, from[0] * to[0] + from[1] * to[1] + from[2] * to[2]));
      const at = k => {
        const p = Math.sin((1 - k) * angle) / Math.sin(angle), q = Math.sin(k * angle) / Math.sin(angle);
        return project([0, 1, 2].map(n => from[n] * p + to[n] * q), lon0, 1 + Math.sin(Math.PI * k) * (.04 + angle * .12));
      };
      const reach = Math.min(life / .55, 1);
      const fade = life > .85 ? (1 - life) / .15 : 1;
      let previous = null;
      ctx.lineWidth = 1.8;
      for (let s = 0; s <= 40; s += 1) {
        const k = (reach * s) / 40, point = at(k);
        if (previous && point[2] > -.05) {
          ctx.strokeStyle = tint((.25 + .75 * (s / 40)) * fade);
          ctx.beginPath();
          ctx.moveTo(previous[0], previous[1]);
          ctx.lineTo(point[0], point[1]);
          ctx.stroke();
        }
        previous = point;
      }
      const [px, py, z] = at(reach);
      if (z <= 0) return;
      halo(px, py, 18, tint(.75 * fade));
      disc(px, py, 3, `rgba(255,244,226,${fade})`);
      if (reach === 1) {
        const ring = Math.min((life - .55) / .25, 1);
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = tint((1 - ring) * fade);
        ctx.beginPath();
        ctx.arc(px, py, 5 + ring * 20, 0, Math.PI * 2);
        ctx.stroke();
        if (view.labels) label(route, px, py, Math.min(ring * 3, 1) * fade);
      }
    });
  }

  function draw() {
    drawBase(clock);
    if (view.globe === false) return;
    // sway around India instead of spinning fully, so the routes stay in view
    const lon0 = 66 + 34 * Math.sin(clock / 11);
    drawSphere(clock, lon0);
    drawRoutes(clock, lon0);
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
    view = { tilt: 0, alpha: 1, labels: false, ...layout(w, h) };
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

export const LAYOUTS = {
  // landing hero: a wide planet horizon rising behind the headline and cards
  hero: (w, h) => (w < 760
    ? { x: w * .68, y: w * .78, r: w * .72, tilt: -6, alpha: .42 }
    : { x: w * .52, y: h * 1.1, r: Math.min(w * .42, h * .98), tilt: -18, alpha: .95 }),
  // dashboard welcome banner
  banner: (w, h) => (w < 760
    ? { x: w * .85, y: h * .2, r: w * .42, alpha: .45 }
    : { x: w * .52, y: h * .66, r: h * .92, tilt: -4, alpha: .9, labels: true, labelRight: .62 }),
  // page layers behind the content
  homePage: (w, h) => ({ base: 'light', x: w * 1.02, y: h * .62, r: Math.min(w, h) * .46, tilt: 8, alpha: .6 }),
  dashboardPage: () => ({ base: 'dark', globe: false, x: 0, y: 0, r: 1 }),
};
