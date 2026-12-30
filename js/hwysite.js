/* =============================================================================
   hwysite.js — 요금소 · 휴게소 (hwyfx.js 의 HwyFx 에 붙는다. 나들목 · 분기점의 길은 hwyic.js)

   길부터 놓는다. 진출 · 진입 램프는 끝까지 나란히 가지 않고 중간(REST_T0)에서 갈라져
     휴게소   녹지를 비스듬히 건너 주차장 앞 통로로 들어가고, 차마다 빈칸 하나에 선다
   모의 램프 차(traffic.js)는 rampT 를 이 길 위의 거리로 읽어 그대로 달린다(rampPose).

   국소 좌표: O(램프가 본선에서 가장 먼 자리) 기준 a = 진행 방향 거리, v = 본선에서 멀어지는 거리.
   ★ 휴게소의 높이는 자리마다 rampDz(RAMP_LEN − |a|) 를 따른다 — 땅 고르기(rd.benches)와 같은 식이어야 땅이 노면을 뚫지 않는다.
   ========================================================================== */
'use strict';

Object.assign(HwyFx, {
  /* 요금소 — 차로 수 · 하이패스 · 차로 폭 · 섬 폭 · 가운데 섬 반폭 · 요금소 자리 · 국도 자리(가운데선) */
  MED: 92,      // 요금소 가운데에서 중앙분리대가 끝나는 데까지 m
  TOLLY: [8.4, 6.65],      // 광장 가운데에서 하이패스 앞 문틀(전광판) · 일반 차로 신호까지 — ★ 문틀이 지붕에서 멀면 전광판이 이름판을 가린다
  LANE2: [2.15, 5.45],      // 접속로 두 차로의 가운데 — 차 · 유도 띠가 같이 쓴다
  TOLL: { nOut: 4, nIn: 3, hp: [2, 2], lane: 3.6, isl: 2.0, med: 1.0, v0: 165, vRoad: 335, hw: 7.5, half: 8.9, edge: 1.8, c: 3.8, turn: 12 },
  /* 휴게소 — 앞 통로 · 승용차 칸 줄 · 둘째 통로 · 건물 앞 줄 · 걷는 마당 · 건물 · 뒤 끝 */
  REST: { A: 125, V0: 11, V1: 78, aisle: 15.5, aS: 118, r1: 19.5, med: 24.5, r2: 26.5, aisle2: 31.5, r3: 38, walk: 43, b0: 51, b1: 73, car: [-51, 59], gap: [1.5, 9], big: [-115.6, -64], bigW: 4.3, t0: 22, t1: 40, t2: 51.5, t3: 69.5, gas: [86, 38] },

  /* ---------- 길 ---------- */
  /** 진출 · 진입 길을 만들고 모의 램프에 길이 · 속도 · 자리를 알려 준다 */
  siteBuild() {
    for (const site of this.sites) {
      if (site.inf.type !== 'rest') { this.icRamps(site); continue; }
      const corr = site.corr, on = corr.onRamps.find((r) => Math.abs(r.s - site.s - ON_GORE) < 1), off = corr.offRamps.find((r) => Math.abs(r.s - site.s) < 1);
      const F = site.fx = this.restPaths(site);
      if (off) { off.fx = F; off.len = F.T0 + F.x; off.vmax = (t, v) => Math.min(this.vZone(F.zOff, t, 1, v), v ? F.lot.cap(v, t - F.T0) : 99); off.assign = F.lot.pick; off.done = F.lot.done; }
      if (on) { on.fx = F; on.len = Math.max(RAMP_LEN, F.T0 + F.thru.L - F.x); on.vmax = (t, v) => Math.min(this.vZone(F.zOn, t, -1), v ? F.lot.cap(v, F.thru.L - (t - F.T0)) : 99); on.lot = F.lot; }
    }
  },
  /** 심은 나무 — 자리만 적어 두면 땅(terrain.js trees)이 숲 나무와 같은 솜씨로 그린다. z 가 null 이면 땅 위 */
  siteTrees() {
    const L = this.trees = [], X = this.REST, T = this.TOLL;
    for (const G of this.jx) for (const [t, w, H] of this.icTrees(G)) { const p = this.M(G, t, w); L.push({ x: p[0], y: p[1], z: null, H, a: 0, v: 0 }); }
    for (const site of this.sites) {
      if (site.inf.type !== 'rest' && !site.toll) continue;
      const F = site.fr = this.frame(site), add = (a, v, H, up) => { const p = F.P(a, v, up || 0); L.push({ x: p[0], y: p[1], z: up ? p[2] : null, H, a, v }); };
      if (site.inf.type === 'rest') {
        const [c0, c1] = X.car, [g0, g1] = X.gap;
        for (let a = c0 + 4; a < c1 - 2; a += 10) if (a < g0 - 2 || a > g1 + 2) add(a, 25.5, 4.6, 0.15);
        for (const a of [c0 - 2, c1 + 2]) for (const v of [22, 29, 40.5]) add(a, v, 4.6, 0.15);
        for (const v of [30, 60]) add(X.big[1] + 2.4, v, 4.6, 0.15);
        for (let a = -92; a <= 92; a += 11.5) add(a, 4 + 3 * Math.sin(a * 0.7), 5 + 1.4 * ihash(Math.round(a) + 400));
        for (let a = -118; a <= 118; a += 8.5) add(a, X.V1 + 6 + 2 * Math.sin(a), 6.5 + 2.5 * ihash(Math.round(a) + 77));
      } else {
        const vS = this.TV, x = -this.tollLanes().wOut - 42.5;
        for (const sd of [-1, 1]) { for (let v = vS + 6; v < T.v0 - 72; v += 11) add(sd * 15, v, 5.6 + ihash(Math.round(v * 3 + sd)) * 1.5); for (let v = T.v0 + 80; v < T.vRoad - 32; v += 11) add(sd * 15, v, 5.6 + ihash(Math.round(v * 5 + sd)) * 1.5); }
        for (let k = 0; k < 6; k++) add(x, T.v0 - 24 + k * 6.4, 5);
      }
    }
  },
  /** 속도 — 구역 [a, b, v] 안은 v, 그 앞에서는 1.3 m/s² 로 미리 줄인다. dir: t 가 느는 길(진출) 1 · 주는 길(진입) −1 */
  vZone(Z, t, dir, v) {
    let m = v && v.rampEnd ? Math.sqrt(1.4 + 1.6 * Math.max(0, v.rampEnd - t)) : 99;
    for (const [a, b, q] of Z) { const g = dir > 0 ? a - t : t - b; if (g > 0) m = Math.min(m, Math.sqrt(q * q + 2.6 * g)); else if (dir > 0 ? t <= b : t >= a) m = Math.min(m, q); }
    return m;
  },
  mkPath(pts) {
    const out = pts.map((q) => ({ x: q[0], y: q[1], z: q[2], h: q[3] || RAMP_HALF, sr: q[4] || RAMP_SH, a: q[5], v: q[6], dx: 0, dy: 0 })), len = [0];
    for (let i = 0; i < out.length; i++) {
      const a = out[Math.max(0, i - 1)], b = out[Math.min(out.length - 1, i + 1)], dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1; out[i].dx = dx / l; out[i].dy = dy / l;
      if (i) len.push(len[i - 1] + Math.hypot(out[i].x - out[i - 1].x, out[i].y - out[i - 1].y));
    }
    return { pts: out, len, L: len[len.length - 1] };
  },
  /** 국소 틀 — P(a, v, z) 세계 점 · H(a) 진행 방향. 휴게소는 본선을 따라 휘고, 요금소의 틀(hwyic.js icToll)은 곧다
      ★ 요금소까지 본선을 따라 휘게 하면 335 m 밖의 국도가 크게 굽어 산에 묻혔다(최대 22 m) */
  frame(site) {
    if (site.toll) return site.fr;
    const corr = site.corr, o = this.outer(corr, site.s), z0 = this.P(corr, o.s, o.u, o.dz)[2] + 0.03;
    const H = (a) => this.road.at(corr.roadS(o.s + a)).hdg + (corr.dir < 0 ? Math.PI : 0);
    const P = (a, v, z) => this.P(corr, o.s + a, o.u + v, corr.rampDz(RAMP_LEN - Math.abs(a)) + 0.05 + (z || 0));
    return { P, H, o, z0, corr, c0: P(0, 40, 0) };
  },
  /** 일반국도 — 교차로 둘레는 평평하고, 멀어지면 지형을 따라 경사 6 % 안에서 오르내린다. z(a): 요금소 높이와의 차 */
  natRoad(site) {
    const { P, z0 } = this.frame(site), rd = this.road, T0 = rd._terr0 || rd.terrain.bind(rd), T = this.TOLL, ds = 10, N = 60, F = 6, E = [];
    const near = (x, y) => { for (let i = 0; i < rd.n; i += 8) if (Math.abs(rd.X[i] - x) < 110 && Math.abs(rd.Y[i] - y) < 110) return true; return false; };
    const run = (sg) => {
      const g = [], z = [0]; for (let k = 0; k <= N + 5; k++) { const p = P(sg * k * ds, T.vRoad); g.push(Math.max(T0(p[0], p[1]), rd.waterZ + 1) - z0 + 0.6); }
      let n = N; for (let k = 8; k <= N; k++) { const p = P(sg * k * ds, T.vRoad); if (near(p[0], p[1])) { n = k - 2; break; } }
      for (let k = 1; k <= n; k++) { let m = 0, c = 0; for (let j = Math.max(0, k - 4); j <= k + 4; j++) { m += g[Math.min(j, g.length - 1)]; c++; } const lim = 0.6 * smoothstep((k - F) / 6); z.push(k <= F ? 0 : clamp(m / c, z[k - 1] - lim, z[k - 1] + lim)); }
      E.push(n * ds); return z;
    };
    const R = run(1), L = run(-1), at = (Z, d) => { const f = Math.min(d / ds, Z.length - 1.001), i = Math.floor(f); return lerp(Z[i], Z[i + 1], f - i); };
    const pts = []; for (let a = -E[1]; a <= E[0]; a += ds) { const p = P(a, T.vRoad, at(a < 0 ? L : R, Math.abs(a))); pts.push([p[0], p[1], p[2], 6.5, 1, a, T.vRoad]); }
    return { a0: -E[1], a1: E[0], z: (a) => at(a < 0 ? L : R, Math.abs(a)), path: this.mkPath(pts) };
  },
  /** 휴게소 — 본선 쪽 녹지를 비스듬히 건너 앞 통로로. 진입 길은 주유소에서 나와 반대로 */
  restPaths(site) {
    const { P, o, corr } = this.frame(site), X = this.REST, T0 = REST_T0, a0 = RAMP_LEN - T0, v0 = corr.rampLat(T0) - o.u, m0 = (corr.rampLat(T0 + 1) - corr.rampLat(T0 - 1)) / 2;
    const Lx = a0 - X.aS, herm = (f) => { const f2 = f * f, f3 = f2 * f; return v0 * (2 * f3 - 3 * f2 + 1) + m0 * Lx * (f3 - 2 * f2 + f) + X.aisle * (3 * f2 - 2 * f3); };
    const pt = (a, v) => { const p = P(a, v, 0); return [p[0], p[1], p[2], 0, 0, a, v]; };
    const inn = [], n = 22; for (let k = 0; k <= n; k++) inn.push(pt(-a0 + Lx * k / n, herm(k / n)));
    const outS = []; for (let k = n; k >= 0; k--) outS.push(pt(a0 - Lx * k / n, herm(k / n)));
    const main = inn.slice(); for (let a = -X.aS + 6; a <= X.aS; a += 6) main.push(pt(a, X.aisle));
    const thru = this.mkPath(main.concat(outS.slice(1))), P0 = thru.pts, dA = (a) => { let i = 1; while (i < P0.length - 1 && P0[i].a < a) i++; return lerp(thru.len[i - 1], thru.len[i], clamp((a - P0[i - 1].a) / (P0[i].a - P0[i - 1].a), 0, 1)); };
    const F = { T0, thru, x: dA(X.aS), ent: this.mkPath(inn), ext: this.mkPath(outS) }, z0 = dA(-X.aS), L = thru.L;
    F.stalls = this.restStalls().filter((q) => q.live).map((q) => ({ a: q.a, r: 5.5, v: q.v, d0: dA(q.a - 5.5) }));
    for (let k = 1; k < 12; k++) { const a = X.big[0] + X.bigW * (k + 0.5); F.stalls.push({ a, r: 8.5, v: (X.t0 + X.t1) / 2, d0: dA(a - 8.5), big: true }); }
    F.stalls.forEach((q) => { q.car = q.res = null; }); F.stalls[24].mine = true;      // 내 차가 들를 때를 위해 늘 비워 두는 칸
    F.zOff = [[T0 - 20, T0 + z0, 11], [T0 + z0, 1e9, 7]]; F.zOn = [[T0 + L - F.x, 1e9, 7]]; F.lot = this.restLot(site, F); return F;
  },
  /** 칸으로 도는 길 위의 점 — e: 통로를 벗어난 거리 (0 아래는 통로) */
  stallAt(site, q, e) {
    if (e < 0) return this.pathAt(site.fx.thru, q.d0 + e); const F = site.fr || (site.fr = this.frame(site)), arc = q.r * Math.PI / 2, h = Math.min(e, arc) / q.r;
    const a = q.a - q.r + q.r * Math.sin(h), p = F.P(a, this.REST.aisle + q.r * (1 - Math.cos(h)) + Math.max(0, e - arc), 0.03); return { x: p[0], y: p[1], z: p[2], hdg: F.H(a) - h };
  },
  /** 다 들어간 거리 — 차 길이에 맞춰 칸 한가운데 선다 */
  stallE(q, v) { return q.r * Math.PI / 2 + q.v + v.len / 2 - this.REST.aisle - q.r; },
  /** 길 위에 앞 범퍼와 뒷바퀴를 따로 놓아 세운 몸. 트레일러는 연결핀에서 꺾인다 */
  bodyOn(at, d, v) {
    const to = (p, e) => { const q = at(e), l = Math.hypot(p.x - q.x, p.y - q.y); p.hdg = Math.atan2(p.y - q.y, p.x - q.x); p.pitch = Math.atan2(p.z - q.z, Math.max(0.5, l)); return p; };
    if (v.cls !== 'truck') return to(at(d), d - Math.max(2, v.len * 0.78)); const p = to(at(d), d - 4.7); p.tr = to(at(d - 4.7), d - 14.3); p.tr.off = 4.7; return p;
  },
  /** 휴게소에 드나드는 차 — 들어온 차는 빈 칸을 골라 서고, 한참 쉬다가 뒤로 빠져나와 진입 램프로 떠난다. 빈 칸이 없으면 그대로 지나간다.
      ★ 예전에는 다음 차가 배정되면 서 있던 차를 지우고, 떠나는 차는 주유소 앞에서 새로 만들었다 — 둘 다 눈앞에서 순간이동으로 보였다 */
  restLot(site, F) {
    const corr = site.corr, T0 = F.T0, L = F.thru.L, S = F.stalls, rng = new RNG(Math.round(site.s) * 13 + corr.dir + 5), revs = []; let M = [], wait = 0;
    const off = corr.offRamps.find((r) => Math.abs(r.s - site.s) < 1), hold = (v, q) => { q.car = v; q.res = null; v.pose = this.bodyOn((e) => this.stallAt(site, q, e), this.stallE(q, v), v); v.v = v.a = v.brake = v.blink = 0; v.hazard = v.rev = false; v.rampT = 0; v.offRamp = v.onRamp = v.stall = null; v.lane = -1; };
    for (const q of S) if (!q.mine && rng.chance(0.56)) { const v = new Vehicle().init(q.big ? (rng.chance(0.62) ? 'truck' : 'bus') : 'car', rng, corr.cfg); hold(v, q); v.s = site.s + RAMP_LEN; q.t = corr.time - rng.range(0, 200); q.dw = rng.range(60, 200); }
    return {
      pick: (v) => { const L = S.filter((q) => !q.car && !q.res && !!q.big === !!v.p.heavy && (v.isPlayer ? q.mine : !q.mine)), q = L.length ? L[Math.floor(rng.next() * L.length)] : null; v.stall = q; if (q) { q.res = v; v.rampEnd = T0 + q.d0 + this.stallE(q, v); } else v.rampEnd = T0 + F.x; },
      done: (v) => { const q = v.stall; if (q) { hold(v, q); q.t = corr.time; q.dw = rng.range(60, 200); return true; } const on = corr.onRamps.find((r) => r.fx === F); if (!on) return false; corr.enterRamp(on, v, T0 + L - (v.rampT - T0), v.v, 0); return true; },
      drop: (v) => { for (const q of S) { if (q.car === v) q.car = null; if (q.res === v) q.res = null; } const i = revs.findIndex((e) => e.v === v); if (i >= 0) revs.splice(i, 1); },
      /** 통로의 앞차에 맞춘 속도 — 들어오는 차 · 떠나는 차 · 뒤로 빠지는 차가 한 통로를 쓴다 */
      cap: (v, d) => { let m = 99; for (const o of M) if (o.v !== v && (o.d > d || (o.d === d && o.v.id < v.id)) && o.b > d - 8) m = Math.min(m, o.b - d < 2 ? 0.2 : Math.sqrt(o.w * o.w + 2.8 * (o.b - d - 2))); return m; },
      step: (dt, on) => {
        M = []; for (const v of off ? off.out : []) { const d = v.rampT - T0, q = v.stall; if (d < -120 || (q && d > q.d0 + v.len + 1)) continue; if (q && d > q.d0 - 35) v.blink = 1; M.push({ v, d, b: d - v.len, w: v.v }); }
        for (const v of on.queue) { const d = L - (v.rampT - T0); if (d < L) M.push({ v, d, b: d - v.len, w: v.v }); } for (const e of revs) M.push({ v: e.v, d: e.q.d0 + 1, b: e.q.d0 - e.v.len - 1, w: 0 });
        for (let i = revs.length - 1; i >= 0; i--) {
          const e = revs[i], v = e.v; e.t += dt; if (e.t < 1.1) continue; const top = v.p.heavy ? 1.8 : 2.2; v.v = Math.min(top, v.v + 0.9 * dt, Math.sqrt(0.02 + 1.6 * e.e)); e.e -= v.v * dt;
          if (e.e > 0) v.pose = this.bodyOn((k) => this.stallAt(site, e.q, k), e.e, v); else { revs.splice(i, 1); e.q.car = null; corr.enterRamp(on, v, T0 + L - e.q.d0, 0, 0); v.v0lim = corr.cfg.limit * KMH * v.comp; }
        }
        on.hold = Math.min(on.hold, 5); wait -= dt; let q = null; const g = on.guest; if (g) { q = S.find((k) => k.car === g); if (!q) { if (corr.enterRamp(on, g, T0 + L - F.x, 3, 10)) on.guest = null; return; } }
        if (!g) { if (wait > 0) return; wait = 0.5; const busy = S.filter((k) => k.car).length > S.length * 0.86; if (on.hold <= 0 && !busy) return; }
        const old = g ? [q] : S.filter((k) => k.car && !k.car.isPlayer && corr.time - k.t > k.dw && !revs.some((e) => e.q === k)).sort((a, b) => a.t - b.t);
        for (const k of old) {
          const v = k.car, b = k.d0 - v.len - 6, f = k.d0 + 4; if ((off && off.out.some((o) => o.stall && o.stall !== k && Math.abs(o.stall.d0 - k.d0) < 14 && o.rampT - T0 > o.stall.d0 - 2)) || M.some((o) => o.d > b ? o.b < f : b - o.d < 3 + o.w * o.w / 2.6 && !(o.v.stall && o.v.stall.d0 < b - 2))) continue;
          v.rev = true; v.v = 0; revs.push({ v, q: k, e: this.stallE(k, v), t: 0 }); if (g) on.guest = null; else if (on.hold > 0) on.hold--; break;
        }
      },
    };
  },
  /** 모의 램프 차의 자리 — 이 길 위가 아니면 null (기본 램프 그대로) */
  sitePose(v, corr) {
    const r = v.onRamp || v.offRamp, F = r && r.fx; if (!F || v.rampT <= F.T0) return null;
    const d = v.onRamp ? F.thru.L - (v.rampT - F.T0) : v.rampT - F.T0, q = v.onRamp ? null : v.stall, site = q && this.sites.find((s) => s.fx === F); if (d < 0 || d > F.thru.L) return { hide: true };
    const p = this.bodyOn((e) => (q && e > q.d0 ? this.stallAt(site, q, e - q.d0) : this.pathAt(F.thru, e)), d, v), m = v.onRamp ? F.thru.L - d : d;
    if (m < 30) { const g = this.pathAt(F.thru, d), g0 = this.pathAt(F.thru, d - 1), g1 = this.pathAt(F.thru, d + 1), k = 1 - smoothstep(m / 30), pt = Math.atan2(g1.z - g0.z, 2), o = p.tr;      // 기본 램프의 자세(접선)와 이어지게 — 버스가 이음매에서 4도 홱 돌았다
      p.hdg += wrapPi(g.hdg - p.hdg) * k; p.pitch += (pt - p.pitch) * k; if (o) { o.hdg += wrapPi(g.hdg - o.hdg) * k; o.pitch += (pt - o.pitch) * k; } }
    return p;
  },
  /** 칸에 서 있는 차 */
  drawParked() {
    for (const site of this.sites) {
      const F = site.fx; if (!F || !F.stalls) continue;
      const c = F.thru.pts[F.thru.pts.length >> 1]; if (Math.hypot(c.x - Render.cx, c.y - Render.cy) > 900) continue;
      for (const q of F.stalls) if (q.car) Scene.vehicle(this.ctx, q.car, site.corr, this.sc);
    }
  },

  /* ---------- 붓 ---------- */
  /** 햇빛 셈을 거치지 않는 바닥색 — 저녁 · 밤에는 어둡게 (그냥 두면 밤에 잔디 테두리만 환했다) */
  /** 밤 색 · 낮 색 — 저녁은 그 사이 */
  tone(n, c) { const t = this.sc.timeOfDay; return t === 'night' ? n : t === 'dusk' ? (typeof n === 'number' ? lerp(n, c, 0.4) : mixHex(n, c, 0.4)) : c; },      // 색 또는 밝기 배수
  dim(c) { const t = this.sc.timeOfDay; return t === 'night' ? shade(c, 0.36) : t === 'dusk' ? shade(c, 0.7) : c; },
  /** 바깥을 보는 면 — 햇빛을 받은 색으로. c: 몸 가운데(바깥 쪽을 가른다) */
  face(pts, col, c, d) {
    const [p, q, r] = pts, ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = (Math.hypot(nx, ny, nz) || 1) * ((nx * (p[0] - c[0]) + ny * (p[1] - c[1]) + nz * (p[2] - c[2])) < 0 ? -1 : 1);
    const amb = Scene.pal.amb, k = Scene.lit(nx / l, ny / l, nz / l);
    Render.begin(); for (const t of pts) Render.add(t[0], t[1], t[2]); Render.fill(Scene.haze(shade(col, k * amb + (1 - amb) * 0.42), d));
  },
  /** WebGL 이 없을 때만 — 있으면 땅이 그린다 */
  drawTrees(F, d) { if (Render.gpuFog) return; for (const t of this.trees) if (Math.hypot(t.x - F.c0[0], t.y - F.c0[1]) < 420) this.tree(t.x, t.y, t.z == null ? this.ground(t.x, t.y) : t.z, t.H, d); },
  /** 나무 — 둥근 갓(여섯모) + 통. (x, y) 땅 높이 z */
  tree(x, y, z, H, d) {
    const r = ihash(Math.round(x * 13 + y * 7)), R = H * (0.36 + 0.08 * r), a0 = r * 6, v = 0.86 + 0.28 * ihash(Math.round(x * 3 - y * 11)), col = `#${[70 * v, 100 * v, 42 * v].map((q) => Math.round(q).toString(16).padStart(2, '0')).join('')}`, dk = shade(col, 0.74), c = [x, y, z + H * 0.62];
    Scene.box(this.ctx, x, y, z - 0.6, a0, 0.3, 0.3, H * 0.4 + 0.6, 0, '#6a5138', 1, d, true);
    const n = d < 700 ? 6 : 4, ring = (k, zz, rr) => [x + Math.cos(a0 + k * TAU / n) * rr, y + Math.sin(a0 + k * TAU / n) * rr, z + zz];
    for (let k = 0; k < n; k++) {
      const A = ring(k, H * 0.32, R * 0.62), B = ring(k + 1, H * 0.32, R * 0.62), C = ring(k + 1, H * 0.6, R), D = ring(k, H * 0.6, R), E = ring(k + 1, H * 0.86, R * 0.66), G = ring(k, H * 0.86, R * 0.66);
      this.face([A, B, C, D], dk, c, d); this.face([D, C, E, G], col, c, d); this.face([G, E, [x, y, z + H]], col, c, d);
    }
  },
  /** 세워 둔 차 — 옆모습을 폭만큼 민 몸 + 유리 + 바퀴. (x, y) 가운데 · h 방향 · kind: car · van · truck · bus */
  parkCar(x, y, z, h, kind, col) {
    const L = Render.rec && Render.rec.cars; if (!L) return; const f = ihash(Math.round(x * 3) * 31 + Math.round(y * 3)), t = kind === 'car' ? (f < 0.5 ? 'sedan' : f < 0.86 ? 'suv' : 'mini') : kind === 'van' ? (f < 0.7 ? 'van' : 'porter') : kind;
    if (t !== 'truck') { L.push([t, x, y, z, h, 0, 0, col]); return; }
    const c = Math.cos(h), s = Math.sin(h); L.push(['tractor', x + c * 5.3, y + s * 5.3, z, h, 0, 0, col]); L.push([f < 0.6 ? 'wing' : 'cont', x - c * 1.5, y - s * 1.5, z, h, 0, 0, f < 0.6 ? '#e4e6e8' : '#2f5a86']);
  },
  /** 화단 — 연석 위 잔디 [a0, a1] × [v0, v1] */
  bed(F, a0, a1, v0, v1, d, h) {
    h = h || 0.17; const n = Math.max(1, Math.ceil((a1 - a0) / 20)), cb = Scene.haze(this.dim('#c6c4bc'), d), gr = Scene.haze(this.dim('#6b8a3d'), d);
    for (let i = 0; i < n; i++) {
      const b0 = lerp(a0, a1, i / n), b1 = lerp(a0, a1, (i + 1) / n), e = 0.25, q0 = i ? b0 : b0 + e, q1 = i < n - 1 ? b1 : b1 - e;
      Scene.quad(F.P(b0, v0, h), F.P(b1, v0, h), F.P(b1, v1, h), F.P(b0, v1, h), cb);
      Scene.quad(F.P(b0, v0, 0), F.P(b1, v0, 0), F.P(b1, v0, h), F.P(b0, v0, h), cb); Scene.quad(F.P(b0, v1, 0), F.P(b1, v1, 0), F.P(b1, v1, h), F.P(b0, v1, h), cb);
      if (!i) Scene.quad(F.P(b0, v0, 0), F.P(b0, v1, 0), F.P(b0, v1, h), F.P(b0, v0, h), cb); if (i === n - 1) Scene.quad(F.P(b1, v0, 0), F.P(b1, v1, 0), F.P(b1, v1, h), F.P(b1, v0, h), cb);
      Render.layer = 1; Scene.quad(F.P(q0, v0 + e, h + 0.02), F.P(q1, v0 + e, h + 0.02), F.P(q1, v1 - e, h + 0.02), F.P(q0, v1 - e, h + 0.02), gr); Render.layer = 0;
    }
  },
  /** 바닥 한 판 — 20 m 마다 끊어 본선을 따라 휜다. ly: 겹치는 순서 */
  slab(F, a0, a1, v0, v1, col, d, ly, z) {
    const n = Math.max(1, Math.ceil(Math.abs(a1 - a0) / 20)), c = Scene.haze(col, d); Render.layer = ly || 0;
    for (let i = 0; i < n; i++) { const b0 = lerp(a0, a1, i / n), b1 = lerp(a0, a1, (i + 1) / n); Scene.quad(F.P(b0, v0, z), F.P(b1, v0, z), F.P(b1, v1, z), F.P(b0, v1, z), c); }
    Render.layer = 0;
  },
  /** 칠한 선 (a0, v0) → (a1, v1) */
  stroke(F, a0, v0, a1, v1, w, col, d) {
    const da = a1 - a0, dv = v1 - v0, l = Math.hypot(da, dv) || 1, na = -dv / l * w / 2, nv = da / l * w / 2; Render.layer = 2;
    Scene.quad(F.P(a0 + na, v0 + nv, 0.03), F.P(a1 + na, v1 + nv, 0.03), F.P(a1 - na, v1 - nv, 0.03), F.P(a0 - na, v0 - nv, 0.03), Scene.haze(col, d)); Render.layer = 0;
  },
  /** 바닥 화살표 — ang 0 = +a, 시계방향 */
  arrowMark(F, a, v, ang, d) {
    const c = Math.cos(ang), s = Math.sin(ang), p = (x, y) => F.P(a + c * x - s * y, v + s * x + c * y, 0.03), w = Scene.haze('#eceee6', d); Render.layer = 2;
    Scene.quad(p(-2.2, -0.16), p(0.6, -0.16), p(0.6, 0.16), p(-2.2, 0.16), w); Scene.tri(p(0.4, -0.62), p(2.2, 0), p(0.4, 0.62), w); Render.layer = 0;
  },
  /** 가장자리에서 땅으로 내려가는 풀 비탈 — E: [a, v, 바깥 a, 바깥 v] 점들 */
  skirt(F, E, d) {
    const g = Scene.haze(this.dim('#74863d'), d), cb = Scene.haze(this.dim('#c6c4bc'), d);
    for (let i = 0; i + 1 < E.length; i++) {
      const p = E[i], q = E[i + 1], w = 2.2;
      Scene.quad(F.P(p[0], p[1], 0), F.P(q[0], q[1], 0), F.P(q[0] + q[2] * w, q[1] + q[3] * w, -0.95), F.P(p[0] + p[2] * w, p[1] + p[3] * w, -0.95), g);
      if (d < 700) { Render.layer = 1; Scene.quad(F.P(p[0] - p[2] * 0.3, p[1] - p[3] * 0.3, 0.05), F.P(q[0] - q[2] * 0.3, q[1] - q[3] * 0.3, 0.05), F.P(q[0], q[1], 0.05), F.P(p[0], p[1], 0.05), cb); Render.layer = 0; }
    }
  },
  /** 사람 */
  person(F, a, v, col, d, z) { const p = F.P(a, v, z || 0), h = a * 1.7; Scene.box(this.ctx, p[0], p[1], p[2], h, 0.22, 0.34, 0.8, 0, '#2f3540', 1, d, true); Scene.box(this.ctx, p[0], p[1], p[2] + 0.8, h, 0.26, 0.46, 0.62, 0, col, 1, d, false); Scene.box(this.ctx, p[0], p[1], p[2] + 1.44, h, 0.22, 0.22, 0.26, 0, '#c99f7c', 1, d, false); },
  /** 파라솔 탁자 */
  parasol(F, a, v, col, d, z) {
    const p = F.P(a, v, z), c = [p[0], p[1], p[2] + 1.5], R = 1.6, H = 2.35; Scene.box(this.ctx, p[0], p[1], p[2], 0, 0.09, 0.09, H, 0, '#d9dbdc', 1, d, true); Scene.box(this.ctx, p[0], p[1], p[2] + 0.7, 0.4, 1.0, 1.0, 0.06, 0, '#f1f1ec', 1, d, false);
    for (let k = 0; k < 8; k++) { const A = k * TAU / 8, B = (k + 1) * TAU / 8; this.face([[p[0] + Math.cos(A) * R, p[1] + Math.sin(A) * R, p[2] + H - 0.45], [p[0] + Math.cos(B) * R, p[1] + Math.sin(B) * R, p[2] + H - 0.45], [p[0], p[1], p[2] + H + 0.15]], k & 1 ? '#f4f3ee' : col, c, d); }
  },
  /** 등 자리 — [a, v] */
  yardSpots(t) {
    const T = this.TOLL;
    if (t === 'rest') return [[-40, 25.5], [-12, 25.5], [22, 25.5], [50, 25.5], [-90, 45.7], [-120.5, 45.7], [-58.6, 57], [60.1, 27], [112, 24], [71, 64]];
    return [[-29, T.v0 - 34], [-29, T.v0 + 34], [23.5, T.v0 - 34], [23.5, T.v0 + 34], [12.5, T.v0 - 78], [-12.5, T.v0 + 78], [16, T.vRoad - 20], [-16, T.vRoad - 20]];
  },

  /* ---------- 휴게소 ---------- */
  /** 승용차 칸 — { row 0~2, a, v 가운데, up 앞이 건물 쪽, live 모의 차가 드나드는 칸(앞줄), ev 충전 } */
  restStalls() {
    if (this._stalls) return this._stalls;
    const X = this.REST, out = [];
    // ★ 흰 선과 같은 식으로 센다 — 두 무리를 이어 세던 때는 건널목 뒤 칸의 차가 모두 1.5 m 어긋나 선을 밟고 섰다
    for (let row = 0; row < 3; row++) for (const [p, q] of [[X.car[0], X.gap[0]], [X.gap[1], X.car[1]]]) for (let a = p + 1.25; a < q; a += 2.5) out.push({ row, a, v: [X.r1, X.r2, X.r3][row] + 2.5, up: row !== 1, live: row === 0, ev: row === 2 && a > 39 });
    return this._stalls = out;
  },
  restArea(site) {
    const F = site.fr || (site.fr = this.frame(site)), corr = site.corr, d = Render.rec ? Render.rec.D : this.near(corr, F.o.s, 2200); if (d < 0) return;
    const ctx = this.ctx, X = this.REST, night = this.sc.timeOfDay === 'night', near = d < 700;
    const asph = this.tone('#2e2f33', '#505155'), bay = this.tone('#383a3e', '#63656a'), pave = this.tone('#5f5a52', '#bdb4a4'), WH = '#eceee6', YE = '#e2b93b';
    // 드나드는 길 — 모의 차가 달리는 그 길
    for (const Q of [site.fx.ent, site.fx.ext]) this.strip(Q.pts, 0, 0, { noPier: () => true }, d);
    // 바닥 — 뒤 모서리는 둥글게
    Render.grain = !!Render.gpuFog;
    const rc = 14, vb = (a) => { const e = Math.abs(a) - (X.A - rc); return e > 0 ? X.V1 - rc + Math.sqrt(Math.max(0, rc * rc - e * e)) : X.V1; };
    const A = []; for (let k = 7; k > 0; k--) A.push(-X.A + rc - rc * k / 7); for (let k = 0; k <= 12; k++) A.push(lerp(-X.A + rc, X.A - rc, k / 12)); for (let k = 1; k <= 7; k++) A.push(X.A - rc + rc * k / 7);
    for (let i = 0; i + 1 < A.length; i++) Scene.quad(F.P(A[i], X.V0), F.P(A[i + 1], X.V0), F.P(A[i + 1], vb(A[i + 1])), F.P(A[i], vb(A[i])), Scene.haze(asph, d));
    Render.grain = false;
    { // 둘레 비탈
      const E = [[-X.A, 20.4, -1, 0]]; for (const a of A) { const e = Math.abs(a) - (X.A - rc), n = e > 0 ? e / rc : 0; E.push([a, vb(a), Math.sign(a) * n, Math.sqrt(Math.max(0, 1 - n * n))]); } E.push([X.A, 20.4, 1, 0]);
      this.skirt(F, E, d); const G = []; for (let a = -X.aS - 4; a <= X.aS + 5; a += 20.5) G.push([a, X.V0 + 0.2, 0, -1]); this.skirt(F, G, d);
    }
    // 칸 — 바닥색을 달리하고 흰 선
    const [c0, c1] = X.car, [g0, g1] = X.gap;
    for (const [v0, v1] of [[X.r1, X.med], [X.r2, X.aisle2], [X.r3, X.walk]]) for (const [p, q] of [[c0, g0], [g1, c1]]) this.slab(F, p, q, v0, v1, bay, d, 1, 0.01);
    this.slab(F, 39, c1, X.r3, X.walk, this.tone('#24503f', '#3f8f6c'), d, 1, 0.012);      // 전기차 충전 칸
    this.slab(F, X.big[0], X.big[1], X.t0, X.t1, bay, d, 1, 0.01); this.slab(F, X.big[0], X.big[1], X.t2, X.t3, bay, d, 1, 0.01);      // 트레일러(16.7 m)가 다 들어가는 길이
    if (near) {
      for (const [v0, v1] of [[X.r1, X.med], [X.r2, X.aisle2], [X.r3, X.walk]]) for (const [p, q] of [[c0, g0], [g1, c1]]) for (let a = p; a <= q + 0.1; a += 2.5) this.stroke(F, a, v0, a, v1, 0.11, WH, d);
      for (const v of [X.t0, X.t2]) for (let a = X.big[0]; a <= X.big[1] + 0.1; a += X.bigW) this.stroke(F, a, v, a, v + X.t1 - X.t0, 0.13, WH, d);
      for (const a of [-105, -70, -30, 30, 66]) this.arrowMark(F, a, X.aisle, 0, d); for (const a of [-40, 34]) this.arrowMark(F, a, 34.7, Math.PI, d);
      // 가운데 건널목 — 얼룩 줄
      for (const [v0, v1] of [[12.2, 19], [32, 37.5]]) for (let v = v0; v < v1; v += 1) this.stroke(F, g0 + 1, v, g1 - 1, v, 0.5, WH, d);
      this.slab(F, g0 + 1, g1 - 1, X.r1, X.aisle2, pave, d, 1, 0.012); this.slab(F, g0 + 1, g1 - 1, X.r3, X.walk, pave, d, 1, 0.014);
    }
    // 화단 — 두 줄 사이 · 줄 끝
    for (const [p, q] of [[c0, g0], [g1, c1]]) this.bed(F, p, q, X.med + 0.1, X.r2 - 0.1, d);
    for (const a of [c0 - 3.6, c1 + 0.6]) for (const [v0, v1] of [[X.r1, X.aisle2], [X.r3, X.walk]]) this.bed(F, a, a + 3, v0, v1, d);
    this.bed(F, X.big[1] + 1.2, X.big[1] + 3.6, X.t0, X.t3, d);
    // 걷는 마당 — 한 단 높게
    this.bedWalk(F, c0 - 8, c1 + 8, X.walk, X.b1, pave, d);
    this.restBuilding(site, F, d, night);
    this.gasStation(site, F, d, night);
    if (near) {
      // 세워 둔 차 — 뒷줄만. 앞줄은 드나드는 차가 채운다
      const cols = ['#e8eaeb', '#1f2124', '#8f959b', '#8e2c2c', '#2b4a7f', '#d8d5cd', '#5c6166', '#f2f2ef'], hh = (n) => ihash(Math.round(site.s) * 31 + n);
      this.restStalls().forEach((q, k) => { if (q.live || hh(k) < 0.36 + (q.row === 0 ? 0.12 : 0)) return; const p = F.P(q.a, q.v, 0), r = hh(k + 900); this.parkCar(p[0], p[1], p[2], F.H(q.a) + (q.up ? -1 : 1) * Math.PI / 2, r < 0.25 ? 'van' : 'car', cols[Math.floor(hh(k + 500) * cols.length)], d); });
      for (let k = 0; k < 12; k++) { const row = 1, v = (X.t2 + X.t3) / 2; if (hh(k * 2 + row + 70) < 0.35) continue; const a = X.big[0] + X.bigW * (k + 0.5), p = F.P(a, v, 0); this.parkCar(p[0], p[1], p[2], F.H(a) - Math.PI / 2, hh(k + row * 40 + 30) < 0.4 ? 'bus' : 'truck', ['#d9dee2', '#3a6ea5', '#c9b98f', '#8a3b34', '#e9e9e4'][Math.floor(hh(k + row * 9 + 11) * 5)], d); }
      for (let a = 41.5; a < c1; a += 5) { const p = F.P(a, X.walk - 0.25, 0.1); Scene.box(ctx, p[0], p[1], p[2], F.H(a), 0.5, 0.35, 1.5, 0, '#eef1f0', 1, d, false); Scene.box(ctx, p[0], p[1], p[2] + 1.1, F.H(a), 0.52, 0.37, 0.22, 0, '#2aa36b', 1, d, false); }
      for (let k = 0; k < 12; k++) this.person(F, c0 + 6 + hh(k + 300) * 96, X.walk + 1.5 + hh(k + 340) * 4, ['#c8503c', '#3b6fb0', '#e0b04a', '#e9e9e6', '#4c8a5a', '#6a5a94'][k % 6], d, 0.18);
      ['#d9543f', '#3f7fb8', '#e0a63a', '#3f9a6a'].forEach((c, k) => { this.parasol(F, c0 - 1 + k * 4.6, 46.6, c, d, 0.18); this.parasol(F, 38 + k * 4.6, 46.6, c, d, 0.18); });
    }
    this.drawTrees(F, d);
    // 기둥 간판 — 본선에서 보이는 높은 청색 판
    const ps = F.o.s - 262, pu = F.o.u - 5, pp = this.P(corr, ps, pu, corr.rampDz(188) - 0.6), hd = F.H(-262);
    for (const e of [-1.6, 1.6]) { const q = this.P(corr, ps + 0.35, pu + e, corr.rampDz(188) - 0.6); Scene.box(ctx, q[0], q[1], q[2], hd, 0.35, 0.35, 12.6, 0, '#dfe2e3', 1, d, false); }
    void pp; this.panel(corr, ps, pu, corr.rampDz(188) + 8.2, 4.8, 4.8, `restpylon:${site.name}`, () => this.texRestPylon(site), d);
  },
  /** 걷는 마당 — 밝은 판석, 연석 높이 */
  bedWalk(F, a0, a1, v0, v1, col, d) {
    const n = Math.ceil((a1 - a0) / 16), h = 0.16, cb = Scene.haze(this.dim('#c6c4bc'), d), c = Scene.haze(col, d), c2 = Scene.haze(shade(col, 0.93), d);
    for (let i = 0; i < n; i++) {
      const p = lerp(a0, a1, i / n), q = lerp(a0, a1, (i + 1) / n);
      Scene.quad(F.P(p, v0, h), F.P(q, v0, h), F.P(q, v1, h), F.P(p, v1, h), i & 1 ? c : c2); Scene.quad(F.P(p, v0, 0), F.P(q, v0, 0), F.P(q, v0, h), F.P(p, v0, h), cb); Scene.quad(F.P(p, v1, 0), F.P(q, v1, 0), F.P(q, v1, h), F.P(p, v1, h), cb);
      Render.layer = 1; Scene.quad(F.P(p, v0, h + 0.01), F.P(q, v0, h + 0.01), F.P(q, v0 + 0.35, h + 0.01), F.P(p, v0 + 0.35, h + 0.01), cb); Render.layer = 0;
    }
    for (const a of [a0, a1]) Scene.quad(F.P(a, v0, 0), F.P(a, v1, 0), F.P(a, v1, h), F.P(a, v0, h), cb);
  },
  /** 건물 틀 — 가운데 (a, v) 를 원점으로 곧게. B(x 진행 방향, y 바깥쪽, z) */
  rigid(F, a, v, z) {
    const o = F.P(a, v, z || 0), H = F.H(a), c = Math.cos(H), s = Math.sin(H), B = (x, y, k) => [o[0] + c * x + s * y, o[1] + s * x - c * y, o[2] + (k || 0)];
    const box = (x, y, k, lx, ly, h, col, d) => { const p = B(x, y, k); Scene.box(this.ctx, p[0], p[1], p[2], H, lx, ly, h, 0, col, 1, d, false); };
    /** 본선 쪽(−y)을 보는 그림 판 [x0, x1] */
    const front = (x0, x1, y, k, h, key, make, d) => this.panelFree(B(x1, y, k), B(x0, y, k), h, key, make, d);
    const back = (x0, x1, y, k, h, key, make, d) => this.panelFree(B(x0, y, k), B(x1, y, k), h, key, make, d);
    return { B, box, front, back, H };
  },
  /** 휴게소 건물 — 가운데 박공 홀, 양쪽 낮은 날개(식당 · 매점 / 편의점 · 화장실), 앞 처마 */
  restBuilding(site, F, d, night) {
    const X = this.REST, K = this.rigid(F, 5, (X.b0 + X.b1) / 2, 0.16), { B, box } = K, yF = -(X.b1 - X.b0) / 2, near = d < 700, wall = '#e6e1d5', wood = '#a87548', roof = '#454c53', white = '#f2f1ec';
    for (const sd of [-1, 1]) {
      const xc = sd * 35.5, w = 33;                    // 날개
      box(xc, 1, 0, w, 20, 5.0, wall, d); box(xc, 1, 5.0, w + 0.6, 20.6, 0.75, white, d); box(xc, 1, 5.76, w - 0.4, 19.6, 0.02, '#8d9296', d);
      K.front(xc - w / 2 + 0.6, xc + w / 2 - 0.6, yF + 1.94, 0.05, 3.75, `restwing:${sd}:${night ? 1 : 0}`, () => this.texStores(sd, night), d);
      box(xc, yF - 0.6, 3.85, w + 0.4, 5.4, 0.3, white, d); box(xc, yF - 0.6, 3.8, w - 0.4, 4.8, 0.06, wood, d);      // 앞 처마 — 밑면은 나무
      if (near) for (let x = -w / 2 + 1; x <= w / 2; x += 6.2) box(xc + x, yF - 2.9, 0, 0.22, 0.22, 3.85, '#d5d7d6', d);
      if (near) for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) {      // 태양광
        const x = xc - 10.5 + i * 7, y = -3 + j * 6, c = B(x, y, 5.8); this.face([B(x - 2.9, y - 1.6, 5.95), B(x + 2.9, y - 1.6, 5.95), B(x + 2.9, y + 1.6, 6.75), B(x - 2.9, y + 1.6, 6.75)], '#2a3f63', c, d);
      }
      box(xc + sd * 9, 8, 5.76, 4.5, 2.6, 1.5, '#b9bdc0', d);
    }
    // 가운데 홀 — 박공 지붕이 앞으로 나온다
    const w = 19, ze = 6.6, zr = 11.6, y0 = yF - 1, y1 = yF + 21, o0 = y0 - 3.2, o1 = y1 + 0.8, ov = 1.6, zo = ze - (zr - ze) * ov / w, C = B(0, 0, 5), t = 0.45;
    box(0, (y0 + y1) / 2, 0, w * 2, y1 - y0, ze, wall, d);
    for (const y of [y0, y1]) this.face([B(-w, y, ze), B(w, y, ze), B(0, y, zr)], wood, C, d);
    K.front(-w + 0.8, w - 0.8, y0 - 0.06, 0.05, ze - 0.45, `resthall:${night ? 1 : 0}`, () => this.texHall(night), d);
    K.front(-9.6, 9.6, y0 - 0.1, ze + 0.12, 2.75, `restname:${site.name}`, () => this.texHallName(site, wood), d);
    for (const sd of [-1, 1]) {
      this.face([B(sd * (w + ov), o0, zo + t), B(sd * (w + ov), o1, zo + t), B(0, o1, zr + t), B(0, o0, zr + t)], roof, C, d);
      this.face([B(sd * (w + ov), o0, zo), B(sd * (w + ov), y0, zo), B(0, y0, zr), B(0, o0, zr)], wood, [C[0], C[1], C[2] + 40], d);     // 처마 밑
      for (const y of [o0, o1]) this.face([B(sd * (w + ov), y, zo - 0.1), B(sd * (w + ov), y, zo + t + 0.05), B(0, y, zr + t + 0.05), B(0, y, zr - 0.1)], white, C, d);
      this.face([B(sd * (w + ov), o0, zo - 0.1), B(sd * (w + ov), o1, zo - 0.1), B(sd * (w + ov), o1, zo + t), B(sd * (w + ov), o0, zo + t)], white, C, d);
      if (near) for (const x of [w - 0.8, w * 0.42]) box(sd * x, o0 + 0.5, 0, 0.4, 0.4, ze + (zr - ze) * (1 - x / w) - 0.1, wood, d);
    }
    if (near) for (const x of [-14, -7, 7, 14]) box(x, o0 - 1.2, 0, 2.6, 0.9, 0.55, '#8d8a82', d), box(x, o0 - 1.2, 0.55, 2.2, 0.6, 0.4, '#5f8a3d', d);
  },
  /** 날개 앞면 — 유리와 가게 간판 (sd −1 식당 쪽 · 1 편의점 쪽). 보는 사람의 왼쪽이 0 */
  texStores(sd, night) {
    const W = 2048, H = 240, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
    g.fillStyle = '#d9d4c8'; g.fillRect(0, 0, W, H);
    const S = sd < 0 ? [['커피', '#4b352a'], ['호두과자', '#9a5a22'], ['라면 · 우동', '#b2392c'], ['한식', '#2f5d46']] : [['화장실', '#1f5fae'], ['화장실', '#1f5fae'], ['편의점', '#1d8a5a'], ['로컬푸드', '#6d8a2a']], n = S.length, w = W / n;
    S.forEach(([t, c], i) => {
      const x = i * w + 14, ww = w - 28, wc = t === '화장실';
      const gr = g.createLinearGradient(0, 74, 0, H); if (night) { gr.addColorStop(0, '#fff0c4'); gr.addColorStop(1, '#d9a860'); } else { gr.addColorStop(0, '#8fa9b6'); gr.addColorStop(1, '#4d626e'); }
      g.fillStyle = wc ? '#e9ebea' : gr; g.fillRect(x, 74, ww, H - 74);
      if (wc) { g.fillStyle = '#5b6b76'; g.fillRect(x + ww * 0.38, 104, ww * 0.24, H - 104); g.save(); g.translate(x + ww * 0.1, 108); this.wcIcon(g, 92, i === 0 ? '#c8456b' : '#1f5fae', i === 0); g.restore(); }
      else { g.fillStyle = '#f0eee8'; for (let k = 0; k <= 6; k++) g.fillRect(x + ww * k / 6 - 3, 74, 6, H - 74); g.fillRect(x, 118, ww, 5); g.fillStyle = this.tone('#7a5a38', '#33434d'); g.fillRect(x + ww * 2 / 6 + 5, 124, ww * 2 / 6 - 10, H - 124); g.fillStyle = '#f0eee8'; g.fillRect(x + ww / 2 - 3, 124, 6, H - 124); }
      g.fillStyle = c; g.fillRect(x, 10, ww, 58); g.fillStyle = '#ffffff'; this.fit(g, t, x + ww / 2, 53, 42, ww * 0.8, 800, 'center');
    });
    return cv;
  },
  wcIcon(g, s, col, f) { g.fillStyle = col; g.beginPath(); g.arc(s * 0.4, s * 0.14, s * 0.13, 0, TAU); g.fill(); if (f) { g.beginPath(); g.moveTo(s * 0.4, s * 0.28); g.lineTo(s * 0.68, s * 0.78); g.lineTo(s * 0.12, s * 0.78); g.fill(); } else g.fillRect(s * 0.2, s * 0.3, s * 0.4, s * 0.42); g.fillRect(s * 0.26, s * 0.7, s * 0.11, s * 0.36); g.fillRect(s * 0.43, s * 0.7, s * 0.11, s * 0.36); },
  /** 홀 앞면 — 높은 유리벽과 자동문 */
  texHall(night) {
    const W = 1536, H = 260, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, H);
    if (night) { gr.addColorStop(0, '#ffe9b4'); gr.addColorStop(1, '#e0ae64'); } else { gr.addColorStop(0, '#a9c3d0'); gr.addColorStop(0.55, '#6d8895'); gr.addColorStop(1, '#465963'); }
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    if (!night) { g.fillStyle = '#ffffff20'; for (const x of [120, 520, 1060]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 150, 0); g.lineTo(x + 30, H); g.lineTo(x - 120, H); g.fill(); } }
    g.fillStyle = '#eceae3'; for (let k = 0; k <= 18; k++) g.fillRect(k * W / 18 - 4, 0, 8, H); for (const y of [0, 92, 150]) g.fillRect(0, y, W, 7);
    g.fillStyle = this.tone('#8a6438', '#2c3a43'); g.fillRect(W / 2 - 165, 157, 330, H - 157); g.fillStyle = '#eceae3'; for (const x of [-165, -82, 0, 82, 165]) g.fillRect(W / 2 + x - 4, 157, 8, H - 157);
    return cv;
  },
  texHallName(site, bg) {
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 146; const g = cv.getContext('2d'); g.fillStyle = shade(bg, Scene.lit ? 0.92 : 1); g.fillRect(0, 0, 1024, 146);
    g.fillStyle = '#ffffff'; this.fit(g, site.inf.base + ' 휴게소', 512, 92, 92, 980, 800, 'center'); g.fillStyle = '#f4e6d2'; this.fit(g, this.roman(site.inf.base) + ' Service Area', 512, 134, 32, 900, 700, 'center');
    return cv;
  },
  /** 주유소 — 얇은 지붕 · 가운데 기둥 · 주유 섬 · 매점 · 값 기둥 */
  gasStation(site, F, d, night) {
    const [ga, gv] = this.REST.gas, K = this.rigid(F, ga, gv, 0.02), { B, box } = K, near = d < 700, red = '#c9352b', white = '#f3f3ef';
    this.slab(F, ga - 17, ga + 17, gv - 11, gv + 11, this.tone('#4a4b4c', '#96958f'), d, 1, 0.012);
    for (const y of [-4.6, 4.6]) {
      box(0, y, 0, 22, 1.5, 0.2, '#c6c4bc', d);
      for (const x of [-7, 0, 7]) { box(x, y, 0.2, 1.1, 0.7, 1.75, '#eef0ef', d); box(x, y, 1.3, 1.14, 0.74, 0.4, '#1f2a33', d); box(x, y, 0.2, 1.14, 0.74, 0.28, red, d); }
      for (const x of [-10, 10]) box(x, y, 0.2, 0.5, 0.5, 4.9, white, d);
      if (near) for (const x of [-11, 11]) box(x, y, 0.2, 0.35, 0.9, 0.7, '#e2b10f', d);
    }
    box(0, 0, 5.1, 30, 18, 0.7, white, d); box(0, 0, 5.32, 30.12, 18.12, 0.24, red, d);
    if (near) for (const x of [-9, 0, 9]) for (const y of [-4.6, 4.6]) box(x, y, 5.04, 2.4, 1.0, 0.07, this.tone('#fff7d8', '#ffffff'), d);
    K.front(-7, 7, -9.08, 5.15, 0.62, 'gasname', () => this.texBand('주유소', '#c9352b', white), d); 
    box(2, 21, 0, 17, 7, 3.6, '#e9e6dc', d); box(2, 21, 3.6, 18, 8, 0.4, white, d); K.front(-5.5, 9.5, 17.44, 0.1, 3.2, `gasshop:${night ? 1 : 0}`, () => this.texShop(night), d);
    if (near) { const cols = ['#e8eaeb', '#2b4a7f', '#1f2124']; [[7, -2.1], [0, 7.2], [-7, 2.2]].forEach(([x, y], i) => { const p = B(x, y, 0); this.parkCar(p[0], p[1], p[2], K.H, i === 1 ? 'van' : 'car', cols[i], d); }); }
    // 값 기둥 — 통로 쪽
    box(-19, -13, 0, 1.6, 0.5, 6.2, white, d); { const q = K.B; this.panelFree(q(-19.82, -14.6, 1.6), q(-19.82, -11.4, 1.6), 4.4, 'gasprice', () => this.texGasPrice(), d); box(-19, -13, 1.5, 1.6, 3.3, 4.6, '#d9dad6', d); }
  },
  texBand(t, col, bg) { const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 48; const g = cv.getContext('2d'); g.fillStyle = bg; g.fillRect(0, 0, 1024, 48); g.fillStyle = col; this.text(g, t, 512, 39, 42, 800, 'center'); return cv; },
  texShop(night) {
    const cv = document.createElement('canvas'); cv.width = 768; cv.height = 164; const g = cv.getContext('2d'); g.fillStyle = '#1d8a5a'; g.fillRect(0, 0, 768, 44); g.fillStyle = '#fff'; this.text(g, '편의점', 384, 35, 34, 800, 'center');
    g.fillStyle = this.tone('#ffe2a4', '#6d8794'); g.fillRect(0, 44, 768, 120); g.fillStyle = '#eceae3'; for (let k = 0; k <= 8; k++) g.fillRect(k * 96 - 3, 44, 6, 120); g.fillStyle = '#2c3a43'; g.fillRect(292, 64, 184, 100); g.fillStyle = '#eceae3'; g.fillRect(381, 64, 6, 100); return cv;
  },
  texGasPrice() {
    const cv = document.createElement('canvas'); cv.width = 320; cv.height = 440; const g = cv.getContext('2d'); g.fillStyle = '#f3f3ef'; g.fillRect(0, 0, 320, 440); g.fillStyle = '#c9352b'; g.fillRect(0, 0, 320, 92); g.fillStyle = '#fff'; this.text(g, '주유소', 160, 66, 56, 800, 'center');
    [['휘발유', '1,648'], ['경유', '1,512'], ['LPG', '1,039']].forEach(([a, b], i) => { const y = 112 + i * 108; g.fillStyle = '#14181a'; g.fillRect(16, y, 288, 94); g.fillStyle = '#fff'; this.text(g, a, 30, y + 34, 26, 800); g.fillStyle = '#ffb81c'; this.text(g, b, 292, y + 82, 54, 800, 'right'); }); return cv;
  },

  /* ---------- 나들목 요금소 ---------- */
  tollLanes() {
    const T = this.TOLL, out = [], inn = [];
    let e = T.med;                                  // 나가는 쪽(-a): 가운데 섬에서 바깥으로
    const gap = (i, h) => (i < h - 1 ? 0 : T.isl);      // 다차로 하이패스끼리는 섬 없이 맞붙는다
    for (let i = 0; i < T.nOut; i++) { out.push(-(e + T.lane / 2)); e += T.lane + gap(i, T.hp[0]); }
    const wOut = e;
    e = T.med;
    for (let i = 0; i < T.nIn; i++) { inn.push(e + T.lane / 2); e += T.lane + gap(i, T.hp[1]); }
    return { out, inn, wOut, wIn: e };
  },
  /** 넓어짐과 차로 경계 — ★ 칠한 선 · 요금 섬 · 달리는 차가 모두 이 식을 쓴다. 따로 그으면 선이 섬과 어긋났다 */
  tollGeom() {
    if (this._tg) return this._tg;
    const T = this.TOLL, L = this.tollLanes();
    const fan = (v) => smoothstep((v - (T.v0 - 90)) / 60) * (1 - smoothstep((v - (T.v0 + 30)) / 60));
    const half = (v, sd) => T.half + ((sd < 0 ? L.wOut : L.wIn) + 1.3 - T.half) * fan(v), wOf = (v, sd) => half(v, sd) - T.edge - 0.5;
    const edg = (sd) => { const C = (sd < 0 ? L.out : L.inn).map(Math.abs); return C.map((c, i) => (i + 1 < C.length ? (c + C[i + 1]) / 2 : c + T.lane / 2 + T.isl / 2)); };
    /** 섬이 서는 경계만 */
    const isl = (sd) => edg(sd).filter((_, i) => i >= T.hp[sd < 0 ? 0 : 1] - 1);
    /** 가운데에서 k 번째 경계까지 (0 = 가운데 섬 쪽, n = 바깥 선) */
    const bnd = (sd, k) => { const I = edg(sd), n = I.length; if (!k) return (v) => 0.5 + (T.med - 0.5) * fan(v); return (v) => { const f = fan(v), ev = 0.5 + wOf(v, sd) * k / n; return k === n ? ev : ev + (I[k - 1] - ev) * f * f; }; };
    // ★ 맞붙은 하이패스 차로는 한쪽에만 섬이 있어 두 경계의 한가운데가 차로 가운데가 아니다 — 벌어진 만큼 옮긴다(안 그러면 0.5 m 비껴 달린다)
    const mid = (sd, k) => { const a = bnd(sd, k), b = bnd(sd, k + 1), o = Math.abs((sd < 0 ? L.out : L.inn)[k]) - (a(T.v0) + b(T.v0)) / 2; return (v) => (a(v) + b(v)) / 2 + o * fan(v) ** 2; };
    /** 차가 제 차로로 옮겨 간 만큼 — ★ 일반 차로(k ≥ 2)는 일찍 비켜난다. fan 그대로 옮기면 빗금 구역의 시선유도봉을 밟고 지난다 */
    const go = (v, k) => (k < 2 ? fan(v) : 1 - (1 - fan(v)) ** 3);
    return this._tg = { L, fan, half, wOf, isl, bnd, mid, go };
  },
  tollPlaza(site) {
    const corr = site.corr, F = site.fr || (site.fr = this.frame(site)), c0 = F.P(0, 170, 0), d = Render.rec ? Render.rec.D : Math.hypot(c0[0] - Render.cx, c0[1] - Render.cy) < 2400 ? Render.distTo(c0) : -1; if (d < 0) return;
    const ctx = this.ctx, T = this.TOLL, G = this.tollGeom(), L = G.L, night = this.sc.timeOfDay === 'night', near = d < 700, vS = this.TV, vr = T.vRoad, hw = T.hw;
    const asph = this.tone('#2f3034', '#4e4f53'), conc = this.tone('#55554f', '#a3a198'), WH = '#eceee6', YE = '#e2b93b';
    const line = (a0, v0, a1, v1, w, col) => this.stroke(F, a0, v0, a1, v1, w, col, d), Q = (pts, col, ly) => { Render.layer = ly || 0; Scene.quad(...pts.map((p) => F.P(p[0], p[1], p[2])), Scene.haze(col, d)); Render.layer = 0; };
    // 접속로 — 요금소 앞뒤로 넓어진다
    const vE = vr - hw, vs = [vS]; for (let v = Math.ceil(vS / 5) * 5; v < vE; v += 5) if (v > vS + 0.5) vs.push(v); vs.push(vE); if (!vs.includes(vE - 13)) vs.push(vE - 13); vs.sort((p, q) => p - q);
    Render.grain = !!Render.gpuFog;
    for (let i = 0; i + 1 < vs.length; i++) Q([[-G.half(vs[i], -1), vs[i]], [-G.half(vs[i + 1], -1), vs[i + 1]], [G.half(vs[i + 1], 1), vs[i + 1]], [G.half(vs[i], 1), vs[i]]], asph);
    Render.grain = false;
    for (const sd of [-1, 1]) this.skirt(F, vs.filter((v) => v <= vE - 13).map((v) => [sd * G.half(v, sd), v, sd, 0]), d);
    { const w0 = G.half(T.v0 - 27, -1), w1 = G.half(T.v0 - 27, 1); Q([[-w0, T.v0 - 27], [-w0, T.v0 + 27], [w1, T.v0 + 27], [w1, T.v0 - 27]], conc, 1); }     // 콘크리트 포장
    // 노면 표시
    const path = (fq, v0, v1, w, col, dash, step) => { step = step || 2; for (let v = v0; v < v1 - 0.01; v += step) { const b = Math.min(v1, v + step); if (dash && ((v - v0) % (dash * 2)) >= dash) continue; line(fq(v), v, fq(b), b, w, col); } };
    const nose = 16.4, vX = vE - 8.5;                 // 섬 코 · 정지선 앞
    /* 중앙분리대 — ★ 요금소 앞뒤(MED)에만 둔다. 일반도로와 접속로의 나머지는 노란 두 줄뿐이다. 노란 선은 분리대 앞에서 양옆으로 벌어진다 */
    const M0 = T.v0 - this.MED, M1 = Math.min(T.v0 + this.MED, vX - 1.4), wk = (v) => smoothstep((v - M0 + 12) / 10) * (1 - smoothstep((v - M1 - 2) / 10));
    for (const sd of [-1, 1]) { const f = G.bnd(sd, 0), y = (v) => sd * lerp(0.215, f(v) - 0.08, wk(v)); path(y, vS, T.v0 - nose, 0.15, YE, 0, 4); path(y, T.v0 + nose, vX, 0.15, YE, 0, 4); }
    { const M = (v, w, z) => F.P(w, v, z), st = near ? 10 : 40; for (const [a, b] of [[M0, T.v0 - nose], [T.v0 + nose, M1]]) for (let v = a; v < b - 0.01; v += st) this.medWall(M, v, Math.min(b, v + st), d); this.medNose(M, M0, -1, d); this.medNose(M, M1, 1, d); }
    for (const sd of [-1, 1]) {
      const n = sd < 0 ? T.nOut : T.nIn, B = (k) => { const f = G.bnd(sd, k); return (v) => sd * f(v); }, ok = (v) => G.wOf(v, sd) / n >= 2.9;
      path((v) => sd * (G.half(v, sd) - T.edge), vS, vE - 12, 0.18, WH, 0, 3);
      let vIn = T.v0 - 95; while (vIn < T.v0 && !ok(vIn)) vIn++; let vOut = T.v0 + 95; while (vOut > T.v0 && !ok(vOut)) vOut--;
      for (let k = 1; k < n; k++) {      // 다가오는 쪽은 섬 앞 24 m 를 실선(진로변경 제한), 그 앞은 점선
        const f = B(k), a = T.v0 - nose, b = T.v0 + nose; if (k < T.hp[sd < 0 ? 0 : 1]) { path(f, a, b, 0.15, WH, 0, 6); }
        if (k === T.hp[sd < 0 ? 0 : 1] && k > 1) {      // 하이패스와 일반 차로 사이 — 섬 폭만큼 벌어지는 빗금 구역. 다가오는 쪽에 길게
          const g = (e) => (v) => f(v) - sd * e * T.isl / 2 * G.fan(v) ** 2, A = T.v0 + sd * nose, B = T.v0 + sd * 66, C = T.v0 - sd * nose, E = T.v0 - sd * 62;
          for (const e of [1, -1]) { path(g(e), Math.min(A, B), Math.max(A, B), 0.15, WH, 0, 3); path(g(e), Math.min(C, E), Math.max(C, E), 0.15, WH, 0, 3); }
          if (near) { this.laneGore(F, g(1), g(-1), A, B, d, true, -sd); this.laneGore(F, g(1), g(-1), C, E, d, false, -sd); }
          if (sd < 0) { path(f, vIn, B, 0.15, WH, 3); path(f, E, vOut, 0.15, WH, 3); } else { path(f, B, vOut, 0.15, WH, 3); path(f, vIn, E, 0.15, WH, 3); } continue;
        }
        if (sd < 0) { if (k > 1) { path(f, vIn, a - 24, 0.15, WH, 3); path(f, a - 24, a, 0.15, WH); } path(f, b, vOut, 0.15, WH, 3); } else { if (k > 1) { path(f, b, b + 24, 0.15, WH); path(f, b + 24, vOut, 0.15, WH, 3); } path(f, vIn, a, 0.15, WH, 3); }
      }
      const mid2 = (v) => sd * (0.5 + G.wOf(v, sd) / 2); const hc = (i) => { const m = G.mid(sd, i), l = this.LANE2[i]; return (v) => sd * (l + (m(v) - l) * G.fan(v)); }, h0 = hc(0), h1 = hc(1), hb = (v) => (h0(v) + h1(v)) / 2, q = T.v0 + sd * (nose + 24);
      // 다가오는 쪽 두 하이패스 차로 사이 — ★ 반으로 가른 선(mid2)을 그으면 넓어지는 자리에서 유도 띠를 가로지른다
      if (sd < 0) { path(hb, vS + 8, q, 0.15, WH, 4); path(hb, q, T.v0 - nose, 0.15, WH); path(mid2, vOut, vX - 20, 0.15, WH, 4); path(mid2, vX - 20, vX, 0.15, WH); } else { path(mid2, vS + 8, vIn, 0.15, WH, 4); path(hb, T.v0 + nose, q, 0.15, WH); path(hb, q, vX - 20, 0.15, WH, 4); path(hb, vX - 20, vX, 0.15, WH); }
      // 하이패스 — 차로 가운데의 하늘빛 유도 띠
      if (near) for (let i = 0; i < T.hp[sd < 0 ? 0 : 1]; i++) {
        const c = hc(i);
        if (sd < 0) this.hpRibbon(F, c, vS + 16, T.v0 + 40, 1, d); else this.hpRibbon(F, c, T.v0 - 40, vX - 16, -1, d);
      }
    }
    if (d < 420) for (const sd of [-1, 1]) for (let k = 0; k < 18; k++) {      // 바깥쪽의 붉고 흰 방호벽 — 다가오는 쪽 섬에서 넓어지는 가장자리를 따라
      const v = T.v0 + sd * (nose + 1.2 + k * 2), w = (q) => sd * (G.half(q, sd) - T.edge + 0.5), K = this.tollK(F, w(v), v); K.box(0, 0, 0, 0.45, 1.96, 0.85, k % 2 ? '#ecebe5' : '#d9402f', d);
    }
    if (near) for (const l of this.LANE2) { this.arrowMark(F, -l, vX - 10, Math.PI / 2, d); this.arrowMark(F, l, vS + 24, -Math.PI / 2, d); }      // 지나온 뒤에만 — 다가오는 쪽은 띠가 길을 가리킨다
    this.tollGate(site, F, d, G, night);
    this.tollOffice(site, F, d, G, night);
    this.tollRoad(site, F, d, { asph, WH, YE, vE });
    this.drawTrees(F, d);
  },
  /** 요금소 — 섬 · 부스 · 지붕 · 차로 표지 · 이름판 (모양은 hwytoll.js) */
  tollGate(site, F, d, G, night) {
    const T = this.TOLL, L = G.L, K = this.tollK(F, 0, T.v0), st = site.G.tstyle, isl = [0].concat(G.isl(-1).map((c) => -c), G.isl(1)); void night;
    for (const c of isl) this.tollIsland(K, c, c === 0 ? T.med * 2 : T.isl, 31, d, c === 0 ? 0 : 1);
    const x0 = -L.wOut - 0.8, x1 = L.wIn + 0.8, yf = this.TOLLY[1], bm = st === 'beam', dep = bm ? this.BEAM.dep[1] : 12.4; this.canopy(K, st, x0, x1, dep, isl, d);
    for (const [cs, hp, e] of [[L.out, T.hp[0], false], [L.inn, T.hp[1], true]]) {
      const s = e ? 1 : -1, xb = G.isl(s)[0] * s, y = (e ? 1 : -1) * (bm ? this.BEAM.arch[1] : this.TOLLY[0]);      // 문틀 다리는 가운데 섬과 첫 부스 섬에 선다
      if (bm) { const by = this.beamY(dep) * (e ? -1 : 1); for (const c of cs.slice(hp)) this.lampBox(K, c, by, d, e, this.BEAM.zn); }
      else cs.forEach((c, i) => { if (i >= hp) this.laneBoard(K, c, e ? yf : -yf, d, e); });
      this.hpArch(K, s * 0.45, xb, cs.slice(0, hp), y, d, e); if (d < 700) this.hpArch(K, s * 0.45, xb, cs.slice(0, hp), -y, d, e, 1);      // ★ 전광판은 맨 앞 문틀에 — 뒤 문틀에 올리면 앞 문틀 보가 글씨를 가린다
      if (d < 420) this.tollPosts(K, xb, e ? 17.9 : -17.9, d, 50, e);
      // 다가오는 길 — 파란 차로 안내판, 넓어지는 자리의 문형 차로 표지
      const v = T.v0 + s * 88, w = T.v0 + s * 58, H = (q, sd) => G.half(q, sd); this.hpMapSign(this.tollK(F, s * (H(v, s) + 1.6), v), 0, 0, hp, cs.length - hp, d, e);
      this.laneGantry(this.tollK(F, 0, w), -H(w, -1) - 0.9, H(w, 1) + 0.9, cs.map((_, i) => s * G.mid(s, i)(w)), hp, d, e);
    }
    this.nameBoard(K, st, (x0 + x1) / 2, site, 15, d, st === 'castle' ? 0 : bm ? 9.4 : 11.3);
  },
  /** 문형 차로 표지 — 하이패스 차로 위는 파란 판, 일반 차로 위는 초록 판. 판마다 차로 가운데로 화살이 내려온다 */
  laneGantry(K, x0, x1, cs, hp, d, back) {
    const e = back ? -1 : 1, z = 6.6; for (const x of [x0, x1]) K.box(x, 0, -0.5, 0.34, 0.34, z + 1.9, SIGN.steel, d); for (const k of [z - 0.35, z + 0.75]) K.box((x0 + x1) / 2, 0, k, x1 - x0, 0.26, 0.26, SIGN.steel, d);
    for (const [L, key, mk] of [[cs.slice(0, hp), 'h', true], [cs.slice(hp), 'n', false]]) {
      const a = Math.min(...L), b = Math.max(...L), g = Math.abs(cs[1] - cs[0]), w = b - a + g - 0.3, m = (a + b) / 2, h = 1.75; K.box(m, -e * 0.22, z - 0.7, w, 0.08, h, SIGN.back, d);
      K[back ? 'back' : 'front'](m - w / 2, m + w / 2, -e * 0.3, z - 0.7, h, `tollg:${key}${L.length}`, () => this.texLaneGantry(mk, L.length, w / h), d);
    }
  },
  texLaneGantry(hp, n, ar) {
    const { cv, g } = this.canvas(1024, Math.round(1024 / ar), hp ? '#1246b0' : SIGN.green), H = cv.height; g.fillStyle = SIGN.white; const px = H * 0.46;
    this.fit(g, hp ? '하이패스' : '현금 · 카드', 512, H * 0.52, px, 900, 800, 'center'); for (let k = 0; k < n; k++) this.arrow(g, 1024 * (k + 0.5) / n, H * 0.76, H * 0.32, Math.PI, H * 0.08); return cv;
  },
  /** 사무동 — 나가는 쪽 바깥, 주차장 · 깃대 */
  tollOffice(site, F, d, G, night) {
    const T = this.TOLL, x = -G.L.wOut - 27, K = this.rigid(F, x, T.v0 + 2, -0.1), { B, box } = K, near = d < 700, asph = this.tone('#2f3034', '#55565a');
    this.slab(F, x - 13, x + 13, T.v0 - 26, T.v0 - 7, asph, d, 0, -0.05); this.slab(F, x + 13, -G.half(T.v0 - 20, -1) + 0.5, T.v0 - 24, T.v0 - 16, asph, d, 0, -0.05);
    box(0, 0, -0.6, 24, 12, 0.8, '#bdb9ae', d); box(0, 0, 0.2, 23, 11, 3.7, '#ebe7dd', d); box(2.5, 0.5, 3.9, 17, 9.6, 3.3, '#f4f3ee', d); box(2.5, 0.5, 7.2, 18, 10.6, 0.35, '#5b636a', d); box(-9.4, 0, 3.9, 4.6, 11.6, 0.3, '#5b636a', d);
    const w1 = `tolloff1:${night ? 1 : 0}`, mk = (n) => () => this.texOffice(n, night);
    K.front(-11.2, 11.2, -5.56, 0.6, 3.0, w1, mk(10), d); K.front(-5.6, 10.6, -4.36, 4.2, 2.6, w1 + 'b', mk(7), d); K.back(-11.2, 11.2, 5.56, 0.6, 3.0, w1, mk(10), d); K.back(-5.6, 10.6, 5.36, 4.2, 2.6, w1 + 'b', mk(7), d);
    box(0, -7.2, 3.1, 6, 3.4, 0.25, '#0b7f4e', d); for (const a of [-2.6, 2.6]) box(a, -8.6, 0, 0.2, 0.2, 3.1, '#d5d7d6', d);
    if (!near) return;
    for (let k = 0; k <= 7; k++) this.stroke({ P: (a, v, z) => F.P(a, v, z - 0.03) }, x - 10 + k * 2.6, T.v0 - 25, x - 10 + k * 2.6, T.v0 - 20, 0.11, '#eceee6', d);
    [[0, 'car', '#e8eaeb'], [1, 'van', '#1f2124'], [3, 'car', '#8f959b'], [4, 'car', '#2b4a7f'], [6, 'van', '#e8eaeb']].forEach(([k, t, c]) => { const p = F.P(x - 8.7 + k * 2.6, T.v0 - 22.5, -0.04); this.parkCar(p[0], p[1], p[2], F.H(x) + Math.PI / 2, t, c, d); });
    [['#ffffff', 0], ['#0b7f4e', 1.6], ['#1f5fae', 3.2]].forEach(([c, k]) => { box(8 + k, -9.5, -0.4, 0.12, 0.12, 9.4, '#dfe1e2', d); const p = [B(8 + k, -9.5, 7.6), B(9.4 + k, -9.7, 7.5), B(9.4 + k, -9.7, 8.5), B(8 + k, -9.5, 8.7)]; Scene.quad(...p, Scene.haze(c, d)); });
  },
  texOffice(n, night) {
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 144; const g = cv.getContext('2d'); g.fillStyle = '#ebe7dd'; g.fillRect(0, 0, 1024, 144); const w = 1024 / n;
    for (let k = 0; k < n; k++) { const gr = g.createLinearGradient(0, 14, 0, 130); if (night && k % 3) { gr.addColorStop(0, '#ffe9b4'); gr.addColorStop(1, '#dcae68'); } else { gr.addColorStop(0, '#8ba4b2'); gr.addColorStop(1, '#465963'); } g.fillStyle = gr; g.fillRect(k * w + 9, 14, w - 18, 116); g.fillStyle = '#d3d0c6'; g.fillRect(k * w + w / 2 - 3, 14, 6, 116); }
    return cv;
  },
  /** 일반국도 — T 자 신호 교차로. 모서리는 둥글고, 건널목 · 정지선 · 신호등 · 방향 표지 */
  tollRoad(site, F0, d, { asph, WH, YE, vE }) {
    const T = this.TOLL, vr = T.vRoad, hw = T.hw, near = d < 700, R = 13, h = T.half, ctx = this.ctx, nat = site.G.nat, E0 = -nat.a0, E1 = nat.a1;
    const F = { P: (a, v, z) => F0.P(a, v, (z || 0) + nat.z(a)), H: F0.H }, line = (a0, v0, a1, v1, w, col) => this.stroke(F, a0, v0, a1, v1, w, col, d), Q = (pts, col) => Scene.quad(...pts.map((p) => F.P(p[0], p[1], p[2])), Scene.haze(col, d));
    this.strip(nat.path.pts, 0, 0, { markSkip: () => true, par: [1, 1], parSkip: (i) => Math.abs(nat.a0 + i * 10) < 50, id: 'n' + site.G.key }, d);
    Render.grain = !!Render.gpuFog;
    for (const sd of [-1, 1]) for (let k = 0; k < 7; k++) {      // 모서리 — 곡선과 국도 사이만
      const p = (j) => { const t = Math.PI / 2 * j / 7; return [sd * (h + R - R * Math.cos(t)), vE - R + R * Math.sin(t)]; }, A = p(k), B = p(k + 1);
      Q([A, B, [B[0], vE], [A[0], vE]], asph);
    }
    Render.grain = false;
    const S = []; for (let a = -E0; a <= E1; a += 10) S.push([a, vr + hw, 0, 1]); this.skirt(F, S, d);
    for (const sd of [-1, 1]) { const Z = []; for (let j = 0; j <= 7; j++) { const t = Math.PI / 2 * j / 7; Z.push([sd * (h + R - R * Math.cos(t)), vE - R + R * Math.sin(t), sd * Math.cos(t), -Math.sin(t)]); } for (let a = 30; a <= (sd < 0 ? E0 : E1); a += 10) Z.push([sd * a, vE, 0, -1]); this.skirt(F, Z, d); }
    // 노면 표시 — 교차로 안은 비운다
    const J = h + R + 9;
    for (const sd of [-1, 1]) for (let a = J, E = sd < 0 ? E0 : E1; a < E - 1; a += 20) {
      const b = Math.min(E, a + 20); for (const y of [-0.215, 0.215]) line(sd * a, vr + y, sd * b, vr + y, 0.15, YE);
      for (const e of [-1, 1]) { if (a < J + 25) line(sd * a, vr + e * 3.7, sd * b, vr + e * 3.7, 0.15, WH); else line(sd * a, vr + e * 3.7, sd * (a + 9), vr + e * 3.7, 0.15, WH); }
      for (const v of [vE + 0.45, vr + hw - 0.45]) { const m = (a + b) / 2; line(sd * a, v, sd * m, v, 0.16, WH); line(sd * m, v, sd * b, v, 0.16, WH); }
    }
    line(-J, vr + hw - 0.45, J, vr + hw - 0.45, 0.16, WH);
    for (const sd of [-1, 1]) { let q = null; for (let j = 0; j <= 7; j++) { const t = Math.PI / 2 * j / 7, p = [sd * (h + R - (R + T.edge) * Math.cos(t)), vE - R + (R + 0.45) * Math.sin(t)]; if (q) line(q[0], q[1], p[0], p[1], 0.16, WH); q = p; } line(q[0], vE + 0.45, sd * J, vE + 0.45, 0.16, WH); }
    line(-7.0, vE - 8.5, -0.6, vE - 8.5, 0.45, WH); line(-(J - 2), vr + 0.6, -(J - 2), vr + hw - 0.6, 0.45, WH); line(J - 2, vE + 0.6, J - 2, vr - 0.6, 0.45, WH);
    if (!near) return;
    for (let a = -7.4; a < 7.6; a += 1.15) line(a, vE - 6.6, a, vE - 2.8, 0.55, WH);                 // 건널목 — 접속로
    for (const sd of [-1, 1]) for (let v = vE + 1; v < vr + hw - 0.6; v += 1.15) line(sd * (J - 7.4), v, sd * (J - 3.6), v, 0.55, WH);      // 건널목 — 국도
    // 신호등 — 기둥 · 팔 · 세 눈
    const K = this.rigid(F0, 0, vr, 0), sig = (x, y, dx, dy) => {
      K.box(x, y, -0.6, 0.3, 0.3, 7.2, '#8d949a', d); K.box(x + dx * 3, y + dy * 3, 6.3, Math.abs(dx) * 6 + 0.18, Math.abs(dy) * 6 + 0.18, 0.18, '#8d949a', d);
      const cx = x + dx * 5.4, cy = y + dy * 5.4, ex = Math.abs(dx) ? 1 : 0; K.box(cx, cy, 5.55, ex ? 2.1 : 0.4, ex ? 0.4 : 2.1, 0.72, '#17191b', d);
      ['#e5382b', '#5a4a14', '#174d2c'].forEach((c, i) => K.box(cx + (ex ? (i - 1) * 0.64 : 0), cy + (ex ? 0 : (i - 1) * 0.64), 5.72, ex ? 0.4 : 0.46, ex ? 0.46 : 0.4, 0.4, c, d));
    };
    sig(-h - 3, hw + 1.6, 1, 0); sig(J - 1, hw + 1.6, 0, -1); sig(-J + 1, -hw - 1.6, 0, 1);
    // 방향 표지 — 파란 국도 번호와 좌우 갈 곳
    const p0 = F.P(12, vE - 17, -0.7); Scene.box(ctx, p0[0], p0[1], p0[2], F.H(0), 0.2, 0.2, 5.2, 0, SIGN.steel, 1, d, false); this.panelFree(F.P(14.3, vE - 17.15, 2.3), F.P(9.7, vE - 17.15, 2.3), 2.2, `tolljn:${site.name}`, () => this.texJunction(site), d);
  },
});
