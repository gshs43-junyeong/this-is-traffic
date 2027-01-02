/* =============================================================================
   carmodel.js — 자동차 (모양 · 그리기). 고속도로 · 도시 · 주차장이 같이 쓴다

   모양 : 차종마다 단면을 이어 차체를 만들고(바퀴집은 실제로 파낸다), 등 · 유리 · 번호판 · 문틈은 차체 면에 투영해 붙인다.
          좌표는 x 앞 · y 왼쪽 · z 위 (m), 원점은 차 한가운데 바닥.
   그리기: 차종 · 거리 단계마다 한 번만 GPU 에 올리고, 차마다 자리 · 앞 · 왼쪽 벡터 · 색 · 등 상태만 보낸다(인스턴싱).
          ★ 정점을 매 프레임 자바스크립트로 옮기지 않는다 — 예전 상자 차보다 열 배 자세한데 프레임 시간은 줄었다.
          앞 · 왼쪽 벡터가 기울기(종단 · 편경사)를 담으므로 차체 · 바퀴 · 그림자가 함께 기운다.
   ========================================================================== */
'use strict';

/* 재질 — 셰이더가 번호로 가른다. 16 을 더하면 조향하는 앞바퀴 */
const CM = { paint: 0, fix: 1, glass: 2, head: 3, tail: 4, stop: 5, bl: 6, br: 7, rev: 8, lit: 9, steer: 16 };

/* ---------- 메쉬 빚기 ---------- */
class CarMB {
  constructor() { this.f = []; this.col = '#fff'; }
  /** 볼록 다각형. col: 색 글자 또는 도장 밝기(숫자). ref: 바깥을 가르는 안쪽 점, 또는 dir 바깥 방향 */
  face(pts, col, mat, ref, dir, dec) {
    const q = []; for (const p of pts) { const l = q[q.length - 1]; if (!l || Math.hypot(p[0] - l[0], p[1] - l[1], p[2] - l[2]) > 1e-4) q.push(p); }
    if (q.length > 2 && Math.hypot(q[0][0] - q[q.length - 1][0], q[0][1] - q[q.length - 1][1], q[0][2] - q[q.length - 1][2]) < 1e-4) q.pop();
    if (q.length < 3) return;
    let nx = 0, ny = 0, nz = 0; for (let i = 0; i < q.length; i++) { const a = q[i], b = q[(i + 1) % q.length]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); }
    const l = Math.hypot(nx, ny, nz); if (l < 1e-7) return;
    let d; if (dir) d = nx * dir[0] + ny * dir[1] + nz * dir[2]; else { const c = [0, 0, 0]; for (const p of q) for (let k = 0; k < 3; k++) c[k] += p[k] / q.length; d = nx * (c[0] - ref[0]) + ny * (c[1] - ref[1]) + nz * (c[2] - ref[2]); }
    if (d < 0) { q.reverse(); nx = -nx; ny = -ny; nz = -nz; }
    const c = typeof col === 'number' ? [col * 255, col * 255, col * 255] : hexRgb(col);
    this.f.push({ q, n: [nx / l, ny / l, nz / l], A: l, c, m: mat, d: dec ? (dec === true ? 1 : dec) : 0, st: this.st || 0, wh: this.wh || 0 });
  }
  /** 좌우 대칭으로 하나씩 */
  both(pts, col, mat, ref, dir, dec) { this.face(pts, col, mat, ref, dir, dec); this.face(pts.map((p) => [p[0], -p[1], p[2]]), col, mat, ref && [ref[0], -ref[1], ref[2]], dir && [dir[0], -dir[1], dir[2]], dec); }
  /** 상자. skip: 그리지 않을 면 글자 (x X y Y z Z — 소문자 음의 쪽) */
  box(x0, x1, y0, y1, z0, z1, col, mat = CM.fix, skip = 'z') {
    const P = (a, b, c) => [a ? x1 : x0, b ? y1 : y0, c ? z1 : z0], F = (k, a, d) => { if (!skip.includes(k)) this.face(a.map((v) => P(...v)), col, mat, null, d); };
    F('x', [[0, 0, 0], [0, 1, 0], [0, 1, 1], [0, 0, 1]], [-1, 0, 0]); F('X', [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]], [1, 0, 0]);
    F('y', [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], [0, -1, 0]); F('Y', [[0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1]], [0, 1, 0]);
    F('z', [[0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0]], [0, 0, -1]); F('Z', [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], [0, 0, 1]);
  }
  /** 차체에 쏘아 붙일 때 쓸 면을 굳힌다 (이 뒤에 붙인 것에는 다시 붙지 않는다) */
  freeze() { this.S = []; for (const f of this.f) for (let i = 1; i + 1 < f.q.length; i++) this.S.push([f.q[0], f.q[i], f.q[i + 1], f.n]); }
  /** 바깥에서 축 방향으로 쏜 선이 처음 닿는 자리. ax 0 앞뒤 · 1 옆 · 2 위, sg 쏘는 쪽 */
  hit(ax, sg, u, v) {
    const [a, b] = ax === 0 ? [1, 2] : ax === 1 ? [0, 2] : [0, 1]; let best = null;
    for (const [p, q, r, n] of this.S) {
      if (n[ax] * sg < 0.22) continue;      // 비스듬히 스치는 면에는 붙이지 않는다 — 등이 옆면으로 길게 늘어졌다
      const d = (q[a] - p[a]) * (r[b] - p[b]) - (r[a] - p[a]) * (q[b] - p[b]); if (Math.abs(d) < 1e-9) continue;
      const s = ((u - p[a]) * (r[b] - p[b]) - (r[a] - p[a]) * (v - p[b])) / d, t = ((q[a] - p[a]) * (v - p[b]) - (u - p[a]) * (q[b] - p[b])) / d;
      if (s < -1e-6 || t < -1e-6 || s + t > 1 + 1e-6) continue;
      const w = p[ax] + s * (q[ax] - p[ax]) + t * (r[ax] - p[ax]); if (best === null || w * sg > best * sg) best = w;
    }
    return best;
  }
  /** 네 모서리(u, v)를 차체 면에 붙인다 — 칸을 나눠 굽은 면을 따라간다 */
  decal(ax, sg, C, col, mat, nu = 1, nv = 1, off = 0.006) {
    const at = (s, t) => { const u = lerp(lerp(C[0][0], C[1][0], s), lerp(C[3][0], C[2][0], s), t), v = lerp(lerp(C[0][1], C[1][1], s), lerp(C[3][1], C[2][1], s), t), w = this.hit(ax, sg, u, v); if (w === null) return null; const q = w + sg * off; return ax === 0 ? [q, u, v] : ax === 1 ? [u, q, v] : [u, v, q]; };
    const D = [0, 0, 0]; D[ax] = sg;
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const p = [at(i / nu, j / nv), at((i + 1) / nu, j / nv), at((i + 1) / nu, (j + 1) / nv), at(i / nu, (j + 1) / nv)]; if (p.every(Boolean) && Math.max(...p.map((e) => e[ax])) - Math.min(...p.map((e) => e[ax])) < 0.34 / Math.min(nu, 3)) this.face(p, col, mat, null, D, clamp(Math.round(off / 0.006), 1, 4)); }
  }
  /** 좌우 한 쌍. ax 0 이면 y 를, ax 1 이면 쏘는 쪽을 뒤집는다 */
  pair(ax, sg, C, col, mat, nu, nv, mat2, off) {
    if (ax === 1) { this.decal(1, 1, C, col, mat, nu, nv, off); this.decal(1, -1, C, col, mat2 === undefined ? mat : mat2, nu, nv, off); }
    else { this.decal(ax, sg, C, col, mat, nu, nv, off); this.decal(ax, sg, C.map((c) => [-c[0], c[1]]), col, mat2 === undefined ? mat : mat2, nu, nv, off); }
  }
  /** 바퀴 — 접지면 · 옆벽 · 휠살 · 안쪽 면. y 는 바깥 면, sd 는 바깥 쪽.
      ★ 안쪽 면을 빼지 말 것 — 뒷면은 그리지 않으므로 차 밑으로 보이는 건너편 바퀴가 테두리만 남고 비쳐 보였다 */
  wheel(x, y, r, w, sd, q, st, dual) {
    const n = q > 1 ? 18 : q > 0 ? 12 : q ? 6 : 10, P = (a, k, yy) => [x + Math.cos(a) * r * k, yy, r + Math.sin(a) * r * k], T = '#1b1c1f', o = [0, sd, 0], yi = y - sd * w; this.st = st && q > 0 ? 1 : 0;
    this.wh = q > 0 ? Math.round((x + 10) * 500) * 1000 + Math.round(r * 1000) : 0;      // 굴러가는 면 — 셰이더가 이 축(앞뒤 자리 · 반지름)을 중심으로 돌린다. 한 실수에 담아도 2 mm 까지 맞는다
    const disc = (m, k, yy, c, d, dec, e = 0) => this.face(Array.from({ length: m }, (_, i) => P((i + e) / m * TAU, k, yy)), c, CM.fix, null, d, dec);
    if (q < 1) {      // 멀리 — 둥근 옆면 · 휠과 차 밑으로 나온 아래 반쪽만
      disc(n, 1, y, T, o, 1); if (q < 0) return;
      disc(6, 0.6, y + sd * 0.005, dual ? '#85898e' : '#94989d', o, 2);
      for (let i = 5; i < 10; i++) this.face([P(i / 10 * TAU, 1, y), P((i + 1) / 10 * TAU, 1, y), P((i + 1) / 10 * TAU, 1, yi), P(i / 10 * TAU, 1, yi)], '#141517', CM.fix, [x, y, r]);
      this.face(Array.from({ length: 6 }, (_, i) => P((5 + i) / 10 * TAU, 1, yi)), '#0f1012', CM.fix, null, [0, -sd, 0]); return;
    }
    const yr = q > 1 ? y - sd * (dual ? 0.10 : 0.03) : y, u = q > 1 ? sd * 0.02 : sd * 0.006, sp = dual ? 8 : 5, m = sp * 2;
    for (let i = 0; i < n; i++) {
      const a = i / n * TAU, b = (i + 1) / n * TAU;
      this.face([P(a, 1, y), P(b, 1, y), P(b, 1, yi), P(a, 1, yi)], '#141517', CM.fix, [x, y, r]);
      if (q > 1) this.face([P(a, 1, y), P(b, 1, y), P(b, 0.68, yr), P(a, 0.68, yr)], T, CM.fix, null, o);
    }
    disc(n, 1, yi, '#101113', [0, -sd, 0]); disc(8, 0.6, yi - sd * 0.006, '#202225', [0, -sd, 0], 1);      // 안쪽 — 옆벽과 휠 안통
    if (q < 2) disc(n, 1, y, T, o);
    disc(q > 1 ? n : m, 0.68, q > 1 ? yr : yr + u * 0.5, '#26282b', o, q > 1 ? 0 : 1);
    for (let i = 0; i < sp; i++) { const a = i / sp * TAU + 0.3, h = dual ? 0.2 : 0.17; this.face([P(a - 0.42, 0.15, yr + u), P(a + 0.42, 0.15, yr + u), P(a + h, 0.66, yr + u), P(a - h, 0.66, yr + u)], dual ? '#8d9196' : '#a9adb2', CM.fix, null, o, q > 1 ? 0 : 2); }
    disc(6, 0.2, yr + u * 1.5, '#6d7176', o, q > 1 ? 0 : 3);
    this.st = this.wh = 0;
  }
  /** 매끈한 법선(접히는 각 crease 안에서 이웃 면과 섞는다)을 구하고 정점 · 색인을 만든다 */
  done(crease = 0.80) {
    const at = new Map(), K = (p) => Math.round(p[0] * 2e3) + ',' + Math.round(p[1] * 2e3) + ',' + Math.round(p[2] * 2e3);
    for (const f of this.f) if (!f.d) for (const p of f.q) { const k = K(p); let a = at.get(k); if (!a) at.set(k, a = []); a.push(f); }
    const V = [], ids = new Map(), I = [];
    for (const f of this.f) {
      const id = f.q.map((p) => {
        let n = f.n; if (!f.d) { const s = [0, 0, 0]; for (const g of at.get(K(p))) if (g.st === f.st && f.n[0] * g.n[0] + f.n[1] * g.n[1] + f.n[2] * g.n[2] > crease) for (let i = 0; i < 3; i++) s[i] += g.n[i] * g.A; const l = Math.hypot(...s) || 1; n = s.map((v) => v / l); }
        const b = n.map((v) => Math.round(clamp(v, -1, 1) * 127)), m = f.m + (f.st ? CM.steer : 0), key = K(p) + '|' + b + '|' + f.c + '|' + m + '|' + f.d + '|' + f.wh;
        let i = ids.get(key); if (i === undefined) { i = V.length; ids.set(key, i); V.push([p, b, f.c, m, f.d, f.wh]); } return i;
      });
      for (let i = 1; i + 1 < id.length; i++) I.push(id[0], id[i], id[i + 1]);
    }
    const B = new ArrayBuffer(V.length * 24), F = new Float32Array(B), S = new Int8Array(B), U = new Uint8Array(B);
    V.forEach(([p, b, c, m, d, w], i) => { const o = i * 24; F[i * 6] = p[0]; F[i * 6 + 1] = p[1]; F[i * 6 + 2] = p[2]; F[i * 6 + 3] = w; S[o + 16] = b[0]; S[o + 17] = b[1]; S[o + 18] = b[2]; S[o + 19] = d * 31; for (let k = 0; k < 3; k++) U[o + 20 + k] = clamp(Math.round(c[k]), 0, 255); U[o + 23] = m; });
    return { v: B, nv: V.length, i: new Uint16Array(I), n: I.length };
  }
}
/* 붙인 것은 겹(off / 6 mm)마다 시선 쪽으로 조금씩 당긴다 — 같은 면 위에서 깜빡이지 않게 (셰이더의 n.w) */
const hexRgb = (h) => { h = h.slice(1); if (h.length === 3) h = h.replace(/./g, '$&$&'); return [0, 2, 4].map((i) => parseInt(h.substr(i, 2), 16)); };

/* ---------- 승용차 갈래 ----------
   S: 단면 [x, 위 높이, 허리선, 아래 높이, 반폭 비율, 칸] — 뒤에서 앞으로. 칸(이 단면에서 다음 단면까지)은
   d 트렁크·보닛 · g 뒷유리 · r 지붕(옆은 유리) · c 지붕(옆은 막힌 기둥) · b 지붕(옆은 검은 기둥) · w 앞유리 */
const CAR_SPEC = {
  sedan: { L: 4.72, W: 0.915, yr: 0.60, r: 0.335, ax: [1.41, -1.40], zb: 0.21,
    S: [[-2.36, 0.88, 0.80, 0.34, 0.80, 'd'], [-2.31, 1.02, 0.92, 0.28, 0.90, 'd'], [-2.12, 1.065, 0.97, 0.24, 0.965, 'd'], [-1.74, 1.075, 0.975, 0.21, 1, 'g'], [-0.98, 1.395, 0.965, 0.21, 1, 'c'], [-0.86, 1.42, 0.96, 0.21, 1, 'r'], [-0.12, 1.462, 0.945, 0.21, 1, 'b'], [-0.02, 1.462, 0.943, 0.21, 1, 'r'], [0.44, 1.415, 0.935, 0.21, 1, 'w'], [1.20, 1.02, 0.905, 0.21, 0.995, 'd'], [1.76, 0.93, 0.85, 0.21, 0.98, 'd'], [2.12, 0.82, 0.76, 0.22, 0.93, 'd'], [2.28, 0.725, 0.69, 0.23, 0.86, 'd'], [2.36, 0.60, 0.57, 0.27, 0.74, 'd']],
    head: [[0.42, 0.585], [0.80, 0.62], [0.81, 0.735], [0.46, 0.695]], grille: [0.40, 0.375, 0.655, 0.33], low: [0.66, 0.285, 0.345], tail: [[0.44, 0.80], [0.84, 0.80], [0.82, 0.93], [0.44, 0.90]], bar: 0.875, plateR: 0.62, plateF: 0.40, hand: 0.83 },
  suv: { L: 4.70, W: 0.935, yr: 0.665, r: 0.365, ax: [1.40, -1.36], zb: 0.27, clad: 1, pano: 1,
    S: [[-2.35, 0.98, 0.88, 0.40, 0.84, 'd'], [-2.31, 1.12, 1.02, 0.34, 0.93, 'g'], [-1.98, 1.60, 1.09, 0.29, 0.985, 'c'], [-1.66, 1.645, 1.085, 0.27, 1, 'r'], [-1.05, 1.685, 1.075, 0.27, 1, 'b'], [-0.95, 1.69, 1.073, 0.27, 1, 'r'], [-0.10, 1.70, 1.06, 0.27, 1, 'b'], [0.0, 1.70, 1.058, 0.27, 1, 'r'], [0.44, 1.655, 1.05, 0.27, 1, 'w'], [1.14, 1.19, 1.02, 0.27, 0.995, 'd'], [1.76, 1.115, 0.985, 0.27, 0.98, 'd'], [2.12, 1.03, 0.92, 0.28, 0.94, 'd'], [2.28, 0.90, 0.83, 0.30, 0.88, 'd'], [2.35, 0.74, 0.70, 0.35, 0.78, 'd']],
    head: [[0.50, 0.70], [0.83, 0.73], [0.84, 0.87], [0.52, 0.85]], grille: [0.47, 0.49, 0.83, 0.40], low: [0.66, 0.36, 0.44], tail: [[0.50, 0.90], [0.85, 0.90], [0.86, 1.07], [0.52, 1.05]], bar: 1.02, plateR: 0.74, plateF: 0.52, hand: 0.95 },
  mini: { L: 3.60, W: 0.80, yr: 0.585, r: 0.29, ax: [1.22, -1.19], zb: 0.20,
    S: [[-1.80, 0.92, 0.82, 0.32, 0.86, 'd'], [-1.77, 1.03, 0.94, 0.26, 0.94, 'g'], [-1.52, 1.42, 0.98, 0.22, 0.99, 'c'], [-1.28, 1.475, 0.975, 0.20, 1, 'r'], [-0.42, 1.52, 0.955, 0.20, 1, 'b'], [-0.33, 1.52, 0.953, 0.20, 1, 'r'], [0.36, 1.47, 0.94, 0.20, 1, 'w'], [1.02, 1.045, 0.91, 0.20, 0.99, 'd'], [1.44, 0.94, 0.85, 0.20, 0.965, 'd'], [1.68, 0.81, 0.75, 0.22, 0.91, 'd'], [1.80, 0.61, 0.57, 0.27, 0.78, 'd']],
    head: [[0.42, 0.63], [0.69, 0.65], [0.68, 0.77], [0.44, 0.73]], grille: [0.34, 0.33, 0.52, 0.30], low: [0.5, 0.28, 0.325], tail: [[0.54, 0.78], [0.735, 0.78], [0.735, 1.0], [0.57, 1.0]], plateR: 0.60, plateF: 0.40, hand: 0.82 },
  van: { L: 5.15, W: 0.995, yr: 0.76, r: 0.355, ax: [1.62, -1.48], zb: 0.25,
    S: [[-2.575, 0.98, 0.88, 0.38, 0.88, 'd'], [-2.55, 1.10, 1.01, 0.32, 0.95, 'g'], [-2.33, 1.70, 1.07, 0.27, 0.99, 'c'], [-2.12, 1.76, 1.065, 0.25, 1, 'r'], [-1.12, 1.80, 1.055, 0.25, 1, 'b'], [-1.02, 1.80, 1.053, 0.25, 1, 'r'], [0.16, 1.80, 1.035, 0.25, 1, 'b'], [0.27, 1.80, 1.033, 0.25, 1, 'r'], [0.86, 1.745, 1.025, 0.25, 1, 'w'], [1.72, 1.17, 0.99, 0.25, 0.99, 'd'], [2.12, 1.06, 0.95, 0.25, 0.97, 'd'], [2.38, 0.95, 0.87, 0.27, 0.92, 'd'], [2.52, 0.80, 0.76, 0.29, 0.86, 'd'], [2.575, 0.66, 0.63, 0.34, 0.76, 'd']],
    head: [[0.50, 0.68], [0.86, 0.71], [0.87, 0.83], [0.52, 0.80]], grille: [0.47, 0.43, 0.77, 0.42], low: [0.68, 0.35, 0.405], tail: [[0.58, 0.90], [0.91, 0.90], [0.92, 1.06], [0.60, 1.05]], bar: 1.0, plateR: 0.72, plateF: 0.45, hand: 0.93 },
};

/** 먼 차의 발 — 바깥 옆모습(여섯모)과, 앞뒤에서 차 밑으로 보이는 타이어 */
function feet(M, xs, W, r, zb) {
  const K = '#141517', fw = Math.max(...xs), bk = Math.min(...xs);
  for (const x of xs) M.both([[x - r * 0.6, W, 0], [x + r * 0.6, W, 0], [x + r, W, r], [x + r * 0.55, W, r * 1.9], [x - r * 0.55, W, r * 1.9], [x - r, W, r]], K, CM.fix, null, [0, 1, 0], 1);
  for (const [x, d] of [[bk - r, -1], [fw + r, 1]]) M.both([[x, W * 0.66, 0.02], [x, W * 0.97, 0.02], [x, W * 0.97, zb + 0.12], [x, W * 0.66, zb + 0.12]], K, CM.fix, null, [d, 0, 0]);
}
/** 먼 승용차 — 화면에서 폭 열 화소 안쪽. 보닛 · 유리 기울기 · 바퀴 · 등만 남긴다.
    ★ 상자로 줄이지 말 것 — 저사양에서 260 m 부터 바퀴 없는 상자였는데 눈에 바로 띄었다. 상자는 네댓 화소가 안 될 때만 */
function silMesh(key) {
  const M = new CarMB(), o = CAR_SPEC[key], W = o.W, L = o.L / 2, S = o.S, at = (k) => S.find((s) => s[5] === k), n = S.length, w = at('w'), g = at('g'), rf = at('r'), c = S[S.indexOf(w) + 1], h = S[n - 2], e = S[n - 1], b = S[0], z0 = o.zb + 0.1, y = W * 0.78, G = '#1a2027';
  M.both([[-L, W, z0], [L, W, z0], [L, W, e[1]], [h[0], W, h[1]], [c[0], W, c[1]], [g[0], W, g[1]], [-L, W, b[1]]], 1, CM.paint, null, [0, 1, 0]);
  M.both([[-L, W * 0.98, o.zb - 0.02], [L, W * 0.98, o.zb - 0.02], [L, W * 0.98, z0], [-L, W * 0.98, z0]], '#1c1e20', CM.fix, null, [0, 1, 0]);
  const T = (p, q, a, d, col, m, nx) => M.face([[p[0], -a, p[1]], [p[0], a, p[1]], [q[0], d, q[1]], [q[0], -d, q[1]]], col, m, null, [nx, 0, 1]);
  T(b[1] < g[1] ? [-L, b[1]] : b, g, W, W, 1, CM.paint, 0); T(c, h, W, W, 1, CM.paint, 0.1); T(h, [L, e[1]], W, W, 1, CM.paint, 0.5);
  T(g, rf, W, y, G, CM.glass, -1); T(rf, w, y, y, 1, CM.paint, 0); T(w, c, y, W, G, CM.glass, 1);
  M.both([[g[0] + 0.28, W * 0.985, g[1]], [c[0], W, c[1]], [w[0], y, w[1]], [rf[0] + 0.1, y, rf[1]]], G, CM.glass, null, [0, 1, 0]);
  M.both([[g[0], W, g[1]], [g[0] + 0.28, W * 0.985, g[1]], [rf[0] + 0.1, y, rf[1]], [rf[0], y, rf[1]]], 1, CM.paint, null, [0, 1, 0]);
  for (const [d, z, q] of [[-1, b[1], o.tail], [1, e[1], o.head]]) {
    const x = d * L, V = (a0, a1, u, v, k) => [[x + d * k, a0, u], [x + d * k, a1, u], [x + d * k, a1, v], [x + d * k, a0, v]], F = [d, 0, 0], ys = q.map((p) => p[0]), zs = q.map((p) => p[1]);
    M.face(V(-W, W, z0, z, 0), 1, CM.paint, null, F); M.face(V(-W * 0.96, W * 0.96, o.zb - 0.02, z0 + 0.04, 0.004), '#1c1e20', CM.fix, null, F);
    M.both(V(Math.min(...ys), W * 0.97, Math.min(...zs) - 0.02, Math.max(...zs), 0.03), '#ffffff', d > 0 ? CM.head : CM.tail, null, F, 1);
  }
  feet(M, o.ax, W + 0.012, o.r, o.zb); return M.done();
}
/** 몇 화소짜리 차 — 몸통 · 지붕 · 유리만 (18 삼각형). ★ 옆 유리를 빼면 지붕이 허공에 뜨고 그 사이로 하늘이 비친다 */
function dotMesh(key) {
  const M = new CarMB(), o = CAR_SPEC[key], L = o ? o.L / 2 : 2.55, W = o ? o.W : 0.86, a = o ? o.S.find((s) => s[5] === 'w') : [1.5, 1.9, 1.0], b = o ? o.S.find((s) => s[5] === 'g') : [-2.4, 1.9, 1.0], zs = a[2] + 0.04, zt = Math.max(...(o ? o.S.map((s) => s[1]) : [1.95])), X0 = b[0] + 0.5, X1 = a[0] - 0.1;
  for (const e of [-1, 1]) { M.face([[-L, e * W, 0.24], [L, e * W, 0.24], [L, e * W, zs], [-L, e * W, zs]], 1, CM.paint, null, [0, e, 0]); M.face([[e * L, -W, 0.24], [e * L, W, 0.24], [e * L, W, zs], [e * L, -W, zs]], 1, CM.paint, null, [e, 0, 0]); }
  M.face([[X0, -W, zt], [X1, -W, zt], [X1, W, zt], [X0, W, zt]], 1, CM.paint, null, [0, 0, 1]);
  M.both([[-L, W, zs], [L, W, zs], [X1, W, zt], [X0, W, zt]], '#1a2027', CM.glass, null, [0, 1, 0]);
  for (const [p, q, e] of [[-L, X0, -1], [L, X1, 1]]) M.face([[p, -W, zs], [p, W, zs], [q, W, zt], [q, -W, zt]], '#1a2027', CM.glass, null, [e, 0, 0.5]);
  return M.done();
}
/* q: 2 가까이 · 1 중간 · 0 멀리 · -1 아주 멀리(단면을 더 던다) */
function carMeshOf(key, q) {
  if (q < -1) return q < -2 ? dotMesh(key) : silMesh(key);
  const far = q < 0; if (far) q = 0;
  const o = CAR_SPEC[key], M = new CarMB(), W = o.W, L = o.L / 2, ra = o.r + 0.062, BLK = '#15171a', GL = '#10151b';
  // 단면 — 바퀴집 자리에는 단면을 더 넣어 아래 모서리가 바퀴를 따라 돈다
  let S = o.S.map((s) => ({ x: s[0], zt: s[1], zs: s[2], zb: s[3], w: s[4], k: s[5] }));
  const mid = (x) => { let i = 0; while (i + 2 < S.length && S[i + 1].x < x) i++; const a = S[i], b = S[i + 1], f = clamp((x - a.x) / (b.x - a.x), 0, 1); return { x, zt: lerp(a.zt, b.zt, f), zs: lerp(a.zs, b.zs, f), zb: lerp(a.zb, b.zb, f), w: lerp(a.w, b.w, f), k: a.k }; };
  if (q) {
    const F = q > 1 ? [-1, -0.94, -0.78, -0.5, -0.18, 0.18, 0.5, 0.78, 0.94, 1] : [-1, -0.55, 0.55, 1], add = [];
    for (const c of o.ax) { for (const f of F) add.push(mid(c + f * ra)); if (q > 1) for (const e of [-1, 1]) add.push(mid(c + e * (ra + 0.004))); }
    if (q < 2) S = S.filter((s, i) => s.k !== 'd' || (i !== 1 && i !== S.length - 2));
    S = S.concat(add).sort((a, b) => a.x - b.x).filter((s, i, A) => !i || s.x - A[i - 1].x > 0.0015);
  } else { S = S.filter((s, i) => s.k !== 'b' && (s.k !== 'd' || (i !== 1 && i !== S.length - 2))); if (far) { const A = S; S = A.filter((s, i) => !i || i > A.length - 3 || s.k !== A[i - 1].k || A[i + 1].k !== s.k); } }
  const cab = (i) => 'crb'.includes(S[i].k) || (i && 'crb'.includes(S[i - 1].k));       // 지붕이 있는 단면
  const wz = S.find((s) => s.k === 'w'), cw = S[S.findIndex((s, i) => i && S[i - 1].k === 'w' && s.k !== 'w')], gz = S.find((s) => s.k === 'g'), ge = S[S.findIndex((s, i) => i && S[i - 1].k === 'g' && s.k !== 'g')];
  const sec = (s, i) => {
    const w = W * s.w, zc = o.ax.map((c) => { const d = s.x - c; return Math.abs(d) <= ra + 1e-6 ? o.r + Math.sqrt(Math.max(0, ra * ra - d * d)) : -1; }), za = q ? Math.max(...zc) : -1, zb = Math.max(s.zb, za), h = s.zs - s.zb;
    const p = [[s.x, za > 0 ? w * 0.985 : w * 0.93, zb], [s.x, w * 0.99, Math.max(s.zb + h * 0.2, zb + 0.012)], [s.x, w, Math.max(s.zb + h * 0.62, zb + 0.03)], [s.x, w * 0.955, Math.max(s.zs, zb + 0.05)]];
    // 위쪽 — 칸(지붕)과 보닛 사이는 앞 · 뒤 유리가 비스듬히 잇는다: a 0 보닛 1 지붕
    let a = cab(i) ? 1 : 0;
    if (s.k === 'w' && s !== wz) a = clamp((cw.x - s.x) / (cw.x - wz.x), 0, 1); if (s.k === 'g' && s !== gz) a = clamp((s.x - gz.x) / (ge.x - gz.x), 0, 1);
    const d = [[w * 0.90, lerp(s.zs, s.zt, 0.42)], [w * 0.82, lerp(s.zs, s.zt, 0.70)], [w * 0.745, lerp(s.zs, s.zt, 0.86)], [w * 0.40, lerp(s.zs, s.zt, 0.985)], [0, s.zt]];
    const c = [[w * 0.905, s.zs + 0.018], [lerp(w * 0.905, o.yr, 0.82), lerp(s.zs, s.zt, 0.83)], [o.yr, s.zt - 0.035], [o.yr * 0.55, s.zt - 0.006], [0, s.zt]];
    for (let j = 0; j < 5; j++) p.push([s.x, lerp(d[j][0], c[j][0], a), lerp(d[j][1], c[j][1], a)]);
    return p;
  };
  const P = S.map(sec), rows = q > 1 ? [0, 1, 2, 3, 4, 5, 6, 7, 8] : q ? (o.clad ? [0, 1, 2, 3, 4, 6, 8] : [0, 2, 3, 4, 6, 8]) : o.clad ? [0, 1, 3, 5, 8] : [0, 3, 5, 8];
  for (let i = 0; i + 1 < S.length; i++) {
    const A = P[i], B = P[i + 1], k = S[i].k, xm = (S[i].x + S[i + 1].x) / 2, ref = [xm, 0, (S[i].zs + S[i].zb) / 2];
    for (let r = 0; r + 1 < rows.length; r++) {
      const j = rows[r], e = rows[r + 1], cabin = 'crbwg'.includes(k); let col = 1, mat = CM.paint;
      if (j === 0 && o.clad) { col = '#2a2c2f'; mat = CM.fix; }
      else if (j === 0) col = 0.86;
      else if (j === 3 && q && cabin && k !== 'g') { col = BLK; mat = CM.fix; }
      else if (cabin && (j === 4 || (!q && j === 3))) { if (k === 'r' || k === 'w' || (k === 'g' && 0)) { col = GL; mat = CM.glass; } else if (k === 'b') { col = '#0c0e11'; mat = CM.fix; } }
      else if (j >= [5, 4, 6][q] && (k === 'w' || k === 'g')) { col = GL; mat = CM.glass; }
      else if (j >= 7 && o.pano && k !== 'c' && cabin) { col = '#0b0d10'; mat = CM.glass; }
      M.both([A[j], B[j], B[e], A[e]], col, mat, ref);
    }
  }
  // 앞 · 뒤 마구리
  for (const [A, sg] of [[P[0], -1], [P[P.length - 1], 1]]) { const R = rows.map((j) => A[j]); for (let r = 0; r + 1 < R.length; r++) { const a = R[r], b = R[r + 1]; M.both([a, b, [b[0], 0, b[2]], [a[0], 0, a[2]]], r ? 1 : o.clad ? '#2a2c2f' : 0.8, !r && o.clad ? CM.fix : CM.paint, null, [sg, 0, 0]); } }
  M.freeze();
  const wr = o.r, front = 1, back = -1;
  // 바퀴와 바퀴집
  if (q) for (const x of o.ax) {
    for (const s of [1, -1]) M.wheel(x, s * (W - 0.025), wr, 0.22, s, q, x > 0);
    const yi = W * 0.70, n = q > 1 ? 10 : 6, A = []; for (let k = 0; k <= n; k++) { const a = Math.PI * k / n, R = ra + (k && k < n ? 0.006 : 0); A.push([x + Math.cos(a) * R, o.r + Math.sin(a) * R]); }
    M.both([...A.map((p) => [p[0], yi, p[1]]), [x - ra, yi, 0.16], [x + ra, yi, 0.16]], '#08090a', CM.fix, null, [0, 1, 0]);
    const yo = (p) => W * mid(p[0]).w * 0.984; A.unshift([x + ra, o.zb]); A.push([x - ra, o.zb]);      // 바퀴집 안벽 — 축보다 아래도 막는다(빼면 바퀴 뒤로 하늘이 비친다)
    for (let k = 0; k + 1 < A.length; k++) M.both([[A[k][0], yi, A[k][1]], [A[k + 1][0], yi, A[k + 1][1]], [A[k + 1][0], yo(A[k + 1]), A[k + 1][1]], [A[k][0], yo(A[k]), A[k][1]]], '#0a0b0c', CM.fix, null, [x - (A[k][0] + A[k + 1][0]) / 2, 0, o.r - (A[k][1] + A[k + 1][1]) / 2]);
  } else for (const x of o.ax) for (const s of [1, -1]) M.wheel(x, s * (W + 0.006), wr, 0.22, s, far ? -1 : 0);
  if (!far) M.face([[-L + 0.2, -W * 0.92, o.zb + 0.02], [L - 0.2, -W * 0.86, o.zb + 0.02], [L - 0.2, W * 0.86, o.zb + 0.02], [-L + 0.2, W * 0.92, o.zb + 0.02]], '#0c0d0e', CM.fix, null, [0, 0, -1]);      // 밑판
  // 등 · 그릴 · 번호판
  const rect = (y, z0, z1) => [[-y, z0], [y, z0], [y, z1], [-y, z1]], H = o.head, T = o.tail, sub = (C, a, b) => [0, 1].map((e) => [lerp(C[0][0], C[1][0], e), lerp(lerp(C[0][1], C[3][1], a), lerp(C[1][1], C[2][1], a), e)]).concat([1, 0].map((e) => [lerp(C[3][0], C[2][0], e), lerp(lerp(C[0][1], C[3][1], b), lerp(C[1][1], C[2][1], b), e)]));
  const [gy, g0, g1, gy2] = o.grille;
  M.decal(0, front, [[-gy2, g0], [gy2, g0], [gy, g1], [-gy, g1]], '#121417', CM.fix, q > 1 ? 4 : 2, q > 1 ? 5 : 1);
  if (q) {
    if (q > 1) for (let k = 1; k < 5; k++) { const z = lerp(g0, g1, k / 5), y = lerp(gy2, gy, k / 5) - 0.02; M.decal(0, front, rect(y, z - 0.006, z + 0.006), '#5c6167', CM.fix, 4, 1, 0.012); }
    M.decal(0, front, rect(o.low[0], o.low[1], o.low[2]), '#17191b', CM.fix, q > 1 ? 4 : 2, 1);
    M.pair(0, front, sub(H, 0, 1), '#1b1e22', CM.fix, q > 1 ? 6 : 3, q > 1 ? 3 : 1); M.decal(0, back, rect(o.W * 0.74, S[0].zb + 0.012, S[0].zb + 0.13), '#1c1e20', CM.fix, q > 1 ? 4 : 2, 1);
    const wy = o.W; if (q > 1) M.pair(0, front, [[wy * 0.60, o.plateF - 0.07], [wy * 0.80, o.plateF - 0.03], [wy * 0.82, o.plateF + 0.07], [wy * 0.70, o.plateF + 0.05]], '#17191c', CM.fix, 3, 3);
    if (q > 1) { const z0 = o.plateR - 0.12, z1 = T[0][1] - 0.02; M.decal(0, back, rect(wy * 0.78, z0 - 0.005, z0 + 0.005), 0.45, CM.paint, 6, 1); M.pair(0, back, [[wy * 0.60, z0], [wy * 0.61, z0], [wy * 0.66, z1], [wy * 0.65, z1]], 0.45, CM.paint, 1, 3); }
    M.pair(0, front, sub(H, 0.42, 0.92).map((c) => [c[0] * 0.985 + 0.004, c[1]]), '#ffffff', CM.head, q > 1 ? 6 : 3, q, undefined, 0.012); M.pair(0, front, sub(H, 0.10, 0.34), '#ffffff', CM.bl, q > 1 ? 6 : 3, 1, CM.br, 0.012);
    M.pair(0, back, T, '#ffffff', CM.tail, q > 1 ? 5 : 3, q > 1 ? 3 : 1); M.pair(0, back, sub(T, 0.10, 0.36).map((c) => [lerp(c[0], (T[0][0] + T[1][0]) / 2, 0.24), c[1]]), '#ffffff', CM.bl, q > 1 ? 4 : 2, 1, CM.br, 0.012);
    if (q > 1) M.pair(0, back, sub(T, 0.42, 0.56).map((c) => [lerp(c[0], (T[0][0] + T[1][0]) / 2, 0.55), c[1]]), '#ffffff', CM.rev, 1, 1, undefined, 0.012);
    if (o.bar) M.decal(0, back, rect(T[0][0], o.bar - 0.013, o.bar + 0.013), '#ffffff', CM.tail, 4, 1);
    for (const [z, sg] of [[o.plateF, 1], [o.plateR, -1]]) { M.decal(0, sg, rect(0.27, z - 0.062, z + 0.062), '#22262b', CM.fix, 1, 1, 0.012); M.decal(0, sg, rect(0.26, z - 0.052, z + 0.052), '#eef0ee', CM.fix, 1, 1, 0.018); if (q > 1) for (const [a, b] of [[-0.20, -0.11], [-0.08, -0.03], [0.0, 0.20]]) M.decal(0, sg, [[a, z - 0.03], [b, z - 0.03], [b, z + 0.03], [a, z + 0.03]], '#4a4f55', CM.fix, 1, 1, 0.024); }
  } else { const k = (C, e) => C.map((c) => [c[0] * e, c[1]]); M.pair(0, front, k(H, 0.88), '#ffffff', CM.head, 2); M.pair(0, back, k(T, 0.80), '#ffffff', CM.tail); }      // 먼 차는 끝 단면이 좁다 — 안으로 모아야 면에 붙는다
  if (q) {
    // 뒷유리 위 보조 제동등 · 거울
    const s = ge; M.box(s.x - 0.05, s.x + 0.03, -0.16, 0.16, s.zt - 0.055, s.zt - 0.03, '#ffffff', CM.stop, 'zXyYZ');
    const mx = lerp(wz.x, cw.x, 0.62), mz = mid(mx).zs + 0.05; for (const e of [1, -1]) { const y0 = W * 0.95, y1 = W + 0.15, B = [[y0, mz + 0.02], [y1, mz + 0.005], [y1 + 0.02, mz + 0.10], [y0 + 0.02, mz + 0.12]].map((c) => [mx - 0.07, c[0] * e, c[1]]), G = [[y0, mz + 0.035], [y1 - 0.05, mz + 0.03], [y1 - 0.04, mz + 0.08], [y0 + 0.02, mz + 0.09]].map((c) => [mx + 0.09, c[0] * e, c[1]]), c = [mx, e * (y0 + y1) / 2, mz + 0.06];
      for (let i = 0; i < 4; i++) M.face([B[i], B[(i + 1) % 4], G[(i + 1) % 4], G[i]], i ? 0.95 : '#17191c', i ? CM.paint : CM.fix, c); M.face(G, 0.95, CM.paint, null, [1, 0, 0]); M.face(B, '#3b434c', CM.glass, null, [-1, 0, 0]); }
  }
  if (q > 1) {
    // 문틈 · 손잡이 · 창틀 아래 몰딩 · 지느러미 안테나
    const B = o.S.filter((s) => s[5] === 'b').map((s) => s[0] + 0.05), zz = mid(0), ln = (x, z0, z1, x1 = x) => M.pair(1, 1, [[x - 0.006, z0], [x + 0.006, z0], [x1 + 0.006, z1], [x1 - 0.006, z1]], 0.42, CM.paint, 1, 4);
    const fx = o.ax[0] - ra - 0.05; ln(fx, o.zb + 0.10, zz.zs - 0.03, fx - 0.03); for (const b of B) ln(b, o.zb + 0.10, zz.zs - 0.02); if (B.length < 2) ln(o.ax[1] + ra + 0.05, o.zb + 0.30, zz.zs - 0.02, o.ax[1] + ra - 0.12);
    M.pair(1, 1, [[o.ax[1] + ra + 0.05, o.zb + 0.095], [fx, o.zb + 0.095], [fx, o.zb + 0.105], [o.ax[1] + ra + 0.05, o.zb + 0.105]], 0.45, CM.paint, 5, 1);
    for (const b of B) M.pair(1, 1, [[b + 0.06, o.hand], [b + 0.24, o.hand], [b + 0.24, o.hand + 0.028], [b + 0.06, o.hand + 0.028]], 0.62, CM.paint, 1, 1); M.pair(1, 1, [[fx - 1.0, o.hand], [fx - 0.82, o.hand], [fx - 0.82, o.hand + 0.028], [fx - 1.0, o.hand + 0.028]].map((c) => c), 0.62, CM.paint, 1, 1);
    M.decal(2, 1, [[cw.x + 0.03, -W * 0.70], [cw.x + 0.05, -W * 0.70], [cw.x + 0.05, W * 0.70], [cw.x + 0.03, W * 0.70]], '#16181b', CM.fix, 1, 8, 0.018);
    { const x = o.S[o.S.length - 3][0] + 0.02; M.decal(2, 1, [[x, -W * 0.62], [x + 0.010, -W * 0.62], [x + 0.010, W * 0.62], [x, W * 0.62]], 0.45, CM.paint, 1, 8); }
    for (const y of [-0.62, 0.62]) M.decal(2, 1, [[cw.x + 0.05, W * y], [S[S.length - 4].x, W * y * 0.86], [S[S.length - 4].x, W * y * 0.86 + 0.012], [cw.x + 0.05, W * y + 0.012]], 0.55, CM.paint, 3, 1);
    const f = ge.x + 0.22, zt = mid(f).zt; M.both([[f - 0.12, 0, zt - 0.01], [f + 0.12, 0, zt - 0.01], [f - 0.08, 0, zt + 0.07]], 0.9, CM.paint, null, [0, 1, 0.2]);
    if (o.clad) { const X = [ge.x + 0.30, -1.1, -0.35, wz.x - 0.12], y = o.yr - 0.055, z = (x) => mid(x).zt - 0.022; for (let k = 0; k < 3; k++) { const a = X[k], b = X[k + 1], A = (x, dy, h) => [x, y + dy, z(x) + h]; M.both([A(a, 0.03, k ? 0.05 : 0), A(b, 0.03, k < 2 ? 0.05 : 0), A(b, 0.03, -0.02), A(a, 0.03, -0.02)], '#8a8e93', CM.fix, null, [0, 1, 0]); M.both([A(a, 0.03, k ? 0.05 : 0), A(b, 0.03, k < 2 ? 0.05 : 0), A(b, 0, k < 2 ? 0.05 : 0), A(a, 0, k ? 0.05 : 0)], '#9b9fa4', CM.fix, null, [0, 0, 1]); M.both([A(a, 0, k ? 0.05 : 0), A(b, 0, k < 2 ? 0.05 : 0), A(b, 0, -0.02), A(a, 0, -0.02)], '#7c8085', CM.fix, null, [0, -1, 0]); } }
  }
  return M.done();
}

/* ---------- 평면 윤곽을 높이마다 쌓는 차체 — 버스 · 화물차 캡 ----------
   R: 높이 단 [z, 앞 밀림, 폭 줄임], out: 반쪽 윤곽 [x, y] (뒤 한가운데 → 왼쪽 → 앞 한가운데), mat(단, 조각) → [색, 재질] */
function ringBody(M, out, R, mat, top) {
  const at = (r, p) => { const f = p[0] > 0 ? 1 : 0; return [p[0] - (p[2] ? r[1] : 0) * f, Math.max(0, p[1] - (p[1] > 0.01 ? r[2] : 0)), r[0]]; };
  for (let i = 0; i + 1 < R.length; i++) for (let k = 0; k + 1 < out.length; k++) { const [c, m] = mat(i, k), z = (R[i][0] + R[i + 1][0]) / 2; M.both([at(R[i], out[k]), at(R[i], out[k + 1]), at(R[i + 1], out[k + 1]), at(R[i + 1], out[k])], c, m, [(out[0][0] + out[out.length - 1][0]) / 2, 0, z]); }
  const r = R[R.length - 1], T = out.map((p) => at(r, p)); for (let k = 0; k + 1 < T.length; k++) M.both([T[k], T[k + 1], [T[k + 1][0], 0, r[0]], [T[k][0], 0, r[0]]], top || 1, typeof top === 'string' ? CM.fix : CM.paint, null, [0, 0, 1]);
}
const plateDec = (M, sg, z, y = 0) => { M.decal(0, sg, [[y - 0.27, z - 0.08], [y + 0.27, z - 0.08], [y + 0.27, z + 0.08], [y - 0.27, z + 0.08]], '#e9c23a', CM.fix, 1, 1, 0.012); };

function busMesh(q) {
  const M = new CarMB(), L = 6, W = 1.245, GL = '#0f141a', AX = [3.35, -2.75], r = 0.50;
  const out = q ? [[-L, 0], [-L, W * 0.80], [-L + 0.06, W * 0.94], [-L + 0.18, W], [L - 0.95, W, 1], [L - 0.42, W, 1], [L - 0.13, W * 0.93, 1], [L - 0.02, W * 0.76, 1], [L, 0, 1]] : [[-L, 0], [-L, W], [L - 0.35, W, 1], [L, W * 0.80, 1], [L, 0, 1]];
  const R = q ? [[0.34, 0.03, 0.02], [0.62, 0, 0], [1.22, 0.0, 0], [1.46, 0.02, 0], [2.86, 0.20, 0.03], [3.12, 0.28, 0.05], [3.32, 0.44, 0.13], [3.40, 0.62, 0.30]] : [[0.34, 0, 0], [1.40, 0.02, 0], [2.90, 0.20, 0.03], [3.38, 0.45, 0.14]];
  const n = out.length - 1, nf = q ? 3 : 2;
  ringBody(M, out, R, (i, k) => {
    const front = k >= n - nf + (q ? 0 : 0), back = k < (q ? 3 : 1), g0 = q ? 3 : 1;
    if (i === g0 && !back) return [GL, CM.glass];
    if (i === g0 - 1 && front && q) return [GL, CM.glass];
    if (q && i === 4 && front) return ['#0b0d10', CM.glass];
    if (q && i === 0) return ['#24272b', CM.fix]; if (q && i === 1) return [0.86, CM.paint];
    return [1, CM.paint];
  });
  M.freeze();
  const rect = (a, b, c, d) => [[a, c], [b, c], [b, d], [a, d]];
  // 바퀴집은 어두운 반달, 바퀴는 살짝 도드라지게
  for (const [i, x] of AX.entries()) {
    const a = Array.from({ length: q > 1 ? 13 : 7 }, (_, k, A) => Math.PI * k / ((q > 1 ? 13 : 7) - 1)), R1 = r + 0.10;
    M.both([...a.map((t) => [x + Math.cos(t) * R1, W + 0.006, r + Math.sin(t) * R1]), [x - R1, W + 0.006, 0.33], [x + R1, W + 0.006, 0.33]], '#0a0b0c', CM.fix, null, [0, 1, 0], 1);
    for (const s of [1, -1]) M.wheel(x, s * (W + 0.02), r, 0.32, s, q, i === 0, 1);
  }
  if (!q) { M.pair(0, 1, rect(0.72, 1.0, 0.70, 0.86), '#ffffff', CM.head); M.pair(0, -1, rect(0.98, 1.16, 0.95, 1.35), '#ffffff', CM.tail); M.decal(0, -1, rect(-0.85, 0.85, 2.0, 2.75), GL, CM.glass); return M.done(); }
  // 옆 — 유리 사이 기둥, 짐칸 문틈, 허리 띠
  for (let x = -4.75; x < 4.6; x += 1.55) M.pair(1, 1, rect(x - 0.03, x + 0.03, 1.47, 2.85), '#22282f', CM.fix, 1, 2);
  M.pair(1, 1, rect(-5.7, 5.2, 1.24, 1.31), '#c9ced4', CM.fix, 6, 1);
  if (q > 1) { for (const x of [-4.6, -4.0, -1.6, -0.2, 1.2, 2.55]) M.pair(1, 1, rect(x - 0.008, x + 0.008, 0.60, 1.20), 0.5, CM.paint, 1, 2); M.pair(1, 1, rect(-1.6, 2.55, 0.595, 0.61), 0.5, CM.paint, 4, 1); M.decal(1, -1, rect(4.35, 4.38, 0.45, 2.85), '#20252b', CM.fix, 1, 4); M.decal(1, -1, rect(5.14, 5.17, 0.45, 2.85), '#20252b', CM.fix, 1, 4); M.decal(1, -1, rect(4.42, 5.10, 0.75, 2.75), GL, CM.glass, 2, 3); }
  // 앞 — 행선 표시 · 등 · 와이퍼 · 토끼 귀 거울
  M.decal(0, 1, rect(-0.62, 0.62, 2.90, 3.07), '#090a0c', CM.fix, 2, 1); M.decal(0, 1, rect(-0.42, 0.42, 2.95, 3.02), '#ffb347', CM.lit, 2, 1, 0.012);
  M.pair(0, 1, rect(0.66, 1.08, 0.70, 0.90), '#1a1d21', CM.fix, 3, 1); M.pair(0, 1, rect(0.70, 0.98, 0.76, 0.87), '#ffffff', CM.head, 2, 1); M.pair(0, 1, rect(0.70, 1.05, 0.705, 0.74), '#ffffff', CM.bl, 2, 1, CM.br);
  M.decal(0, 1, rect(-0.55, 0.55, 0.66, 0.92), '#1a1d21', CM.fix, 2, 1); plateDec(M, 1, 0.50);
  if (q > 1) for (const y of [-0.5, 0.45]) M.decal(0, 1, [[y, 1.30], [y + 0.02, 1.30], [y + 0.50, 1.95], [y + 0.48, 1.95]], '#050607', CM.fix, 1, 3, 0.02);
  for (const e of [1, -1]) { const y = e * (W + 0.12); M.box(L - 0.10, L + 0.16, y - 0.10, y + 0.10, 2.02, 2.46, '#17191c', CM.fix, ''); M.box(L - 0.35, L + 0.05, Math.min(e * (W - 0.1), y), Math.max(e * (W - 0.1), y), 2.86, 2.92, '#17191c', CM.fix, ''); M.box(L - 0.01, L + 0.05, y - 0.025, y + 0.025, 2.46, 2.90, '#17191c', CM.fix, 'zZ'); }
  // 뒤 — 창 · 엔진 그릴 · 세로 등
  M.decal(0, -1, rect(-0.92, 0.92, 2.02, 2.80), GL, CM.glass, 4, 1); M.decal(0, -1, rect(-0.70, 0.70, 0.95, 1.55), '#1d2023', CM.fix, 2, 1); if (q > 1) for (let z = 1.02; z < 1.52; z += 0.09) M.decal(0, -1, rect(-0.66, 0.66, z, z + 0.022), '#4b5056', CM.fix, 1, 1, 0.012);
  M.pair(0, -1, rect(0.93, 1.13, 1.16, 1.52), '#ffffff', CM.tail, 2, 1); M.pair(0, -1, rect(0.93, 1.13, 1.02, 1.14), '#ffffff', CM.bl, 2, 1, CM.br); M.pair(0, -1, rect(0.93, 1.13, 0.92, 1.0), '#ffffff', CM.rev, 1, 1); M.decal(0, -1, rect(-0.25, 0.25, 2.90, 2.94), '#ffffff', CM.stop, 1, 1); plateDec(M, -1, 0.74); M.decal(0, -1, rect(-1.0, 1.0, 0.36, 0.60), '#24272b', CM.fix, 3, 1);
  // 지붕 — 냉방기
  M.box(-1.6, 1.1, -0.85, 0.85, 3.38, 3.56, 0.93, CM.paint); M.box(-3.4, -2.7, -0.5, 0.5, 3.38, 3.47, 0.9, CM.paint);
  return M.done();
}

/** 트랙터 (캡오버). 원점은 앞 범퍼에서 3.0 m 뒤 — 길이 6.0 */
function tractorMesh(q) {
  const M = new CarMB(), F = 3.0, W = 1.245, GL = '#0f141a', r = 0.52, B = F - 2.28, rect = (a, b, c, d) => [[a, c], [b, c], [b, d], [a, d]];
  const out = q ? [[B, 0], [B, W], [B + 0.55, W], [B + 1.72, W, 1], [F - 0.30, W, 1], [F - 0.09, W * 0.92, 1], [F - 0.01, W * 0.74, 1], [F, 0, 1]] : [[B, 0], [B, W], [F - 0.22, W, 1], [F, W * 0.8, 1], [F, 0, 1]], n = out.length - 1;
  const R = q ? [[0.36, 0.06, 0.03], [0.60, 0, 0], [1.10, 0.01, 0], [1.78, 0.03, 0], [2.78, 0.15, 0.03], [3.08, 0.22, 0.04], [3.42, 0.50, 0.08], [3.66, 1.05, 0.20]] : [[0.36, 0, 0], [1.75, 0.03, 0], [2.80, 0.15, 0.03], [3.60, 0.80, 0.14]];
  ringBody(M, out, R, (i, k) => {
    const g = q ? 3 : 1, front = k >= n - (q ? 3 : 2);
    if (i === g && (front || (q ? k === 2 : k === 1 && 0))) return [GL, CM.glass];
    if (q && i === 0) return ['#1f2225', CM.fix]; if (q && i === 5 && front) return [0.92, CM.paint];
    return [1, CM.paint];
  });
  M.freeze();
  const AX = [F - 1.42, F - 4.35, F - 5.45];
  M.box(F - 5.95, B + 0.02, -0.42, 0.42, 0.72, 1.0, '#2a2c2f', CM.fix, 'X'); if (q) { M.box(F - 5.3, F - 4.3, -0.5, 0.5, 1.0, 1.13, '#202225', CM.fix); for (const e of [1, -1]) M.box(F - 3.55, F - 2.35, e > 0 ? 0.62 : -1.18, e > 0 ? 1.18 : -0.62, 0.42, 0.98, e > 0 ? '#b7bbc0' : '#3a3d41', CM.fix, ''); M.box(F - 6.0, F - 5.92, -1.15, 1.15, 0.62, 0.80, '#24272a', CM.fix, ''); }
  for (const [i, x] of AX.entries()) {
    for (const s of [1, -1]) { M.wheel(x, s * (i ? W - 0.02 : W + 0.012), r, i ? 0.52 : 0.32, s, q, i === 0, 1); if (i && q) M.box(x - 0.56, x + 0.56, s > 0 ? W - 0.62 : -W + 0.02, s > 0 ? W - 0.02 : -W + 0.62, 1.06, 1.09, '#17191b', CM.fix, ''); }
  }
  const R1 = r + 0.09; M.both([...Array.from({ length: 9 }, (_, k) => [AX[0] + Math.cos(Math.PI * k / 8) * R1, W + 0.006, r + Math.sin(Math.PI * k / 8) * R1]), [AX[0] - R1, W + 0.006, 0.35], [AX[0] + R1, W + 0.006, 0.35]], '#0a0b0c', CM.fix, null, [0, 1, 0], 1);
  M.pair(0, 1, rect(0.72, 1.10, 0.62, 0.82), '#ffffff', CM.head, q ? 3 : 1, 1);
  if (!q) { M.pair(1, 1, rect(F - 1.45, F - 0.50, 1.86, 2.70), GL, CM.glass); return M.done(); }
  M.pair(0, 1, rect(0.74, 1.14, 0.84, 0.90), '#ffffff', CM.bl, 3, 1, CM.br); M.decal(0, 1, [[-0.66, 0.70], [0.66, 0.70], [0.80, 1.62], [-0.80, 1.62]], '#14161a', CM.fix, 3, 1); if (q > 1) for (let z = 0.80; z < 1.6; z += 0.16) M.decal(0, 1, rect(-0.70, 0.70, z, z + 0.03), '#6a6f75', CM.fix, 2, 1, 0.014);
  M.decal(0, 1, rect(-0.36, 0.36, 1.66, 1.72), '#c6cacf', CM.fix, 1, 1); plateDec(M, 1, 0.50); for (const y of [-0.8, -0.3, 0.3, 0.8]) M.decal(0, 1, rect(y - 0.06, y + 0.06, 3.12, 3.17), '#ffb347', CM.lit, 1, 1);
  M.box(F - 0.10, F + 0.22, -1.12, 1.12, 2.80, 2.86, '#1a1d21', CM.fix, '');       // 햇빛 가리개
  for (const e of [1, -1]) { M.box(F - 0.42, F - 0.16, e > 0 ? W + 0.03 : -W - 0.27, e > 0 ? W + 0.27 : -W - 0.03, 1.88, 2.72, '#1a1d21', CM.fix, ''); M.box(F - 0.55, F - 0.35, e > 0 ? W * 0.9 : -W - 0.12, e > 0 ? W + 0.12 : -W * 0.9, 2.60, 2.66, '#1a1d21', CM.fix, ''); }
  if (q > 1) { M.pair(1, 1, rect(F - 1.72, F - 1.70, 0.66, 2.95), 0.5, CM.paint, 1, 4); M.pair(1, 1, rect(F - 0.40, F - 0.38, 1.12, 2.0), 0.5, CM.paint, 1, 3); M.pair(1, 1, rect(F - 1.62, F - 1.42, 1.52, 1.57), 0.5, CM.paint, 1, 1); for (const z of [0.42, 0.72]) for (const e of [1, -1]) M.box(F - 1.05, F - 0.42, e > 0 ? W - 0.1 : -W - 0.03, e > 0 ? W + 0.03 : -W + 0.1, z + 0.62, z + 0.65, '#2b2e32', CM.fix, ''); }
  return M.done();
}

/** 트레일러 — 원점은 한가운데, 길이 13.7. kind: wing 윙바디 · cont 컨테이너 · tank 탱크로리 */
function trailerMesh(kind, q) {
  const M = new CarMB(), L = 6.85, W = 1.25, r = 0.52, rect = (a, b, c, d) => [[a, c], [b, c], [b, d], [a, d]], AX = [-3.0, -4.32, -5.64];
  if (kind === 'tank') {
    const n = q > 1 ? 20 : q ? 12 : 8, zc = 2.45, ry = 1.22, rz = 1.16, X = [-L + 0.25, -L + 0.55, L - 0.55, L - 0.25], K = [0.72, 1, 1, 0.72], P = (i, k) => { const a = k / n * TAU; return [X[i], Math.cos(a) * ry * K[i], zc + Math.sin(a) * rz * K[i]]; };
    for (let i = 0; i < 3; i++) for (let k = 0; k < n; k++) M.face([P(i, k), P(i, k + 1), P(i + 1, k + 1), P(i + 1, k)], 1, CM.paint, [(X[i] + X[i + 1]) / 2, 0, zc]);
    for (const [i, s] of [[0, -1], [3, 1]]) M.face(Array.from({ length: n }, (_, k) => P(i, k)), 0.96, CM.paint, null, [s, 0, 0]);
    if (q) { for (const x of [-3.6, -0.2, 3.2]) { M.box(x - 0.35, x + 0.35, -0.35, 0.35, zc + rz - 0.05, zc + rz + 0.16, '#9a9ea3', CM.fix); } M.box(-L + 0.6, L - 0.6, -0.5, 0.5, zc + rz - 0.03, zc + rz + 0.02, '#7d8186', CM.fix); for (let x = -5; x < 6; x += 2) for (let k = 0; k < n; k++) { const p = (a, xx) => [xx, Math.cos(a) * (ry + 0.012), zc + Math.sin(a) * (rz + 0.012)], a = k / n * TAU, b = (k + 1) / n * TAU; M.face([p(a, x), p(b, x), p(b, x + 0.05), p(a, x + 0.05)], 0.72, CM.paint, [x, 0, zc], null, 1); } }
    M.box(-L + 0.2, L - 0.8, -0.6, 0.6, 1.02, 1.42, '#33363a', CM.fix); M.freeze();
  } else {
    const z0 = 1.16, z1 = kind === 'cont' ? 3.92 : 3.98, K = kind === 'cont' ? 0.94 : 1; M.box(-L, L, -W, W, z0, z1, K, CM.paint, ''); M.freeze();
    if (q) {
      if (kind === 'cont') { const st = q > 1 ? 0.28 : 0.56; for (let x = -L + 0.3; x < L - 0.3; x += st) M.pair(1, 1, rect(x, x + st * 0.42, z0 + 0.14, z1 - 0.14), 0.76, CM.paint); for (let y = -1.05; y < 1.0; y += st) M.decal(0, 1, rect(y, y + st * 0.42, z0 + 0.14, z1 - 0.14), 0.76, CM.paint); for (const x of [-L + 0.02, -0.08, L - 0.18]) M.pair(1, 1, rect(x, x + 0.16, z0, z1), 0.88, CM.paint); }
      else { M.pair(1, 1, rect(-L + 0.02, L - 0.02, z0, z0 + 0.10), '#8b9096', CM.fix); M.pair(1, 1, rect(-L + 0.02, L - 0.02, z1 - 0.12, z1), '#8b9096', CM.fix); M.pair(1, 1, rect(-L + 0.02, L - 0.02, 2.06, 2.09), 0.68, CM.paint); for (const x of [-L + 0.02, L - 0.14]) M.pair(1, 1, rect(x, x + 0.12, z0, z1), '#a3a8ad', CM.fix); if (q > 1) for (let x = -L + 1.36; x < L - 1; x += 1.36) M.pair(1, 1, rect(x, x + 0.018, z0 + 0.1, 2.06), 0.66, CM.paint); }
      // 뒷문 — 두 짝 · 잠금대
      M.decal(0, -1, rect(-0.012, 0.012, z0 + 0.06, z1 - 0.06), '#2c2f33', CM.fix); for (const y of [-0.85, -0.38, 0.38, 0.85]) M.decal(0, -1, rect(y - 0.018, y + 0.018, z0 + 0.06, z1 - 0.06), '#b8bdc2', CM.fix, 1, 1, 0.012); for (const y of [-W, W - 0.07]) M.decal(0, -1, rect(y, y + 0.07, z0, z1), '#8b9096', CM.fix); M.decal(0, -1, rect(-W, W, z1 - 0.09, z1), '#8b9096', CM.fix);
    }
    M.box(-L + 0.05, L - 1.2, -0.55, 0.55, 0.86, z0, '#2a2d30', CM.fix, 'Z');
  }
  // 바퀴 · 옆 가드 · 받침 다리 · 뒤 범퍼
  for (const x of AX) for (const s of [1, -1]) M.wheel(x, s * (W - 0.03), r, 0.5, s, q, 0, 1);
  M.box(-L - 0.02, -L + 0.10, -1.18, 1.18, 0.50, 0.66, '#1f2225', CM.fix, ''); const TL = new CarMB(); TL.S = [[[-L - 0.02, -2, 0], [-L - 0.02, 2, 0], [-L - 0.02, 2, 3], [-1, 0, 0]], [[-L - 0.02, -2, 0], [-L - 0.02, 2, 3], [-L - 0.02, -2, 3], [-1, 0, 0]]]; TL.f = M.f;
  if (q) { M.box(-L - 0.01, -L + 0.06, -1.2, 1.2, 0.86, 1.12, '#1f2225', CM.fix, ''); for (const e of [1, -1]) { for (const z of [0.52, 0.80]) M.box(-2.2, 3.4, e > 0 ? W - 0.10 : -W + 0.06, e > 0 ? W - 0.06 : -W + 0.10, z, z + 0.11, '#aeb3b8', CM.fix, ''); M.box(3.9, 4.05, e * 0.72 - 0.07, e * 0.72 + 0.07, 0.32, 1.1, '#3a3d41', CM.fix, ''); } }
  TL.pair(0, -1, rect(0.80, 1.14, 0.92, 1.06), '#ffffff', CM.tail); if (q) { TL.pair(0, -1, rect(0.58, 0.76, 0.92, 1.06), '#ffffff', CM.bl, 1, 1, CM.br); TL.pair(0, -1, rect(0.44, 0.55, 0.92, 1.06), '#ffffff', CM.rev); plateDec(TL, -1, 0.98);
    for (let k = 0; k < 8; k++) TL.decal(0, -1, rect(-1.16 + k * 0.29, -1.16 + (k + 1) * 0.29, 0.53, 0.63), k & 1 ? '#c5281f' : '#e4b92c', CM.fix); if (kind !== 'tank') for (let x = -L + 0.4; x < L - 0.6; x += q > 1 ? 1.1 : 2.2) M.pair(1, 1, rect(x, x + 0.5, 1.20, 1.25), '#d8a728', CM.fix); }
  return M.done();
}

/** 1톤 화물차 — 낮은 적재함(덮개 씌운 짐) 또는 탑차. 고속도로 승용 갈래에 섞는다 */
function porterMesh(q, van) {
  const M = new CarMB(), F = 2.56, W = 0.87, GL = '#10151b', rect = (a, b, c, d) => [[a, c], [b, c], [b, d], [a, d]], B = F - 1.62, r = 0.31;
  const out = q ? [[B, 0], [B, W], [B + 0.35, W], [F - 0.62, W, 1], [F - 0.26, W, 1], [F - 0.07, W * 0.88, 1], [F, W * 0.62, 1], [F, 0, 1]] : [[B, 0], [B, W], [F - 0.2, W, 1], [F, W * 0.75, 1], [F, 0, 1]], n = out.length - 1;
  const R = q ? [[0.26, 0.05, 0.03], [0.46, 0, 0], [0.80, 0.02, 0], [1.10, 0.10, 0.01], [1.72, 0.44, 0.10], [1.90, 0.60, 0.16], [1.97, 0.80, 0.28]] : [[0.26, 0, 0], [1.10, 0.10, 0], [1.74, 0.45, 0.10], [1.96, 0.72, 0.24]];
  ringBody(M, out, R, (i, k) => { const g = q ? 3 : 1, fr = k >= n - (q ? 3 : 2); if (i === g && (fr || (q ? k === 2 : k === 1))) return [GL, CM.glass]; if (q && i === 0) return ['#23262a', CM.fix]; return [1, CM.paint]; });
  M.freeze();
  M.box(-F, B - 0.10, -0.40, 0.40, 0.46, 0.80, '#24272a', CM.fix, 'X'); M.box(-F, B - 0.10, -W, W, 0.80, 0.86, '#3a3d41', CM.fix, '');
  if (van) { M.box(-F, B - 0.12, -W, W, 0.86, 2.34, 1, CM.paint, 'z'); if (q) { const sq = (a, b, c, d) => M.both([[a, W + 0.004, c], [b, W + 0.004, c], [b, W + 0.004, d], [a, W + 0.004, d]], '#a9aeb3', CM.fix, null, [0, 1, 0], 1); sq(-F, B - 0.12, 0.86, 0.93); sq(-F, B - 0.12, 2.27, 2.34); sq(-F, -F + 0.06, 0.86, 2.34); sq(B - 0.18, B - 0.12, 0.86, 2.34); for (const y of [-0.012, -0.45, 0.42]) M.face([[-F - 0.004, y, 0.9], [-F - 0.004, y + 0.025, 0.9], [-F - 0.004, y + 0.025, 2.3], [-F - 0.004, y, 2.3]], y < -0.1 || y > 0.1 ? '#9ba0a5' : '#2c2f33', CM.fix, null, [-1, 0, 0], 1); } }
  else for (const e of [1, -1]) M.box(-F, B - 0.10, e > 0 ? W - 0.04 : -W, e > 0 ? W : -W + 0.04, 0.86, 1.24, 1, CM.paint, 'z'); if (!van) { M.box(-F, -F + 0.04, -W, W, 0.86, 1.24, 0.96, CM.paint, 'z'); M.box(B - 0.16, B - 0.10, -W, W, 0.86, 1.78, '#5b6066', CM.fix, 'z');
  const Y = [[W - 0.10, 0.9], [W - 0.12, 1.30], [W - 0.34, 1.52], [0, 1.60]], x0 = -F + 0.25, x1 = B - 0.4; for (let k = 0; k < 3; k++) { const a = Y[k], b = Y[k + 1]; M.both([[x0, a[0], a[1]], [x1, a[0], a[1]], [x1, b[0], b[1]], [x0, b[0], b[1]]], '#4d6a5c', CM.fix, [0, 0, 1]); for (const [x, d] of [[x0, -1], [x1, 1]]) M.both([[x, 0, a[1]], [x, a[0], a[1]], [x, b[0], b[1]], [x, 0, b[1]]], '#466153', CM.fix, null, [d, 0, 0]); } }      // 덮개 씌운 짐
  if (q > 1 && !van) for (let x = -F + 0.8; x < B - 0.3; x += 0.8) for (const e of [1, -1]) M.box(x, x + 0.04, e > 0 ? W : -W - 0.012, e > 0 ? W + 0.012 : -W, 0.88, 1.22, 0.7, CM.paint, 'zZ');
  for (const [i, x] of [F - 0.78, -1.32].entries()) { const R1 = r + 0.07; if (!i) M.both([...Array.from({ length: 9 }, (_, k) => [x + Math.cos(Math.PI * k / 8) * R1, W + 0.005, r + Math.sin(Math.PI * k / 8) * R1]), [x - R1, W + 0.005, 0.25], [x + R1, W + 0.005, 0.25]], '#0a0b0c', CM.fix, null, [0, 1, 0], 1); for (const s of [1, -1]) M.wheel(x, s * (W + (i ? -0.06 : 0.01)), r, i ? 0.34 : 0.2, s, q, !i, 0); }
  M.pair(0, 1, rect(0.50, 0.78, 0.60, 0.78), '#ffffff', CM.head, 2, 1); const D = new CarMB(); D.S = [[[-F, -2, 0], [-F, 2, 0], [-F, 2, 3], [-1, 0, 0]], [[-F, -2, 0], [-F, 2, 3], [-F, -2, 3], [-1, 0, 0]]]; D.f = M.f; M.box(-F - 0.005, -F + 0.03, -0.84, 0.84, 0.50, 0.72, '#1f2225', CM.fix, 'X'); D.pair(0, -1, rect(0.58, 0.82, 0.55, 0.69), '#ffffff', CM.tail);
  if (q) { M.pair(0, 1, rect(0.50, 0.80, 0.50, 0.57), '#ffffff', CM.bl, 2, 1, CM.br); M.decal(0, 1, rect(-0.44, 0.44, 0.60, 0.74), '#14171a', CM.fix, 2, 1); D.pair(0, -1, rect(0.44, 0.56, 0.55, 0.69), '#ffffff', CM.bl, 1, 1, CM.br); plateDec(M, 1, 0.38); plateDec(D, -1, 0.62); for (const e of [1, -1]) M.box(F - 0.42, F - 0.30, e > 0 ? W + 0.02 : -W - 0.20, e > 0 ? W + 0.20 : -W - 0.02, 1.18, 1.50, '#17191c', CM.fix, ''); if (q > 1) M.pair(1, 1, rect(B + 0.30, B + 0.312, 0.5, 1.75), 0.5, CM.paint, 1, 4); }
  return M.done();
}

/** 먼 큰 차 — 상자에 유리 · 밑틀 · 바퀴 · 등만 (예전에는 1 km 밖에서도 200 면씩 썼다). q 가 -3 이면 상자와 유리뿐 */
function farBig(type, q) {
  const M = new CarMB(), W = 1.245, GL = '#0f141a', K = '#1d2022', T = type === 'tractor', B = type === 'bus', P = type.startsWith('porter'), S = (a, b, c, d, col, m) => M.both([[a, w + 0.02, c], [b, w + 0.02, c], [b, w + 0.02, d], [a, w + 0.02, d]], col, m, null, [0, 1, 0], 1);
  const w = P ? 0.87 : W, [a, b, z0, z1] = B ? [-6, 6, 0.36, 3.3] : T ? [0.72, 3, 0.42, 3.6] : P ? [0.95, 2.52, 0.42, 1.95] : [-6.85, 6.85, 1.12, type === 'tank' ? 3.5 : 3.98];
  if (T || P) { const c = b - (P ? 0.55 : 0.3), h = P ? 1.08 : 1.75, F = (p, q, col, m) => M.face([[p[0], -w, p[1]], [p[0], w, p[1]], [q[0], w, q[1]], [q[0], -w, q[1]]], col, m, null, [1, 0, 0.3]);      // 앞유리가 누운 머리칸
    M.both([[a, w, z0], [b, w, z0], [b, w, h], [c, w, z1], [a, w, z1]], 1, CM.paint, null, [0, 1, 0]); F([b, z0], [b, h], 1, CM.paint); F([b, h], [c, z1], GL, CM.glass);
    M.face([[a, -w, z1], [c, -w, z1], [c, w, z1], [a, w, z1]], 1, CM.paint, null, [0, 0, 1]); M.face([[a, -w, z0], [a, w, z0], [a, w, z1], [a, -w, z1]], 1, CM.paint, null, [-1, 0, 0]); S(P ? a + 0.35 : c - 0.95, c - 0.02, h, z1 - (P ? 0.12 : 0.8), GL, CM.glass);
  } else M.box(a, b, -W, W, z0, z1, 1, CM.paint);
  if (B) { M.face([[b + 0.02, -W * 0.95, 1.5], [b + 0.02, W * 0.95, 1.5], [b + 0.02, W * 0.95, 2.9], [b + 0.02, -W * 0.95, 2.9]], GL, CM.glass, null, [1, 0, 0], 1); S(a + 0.3, b - 0.2, 1.45, 2.65, GL, CM.glass); }
  if (P) { if (type === 'porterV') M.box(-2.55, 0.85, -w, w, 0.8, 2.34, 1, CM.paint); else { M.box(-2.55, 0.85, -w, w, 0.8, 1.24, 1, CM.paint); if (q > -3) M.box(-2.3, 0.6, -w * 0.72, w * 0.72, 1.24, 1.55, '#4d6a5c'); } }
  if (q < -2) return M.done();
  const x = P ? -2.57 : a - 0.02, R = P ? 0.31 : 0.5; if (!T) M.both([[x, w * 0.68, P ? 0.55 : 0.85], [x, w, P ? 0.55 : 0.85], [x, w, P ? 0.72 : 1.1], [x, w * 0.68, P ? 0.72 : 1.1]], '#ffffff', CM.tail, null, [-1, 0, 0], 1);
  if (T || B || P) M.both([[b + 0.02, w * 0.62, P ? 0.6 : 0.66], [b + 0.02, w * 0.96, P ? 0.6 : 0.66], [b + 0.02, w * 0.96, P ? 0.78 : 0.86], [b + 0.02, w * 0.62, P ? 0.78 : 0.86]], '#ffffff', CM.head, null, [1, 0, 0], 1);
  if (!B) M.box(P ? -2.5 : T ? -2.9 : a, P ? 0.95 : T ? 0.72 : b, -w * 0.62, w * 0.62, P ? 0.45 : 0.72, P ? 0.8 : T ? 1.0 : 1.12, K, CM.fix, '');
  feet(M, B ? [3.35, -2.75] : T ? [1.58, -1.35, -2.45] : P ? [1.77, -1.32] : [-3.0, -4.32, -5.64], w + 0.012, R, 0.4); return M.done();
}

/* ---------- 차종 표 ---------- */
const CAR_TYPES = {
  sedan: { build: (q) => carMeshOf('sedan', q), ax: [1.41, 0.80], sh: [2.36, 0.90] }, suv: { build: (q) => carMeshOf('suv', q), ax: [1.40, 0.82], sh: [2.35, 0.92] }, mini: { build: (q) => carMeshOf('mini', q), ax: [1.22, 0.68], sh: [1.8, 0.79] }, van: { build: (q) => carMeshOf('van', q), ax: [1.62, 0.88], sh: [2.57, 0.98] },
  porter: { build: (q) => (q < -1 ? farBig('porter', q) : porterMesh(Math.max(0, q))), ax: [1.78, 0.78], sh: [2.55, 0.85] }, porterV: { build: (q) => (q < -1 ? farBig('porterV', q) : porterMesh(Math.max(0, q), 1)), ax: [1.78, 0.78], sh: [2.55, 0.85] }, bus: { build: (q) => (q < -1 ? farBig('bus', q) : busMesh(Math.max(0, q))), ax: [3.35, 1.1], sh: [6, 1.22] }, tractor: { build: (q) => (q < -1 ? farBig('tractor', q) : tractorMesh(Math.max(0, q))), ax: [1.58, 1.1], sh: [3, 1.2] },
  wing: { build: (q) => (q < -1 ? farBig('wing', q) : trailerMesh('wing', Math.max(0, q))), ax: [0, 0], sh: [6.85, 1.22] }, cont: { build: (q) => (q < -1 ? farBig('cont', q) : trailerMesh('cont', Math.max(0, q))), ax: [0, 0], sh: [6.85, 1.22] }, tank: { build: (q) => (q < -1 ? farBig('tank', q) : trailerMesh('tank', Math.max(0, q))), ax: [0, 0], sh: [6.7, 1.1] },
};
for (const k in CAR_TYPES) CAR_TYPES[k].wr = CAR_SPEC[k] ? CAR_SPEC[k].r : k.startsWith('porter') ? 0.31 : 0.5;      // 바퀴 반지름
/* 등 자리 — 번짐(glow)을 얹을 곳. [앞 x, 앞 y, 앞 z, 뒤 x, 뒤 y, 뒤 z] */
const CAR_LAMPS = { sedan: [2.30, 0.60, 0.665, -2.34, 0.62, 0.86], suv: [2.30, 0.64, 0.81, -2.33, 0.67, 0.98], mini: [1.72, 0.56, 0.70, -1.79, 0.64, 0.89], van: [2.52, 0.67, 0.78, -2.56, 0.75, 0.98], porter: [2.5, 0.64, 0.70, -2.56, 0.70, 0.62], porterV: [2.5, 0.64, 0.70, -2.56, 0.70, 0.62], bus: [5.95, 0.85, 0.82, -5.98, 1.03, 1.34], tractor: [2.95, 0.90, 0.72, -3, 0, 0], wing: [0, 0, 0, -6.87, 0.97, 0.99], cont: [0, 0, 0, -6.87, 0.97, 0.99], tank: [0, 0, 0, -6.87, 0.97, 0.99] };

/* ---------- 그리기 ---------- */
const CarGL = {
  LAMP: { tail: 1, brake: 2, bl: 4, br: 8, head: 16, rev: 32 },
  N: 15, q: new Map(), rgb: new Map(),
  near: 50, mid: 135, far: 420, k: 1,        // 거리 단계 (m) — 셈이 적은 등급은 당긴다
  begin() {
    // ★ 삼각형 예산 — 막힌 길 · 만차 주차장처럼 차가 몰리면 단계를 당겨 셈을 묶는다. 그래서 차가 몇 대든 프레임이 떨어지지 않는다
    //   화면이 50 fps 아래로 내려가도 당긴다(바닥이 있어 눈앞의 차는 늘 자세하다)
    const B = this.eco() ? 32e3 : 300e3, t = this.tris || 0, now = performance.now(), d = Math.min(100, now - (this.t0 || now)); this.t0 = now; this.ft = lerp(this.ft || 16, d, 0.06); if (this.ft > 21) this.slow = Math.max(this.eco() ? 0.75 : 0.6, (this.slow || 1) * 0.985); else if (this.ft < 18) this.slow = Math.min(1, (this.slow || 1) * 1.004);
    this.k = t > B ? Math.max(0.3, this.k * Math.max(0.8, B / t)) : t < B * 0.6 ? Math.min(1, this.k * 1.04) : this.k;
    for (const b of this.q.values()) b.n = 0; const R = Render; this.ec = (this.eco() ? 0.52 : 1) * this.k * (this.slow || 1) * clamp(R.focal / 800, 0.5, 1.4);      // 화면에서 같은 크기로 보일 때 같은 단계
    this.fl = this.k > 0.5 ? (this.eco() ? 34 : 48) : 24;
    this.sil = (this.eco() ? 240 : 950) * Math.max(0.45, this.k);      // ★ 넘치면 먼 차부터 줄인다 — 이 거리가 고정이던 때는 휴게소에 선 차 200 대가 예산을 다 써 20 m 앞 차가 상자가 됐다
    this.nr = Math.max(this.far * this.ec, 90); this.dots = Math.max(this.eco() ? 360 : 1425, R.focal * 0.55);      // 상자는 폭 서너 화소가 안 될 때만 — 화면이 크거나 당겨 보면 그만큼 멀어진다
    this.tx = R.W / 2 / R.focal; this.ty = R.H / 2 / R.focal; this.rx = 9 * Math.hypot(1, this.tx); this.ry = 9 * Math.hypot(1, this.ty);
  },
  col(c) { let v = this.rgb.get(c); if (v === undefined) { const [r, g, b] = c[0] === '#' ? hexRgb(c) : c.match(/\d+/g).slice(0, 3).map(Number); this.rgb.set(c, v = (r | g << 8 | b << 16 | 255 << 24) >>> 0); } return v; },
  /** 차 한 대. al: 짙기(1 온전 — 길 끝에서 옅어지며 드나든다). pitch: 앞이 들리면 +, roll: 왼쪽이 들리면 +. lamp: LAMP 비트. dim: 굴 조도(0 이면 바깥), cover: 0 열림 · 1 지붕 아래 · 2 지하. roll1: 바퀴가 구른 각 — spin() 이 만든 값 */
  add(type, x, y, z, hdg, pitch, roll, color, lamp, steer, dim, cover, dist, kk = 1, al = 1, roll1 = 0) {
    if (al < 0.02) return;
    if (!CAR_TYPES[type] || !color) return oops('차', new Error('모르는 차 ' + type + ' ' + color));      // 줄에 섞이면 그 장의 차가 모두 안 그려진다
    const R = Render, X = x - R.cx, Y = y - R.cy, Z = z - R.cz, w = X * R.fx + Y * R.fy + Z * R.fz; if (w < -9) return;
    if (Math.abs(X * R.rx + Y * R.ry + Z * R.rz) > w * this.tx + this.rx || Math.abs(X * R.ux + Y * R.uy + Z * R.uz) > w * this.ty + this.ry) return;      // 화면 밖
    const ec = this.ec * kk, lod = dist < Math.max(this.near * ec, 14 * kk) ? 2 : dist < Math.max(this.mid * ec, this.fl * kk) ? 1 :      // 느린 기기에서도 눈앞의 차는 바퀴가 온전하다
      dist < this.nr * kk ? 0 : dist < this.sil ? -1 : dist < this.dots ? -2 : -3, k = type + lod + (al < 1 ? '~' : '');
    let b = this.q.get(k); if (!b) this.q.set(k, b = { type, lod, al: al < 1, n: 0, f: new Float32Array(this.N * 16), u: null }); if (!b.u) b.u = new Uint32Array(b.f.buffer);
    if ((b.n + 1) * this.N > b.f.length) { const f = new Float32Array(b.f.length * 2); f.set(b.f); b.f = f; b.u = new Uint32Array(f.buffer); }
    const ch = Math.cos(hdg), sh = Math.sin(hdg), cp = Math.cos(pitch), sp = Math.sin(pitch), cr = Math.cos(roll), sr = Math.sin(roll), f = b.f; let o = b.n++ * this.N;
    const ux = -ch * sp, uy = -sh * sp;
    f[o++] = x - R.cx; f[o++] = y - R.cy; f[o++] = z - R.cz; f[o++] = roll1; f[o++] = ch * cp; f[o++] = sh * cp; f[o++] = sp; f[o++] = -sh * cr + ux * sr; f[o++] = ch * cr + uy * sr; f[o++] = cp * sr;
    f[o++] = dim; f[o++] = lamp; f[o++] = steer; f[o++] = cover; b.u[o] = al < 1 ? (this.col(color) & 0xffffff | Math.round(al * 255) << 24) >>> 0 : this.col(color);
  },
  /** 바퀴가 구른 각 — 차가 실제로 옮겨 간 거리에서 잰다(뒤로 가면 거꾸로 돈다). S: 차마다 하나씩 지니는 기억 { od, wx, wy }.
      ★ 한 장에 0.14 m 어치까지만 돌린다 — 그대로 돌리면 살 다섯 개짜리 휠이 30 km/h 위에서 거꾸로 돌거나 멈춰 보인다. 빠를수록 살을 흐려(8 단위 자리) 도는 느낌을 남긴다 */
  spin(S, type, x, y, hdg, v) {
    const d = S.wx === undefined ? 0 : (x - S.wx) * Math.cos(hdg) + (y - S.wy) * Math.sin(hdg); S.wx = x; S.wy = y; if (Math.abs(d) < 8) S.od = (S.od || 0) + clamp(d, -0.14, 0.14);
    const a = (S.od || 0) / CAR_TYPES[type].wr % TAU; return (a < 0 ? a + TAU : a) + 8 * Math.round(smoothstep((Math.abs(v) - 3) / 13) * 15);
  },
  /** 문맥을 잃었다 — GPU 에 둔 것을 잊고 다음 장에 다시 올린다 */
  forget() { this.P = {}; this.M = {}; this.X = undefined; this.sb = null; this.q.clear(); },
  eco() { return typeof HwyTerra !== 'undefined' && Render.gpuFog && HwyTerra.eco; },
  /** soft: 빛을 정점에서 셈한다 — 가까운 차만 화소마다 셈하고, 열 몇 화소짜리 먼 차는 정점이면 충분하다 */
  prog(gl, soft) {
    const H = !!Render.gpuFog, L = H && HwyTerra.lite, E = soft || (H && HwyTerra.eco), key = (H ? 'h' : 'p') + (H ? HwyTerra.tier : '') + (E ? 'v' : ''); this.P = this.P || {}; if (this.P[key]) return this.P[key];
    const head = '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n' + (E ? '#define ECO\n' : '') + (L ? '#define LITE\n' : '');
    // 하늘 · 땅이 비치는 빛 — 도장과 유리에. 지평선에서 갈려 면이 굽은 것이 읽힌다
    const shade = 'uniform vec3 S;uniform vec3 eT;uniform vec3 eB;uniform vec3 eG;uniform vec4 kL;' +      // kL: 바탕 · 하늘 · 해 · 반짝임
      'vec3 body(vec3 n,vec3 v,vec3 c,float g,float dm,float cv){float d=max(dot(n,S),0.0);float l=cv>0.5?(0.70+0.22*max(n.z,0.0))*(cv>1.5?0.8:1.0):dm>0.0?(0.62+0.30*max(n.z,0.0))*dm:kL.x+kL.y*max(n.z,0.0)+kL.z*d;' +
      'vec3 r=reflect(v,n);float o=cv>0.5?0.55:dm>0.0?dm*0.5:1.0;vec3 e=mix(eG,mix(eB,eT,smoothstep(0.0,0.75,r.z)),smoothstep(-0.10,0.06,r.z))*o;e=mix(e,vec3(dot(e,vec3(0.33))),0.35);float f=1.0-max(-dot(v,n),0.0);f*=f;f*=f;' +
      'float a=g>1.5?0.24+0.60*f:g>0.5?0.07+0.38*f:0.0;vec3 q=mix(c*l,e,a);if(g>0.5&&o>0.9)q+=vec3(1.0,0.95,0.86)*kL.w*pow(max(dot(r,S),0.0),g>1.5?90.0:36.0);return q;}';
    const fog = H ? HW_GLSL.sky : 'uniform vec4 fog;';
    const fogOut = H ? 'fogged(lit2(col,c0),c0)' : 'mix(col,fog.rgb,clamp((c0.z-120.0)/fog.w,0.0,0.88))';
    let VS = 'attribute vec4 p;attribute vec4 n;attribute vec4 c;attribute vec4 iO;attribute vec3 iF;attribute vec3 iL;attribute vec4 iC;attribute vec4 iS;uniform vec3 cR;uniform vec3 cU;uniform vec3 cF;uniform vec2 f;uniform vec2 d;uniform vec2 ax;' +
      'varying vec3 nw;varying vec3 vw;varying vec4 kc;varying vec3 c0;varying vec4 em;varying float gl;varying float fa;\n#ifdef ECO\n' + (E ? shade : '') + '\n#endif\n' +
      'float bit(float s,float b){return mod(floor(s/b+0.001),2.0);}' +
      'void main(){float m=floor(c.a*255.0+0.5);vec3 q=p.xyz,nn=n.xyz;if(p.w>0.5){float X=floor(p.w/1000.0+0.0005);vec2 o=vec2(X/500.0-10.0,(p.w-X*1000.0)/1000.0),e=q.xz-o;float t=mod(iO.w,8.0),a=cos(t),b=sin(t);q.xz=o+vec2(a*e.x+b*e.y,a*e.y-b*e.x);nn.xz=vec2(a*nn.x+b*nn.z,a*nn.z-b*nn.x);}if(m>15.5){m-=16.0;vec2 o=vec2(ax.x,p.y>0.0?ax.y:-ax.y),e=q.xy-o;float a=cos(iS.z),b=sin(iS.z);q.xy=o+vec2(a*e.x-b*e.y,b*e.x+a*e.y);nn.xy=vec2(a*nn.x-b*nn.y,b*nn.x+a*nn.y);}' +
      'vec3 iU=cross(iF,iL),r=iO.xyz+iF*q.x+iL*q.y+iU*q.z;nw=normalize(iF*nn.x+iL*nn.y+iU*nn.z);vw=r;c0=vec3(dot(r,cR),dot(r,cU),dot(r,cF));' +
      // 차체 아래쪽은 하늘이 덜 보여 어둡다. 등은 켜지면 스스로 빛난다(em.a 1)
      'float ao=mix(0.55,1.0,smoothstep(0.05,0.62,q.z));vec3 b=m<0.5?iC.rgb*c.rgb:c.rgb;if(p.w>0.5&&c.r>0.14)b=mix(b,vec3(0.34,0.345,0.355),floor(iO.w/8.0)*0.058);gl=m<0.5?1.0:m<1.5?0.0:m<3.5?2.0:1.0;em=vec4(0.0);float s=iS.y;' +
      'if(m>2.5){if(m<3.5){b=vec3(0.80,0.84,0.88);if(bit(s,16.0)>0.5)em=vec4(1.0,0.97,0.88,1.0);}else if(m<4.5){b=vec3(0.50,0.05,0.045);if(bit(s,2.0)>0.5)em=vec4(1.0,0.17,0.10,1.0);else if(bit(s,1.0)>0.5)em=vec4(0.95,0.13,0.09,1.0);}' +
      'else if(m<5.5){b=vec3(0.22,0.03,0.03);if(bit(s,2.0)>0.5)em=vec4(1.0,0.20,0.12,1.0);}else if(m<7.5){b=q.x>0.0?vec3(0.60,0.57,0.52):vec3(0.46,0.16,0.05);if(bit(s,m<6.5?4.0:8.0)>0.5)em=vec4(1.0,0.66,0.12,1.0);}' +
      'else if(m<8.5){b=vec3(0.66,0.64,0.64);if(bit(s,32.0)>0.5)em=vec4(1.0);}else em=vec4(c.rgb,1.0);}' +
      'kc=vec4(b*ao,iS.x);gl+=iS.w*4.0;fa=iC.a;' +
      '\n#ifdef ECO\nfloat cv=floor(gl/4.0+0.01),g=gl-cv*4.0;kc.rgb=mix(body(nw,normalize(vw),kc.rgb,g,kc.a,cv),em.rgb,em.a);\n#endif\n' +
      'vec3 w=c0*(1.0-0.0056*n.w);gl_Position=vec4(w.x*f.x,w.y*f.y,d.x*w.z+d.y,w.z);}';
    const FS = head + 'varying vec3 nw;varying vec3 vw;varying vec4 kc;varying vec3 c0;varying vec4 em;varying float gl;varying float fa;' + (L ? '\n#define LITEF\n' : '') + fog + (E ? '' : shade) +
      'void main(){\n#ifdef ECO\nvec3 col=kc.rgb;\n#else\nfloat cv=floor(gl/4.0+0.01),g=gl-cv*4.0;vec3 col=mix(body(normalize(nw),normalize(vw),kc.rgb,g,kc.a,cv),em.rgb,em.a);\n#endif\ngl_FragColor=vec4(' + fogOut + ',fa);}';
    if (E) VS = '#define ECO\n' + VS;      // ★ 꼭짓점 쪽에도 정의한다 — 빠지면 먼 차가 음영 없이 제 색 그대로 떠 보인다
    if (L) VS = HwyTerra.fogVS(VS, 'c0');
    const mk = (v, f, names) => { const P = Render._prog(v, f), A = {}; for (const a of names) A[a] = gl.getAttribLocation(P, a); P.A = A; return P; };
    const main = mk(VS, FS, ['p', 'n', 'c', 'iO', 'iF', 'iL', 'iC', 'iS']);
    // 바닥 그림자 — 가장자리가 옅어지는 판. 해가 있으면 반대쪽으로 조금 밀린다
    const shd = mk('attribute vec3 p;attribute vec3 iO;attribute vec3 iF;attribute vec3 iL;attribute vec4 iS;attribute vec4 iC;uniform vec3 cR;uniform vec3 cU;uniform vec3 cF;uniform vec2 f;uniform vec2 d;uniform vec2 sz;uniform vec3 S;uniform float k;uniform float e;varying float a;' +
      'void main(){vec2 q=sign(p.xy)*sz+(p.xy-sign(p.xy))*0.9;if(abs(p.x)<0.5)q=vec2(0.0);vec3 r=iO+iF*q.x+iL*q.y+cross(iF,iL)*0.02;float o=iS.x>0.0||iS.w>0.5?0.0:1.0;r.xy-=S.xy*o*0.35;vec3 w=vec3(dot(r,cR),dot(r,cU),dot(r,cF));a=p.z*k*iC.a*clamp(2.0-w.z/e*2.0,0.0,1.0);w*=0.9925;gl_Position=vec4(w.x*f.x,w.y*f.y,d.x*w.z+d.y,w.z);}',
      'precision mediump float;varying float a;void main(){gl_FragColor=vec4(0.0,0.0,0.0,a);}', ['p', 'iO', 'iF', 'iL', 'iS', 'iC']);
    return (this.P[key] = { main, shd });
  },
  mesh(gl, b) {
    const k = b.type + b.lod; this.M = this.M || {}; if (this.M[k]) return this.M[k];
    const m = CAR_TYPES[b.type].build(b.lod), v = gl.createBuffer(), i = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, v); gl.bufferData(gl.ARRAY_BUFFER, m.v, gl.STATIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, i); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.i, gl.STATIC_DRAW);
    return (this.M[k] = { v, i, n: m.n, nv: m.nv });
  },
  view(gl, P, n, F) {
    const R = Render, U = (k) => R._uni(P, k), W = gl.canvas.width, H = gl.canvas.height; gl.useProgram(P);
    gl.uniform3f(U('cR'), R.rx, R.ry, R.rz); gl.uniform3f(U('cU'), R.ux, R.uy, R.uz); gl.uniform3f(U('cF'), R.fx, R.fy, R.fz); gl.uniform2f(U('f'), R.focal / (W / 2), R.focal / (H / 2)); gl.uniform2f(U('d'), (F + n) / (F - n), -2 * F * n / (F - n)); return U;
  },
  /** 차마다 다른 값 — 버퍼 하나에 섞어 담았다. 인스턴싱이 없으면 한 대씩 상수로 넘긴다 */
  inst(gl, P, b, draw) {
    const A = P.A, X = this.X, D = [['iO', 4, 0], ['iF', 3, 4], ['iL', 3, 7], ['iS', 4, 10], ['iC', 4, 14]].filter((e) => A[e[0]] >= 0), N = this.N;
    if (X) {
      gl.bindBuffer(gl.ARRAY_BUFFER, b.b || (b.b = gl.createBuffer())); if (b.up !== this.fr) { gl.bufferData(gl.ARRAY_BUFFER, b.f.subarray(0, b.n * N), gl.STREAM_DRAW); b.up = this.fr; }
      for (const [k, s, o] of D) { gl.enableVertexAttribArray(A[k]); gl.vertexAttribPointer(A[k], s, k === 'iC' ? gl.UNSIGNED_BYTE : gl.FLOAT, k === 'iC', N * 4, o * 4); X.vertexAttribDivisorANGLE(A[k], 1); }
      draw(b.n); for (const [k] of D) X.vertexAttribDivisorANGLE(A[k], 0);
    } else {
      const u8 = new Uint8Array(b.f.buffer); for (const [k] of D) gl.disableVertexAttribArray(A[k]);
      for (let i = 0; i < b.n; i++) { for (const [k, s, o] of D) { const e = i * N + o; if (k === 'iC') gl.vertexAttrib4f(A[k], u8[e * 4] / 255, u8[e * 4 + 1] / 255, u8[e * 4 + 2] / 255, u8[e * 4 + 3] / 255); else if (s === 3) gl.vertexAttrib3f(A[k], b.f[e], b.f[e + 1], b.f[e + 2]); else gl.vertexAttrib4f(A[k], b.f[e], b.f[e + 1], b.f[e + 2], b.f[e + 3]); } draw(0); }
    }
  },
  off(gl) { for (let a = 0; a < 8; a++) gl.disableVertexAttribArray(a); },
  /** env: { S 해 방향, amb, fog:[r,g,b,거리], top, bot, gnd, k:[바탕, 하늘, 해, 반짝임] } */
  draw(gl, n, F, env) {
    if (this.X === undefined) this.X = gl.getExtension('ANGLE_instanced_arrays'); this.fr = (this.fr || 0) + 1; this.env = env;
    let any = 0; for (const b of this.q.values()) any += b.n; if (!any) return;
    const H = Render.gpuFog; gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.frontFace(gl.CCW); let tri = 0;
    let fade = 0; for (const b of this.q.values()) if (b.al) fade += b.n;
    for (const al of fade ? [false, true] : [false]) for (const near of [true, false]) {      // 옅은 차는 온전한 차 뒤에 섞는다
    if (al) { gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); }
    const P = this.prog(gl, !near).main, U = this.view(gl, P, n, F); this.off(gl);
    if (H) { HwyTerra.uniEnv(P); const e = HwyTerra.E.lamp; gl.uniform4f(U('lamp'), e[0] * 0.18, e[1], e[2], 0); } else gl.uniform4f(U('fog'), ...env.fog);
    gl.uniform3f(U('S'), ...env.S); gl.uniform3f(U('eT'), ...env.top); gl.uniform3f(U('eB'), ...env.bot); gl.uniform3f(U('eG'), ...env.gnd); gl.uniform4f(U('kL'), ...env.k);
    for (const b of this.q.values()) {
      if (!b.n || b.al !== al || (b.lod === 2) !== near) continue; const m = this.mesh(gl, b); tri += m.n / 3 * b.n; const T = CAR_TYPES[b.type], A = P.A; gl.uniform2f(U('ax'), T.ax[0], T.ax[1]);
      gl.bindBuffer(gl.ARRAY_BUFFER, m.v); gl.enableVertexAttribArray(A.p); gl.vertexAttribPointer(A.p, 4, gl.FLOAT, false, 24, 0); gl.enableVertexAttribArray(A.n); gl.vertexAttribPointer(A.n, 4, gl.BYTE, true, 24, 16); gl.enableVertexAttribArray(A.c); gl.vertexAttribPointer(A.c, 4, gl.UNSIGNED_BYTE, true, 24, 20);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.i);
      this.inst(gl, P, b, (k) => { if (k) this.X.drawElementsInstancedANGLE(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0, k); else gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0); });
    }
    }
    if (fade) { gl.disable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); }
    gl.disable(gl.CULL_FACE); this.off(gl); this.tris = tri;
  },
  /** 반투명 단계에서 — 섞기가 켜져 있고 깊이는 읽기만 한다 */
  shadows(gl, n, F, k) {
    const lo = this.eco() ? 1 : 0; let any = 0; for (const b of this.q.values()) if (b.lod >= lo) any += b.n; if (!any || !this.fr) return;
    const P = this.prog(gl, true).shd, U = this.view(gl, P, n, F), A = P.A; this.off(gl); gl.uniform3f(U('S'), ...this.env.S); gl.uniform1f(U('k'), k); gl.uniform1f(U('e'), Math.min(260, this.sil));      // 그림자는 이 거리에서 사라진다 — 더 먼 차는 아예 셈하지 않는다
    if (!this.sb) {      // 가운데 판(짙다)과 테두리(0 으로)
      const V = [], c = [[-1, -1], [1, -1], [1, 1], [-1, 1]], I = (p) => [p[0] * 0.92, p[1] * 0.80, 1], O = (p) => [p[0] * 1.16, p[1] * 1.22, 0]; V.push(...I(c[0]), ...I(c[1]), ...I(c[2]), ...I(c[0]), ...I(c[2]), ...I(c[3])); for (let i = 0; i < 4; i++) { const a = c[i], b = c[(i + 1) % 4]; V.push(...I(a), ...O(a), ...O(b), ...I(a), ...O(b), ...I(b)); }
      this.sb = gl.createBuffer(); this.sn = V.length / 3; gl.bindBuffer(gl.ARRAY_BUFFER, this.sb); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(V), gl.STATIC_DRAW);
    }
    for (const b of this.q.values()) {
      if (!b.n || b.lod < lo || b.lod < -1) continue; const T = CAR_TYPES[b.type]; gl.uniform2f(U('sz'), T.sh[0], T.sh[1]); gl.bindBuffer(gl.ARRAY_BUFFER, this.sb); gl.enableVertexAttribArray(A.p); gl.vertexAttribPointer(A.p, 3, gl.FLOAT, false, 0, 0);
      this.inst(gl, P, b, (c) => { if (c) this.X.drawArraysInstancedANGLE(gl.TRIANGLES, 0, this.sn, c); else gl.drawArrays(gl.TRIANGLES, 0, this.sn); });
    }
    this.off(gl);
  },
};

/** 도시 · 주차장의 차 한 대 — 차체는 CarGL, 여기서는 빛 번짐과 멀리서도 보이는 등만 얹는다. bl: LAMP.bl · br 비트(깜빡여서 켜진 순간만) */
function addCar(v, dist, cover, dark, bl, kk, al = 1) {
  const L = CarGL.LAMP, key = v.cls.key, lamp = (dark ? L.tail | L.head : 0) | (v.brake ? L.brake : 0) | (v.rev ? L.rev : 0) | bl;
  CarGL.add(key, v.x, v.y, v.z, v.h, v.p || 0, 0, v.color, lamp, v.mode === 'parked' ? 0 : clamp(v.steer || 0, -0.6, 0.6), 0, cover, Math.max(0.5, dist), kk, al);
  if (!lamp || al < 0.5 || dist > 420 || dist < -6) return;
  const A = CAR_LAMPS[key], ch = Math.cos(v.h), sh = Math.sin(v.h), tp = Math.tan(v.p || 0), px = Render.H / 720, sz = clamp(60 / Math.max(dist, 1), 1.2, 7) * px, far = dist > 80;
  const at = (x, y, z) => [v.x + ch * x - sh * y, v.y + sh * x + ch * y, v.z + tp * x + z], front = ch * (Render.cx - v.x) + sh * (Render.cy - v.y) > 0;
  for (const e of [-1, 1]) {
    if (!front) {
      const q = at(A[3] - 0.04, A[4] * e, A[5]);
      if (far) Render.mark(...q, sz * 1.2, sz * 0.65, v.brake ? '#ff2a1e' : dark ? '#9e1d16' : '#7a1a14'); if (v.brake && dist < 200) Render.glow(...q, sz * 3, '#ff4a30', '#ff4a3055', 0.5);
      if (v.rev) Render.glow(...at(A[3] - 0.04, A[4] * 0.8 * e, A[5] - 0.02), sz * 2.6, '#ffffff', '#ffffff44', 0.4);
    } else if (dark) { const q = at(A[0] + 0.04, A[1] * e, A[2]); if (far) Render.mark(...q, sz * 1.2, sz * 0.6, '#fff8e0'); Render.glow(...q, sz * 4, '#fff4d0', '#fff4d044', 0.5); }
    if (bl & (e > 0 ? L.bl : L.br)) { const q = front ? at(A[0] + 0.04, A[1] * e * 1.05, A[2]) : at(A[3] - 0.04, A[4] * e, A[5]); if (far) Render.mark(...q, sz, sz * 0.7, '#ffa825'); if (dist < 200) Render.glow(...q, sz * 2.6, '#ffa825', '#ffa82544', 0.5); }
  }
}
