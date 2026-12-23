/* 전면주차 궤적 찾기 — js/parking/maneuver.js 의 MV.tight · MV.easy 표를 만든 도구.
   node tools/parking-plan.js [여유 m = 0.1] [차종,차종]   (한 차종에 몇 초~수십 초)
   면 안에 선 차에서 시작해 통로 중심선에 나란해질 때까지, 조향각이 일정한 짧은 구간을 이어 붙이며 가장 짧고
   덜 꺾는 길을 찾는다(A*). 양옆에는 가장 넓은 차가 선 것으로 본다. 차 크기나 면 폭을 바꿨을 때만 쓴다. */
'use strict';
const CARS = { mini: [3.6, 1.6], sedan: [4.75, 1.84], suv: [4.7, 1.9] };      // park.js 의 차 크기와 같을 것
const SIDE = 1.40;                 // 면 중심에서 옆 차 옆면까지 — 폭 2.5 m 면에 폭 2 m 차가 10 cm 쏠려 선 것
const D2 = Math.PI / 2;

/** 막는 상자 [x0, y0, x1, y1] — 옆 면의 차, 건너편 주차열, 뒤 기둥과 벽 (국소좌표는 maneuver.js 와 같다) */
function boxes(far) {
  const Y = -2.88, B = [[-3.75, -8, -SIDE, Y], [-6.25, -8, -SIDE - 2.5, Y], [SIDE + 2.5, -8, 6.25, Y],
    [-30, 2.88, 30, 9], [-1.85, -9, -1.25, -7.7], [1.25, -9, 1.85, -7.7], [-9, -9, 9, -8]];
  if (far) B.push([SIDE, -8, 3.75, Y]);
  return B;
}
function hit(x, y, h, V, B, m) {
  const c = Math.cos(h), s = Math.sin(h), L = V.L / 2 + m, W = V.W / 2 + m, cx = x + c * V.wb / 2, cy = y + s * V.wb / 2;
  const ex = Math.abs(c) * L + Math.abs(s) * W, ey = Math.abs(s) * L + Math.abs(c) * W;
  return B.some(b => {
    const hx = (b[2] - b[0]) / 2, hy = (b[3] - b[1]) / 2, dx = b[0] + hx - cx, dy = b[1] + hy - cy;
    return Math.abs(dx) < ex + hx && Math.abs(dy) < ey + hy
      && Math.abs(dx * c + dy * s) < L + Math.abs(c) * hx + Math.abs(s) * hy
      && Math.abs(-dx * s + dy * c) < W + Math.abs(s) * hx + Math.abs(c) * hy;
  });
}
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

function plan(V, far, m) {
  const B = boxes(far), dg = 0.08, dh = Math.PI / 72, R = V.R, step = R * dh, seen = new Set(), heap = [];
  const push = n => { heap.push(n); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p].f <= heap[i].f) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => {
    const t = heap[0], l = heap.pop();
    if (heap.length) {
      heap[0] = l;
      for (let i = 0; ;) { let a = 2 * i + 1; if (a >= heap.length) break; if (a + 1 < heap.length && heap[a + 1].f < heap[a].f) a++; if (heap[i].f <= heap[a].f) break; [heap[i], heap[a]] = [heap[a], heap[i]]; i = a; }
    }
    return t;
  };
  const key = u => Math.round(u.x / dg) + ',' + Math.round(u.y / dg) + ',' + Math.round(u.h / dh) + ',' + u.d;
  push({ x: 0, y: -7.75 + 0.8 * V.L, h: -D2, g: 0, f: 0, d: 0, k: 0, p: null });
  while (heap.length && seen.size < 3e6) {
    const u = pop(), K = key(u);
    if (seen.has(K)) continue;
    seen.add(K);
    // 끝: 통로 중심선에 나란하고, 마지막은 후진이며, 앞범퍼가 면 앞을 크게 넘지 않는다
    if (Math.abs(wrap(u.h)) < 0.02 && Math.abs(u.y) < 0.05 && u.d === -1 && u.x + 0.8 * V.L <= 1.7) {
      const out = [];
      for (let q = u; q.p; q = q.p) { const g = out[0]; if (g && g[0] === q.k && g[2] === q.d) g[1] += step; else out.unshift([q.k, step, q.d]); }
      return out;
    }
    for (const d of [1, -1]) for (const n of [-1, -0.5, 0, 0.5, 1]) {
      const k = n / R, a = k * d * step;
      let { x, y, h } = u;
      if (!n) { x += Math.cos(h) * d * step; y += Math.sin(h) * d * step; }
      else { x += (Math.sin(h + a) - Math.sin(h)) / k; y -= (Math.cos(h + a) - Math.cos(h)) / k; h = wrap(h + a); }
      if (Math.abs(x) > 11 || hit(x, y, h, V, B, m)) continue;
      const g = u.g + step + (u.d && d !== u.d ? 3 : 0) + (n !== u.k ? 0.6 : 0) + (Math.abs(n) > 0.6 ? 0.1 : 0);   // 꺾기 3 m · 조향 바꾸기 0.6 m 값
      const v = { x, y, h, g, f: g + Math.max(Math.abs(wrap(h)) * R * 0.8, Math.abs(y) * 0.6), d, k: n, p: u };
      if (!seen.has(key(v))) push(v);
    }
  }
  return null;
}

const margin = +(process.argv[2] || 0.1), only = (process.argv[3] || 'mini,sedan,suv').split(',');
for (const c of only) for (const far of [true, false]) {
  const [L, W] = CARS[c], wb = L * 0.6, P = plan({ L, W, wb, R: 1.25 * wb }, far, margin);
  console.log(far ? 'tight' : 'easy ', c + ':', P ? JSON.stringify(P.map(([k, l, d]) => [k, +l.toFixed(3), d])) : '없음 — 여유를 줄일 것');
}
