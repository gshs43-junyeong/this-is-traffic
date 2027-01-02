/* =============================================================================
   hwyic.js — 나들목 · 분기점의 형식 (hwyfx.js 의 HwyFx 에 붙는다)

     나들목   트럼펫 · 마름모 · 클로버 · 반클로버      분기점   클로버 · 트럼펫 · 직결
   모든 형식이 같은 얼개를 쓴다. 가운데에서 다른 길 하나가 본선을 넘고(직각), 방향마다 진출로가 450 m 앞에서 갈라지고
   진입로가 450 m 뒤에서 합쳐진다. 그 사이를 잇는 연결로만 형식마다 다르다.
     G.links   차가 달리는 길 (본선 램프 T0 자리 → 건너는 길 먼 곳)      G.strips   그리는 노면 (겹치는 데는 한 번만)
   모의 램프 차(traffic.js)는 rampT 를 이 길 위의 거리로 읽어 그대로 달린다(rampPose).

   좌표: t = 본선 오른쪽, w = 본선 진행(가운데 = 0). 방향마다의 국소 (x, y) = 방향 부호 × (t, w) — 달리는 사람의 오른쪽 · 앞.
   ★ 우측통행이라 건너는 길에서 x 로 가는 차도는 y < 0, −x 로 가는 차도는 y > 0 이다.
   ★ 진입 연결로는 진출 연결로를 y 로 뒤집어 거꾸로 달린 것과 같다. 모양은 진출 쪽 하나만 적는다(link 의 on).
   ========================================================================== */
'use strict';

Object.assign(HwyFx, {
  FORM: { trumpet: '트럼펫형', diamond: '마름모형', clover: '클로버형', parclo: '반클로버형', direct: '직결형' },
  /* 건너는 길 — L1: 가운데에서 첫 차로까지, LW 차로, SHO 갓길, lim: 종단 경사, v: 배경 차 속도 */
  XT: { hwy: { L1: 1.6, LW: 3.6, SHO: 2.8, bar: 1, lim: 0.04, LEN: 4000, RUN: 1350, v: [27.5, 24] }, nat: { L1: 0.5, LW: 3.5, SHO: 1.6, bar: 0, lim: 0.05, LEN: 1100, RUN: 520, v: [19, 17] }, acc: { L1: 0.5, LW: 3.3, SHO: 1.8, bar: 0, med: 1, lim: 0.045, LEN: 1100, RUN: 520 } },
  TV: 60,                                          // 요금소 틀에서 접속로 그림이 시작하는 자리

  /* ---------- 고르기 ---------- */
  /** 그 이름의 나들목 · 분기점이 무슨 형식인가 */
  formName(name) { const s = (this.sites || []).find((q) => q.name === name && q.form); return s ? this.FORM[s.form] : ''; },
  jctBuildAll() {
    const rd = this.road, by = new Map(); this.jx = [];
    for (const site of this.sites) if (site.inf.type !== 'rest') { if (!by.has(site.name)) by.set(site.name, []); by.get(site.name).push(site); }
    const list = [...by.values()].map((q) => [q[0].corr.roadS(q[0].s + ON_GORE / 2), q]).sort((a, b) => a[0] - b[0]), form = this.pickForms(list);
    const style = this.styleBag(rd.seed);
    for (const [key, sites] of list) {
      const G = this.icGroup(key, sites[0].inf.type, form.get(key), sites);
      for (const s of sites) { s.G = G; s.form = G.form; } G.tstyle = style();
      this.jx.push(G);
    }
  },

  /* ---------- 틀 ---------- */
  /** (t, w) → 세계 [x, y]. 건너는 길을 따르는 곧은 좌표 */
  W(G, t, w) { return [G.cx + G.nx * t + G.fx * w, G.cy + G.ny * t + G.fy * w]; },
  TW(G, x, y) { const dx = x - G.cx, dy = y - G.cy; return [dx * G.nx + dy * G.ny, dx * G.fx + dy * G.fy]; },
  /** 연결로의 좌표 — 건너는 길 곁에서는 W, 멀어지면 본선을 따라 휜다. 곧은 좌표만 쓰면 휘어 가는 본선이 연결로 밑으로 파고든다 */
  M(G, t, w) {
    const a = this.W(G, t, w), k = smoothstep((Math.abs(w) - 24) / 45); if (k <= 0 || G.far && Math.abs(t) > G.far) return a;
    const g = this.road.at(G.key + w), b = [g.x + Math.sin(g.hdg) * t, g.y - Math.cos(g.hdg) * t]; return [lerp(a[0], b[0], k), lerp(a[1], b[1], k)];
  },
  zX(G, t) { const f = clamp((t - G.ts0) / 10, 0, G.zs.length - 1.001), i = Math.floor(f); return G.zs[i] + (G.zs[i + 1] - G.zs[i]) * (f - i); },
  /** 건너는 길 한쪽의 차로 수 · 차로 끝 · 포장 끝. 분기점의 늘어나는 차로는 80 m 에 걸쳐 벌어진다 */
  xN(G, t) { const a = G.sd * t - G.xm; return G.n0 + (G.xt ? smoothstep(a / G.xt) : a > 0 ? 1 : 0); },
  xL(G, k) { return G.X.L1 + G.X.LW * (k + 0.5); },
  xE(G, t) { return G.X.L1 + G.X.LW * this.xN(G, t) + G.X.SHO; },
  /** 부가차로(가속 · 감속)가 벌어진 만큼 0 ~ 1. side: 가로 자리의 부호 */
  xA(G, t, side) { let k = 0; for (const a of G.ax) if (a.side === side) { const x = a.dir * t; k = Math.max(k, Math.min(smoothstep((x - a.x0) / a.w0), 1 - smoothstep((x - a.x1) / a.w1))); } return k; },
  /** 부가차로까지 넣은 포장 끝 */
  xW(G, t, side) { return this.xE(G, t) + G.X.LW * this.xA(G, t, side); },

  icGroup(key, kind, form, sites, probe) {
    const rd = this.road, g = rd.at(key), three = form === 'trumpet' || form === 'direct', toll = kind === 'ic' && three;
    const X = this.XT[kind === 'jct' ? 'hwy' : toll ? 'acc' : 'nat'];
    const G = { key, kind, form, three, toll, X, sites, cx: g.x, cy: g.y, fx: Math.cos(g.hdg), fy: Math.sin(g.hdg), nx: Math.sin(g.hdg), ny: -Math.cos(g.hdg), hdg: g.hdg, z0: g.z, links: [], strips: [], sd: 1, xm: 1e9, ax: [], gaps: [], cars: [], far: 420 };
    G.n0 = form === 'clover' ? 3 : three ? 1 : 2;
    const D = G.dirs = sites.map((site) => { const corr = site.corr, S = site.s + ON_GORE / 2; return { site, corr, sg: corr.dir, S, G,
      cd: (y) => rd.at(corr.roadS(S + y)).med + corr.rampLat(ON_GORE / 2 - Math.abs(y)),
      zc: (y) => { const T = ON_GORE / 2 - Math.abs(y); return this.P(corr, S + y, corr.rampLat(T), corr.rampDz(T))[2]; } }; });
    const c0 = Math.max(...D.map((d) => d.cd(0)));
    G.BR = c0 + (form === 'diamond' ? 30 : 17);
    /* 세 갈래의 다른 길이 놓일 쪽 — 요금소 · 접속로 자리의 땅이 본선 높이에 가까운 쪽 */
    if (three) {
      const T0 = rd._terr0 || rd.terrain.bind(rd), bad = (sd) => { let s = 0; for (let x = 160; x <= 620; x += 40) for (const w of [-60, 0, 60]) { const p = this.W(G, sd * x, w), z = Math.max(T0(p[0], p[1]), rd.waterZ); s += Math.abs(z - g.z - 2); for (let i = 0; i < rd.n; i += 20) if (Math.abs(rd.X[i] - p[0]) < 70 && Math.abs(rd.Y[i] - p[1]) < 70) s += 400; } return s; };
      G.sd = this.sdOf && this.sdOf.has(key) ? this.sdOf.get(key).sd : D.length < 2 ? D[0].sg : bad(1) <= bad(-1) ? 1 : -1;
      if (probe) return this.rough(G);
    }
    G.R = kind === 'jct' ? 60 : form === 'clover' ? 48 : 54; G.c0 = c0;
    this.icProfile(G);
    this[form + 'Form'](G);
    if (kind === 'ic' && !toll) this.icGates(G);
    this.icTaper(G); this.icFlags(G); this.icGore(G); this.gateFlags(G);
    if (!three) G.cars = this.crossCars(G);
    return G;
  },
  ROUGH: 14,
  /** 형식 고르기 — 나들목은 다섯에 넷이 트럼펫형, 분기점은 절반쯤이 클로버형이고 나머지가 트럼펫형(드물게 직결형)이다. 광장 터가 험한 자리가 그 몫을 먼저 가져간다. 노선(씨앗)이 같으면 늘 같다 */
  pickForms(list) {
    const rng = new RNG(this.road.seed * 6151 + 29), out = new Map();
    for (const [kind, n, all] of [['ic', 0.2, ['diamond', 'clover', 'parclo']], ['jct', 0.7, ['clover', 'clover', 'clover', 'clover', 'direct']]]) {
      const L = list.filter((q) => q[1][0].inf.type === kind).map(([key, sites]) => ({ key, r: kind === 'ic' ? this.icGroup(key, kind, 'trumpet', sites, true) : 0, u: rng.next() })), bad = (q) => (q.r > this.ROUGH ? 1 : 0);
      const m = Math.max(L.filter(bad).length, Math.floor(L.length * n + rng.next())); let K = [];
      L.sort((a, b) => bad(b) - bad(a) || a.u - b.u).forEach((q, i) => {
        // ★ 두 번째로 놓을 때는 처음 정한 형식 그대로 — 그 사이 도시가 땅을 골라, 다시 재면 답이 달라진다
        const was = this.sdOf && this.sdOf.get(q.key); if (!K.length) K = all.slice();
        out.set(q.key, was ? was.form : (this.formOf && this.formOf(kind)) || (i < m ? K.splice(Math.floor(rng.next() * K.length), 1)[0] : 'trumpet'));
      });
    }
    return out;
  },
  /** 요금소 광장 터가 얼마나 험한가 [m] — 터 높이와 땅의 평균 차이. 물이면 깊이만큼 더한다 */
  rough(G) {
    const rd = this.road, T0 = rd._terr0 || rd.terrain.bind(rd), L = []; let s = 0;
    for (let x = 200; x <= 600; x += 25) for (const w of [-50, 0, 50]) { const p = this.W(G, G.sd * x, w), z = T0(p[0], p[1]); L.push(z); s += Math.max(z, rd.waterZ + 1); }
    const m = clamp(s / L.length, G.z0 - 8, G.z0 + 24); let e = 0; for (const z of L) e += Math.abs(z - m) + (z < rd.waterZ ? 12 : 0); return e / L.length;
  },
  /** 건너는 길의 종단 — 본선 위에서는 평평하고, 밖으로는 지형을 따르되 경사 lim 을 넘지 않는다.
      ★ 지형을 그대로 따르게 두면 먼 언덕을 수십 도로 오르내렸다. 높은 땅은 파서 맞춘다(levelPads) */
  icProfile(G) {
    const rd = this.road, X = G.X, T0 = rd._terr0 || rd.terrain.bind(rd), ds = 10, N = Math.round((X.LEN + 60) / ds), n = 2 * N + 1, gr = [];
    G.ts0 = -N * ds;
    for (let i = 0; i < n; i++) { let m = -1e9; for (const w of [-15, 0, 15]) { const p = this.W(G, G.ts0 + i * ds, w); m = Math.max(m, T0(p[0], p[1]), rd.waterZ); } gr.push(m); }
    const tgt = gr.map((_, i) => { let s = 0; for (let j = -8; j <= 8; j++) s += gr[clamp(i + j, 0, n - 1)]; return s / 17 + 1.2; });
    // ★ 본선 위 8.5 m 와 본선 깎기 비탈 위 땅 가운데 높은 쪽 — 깎기 구간에서 본선만 보고 잡으면 건너는 길이 비탈에 묻힌다
    let top = -1e9; for (let i = 0; i < n; i++) { const t = Math.abs(G.ts0 + i * ds); if (t > 40 && t < 110) top = Math.max(top, gr[i]); }
    const zc = G.zc = clamp(top + 0.8, G.z0 + 8.6, G.z0 + 10), z = new Float32Array(n), lim = X.lim * ds;
    // 평평한 구간 [왼, 오른] — 세 갈래는 연결로가 넘어가는 쪽까지, 직결은 두 연결로가 만나는 자리까지
    const ext = G.form === 'direct' ? 310 : G.BR, fl = G.three ? (G.sd > 0 ? [-260, ext] : [-ext, 260]) : [-ext, ext], flat = (i) => { const t = G.ts0 + i * ds; return t >= fl[0] - 1 && t <= fl[1] + 1; };
    G.fl = fl; let a = 0; while (!flat(a)) a++; let b = n - 1; while (!flat(b)) b--;
    for (let i = a; i <= b; i++) z[i] = zc;
    const lm = (i) => (Math.abs(G.ts0 + i * ds) < 340 ? Math.min(lim, ds * 0.02) : lim);      // 연결로가 붙는 데까지는 완만하게 — 여기서 치솟으면 연결로가 따라 가팔라진다
    for (let i = b + 1; i < n; i++) z[i] = clamp(tgt[i], z[i - 1] - lm(i), z[i - 1] + lm(i));
    for (let i = a - 1; i >= 0; i--) z[i] = clamp(tgt[i], z[i + 1] - lm(i), z[i + 1] + lm(i));
    if (G.toll) {      // 요금소 터는 평평하다 — 닿을 수 있는 높이 안에서 땅에 맞춘다
      G.xO = 235; const x1 = G.xO + this.TV - 25; let s = 0, k = 0; for (let x = G.xO + 60; x <= G.xO + 350; x += 20) for (const w of [-40, 0, 40]) { const p = this.W(G, G.sd * x, w); s += Math.max(T0(p[0], p[1]), rd.waterZ + 1); k++; }
      G.zp = clamp(s / k + 0.6, zc - X.lim * 0.8 * (x1 - ext), zc + X.lim * 0.8 * (x1 - ext));
      for (let i = 0; i < n; i++) { const x = G.sd * (G.ts0 + i * ds); if (x > ext) z[i] = lerp(zc, G.zp, smoothstep((x - ext) / (x1 - ext)) * 0.35 + clamp((x - ext) / (x1 - ext), 0, 1) * 0.65); }
    }
    for (let q = 0; q < 3; q++) { const y = z.slice(); for (let i = 2; i < n - 2; i++) if (!flat(i)) y[i] = (z[i - 2] + z[i - 1] + z[i] + z[i + 1] + z[i + 2]) / 5; z.set(y); }
    for (let i = 0; i < n; i++) z[i] = Math.max(z[i], rd.waterZ + 1.6);
    G.zs = z; G.t0 = -X.LEN; G.t1 = X.LEN;
    // 휘어 돌아온 본선과 다시 만나기 전에 멈춘다
    for (const sg of [1, -1]) for (let t = 600; t < X.LEN; t += 50) {
      const p = this.W(G, sg * t, 0); let hit = false; for (let i = 0; i < rd.n && !hit; i += 20) if (Math.abs(rd.X[i] - p[0]) < 220 && Math.abs(rd.Y[i] - p[1]) < 220) hit = true;
      if (hit) { if (sg > 0) G.t1 = Math.max(600, t - 60); else G.t0 = -Math.max(600, t - 60); break; }
    }
  },

  /* ---------- 길 만들기 ---------- */
  /** 꺾은 점들 → 모서리를 원호로 둥글린 4 m 간격 점. P: [x, y, 반지름] */
  fillet(P) {
    const out = [], seg = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(l / 4)); for (let k = out.length ? 1 : 0; k <= n; k++) out.push([lerp(a[0], b[0], k / n), lerp(a[1], b[1], k / n)]); };
    let at = P[0];
    for (let i = 1; i + 1 < P.length; i++) {
      const p = P[i], u = [p[0] - at[0], p[1] - at[1]], v = [P[i + 1][0] - p[0], P[i + 1][1] - p[1]], lu = Math.hypot(...u), lv = Math.hypot(...v); u[0] /= lu; u[1] /= lu; v[0] /= lv; v[1] /= lv;
      const cr = u[0] * v[1] - u[1] * v[0], an = Math.atan2(cr, u[0] * v[0] + u[1] * v[1]), T = Math.min(p[2] * Math.tan(Math.abs(an) / 2), lu, lv), R = T / Math.max(1e-6, Math.tan(Math.abs(an) / 2)), sg = Math.sign(cr) || 1;
      const a = [p[0] - u[0] * T, p[1] - u[1] * T], c = [a[0] - u[1] * sg * R, a[1] + u[0] * sg * R], h = Math.atan2(u[1], u[0]), n = Math.max(1, Math.round(R * Math.abs(an) / 4));
      seg(at, a); for (let k = 1; k <= n; k++) { const q = h + an * k / n; out.push([c[0] + Math.sin(q) * sg * R, c[1] - Math.cos(q) * sg * R]); }
      at = out[out.length - 1].slice();
    }
    seg(at, P[P.length - 1]); return out;
  },
  /**
   * 연결로 하나 — 진출 방향으로 적은 점들 S 를 세계로 옮기고 높이를 준다. on: y 를 뒤집어 거꾸로 달린다
   * 점 = [x, y, 높이표] — 'c' 본선 램프, 'x' 건너는 길, 't' 요금소 터, 수: 그 높이, 없으면 앞뒤를 부드럽게 잇는다
   */
  link(G, D, on, id, S, o) {
    const m = on ? -1 : 1, sg = D.sg, rd = this.road;
    // 이음매의 꺾임을 고른다 (끝 점과 성긴 구간은 그대로)
    for (let q = 0; q < 3; q++) { const Q = S.map((p) => p.slice()); for (let i = 2; i < S.length - 2; i++) { if (Math.hypot(Q[i + 2][0] - Q[i - 2][0], Q[i + 2][1] - Q[i - 2][1]) > 21) continue; for (const k of [0, 1]) S[i][k] = (Q[i - 2][k] + Q[i - 1][k] + Q[i][k] + Q[i + 1][k] + Q[i + 2][k]) / 5; } }
    const P = S.map((q) => { const x = q[0], y = q[1] * m, w = this.M(G, sg * x, sg * y); return { x: w[0], y: w[1], z: 0, lx: x, ly: y, t: sg * x, w: sg * y, tag: q[2], h: RAMP_HALF, sr: RAMP_SH, e: 0 }; });
    if (on) P.reverse();
    const len = [0]; for (let i = 1; i < P.length; i++) len.push(len[i - 1] + Math.hypot(P[i].x - P[i - 1].x, P[i].y - P[i - 1].y));
    const heights = (cut) => {
    const set = P.map((p) => { const g = p.tag; if (g === 'c') return p.c > cut ? null : D.zc(p.ly); if (g === 'x') return this.zX(G, p.t); if (g === 't') { const a = G.sd * p.w, v = G.sd * p.t - G.xO; return G.zp + (v > this.TOLL.vRoad - 14 ? G.nat.z(a) : 0); } return typeof g === 'number' ? g : null; });
    /* 떠나고 닿는 자리에서는 옆 길과 같은 높이로 붙어 간다 — 겹쳐 달리는 동안 단이 지지 않게 */
    const F = P.map((_, i) => set[i] == null || typeof P[i].tag === 'number');
    if (!(o && o.rise) && cut > 1e8) for (const [i0, dir] of [[0, 1], [P.length - 1, -1]]) for (let i = i0; i >= 0 && i < P.length; i += dir) {
      if (!F[i]) continue; const p = P[i], near = on === (dir < 0);
      if (near && Math.abs(p.lx - D.cd(p.ly)) < 6 && Math.abs(p.ly) > 20) set[i] = D.zc(p.ly); else if (!near && Math.abs(Math.abs(p.ly) - (o && o.lat || 1e9)) < 3.5) set[i] = this.zX(G, p.t); else break;
      F[i] = false;
    }
    // 나머지는 높이가 정해진 점 사이를 3차 곡선으로
    const K = []; for (let i = 0; i < P.length; i++) if (set[i] != null) K.push(i);
    const sl = K.map((i, k) => { const a = K[Math.max(0, k - 1)], b = K[Math.min(K.length - 1, k + 1)], l = i - a === 1 ? a : i, r = b - i === 1 ? b : i; if (l !== r) return (set[r] - set[l]) / Math.max(1e-6, len[r] - len[l]); const u = (set[i] - set[a]) / Math.max(1e-6, len[i] - len[a]), v = (set[b] - set[i]) / Math.max(1e-6, len[b] - len[i]); return u * v <= 0 ? 0 : 2 * u * v / (u + v); });
    for (let k = 0; k < K.length; k++) {
      const a = K[k], b = K[k + 1]; P[a].z = set[a]; if (b == null) break; const L = len[b] - len[a];
      // 경사를 양 끝 1/5 에서 붙이고 떼고 가운데는 고르게 — 3차 곡선은 가운데가 평균의 1.5 배로 가팔랐다
      const q = 0.2, s0 = sl[k], s1 = sl[k + 1], v = ((set[b] - set[a]) / L - (s0 + s1) * q / 2) / (1 - q);
      for (let i = a + 1; i < b; i++) { const f = (len[i] - len[a]) / L, g = 1 - f; P[i].z = f < q ? set[a] + L * (s0 * f + (v - s0) * f * f / q / 2) : g < q ? set[b] - L * (s1 * g + (v - s1) * g * g / q / 2) : set[a] + L * ((s0 + v) * q / 2 + v * (f - q)); }
    }
      let m = 0; for (let i = 1; i < P.length; i++) if (len[i] - len[i - 1] > 0.5) m = Math.max(m, Math.abs(P[i].z - P[i - 1].z) / (len[i] - len[i - 1])); return m;
    };
    /* 가파르면 본선 램프와 나란한 동안 미리 오르내린다 — 갈라진 뒤에만 오르면 직결 고가가 23 % 였다. 집산로에 붙거나 다리 밑을 지나는 길(fix)은 그럴 수 없다 */
    { let c = 0; for (const p of on ? P.slice().reverse() : P) p.c = c++; const top = P.filter((p) => p.tag === 'c').length; let m = heights(1e9); if (G.form !== 'clover' && !(o && o.fix)) for (let k = top - 4; m > 0.052 && k > 5; k -= 6) m = heights(k); }
    for (let i = 0; i < P.length; i++) { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(b.x - a.x, b.y - a.y) || 1; P[i].dx = (b.x - a.x) / l; P[i].dy = (b.y - a.y) / l; }
    const Q = Object.assign({ id, on, D, pts: P, len, L: len[len.length - 1] }, o); G.links.push(Q); (on ? D.ons || (D.ons = []) : D.offs || (D.offs = [])).push(Q);
    this.icSpeed(Q); void rd; return Q;
  },
  /** 그 길에서 낼 수 있는 속도 — 굽은 데는 옆 가속 2.3 m/s², 그 앞에서 미리 줄인다 */
  icSpeed(Q) {
    const P = Q.pts, n = P.length, V = Q.lim = new Float32Array(n).fill(25);
    for (let i = 3; i < n - 3; i++) { const a = P[i - 3], b = P[i + 3]; let d = Math.abs(Math.atan2(b.dy, b.dx) - Math.atan2(a.dy, a.dx)); if (d > Math.PI) d = TAU - d; V[i] = Math.min(25, Math.sqrt(2.3 * (Q.len[i + 3] - Q.len[i - 3]) / Math.max(1e-4, d))); if (P[i].toll) V[i] = Math.min(V[i], P[i].toll > 1 || Q.D.G.toll ? this.PASS[1] : this.PASS[0]); }
    if (Q.D.G.toll) { const G = Q.D.G; let b = 6; P.forEach((p, i) => { if (p.tag !== 't') return; const [t, w] = this.TW(G, p.x, p.y), e = Math.abs(G.sd * t - G.xO - this.TOLL.v0); if (Math.abs(w) < 9 && e < b) { b = e; Q.tg = Q.len[i]; } }); }
    for (let i = 0; i < 3; i++) { V[i] = V[3]; V[n - 1 - i] = V[n - 4]; }
    for (let i = n - 2; i >= 0; i--) V[i] = Math.min(V[i], Math.sqrt(V[i + 1] ** 2 + 2.6 * (Q.len[i + 1] - Q.len[i])));
  },
  /** 그리는 노면 — 길 Q 의 [i0, i1] */
  strip2(G, id, pts, o) { const s = Object.assign({ id: 'l' + G.key + id, pts: pts.map((p) => Object.assign({}, p)), n: G.strips.length }, o); G.strips.push(s); return s; },
  /** 본선 램프를 따라 y0 → y1 (진출 방향으로 적는다). dx: 오른쪽으로 비킨 거리 */
  onCd(D, on, y0, y1, tag, dx) { const L = [], n = Math.max(1, Math.round((y1 - y0) / 4)); for (let k = 0; k <= n; k++) { const y = lerp(y0, y1, k / n); L.push([D.cd(on ? -y : y) + (dx ? dx(y) : 0), y, tag]); } return L; },
  /**
   * 건너는 길 위를 달린다 — x0 에서 dir 쪽으로 먼 끝까지. side: 차도의 y 부호. on: 진입 연결로(건너는 길에서 갈라져 나온다)
   * 붙은 자리(lat)에서 부가차로로 옮겨 얼마쯤 나란히 달린 뒤 차로(lane)로 들어간다. 거꾸로 달리는 진입 쪽에서는 감속차로가 된다
   * ★ 부가차로를 없애지 말 것 — 연결로가 갓길을 가로질러 곧바로 본 차로에 꽂혔다
   */
  onX(G, D, x0, dir, side, lat, lane, o) {
    const X = G.X, L = [], E = Math.min(X.RUN, (D.sg * dir > 0 ? G.t1 : -G.t0) - 15), a = Math.abs(x0) * Math.sign(x0 * dir || 1), t0 = a + 12, end = G.toll ? G.xO + this.TV : E, w = (o && o.w) || (G.toll ? Math.max(30, end - t0 - 6) : 95);      // 요금소 접속로는 짧다 — 95 m 로 두면 옮기다 말고 광장에서 옆으로 튄다
   
    const n = Math.round((lat - 2.4 - X.SHO - X.L1) / X.LW), aux = !(o && o.w) && !G.toll && Math.abs(lat - lane) > 1 && n > 0, hw = G.kind === 'jct', wj = hw ? 70 : 50, hold = aux ? clamp((o && o.hold != null ? o.hold : hw ? 230 : 80), 0, Math.max(0, E - t0 - wj - w - 25)) : 0, la = aux ? this.xL(G, n) : lane, x1 = t0 + wj + hold;
    if (aux) { const m = D.sg * side * (o && o.on ? -1 : 1), t = D.sg * dir; if (!G.ax.some((q) => q.side === m && q.dir === t && Math.abs(q.x0 - t0) < 1)) G.ax.push({ side: m, dir: t, x0: t0, w0: wj, x1: x1 + w * 0.45, w1: hw ? 90 : 60 }); }
    let done = false; for (let x = a + 4; x <= end; x += x < (aux ? x1 : t0) + w + 5 || G.toll ? 5 : 20) {
      const y = aux ? lerp(lerp(lat, la, smoothstep((x - t0) / wj)), lane, smoothstep((x - x1) / w)) : lerp(lat, lane, smoothstep((x - t0) / w)), q = [dir * x, side * y, G.fl && G.form === 'direct' && x < 310 ? null : 'x'];
      if (!done && x >= t0 + (aux ? wj : w)) { done = true; q[3] = 1; } L.push(q);
    }
    if (G.toll) {      // 요금소를 지나 일반국도로 — 두 차로가 나란히 우회전
      const T = this.TOLL, near = lane > this.xL(G, 0) + 1, c = this.LANE2[near ? 1 : 0], r = near ? 12 : 15.3, xo = G.xO, vT = T.vRoad - 17.55, put = (v, a2, f) => { const q = [dir * (xo + v), side * a2, 't']; if (f) q[4] = near ? 1 : 2; L.push(q); };
      for (let v = this.TV; v < vT; v += 5) put(v, lerp(lane, c, smoothstep((v - this.TV) / 15)), true);
      for (let k = 0; k <= 8; k++) { const h = Math.PI / 2 * k / 8; put(vT + r * Math.sin(h), c + r * (1 - Math.cos(h))); }
      const e = Math.min(170, G.natE); for (let y = c + r + 4; y < e; y += y < c + r + 28 ? 4 : 12) put(vT + r, y);
    }
    return L;
  },
  /** 갈라져 나가는 곳까지의 본선 램프 + 꺾은 점들 */
  leave(D, on, T0, y1, P, tag) {
    const c = (y) => D.cd(on ? -y : y); let p1, y0;
    for (;; y1 += 5) { p1 = [c(y1), y1]; y0 = y1 - P[0][2] * Math.tan(Math.abs(Math.atan2(P[1][0] - p1[0], P[1][1] - y1)) / 2) - 2; if (y0 > -ON_GORE / 2 + T0 + 8 || y1 > P[1][1] - 40) break; }      // 노즈보다 앞에서 꺾이면 본선 위로 되돌아간다 — 늦춰 꺾는다
    const cd = this.onCd(D, on, -ON_GORE / 2 + T0, y0, tag || 'c'), l = cd[cd.length - 1];
    return cd.concat(this.fillet([[l[0], l[1]], [p1[0], y1, P[0][2]], ...P.slice(1)]).slice(1));
  },
  /** 붙은 자리의 가로 거리 — n 차로 길의 갓길에 연결로 안쪽이 닿는다 */
  latOf(G, n) { return G.X.L1 + G.X.LW * n + G.X.SHO + 2.4; },
  /** 우회전 바깥 연결로 (본선 → x 로 가는 차도). k: 사선의 자리 x − y */
  rampOut(G, D, on, T0, k, R1, R2, lane, id) {
    const J = G.three && G.kind === 'jct', lat = this.latOf(G, G.n0 + (J ? 1 : 0)), xq = k - lat, y1 = -(k - D.cd(on ? k - 50 : 50 - k)); const tl = R2 * Math.tan(Math.PI / 8), x1 = xq + tl + 2;
    const S = this.leave(D, on, T0, y1, [[0, 0, R1], [xq, -lat, R2], [x1, -lat]]), i0 = S.findIndex((p) => p[1] > y1 - R1 * 0.4142 - 8), R = this.onX(G, D, x1, 1, -1, lat, lane, { on }), A = S.concat(R), i1 = S.length + (G.toll ? -1 : R.findIndex((p) => p[3]));
    if (J) this.xWiden(G, x1); else if (G.three) G.xm = Math.min(G.xm, Math.abs(A[i1][0]) - 2);
    return { S: A, i0: G.form === 'clover' ? Math.max(0, i0) : 0, i1, lat };      // 클로버는 앞을 집산로가 그린다
  },
  /** 세 갈래 분기점 — 가까운 쪽 연결로가 닿기 전에 건너는 길을 두 차로로 벌려 둔다. 연결로는 그 바깥 가속차로로 들어온다 */
  xWiden(G, x1) { G.xt = 80; G.xm = Math.min(G.xm, x1 - 85); },
  /** 고리 — 건너는 길을 지나 오른쪽으로 270° 돌아 −x 로 가는 차도로 */
  rampLoop(G, D, on, T0, lat, lane, aux, o) {
    const R = G.R, w0 = lat + R, x0 = D.cd(on ? -w0 : w0) + aux, ds = aux ? (y) => aux * smoothstep((y + 30) / 70) : null;
    const cd = this.onCd(D, on, -ON_GORE / 2 + T0, w0, 'c', ds), S = cd.concat(this.fillet([[x0, w0], [x0, w0 + R, R], [x0 + 2 * R, w0 + R, R], [x0 + 2 * R, lat, R], [x0 + R - 2, lat]]).slice(1));
    const run = this.onX(G, D, x0 + R - 2, -1, 1, lat, lane, Object.assign({ on, hold: G.form === 'clover' ? 0 : null }, o)), i0 = cd.findIndex((p) => p[1] > w0 - 14), i1 = S.length + run.findIndex((p) => p[3]);
    G.ring = G.ring || []; const c = [x0 + R, (w0 + R + lat) / 2 * (on ? -1 : 1)]; if (!G.ring.some((q) => q[0] === D && q[2] === c[1])) G.ring.push([D, c[0], c[1], R]);
    return { S: S.concat(run), i0, i1, lat };
  },
  /** 두 방향(진출 · 진입)을 한꺼번에 놓는다 */
  both(G, D, id, f, o) {
    for (const on of [false, true]) { const q = f(on), n = q.S.length, L = this.link(G, D, on, (on ? 'n' : 'f') + id + D.sg, q.S, Object.assign({ lat: q.lat }, o)); L.pts.forEach((p, i) => { const s = q.S[on ? n - 1 - i : i]; if (s[4]) p.toll = s[4]; }); if (G.toll) this.icSpeed(L);
      const a = on ? n - 1 - q.i1 : q.i0, b = on ? n - 1 - q.i0 : q.i1; L.strip = this.strip2(G, L.id, L.pts.slice(Math.max(0, a), b + 1)); }
  },

  /* ---------- 형식 ---------- */
  /** 클로버 — 고리 넷 · 바깥 연결로 넷. 고리로 들고 나는 차가 엇갈리는 곳은 본선이 아니라 나란한 집산로 */
  cloverForm(G) {
    const R = G.R, T0 = G.T0 = IC_T0, lat = this.latOf(G, 3), aux = RoadStd.laneW;
    for (const D of G.dirs) {
      const x0 = D.cd(0) + aux, k = x0 + 2 * R + lat + (R + 17) * Math.SQRT2 - 0.2 * R, w0 = lat + R;
      const cd = this.onCd(D, false, -ON_GORE / 2 + T0, ON_GORE / 2 - T0, 'c'), ax = this.onCd(D, false, -w0 - 6, w0 + 6, 'c', () => aux);
      const mk = (S, id, o) => { const n = G.links.length, L = this.link(G, D, false, id, S); G.links.length = n; D.offs.pop(); return this.strip2(G, id, L.pts, o); };
      D.cdS = mk(cd, 'c' + D.sg, { dash: (p) => Math.abs(p.ly) < w0 - 8 }); mk(ax, 'a' + D.sg);
      this.both(G, D, 'o', (on) => this.rampOut(G, D, on, T0, k, R * 2, R * 2.2, this.xL(G, 2)));
      this.both(G, D, 'l', (on) => this.rampLoop(G, D, on, T0, lat, this.xL(G, 1), aux));
    }
    /* 엇갈림 — 고리에서 나오는 차가 기다린다. 집산로에서는 들어오는 차가, 건너는 길에서는 나가는 차가 양보한다 */
    const at = (Q, f) => Q.len[Q.pts.findIndex(f)], ramps = (D, on) => () => (on ? D.corr.onRamps : D.corr.offRamps).find((r) => r.fx === D.site.fx);
    /** A 가 자리 d 앞에서 B 의 [a, b] 를 보고 기다린다. 들어선 뒤에는 서로 앞선 쪽을 앞차로 삼는다 */
    const weave = (A, DA, B, DB, d, a, b) => {
      A.wait = { d, Q: B, a, b, foe: ramps(DB, B.on) };
      (A.trail || (A.trail = [])).push({ Q: B, of: A.wait.foe, a: d - 4, b: d + 190, lo: a - 60, hi: b + 60 }); (B.trail || (B.trail = [])).push({ Q: A, of: ramps(DA, A.on), a: a - 60, b: b + 60, lo: d - 4, hi: d + 190 });
    };
    for (const D of G.dirs) {
      const E = G.dirs.find((q) => q !== D), off = D.offs[1], on = D.ons[1], cx = D.cd(0) + aux;
      weave(on, D, off, D, at(on, (p) => Math.abs(p.lx - cx) < 8 && p.ly > -(lat + R) - 25 && p.ly < -(lat + R) + 12), at(off, (p) => p.ly > -190), at(off, (p) => p.ly > 25));
      if (E) { const q = E.ons[1], top = off.pts.findIndex((p) => p.ly > lat + 1.9 * R); weave(off, D, q, E, off.len[off.pts.findIndex((p, i) => i > top && p.ly < lat + 6)], at(q, (p) => Math.abs(p.lx) < 230), at(q, (p) => p.lx > -25)); }
    }
    G.bg = [0];
  },
  /** 반클로버 — 고리로 들어오고, 나가는 길은 고리 바깥을 돌아 신호 교차로로 */
  parcloForm(G) {
    const R = G.R, T0 = G.T0 = IC_T0, lat = this.latOf(G, 2), l1 = this.xL(G, 1);
    for (const D of G.dirs) {
      const xq = D.cd(0) + 2 * R + 25, y2 = -(lat + R * 1.35);
      { const x1 = xq + 16, S = this.leave(D, false, T0, y2 - (xq - D.cd(-230)) * 1.15, [[0, 0, 110], [xq, y2, 60], [xq, -l1, 14], [x1, -l1]]), i1 = S.length - 1, A = S.concat(this.onX(G, D, x1, 1, -1, l1, l1)); const L = this.link(G, D, false, 'fo' + D.sg, A); L.strip = this.strip2(G, L.id, L.pts.slice(0, i1 + 1)); this.head(G, D, L, xq); }
      { const q = this.rampOut(G, D, true, T0, D.cd(0) + 150, 100, 100, l1), n = q.S.length, L = this.link(G, D, true, 'no' + D.sg, q.S, { lat, fix: 1 }); L.strip = this.strip2(G, L.id, L.pts.slice(n - 1 - q.i1)); }
      { const q = this.rampLoop(G, D, true, T0, lat, this.xL(G, 0), 0), n = q.S.length, L = this.link(G, D, true, 'nl' + D.sg, q.S, { lat, fix: 1 }); L.strip = this.strip2(G, L.id, L.pts.slice(n - 1 - q.i1)); }
    }
  },
  /** 마름모 — 네 연결로가 본선 곁을 곧게 올라 신호 교차로 둘에 닿는다 */
  diamondForm(G) {
    const T0 = G.T0 = IC_T0, l1 = this.xL(G, 1);
    for (const D of G.dirs) for (const on of [false, true]) {
      const E = this.xE(G, 0), xi = D.cd(0), ye = -(E + 22), cd = this.onCd(D, on, -ON_GORE / 2 + T0, ye, null); cd.forEach((p, i) => { p[0] = lerp(p[0], xi, smoothstep((p[1] + 170) / 100)); if (i < 8) p[2] = 'c'; });
      const l = cd[cd.length - 1], x1 = xi + 16, S = cd.concat(this.fillet([[l[0], l[1]], [xi, -l1, 14], [x1, -l1]]).slice(1)), i1 = S.length - 1, A = S.concat(this.onX(G, D, x1, 1, -1, l1, l1)), n = A.length;
      A[cd.length - 1][2] = this.zX(G, D.sg * xi) - 0.02;
      const L = this.link(G, D, on, (on ? 'n' : 'f') + 'o' + D.sg, A, { rise: 1 }); L.strip = this.strip2(G, L.id, on ? L.pts.slice(n - 1 - i1) : L.pts.slice(0, i1 + 1)); this.head(G, D, L, xi, on);
    }
    G.bg = [0];
  },
  /** 신호 교차로 앞 — 왼쪽에 좌회전 차로를 하나 더 */
  head(G, D, L, xq, on) {
    const E = this.xE(G, D.sg * xq), P = L.pts.filter((p) => Math.abs(p.ly) > E + 14 && Math.abs(p.ly) < E + 75 && Math.abs(p.lx - xq) < 12), n = P.length; if (n < 3) return;
    const at = (p, k) => { const q = Object.assign({}, p), a = 3.6 * k; q.x -= p.dy * a; q.y += p.dx * a; q.lx -= a; q.sr = 0.3; return q; }, Q = P.map((p) => at(p, smoothstep((E + 75 - Math.abs(p.ly)) / 28)));
    const i = on ? 0 : n - 1, s = D.sg, m = on ? 1 : -1, end = (y) => { const w = this.M(G, s * (xq - 3.6), s * m * y), g = this.zX(G, s * xq); return Object.assign({}, Q[i], { x: w[0], y: w[1], z: lerp(Q[i].z, g, clamp((E + 14 - y) / 14, 0, 1)), ly: m * y, lx: xq - 3.6, dx: P[i].dx, dy: P[i].dy }); };
    const X = [E + 8, E - 0.5].map(end); if (on) Q.unshift(X[1], X[0]); else Q.push(X[0], X[1]);
    this.strip2(G, 'h' + L.id, Q, { dash: () => true }); if (!G.gaps.some((g) => Math.abs(g[0] - s * xq) < 5)) G.gaps.push([s * xq, 13]);
    (G.heads || (G.heads = [])).push({ D, x: xq, on: !!on });
  },
  /** 트럼펫 — 가까운 쪽은 곧바로, 먼 쪽은 접속로가 본선을 넘어가 들어올 때는 고리, 나갈 때는 고리를 감싸 돈다 */
  trumpetForm(G) {
    const T0 = G.T0 = IC_T0, l0 = this.xL(G, 0), l1 = this.xL(G, 1), N = G.dirs.find((d) => d.sg === G.sd), Fd = G.dirs.find((d) => d.sg !== G.sd), R = G.R; if (G.toll) this.icToll(G, N);
    const xs = (Fd || N).cd(0) + R - 6; if (G.sd > 0) G.t0 = -xs; else G.t1 = xs;
    if (N) this.both(G, N, 'o', (on) => this.rampOut(G, N, on, T0, N.cd(0) + 150, 100, 100, l1));
    if (!Fd) return;
    const D = Fd, xf = D.cd(0) + 2 * R + 21;
    { const y2 = -(R * 1.9 + 60), S = this.leave(D, false, T0, y2 - (xf - D.cd(-250)) * 1.05, [[0, 0, 120], [xf, y2, 90], [xf, l0, R + 21], [xf - R - 23, l0]]), i1 = S.length + 1, L = this.link(G, D, false, 'fs' + D.sg, S.concat(this.onX(G, D, xf - R - 23, -1, 1, l0, l0)), { lat: l0 }); this.tollTag(L); L.strip = this.strip2(G, L.id, L.pts.slice(0, i1)); }
    { const q = this.rampLoop(G, D, true, T0, l0, l0, 0), n = q.S.length, L = this.link(G, D, true, 'nl' + D.sg, q.S, { lat: l0, fix: 1 }); this.tollTag(L); L.strip = this.strip2(G, L.id, L.pts.slice(L.pts.findIndex((p) => Math.abs(p.lx) > xs - 5 && p.lx > 0))); void n; }
  },
  tollTag(L) { L.pts.forEach((p) => { if (p.tag === 't' && Math.abs(p.ly) < 6) p.toll = Math.abs(p.ly) > 4 ? 1 : 2; }); this.icSpeed(L); },
  /** 직결 — 네 방향 모두 고리 없이. 먼 쪽 두 연결로가 본선을 비스듬히 넘고 서로도 넘어 세 층이 된다 */
  directForm(G) {
    const T0 = G.T0 = IC_T0, l0 = this.xL(G, 0), l1 = this.xL(G, 1), N = G.dirs.find((d) => d.sg === G.sd), D = G.dirs.find((d) => d.sg !== G.sd), rd = this.road; if (G.sd > 0) G.t0 = 300; else G.t1 = -300;
    if (N) this.both(G, N, 'o', (on) => { const lat = this.latOf(G, 2), x1 = 345, S = this.leave(N, on, T0, -225, [[0, 0, 190], [x1 - 62, -lat, 190], [x1, -lat]]), q = this.onX(G, N, x1, 1, -1, lat, l1, { on }), A = S.concat(q), i1 = S.length + q.findIndex((p) => p[3]); this.xWiden(G, x1 + 40); return { S: A, i0: 0, i1, lat }; });
    if (!D) return;
    for (const on of [false, true]) {
      const R = 185, c = 5.2, x0 = D.cd(on ? 170 : -170), S = this.leave(D, on, T0, c, [[0, 0, R], [x0 - R - 2, c]]);
      const run = this.onX(G, D, x0 - R - 2, -1, 1, c, l0, { w: 150 }), A = S.concat(run), near = (f) => { let b = 1e9, k = 0; A.forEach((p, i) => { const d = f(p); if (d < b) { b = d; k = i; } }); return k; };
      // 본선 위 · 두 연결로가 엇갈리는 자리의 높이
      const i = near((p) => Math.abs(p[0])), j = near((p) => Math.abs(p[1] - 0.4) + (Math.abs(p[0]) < 20 ? 99 : 0) + (p[0] > 0 ? 99 : 0)), zm = rd.at(G.key + D.sg * (on ? -1 : 1) * A[i][1]).z, zo = Math.max(G.zc, zm + 9);
      A[i][2] = on ? Math.max(zo + 6, zm + 9) : zo; A[j][2] = on ? zo + 7.6 : zo;
      const L = this.link(G, D, on, (on ? 'n' : 'f') + 'd' + D.sg, A, { lat: 0 }), P = L.pts, e = on ? P.findIndex((p) => p.lx > -304) : P.findIndex((p) => p.lx < -304); L.strip = this.strip2(G, L.id, on ? P.slice(e) : P.slice(0, e + 1));
    }
  },
  /** 요금소 틀 — 접속로 끝의 광장과 일반국도 (그림은 hwysite.js tollPlaza) */
  icToll(G, N) {
    const site = (N || G.dirs[0]).site, s = G.sd, H = G.hdg + (s < 0 ? Math.PI : 0); site.toll = true; G.tsite = site;
    site.fr = { P: (a, v, z) => { const p = this.W(G, s * (G.xO + v), s * a); return [p[0], p[1], G.zp + (z || 0)]; }, H: () => H, z0: G.zp, corr: site.corr }; site.fr.c0 = site.fr.P(0, 40, 0);
    G.nat = this.natRoad(site); G.natE = Math.min(-G.nat.a0, G.nat.a1); if (s > 0) G.t1 = G.xO + this.TV; else G.t0 = -(G.xO + this.TV);
  },

  /** 건너는 길에 닿은 연결로의 끝 — 포장이 길 밖으로 남는 만큼을 길 끝까지 서서히 좁힌다. ★ 그대로 끝내면 네모난 턱이 져 도로가 잘려 보인다
      끝(te)은 난간 칸(5 m)의 경계에 맞춘다 — 난간은 거기까지 연결로가(rail), 그다음부터 건너는 길이 맡아야 다리에 틈이 없다 */
  icTaper(G) {
    G.tap = [];
    for (const s of G.strips) for (const e of [0, 1]) {
      const P = s.pts, q = P[e ? P.length - 1 : 0], al = (q.dx * G.nx + q.dy * G.ny) * (e ? 1 : -1), [t, w] = this.TW(G, q.x, q.y), sw = Math.sign(w) || 1, X = G.X;
      if (s.dash || Math.abs(al) < 0.97 || t < G.t0 - 9 || t > G.t1 + 9 || Math.abs(this.zX(G, t) - q.z) > 1.2) continue;
      const wr = this.wR(q), out = (r) => this.TW(G, ...this.side(q, r))[1] * sw, right = out(wr) > out(-this.wL(q)); if (!right) continue;      // 바깥은 늘 달리는 쪽의 오른쪽이다
      const ov = Math.abs(w) + wr - this.xW(G, t, sw); if (ov < 0.1 || ov > 6) continue;
      const dt = Math.sign(al), te = clamp(Math.round((t + dt * clamp(ov * 16, 16, 55)) / 5) * 5, G.t0, G.t1), L = Math.abs(te - t), rail = ov > 0.5 ? 1 : 0, n = Math.ceil(L / 4), N = [];
      for (let k = 1; k <= n; k++) {
        const f = smoothstep(k / n), u = clamp(t + dt * L * k / n, G.t0, G.t1), [x, y] = this.W(G, u, w), W = this.xW(G, u, sw) - Math.abs(w);
        N.push(Object.assign({}, q, { x, y, z: this.zX(G, u) + (q.z - this.zX(G, t)) * (1 - f), t: u, w, tag: null, tp: 1, rail, h: lerp(q.h, W - X.SHO + 0.22, f), sr: lerp(q.sr, X.SHO - 0.22, f), dx: G.nx * dt * (e ? 1 : -1), dy: G.ny * dt * (e ? 1 : -1) }));
      }
      const t1 = N[n - 1].t; G.tap.push([sw, Math.min(t, t1), Math.max(t, t1), rail]); if (e) P.push(...N); else P.unshift(...N.reverse());
    }
  },
  /** 콘크리트 중앙분리대 한 도막 — 바닥이 넓고 위가 좁다. P(t, w, z): 길을 따른 자리 */
  medWall(P, a, b, d) {
    const n = this.tone(0.62, 1), C = (c) => Scene.haze(shade(c, n), d), S = d < 420 ? [[0.3, 0], [0.3, 0.08], [0.17, 0.3], [0.12, 0.85]] : [[0.22, 0], [0.16, 0.85]], m = S.length - 1, col = d < 420 ? ['#8f8c84', '#c4c1b7', '#b3b0a6'] : ['#b3b0a6'];
    for (const e of [-1, 1]) for (let i = 0; i < m; i++) { const [w, z] = S[i], [u, y] = S[i + 1]; Scene.quad(P(a, e * w, z), P(b, e * w, z), P(b, e * u, y), P(a, e * u, y), C(shade(col[i], e > 0 ? 1 : 0.9))); }
    Scene.quad(P(a, -S[m][0], 0.85), P(b, -S[m][0], 0.85), P(b, S[m][0], 0.85), P(a, S[m][0], 0.85), C('#d2cfc6'));
  },
  /** 분리대 끝의 충격흡수시설 — e: 바깥으로 나가는 쪽. 요금 섬의 것과 같은 노랑 · 검정 */
  medNose(P, t, e, d) {
    const n = this.tone(0.62, 1), blk = (a, b, w, z0, z1, c) => { const C = (k) => Scene.haze(shade(c, k * n), d), p = [P(a, -w, z0), P(b, -w, z0), P(b, w, z0), P(a, w, z0)], q = [P(a, -w, z1), P(b, -w, z1), P(b, w, z1), P(a, w, z1)]; for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; Scene.quad(p[i], p[j], q[j], q[i], C([0.92, 1, 0.86, 0.96][i])); } Scene.quad(q[0], q[1], q[2], q[3], C(1.05)); };
    if (d > 900) return; blk(t - e * 0.1, t + e * 1.3, 0.34, 0, 0.95, '#efbb12'); if (d < 500) for (const z of [0.18, 0.58]) blk(t - e * 0.11, t + e * 1.32, 0.36, z, z + 0.2, '#1c1c1c');
  },

  /* ---------- 겹침 정리 ---------- */
  /** 노면끼리 겹치는 곳을 찾아 선 · 난간을 비운다. ★ 자리마다 손으로 비우면 형식이 늘 때마다 난간이 차로를 막았다 */
  icFlags(G) {
    const C = 16, H = new Map(), rd = this.road;
    for (const s of G.strips) for (let i = 0; i + 1 < s.pts.length; i++) { const a = s.pts[i], b = s.pts[i + 1]; for (let x = Math.floor((Math.min(a.x, b.x) - 9) / C); x <= (Math.max(a.x, b.x) + 9) / C; x++) for (let y = Math.floor((Math.min(a.y, b.y) - 9) / C); y <= (Math.max(a.y, b.y) + 9) / C; y++) { const k = x + ',' + y; if (!H.has(k)) H.set(k, []); H.get(k).push([s, a, b]); } }
    /** (x, y, z) 를 덮는 다른 노면 — f(가로 거리, 그 점의 a) */
    const hit = (me, x, y, z, f) => { for (const [s, a, b] of H.get(Math.floor(x / C) + ',' + Math.floor(y / C)) || []) { if (s === me) continue; const ex = b.x - a.x, ey = b.y - a.y, l = Math.hypot(ex, ey) || 1, k = ((x - a.x) * ex + (y - a.y) * ey) / l / l; if (k < -0.02 || k > 1.02 || Math.abs(lerp(a.z, b.z, k) - z) > 1.3) continue; if (f(((x - a.x) * ey - (y - a.y) * ex) / l, a, s)) return s; } return null; };
    const onX = (x, y, z, m, bar) => { const [t, w] = this.TW(G, x, y); if (t < G.t0 - 1 || t > G.t1 + 1 || Math.abs(this.zX(G, t) - z) > 1.3) return false; const e = this.xW(G, t, Math.sign(w) || 1); return Math.abs(w) < (bar ? e + m : e - G.X.SHO + m); };
    const main = (p, x, y, z) => { if (Math.abs(p.t) > 70) return false; const c = G.dirs.find((d) => d.sg === Math.sign(p.t)); if (!c || Math.abs(p.w) > 449) return false; const g = rd.at(G.key + p.w), t = Math.abs((x - g.x) * Math.sin(g.hdg) - (y - g.y) * Math.cos(g.hdg)); return Math.abs(g.z - z) < 3 && t < g.med + this.edgeU(c.corr, c.S + c.sg * p.w) + 1; };
    G.att = { 1: new Set(), [-1]: new Set() }; G.op = { 1: new Set(), [-1]: new Set() };      // att: 연결로가 붙은 칸(점선) · op: 연결로가 난간 자리를 덮은 칸. ★ 난간은 연결로 쪽 규칙(nb)과 꼭 맞물려야 한다 — 둘 다 비우면 끊긴다
    for (const s of G.strips) for (const p of s.pts) {
      p.nm = [p.tp || 0, 0]; p.nb = [0, 0];      // 좁아지는 끝(tp)은 안쪽 선을 긋지 않는다
      const m = this.side(p, 0); if (hit(s, m[0], m[1], p.z, (u, a, q) => q.n < s.n && Math.abs(u) < a.h + 1.5) || onX(m[0], m[1], p.z, 2.5, true)) p.lo = 1;
      for (const k of [0, 1]) {
        const q = this.side(p, (k ? 1 : -1) * (p.h - 0.22)), b = this.side(p, k ? this.wR(p) : -this.wL(p));
        const mine = k && s.dash && s.dash(p);      // 맞닿은 두 노면의 선은 하나만 — 점선을 맡은 쪽, 아니면 먼저 놓은 쪽
        if (hit(s, q[0], q[1], p.z, (u, a, o) => Math.abs(u) < a.h - 0.32 || !mine && Math.abs(u) < a.h - 0.1 && (o.n < s.n || o.dash && o.dash(a))) || onX(q[0], q[1], p.z, -0.1)) p.nm[k] = 1;
        if (hit(s, b[0], b[1], p.z, (u, a, q) => { const m = q.n < s.n ? 0.4 : -0.4; return u > -this.wL(a) - m && u < this.wR(a) + m; }) || !(k && p.rail) && onX(b[0], b[1], p.z, 0.5, true) || main(p, b[0], b[1], p.z)) p.nb[k] = 1;
      }
      const [t, w] = this.TW(G, p.x, p.y), aw = Math.abs(w); if (!p.tp && t > G.t0 && t < G.t1 && Math.abs(this.zX(G, t) - p.z) < 1 && aw < this.xW(G, t, Math.sign(w) || 1) + 5 && aw > this.xW(G, t, Math.sign(w) || 1) - G.X.SHO - 4) for (const d of [-3, 0, 3]) G.att[Math.sign(w) || 1].add(Math.floor((t + d) / 5));
      { const sw = Math.sign(w) || 1, W = this.xW(G, t, sw) + 0.5, e = [this.wR(p), -this.wL(p)].map((o) => { const q = this.side(p, o); return this.TW(G, q[0], q[1])[1] * sw; }); if (t > G.t0 && t < G.t1 && Math.abs(this.zX(G, t) - p.z) < 1.3 && Math.max(...e) >= W && Math.min(...e) < W && !p.rail) for (const d of [-1.3, 0, 1.3]) G.op[sw].add(Math.floor((t + d) / 5)); }
    }
    for (const s of G.strips) for (const p of s.pts) if (p.lo) p.z -= 0.02;
  },

  /** 건너는 길에 붙는 연결로의 뾰족한 끝 — 포장이 만나는 데(노즈)부터 두 실선이 한 점(tip)으로 모이고 사이는 빗금, 점선은 그 뒤부터.
      ★ 안쪽 선은 연결로 포장이 아니라 차가 실제로 지나는 길(link)을 따른다 — 포장은 노즈에서 끝나 선이 툭 끊겼다 */
  icGore(G) {
    G.gore = []; const X = G.X, hl = X.LW / 2, B = (t) => X.L1 + X.LW * (G.xt ? this.xN(G, t) : G.n0);
    for (const s of G.strips) {
      const L = G.links.find((l) => s.id === 'l' + G.key + l.id); if (!L) continue;
      for (const e of [0, 1]) {
        const P = e ? s.pts : s.pts.slice().reverse(), at = (x, y, z, c, q) => { const [t, w] = this.TW(G, x, y); return t > G.t0 && t < G.t1 && Math.abs(c * G.nx + q * G.ny) > 0.93 && Math.abs(this.zX(G, t) - z) < 1.3 ? [t, Math.abs(w) - hl - B(t), Math.sign(w) || 1] : null; };
        let k = P.length - 1; if (!at(P[k].x, P[k].y, P[k].z, P[k].dx, P[k].dy)) continue; while (k > 0 && at(P[k - 1].x, P[k - 1].y, P[k - 1].z, P[k - 1].dx, P[k - 1].dy)) k--;
        const g = (p) => at(p.x, p.y, p.z, p.dx, p.dy), nose = (p) => X.SHO + this.wL(p) - p.h + 0.22; while (k < P.length && !P[k].tp && g(P[k])[1] > nose(P[k]) + 0.5) k++;      // 풀밭이 손바닥만 하게 남는 데부터
        if (k >= P.length || P[k].tp) continue; const a = g(P[k]); if (a[1] < 1) continue;
        const dt = Math.sign(g(P[P.length - 1])[0] - a[0]) || 1, N = [[a[0], a[1] + B(a[0]) + hl - P[k].h + 0.22, P[k].z]]; let tip = null;
        for (let j = 0, m = Math.floor(L.L / 3); j <= m && tip == null; j++) {
          const q = this.pathAt(L, e ? j * 3 : L.L - j * 3), r = at(q.x, q.y, q.z, Math.cos(q.hdg), Math.sin(q.hdg)), b = N[N.length - 1]; if (!r || r[2] !== a[2] || (r[0] - b[0]) * dt < 1) continue;
          const gb = b[1] - B(b[0]); if (r[1] < 0.3) { const f = clamp((gb - 0.3) / (gb - r[1] || 1), 0, 1); tip = b[0] + (r[0] - b[0]) * f; N.push([tip, B(tip) + 0.16, this.zX(G, tip)]); } else N.push([r[0], r[1] + B(r[0]), q.z]);
        }
        if (tip == null || Math.abs(tip - a[0]) < 8) continue;
        for (let i = k + 1; i < P.length; i++) P[i].nm[0] = 1;
        for (let t = Math.min(tip, a[0] - dt * 60); t < Math.max(tip, a[0] - dt * 60); t += 2) if (Math.floor(t / 5) !== Math.floor(tip / 5)) G.att[a[2]].delete(Math.floor(t / 5));
        G.gore.push({ side: a[2], dt, tip, a: Math.min(a[0], tip), b: Math.max(a[0], tip), N: dt > 0 ? N : N.reverse(), B });
      }
    }
  },
  /** 빗금 자리의 안쪽 선 [가로, 높이] */
  goreAt(g, t) { const N = g.N; let i = 0; while (i < N.length - 2 && N[i + 1][0] < t) i++; const f = clamp((t - N[i][0]) / (N[i + 1][0] - N[i][0] || 1), 0, 1); return [lerp(N[i][1], N[i + 1][1], f), lerp(N[i][2], N[i + 1][2], f)]; },

  /* ---------- 달리기 ---------- */
  /** 램프마다 갈림길을 알려 준다 */
  icRamps(site) {
    const G = site.G, D = G.dirs.find((d) => d.site === site), corr = site.corr, on = corr.onRamps.find((r) => Math.abs(r.s - site.s - ON_GORE) < 1), off = corr.offRamps.find((r) => Math.abs(r.s - site.s) < 1);
    const F = site.fx = { T0: G.T0, links: 1, G, D, offs: D.offs || [], ons: D.ons || [] }, max = (L) => Math.max(...L.map((q) => q.L));
    const V = (Q, d) => { let lo = 0, hi = Q.len.length - 1; if (d <= 0) return Math.min(22, Math.sqrt(Q.lim[0] ** 2 - 2.6 * d)); while (hi - lo > 1) { const m = (lo + hi) >> 1; if (Q.len[m] <= d) lo = m; else hi = m; } return Q.lim[lo]; };
    const cap = (Q, d, c) => { let v = Math.min(V(Q, d), this.tollCap(Q, d, c)); const w = Q.wait; if (w && d < w.d && d > w.d - 90 && this.foe(w)) v = Math.min(v, Math.max(0.2, Math.sqrt(3 * Math.max(0, w.d - d - 3)))); for (const t of Q.trail || []) if (d > t.a && d < t.b) v = Math.min(v, this.trail(Q, d, t)); return v; };
    if (off && F.offs.length) { const sp = F.T0 + this.split(F.offs); off.end = (v) => { const Q = this.linkOf(F.offs, v); return F.T0 + Q.L + (v.isPlayer ? 0 : this.tail(Q).L); }; off.apart = (v, q) => q.rampT > sp && this.linkOf(F.offs, v) !== this.linkOf(F.offs, q); off.fx = F; off.paveT = F.T0; off.len = F.T0 + Math.max(...F.offs.map((q) => q.L + this.tail(q).L)); off.vmax = (t, v) => (v ? cap(this.linkOf(F.offs, v), t - F.T0, v) : 99); }
    if (on && F.ons.length) { on.fx = F; on.paveT = F.T0; const lim = site.s + ON_GORE - 20; on.len = Math.max(RAMP_LEN, Math.min(F.T0 + Math.max(...F.ons.map((q) => q.L + this.tail(q).L)), lim)); on.gate = Math.max(RAMP_LEN, Math.min(F.T0 + max(F.ons), lim));      // gate: 돌아오는 내 차가 서는 자리
      on.vmax = (t, v) => { const Q = this.linkOf(F.ons, v || { id: 0 }), d = Q.L - (t - F.T0); return t < F.T0 ? 99 : cap(Q, d, v); }; }
  },
  /** 연결로 바깥 끝에서 건너는 길 · 국도를 따라 더 이어 달리는 자락 — { L, at(k) } k: 끝에서 나간 거리.
      ★ 연결로가 닿는 자리에서 바로 거두면 멀쩡한 길 한복판에서 차가 생기고 사라진다 */
  tail(Q) {
    if (Q.tl) return Q.tl; const G = Q.D.G, e = this.pathAt(Q, Q.on ? 0 : Q.L), h = e.hdg + (Q.on ? Math.PI : 0), cx = Math.cos(h), sy = Math.sin(h), al = cx * G.nx + sy * G.ny, [t, w] = this.TW(G, e.x, e.y);
    const mk = (L, p) => (Q.tl = { L, at: (k) => { const [x, y, z] = p(k); return { x, y, z, hdg: h }; } });
    if (Math.abs(al) > 0.97 && t > G.t0 && t < G.t1) { const s = Math.sign(al), dz = e.z - this.zX(G, t); return mk(clamp((s > 0 ? G.t1 - t : t - G.t0) - 6, 0, 700), (k) => { const [x, y] = this.W(G, t + s * k, w); return [x, y, this.zX(G, t + s * k) + dz * (1 - smoothstep(k / 60))]; }); }
    if (G.nat && G.tsite) {
      const s = G.sd, a = s * w, v = s * t - G.xO, q = G.tsite.fr.P(a + 1, v, 0), o = G.tsite.fr.P(a, v, 0), d = Math.sign((q[0] - o[0]) * cx + (q[1] - o[1]) * sy) || 1, dz = e.z - G.zp - G.nat.z(clamp(a, G.nat.a0, G.nat.a1));
      return mk(clamp((d > 0 ? G.nat.a1 - a : a - G.nat.a0) - 6, 0, 700), (k) => { const b = a + d * k, p = G.tsite.fr.P(b, v, G.nat.z(clamp(b, G.nat.a0, G.nat.a1)) + dz * (1 - smoothstep(k / 60))); return p; });
    }
    return mk(0, () => [e.x, e.y, e.z]);
  },
  /** 두 갈래가 벌어지는 자리 (T0 에서의 거리) */
  split(L) { if (L.length < 2) return 1e9; const [a, b] = L; for (let i = 0; i < a.pts.length && i < b.pts.length; i++) if (Math.hypot(a.pts[i].x - b.pts[i].x, a.pts[i].y - b.pts[i].y) > 4.5) return a.len[i]; return 1e9; },
  linkOf(L, v) { return L[(Math.imul(v.id, 2654435761) >>> 9) % L.length]; },
  /** 엇갈림에서 비켜 줄 차가 오고 있나 — 거의 선 차는 빼서 서로 기다리다 굳는 일이 없게 */
  foe(w) {
    const r = w.r || (w.r = w.foe()); if (!r) return false; const F = r.fx, Q = w.Q;
    for (const v of Q.on ? r.queue : r.out) { if (v.v < 1.5 || this.linkOf(Q.on ? F.ons : F.offs, v) !== Q) continue; const d = Q.on ? Q.L - (v.rampT - F.T0) : v.rampT - F.T0; if (d > w.a && d < w.b) return true; }
    return false;
  },
  /** 엇갈리는 길에서 나보다 앞선 차 뒤에 붙는다 */
  trail(Q, d, w) {
    const A = w.Q, r = w.r || (w.r = w.of()); if (!r) return 99; const F = r.fx, p = this.pathAt(Q, d), c = Math.cos(p.hdg), s = Math.sin(p.hdg); let m = 99;
    for (const v of A.on ? r.queue : r.out) {
      if (this.linkOf(A.on ? F.ons : F.offs, v) !== A) continue; const e = A.on ? A.L - (v.rampT - F.T0) : v.rampT - F.T0; if (e < w.lo || e > w.hi) continue;
      const q = this.pathAt(A, e), dx = q.x - p.x, dy = q.y - p.y, al = dx * c + dy * s; if (al > 0 && al < 90 && Math.abs(dx * s - dy * c) < 7) m = Math.min(m, al < v.len + 4 ? Math.max(0.5, v.v * 0.6) : Math.sqrt(v.v * v.v + 3.4 * (al - v.len - 4)));
    }
    return m;
  },
  /** 모의 램프 차의 자리 — 기본 램프 위면 null */
  rampPose(v, corr) {
    const r = v.onRamp || v.offRamp, F = r && r.fx; if (!F) return null; if (!F.links) return this.sitePose(v, corr);
    if (v.rampT <= F.T0) return null;
    const Q = this.linkOf(v.onRamp ? F.ons : F.offs, v), d = v.onRamp ? Q.L - (v.rampT - F.T0) : v.rampT - F.T0, K = this.tail(Q), out = v.onRamp ? -d : d - Q.L; if (out > K.L) return { hide: true };
    // 앞 범퍼와 뒷바퀴 자리를 따로 길 위에 놓고 잇는다 — 앞자리의 방향으로만 세우면 굽은 데서 긴 차의 뒤가 옆 차로로 돌아 나간다
    const G = Q.D.G, sh = G.toll ? this.tollShift(Q, v) : Q.gate ? this.gateShift(Q, v) : null, at = (e) => { const k = Q.on ? -e : e - Q.L; if (k > 0) return K.at(k); const p = this.pathAt(Q, e); if (e < 0) { p.x += Math.cos(p.hdg) * e; p.y += Math.sin(p.hdg) * e; } if (sh) { const o = sh(e); p.x += Math.sin(p.hdg) * o; p.y -= Math.cos(p.hdg) * o; } return p; };
    const to = (p, e) => { const q = at(e), l = Math.hypot(p.x - q.x, p.y - q.y); p.hdg = Math.atan2(p.y - q.y, p.x - q.x); p.pitch = Math.atan2(p.z - q.z, Math.max(0.5, l)); return p; };
    const al = v.isPlayer ? 1 : clamp((v.onRamp ? Math.min(K.L - out, r.len - v.rampT) : K.L - out) / 50, 0, 1);
    if (v.cls !== 'truck') { const p = to(at(d), d - Math.max(2, v.len * 0.78)); p.al = al; return p; }
    const p = to(at(d), d - 4.7); p.tr = to(at(d - 4.7), d - 14.3); p.tr.off = 4.7; p.al = al; return p;      // 트레일러는 연결핀에서 꺾여 제 길을 따라온다
  },
  /** 요금소 — 차마다 고른 차로로 벌어졌다 모인다 (칠한 차로와 같은 식). 두 방향의 차가 차로를 나눠 써서 엇갈리지 않는다 */
  tollShift(Q, v) {
    const G = Q.D.G, T = this.TOLL, g = this.tollGeom(), sd = v.onRamp ? 1 : -1, near = Q.D.sg === G.sd, k = !near ? 0 : !this.tollCash(v, true) ? 1 : sd < 0 ? 2 + (v.id & 1) : 2, c = this.LANE2[near ? 1 : 0];
    return (e) => { const q = this.pathAt(Q, clamp(e, 0, Q.L)), [t, w] = this.TW(G, q.x, q.y), a = G.sd * t - G.xO; if (Math.abs(w) > 9 || a < T.v0 - 92 || a > T.v0 + 92) return 0; return (g.mid(sd, k)(a) - c) * g.go(a, k); };
  },
  pathAt(P, d) {
    let lo = 0, hi = P.len.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P.len[m] <= d) lo = m; else hi = m; }
    const a = P.pts[lo], b = P.pts[hi], f = clamp((d - P.len[lo]) / Math.max(1e-6, P.len[hi] - P.len[lo]), 0, 1);
    let e = Math.atan2(b.dy, b.dx) - Math.atan2(a.dy, a.dx); if (e > Math.PI) e -= TAU; else if (e < -Math.PI) e += TAU;
    return { x: lerp(a.x, b.x, f), y: lerp(a.y, b.y, f), z: lerp(a.z, b.z, f) + 0.04, hdg: Math.atan2(a.dy, a.dx) + e * f };
  },
  /** 건너는 길의 배경 차 — 차로마다 같은 속도라 앞지르지 않는다. ★ 연결로 차가 쓰는 차로에는 두지 않는다(겹친다) */
  crossCars(G) {
    const rng = new RNG(Math.round(G.key) * 31 + 7), cars = [], X = G.X;
    for (const side of [1, -1]) for (const lane of G.bg || []) {
      const v0 = X.v[lane], span = G.t1 - G.t0, hw = G.kind === 'jct'; let ph = rng.range(0, 60);
      while (ph < span) { const r = rng.next(), v = new Vehicle().init(r < 0.78 ? 'car' : r < 0.93 ? 'truck' : 'bus', rng, { limit: 100 }); v.jx = { side, w: side * this.xL(G, lane), v0, ph }; cars.push(v); ph += v.len + rng.range(hw ? 45 : 60, hw ? 200 : 260); }
    }
    return cars;
  },
  drawCross(G) {
    if (!G.cars.length) return; const T = this.sc.time || performance.now() / 1000, span = G.t1 - G.t0;
    for (const v of G.cars) {
      const q = v.jx, s = ((q.ph + q.v0 * T) % span + span) % span, t = q.side > 0 ? G.t1 - s : G.t0 + s, al = clamp(Math.min(s, span - s) / 60, 0, 1), p = this.W(G, t, q.w), z = this.zX(G, t) + 0.03, dep = Render.depth(p[0], p[1], z); if (dep < 1 || dep > Render.drawDist) continue;
      v.pose = { x: p[0], y: p[1], z, hdg: Math.atan2(G.ny, G.nx) + (q.side > 0 ? Math.PI : 0), pitch: Math.atan((this.zX(G, t) - this.zX(G, t + q.side * v.len * 0.8)) / (v.len * 0.8)) }; v.pose.al = al; v.v = q.v0; v.a = 0; Scene.vehicle(this.ctx, v, this.sc.corrA, this.sc);
    }
  },

  /* ---------- 그리기 ---------- */
  /** 구워 둘 조각들 */
  icItems(G, out) {
    for (let t = Math.floor(G.t0 / 400) * 400; t < G.t1; t += 400) { const a = Math.max(t, G.t0), b = Math.min(t + 400, G.t1); if (b - a < 1) continue; const m = this.W(G, (a + b) / 2, 0); out.push({ key: `jx${G.key}:${t}`, c: [m[0], m[1], this.zX(G, (a + b) / 2)], r: 225, lod: [[330, 200], [1e9, 1000]], build: () => this.crossRoad(G, a, b) }); }
    for (const s of G.strips) { let a = 1e9, b = -1e9, c = 1e9, d = -1e9, z = 0; for (const p of s.pts) { a = Math.min(a, p.x); b = Math.max(b, p.x); c = Math.min(c, p.y); d = Math.max(d, p.y); z += p.z / s.pts.length; } out.push({ key: `jr${G.key}:${s.id}`, c: [(a + b) / 2, (c + d) / 2, z], r: Math.hypot(b - a, d - c) / 2 + 20, lod: [[300, 200], [1e9, 1000]], build: () => this.icStrip(G, s) }); }
    for (const g of G.gates || []) out.push({ key: 'jg' + g.id, c: [g.x, g.y, g.z + 4], r: 50, lod: [[260, 180], [640, 450], [1e9, 1000]], build: (D) => this.icGate(G, g, D) });
    (G.heads || []).forEach((h, i) => { const p = this.W(G, h.D.sg * h.x, 0); out.push({ key: `jh${G.key}:${i}`, c: [p[0], p[1], this.zX(G, h.D.sg * h.x)], r: 60, far: 900, lod: [[1e9, 300]], build: (d) => this.icHead(G, h, d) }); });
  },
  jct(site) {
    const G = site.G; if (!G || this._crossDone.has(G.key)) return; this._crossDone.add(G.key); if (Math.hypot(G.cx - Render.cx, G.cy - Render.cy) > 3200) return;
    this.crossRoad(G); for (const s of G.strips) this.icStrip(G, s); for (const g of G.gates || []) this.icGate(G, g, Render.distTo([g.x, g.y, g.z])); this.drawCross(G);
  },
  /** 본선 위를 넘는 자리인가 */
  overMain(G, p) { if (Math.abs(p.t) > 90 || Math.abs(p.w) > 420) return false; const q = this.onMain(G, p.x, p.y); return q.lat < Math.min(G.c0 - 15, q.E + 5) && p.z - q.g.z > 4; },
  /** (x, y) 를 본선에 내린다 — g: 그 자리의 본선, lat: 옆거리, E: 포장 끝 */
  onMain(G, x, y) {
    const rd = this.road, c = G.dirs[0]; let s = G.key + this.TW(G, x, y)[1], g = rd.at(s); for (let k = 0; k < 3; k++) { s += (x - g.x) * Math.cos(g.hdg) + (y - g.y) * Math.sin(g.hdg); g = rd.at(clamp(s, 0, rd.L || s)); }
    return { g, s, lat: Math.abs((x - g.x) * Math.sin(g.hdg) - (y - g.y) * Math.cos(g.hdg)), E: g.med + this.edgeU(c.corr, c.S + c.sg * (s - G.key)) + 1 };
  },
  /** 본선 흙둑이 그 자리에 만든 높이 — 둑 곁을 달리는 연결로는 골짜기 바닥이 아니라 둑에서 잰다 */
  mainFill(G, x, y) { const q = this.onMain(G, x, y); return q.lat > 90 || this.road.structAt(q.s) ? -1e9 : q.g.z - 0.5 - Math.max(0, q.lat - q.E - 3) / 1.7; },
  icStrip(G, s) {
    const P = s.pts, over = (p) => this.overMain(G, p);
    this.strip(P, 0, 0, { id: s.id, step: Render.rec && Render.rec.D > 500 ? 3 : 1, par: [1, 1], markSkip: (i, sd) => { const k = sd > 0 ? 1 : 0; return P[i].nm[k] || P[i + 1].nm[k]; }, parSkip: (i, k) => { const a = P[i].nb[k], b = P[i + 1].nb[k]; return a === 1 || b === 1 || (a && b); },      // 2 는 요금소가 넓힌 쪽 — 양 끝이 다 넓혀진 칸에서만 비킨다
      bridge: (i) => over(P[i]) || over(P[i + 1]), noPier: (i) => over(P[i]), dash: s.dash ? (i) => s.dash(P[i]) : null }, 0);
  },
  /** 신호 교차로 — 정지선 · 건널목 · 화살표 · 신호등 */
  icHead(G, h, d) {
    const s = h.D.sg, E = this.xE(G, 0), m = h.on ? 1 : -1, x = h.x, F = { P: (a, v, z) => { const p = this.M(G, s * v, s * a), z0 = this.zX(G, s * v); return [p[0], p[1], z0 + (z || 0) + (Math.abs(a) > E ? zr(a) : 0)]; }, H: () => G.hdg + (s < 0 ? Math.PI : 0) };
    const L = G.links.find((q) => q.D === h.D && q.on === h.on && q.id[1] === 'o'), zr = (a) => { let b = 1e9, z = 0; for (const p of L.pts) { const e = Math.abs(p.ly - a) + (Math.abs(p.lx - x) > 9 ? 99 : 0); if (e < b) { b = e; z = p.z; } } return z - this.zX(G, s * x); }, WH = '#eceee6', near = d < 400;
    const asph = this.tone('#2f3034', '#4e4f53'); Render.grain = !!Render.gpuFog;      // 왼쪽 모서리 — 건너는 길과의 사이를 둥글게 메운다
    for (let k = 0; k < 6; k++) { const R = 9, p = (j) => { const t = Math.PI / 2 * j / 6; return [m * (E - 0.3 + R - R * Math.sin(t)), x - 5.7 - R + R * Math.cos(t)]; }, A = p(k), B = p(k + 1); Scene.quad(F.P(A[0], A[1], -0.02), F.P(B[0], B[1], -0.02), F.P(m * (E - 0.4), B[1], -0.02), F.P(m * (E - 0.4), A[1], -0.02), Scene.haze(asph, d)); }
    for (let k = 0; k < 8; k++) {      // 우회전 길이 벌어지는 사이 — 비워 두면 건널목이 풀밭 위에 놓인다
      const y0 = this.xL(G, 1), p = (j) => { const y = lerp(E - 0.4, y0 + 14, j / 8), q = y0 + 14 - y; return [m * y, x + 16 - Math.sqrt(Math.max(0, 196 - q * q))]; }, A = p(k), B = p(k + 1);
      Scene.quad(F.P(A[0], x - 2.2, -0.04), F.P(B[0], x - 2.2, -0.04), F.P(B[0], B[1], -0.04), F.P(A[0], A[1], -0.04), Scene.haze(asph, d));
    }
    Render.grain = false; if (!near) return;
    for (let v = x - 5.2; v < x + 1.8; v += 1.15) this.stroke(F, m * (E + 1.6), v, m * (E + 5.2), v, 0.55, WH, d);
    if (!h.on) { this.stroke(F, -(E + 7), x - 5.3, -(E + 7), x + 1.8, 0.45, WH, d); for (const y of [E + 20, E + 45]) { this.arrowMark(F, -y, x, 0, d); this.arrowMark(F, -y, x - 3.6, 0, d); } }
    const K = this.rigid(F, 0, x, 0), sig = (px, py, dx, dy, go) => { K.box(px, py, -0.8, 0.3, 0.3, 7.4, '#8d949a', d); K.box(px + dx * 3, py + dy * 3, 6.3, Math.abs(dx) * 6 + 0.18, Math.abs(dy) * 6 + 0.18, 0.18, '#8d949a', d); const cx = px + dx * 5.4, cy = py + dy * 5.4, ex = dx ? 1 : 0; K.box(cx, cy, 5.55, ex ? 2.1 : 0.4, ex ? 0.4 : 2.1, 0.72, '#17191b', d); (go ? ['#4a1713', '#5a4a14', '#2fd46a'] : ['#ff4334', '#5a4a14', '#174d2c']).forEach((c, i) => K.box(cx + (ex ? (i - 1) * 0.64 : 0), cy + (ex ? 0 : (i - 1) * 0.64), 5.72, ex ? 0.4 : 0.46, ex ? 0.46 : 0.4, 0.4, c, d)); };
    if (!h.on) { sig(E + 1.6, 4.5, 0, -1, false); sig(-(E + 1.4), 17, 1, 0, true); sig(E + 1.4, -21, -1, 0, true); }
  },
  /** 건너는 길의 다리 계획 — 5 m 칸마다. 본선 위는 무조건 다리 (hwyfx.js decks) */
  crossPlan(G) {
    const key = this.road.hg || this.road; if (G._dk && G._dk.key === key) return G._dk;
    const t0 = Math.floor(G.t0 / 5) * 5, n = Math.ceil((G.t1 - t0) / 5) + 1, h = [], lo = [], T = (i) => clamp(t0 + i * 5, G.t0, G.t1);
    for (let i = 0; i < n; i++) { const t = T(i), z = this.zX(G, t); lo[i] = 1e9; h[i] = this.lift([-this.xW(G, t, -1), 0, this.xW(G, t, 1)].map((w) => { const p = this.W(G, t, w), g = this.ground(p[0], p[1]); lo[i] = Math.min(lo[i], g); return z - g; })); }
    const br = this.decks(h, (i) => Math.abs(T(i) + 2.5) < G.c0 + 14, 5), ends = [], piers = []; let last = null;
    for (let i = 0; i < n; i++) {
      const L = i > 0 && br[i - 1], R = i < n - 1 && br[i], t = T(i); if (!L && !R) { last = null; continue; }
      if (L !== R && i > 0 && i < n - 1) { const s = R ? 1 : -1; let k = i; for (let q = 0; q < 3 && h[k] < 1.6 && k + s > 0 && k + s < n - 1; q++) k += s; ends.push([T(k), lo[k]]); last = t; continue; }
      if (last == null) last = t - 16;
      if (t - last < 32 || Math.abs(t) < 24) continue;
      const a = this.xW(G, t, -1), b = this.xW(G, t, 1), top = this.zX(G, t) - 1.8, ws = this.pierPlan((w) => { const p = this.W(G, t, w); return [p[0], p[1], top]; }, a + b > 18 ? [-(a - 4), 0, b - 4] : [-(a - 2.5), b - 2.5], top, 1.8, 'x' + G.key); if (ws) { piers.push([t, ws]); last = t; }
    }
    return G._dk = { key, t0, br, ends, piers };
  },
  /** 건너는 길 — 노면 · 노면 표시 · 중앙분리대 · 난간 · 교량(거더 · 교각) */
  crossRoad(G, ta0, tb0) {
    const X = G.X, night = this.sc.timeOfDay === 'night', P3 = (t, w, dz) => { const p = this.W(G, t, w); return [p[0], p[1], this.zX(G, t) + (dz || 0)]; }, st = [], K = this.crossPlan(G);
    const T0 = ta0 == null ? G.t0 : ta0, T1 = tb0 == null ? G.t1 : tb0, cs = Render.rec && Render.rec.D > 500 ? 20 : 5, att = (side, t) => G.att[side].has(Math.floor(t / 5)), hw = G.kind === 'jct';
    for (let t = T0; t < T1 - 0.1;) { st.push(t); const e = Math.abs(t) < 900 ? cs : 20; t = (Math.floor(t / e + 1e-6) + 1) * e; } for (const m of G.gore) for (const t of [m.a, m.b]) if (t > T0 + 0.1 && t < T1 - 0.1) st.push(t); st.push(T1); st.sort((p, q) => p - q);
    for (let i = 0; i + 1 < st.length; i++) {
      const ta = st[i], tb = st[i + 1], tm = (ta + tb) / 2; if (tb - ta < 0.01) continue; const pm = P3(tm, 0), d = Math.max(1, Render.distTo(pm)), dep = Render.depth(pm[0], pm[1], pm[2]); if (dep < -40 || dep > Render.drawDist + 200) continue;
      const white = Scene.haze(night ? '#eceade' : '#f2f2ec', d), yel = Scene.haze('#e2b93b', d), conc = Scene.haze('#cfcdc4', d), deck = Scene.haze('#a9a69d', d), fillC = Scene.haze('#6d7f4b', d);
      /** 네 모서리의 가로 자리가 다를 수 있는 판 — [ta 안, tb 안, tb 바깥, ta 바깥] */
      const F4 = (t0, t1, a0, a1, b1, b0, dz, col) => Scene.quad(P3(t0, a0, dz), P3(t1, a1, dz), P3(t1, b1, dz), P3(t0, b0, dz), col);
      let isBr = 0; for (let k = Math.floor((ta - K.t0) / 5 + 1e-6); K.t0 + k * 5 < tb - 0.01; k++) isBr |= K.br[k] || 0;
      const gap = G.gaps.some((g) => Math.abs(g[0] - tm) < g[1]), nL = Math.floor(this.xN(G, tm) + 0.12);
      const cc = isBr && !gap;      // 교차로 안은 다리 위라도 아스팔트 — 콘크리트로 두면 겹친 연결로에 잘려 모난 얼룩이 됐다
      const asph = cc ? Scene.haze(shade(Scene.pal.conc, 0.97 + ihash(Math.floor(ta / 6)) * 0.06), d) : Scene.roadTone(ta, d), shoulder = Scene.haze(cc ? shade(Scene.pal.conc, 0.95) : shade(Scene.pal.road, 0.86), d);
      const edge = (w0, w1, wid, col) => { if (cc && d < 400) { const e = wid / 2 + 0.08; Render.layer = 1; F4(ta, tb, w0 - e, w1 - e, w1 + e, w0 + e, 0.03, HwyTunnel.edge(Scene.pal, d)); Render.layer = 2; } F4(ta, tb, w0 - wid / 2, w1 - wid / 2, w1 + wid / 2, w0 + wid / 2, 0.03, col || white); };      // 콘크리트 위에서는 어두운 테두리를 먼저
      const wide = [];
      for (const side of [1, -1]) {
        const at = att(side, tm), Wa = this.xW(G, ta, side), Wb = this.xW(G, tb, side), la = Wa - X.SHO, lb = Wb - X.SHO, gore = G.gore.find((q) => q.side === side && tm > q.a && tm < q.b), tap = G.tap.some((q) => q[0] === side && tm > q[1] && tm < q[2]), ax = this.xA(G, tm, side), base = this.xE(G, tm) - X.SHO; wide.push(Wa, Wb);
        Render.grain = !!Render.gpuFog; F4(ta, tb, 0, 0, side * lb, side * la, 0, asph); F4(ta, tb, side * la, side * lb, side * Wb, side * Wa, 0, at || gore || tap ? asph : shoulder); Render.grain = false;
        Render.layer = 2;
        if (d < 900 && !gap) {
          if (X.bar) edge(side * (X.L1 - 0.15), side * (X.L1 - 0.15), 0.14); else { const w = side * (X.med ? 0.42 : 0.215); edge(w, w, 0.15, yel); }
          const dash = (w, wid, on, per) => { for (let k = Math.floor(ta / per); k * per < tb; k++) { if (Math.min(k * per + on, G.t1) - Math.max(k * per, G.t0) < on / 2) continue; const p = Math.max(ta, k * per), q = Math.min(tb, k * per + on); if (q > p) { if (cc && d < 400) { Render.layer = 1; F4(p, q, side * w - wid / 2 - 0.08, side * w - wid / 2 - 0.08, side * w + wid / 2 + 0.08, side * w + wid / 2 + 0.08, 0.03, HwyTunnel.edge(Scene.pal, d)); Render.layer = 2; } F4(p, q, side * w - wid / 2, side * w - wid / 2, side * w + wid / 2, side * w + wid / 2, 0.03, white); } } };      // 자리로 끊는다 — 단면 간격으로 끊으면 먼 데서 실선이 됐다
          for (let k = 1; k < nL; k++) if (!gore || Math.abs(X.L1 + k * X.LW - gore.B(tm)) > 0.5) dash(X.L1 + k * X.LW, 0.15, hw ? 8 : 5, hw ? 20 : 13);
          // 부가차로와 나뉘는 굵고 짧은 점선 — 벌어지는 동안은 연결로가 제 선을 긋는다
          if (ax > 0.35 && !gore) dash(base, 0.3, 3, 6);
          // 좁아지는 구간은 연결로의 바깥 실선 하나만 — 점선까지 그으면 두세 줄로 겹친다
          if (gore) {
            const b0 = gore.B(ta), b1 = gore.B(tb), I = (t) => this.goreAt(gore, t), Q = (t, w, z) => { const p = this.W(G, t, side * w); return [p[0], p[1], z + 0.035]; }, i0 = I(ta), i1 = I(tb), W2 = 0.09;
            edge(side * b0, side * b1, 0.18); Scene.quad(Q(ta, i0[0] - W2, i0[1]), Q(tb, i1[0] - W2, i1[1]), Q(tb, i1[0] + W2, i1[1]), Q(ta, i0[0] + W2, i0[1]), white);
            if (d < 600) for (let k = Math.ceil(ta / 4); k * 4 < tb; k++) {      // 꼭짓점이 모이는 쪽을 보는 갈매기 빗금
              const t = k * 4, b = gore.B(t) + 0.22, r = I(t), w = r[0] - 0.22 - b, z0 = this.zX(G, t); if (w < 0.35 || (t - gore.tip) * gore.dt > -1 || t < gore.a || t > gore.b || t + gore.dt * 0.7 > gore.b || t + gore.dt * 0.7 < gore.a) continue; const m = b + w / 2, u = t + gore.dt * w * 0.6, h = gore.dt * 0.7, zm = (z0 + r[1]) / 2;
              Scene.quad(Q(t, b, z0), Q(t + h, b, z0), Q(u + h, m, zm), Q(u, m, zm), white); Scene.quad(Q(t, b + w, r[1]), Q(t + h, b + w, r[1]), Q(u + h, m, zm), Q(u, m, zm), white);
            }
          } else if (!tap) { if (at) { if (ax <= 0.35 && !(G.three && (tm < G.t0 + 6 || tm > G.t1 - 6))) dash(base, 0.3, 3, 6); } else edge(side * la, side * lb, 0.18); }
          if (ax > 0.97 && d < 500) this.auxArrow(G, side, ta, tb, P3, white);
        }
        Render.layer = 0;
        // 갈라지는 머리의 자투리 칸은 옆 칸을 따른다 — 1 m 짜리 난간 조각이 길 위에 홀로 섰다
        const e0 = P3(ta, side * Wa), e1 = P3(tb, side * Wb), open = G.op[side].has(Math.floor((G.three ? clamp(tm, G.t0 + 5, G.t1 - 5) : tm) / 5)) || G.tap.some((q) => q[3] && q[0] === side && tm > q[1] && tm < q[2]) || gap && G.heads.some((h) => Math.abs(h.D.sg * h.x - tm) < 13 && Math.sign(h.D.sg * (h.on ? 1 : -1)) === side);
        if (isBr) {
          Scene.quad([e0[0], e0[1], e0[2] - 1.8], [e1[0], e1[1], e1[2] - 1.8], e1, e0, deck);
          if (!open) this.parapet(e0, e1, P3(ta, side * (Wa - 0.32)), P3(tb, side * (Wb - 0.32)), conc);
        } else {
          const g0 = this.ground(e0[0], e0[1]), g1 = this.ground(e1[0], e1[1]);
          if (!this.road.hg) { if (e0[2] > g0 + 0.05 || e1[2] > g1 + 0.05) { const f0 = P3(ta, side * (Wa + Math.max(0, e0[2] - g0) * 1.5 + 0.6)), f1 = P3(tb, side * (Wb + Math.max(0, e1[2] - g1) * 1.5 + 0.6)); f0[2] = this.ground(f0[0], f0[1]) - 0.2; f1[2] = this.ground(f1[0], f1[1]) - 0.2; Scene.quad(e0, e1, f1, f0, fillC); } }
          else if (!open) this.shoulder(e0, e1, g0, g1, true, d);
        }
      }
      if (X.bar) { for (const w of [-0.3, 0.3]) Scene.quad(P3(ta, w), P3(tb, w), P3(tb, w, 0.9), P3(ta, w, 0.9), conc); F4(ta, tb, -0.3, -0.3, 0.3, 0.3, 0.9, conc); }
      if (X.med) this.medWall((t, w, z) => P3(t, w, z), ta, tb, d);      // 요금소 접속로 — 두 방향이 나란한 내내 막는다
      if (isBr) F4(ta, tb, -wide[2], -wide[3], wide[1], wide[0], -1.8, deck);
    }
    const H = Math.atan2(G.fy, G.fx), dOf = (p) => Math.max(1, Render.distTo(p));
    if (G.sd && G.three) {      // 갈라지는 머리 — 두 연결로 사이를 따라 안쪽 난간이 서는 데까지 잇는다. 이을 것이 없을 때만 충격흡수시설로 끝낸다
      const e = -G.sd, t = e < 0 ? G.t0 : G.t1; if (t >= T0 - 0.1 && t <= T1 + 0.1) { const L = this.headMed(G), P = (i, w, z) => [L[i][0] + L[i][3] * w, L[i][1] + L[i][4] * w, L[i][2] + z], d = dOf(P3(t, 0)), br = K.br[clamp(Math.floor((t + e * -2 - K.t0) / 5), 0, K.br.length - 1)], conc = Scene.haze('#cfcdc4', d); for (let i = 0; i + 1 < L.length; i++) this.medWall(P, i, i + 1, d);
        // 머리와 연결로 난간 사이의 빈칸 — 바깥은 난간으로 잇고, 안쪽은 벌어진 두 난간을 가로로 막는다
        for (const c of L.rails || []) for (let i = 0; i + 1 < c.length; i++) { const [a, a1] = c[i], [b, b1] = c[i + 1]; if (br) this.parapet(a, b, a1, b1, conc); else this.shoulder(a, b, this.ground(a[0], a[1]), this.ground(b[0], b[1]), true, d); }
        if (L.cap && br) this.parapet(...L.cap, conc);
        if (!L.length) this.medNose((a, w, z) => P3(a, w, z), t, e, d); }
    }
    for (const [t, g] of K.ends) if (t >= T0 && t < T1) { const a = this.xW(G, t, 1), b = this.xW(G, t, -1), p = P3(t, (a - b) / 2); this.abutment(p[0], p[1], p[2], g, H + Math.PI / 2, a + b - 0.1, dOf(p)); }
    for (const [t, ws] of K.piers) if (t >= T0 && t < T1) this.pierDraw((w) => P3(t, w), ws, this.zX(G, t) - 1.8, H + Math.PI / 2, 1.8, 'x' + G.key, dOf(P3(t, 0)), '#b9b6ad');
  },
  /** 머리 너머의 중앙분리대 — 두 연결로 안쪽 가장자리의 한가운데 [x, y, z, 옆 x, 옆 y] */
  headMed(G) {
    if (G.hm) return G.hm; const L = G.hm = [], A = G.strips.find((s) => /f[sd]-?1$/.test(s.id)), B = G.strips.find((s) => /n[ld]-?1$/.test(s.id)), h = G.sd > 0 ? G.t0 : G.t1; if (!A || !B) return L;
    const edge = (p) => this.side(p, -this.wL(p)), T = (p) => this.TW(G, p.x, p.y), by = (s) => { let b = 1e9, k = 0; s.pts.forEach((p, i) => { const [t, w] = T(p), d = Math.abs(t - h) + Math.abs(w) * 0.5; if (d < b) { b = d; k = i; } }); return k; };
    const a0 = by(A), b0 = by(B), out = (s, k) => (Math.abs(T(s.pts[Math.max(0, k - 3)])[0]) > Math.abs(T(s.pts[Math.min(s.pts.length - 1, k + 3)])[0]) ? -1 : 1), da = out(A, a0), db = out(B, b0);
    let m = [...this.W(G, h, 0), this.zX(G, h)], j = b0; L.push(m);
    for (let i = a0; A.pts[i] && L.length < 24; i += da) {
      const p = A.pts[i], u = edge(p); if (Math.abs(T(p)[0]) < Math.abs(h) + 1.5) continue;
      const gap = (q) => { const v = edge(q); return Math.hypot(v[0] - u[0], v[1] - u[1]); }; while (B.pts[j + db] && gap(B.pts[j + db]) < gap(B.pts[j])) j += db;
      const q = B.pts[j], v = edge(q), free = !p.nb[0] && !q.nb[0]; if (L.length < 2 && free) { L.length = 0; break; }
      L.push([(u[0] + v[0]) / 2, (u[1] + v[1]) / 2, (p.z + q.z) / 2]); if (!free) continue;
      const g = Math.hypot(u[0] - v[0], u[1] - v[1]); if (g > 0.7) { const n = L[L.length - 2], x = L[L.length - 1], l = Math.hypot(n[0] - x[0], n[1] - x[1]) || 1, ex = (n[0] - x[0]) / l * 0.32, ey = (n[1] - x[1]) / l * 0.32; L.cap = [[u[0], u[1], p.z], [v[0], v[1], q.z], [u[0] + ex, u[1] + ey, p.z], [v[0] + ex, v[1] + ey, q.z]]; }
      break;
    }
    L.rails = []; for (const [s, k, d] of [[A, a0, da], [B, b0, db]]) {
      const sw = Math.sign(T(s.pts[k])[1]) || 1, W = this.xW(G, h, sw), R = (w) => [...this.W(G, h, sw * w), this.zX(G, h)], c = [[R(W), R(W - 0.32)]]; if (!s.pts[k].nb[1]) continue;      // 연결로가 제 난간을 이미 세운 머리는 그대로
      for (let i = k; s.pts[i] && c.length < 9; i += d) { const p = s.pts[i]; if (Math.abs(T(p)[0]) < Math.abs(h) + 0.4) continue; const o = (w) => [...this.side(p, this.wR(p) - w).slice(0, 2), p.z]; c.push([o(0), o(0.32)]); if (!p.nb[1]) { L.rails.push(c); break; } }
    }
    L.forEach((p, i) => { const a = L[Math.max(0, i - 1)], b = L[Math.min(L.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; p[3] = -(b[1] - a[1]) / l; p[4] = (b[0] - a[0]) / l; }); return L;
  },
  /** 부가차로의 화살표 — 가속차로는 왼쪽으로 합류, 감속차로는 오른쪽으로 진출. 60 m 마다 */
  auxArrow(G, side, ta, tb, P3, col) {
    const k = Math.floor(tb / 60); if (k === Math.floor(ta / 60)) return; const t = k * 60, a = G.ax.filter((q) => q.side === side && q.dir * t > q.x0 + q.w0 + 15 && q.dir * t < q.x1 - 25)[0]; if (!a) return;
    const fw = -side, m = a.dir * fw, w = this.xE(G, t) - G.X.SHO + G.X.LW / 2, P = (l, r) => P3(t + fw * l, side * (w + r), 0.03), Q = (...p) => Scene.quad(...p, col);      // m > 0: 가속차로(차도 진행 = 바깥쪽)
    const s = m > 0 ? -1 : 1; Q(P(-3, -0.09), P(0.6, -0.09), P(0.6, 0.09), P(-3, 0.09)); Q(P(0.6, -0.09), P(2.2, s * 0.62 - 0.09), P(2.2, s * 0.62 + 0.09), P(0.6, 0.09)); Q(P(1.9, s * 0.95), P(3.3, s * 0.92), P(3.3, s * 0.92), P(2.0, s * 0.3));
  },
  /** 고리 안과 마름모 모서리의 나무 — [t, w, 높이] */
  icTrees(G) {
    const L = []; for (const [D, x, y, R] of G.ring || []) for (let k = 0; k < 26; k++) { const a = k * 2.4, r = Math.sqrt((k + 0.5) / 26) * (R - 15), h = ihash(k * 7 + Math.round(Math.abs(y))); L.push([D.sg * (x + r * Math.cos(a)), D.sg * (y + r * Math.sin(a)), 4.5 + 4 * h]); }
    return L;
  },
});
