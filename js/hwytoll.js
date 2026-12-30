/* =============================================================================
   hwytoll.js — 요금소의 모양과 나들목 연결로의 요금소 (hwyfx.js 의 HwyFx 에 붙는다)

   · 지붕 — 넷에 셋은 beam: 하늘색 앞판의 문틀에 남색 타원 이름판(실제 요금소 대다수의 모습). 나머지는 새로 지은 영업소를 단순하게 옮겼다.
       boat  배 모양 곡면에 붉고 푸른 줄(독립기념관)     ridge 접힌 능선(진부 · 대관령)      curl 앞이 둥글게 말린 하늘빛(시흥)
       pipe  휜 강관 문틀과 골판 지붕(서부산)            castle 성문과 기와 누각(해미) — 아주 드물게
   · 마름모 · 클로버 · 반클로버 나들목은 연결로마다 요금소가 하나씩 있다(icGates). 곧은 차로가 하이패스, 오른쪽으로 비킨 차로가 일반이다.
     ★ 연결로는 한 차로로 들어오므로 하이패스도 한 차로다. 다차로 하이패스는 두 차로로 들어오는 광장에만 둔다.
     트럼펫형은 접속로에 큰 광장이 하나 있다(hwysite.js tollPlaza) — 지붕과 표지는 여기 것을 같이 쓴다.
   ★ 넓어지는 꼴(gateFan)은 포장 · 선 · 땅 · 달리는 차가 모두 같은 식을 쓴다.
   ========================================================================== */
'use strict';

Object.assign(HwyFx, {
  /* 연결로 요금소 — a: 왼쪽이 +(달리는 방향 기준), s: 달리는 방향으로 가운데에서의 거리 */
  GATE: { half: 11, taper: 38, off: 5.3, lane: 3.5, x0: -8.6, x1: 4.0 },
  /** 요금소를 지나는 빠르기 m/s — 다차로 50 km/h · 한 차로와 일반 30 km/h */
  PASS: [8.4, 13.9],
  /** 드물게 나오는 지붕 — 대다수는 하늘색 앞판의 문틀(beam)이다 */
  STYLES: ['boat', 'ridge', 'curl', 'pipe'],
  /** 지붕 갈래를 꺼내는 주머니 — 넷에 셋은 beam, 나머지 하나가 다른 갈래이고 그 가운데 열에 하나쯤이 기와 누각이다. ★ 하나씩 고르게 꺼내면 기와지붕이 흔해진다 */
  styleBag(seed) { const r = new RNG(seed * 9176 + 5); let L = []; return () => { if (!L.length) { L = ['beam', 'beam', 'beam']; L.splice(Math.floor(r.next() * 4), 0, r.next() < 0.12 ? 'castle' : this.STYLES[Math.floor(r.next() * 4)]); } return L.pop(); }; },
  gateFan(s, T) { const { half: h, taper: t } = T || this.GATE; return smoothstep((s + h + t) / t) * (1 - smoothstep((s - h) / t)); },

  /* ---------- 자리 ---------- */
  /** 방향 · 진출입마다 한 곳 — 갈래들이 아직 한 길인 구간에서 곧고 평평하고 본선에서 떨어진 데를 찾는다 */
  icGates(G) {
    const rd = this.road, T0 = rd._terr0 || rd.terrain.bind(rd); G.gates = [];
    for (const D of G.dirs) for (const on of [false, true]) {
      const L = (on ? D.ons : D.offs) || []; if (!L.length) continue; const Q = L[0], P = Q.pts; let best = null; const GT = this.GATE, H = GT.half, T = GT.taper, W = H + T;
      const same = (p) => L.every((q) => q === Q || q.pts.some((r) => this.onLine(r, p) != null)), gap = (p) => Math.abs(p.lx) - rd.at(D.corr.roadS(D.S + p.ly)).med - D.corr.outerEdge();
      for (let i = 1; i + 1 < P.length; i++) {
        const c = Q.len[i]; if (c < W + 6 || c > Q.L - W - 6) continue; const S = []; for (let j = i; j >= 0 && Q.len[j] > c - W; j--) S.unshift(P[j]); for (let j = i + 1; j < P.length && Q.len[j] < c + W; j++) S.push(P[j]);
        if (S.some((p) => Math.abs(p.ly) < this.xE(G, 0) + (Q.id[1] === 'o' && G.form !== 'clover' ? 84 : 20))) continue;
        const k = S.indexOf(P[i]), core = S.filter((_, j) => Math.abs(j - k) * 4 < H + 4); if (core.some((p) => gap(p) < 6.6)) continue;
        if (!same(P[i]) || !core.every(same) || !(on ? S.slice(k) : S.slice(0, k)).every(same)) continue;
        let bend = 0; for (let j = 1; j < S.length; j++) { let d = Math.abs(Math.atan2(S[j].dy, S[j].dx) - Math.atan2(S[j - 1].dy, S[j - 1].dx)); if (d > Math.PI) d = TAU - d; bend += d * (core.includes(S[j]) ? 3 : 1); }
        const w = bend * 14 + Math.abs(S[S.length - 1].z - S[0].z) * 0.6 + Math.abs(core[core.length - 1].z - core[0].z) * 2 + (on ? 0 : clamp((170 - c) / 100, 0, 1) * 3) + Math.max(0, P[i].z - T0(P[i].x, P[i].y) - 2) * 0.5; if (!best || w < best.w) best = { w, c, i };
      }
      if (!best) continue;
      const g = { G, D, on, id: 'g' + G.key + Q.id, Q, c: best.c, T: GT, base: [] }; G.gates.push(g);
      /* 요금소 앞뒤 14 m 는 평평하게 — 섬과 부스는 기울지 않아 비탈에 두면 뜨거나 묻혔다 */
      const R = P.map((p, i) => ({ x: p.x, y: p.y, z: p.z, dx: p.dx, dy: p.dy, s: Q.len[i] - g.c })).filter((p) => Math.abs(p.s) < W + 4), z0 = P[best.i].z;
      for (const A of [...L.map((q) => q.pts), ...G.strips.map((s) => s.pts)]) for (const p of A) for (const r of R) { const u = this.onLine(r, p); if (u == null) continue; p.z = lerp(p.z, z0, 1 - smoothstep((Math.abs(r.s + u) - 14) / (W - 14))); break; }
      for (let s = -W; s <= W + 0.01; s += W / 24) { const p = this.pathAt(Q, g.c + s), l = Math.cos(p.hdg), m = Math.sin(p.hdg); g.base.push({ s, x: p.x, y: p.y, z: p.z - 0.04, dx: l, dy: m, f: this.gateFan(s, GT) }); }
      for (const q of L) { let b = 1e9, k = 0; q.pts.forEach((p, i) => { const d = Math.hypot(p.x - P[best.i].x, p.y - P[best.i].y) + Math.abs(p.z - P[best.i].z); if (d < b) { b = d; k = i; } }); q.gate = q.len[k]; q.gT = GT; q.pts.forEach((p, i) => { if (Math.abs(q.len[i] - q.gate) < 13) p.toll = 1; }); this.icSpeed(q); }
      const p = g.base[24]; g.x = p.x; g.y = p.y; g.z = p.z; g.H = Math.atan2(p.dy, p.dx) + Math.PI / 2;
      g.fr = { H: () => g.H, P: (a, v, z) => { const f = clamp((v + W) / W * 24, 0, 47.999), i = f | 0, k = f - i, A = g.base[i], B = g.base[i + 1], dx = lerp(A.dx, B.dx, k), dy = lerp(A.dy, B.dy, k); return [lerp(A.x, B.x, k) - dy * a, lerp(A.y, B.y, k) + dx * a, lerp(A.z, B.z, k) + (z || 0)]; } };
    }
  },
  /** icFlags 뒤에 — 요금소가 넓힌 쪽의 연결로 가장자리선과 난간을 걷고, 다른 길 위에서는 제 가장자리를 긋지 않는다 */
  gateFlags(G) {
    for (const g of G.gates || []) {
      const near = (p) => { let b = 1e9, k = null; for (const q of g.base) { const d = Math.hypot(p.x - q.x, p.y - q.y); if (d < b) { b = d; k = q; } } return b < 2.4 && Math.abs((p.x - k.x) * k.dy - (p.y - k.y) * k.dx) < 0.7 && Math.abs(p.z - k.z) < 0.8 ? k : null; };
      for (const s of G.strips) for (const p of s.pts) { const q = near(p); if (!q) continue; if (q.f > 0.02) p.nm[1] = 1; if (q.f > 0.003 && !p.nb[1]) p.nb[1] = 2; if (Math.abs(q.s) < 14) p.nb[0] = 1; }
      for (const q of g.base) { const o = g.T.off * q.f + 2, x = q.x + q.dy * o, y = q.y - q.dx * o; q.cut = G.strips.some((s) => { let b = 1e9, k = null; for (const p of s.pts) { const d = Math.hypot(p.x - x, p.y - y); if (d < b) { b = d; k = p; } } return k && b < 6 && Math.abs(k.z - q.z) < 1.2 && Math.abs((x - k.x) * k.dy - (y - k.y) * k.dx) < k.h - 0.1; }); }
    }
  },
  /** 하이패스가 없는 차 다섯에 하나 — 한 차로 하이패스는 폭이 좁아 큰 차도 못 들어간다 */
  tollCash(v, wide) { return v.id % 5 === 0 || !wide && !!v.p.heavy; },
  /** 차마다 — 일반 차로나 둘째 하이패스 차로로 비켜 지난다 */
  gateShift(Q, v) { const T = Q.gT, o = this.tollCash(v) ? T.off : 0; return o ? (e) => o * this.gateFan(e - Q.gate, T) : null; },
  /** 요금소에서 낼 수 있는 빠르기 — 일반 차로로 가는 차만 30 km/h 까지 줄인다. d: 그 길에서의 거리 */
  tollCap(Q, d, v) { const g = Q.gate == null ? Q.tg : Q.gate; if (g == null || !v || !this.tollCash(v, Q.tg != null)) return 99; const u = Math.abs(d - g) - 12; return u > 90 ? 99 : Math.sqrt(this.PASS[0] ** 2 + 2.4 * Math.max(0, u)); },

  /** 점 p 가 r 에서 그 길을 따라 얼마나 앞인가 — 같은 길 위가 아니면 null */
  onLine(r, p) { const x = p.x - r.x, y = p.y - r.y, u = x * r.dx + y * r.dy; return Math.abs(u) < 2.3 && Math.abs(x * r.dy - y * r.dx) < 0.6 && Math.abs(p.z - r.z) < 0.7 ? u : null; },

  /* ---------- 연결로 요금소 그리기 ---------- */
  icGate(G, g, d) {
    const F = g.fr, GT = g.T, { half: H, taper: T, off: O, x0, x1 } = GT, near = d < 700, K = this.tollK(F, 0, 0), { box } = K, N = g.base, WH = '#eceee6', YE = '#e2b93b';
    const st = G.tstyle, line = (a, u, b, v, w, c) => this.stroke(F, a, u, b, v, w, c, d), edge = (q) => -(O * q.f + RAMP_HALF), out = (q) => edge(q) - 1.3 * Math.min(1, q.f * 3) - RAMP_SH * (1 - Math.min(1, q.f * 3));
    // 넓어진 포장 — 연결로 오른쪽 끝에 잇는다
    Render.grain = !!Render.gpuFog; const S = [];
    const up = N.map((q) => { const p = F.P(out(q), q.s, 0); return q.f > 0.001 && p[2] - this.ground(p[0], p[1]) > 1.1; });      // 연결로가 다리로 바뀌는 높이와 맞춘다 — 높게 잡으면 그 사이 난간이 끊긴다
    for (let i = 0; i + 1 < N.length; i++) { const p = N[i], q = N[i + 1]; if (p.f + q.f < 0.01) continue; Render.layer = 1; Scene.quad(F.P(-1.2, p.s, -0.01), F.P(-1.2, q.s, -0.01), F.P(out(q), q.s, -0.01), F.P(out(p), p.s, -0.01), (up[i] || p.f < 0.002) && (up[i + 1] || q.f < 0.002) ? Scene.haze(shade(Scene.pal.conc, 0.98), d) : Scene.roadTone(p.s + 200, d)); }
    Render.grain = false; Render.layer = 0;
    // 높이 뜬 곳에서는 넓힌 쪽도 다리다 — 옆 거더 · 밑면 · 난간
    for (let i = 0; i + 1 < N.length; i++) { if (!up[i] && !up[i + 1]) continue; const p = N[i], q = N[i + 1], P = (r, a, z) => F.P(a, r.s, z), dk = Scene.haze('#a9a69d', d), br = Scene.haze('#cfcdc4', d);
      Scene.quad(P(q, out(q), -1.8), P(p, out(p), -1.8), P(p, out(p), 0), P(q, out(q), 0), dk); Scene.quad(P(p, 1.5, -1.8), P(q, 1.5, -1.8), P(q, out(q), -1.8), P(p, out(p), -1.8), Scene.haze('#8f8c84', d)); Scene.quad(P(q, out(q), 0), P(p, out(p), 0), P(p, out(p), 1), P(q, out(q), 1), br); Scene.quad(P(p, out(p), 0), P(q, out(q), 0), P(q, out(q), 1), P(p, out(p), 1), br); }
    for (const [i, q] of N.entries()) if (!up[i] && q.f > 0.03 && !q.cut) S.push([out(q), q.s, -1, 0]); this.skirt(F, S, d);
    this.slab(F, -(O + 1.9), 1.9, -H - 5, H + 5, this.tone('#55554f', '#a3a198'), d, 1, 0.01);      // 콘크리트 포장
    // 선 — 바깥 가장자리 · 나뉘는 선 · 하이패스 유도 띠
    const im = -O / 2;      // 부스 섬 가운데 · 하이패스 차로들의 오른쪽 끝
    if (near) {
      for (let i = 0; i + 1 < N.length; i++) { const p = N[i], q = N[i + 1]; if (p.f + q.f > 0.03 && !(p.cut || q.cut)) line(edge(p) + 0.22, p.s, edge(q) + 0.22, q.s, 0.18, WH); }
      for (let i = 0; i + 1 < N.length; i++) {
        const p = N[i], q = N[i + 1]; if (Math.abs(p.s) > H + T - 6) continue; const core = p.f > 0.98 && Math.abs(p.s) < H + 3, m = (r) => Math.min(-1.75, im * r.f);
        if (core) continue;
        if (p.f < 0.62 || q.f < 0.62) { if (i % 2) line(m(p), p.s, m(q), q.s, 0.15, WH); } else { line(-1.85, p.s, -1.85, q.s, 0.15, WH); line(-(O * p.f - 1.75), p.s, -(O * q.f - 1.75), q.s, 0.15, WH); }
      }
      const f = (s) => this.gateFan(s, GT); this.hpRibbon(F, () => 0, -H - T, H + 16, 1, d);
      // 갈라지는 자리의 흰 빗금 — 다가오는 쪽에는 시선유도봉
      for (const e of [-1, 1]) this.laneGore(F, () => -1.95, (v) => -(O * f(v) - 1.85), e * (H + 1), e * (H + 26), d, e < 0);
    }
    // 섬 — 왼쪽 · 가운데 · 오른쪽
    const isl = [[2.75, 1.2], [im, 1.7], [-O - 2.6, 1.3]];
    isl.forEach(([c, w], i) => this.tollIsland(K, c, w, H * 2 - 2, d, i === 1 ? 1 : 0));
    if (d < 420) {      // 붉고 흰 방호벽 · 빨간 시선유도봉
      for (let k = 0; k < 7; k++) { box(2.95, -H - 2.4 - k * 2, 0, 0.45, 1.96, 0.8, k % 2 ? '#e9e9e4' : '#cf3a2c', d); box(-O - 2.75, -H - 2.4 - k * 2, 0, 0.45, 1.96, 0.8, k % 2 ? '#cf3a2c' : '#e9e9e4', d); }
    }
    const cx = (x0 + x1) / 2, bm = st === 'beam', dep = bm ? this.BEAM.dep[0] : st === 'castle' ? 8 : 9.5; this.canopy(K, st, x0, x1, dep, isl.map((q) => q[0]), d);
    // 차로 표지 — ★ 하이패스는 지붕 갈래와 상관없이 흰 문틀이 덮고 전광판 · 화살을 거기 단다. 일반 차로는 지붕 앞(문틀형은 앞판의 화살 하나)
    const ya = bm ? this.BEAM.arch[0] : 6.6; this.hpArch(K, isl[0][0], im, [0], -ya, d); if (d < 420) this.hpArch(K, isl[0][0], im, [0], bm ? ya : 6.4, d, 0, 1);
    if (bm) this.lampBox(K, -O, this.beamY(dep), d, 0, this.BEAM.zn); else this.laneBoard(K, -O, this.gateY(st), d);
    this.nameBoard(K, st, cx, g.D.site, bm ? 8.4 : 9.6, d);
    if (d < 420) for (const x of [isl[0][0] + 0.1, im]) this.tollPosts(K, x, -H - (x > 0 ? 1.6 : 1.9), d, 30);
    // 들어서기 전 — 어느 차로가 하이패스인지 알리는 판
    { const q = N[2], a = out(q) - 0.9; if (!q.cut) this.hpMapSign(this.tollK(F, a, q.s), 0, 0, 1, 1, d); }
  },

  /* ---------- 하이패스 안내 ---------- */
  /* ---------- 노면색깔유도선 ---------- */
  /** 하이패스는 하늘색, 출구 · 분기점은 분홍 — [밤, 낮] */
  GUIDE: { hp: ['#245f8a', '#3f9fe0'], exit: ['#8a3350', '#ee5c84'] },
  /** 차로 가운데를 따라 까는 색 띠 — 12 m 마다 띠 폭을 꽉 채운 흰 갈매기가 달리는 쪽을 가리킨다. c(v): 차로 가운데 · dir: +v 로 달리면 1.
      ★ 테두리 선이나 글씨를 더하지 않는다 — 실제 유도선처럼 띠와 갈매기만 둔다 */
  hpRibbon(F, c, v0, v1, dir, d, kind) {
    const GR = this.tone(...this.GUIDE[kind || 'hp']), WH = this.tone('#c9ccc6', '#eef0ea'), st = d < 420 ? 3 : 12, w = 0.32, L = 0.42, R = 0.5, gr = Render.grain; Render.grain = !!Render.gpuFog;      // 차선처럼 잔결 · 물기를 입는다 — 끄면 비 오는 날 띠만 형광으로 뜬다
    for (let v = v0; v < v1 - 0.01; v += st) { const u = Math.min(v1, v + st); this.stroke(F, c(v), v, c(u), u, w * 2, GR, d); }
    if (d < 420) for (let v = v0 + 6; v < v1 - 1; v += 12) {
      const P = (e, y) => F.P(c(v + y * dir) + e * w, v + y * dir, 0.034); Render.layer = 2;
      for (const e of [-dir, dir]) { const q = [P(0, R - L), P(e, -R - L), P(e, -R + L), P(0, R + L)]; if (e > 0) q.reverse(); Scene.quad(q[0], q[1], q[2], q[3], Scene.haze(WH, d)); } Render.layer = 0;
    }
    Render.grain = gr;
  },
  /** 본선에서 나가는 분홍 유도선의 길 — t: 갈림 코에서의 거리(감속차로는 음수). 끝 차로에서 감속차로로 옮겨 타고 연결로를 따라 하이패스 띠가 시작하는 곳까지.
      분기점은 두 갈래가 나뉘기 전에 끝난다 — 둘 다 분홍이면 어느 쪽인지 알려 주지 못한다 */
  exitGuide(site) {
    if (site.guide !== undefined) return site.guide; const G = site.G, D = G && G.dirs.find((q) => q.site === site), corr = site.corr, ax = corr.auxAt(site.s - 5), Q = D && (D.offs || [])[0]; if (!Q || !ax || ax.type !== 'decel') return (site.guide = null);
    const T0 = G.T0, n = corr.nLane, a0 = ax.s0 - site.s, u0 = corr.laneU(n - 1), u1 = corr.laneU(n), H = Q.gT, end = Q.gate != null ? Q.gate - H.half - H.taper : Q.tg != null ? Q.tg - this.TOLL.v0 + this.TV + 16 : Math.min(Q.L, D.offs.length > 1 ? this.split(D.offs) - 4 : 180);
    const at = (t) => { if (t < T0) { const p = t < 0 ? this.P(corr, site.s + t, lerp(u0, u1, smoothstep((t - a0) / 70)), 0) : this.P(corr, site.s + t, corr.rampLat(t), corr.rampDz(t)), h = this.road.at(corr.roadS(clamp(site.s + t, 0, corr.L))).hdg + (corr.dir > 0 ? 0 : Math.PI); return [p[0], p[1], p[2], h]; } const q = this.pathAt(Q, t - T0); return [q.x, q.y, q.z, q.hdg]; };
    return (site.guide = { t0: a0 - 60, t1: T0 + end, P: (a, t, z) => { const p = at(t); return [p[0] - Math.sin(p[3]) * a, p[1] + Math.cos(p[3]) * a, p[2] + (z || 0)]; } });
  },
  guideItems(site, out) {
    const g = this.exitGuide(site); if (!g) return; const W = 156, n = Math.max(1, Math.round((g.t1 - g.t0) / W));      // 156 = 12 의 배수 — 조각 이음매에서도 갈매기 간격이 고르다
    for (let i = 0; i < n; i++) { const a = g.t0 + W * i, b = i < n - 1 ? a + W : g.t1, w = b - a; out.push({ key: `gl${site.corr.dir}:${Math.round(site.s)}:${i}`, c: g.P(0, (a + b) / 2, 0), r: w / 2 + 6, far: 1300, lod: [[330, 200], [1e9, 700]], build: (D) => this.hpRibbon(g, () => 0, a, b, 1, D, 'exit') }); }
  },
  /** 하이패스 차로를 덮는 흰 강관 문틀 — 두 줄 보 · 밑에 안테나 · 앞에 차로마다 화살 신호함과 글판. cs: 덮는 차로 · bare: 신호 없이 단속 카메라만 */
  hpArch(K, xa, xb, cs, y, d, back, bare) {
    const e = back ? -1 : 1, z = 6.0, R = 1.1, r = d < 420 ? 0.13 : 0.16, [x0, x1] = xa < xb ? [xa, xb] : [xb, xa], n = d < 420 ? 5 : 2, col = '#e6e9ea', T = (a, b, dy) => this.tube(K, a, b, y + dy, r, col, d), m = (x0 + x1) / 2;
    for (const dy of d < 700 ? [-0.32, 0.32] : [0]) {
      const L = [[x0, 0.2], [x0, z - R]]; for (let i = 1; i <= n; i++) { const a = Math.PI / 2 * i / n; L.push([x0 + R - R * Math.cos(a), z - R + R * Math.sin(a)]); }
      for (let i = n; i >= 0; i--) { const a = Math.PI / 2 * i / n; L.push([x1 - R + R * Math.cos(a), z - R + R * Math.sin(a)]); } L.push([x1, 0.2]);
      for (let i = 0; i + 1 < L.length; i++) T(L[i], L[i + 1], dy);
    }
    if (d < 420) {
      for (const x of [x0, x1]) for (let k = 1; k < 5; k++) K.box(x, y, k * 0.95, 0.08, 0.6, 0.08, col, d);
      for (let x = x0 + 1.4; x < x1 - 1; x += 1.3) K.box(x, y, z - 0.05, 0.07, 0.6, 0.07, col, d);
      for (const c of cs) { K.box(c, y, z - 0.42, 0.5, 0.34, 0.2, '#f4f5f3', d); for (const s of [-0.9, 0.9]) K.box(c + s, y + e * 0.1, z - 0.36, 0.16, 0.4, 0.17, '#c9ced1', d); }
    }
    if (bare) return;
    const f = y - e * this.LAMP.dy;
    if (cs.length < 2) {      // 한 차로 — 전광판은 보 아래에 매달고 화살 신호를 문틀 위에 세운다
      const c = cs[0], w = 3.7, h = w * this.LED.hp[2], zb = z - 0.26 - h; this.lampBox(K, c, f, d, back, this.LAMP.z1); this.ledBoard(K, m, y - e * 0.5, zb, w, 'hp', d, back);
      if (d < 420) { for (const s of [-0.4, 0.4]) K.box(c + s, f + e * 0.3, z, 0.08, 0.34, 0.5, '#8b9298', d); for (const s of [-0.36, 0.36]) K.box(m + s * w, y - e * 0.36, zb + h, 0.1, 0.2, 0.3, '#8b9298', d); }
      return;
    }
    for (const c of cs) this.lampBox(K, c, f, d, back);
    // 꼭대기의 큰 전광판 — 문틀 위에 서고, 뒤로 점검 난간이 선다
    const w = 6.6, zb = z + 0.24; this.ledBoard(K, m, y - e * 0.2, zb, w, 'hp2', d, back);
    if (d < 420) { for (const s of [-0.36, 0.36]) K.box(m + s * w, y - e * 0.02, z, 0.12, 0.2, 0.3, '#8b9298', d); const a = x0 + R + 0.1, b = x1 - R - 0.1; for (const k of [0.5, 0.95]) K.box((a + b) / 2, y + e * 0.36, z + k, b - a, 0.05, 0.05, col, d); for (let i = 0; i <= 4; i++) K.box(lerp(a, b, i / 4), y + e * 0.36, z + 0.1, 0.05, 0.05, 0.87, col, d); }
  },
  /** 문틀형 지붕 — dep: 앞뒤 길이(연결로 · 광장) · arch: 하이패스 흰 문틀이 서는 자리 · z0: 기둥 자리의 앞판 아래 · z1: 칸 가운데의 아래 · top: 위 · zn: 일반 차로 화살 */
  BEAM: { dep: [6, 8.4], arch: [4.7, 6.1], z0: 5.2, z1: 5.84, top: 7.4, zn: 6.02 },
  beamY(dep) { return -dep / 2 - 0.32; },
  /** 검은 바탕 전광판 — kind: 'hp' 초록 "하이패스 전용" · 'nm' 주황 "현금/카드". z 는 아래 끝 */
  LED: { hp: ['하이패스 전용', '#2bf06a', 0.19], hp2: ['하이패스 전용차로', '#62d9f5', 0.17], nm: ['현금/카드', '#ffb02e', 0.27] },
  ledBoard(K, x, y, z, w, kind, d, back) {
    const e = back ? -1 : 1, h = w * this.LED[kind][2]; K.box(x, y + e * 0.14, z - 0.06, w + 0.14, 0.24, h + 0.12, '#1c1f22', d);
    K[back ? 'back' : 'front'](x - w / 2, x + w / 2, y - e * 0.02, z, h, 'tunLed:' + kind, () => this.texLed(kind), d);
  },
  texLed(kind) { const [t, col, k] = this.LED[kind], W = kind === 'nm' ? 900 : 1200, H = Math.round(W * k), { cv, g } = this.tcv(W, H, '#070909'); g.fillStyle = col; this.fit(g, t, W / 2, H * 0.77, H * 0.76, W * 0.93, 800, 'center'); HwyIts.dots(g, W, H, 4, 0.3); return cv; },
  /** 세로 면(y 고정)에 누운 관 하나 — 네 면 */
  tube(K, a, b, y, r, col, d) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l * r, nz = (b[0] - a[0]) / l * r, q = (e0, y0, e1, y1, k) => Scene.quad(K.B(a[0] + nx * e0, y + y0, a[1] + nz * e0), K.B(b[0] + nx * e0, y + y0, b[1] + nz * e0), K.B(b[0] + nx * e1, y + y1, b[1] + nz * e1), K.B(a[0] + nx * e1, y + y1, a[1] + nz * e1), Scene.haze(shade(col, k * this.tone(0.55, 1)), d));
    q(-1, -r, 1, -r, 0.98); q(1, r, -1, r, 0.8); q(1, -r, 1, r, 1.06); q(-1, r, -1, -r, 0.72);
  },
  /* 차로 신호 — ★ 신호함 크기와 화살 그림은 터널 차로제어신호(hwits.js)와 한 벌이다. 켜진 화살은 거기서 프레임마다 얹는다 */
  gateY(st) { return st === 'castle' ? -4.5 : -5.2; },      // 지붕 앞면보다 앞 — 안쪽에 두면 전광판이 처마에 묻힌다
  LAMP: { z: 4.7, dy: 0.52, z1: 6.24 },      // z1: 한 차로 하이패스 — 문틀 위
  lampBox(K, c, y, d, back, z1) {
    const e = back ? -1 : 1, z = z1 || this.LAMP.z, b = HwyIts.B, h = HwyIts.H; K.box(c, y + e * 0.14, z, b, 0.24, b, '#17191b', d); if (d < 420) for (const x of [-0.3, 0.3]) K.box(c + x, y + e * 0.14, z + b, 0.05, 0.05, 0.2, '#6b6e70', d);
  },
  /** 하이패스와 일반 차로가 나뉘는 빗금 구역 — 달리는 쪽을 보는 갈매기와 가운데의 주황 시선유도봉. a · b: 왼쪽 · 오른쪽 가장자리, v0: 섬 쪽 끝 → v1: 먼 끝 · dir: +v 로 달리면 1 */
  laneGore(F, a, b, v0, v1, d, post, dir) {
    const D = dir || 1, e = Math.sign(v1 - v0), n = Math.floor(Math.abs(v1 - v0) / 2.6), WH = '#eceee6';
    for (let k = 0; k < n; k++) {
      const v = v0 + e * (k + 0.5) * 2.6, l = a(v), r = b(v), w = Math.abs(l - r); if (w < 0.7) break; const m = (l + r) / 2, h = Math.min(0.9, w * 0.45), g = 0.16 * Math.sign(l - r);
      this.stroke(F, l - g, v - D * h / 2, m, v + D * h / 2, 0.42, WH, d); this.stroke(F, m, v + D * h / 2, r + g, v - D * h / 2, 0.42, WH, d);
      if (post && w > 1 && d < 420) { const K = this.tollK(F, m, v + e * 1.3); K.box(0, 0, 0, 0.26, 0.26, 0.06, '#2a2a2a', d); K.box(0, 0, 0.06, 0.13, 0.13, 0.8, '#ee5a2b', d); for (const z of [0.42, 0.66]) K.box(0, 0, z, 0.15, 0.15, 0.09, '#f3f1ea', d); }
    }
  },
  /** 차로 안내판 — 파란 바탕에 차로를 그리고 하이패스 차로에만 화살과 갈매기. 달리는 쪽에서 본다 */
  hpMapSign(K, x, y, nh, ng, d, back) {
    const w = 3.0, h = 2.5, z = 2.5, e = back ? -1 : 1; K.box(x, y + e * 0.16, 0, 0.18, 0.18, z + h - 0.2, '#8b9298', d); K.box(x, y + e * 0.05, z, w, 0.06, h, '#7c8287', d);
    K[back ? 'back' : 'front'](x - w / 2, x + w / 2, y - e * 0.02, z, h, `tollm:${nh}:${ng}`, () => this.texHpMap(nh, ng), d);
  },
  texHpMap(nh, ng) {
    const { cv, g } = this.canvas(512, 428, '#1246b0'), n = nh + ng, L = 70, W = 372, lw = W / n, y0 = 118, y1 = 318, X = (k) => L + lw * k; g.fillStyle = g.strokeStyle = SIGN.white;
    this.text(g, '요금소', 256, 88, 66, 800, 'center'); g.lineWidth = 9; g.beginPath(); g.moveTo(L, y0); g.lineTo(L, y1); g.moveTo(L + W, y0); g.lineTo(L + W, y0 + 96); g.lineTo(X(nh) + 8, y1 - 34); g.lineTo(X(nh) + 8, y1); g.stroke();
    g.setLineDash([16, 12]); g.lineWidth = 7; for (let k = 1; k < n; k++) { g.beginPath(); g.moveTo(X(k), y0); g.lineTo(X(k), k < nh ? y1 : y0 + 104); g.stroke(); } g.setLineDash([]);
    for (let k = 0; k < nh; k++) { const x = X(k + 0.5); this.arrow(g, x, 272, 88, 0, 13); g.lineWidth = 12; for (let i = 0; i < 3; i++) { g.beginPath(); g.moveTo(x - 24, y0 + 30 + i * 30); g.lineTo(x, y0 + 8 + i * 30); g.lineTo(x + 24, y0 + 30 + i * 30); g.stroke(); } }
    g.fillStyle = SIGN.white; this.text(g, '하이패스', 36, 398, 70, 800); this.fit(g, 'Hi-pass', 330, 396, 46, 150, 700); return cv;
  },
  /** 섬 하나 — 경계석 · 노랑 검정 충격흡수대 · 난간 · 부스(kind 1) */
  tollIsland(K, c, w, L, d, kind) {
    const { box } = K, near = d < 700; box(c, 0, 0, w, L, 0.24, '#cfcdc5', d);
    for (const e of [-1, 1]) {
      box(c, e * (L / 2 + 0.1), 0, w * 0.86, 1.5, 1.0, '#efbb12', d); if (near) for (const z of [0.2, 0.64]) box(c, e * (L / 2 + 0.12), z, w * 0.88, 1.52, 0.2, '#1c1c1c', d);
      if (near) for (const x of w > 1.4 ? [-w * 0.4, w * 0.4] : [0]) { const y0 = 2.6, y1 = L / 2 - 1; box(c + x, e * (y0 + y1) / 2, 0.92, 0.07, y1 - y0, 0.07, '#f0b41c', d); box(c + x, e * (y0 + y1) / 2, 0.58, 0.05, y1 - y0, 0.05, '#f0b41c', d); for (let y = y0; y <= y1 + 0.1; y += (y1 - y0) / 4) box(c + x, e * y, 0.24, 0.07, 0.07, 0.72, '#f0b41c', d); }
    }
    if (!kind) return;
    box(c, 0, 0.24, Math.min(1.4, w * 0.86), 3.0, 0.95, '#e8732a', d); box(c, 0, 1.19, Math.min(1.36, w * 0.84), 2.96, 1.05, this.tone('#ffe7a6', '#3f5563'), d); box(c, 0, 2.24, Math.min(1.62, w), 3.4, 0.2, '#f1f2ee', d);
    if (near) for (const e of [-1, 1]) for (const y of [-1.46, 0, 1.46]) box(c + e * Math.min(0.69, w * 0.42), y, 1.19, 0.08, 0.1, 1.05, '#f4f4f0', d);
  },
  /** 하이패스 안내 — 제한 속도 원판과 전광판 */
  tollPosts(K, x, y, d, v, back) {
    const { box } = K, e = back ? -1 : 1, f = K[back ? 'back' : 'front'].bind(K), k = v || 30; box(x, y, 0, 0.14, 0.14, 3.5, '#8b9298', d); box(x, y, 1.75, 1.1, 0.06, 1.62, '#8b9298', d);
    f(x - 0.55, x + 0.55, y - e * 0.09, 1.75, 1.1, 'toll' + k, () => this.texLimit(k), d); f(x - 0.55, x + 0.55, y - e * 0.09, 2.86, 0.5, 'tollhp', () => { const { cv, g } = this.tcv(256, 116, '#1a5fc4'); g.fillStyle = '#fff'; this.fit(g, '하이패스', 128, 76, 60, 220, 800, 'center'); return cv; }, d);
  },
  texLimit(v) { const { cv, g } = this.tcv(256, 256, '#f4f5f2'); g.fillStyle = '#d22a22'; g.beginPath(); g.arc(128, 128, 118, 0, TAU); g.fill(); g.fillStyle = '#fbfbf8'; g.beginPath(); g.arc(128, 128, 88, 0, TAU); g.fill(); g.fillStyle = '#141618'; this.text(g, String(v), 128, 168, 118, 800, 'center'); return cv; },
  tcv(w, h, bg) { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, w, h); return { cv, g }; },
  /** 일반 차로 — 지붕 앞에 거는 전광판과 그 밑의 신호 */
  laneBoard(K, c, y, d, back) { const e = back ? -1 : 1; this.lampBox(K, c, y, d, back); this.ledBoard(K, c, y, this.LAMP.z + HwyIts.B + 0.22, 2.9, 'nm', d, back); if (d < 420) for (const s of [-0.9, 0.9]) K.box(c + s, y + e * 0.75, this.LAMP.z + HwyIts.B + 0.5, 0.09, 1.1, 0.09, '#6b6e70', d); },

  /** 밤에는 등이 비추는 만큼만 밝다 — 낮 색 그대로 두면 지붕이 스스로 빛났다 */
  tollK(F, a, v) { const K = this.rigid(F, a, v, 0), n = this.tone(0.55, 1), b = K.box; if (n < 1) K.box = (x, y, k, lx, ly, h, col, d) => b(x, y, k, lx, ly, h, shade(col, n), d); return K; },

  /* ---------- 이름판 ---------- */
  /** 지붕 위 이름판 — 갈래마다 꼴이 다르다. 양쪽에서 읽힌다. top: 아래 끝 — ★ 문틀 꼭대기 전광판(위 끝 7.4) 뒤에 숨지 않을 만큼 높아야 한다 */
  nameBoard(K, st, xc, site, w, d, z) {
    const bm = st === 'beam', top = z || { beam: 9.5, boat: 9.6, ridge: 9.5, curl: 9.5, pipe: 9.3, castle: 8.35 }[st], round = { beam: 1, boat: 0.5, ridge: 0.5, curl: 0.16, pipe: 1, castle: 0 }[st], h = bm ? w * 0.215 : st === 'pipe' ? w * 0.26 : st === 'castle' ? 1.35 : w * 0.17, n = round ? 16 : 1, T = (i) => !round ? i / n : round === 1 ? (1 - Math.cos(Math.PI * i / n)) / 2 : i < 6 ? (1 - Math.cos(Math.PI / 2 * i / 6)) * round * h / w : i > n - 6 ? 1 - (1 - Math.cos(Math.PI / 2 * (n - i) / 6)) * round * h / w : lerp(round * h / w, 1 - round * h / w, (i - 6) / (n - 12)), key = `tolln:${st}:${site.name}`, mk = () => this.texGateName(site, st), y = bm ? 0.13 : st !== 'castle' ? 0.5 : w > 12 ? 6.4 : 4.2;
    if (bm) for (const x of [-0.36, -0.12, 0.12, 0.36]) K.box(xc + x * w, 0, this.BEAM.top - 0.1, 0.24, 0.22, top - this.BEAM.top + h * 0.4, '#f1f3f1', d);
    else if (st !== 'castle') for (const x of [-w * 0.32, w * 0.32]) K.box(xc + x, 0, 5.8, 0.24, 0.24, top - 5.6, '#8b9298', d);
    // 모서리를 둥글린 판 — 세로로 썰어 높이를 준다
    const hh = (t) => { if (!round) return 1; const u = Math.abs(t * 2 - 1); if (round === 1) return Math.sqrt(Math.max(0, 1 - u * u)); const r = round * h / w * 2, e = Math.max(0, u - (1 - r)) / r; return 1 - round * 2 * (1 - Math.sqrt(Math.max(0, 1 - e * e))); };
    for (const e of [-1, 1]) for (let i = 0; i < n; i++) {
      const t0 = T(i), t1 = T(i + 1), X = (t) => xc + (0.5 - t) * w * -e, A = hh(t0) * h / 2, B = hh(t1) * h / 2, c = top + h / 2, P = (t, q) => K.B(X(t), e * y, c + q);
      Render.texQuad(key, mk, [P(t0, -A), P(t1, -B), P(t1, B), P(t0, A)], this.bright, [[t0, 0.5 + A / h], [t1, 0.5 + B / h], [t1, 0.5 - B / h], [t0, 0.5 - A / h]]);
      if (d < 700 && e > 0) for (const s of [-1, 1]) Scene.quad(K.B(X(t0), -y, c + s * A), K.B(X(t1), -y, c + s * B), K.B(X(t1), y, c + s * B), K.B(X(t0), y, c + s * A), Scene.haze('#7c8287', d));
    }
  },
  texGateName(site, st) {
    const [bg, fg] = { beam: ['#1d3f8c', '#fff'], boat: ['#f4f5f2', '#1c2c50'], ridge: ['#1553a6', '#fff'], curl: [SIGN.green, '#fff'], pipe: ['#1746a0', '#fff'], castle: ['#3a3835', '#dfe3e6'] }[st], H = st === 'beam' ? 220 : st === 'pipe' ? 266 : 174, { cv, g } = this.tcv(1024, H, bg), nm = site.inf.base, en = this.roman(nm);
    if (st === 'beam') { g.strokeStyle = '#8ec6ec'; g.lineWidth = 13; g.beginPath(); g.ellipse(512, H / 2, 503, H / 2 - 8, 0, 0, TAU); g.stroke(); }
    g.fillStyle = fg; if (st === 'pipe') { this.fit(g, nm, 512, 142, 118, 560, 800, 'center'); this.fit(g, en, 512, 206, 52, 420, 700, 'center'); } else { const F = (s, px, w) => { g.font = `${w} ${px}px ${SIGN.font}`; return g.measureText(s).width; }, a = F(nm, 116, 800), b = F(en, 74, 700), k = Math.min(1, (st === 'beam' ? 770 : 860) / (a + b + 44)), y = H / 2, x = 512 - (a + b + 44) * k / 2; this.text(g, nm, x, y + 41 * k, 116 * k, 800); this.text(g, en, x + (a + 44) * k, y + 38 * k, 74 * k, 700); }
    return cv;
  },

  /* ---------- 지붕 ---------- */
  /** [x0, x1] 를 덮는 지붕. cols: 기둥이 서는 섬의 x · dep: 앞뒤 길이 */
  canopy(K, st, x0, x1, dep, cols, d) {
    // 천장 등 — 밤에는 차로 위 등과 바닥에 떨어진 빛
    if (this.sc.timeOfDay !== 'day' && Render.rec) for (let i = 0, c = cols.slice().sort((a, b) => a - b); i + 1 < c.length; i++) {
      const m = (c[i] + c[i + 1]) / 2, hw = 2.6, p = (x, y, z) => K.B(x, y, z); for (const y of [-dep * 0.28, dep * 0.28]) Render.rec.lamps.push([...p(m, y, 5.8), 300, 1.2, 26, '#fff3d6', 0.55]);
      Render.rec.pools.push([p(m - hw, -dep * 0.9, 0.05), p(m + hw, -dep * 0.9, 0.05), p(m + hw, dep * 0.9, 0.05), p(m - hw, dep * 0.9, 0.05), '#fff0cc', 0.5, 2]);
    }
    const { B, box } = K, w = x1 - x0, near = d < 700, y0 = -dep / 2, y1 = dep / 2, sh = (c, k) => Scene.haze(shade(c, k), d), night = this.sc.timeOfDay === 'night', q = (a, b, c, e, col, k) => {
      if (night) { const nz = Math.abs((b[0] - a[0]) * (e[1] - a[1]) - (b[1] - a[1]) * (e[0] - a[0])), l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * Math.hypot(e[0] - a[0], e[1] - a[1], e[2] - a[2]) || 1; k *= nz / l < 0.5 ? 0.5 : (a[2] + c[2]) / 2 < 6.05 ? 0.72 : 0.24; }
      Scene.quad(B(...a), B(...b), B(...c), B(...e), sh(col, k)); };
    const legs = (r, z, col, y) => { for (const c of cols) for (const e of y || [-dep * 0.3, dep * 0.3]) box(c, e, 0.2, r, r, z - 0.2, col, d); };
    /** 앞뒤로 같은 단면 — 위 zt(t) · 아래 zb(t), 앞면은 띠 [비율, 색] */
    const sweep = (n, zb, zt, bands, yf, top, under) => { const S = n.length ? n : Array.from({ length: n + 1 }, (_, i) => i / n); for (let i = 0; i + 1 < S.length; i++) {
      const a = S[i], b = S[i + 1], X = (t) => x0 + w * t, Y = (t, e) => e * dep / 2 * (yf ? yf(t) : 1);
      for (const e of [-1, 1]) { let p = [0, 0]; for (const [f, col] of bands) { const r = typeof f === 'function' ? [f(a), f(b)] : [f, f], z = (t, k) => lerp(zb(t), zt(t), k); q([X(a), Y(a, e), z(a, p[0])], [X(b), Y(b, e), z(b, p[1])], [X(b), Y(b, e), z(b, r[1])], [X(a), Y(a, e), z(a, r[0])], col, e < 0 ? 1 : 0.92); p = r; } }
      q([X(a), Y(a, -1), zt(a)], [X(b), Y(b, -1), zt(b)], [X(b), Y(b, 1), zt(b)], [X(a), Y(a, 1), zt(a)], top || '#e6e8e6', 1.02); q([X(a), Y(a, -1), zb(a)], [X(b), Y(b, -1), zb(b)], [X(b), Y(b, 1), zb(b)], [X(a), Y(a, 1), zb(a)], under || '#cfd3d4', 0.86);
    }
      for (const t of [0, 1]) q([x0 + w * t, y0 * (yf ? yf(t) : 1), zb(t)], [x0 + w * t, y1 * (yf ? yf(t) : 1), zb(t)], [x0 + w * t, y1 * (yf ? yf(t) : 1), zt(t)], [x0 + w * t, y0 * (yf ? yf(t) : 1), zt(t)], bands[0][1], 0.9); };
    if (st === 'beam') {      // 문틀형 — 하늘색 앞판의 아랫선이 기둥마다 내려와 완만한 홍예를 잇고, 위아래로 흰 테를 둘렀다
      const Z = this.BEAM, C = cols.slice().sort((a, b) => a - b), k = near ? 6 : 3, X = [x0]; for (let i = 0; i + 1 < C.length; i++) for (let j = 0; j < k; j++) X.push(lerp(C[i], C[i + 1], (1 - Math.cos(Math.PI * j / k)) / 2)); X.push(C[C.length - 1], x1);
      const zb = (t) => { const x = x0 + w * t; for (let i = 0; i + 1 < C.length; i++) if (x >= C[i] && x <= C[i + 1]) { const u = (x - C[i]) / (C[i + 1] - C[i]); return lerp(Z.z0, Z.z1, Math.sqrt(Math.max(0, 4 * u * (1 - u)))); } return Z.z0 + 0.26 * Math.min(1, Math.min(Math.abs(x - C[0]), Math.abs(x - C[C.length - 1]))); };
      for (const c of C) for (const e of [-1, 1]) { box(c, e * (dep / 2 - 0.36), 0.2, 0.5, 0.5, Z.z0 + 0.1, '#f1f3f1', d); if (near) box(c, e * (dep / 2 - 0.36), 0.2, 0.62, 0.62, 0.9, '#dfe2e0', d); }
      sweep(X.map((x) => (x - x0) / w), zb, () => Z.top, [[(t) => 0.13 / (Z.top - zb(t)), '#f6f8f7'], [(t) => 1 - 0.24 / (Z.top - zb(t)), dep > 7 ? '#5fa6d3' : '#84c3da'], [1, '#f8faf9']], null, '#e3e7e7', '#eef1f0');
    } else if (st === 'boat') {      // 배 모양 — 가운데가 두껍고 양 끝이 들린다. 붉은 줄과 푸른 줄이 태극처럼 엇갈려 흐른다
      const s = (t) => Math.sin(Math.PI * t), wv = (t) => 0.5 + 0.16 * Math.sin((t - 0.5) * TAU * 0.9), zb = (t) => 5.95 + 0.55 * (1 - s(t)) ** 1.5, zt = (t) => zb(t) + 0.42 + (w > 20 ? 2.5 : 1.55) * s(t) ** 0.9;
      legs(0.42, 6.2, '#9ba1a6'); sweep(near ? 18 : 8, zb, zt, [[(t) => wv(t) - 0.12, '#f3f4f1'], [(t) => wv(t), '#2459b8'], [(t) => wv(t) + 0.06, '#f3f4f1'], [(t) => wv(t) + 0.18, '#d23a30'], [1, '#f7f8f5']], (t) => 0.72 + 0.28 * s(t));
    } else if (st === 'ridge') {      // 접힌 능선 — 하얀 판을 산줄기처럼 접었다. 접힌 면마다 빛이 다르다
      const n = Math.max(6, Math.round(w / 2.1)), hz = (i, e) => 6.35 + (i % 2 ? 0.5 + 1.35 * ihash(i * 37 + (e > 0 ? 5 : 1)) * (0.55 + 0.45 * Math.sin(Math.PI * i / n)) : 0.1); legs(0.3, 6.0, '#f1f2ee');
      for (let i = 0; i < n; i++) { const a = x0 + w * i / n, b = x0 + w * (i + 1) / n, up = i % 2 ? 0.86 : 1.03; for (const e of [-1, 1]) q([a, e * dep / 2, 5.9], [b, e * dep / 2, 5.9], [b, e * dep / 2, hz(i + 1, e)], [a, e * dep / 2, hz(i, e)], '#f4f5f3', e < 0 ? (i % 2 ? 0.93 : 1) : 0.9); q([a, y0, hz(i, -1)], [b, y0, hz(i + 1, -1)], [b, y1, hz(i + 1, 1)], [a, y1, hz(i, 1)], '#eef0ef', up); q([a, y0, 5.9], [b, y0, 5.9], [b, y1, 5.9], [a, y1, 5.9], '#cdd2d4', i % 2 ? 0.8 : 0.9); if (near && i % 2) for (const f of [0.35, 0.65]) q([lerp(a, b, f) - 0.05, y0 - 0.02, 5.92], [lerp(a, b, f) + 0.05, y0 - 0.02, 5.92], [b, y0 - 0.02, hz(i + 1, -1) * 0.96], [b - 0.1, y0 - 0.02, hz(i + 1, -1) * 0.96], '#b9c0c4', 1); }
      for (const e of [x0, x1]) q([e, y0, 5.9], [e, y1, 5.9], [e, y1, 6.45], [e, y0, 6.45], '#e6e8e7', 0.9);
    } else if (st === 'curl') {      // 앞이 둥글게 말려 올라간 하늘빛 지붕
      const C = near ? 7 : 4, pr = []; for (let k = 0; k <= C; k++) { const a = Math.PI * 0.62 * k / C; pr.push([y0 + 1.5 - 1.5 * Math.cos(a - 0.35), 6.35 + 0.95 * Math.sin(a - 0.35) + 0.2]); } pr.push([y1, 6.5]); legs(0.36, 6.1, '#dfe3e6');
      for (let i = 0; i + 1 < pr.length; i++) { const [a, z] = pr[i], [b, y] = pr[i + 1]; q([x0, a, z], [x1, a, z], [x1, b, y], [x0, b, y], '#9cc9e4', [0.78, 0.9, 1.02, 1.1, 1.12, 1.1, 1.06, 1][Math.min(7, Math.round(i * 7 / C))]); for (const x of [x0, x1]) q([x, a, 6.0], [x, b, 6.0], [x, b, y], [x, a, z], '#e9eef0', 0.92); }
      q([x0, y0 + 0.1, 6.0], [x1, y0 + 0.1, 6.0], [x1, y1, 6.0], [x0, y1, 6.0], '#d3dade', 0.86); q([x0, y1, 6.0], [x1, y1, 6.0], [x1, y1, 6.5], [x0, y1, 6.5], '#e9eef0', 0.9); q([x0, y0 + 0.1, 6.0], [x1, y0 + 0.1, 6.0], [x1, pr[0][0], pr[0][1]], [x0, pr[0][0], pr[0][1]], '#f3f6f7', 1);
      if (near) for (let k = 1; k < w / 3; k++) for (let i = 0; i + 2 < pr.length; i++) { const x = x0 + k * 3, [a, z] = pr[i], [b, y] = pr[i + 1]; q([x - 0.04, a, z + 0.02], [x + 0.04, a, z + 0.02], [x + 0.04, b, y + 0.02], [x - 0.04, b, y + 0.02], '#6fa3c4', 1); }
    } else if (st === 'pipe') {      // 휜 강관 문틀 — 양 끝에서 둥글게 넘어가고, 그 아래 골판 지붕이 매달린다
      box((x0 + x1) / 2, 0, 6.0, w, dep, 0.22, '#eef0ee', d); if (near) for (let x = x0 + 0.5; x < x1; x += 1.1) box(x, 0, 6.22, 0.42, dep, 0.12, '#dfe3e2', d); for (const e of [-1, 1]) box((x0 + x1) / 2, e * dep / 2, 5.92, w, 0.2, 0.42, '#f6f7f5', d);
      const n = near ? 14 : 8, R = 1.6, r = 0.26, a0 = x0 - 0.5, a1 = x1 + 0.5, P = [[a0, 0], [a0, 7.0 - R]]; for (let k = 1; k <= n; k++) { const t = k / n; if (t <= 0.3) { const a = t / 0.3 * Math.PI / 2; P.push([a0 + R - R * Math.cos(a), 7.0 - R + R * Math.sin(a)]); } else if (t >= 0.7) { const a = (1 - t) / 0.3 * Math.PI / 2; P.push([a1 - R + R * Math.cos(a), 7.0 - R + R * Math.sin(a)]); } } P.push([a1, 0]);
      for (const y of [-dep * 0.36, dep * 0.36]) { for (let i = 0; i + 1 < P.length; i++) { const [a, z] = P[i], [b, k] = P[i + 1], l = Math.hypot(b - a, k - z) || 1, nx = -(k - z) / l * r, nk = (b - a) / l * r; for (const [e, c] of [[-1, 1], [1, 0.8]]) q([a - nx, y + e * r, z - nk], [b - nx, y + e * r, k - nk], [b + nx, y + e * r, k + nk], [a + nx, y + e * r, z + nk], '#a9b1b7', c); for (const [e, c] of [[1, 1.12], [-1, 0.7]]) q([a + e * nx, y - r, z + e * nk], [b + e * nx, y - r, k + e * nk], [b + e * nx, y + r, k + e * nk], [a + e * nx, y + r, z + e * nk], '#a9b1b7', c); } for (const c of cols) box(c, y, 0.2, 0.28, 0.28, 5.8, '#a9b1b7', d); }
    } else {      // 성문 — 돌로 쌓은 낮은 홍예와 성가퀴, 위에 기와 누각
      const zb = 5.9, zt = 7.6, sk = 'tollstone', mk = () => this.texStone(); for (const c of cols) for (const e of [-dep * 0.3, dep * 0.3]) box(c, e, 0.2, 0.9, 1.1, zb - 0.1, '#a8a294', d);
      box((x0 + x1) / 2, 0, zb, w, dep, zt - zb, '#a49e90', d); const m = Math.max(1, Math.round(w / 7)); for (let i = 0; i < m; i++) for (const e of [-1, 1]) { const a = x0 + w * i / m, b = x0 + w * (i + 1) / m; K[e < 0 ? 'front' : 'back'](a, b, e * (dep / 2 + 0.03), zb, zt - zb, sk, mk, d); }
      if (near) { for (let k = 0, n = Math.round(w / 1.5); k < n; k++) for (const e of [-1, 1]) box(x0 + (k + 0.5) * w / n, e * (dep / 2 - 0.25), zt, w / n * 0.7, 0.5, 0.65, '#b3ad9f', d); }
      const xc = (x0 + x1) / 2, pw = Math.min(11, w * 0.5), pd = dep * 0.5, z1 = zt + 2.5; for (let i = 0; i <= 3; i++) for (const e of [-1, 1]) box(xc - pw / 2 + pw * i / 3, e * pd / 2, zt, 0.32, 0.32, 2.5, '#9c3b2c', d); box(xc, 0, zt, pw - 0.7, pd - 0.7, 2.3, '#7d5a44', d); box(xc, 0, z1 - 0.45, pw + 0.5, pd + 0.5, 0.45, '#2f7a62', d);
      // 팔작지붕 — 처마 끝이 들린다
      const ex = pw / 2 + 1.5, ey = pd / 2 + 1.5, rz = z1 + 2.3, rx = pw * 0.36, n = near ? 6 : 2, el = (u) => z1 - 0.1 + 0.55 * Math.abs(u) ** 3; for (let i = 0; i < n; i++) { const a = i / n * 2 - 1, b = (i + 1) / n * 2 - 1; for (const e of [-1, 1]) { q([xc + a * ex, e * ey, el(a)], [xc + b * ex, e * ey, el(b)], [xc + b * rx, 0, rz], [xc + a * rx, 0, rz], '#454a4e', e < 0 ? 1.08 : 0.86); q([xc + e * ex, a * ey, el(a)], [xc + e * ex, b * ey, el(b)], [xc + e * rx, 0, rz], [xc + e * rx, 0, rz], '#454a4e', 0.95); q([xc + a * ex, e * ey, el(a)], [xc + b * ex, e * ey, el(b)], [xc + b * (ex - 1.6), e * (ey - 1.6), z1], [xc + a * (ex - 1.6), e * (ey - 1.6), z1], '#2f7a62', 0.8); } } box(xc, 0, rz - 0.1, rx * 2 + 0.6, 0.4, 0.4, '#33373a', d);
    }
  },
  texStone() { const { cv, g } = this.tcv(1024, 248, '#8d877a'); for (let r = 0; r < 4; r++) for (let k = -1; k < 11; k++) { const h = ihash(((k + 11) % 11) * 31 + r * 7), x = (k + (r % 2) * 0.5) * 93.1; g.fillStyle = shade('#b0a999', 0.84 + h * 0.26); g.fillRect(x + 2, r * 62 + 2, 89, 58); } return cv; },
});
