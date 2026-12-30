/* =============================================================================
   hwits.js — 달리는 차에게 지금 교통을 알리는 장치: 본선 도로전광표지 · 터널 차로제어신호

   · 전광판: 방향마다 10 km 간격. 문형 지주에 검은 판, 주황 글씨에 정체만 빨강, 할 일은 노랑.
     앞쪽 정체 · 돌발상황은 모의 교통에서 바로 읽고, 앞이 트여 있으면 교통안전 문구를 띄운다.
   · 차로제어신호: 터널 천장 아래, 차로마다 500 m 간격. 초록 내림 화살표, 앞이 막히면 모든 차로가 함께 깜빡이는 노란 화살표.
     요금소 차로에도 같은 신호를 단다.
   ★ 틀(지주 · 신호함)은 구워 두고(hwstatic.js) 켜진 글씨와 화살만 프레임마다 얹는다 — 구운 조각에 넣으면 바뀔 때마다 다시 구워야 한다.
   ========================================================================== */
'use strict';

const HwyIts = {
  GAP: 500, VGAP: 10000, FAR: 1100,
  SLOW: [40, 50],      // 이 아래로 떨어지면 노랑, 이 위로 풀리면 초록 (km/h) — 둘을 벌려 색이 떨리지 않게 한다
  clock() { return performance.now() / 1000; },

  /* ---------- 터널 차로제어신호 ---------- */
  /** 신호 자리 — 굴 가운데에서 500 m 간격. 매단 비상구 표지와 제트팬을 비켜 최대 40 m 옮긴다 */
  signals(st) {
    if (st.lcs) return st.lcs; const L = st.s1 - st.s0, m = (st.s0 + st.s1) / 2, F = HwyTunnel.plan(st), out = st.lcs = []; if (L < 200) return out;
    const n = Math.floor((L - 80) / this.GAP), bad = (s) => F.exits.some((e) => Math.abs(e - s) < 28) || F.fans.some((e) => Math.abs(e - s) < 9);
    for (let i = 0; i <= n; i++) { const s0 = m + (i - n / 2) * this.GAP; let s = s0; for (let k = 1; bad(s) && k <= 20; k++) s = s0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 4; out.push(s); }
    return out;
  },
  lanesAt(corr, s) { const a = corr.auxAt(s); return corr.nLane + (a && corr.auxWidth(s) > 0.8 ? 1 : 0); },
  Z: 5.24, B: 1.12, H: 0.5,
  /** 신호함 — 차로 한가운데 위. 두 줄로 천장에 매단다 */
  boxes(st, s0, s1, D) {
    const S = Scene, z = this.Z, b = this.B, sc = HwStatic.sc; if (!sc) return;
    for (const r of this.signals(st)) {
      if (r < s0 || r >= s1) continue;
      for (const corr of [sc.corrA, sc.corrB]) if (corr) {
        const s = corr.dir > 0 ? r : corr.L - r, g = this.road.at(r), q = S.section(r), G = S.boreGeom(...S.bores(q)[corr.dir > 0 ? 0 : 1]);
        for (let i = 0; i < this.lanesAt(corr, s); i++) {
          const u = corr.laneU(i), p = HwyFx.P(corr, s + 0.14, u, z); S.box(Render.ctx, p[0], p[1], p[2], g.hdg, 0.24, b, b, 0, '#17191b', 1, D, false);
          if (D > 200) continue; const x = corr.toRoadU(s, u) - G.c, top = G.zc + G.B * Math.sqrt(Math.max(0, 1 - (x / G.A) ** 2)) - z - b;
          for (const e of [-0.3, 0.3]) { const h = HwyFx.P(corr, s + 0.14, u + e, z + b); S.box(Render.ctx, h[0], h[1], h[2], g.hdg, 0.05, 0.05, top, 0, '#6b6e70', 1, D, false); }
        }
      }
    }
  },
  /** 그 차로의 앞 500 m 가 막혔나 — 0.6 초마다 다시 잰다 */
  jam(corr, s, i) {
    const M = corr.lcsOn || (corr.lcsOn = new Map()), k = Math.round(s) * 8 + i, t = this.clock(); let o = M.get(k); if (!o) M.set(k, o = { t: -9, on: false }); if (t - o.t < 0.6) return o.on; o.t = t;
    const arr = corr.lanes[Math.min(i, corr.lanes.length - 1)], a = corr.seek(arr, s - 60), b = corr.seek(arr, s + this.GAP); let n = 0, v = 0; for (let j = a; j < b; j++) if (!arr[j].obstacle) { n++; v += arr[j].v; }
    v = n ? v / n * 3.6 : 99; o.on = n >= 3 && v < (o.on ? this.SLOW[1] : this.SLOW[0]); return o.on;
  },
  drawSignals(corr, px) {
    const R = Render, z = this.Z, b = this.B, h = this.H;
    for (const st of this.road.structs) {
      if (st.type !== 'tunnel') continue;
      for (const r of this.signals(st)) {
        const g = this.road.at(r); if (Math.abs(g.x - R.cx) + Math.abs(g.y - R.cy) > this.FAR * 1.5 || (g.x - R.cx) * Math.cos(g.hdg) * corr.dir + (g.y - R.cy) * Math.sin(g.hdg) * corr.dir < 0) continue;      // 지나온 신호는 뒷면이다
        const s = corr.dir > 0 ? r : corr.L - r, n = this.lanesAt(corr, s); let slow = false; for (let i = 0; i < corr.nLane; i++) if (this.jam(corr, s, i)) slow = true;      // 한 차로라도 막히면 모든 차로가 함께 노랗다
        for (let i = 0; i < n; i++) { const u = corr.laneU(i); this.lamp((x, y) => HwyFx.P(corr, s - 0.06, u + x, z + b / 2 + y), slow, px); }
      }
    }
  },
  /** 켜진 화살 하나 — 터널과 요금소가 같이 쓴다. P(x, y): 신호 가운데에서 오른쪽 · 위로 */
  lamp(P, slow, px) {
    const R = Render, c = P(0, 0), d = R.depth(c[0], c[1], c[2]), h = this.H; if (d < 0.5 || d > this.FAR) return;
    const on = !slow || this.clock() % 1 < 0.56, col = slow ? '#ffc21a' : '#22f06a';
    if (d < 420) R.texQuad(on ? (slow ? 'tunLcsY' : 'tunLcsG') : 'tunLcs0', () => this.texArrow(on ? col : '#2a2a22'), [P(-h, -h), P(h, -h), P(h, h), P(-h, h)], 1);
    if (on) R.glow(c[0], c[1], c[2], clamp(560 / d, 2.2, 30) * px, col, col + '55', d < 60 ? 0.28 : 0.28 + 0.5 * smoothstep((d - 60) / 200));      // 멀어도 색이 보이게
  },

  /* ---------- 요금소 차로신호 ---------- */
  /** 신호 묶음 — 연결로 요금소마다 하나, 광장은 나가는 쪽과 들어오는 쪽. L: [x, y] · e: 1 이면 −y 쪽을 본다 */
  gateGroups(G) {
    if (G.lcs) return G.lcs; const X = HwyFx, L = G.lcs = [], dy = X.LAMP.dy, Z = X.BEAM, bm = G.tstyle === 'beam';
    for (const g of G.gates || []) if (g.fr) L.push({ K: X.rigid(g.fr, 0, 0), e: 1, on: g.on, corrs: [g.D.corr], L: [[0, -(bm ? Z.arch[0] : 6.6) - dy, X.LAMP.z1], bm ? [-g.T.off, X.beamY(Z.dep[0]), Z.zn] : [-g.T.off, X.gateY(G.tstyle)]] });
    if (G.toll && G.tsite && G.tsite.fr) { const T = X.TOLL, N = X.tollGeom().L, K = X.rigid(G.tsite.fr, 0, T.v0), [a, b] = X.TOLLY; for (const [cs, hp, e] of [[N.out, T.hp[0], 1], [N.inn, T.hp[1], -1]]) L.push({ K, e, on: e < 0, corrs: G.dirs.map((D) => D.corr), L: cs.map((c, i) => bm && i >= hp ? [c, e * X.beamY(Z.dep[1]), Z.zn] : [c, -e * (i < hp ? (bm ? Z.arch[1] : a) + dy : b)]) }); }
    return L;
  },
  /** 요금소 앞 60 m 에 차가 늘어섰나 */
  gateJam(q) {
    const t = this.clock(); if (q.t && t - q.t < 0.6) return q.slow; q.t = t; const o = q.K.B(0, 0, 0), a = q.K.B(0, 1, 0), ux = (a[0] - o[0]) * q.e, uy = (a[1] - o[1]) * q.e; let n = 0, v = 0;
    for (const c of new Set(q.corrs)) if (c) for (const r of q.on ? c.onRamps : c.offRamps) for (const w of q.on ? r.queue : r.out) { const p = HwyFx.rampPose(w, c); if (!p || p.hide) continue; const x = p.x - o[0], y = p.y - o[1], s = x * ux + y * uy; if (s > 5 || s < -60 || Math.abs(x * uy - y * ux) > 26) continue; n++; v += w.v; }
    return (q.slow = n >= 4 && v / n < (q.slow ? 5 : 3.5));
  },
  drawGates(px) {
    const R = Render;
    for (const G of HwyFx.jx || []) if (G.kind === 'ic') for (const q of this.gateGroups(G)) {
      const B = q.K.B, o = B(0, 0, 0), a = B(0, 1, 0), x = o[0] - R.cx, y = o[1] - R.cy; if (Math.abs(x) + Math.abs(y) > 900 || (x * (a[0] - o[0]) + y * (a[1] - o[1])) * q.e < -4) continue;
      const slow = this.gateJam(q); for (const [c, f, z] of q.L) this.lamp((r, u) => B(c - r * q.e, f - q.e * 0.04, (z || HwyFx.LAMP.z) + this.B / 2 + u), slow, px);
    }
  },
  /** 엘이디 화살 — 점을 찍어 만든다 */
  texArrow(col) {
    const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d'); g.fillStyle = '#060707'; g.fillRect(0, 0, 128, 128); g.fillStyle = col;
    g.fillRect(51, 12, 26, 60); g.beginPath(); for (const [x, y] of [[64, 118], [14, 66], [30, 50], [51, 70], [77, 70], [98, 50], [114, 66]]) g.lineTo(x, y); g.closePath(); g.fill(); this.dots(g, 128, 128, 6, 0.3); return cv;
  },
  /** 닫힌 차로의 빨간 가위표 */
  texCross() { const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d'); g.fillStyle = '#060707'; g.fillRect(0, 0, 128, 128); g.strokeStyle = '#ff3b30'; g.lineWidth = 20; g.beginPath(); g.moveTo(24, 24); g.lineTo(104, 104); g.moveTo(104, 24); g.lineTo(24, 104); g.stroke(); this.dots(g, 128, 128, 6, 0.3); return cv; },
  /** 켜진 면을 점으로 쪼개는 어두운 그물 */
  dots(g, W, H, p, k) { g.fillStyle = `rgba(4,5,5,${k || 0.5})`; for (let x = 0; x < W; x += p) g.fillRect(x, 0, 1.4, H); for (let y = 0; y < H; y += p) g.fillRect(0, y, W, 1.4); },

  /* ---------- 본선 전광판 ---------- */
  /** 자리 — 10 km 마다. 굴 · 다리 · 나들목 · 다른 표지를 비켜 앞뒤로 옮긴다 */
  boards(corr) {
    if (corr.vms) return corr.vms; const L = corr.vms = [], busy = [];
    for (const site of HwyFx.sites) if (site.corr === corr) for (const [s] of HwyFx.signList(site, site.inf.type)) busy.push(s);
    const ok = (s) => {
      if (s < 300 || s > corr.L - 300 || busy.some((b) => Math.abs(b - s) < 170)) return false; for (let d = -240; d <= 40; d += 20) if (this.road.structAt(corr.roadS(clamp(s + d, 0, corr.L))) === 2) return false;
      return !this.road.structAt(corr.roadS(s)) && !corr.icLocal.some((c) => s > c.s - 380 && s < c.s + ON_GORE + 480);
    };
    for (let k = 1; k * this.VGAP < corr.L; k++) for (let o = 0; o < 80; o++) { const s = k * this.VGAP + (o % 2 ? 1 : -1) * Math.ceil(o / 2) * 40; if (!ok(s)) continue; L.push({ s, km: k * 10, key: `vms:${corr.dir}:${k}`, rows: null, t: -99 }); break; }
    return L;
  },
  size(corr) { const w = Math.min(10.4, RoadStd.laneW * corr.nLane - 0.4); return [w, w / 4]; },
  ZB: 5.75,
  /** 지주와 판 틀 — 모서리가 둥근 문형 강관 두 겹, 판 뒤 점검로 */
  frame(corr, b, d) {
    const X = HwyFx, s = b.s, [w, h] = this.size(corr), u0 = -0.25, u1 = X.edgeU(corr, s) + 1.6, uc = RoadStd.shL + RoadStd.laneW * corr.nLane / 2, zt = this.ZB + h * 0.62, near = d < 400, sb = s + 0.62, R = 1.3, hdg = this.road.at(corr.roadS(s)).hdg;
    const bar = (q, a, c, r) => { const A = X.P(corr, q, a[0], a[1]), B = X.P(corr, q, c[0], c[1]), l = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1, nu = -(c[1] - a[1]) / l * r, nz = (c[0] - a[0]) / l * r, V = (p, e, f) => [p[0] + (X.P(corr, q + f * r, 0, 0)[0] - X.P(corr, q, 0, 0)[0]) + (X.P(corr, q, 1, 0)[0] - X.P(corr, q, 0, 0)[0]) * nu * e, p[1] + (X.P(corr, q + f * r, 0, 0)[1] - X.P(corr, q, 0, 0)[1]) + (X.P(corr, q, 1, 0)[1] - X.P(corr, q, 0, 0)[1]) * nu * e, p[2] + nz * e];
      for (const [e0, f0, e1, f1, k] of [[-1, -1, 1, -1, 1], [1, -1, 1, 1, 1.08], [1, 1, -1, 1, 0.82], [-1, 1, -1, -1, 0.7]]) Scene.quad(V(A, e0, f0), V(B, e0, f0), V(B, e1, f1), V(A, e1, f1), Scene.haze(shade(SIGN.steel, k * (Scene.sc.timeOfDay === 'night' ? 0.6 : 1)), d)); };
    for (const q of near ? [sb, sb + 0.9] : [sb]) {
      const n = near ? 5 : 2, L = [[u0, -0.6], [u0, zt - R]]; for (let i = 1; i <= n; i++) { const a = Math.PI / 2 * i / n; L.push([u0 + R - R * Math.cos(a), zt - R + R * Math.sin(a)]); } for (let i = n; i >= 0; i--) { const a = Math.PI / 2 * i / n; L.push([u1 - R + R * Math.cos(a), zt - R + R * Math.sin(a)]); } L.push([u1, -0.6]);
      for (let i = 0; i + 1 < L.length; i++) bar(q, L[i], L[i + 1], 0.17);
    }
    if (near) { for (const u of [u0, u1]) for (let z = 1; z < zt - 1.4; z += 1.1) { const p = X.P(corr, sb + 0.45, u, z); Scene.box(X.ctx, p[0], p[1], p[2], hdg, 0.9, 0.1, 0.1, 0, SIGN.steel, 1, d, false); } }
    const c = X.P(corr, s + 0.32, uc, this.ZB - 0.16); Scene.box(X.ctx, c[0], c[1], c[2], hdg, 0.56, w + 0.34, h + 0.32, 0, '#24272a', 1, d, false);
    if (near) { const p = X.P(corr, sb + 1.15, uc, this.ZB + 0.1); Scene.box(X.ctx, p[0], p[1], p[2], hdg, 0.7, w, 0.08, 0, '#7f868b', 1, d, false); for (const z of [0.6, 1.1]) { const r = X.P(corr, sb + 1.5, uc, this.ZB + z); Scene.box(X.ctx, r[0], r[1], r[2], hdg, 0.06, w, 0.06, 0, '#6d7479', 1, d, false); } }
  },
  items(out) {
    const X = HwyFx; for (const corr of [X.cA, X.cB]) if (corr) for (const b of this.boards(corr)) out.push({ key: `vm${corr.dir}:${b.km}`, c: X.P(corr, b.s, 5, 5), r: 14, far: 1600, lod: [[200, 100], [1e9, 600]], build: (D) => this.frame(corr, b, D) });
  },
  drawBoards(corr) {
    const R = Render, [w, h] = this.size(corr), uc = RoadStd.shL + RoadStd.laneW * corr.nLane / 2;
    for (const b of this.boards(corr)) {
      const c = HwyFx.P(corr, b.s, uc, this.ZB), d = R.depth(c[0], c[1], c[2]); if (d < 0.5 || d > 1500) continue;
      if (this.clock() - b.t > 5 || !b.rows) { b.t = this.clock(); const rows = this.compose(corr, b.s, b.km / 10), k = JSON.stringify(rows); if (k !== b.k) { b.k = k; b.rows = rows; this.drop(b.key); } }
      const s = b.s - 0.04, P = (u, z) => HwyFx.P(corr, s, u, z); R.texQuad(b.key, () => this.texBoard(b.rows), [P(uc - w / 2, this.ZB), P(uc + w / 2, this.ZB), P(uc + w / 2, this.ZB + h), P(uc - w / 2, this.ZB + h)], 1);
    }
  },
  /** 글이 바뀐 판 — 옛 그림을 버리면 다음에 새로 그린다 */
  drop(key) { const T = Render.texCache && Render.texCache.get(key); if (!T) return; if (T.tex) Render.gl.deleteTexture(T.tex); Render.texCache.delete(key); },
  C: { a: '#ffb02e', y: '#ffe04a', r: '#ff4632', w: '#f3f1e6' },
  /** 안전 문구 — 앞이 트여 있을 때 12 초마다 바뀐다. 첫 줄은 밤에 두 번에 한 번 */
  SAY: [['졸음이 쏟아지면', '무조건 쉬어 가세요'], ['앞차와 안전거리', '꼭 지키세요'], ['전 좌석 안전띠', '꼭 매세요'], ['운전 중 휴대전화', '절대 금지']],
  /** 두 줄 — [[글, 색] …]. 앞쪽 정체 > 돌발상황 > 비 > 안전 문구. ★ 비 올 때는 3 km 안의 일만 앞세운다 — 먼 고장차가 감속 문구를 밀어냈다 */
  compose(corr, s, k) {
    const km = (d) => (d < 950 ? Math.max(1, Math.round(d / 100)) * 100 + 'm' : +(d / 1000).toFixed(1) + 'km'), rain = Scene.sc.weather === 'rain', far = rain ? 3000 : this.VGAP, jam = this.ahead(corr, s, far), warn = [['추돌 주의', 'y']];
    if (jam) return [jam.tail > s ? [['전방 ', 'a'], [km(jam.tail - s), 'w'], [' ' + km(jam.head - jam.tail) + ' 정체', 'r']] : [['정체 구간 ', 'r'], [km(jam.head - s), 'w'], [' 남음', 'a']], warn];
    const inc = corr.incidents.filter((c) => c.s > s && c.s - s < Math.min(far, 5000)).sort((a, b) => a.s - b.s)[0]; if (inc) return [[['전방 ', 'a'], [km(inc.s - s), 'w'], [' ' + (inc.kind || '돌발상황'), 'r']], warn];
    if (rain) return [[['비 오면', 'a']], [['무조건 감속', 'y']]];
    const n = Math.floor(this.clock() / 12) + k, q = this.SAY[Scene.sc.timeOfDay === 'night' && n % 2 ? 0 : n % this.SAY.length]; return [[[q[0], 'a']], [[q[1], 'y']]];
  },
  /** 앞쪽 첫 정체 — 200 m 마다 평균이 40 km/h 아래인 칸을 잇는다(짧게 풀린 틈 600 m 이하는 한 덩이). 차에서 바로 재므로 기록을 남기지 않는 반대편 차도에서도 된다 */
  ahead(corr, s, R) {
    let z = null; for (let a = Math.floor(s / 200) * 200, e = Math.min(corr.L - 200, s + R); a < e; a += 200) {
      const q = corr.localState(a + 100, 100); if (z && a - z.head > 600) { if (z.head - z.tail >= 400) return z; z = null; }
      if (q.n >= 4 && q.v < 40) { if (!z) z = { tail: a }; z.head = a + 200; }
    }
    return z && z.head - z.tail >= 400 && z.head > s + 300 ? z : null;
  },
  texBoard(rows) {
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 256; const g = cv.getContext('2d'); g.fillStyle = '#070808'; g.fillRect(0, 0, 1024, 256); g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    rows.slice(0, 2).forEach((r, i) => { const f = (p) => { g.font = `800 ${p}px ${SIGN.font}`; return r.map(([t]) => g.measureText(t).width); }; let p = 100, W = f(p), w = W.reduce((a, b) => a + b, 0); if (w > 970) { p *= 970 / w; W = f(p); w = W.reduce((a, b) => a + b, 0); } let x = 512 - w / 2; r.forEach(([t, c], k) => { g.fillStyle = this.C[c]; g.fillText(t, x, 66 + i * 122 + p * 0.36); x += W[k]; }); });
    this.dots(g, 1024, 256, 4); return cv;
  },

  draw(sc) {
    if (!sc.road.ics) return; this.road = sc.road; const px = Render.H / 720; if (!sc.inTunnel) this.drawGates(px);
    for (const corr of [sc.corrA, sc.corrB]) if (corr) { this.drawSignals(corr, px); if (!sc.inTunnel) { if (!Render.gpuFog) for (const b of this.boards(corr)) { const d = HwyFx.near(corr, b.s, 900); if (d > 0) this.frame(corr, b, d); } this.drawBoards(corr); } }
  },
};
