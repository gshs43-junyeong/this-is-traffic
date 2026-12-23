/* =============================================================================
   cped.js — 도시 보행자 (골라 쓰는 기능, 기본은 끔)

   ★ 끄면 sim.ped 가 null 이다 — 난수도 뽑지 않고 걸음마다 하는 일도 없어, 이 파일이 없을 때와 차의 움직임이 한 비트도
     다르지 않다 (city-check 가 견준다). 켜면 제 난수(this.rng)만 쓴다.

   길 — 보도(구간 오른쪽, 일방통행이면 양쪽) · 모퉁이 · 횡단보도 · 건물 문 앞을 잇는 그래프. 사람은 가까운 건물에서 건물로 걷는다.
     고속도로 · 램프 · 지하 구간에는 보도가 없어 사람도 없다.
   횡단보도 — 신호 교차로는 그 길을 가로지르는 직진 · 좌회전이 모두 빨강인 현시(나란한 직진 녹색)에 건넌다. 보행 시간은
     진입 7 초 + 횡단 거리 ÷ 1.0 m/s(경찰청 매뉴얼의 식, 서울시 안내와 같다)이고, 녹색이 그보다 짧으면 녹색을 늘린다
     (cnet.js signalPlanNode). 남은 녹색 안에 다 못 건너면 떼지 않는다. 신호가 없는 곳은 차가 멈춘다(도로교통법 27 조).
   차 — 들어갈 때는 제 정지선에서, 돌아 나갈 때는 건너편 횡단보도 앞(연결로 끝)에서 사람이 지나가길 기다린다.
   건물 진입로 — 차와 사람이 번갈아 쓴다. 한쪽이 든 동안 다른 쪽은 기다린다.
   ========================================================================== */
'use strict';

const PED = { R: 0.25, mid: 2.7, levels: [0, 0.6, 1.5, 3], cap: [0, 700, 1500, 3000], names: ['없음', '적음', '보통', '많음'] };

class CPeds {
  constructor(sim, level) {
    this.sim = sim; this.net = sim.net; this.level = level; this.rng = new RNG('ped:' + (sim.cfg.seed | 0));
    this.list = []; this.waitSum = 0; this.waitN = 0; this.crossed = 0; this.arrived = 0; this.redStart = 0;
    this.nodes = 0; this.adj = []; this.edges = []; this.xs = []; this.homes = []; this.bins = new Map(); this.seq = 0;
    this.build();
    this.target = Math.min(PED.cap[level], Math.round(this.homes.length * PED.levels[level]));
    for (let i = 0; i < this.target; i++) this.spawn(true);
  }
  /* ----- 걷는 길 ----- */
  edge(a, b, P, o) {
    const S = [0]; for (let i = 1; i < P.length; i++) S.push(S[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of P) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    const e = Object.assign({ a, b, P, S, len: S[S.length - 1], w: 0.6, zones: null, x: null, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, r: Math.hypot(x1 - x0, y1 - y0) / 2 }, o);
    if (a != null) { this.adj[a].push([b, e, 1]); this.adj[b].push([a, e, -1]); }
    this.edges.push(e); return e;
  }
  build() {
    const net = this.net, node = () => { this.adj.push([]); return this.nodes++; };
    const band = (cl) => [cl.sw * 0.42 + 0.45, cl.sw - 0.3];
    // 다리마다 횡단보도 양 끝 — KR(바깥을 볼 때 오른쪽) · KL
    for (const N of net.nodes) for (const l of N.legs) {
      const R = l.road, cl = R.cl; l.ped = null;
      if (!cl.sw || N.gate || N.ctl === 'end') continue;
      const sc = l.end === 'a' ? R.sa : R.L - R.sb, o = shapeAt(R.g, sc, {}), u = l.end === 'a' ? o.h : o.h + Math.PI, fx = Math.cos(u), fy = Math.sin(u);
      let wR, wL;
      if (R.twoWay) { wR = l.outLink.outer(PED.mid) + cl.sh; wL = l.inLink.outer(l.inLink.len - PED.mid) + cl.sh; }
      else { const L = l.outLink || l.inLink, t = l.outLink ? PED.mid : L.len - PED.mid, a = -(L.base - cl.sh), b = L.outer(t) + cl.sh; if (l.outLink) { wR = b; wL = a; } else { wR = a; wL = b; } }
      const [b0, b1] = band(cl), bm = (b0 + b1) / 2, at = (q, d) => [o.x + fx * d - fy * q, o.y + fy * d + fx * q, o.z + 0.15];     // q — 바깥을 볼 때 왼쪽이 +
      l.ped = { KR: node(), KL: node(), wR, wL, bm, bw: b1 - b0, at };
      if (N.ctl === 'signal' || N.ctl === 'stop') {
        const x = { l, N, sig: N.ctl === 'signal', wR, wL, W: wR + wL, bm, ps: [], wait: [], e: null, inL: l.inLink, outL: l.outLink };
        if (x.sig && !(l.walk && l.walk.length)) continue;
        const D = [-(wR + bm), -wR, -(wR) / 2, 0, wL / 2, wL, wL + bm].map((q) => { const p = at(q, PED.mid); if (q >= -wR && q <= wL) p[2] -= 0.12; return p; });
        x.e = this.edge(l.ped.KR, l.ped.KL, D, { w: 3.0, x, f: [fx, fy] });
        if (l.inLink) { l.inLink.xin = x; for (const ln of l.inLink.endLanes) ln.qx = l.inLink.offOf(ln.slot, l.inLink.len - PED.mid); }
        if (l.outLink) { l.outLink.xout = x; for (const ln of l.outLink.startLanes) ln.qo = -l.outLink.offOf(ln.slot, PED.mid); }
        this.xs.push(x);
      }
    }
    const lineX = (p, d, q, e) => { const den = d[0] * e[1] - d[1] * e[0]; if (Math.abs(den) < 1e-6) return null; const t = ((q[0] - p[0]) * e[1] - (q[1] - p[1]) * e[0]) / den; return [p[0] + d[0] * t, p[1] + d[1] * t, t]; };
    // 모퉁이 — 다리 i 의 왼쪽에서 다음 다리의 오른쪽으로
    for (const N of net.nodes) {
      const G = N.legs; if (G.length < 2) continue;
      for (let i = 0; i < G.length; i++) {
        const a = G[i].ped, b = G[(i + 1) % G.length].ped; if (!a || !b || a === b) continue;
        const A = a.at(a.wL + a.bm, 0), A1 = a.at(a.wL + a.bm, 1), B = b.at(-(b.wR + b.bm), 0), B1 = b.at(-(b.wR + b.bm), 1);
        const X = lineX(A, [A1[0] - A[0], A1[1] - A[1]], B, [B1[0] - B[0], B1[1] - B[1]]), P = [a.at(a.wL + a.bm, PED.mid), A];
        for (let j = 1; j < 8; j++) { const s = j / 8, w0 = (1 - s) * (1 - s), w1 = 2 * s * (1 - s), w2 = s * s; P.push(X && X[2] < 0.5 && Math.hypot(X[0] - A[0], X[1] - A[1]) < 60 ? [w0 * A[0] + w1 * X[0] + w2 * B[0], w0 * A[1] + w1 * X[1] + w2 * B[1], A[2]] : [A[0] + (B[0] - A[0]) * s, A[1] + (B[1] - A[1]) * s, A[2]]); }
        P.push(B, b.at(-(b.wR + b.bm), PED.mid));
        // 뾰족한 모퉁이 — 우회전 차가 보도 끝에 바싹 돈다. 차 몸에서 떨어지게 안쪽으로 민다
        const w = Math.min(a.bw, b.bw), q = {}, near = N.conns.filter((c) => c.mv === 'R' && (c.from.link === G[(i + 1) % G.length].inLink || c.to.link === G[i].outLink || c.to.link === G[(i + 1) % G.length].outLink || c.from.link === G[i].inLink));
        for (let j = 1; j < P.length - 1; j++) for (const c of near) for (let s = 0; s < c.len; s += 1) { c.at(s, q); const dx = P[j][0] - q.x, dy = P[j][1] - q.y, d = Math.hypot(dx, dy), m = 1.75 + w / 2; if (d < m && d > 0.01) { P[j][0] += dx / d * (m - d); P[j][1] += dy / d * (m - d); } }
        this.edge(a.KL, b.KR, P, { w });
      }
    }
    // 보도
    const side = new Map();
    for (const L of net.links) {
      const R = L.road, cl = R.cl; if (!cl.sw || L.len < 8) continue;
      let deep = false; const o = {}; for (let t = 0; t <= L.len && !deep; t += 4) { L.center(t, o); deep = o.z < -0.04; } if (deep) continue;
      const lf = L.d > 0 ? R.legA : R.legB, lt = L.d > 0 ? R.legB : R.legA, [b0, b1] = band(cl), bm = (b0 + b1) / 2;
      for (const sd of R.twoWay ? [1] : [1, -1]) {
        const P = [], n = Math.max(2, Math.ceil((L.len - 2 * PED.mid) / 4));
        for (let i = 0; i <= n; i++) { const t = PED.mid + (L.len - 2 * PED.mid) * i / n; L.center(t, o); const off = sd > 0 ? L.outer(t) + cl.sh + bm : L.base - cl.sh - bm; P.push([o.x + Math.sin(o.h) * off, o.y - Math.cos(o.h) * off, o.z + 0.15]); }
        const na = lf.ped ? (sd > 0 ? lf.ped.KR : lf.ped.KL) : node(), nb = lt.ped ? (sd > 0 ? lt.ped.KL : lt.ped.KR) : node();
        side.set(L.id * 2 + (sd > 0 ? 0 : 1), this.edge(na, nb, P, { w: b1 - b0, L, sd, zones: [] }));
      }
    }
    // 건물 문 · 진입로가 보도를 가로지르는 자리
    const q = {};
    for (const B of net.blds) {
      B.pz = null; if (!B.lane) continue;
      const L = B.link, c0 = B.lane.cAt(B.sIn); L.center(c0, q);
      const lat = (B.m.x - q.x) * Math.sin(q.h) - (B.m.y - q.y) * Math.cos(q.h), e = side.get(L.id * 2 + (lat > L.base ? 0 : 1)); if (!e) continue;
      const w = L.road.cl.sw / 2 + 0.5; let a = Infinity, b = -Infinity;
      for (const p of [B.din, B.dout]) for (let i = 0; i < p.n; i++) {          // 굽은 길에서도 맞게 보도 가운데줄에 내려 잰다
        for (let k = Math.max(0, Math.floor((c0 - 22) / 4)); k + 1 < e.P.length && e.S[k] < c0 + 26; k++) {
          const u = e.P[k], v = e.P[k + 1], dx = v[0] - u[0], dy = v[1] - u[1], t = clamp(((p.x[i] - u[0]) * dx + (p.y[i] - u[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
          if (Math.hypot(p.x[i] - u[0] - dx * t, p.y[i] - u[1] - dy * t) < w) { const s = e.S[k] + (e.S[k + 1] - e.S[k]) * t; a = Math.min(a, s); b = Math.max(b, s); }
        }
      }
      if (a > b) { a = c0 - PED.mid; b = a + 10; }
      const z = B.pz = { a: a - 2, b: b + 2, B, n: 0, claim: null, tail: null, since: 0 }; z.e = e; e.zones.push(z);
    }
    for (const e of side.values()) e.zones.sort((x, y) => x.a - y.a);
    // 사람 문 — 진입로 곁, 어느 진입로에도 걸리지 않는 자리 (걸리면 차가 나올 때 피할 데가 없다)
    for (const B of net.blds) {
      if (!B.pz) continue;
      const z = B.pz, e = z.e, s = [z.b + 1.5, z.a - 1.5, z.b + 5, z.a - 5].find((v) => v > 1 && v < e.len - 1 && !e.zones.some((q) => v > q.a - 0.8 && v < q.b + 0.8)); if (s == null) continue;
      const p = this.at(e, s), d = doorPoint(B.m, p[0], p[1]), far = Math.hypot(d.x - B.door.x, d.y - B.door.y) > 5.2;
      // 문이 차 문과 너무 가까우면 (작은 건물) 보도에서 바로 사라진다 — 나오는 차와 겹쳤다
      const h = { B, e, s, door: this.edge(null, null, far ? [p, [d.x, d.y, 0.15]] : [p, [p[0] + 0.01, p[1], p[2]]], { w: 0 }) }; this.homes.push(h);
      const k = Math.floor(B.m.x / 300) + ',' + Math.floor(B.m.y / 300); (this.bins.get(k) || this.bins.set(k, []).get(k)).push(h);
    }
  }
  at(e, s) {
    const S = e.S, P = e.P; let i = Math.min(P.length - 2, Math.max(0, Math.floor(s / (e.len || 1) * (P.length - 1)))); while (i > 0 && S[i] > s) i--; while (i < P.length - 2 && S[i + 1] < s) i++;
    const t = clamp((s - S[i]) / (S[i + 1] - S[i] || 1), 0, 1), a = P[i], b = P[i + 1];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, Math.atan2(b[1] - a[1], b[0] - a[0])];
  }
  /* ----- 나들이 ----- */
  pickTo(h) {
    const kx = Math.floor(h.B.m.x / 300), ky = Math.floor(h.B.m.y / 300);
    for (let k = 0; k < 8; k++) {
      const a = this.bins.get((kx + this.rng.int(-1, 1)) + ',' + (ky + this.rng.int(-1, 1))); if (!a) continue;
      const g = this.rng.pick(a), d = Math.hypot(g.B.m.x - h.B.m.x, g.B.m.y - h.B.m.y); if (g !== h && d > 60 && d < 520) return g;
    }
    return null;
  }
  /** 가장 가까운 길 — 걸음 [{ e, s0, s1 }] (횡단보도 하나는 30 m 로 친다) */
  route(h, g) {
    if (h.e === g.e) return [{ e: h.e, s0: h.s, s1: g.s }];
    const dist = new Map(), prev = new Map(), heap = [], push = (n, d, p) => { if (d < (dist.has(n) ? dist.get(n) : Infinity)) { dist.set(n, d); prev.set(n, p); heapPush(heap, [d, n]); } };
    push(h.e.a, h.s, null); push(h.e.b, h.e.len - h.s, null);
    let end = null, best = Infinity;
    for (let k = 0; heap.length && k < 500; k++) {
      const [d, n] = heapPop(heap); if (d >= best || d > 1100) break; if (d > dist.get(n)) continue;
      for (const [t, s] of [[g.e.a, g.s], [g.e.b, g.e.len - g.s]]) if (n === t && d + s < best) { best = d + s; end = n; }
      for (const [m, e, dir] of this.adj[n]) push(m, d + e.len + (e.x ? 30 : 0), { n, e, dir });
    }
    if (end == null) return null;
    const out = [{ e: g.e, s0: end === g.e.a ? 0 : g.e.len, s1: g.s }];
    let n = end; for (let p = prev.get(n); p; p = prev.get(n)) { out.unshift({ e: p.e, s0: p.dir > 0 ? 0 : p.e.len, s1: p.dir > 0 ? p.e.len : 0 }); n = p.n; }
    out.unshift({ e: h.e, s0: h.s, s1: n === h.e.a ? 0 : h.e.len });
    return out;
  }
  spawn(any) {
    if (this.homes.length < 2) return;
    const h = this.rng.pick(this.homes), g = this.pickTo(h); if (!g) return;
    const r = this.route(h, g); if (!r) return;
    r.unshift({ e: h.door, s0: h.door.len, s1: 0 }); r.push({ e: g.door, s0: 0, s1: g.door.len });
    const p = { id: ++this.seq, r, k: 0, s: r[0].s0, v: this.rng.range(1.12, 1.5), f: this.rng.range(-0.5, 0.5), jt: this.rng.range(0, 1), col: this.rng.int(0, 5), ph: this.rng.range(0, 6), w: 0, z: null, still: false, on: null, nx: null };
    if (any) {                       // 처음에는 길 위 아무 데나 — 횡단보도 · 진입로 위는 빼고
      const k = this.rng.int(1, r.length - 2), q = r[k], s = q.s0 + (q.s1 - q.s0) * this.rng.next();
      if (!q.e.x && !(q.e.zones || []).some((z) => s > z.a - 1 && s < z.b + 1)) { p.k = k; p.s = s; }
    }
    this.list.push(p);
  }
  /* ----- 신호 ----- */
  /** 이 횡단보도가 앞으로 몇 초 열려 있나 (0 이면 닫힘) */
  left(x) {
    const N = x.N, P = N.plan.ph, ok = x.l.walk, c = this.sim.phaseNow(N); let i = c.q, r = 0, lf = c.left;
    if (!ok.includes(i)) return 0;
    if (c.t <= P[i].g) r = P[i].g - c.t;
    for (let n = 1; n < P.length; n++) { i = (i + 1) % P.length; if (!ok.includes(i)) break; r = lf + P[i].g; lf += P[i].g + CN.Y + CN.AR; }
    return r;
  }
  /* ----- 한 걸음 ----- */
  step(dt) {
    for (const x of this.xs) if (x.wait.length) x.wait.length = 0;
    const L = this.list; let gone = 0;
    for (let i = 0; i < L.length; i++) if (this.walk(L[i], dt)) { L[i] = null; gone++; }
    if (gone) { this.list = L.filter(Boolean); this.arrived += gone; }
    if (this.list.length < this.target) this.spawn(false);
  }
  walk(p, dt) {
    const q = p.r[p.k], e = q.e, dir = q.s1 >= q.s0 ? 1 : -1; let s = p.s + dir * p.v * dt;
    p.still = false;
    if (p.nx !== null && (dir > 0 ? s < p.nx : s > p.nx)) { p.s = s; return false; }      // 다음 볼 자리까지는 그냥 걷는다 — 대부분의 걸음이 여기서 끝난다
    if (e.x) {
      const x = e.x, go = (v) => dir > 0 ? v : e.len - v;            // 건너는 쪽에서 본 거리
      const d0 = go(p.s), d1 = go(s), kerb = x.bm - 0.4 - p.jt * 0.55, far = e.len - x.bm;
      if (!p.on) {
        if (d1 >= kerb && d0 < far) {
          if (!this.mayGo(x, p, dir)) { p.w += dt; x.wait.push(p); p.still = true; p.s = d0 < kerb ? (dir > 0 ? kerb : e.len - kerb) : p.s; return false; }
          p.on = x; x.ps.push(p); p.dir = dir; this.waitSum += p.w; this.waitN++; p.w = 0;
          if (x.sig && !(this.left(x) > 0)) this.redStart++;
        }
      } else {
        const Q = d1 - x.bm + (dir > 0 ? 0 : 0);                       // 차도에 든 거리
        if (Q < x.W + 0.3 && this.blocked(x, p, s, dir)) { p.still = true; this.setQ(p, x, dir); return false; }
        if (Q >= x.W + 0.3) { x.ps.splice(x.ps.indexOf(p), 1); p.on = null; this.crossed++; p.done = x; }
      }
      p.s = s; if (p.on) this.setQ(p, x, dir);
    } else {
      if (e.zones && e.zones.length) {
        if (p.z && (dir > 0 ? s > p.z.b : s < p.z.a)) { p.z.n--; p.z = null; }
        if (!p.z) for (const z of e.zones) if (dir > 0 ? p.s <= z.a && s > z.a - 0.05 : p.s >= z.b && s < z.b + 0.05) {
          if (this.busy(z)) { p.still = true; return false; }
          p.z = z; z.n++; break;
        } else if (p.s > z.a && p.s < z.b && !this.busy(z)) { p.z = z; z.n++; break; }
      }
      p.s = s; p.nx = this.ahead(e, s, q.s1, dir, p.z);
    }
    if (dir > 0 ? p.s >= q.s1 : p.s <= q.s1) {
      if (p.z) { p.z.n--; p.z = null; }
      if (++p.k >= p.r.length) return true;
      p.s = p.r[p.k].s0; p.nx = null;
    }
    return false;
  }
  /** 이 토막에서 다음에 살필 자리 — 든 진입로의 끝, 다음 진입로 앞, 토막 끝 */
  ahead(e, s, s1, dir, z) {
    if (z) return dir > 0 ? Math.min(z.b, s1) : Math.max(z.a, s1);
    let n = s1; if (e.zones) for (const q of e.zones) { const a = dir > 0 ? q.a - 0.05 : q.b + 0.05; if (dir > 0 ? a > s && a < n : a < s && a > n) n = a; else if (s > q.a && s < q.b) return null; }
    return n;
  }
  /** 차도 위 옆 자리 q (바깥을 볼 때 왼쪽이 +) 와 가는 쪽 */
  setQ(p, x) { p.q = p.s - x.bm - x.wR; }
  /** 건너기 시작해도 되나 */
  mayGo(x, p, dir) {
    const need = (x.W + 0.8) / p.v;
    if (x.sig) return this.left(x) > need + 0.5 && !this.rush(x, dir);
    return !this.rush(x, dir);
  }
  /** 못 설 만큼 가까이 달려오는 차가 있나 */
  rush(x, dir) {
    if (x.inL) for (const ln of x.inL.endLanes) { const c = ln.cars[ln.cars.length - 1]; if (!c) continue; const sd = ln.stopS - c.s; if (c.v > 0.5 && sd > -1 && sd < c.v * c.v / 7 + 1.5 && !(x.sig && c.conn && this.sim.sig(c.conn) === 'R' && c.conn.mv !== 'R')) return true; }
    if (x.outL) for (const ln of x.outL.startLanes) for (const k of ln.inConns) for (const c of k.cars) { const sd = k.len - c.s; if (c.v > 0.5 && sd < c.v * c.v / 7 + 1) return true; }
    return false;
  }
  /** 다음 걸음이 차 몸 (또는 이제 못 서는 차의 길) 안으로 들어가나 */
  blocked(x, p, s, dir) {
    const q1 = s - x.bm - x.wR, q0 = p.q == null ? p.s - x.bm - x.wR : p.q;
    const hit = (q, c, out) => { const qc = q + (out ? -1 : 1) * (c.lc || 0) * 0.7, h = c.wid / 2 + PED.R + 0.3 + Math.abs(c.lc || 0) * 0.3; return Math.abs(q1 - qc) < h && Math.abs(q1 - qc) < Math.abs(q0 - qc) + 1e-6 && Math.abs(q0 - qc) >= c.wid / 2 + PED.R - 0.05; };
    if (x.inL) for (const ln of x.inL.endLanes) {
      for (let i = ln.cars.length - 1; i >= 0 && i >= ln.cars.length - 2; i--) { const c = ln.cars[i], sd = ln.stopS - c.s; if ((sd < 0.7 || (c.v > 0.4 && sd < c.v * c.v / 8 + 0.4)) && hit(ln.qx, c)) return true; }
      for (const ks of ln.outTo.values()) for (const k of ks) { const c = k.cars[0]; if (c && c.s - c.len < 0.2 && hit(ln.qx, c)) return true; }
    }
    if (x.outL) for (const ln of x.outL.startLanes) {
      const c = ln.cars[0]; if (c && c.s - c.len < 5.2 && hit(ln.qo, c, true)) return true;
      for (const k of ln.inConns) { const c2 = k.cars[k.cars.length - 1]; if (c2 && (k.len - c2.s < 0.15 || (c2.v > 0.4 && k.len - c2.s < c2.v * c2.v / 8 + 0.4)) && hit(ln.qo, c2, true)) return true; }
    }
    return false;
  }
  /* ----- 차가 묻는 것 ----- */
  /** 이 횡단보도에서 옆 자리 qc 를 지나는 차가 기다려야 하나 — sd 앞에 정지할 자리, 못 서면 false */
  yield_(x, qc, v, sd) {
    if (!x || (!x.ps.length && (x.sig || !x.wait.length))) return false;
    if (sd < v.v * v.v / 9 - 0.05) return false;
    const h = v.wid / 2 + PED.R + 0.7 + Math.abs(v.lc || 0), t = Math.max(0, sd) / Math.max(v.v, 2) + 5.5 / Math.max(v.v, 2.5) + 0.6;
    for (const p of x.ps) { const d = (qc - p.q) * p.dir; if (d > -h && (d - h) / p.v < t) return true; }
    return !x.sig && x.wait.length > 0 && sd > 0.4;
  }
  /** 차로 끝의 차 — 제 정지선 앞 (들어가는 쪽), 돌아 나갈 곳이 막혀 있고 앞서 기다리는 차가 있으면 거기서도 */
  holdIn(v, cn, sd) {
    const x = cn.from.link.xin; if (x && this.yield_(x, cn.from.qx, v, sd)) return true;
    const y = cn.to.link.xout; if (!y || (!y.ps.length && (y.sig || !y.wait.length))) return false;
    return (cn.cars.length > 0 || cn.len < v.len + 6) && this.yield_(y, cn.to.qo, { v: 3, wid: v.wid }, sd + cn.len);
  }
  /** 정지선을 넘어 횡단보도에 걸친 채 선 차 — 바로 앞에 사람이 있으면 그대로 */
  holdOn(v, ln) { const x = ln.link.xin; if (!x || !x.ps.length || ln.len - v.s < 0.9) return false; const h = v.wid / 2 + PED.R + 0.45 + Math.abs(v.lc || 0); for (const p of x.ps) { const d = (ln.qx - p.q) * p.dir; if (p.still ? Math.abs(d) < v.wid / 2 + PED.R : d > -h && d < h + 1.2) return true; } return false; }      // ★ 이 차 때문에 멈춰 선 사람은 세지 않는다 — 서로 기다려 둘 다 영영 섰다
  /** 연결로 끝 — 건너편 횡단보도 앞 */
  holdOut(v, cn, dist) { return this.yield_(cn.to.link.xout, cn.to.qo, v, dist); }
  /** 진입로에 차가 들어 있거나 막 들어가려 하나 */
  busy(z) {
    const B = z.B; if (z.tail && (z.tail.gone || z.tail.edge !== B.lane || z.tail.s - B.sOut > z.tail.len + 0.5)) z.tail = null;
    if (z.claim && (z.claim.gone || z.claim.edge !== B.lane || this.sim.time - z.since > 15)) z.claim = null;
    return !!(z.claim || z.tail || B.din.cars.length || B.dout.cars.length);
  }
  /** 들어가려는 차가 진입로를 잡는다 — 사람이 없으면 곧, 있으면 지나가길 기다린다 */
  claim(B, v) {
    const z = B.pz; if (!z || z.claim === v) return true;
    if (z.n > 0 || (this.busy(z) && z.claim)) return false;
    z.claim = v; z.since = this.sim.time; return true;
  }
  free(B) { const z = B.pz; return !z || (z.n === 0 && !z.claim); }
  /* ----- 자리 · 통계 ----- */
  pose(p, o) {
    const q = p.r[p.k], e = q.e, dir = q.s1 >= q.s0 ? 1 : -1, a = this.at(e, p.s), edge = Math.min(p.s, e.len - p.s), off = p.f * e.w * Math.min(1, edge / 1.6);
    o.h = a[3] + (dir < 0 ? Math.PI : 0);
    if (e.f) { o.x = a[0] + e.f[0] * off; o.y = a[1] + e.f[1] * off; } else { o.x = a[0] + Math.sin(a[3]) * off; o.y = a[1] - Math.cos(a[3]) * off; }
    o.z = a[2]; return o;
  }
  stats() { return { n: this.list.length, wait: this.waitN ? this.waitSum / this.waitN : 0, waiting: this.xs.reduce((a, x) => a + x.wait.length, 0), crossed: this.crossed }; }
  /** 끌 때 — 도로망에 남긴 것을 지운다 */
  drop() { for (const L of this.net.links) { L.xin = L.xout = null; } for (const B of this.net.blds) B.pz = null; for (const N of this.net.nodes) for (const l of N.legs) l.ped = null; }
}
