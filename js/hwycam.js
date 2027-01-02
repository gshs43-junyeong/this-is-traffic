/* =============================================================================
   hwycam.js — 과속단속카메라: 자리 · 그리기. 1 km 앞부터의 안내판은 ui.js 가 next() 로 묻는다

   · 자리는 씨앗으로 뽑는다 — 9 km 에 하나꼴, 방향마다 따로. 굴 · 다리 · 나들목 · 다른 표지를 비킨다.
   · 생김새 둘: 차로를 다 건너는 강관(차로마다 카메라와 섬광등, 둥근 제한속도 표지) · 길가 기둥에서 뻗은 팔(카메라 하나, 태양광 전광 표지).
   ★ 제한속도는 설정에서 바뀐다 — 숫자판은 굽지 않고 프레임마다 얹는다.
   ========================================================================== */
'use strict';

const HwyCam = {
  GAP: 9000, AHEAD: 1000, Z: 6.5, STEEL: '#a4abaf',
  spots(corr) {
    if (corr.cams) return corr.cams; const L = [], X = HwyFx, rd = X.road; if (!rd || !X.sites) return L; corr.cams = L; HwyIts.road = rd;
    const busy = HwyIts.boards(corr).map((b) => b.s), rng = new RNG((rd.seed | 0) * 131 + (corr.dir > 0 ? 7 : 8) * 977), n = Math.max(1, Math.round(corr.L / this.GAP));
    for (const site of X.sites) if (site.corr === corr) for (const [s] of X.signList(site, site.inf.type)) busy.push(s);
    const ok = (s) => { if (s < 600 || s > corr.L - 300 || busy.some((b) => Math.abs(b - s) < 170) || corr.icLocal.some((c) => s > c.s - 380 && s < c.s + ON_GORE + 480)) return false; for (let d = -200; d <= 20; d += 20) if (rd.structAt(corr.roadS(clamp(s + d, 0, corr.L))) === 2) return false; return !rd.structAt(corr.roadS(s)); };
    for (let i = 0; i < n; i++) for (let k = 0; k < 60; k++) { const s = Math.round((i + rng.next()) * corr.L / n), last = L[L.length - 1]; if (!ok(s) || (last && s - last.s < 2500)) continue; L.push({ s, arm: corr.nLane < 4 && rng.next() < 0.45 }); break; }
    corr.setCams(L.map((c) => c.s)); return L;
  },
  /** 앞 1 km 안의 카메라까지 남은 거리. 없으면 −1 */
  next(corr, s) { for (const c of this.spots(corr)) if (c.s >= s) return c.s - s <= this.AHEAD ? c.s - s : -1; return -1; },

  /** 둥근 관 — A 에서 B 까지 */
  tube(A, B, r, d, col) {
    const v = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], l = Math.hypot(...v) || 1, [x, y, z] = v.map((q) => q / l), h = Math.hypot(x, y), a = h > 0.2 ? [-y / h, x / h, 0] : [1, 0, 0], b = [y * a[2] - z * a[1], z * a[0] - x * a[2], x * a[1] - y * a[0]], n = d < 200 ? 8 : 4, V = (P, t) => { const c = Math.cos(t) * r, s = Math.sin(t) * r; return [P[0] + a[0] * c + b[0] * s, P[1] + a[1] * c + b[1] * s, P[2] + a[2] * c + b[2] * s]; }, k = Scene.sc.timeOfDay === 'night' ? 0.6 : 1;
    for (let i = 0; i < n; i++) { const t = (i + 0.5) / n * TAU, u = (i + 1.5) / n * TAU, m = (t + u) / 2, up = a[2] * Math.cos(m) + b[2] * Math.sin(m); Scene.quad(V(A, t), V(B, t), V(B, u), V(A, u), Scene.haze(shade(col, k * (0.9 + up * 0.22)), d)); }
  },
  frame(corr, c, d) {
    const X = HwyFx, P = (a, u, z) => X.P(corr, c.s + a, u, z), H = X.road.at(corr.roadS(c.s)).hdg + (corr.dir < 0 ? Math.PI : 0), n = X.tone(0.6, 1), box = (a, u, z, la, lu, h, col) => { const p = P(a, u, z); Scene.box(X.ctx, p[0], p[1], p[2], H, la, lu, h, 0, shade(col, n), 1, d, false); };
    const Z = this.Z, u1 = X.edgeU(corr, c.s) + 1.1, G = this.lay(corr, c), near = d < 300;
    this.tube(P(0, u1, -0.8), P(0, u1, c.arm ? Z + 2 : Z + 0.1), 0.17, d, this.STEEL);
    if (!c.arm) this.tube(P(0, -0.25, -0.4), P(0, -0.25, Z + 0.1), 0.15, d, this.STEEL);
    this.tube(P(0, c.arm ? G.end : -0.25, Z), P(0, u1, Z), 0.12, d, this.STEEL);
    if (c.arm) this.tube(P(0, u1 - 2.6, Z), P(0, u1, Z + 1.8), 0.05, d, this.STEEL);
    box(0.34, u1, 0.9, 0.42, 0.62, 1.15, '#d3d7d6');      // 제어함
    for (const u of G.cams) {
      box(0, u, Z + 0.1, 0.16, 0.16, 0.3, '#8b9195'); box(0.05, u, Z + 0.38, 0.85, 0.44, 0.4, '#dfe2e1'); box(-0.02, u, Z + 0.78, 1.05, 0.54, 0.06, '#c3c8c9'); box(-0.385, u, Z + 0.43, 0.03, 0.36, 0.3, '#15181b');
      if (near) { box(0, u + 0.62, Z + 0.1, 0.1, 0.1, 0.24, '#8b9195'); box(0, u + 0.62, Z + 0.32, 0.18, 0.46, 0.42, '#dfe2e1'); box(-0.1, u + 0.62, Z + 0.36, 0.03, 0.38, 0.34, '#8d9aa2'); }
    }
    const [pw, ph] = G.plate; box(-0.16, G.pu, Z - ph / 2 - 0.03, 0.06, pw + 0.08, ph + 0.06, '#7c8287');
    Render.texQuad('campl', () => { const { cv, g } = X.tcv(640, 144, '#f3a70c'); g.strokeStyle = '#15181a'; g.lineWidth = 7; g.strokeRect(11, 11, 618, 122); g.fillStyle = '#15181a'; X.fit(g, '과속단속장비', 320, 108, 98, 580, 800, 'center'); return cv; }, [P(-0.2, G.pu - pw / 2, Z - ph / 2), P(-0.2, G.pu + pw / 2, Z - ph / 2), P(-0.2, G.pu + pw / 2, Z + ph / 2), P(-0.2, G.pu - pw / 2, Z + ph / 2)], X.bright);
    if (c.arm) { box(-0.16, G.lu, Z - G.r - 0.06, 0.16, G.r * 2 + 0.12, G.r * 2 + 0.12, '#191b1d'); box(0, G.lu, Z + G.r + 0.14, 0.5, 1, 0.05, '#27364f'); box(0, G.lu, Z + G.r + 0.05, 0.07, 0.07, 0.1, '#8b9195'); }
    else { const q = []; for (let i = 0; i < 12; i++) { const t = (i + 0.5) / 12 * TAU; q.push(P(-0.155, G.lu + Math.cos(t) * G.r, Z + Math.sin(t) * G.r)); } for (let i = 1; i < 11; i += 2) Scene.quad(q[0], q[i], q[i + 1], q[Math.min(11, i + 2)], Scene.haze(shade('#7c8287', n), d)); }
  },
  /** 가로 배치 — 카메라 · 노란 판 · 제한속도 판의 자리 */
  lay(corr, c) {
    const L = RoadStd.laneW, n = corr.nLane, e = (i) => RoadStd.shL + L * i;      // e(i) 는 차로 i 왼쪽 선
    if (c.arm) { const a = e(Math.max(0, n - 2)) + 0.5; return { end: a - 0.4, cams: [a], pu: a + 3.05, plate: [3.1, 0.7], lu: a + 5.55, r: 0.62 }; }
    const m = n >> 1; return { cams: Array.from({ length: n }, (_, i) => corr.laneU(i) - 0.3), pu: e(m) - 0.25, plate: [2.25, 0.51], lu: e(Math.min(n - 1, m + 1)) - 0.25, r: 0.68 };
  },
  items(out) { const X = HwyFx; for (const corr of [X.cA, X.cB]) if (corr) this.spots(corr).forEach((c, i) => out.push({ key: `cam${corr.dir}:${i}`, c: X.P(corr, c.s, 7, 4), r: 13, far: 1300, lod: [[160, 80], [1e9, 500]], build: (D) => this.frame(corr, c, D) })); },
  /** 숫자판 — 둥근 표지는 가로로 여섯 켜 나눠 붙인다 (그림에는 투명이 없다) */
  draw(sc) {
    const X = HwyFx, v = App.cfg.limit, Z = this.Z;
    for (const corr of [sc.corrA, sc.corrB]) if (corr) for (const c of this.spots(corr)) {
      const q = X.P(corr, c.s, 7, 5), dep = Render.depth(q[0], q[1], q[2]); if (dep < 0.5 || dep > 1100) continue; if (!Render.gpuFog) this.frame(corr, c, dep);
      const G = this.lay(corr, c), P = (u, z, a) => X.P(corr, c.s + a, G.lu + u, Z + z), r = G.r;
      if (c.arm) { Render.texQuad('camled' + v, () => this.texLed(v), [P(-r, -r, -0.26), P(r, -r, -0.26), P(r, r, -0.26), P(-r, r, -0.26)], 1); continue; }
      for (let i = 0; i < 6; i++) { const t0 = -Math.PI / 2 + Math.PI * i / 6, t1 = t0 + Math.PI / 6, z0 = Math.sin(t0) * r, z1 = Math.sin(t1) * r, a = Math.cos(t0) * r, b = Math.cos(t1) * r, U = (x, z) => [0.5 + x / r / 2, 0.5 - z / r / 2];
        Render.texQuad('camlim' + v, () => X.texLimit(v), [P(-a, z0, -0.18), P(a, z0, -0.18), P(b, z1, -0.18), P(-b, z1, -0.18)], X.bright, [U(-a, z0), U(a, z0), U(b, z1), U(-b, z1)]); }
    }
  },
  texLed(v) {
    const { cv, g } = HwyFx.tcv(256, 256, '#08090a'); g.strokeStyle = '#ff3a2c'; g.lineWidth = 24; g.beginPath(); g.arc(128, 128, 104, 0, TAU); g.stroke(); g.fillStyle = '#f6f4e8'; HwyFx.fit(g, String(v), 128, 168, 116, 150, 800, 'center'); HwyIts.dots(g, 256, 256, 8, 0.4); return cv;
  },
};
