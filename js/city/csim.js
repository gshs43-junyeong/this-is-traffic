/* =============================================================================
   csim.js — 도시 교통 시뮬레이터: 도로망(cnet.js) 위에서 차가 출발지 → 목적지로 달린다

   출발 · 도착 — 도시 밖 출입구(게이트) 또는 건물. 건물은 주차 대수가 있어, 도착한 차는 길가 차로에서
     진입로로 꺾어 건물 문으로 들어가 주차하고(occ +1), 떠나는 차는 문에서 나와 길가 차로 틈을 보고 끼어든다.
     건물 출발은 세워 둔 차가 있는 건물에서, 도착은 빈 자리가 있는 건물로만 고른다.
   차 — IDM(고속도로와 같은 식). 구간 제한속도(도로 종류) · 차로 곡률 · 연결로 곡률에 맞춰 달린다.
     다음 회전에 맞는 차로로 미리 옮기고(옆 차로 뒷차는 틈을 내준다), 놓치면 그 차로에서 갈 수 있는 길로 돌아간다.
   교차로 — 신호(현시 · 황색 · 전적색 · 적신호 우회전 · 꼬리 물기 금지), 일시정지(작은 길은 서고 큰 길을 본다),
     합류(램프는 가속차로에서 본선 틈을 본다). 어느 제어든 교차로 안에서 내 길과 엇갈리는 길에 차가 있으면
     그 차가 지나갈 때까지 들어가지 않는다.
   경로 — 구간마다 최근 통행 시간으로 가장 빠른 길(다익스트라 · 회전 벌점), 교차로를 지날 때 35 % 확률로 다시.
   ========================================================================== */
'use strict';

/* dt 는 차가 많으면(bigN 대 넘게) dtBig 으로 — 대도시 1 만 대에서 0.1 s 로는 실시간을 못 따라갔다.
   0.2 s 로 바꿔도 30000 대/시 대도시 20 분의 도착 · 교착 해소 수가 0.1 s 와 같은 수준이었다 (1970 · 15 대 대 1940 · 15 대) */
const CSIM = { dt: 0.1, dtBig: 0.2, bigN: 2500, turnPen: { L: 14, S: 0, R: 5, U: 30 }, reroute: 0.35, unjamT: 240 };
const CCLASS = [
  { key: 'mini', name: '경차', share: 0.10, len: 3.60, wid: 1.60, hei: 1.52 },
  { key: 'sedan', name: '승용', share: 0.48, len: 4.75, wid: 1.84, hei: 1.45 },
  { key: 'suv', name: 'SUV', share: 0.32, len: 4.70, wid: 1.90, hei: 1.72 },
  { key: 'van', name: '승합', share: 0.10, len: 5.15, wid: 1.99, hei: 1.86 },
];

let cityCarSeq = 0;
class CCar {
  constructor(sim) {
    const rng = sim.rng, c = rng.weighted(CCLASS.map((k) => [k, k.share]));
    this.id = ++cityCarSeq; this.cls = c;
    this.len = c.len * rng.range(0.97, 1.03); this.wid = c.wid; this.hei = c.hei;
    this.color = rng.weighted(CAR_COLORS);
    this.vMul = rng.range(0.9, 1.1);
    // 녹색에 줄이 풀리는 속도(포화 교통류)를 맞춘 값 — 직진 차로 1800~1900 대/시, 회전이 섞이면 1650~1750
    this.T = rng.range(0.9, 1.3); this.s0 = rng.range(1.6, 2.4);
    this.a = rng.range(1.8, 2.4); this.b = 2.3; this.sqrtAB = Math.sqrt(this.a * this.b);
    this.edge = null; this.s = 0; this.v = 0; this.acc = 0;
    this.route = []; this.ri = 0; this.conn = null;
    this.lcT = 0; this.lc = 0;
    this.x = 0; this.y = 0; this.z = 0; this.h = 0; this.p = 0;
    this.stopT = 0; this.stops = 0; this.moving = false; this.dAp = 0;
    this.brake = false;
  }
}

class CitySim {
  constructor(net, cfg) {
    this.net = net; this.cfg = cfg; this.rng = new RNG('city:' + (cfg.seed | 0));
    this.time = 0; this.cars = [];
    this.pendGate = []; this.pendBld = [];
    this.st = { done: 0, trips: [], spawned: 0, hist: [], lost: 0, gaveUp: 0, noWay: 0, unjam: 0, detour: 0, bIn: 0, bOut: 0 };
    for (const B of net.blds) B.occ = B.lane ? Math.round(B.cap * 0.5) : 0;
    // 들어오는 곳과 나가는 곳은 따로 — 일방통행 출입구는 한쪽만 한다
    this.gIn = net.gates.filter((g) => g.inL); this.gOut = net.gates.filter((g) => g.outL);
    this.bldOK = net.blds.filter((B) => B.lane);
    this.tTrip = this.nextExp(cfg.demand);
    this.histT = 0;
    this.ped = null;
    this.retime();
    if (cfg.ped > 0 && typeof CPeds !== 'undefined') this.ped = new CPeds(this, cfg.ped);
  }
  /** 보행자를 켜고 끈다 — 달리는 차는 그대로 (신호 계획은 부르는 쪽이 새로) */
  setPed(level) { if (this.ped) { this.ped.drop(); this.ped = null; } if (level > 0) this.ped = new CPeds(this, level); }
  nextExp(rate) { return rate > 0 ? this.rng.exp(3600 / rate) : Infinity; }
  /** 신호 시작 어긋남 — 연동이면 동쪽으로 가는 직진 녹색이 45 km/h 로 번지게 */
  retime() {
    const coord = !!(this.cfg.coord), vp = 45 * KMH;
    for (const N of this.net.nodes) {
      if (!N.plan) continue;
      const P = N.plan;
      let k = -1;
      if (coord) P.ph.forEach((p, i) => { if (k < 0 && p.conns.some((c) => c.mv === 'S' && Math.abs(wrapPi(c.from.link.center(c.from.link.len, {}).h)) < 0.5)) k = i; });
      if (k >= 0) { let t0 = 0; for (let q = 0; q < k; q++) t0 += P.ph[q].g + CN.Y + CN.AR; N.offset = ((N.x / vp - t0) % P.cyc + P.cyc) % P.cyc; }
      else N.offset = this.rng.range(0, P.cyc);
    }
  }
  /** 연결로의 신호 — 'G' · 'Y' · 'R' (신호 교차로가 아니면 'G') */
  sig(cn) {
    const N = cn.node, P = N.plan;
    if (!P || N.ctl !== 'signal') return 'G';
    let t = (this.time - N.offset) % P.cyc; if (t < 0) t += P.cyc;
    const k = P.ph.length;
    for (let i = 0; i < k; i++) {
      const p = P.ph[i], on = cn.greens.includes(i), nx = cn.greens.includes((i + 1) % k);
      if (t < p.g) return on ? 'G' : 'R';
      t -= p.g;
      if (t < CN.Y) return on ? (nx ? 'G' : 'Y') : 'R';
      t -= CN.Y;
      if (t < CN.AR) return on && nx ? 'G' : 'R';
      t -= CN.AR;
    }
    return 'R';
  }
  phaseNow(N) {
    const P = N.plan; if (!P) return null;
    let t = (this.time - N.offset) % P.cyc; if (t < 0) t += P.cyc;
    for (let q = 0; q < P.ph.length; q++) { const p = P.ph[q], d = p.g + CN.Y + CN.AR; if (t < d) return { q, t, left: d - t, g: p.g }; t -= d; }
    return { q: 0, t: 0, left: 0, g: 0 };
  }

  /* ----- 경로 ----- */
  route(L, goal) {
    const links = this.net.links, N = links.length;
    if (L === goal) return [L];
    const dist = this._rd && this._rd.length === N ? this._rd : (this._rd = new Float64Array(N)), prev = this._rp && this._rp.length === N ? this._rp : (this._rp = new Int32Array(N));
    dist.fill(Infinity); prev.fill(-1); dist[L.id] = 0;
    /* A* — 남은 곧은 거리를 가장 빠른 길(고속도로 100 km/h)로 간다고 본 시간을 더한다 (넘쳐 재지 않으므로 답은 같다).
       대도시(구간 2 천여 개)에서 다익스트라는 통행마다 거의 온 도시를 뒤졌다 */
    const gx = goal.to.x, gy = goal.to.y, iv = 1 / (100 * KMH);
    const hOf = (u) => Math.hypot(links[u].to.x - gx, links[u].to.y - gy) * iv;
    const heap = [[hOf(L.id), L.id]];
    while (heap.length) {
      const [f, u] = heapPop(heap);
      const d = dist[u];
      if (f - hOf(u) > d + 1e-9) continue;
      if (u === goal.id) break;
      for (const e of links[u].next) {
        const nd = d + e.L.tt + CSIM.turnPen[e.mv];
        if (nd < dist[e.L.id]) { dist[e.L.id] = nd; prev[e.L.id] = u; heapPush(heap, [nd + hOf(e.L.id), e.L.id]); }
      }
    }
    if (dist[goal.id] === Infinity) return null;
    const out = []; for (let k = goal.id; k !== -1; k = prev[k]) out.push(links[k]);
    return out.reverse();
  }
  /** L 을 떠났다가 다시 L 로 돌아오는 가장 빠른 길 (L 로 시작해 L 로 끝난다) */
  loopRoute(L) {
    let best = null, bc = Infinity;
    for (const e of L.next) { const r = this.route(e.L, L); if (!r) continue; let c = 0; for (const q of r) c += q.tt; if (c < bc) { bc = c; best = r; } }
    return best ? [L].concat(best) : null;
  }
  goalOf(d) { return d.bld ? d.bld.link : d.gate.outL; }

  /* ----- 통행 ----- */
  newTrip() {
    const rng = this.rng, pIn = clamp(+this.cfg.inner || 0, 0, 1);
    let o = null, d = null;
    if (this.bldOK.length && rng.chance(pIn)) {
      const B = pickW(rng, this.bldOK, (b) => Math.max(0, b.occ - b.queue));
      if (B) o = { bld: B };
    }
    if (!o && this.gIn.length) o = { gate: pickW(rng, this.gIn, (g) => g.w) };
    if (!o) return;
    /* 고속도로 통과 교통 — 고속도로 끝에서 들어온 차의 through 몫은 나들목으로 빠지지 않고 반대쪽 끝(가장 먼 고속도로
       출입구)까지 간다. ★ 출입구를 무게만으로 고르면 고속도로를 가로지르는 차가 몇 % 에 그쳤다 */
    if (o.gate && o.gate.road.cl.fast && rng.chance(this.cfg.through == null ? 0.7 : +this.cfg.through)) {
      let far = null, fd = -1;
      for (const g of this.gOut) if (g !== o.gate && g.road.cl.fast) { const dd = Math.hypot(g.N.x - o.gate.N.x, g.N.y - o.gate.N.y); if (dd > fd) { fd = dd; far = g; } }
      if (far) d = { gate: far };
    }
    if (!d) d = this.pickDest(o);
    if (!d) return;
    const t = { o, d, t0: this.time };
    if (d.bld) d.bld.inbound++;
    if (o.bld) { o.bld.queue++; this.pendBld.push(t); } else this.pendGate.push(t);
  }
  pickDest(o) {
    const rng = this.rng, pIn = clamp(+this.cfg.inner || 0, 0, 1);
    let d = null;
    for (let k = 0; k < 8 && !d; k++) {
      if (this.bldOK.length && rng.chance(pIn)) { const B = pickW(rng, this.bldOK, (b) => Math.max(0, b.cap - b.occ - b.inbound)); if (B) d = { bld: B }; }
      if (!d && this.gOut.length) d = { gate: pickW(rng, this.gOut, (g) => g.w) };
      if (d && ((o.bld && o.bld === d.bld) || (o.gate && o.gate === d.gate))) d = null;
    }
    return d;
  }
  launch() {
    for (const list of [this.pendGate, this.pendBld]) for (let k = 0; k < list.length; k++) if (this.tryLaunch(list[k])) { list.splice(k, 1); k--; }
    for (const list of [this.pendGate, this.pendBld]) while (list.length && this.time - list[0].t0 > 600) { this.dropTrip(list.shift()); this.st.lost++; this.st.gaveUp++; }
  }
  dropTrip(t) { if (t.d.bld) t.d.bld.inbound--; if (t.o.bld) t.o.bld.queue--; }
  tryLaunch(t) {
    const L = t.o.bld ? t.o.bld.link : t.o.gate.inL, goal = this.goalOf(t.d);
    if (t.r === undefined) {
      t.r = this.route(L, goal);
      // 같은 구간 안 — 목적지가 뒤쪽이면 한 바퀴 돌아온다
      if (t.r && L === goal && t.o.bld && t.d.bld && t.d.bld.lane.cAt(t.d.bld.sIn) < t.o.bld.lane.cAt(t.o.bld.sOut) + 5) t.r = this.loopRoute(L);
    }
    if (!t.r && (t.tries = (t.tries || 0) + 1) < 4) {          // 못 가는 곳을 골랐다 (일방통행 · 끊긴 길) — 다른 곳으로
      const d = this.pickDest(t.o);
      if (d) { if (t.d.bld) t.d.bld.inbound--; t.d = d; if (d.bld) d.bld.inbound++; t.r = undefined; return this.tryLaunch(t); }
    }
    if (!t.r) { this.dropTrip(t); this.st.lost++; this.st.noWay++; return true; }
    const v = new CCar(this);
    v.route = t.r; v.ri = 0; v.trip = t; v.dest = t.d; v.ff = 0;
    for (const q of t.r) v.ff += q.ff;
    if (t.o.bld) {                                  // 건물 문 → 진출로
      const B = t.o.bld, p = B.dout;
      if (p.cars.length && p.cars[0].s < v.len + 4) return false;
      if (this.ped && !this.ped.free(B)) return false;            // 문 앞 보도를 사람이 지나는 중
      v.edge = p; v.s = 0; v.v = 0; p.cars.unshift(v);
      B.queue--; B.occ--; B.nOut++; this.st.bOut++;
    } else {
      const want = this.wantLanes(v, L).filter((ln) => ln.t0 <= 0.01);
      const run = t.o.gate.N.ext - 6;      // 출입구 밖에서부터 달려 들어온다 — 출입구에서 만들면 길 한복판에서 불쑥 나타났다
      let best = null, bs = -1;
      for (const ln of want.length ? want : L.startLanes) { const r0 = ln.cars[0], sp = r0 ? r0.s - r0.len + run : 1e9; if (sp > bs) { bs = sp; best = ln; } }
      if (!best || bs < v.len + 8) return false;
      v.edge = best; v.s = -run; v.ff += run / L.vLim; v.v = Math.min(L.vLim * 0.75, best.cars[0] ? best.cars[0].v + 2 : L.vLim);
      this.insertSorted(best, v);
      this.pickConn(v);
    }
    v.tLink = this.time;
    this.cars.push(v); this.st.spawned++;
    this.pose(v);
    return true;
  }

  /* ----- 차로 ----- */
  insertSorted(edge, v) { const a = edge.cars; let i = a.length; while (i > 0 && a[i - 1].s > v.s) i--; a.splice(i, 0, v); }
  remove(edge, v) { const a = edge.cars, i = a.indexOf(v); if (i >= 0) a.splice(i, 1); }
  around(lane, s) { let lead = null, fol = null; for (const c of lane.cars) { if (c.s > s) { lead = c; break; } fol = c; } return { lead, fol }; }
  /** 이 구간에서 다음 구간으로 갈 수 있는 차로 (목적지 건물이 이 구간이면 그 길가 차로) */
  wantLanes(v, L) {
    const nx = v.route[v.ri + 1];
    if (!nx || v.route[v.ri] !== L) {
      if (v.dest && v.dest.bld && v.dest.bld.link === L) return [v.dest.bld.lane];
      return L.endLanes;
    }
    const out = L.endLanes.filter((ln) => ln.outTo.has(nx.id));
    return out.length ? out : L.endLanes;
  }
  pickConn(v) {
    const e = v.edge, nx = v.route[v.ri + 1];
    v.conn = null;
    if (e.kind !== 'lane' || !nx) return;
    const cs = e.outTo.get(nx.id);
    if (!cs) return;
    // 갈래가 여럿이면 그다음 회전에 맞는 차로로 이어지는 것 — 아무 데나 들어가면 짧은 블록에서 회전 차로에 못 닿아 돌아갔다
    const n2 = v.route[v.ri + 2];
    let best = cs[v.id % cs.length], bd = Infinity;
    if (n2 && cs.length > 1) for (const k of cs) { let d = 99; for (const ln of nx.endLanes) if (ln.outTo.has(n2.id)) d = Math.min(d, Math.abs(ln.r - k.to.r)); if (d < bd) { bd = d; best = k; } }
    v.conn = best;
  }
  /** 옆 차로 (dir ±1) 가운데 구간 역 c 에서 앞으로 6 m 넘게 이어지는 것 */
  side(e, dir, c) {
    for (const ln of e.link.lanes) if (ln.r === e.r + dir && ln.t0 <= c - 0.5 && ln.t1 >= c + 6) return ln;
    return null;
  }

  /* ----- 한 걸음 ----- */
  step(dt) {
    const hMax = this.cars.length > CSIM.bigN ? CSIM.dtBig : CSIM.dt;
    let t = dt; while (t > 1e-9) { const h = Math.min(hMax, t); this.sub(h); t -= h; }
    for (const v of this.cars) this.pose(v);         // 자리 · 방향은 그림에만 쓴다 — 걸음마다가 아니라 한 번
  }
  sub(dt) {
    this.time += dt;
    while (this.time >= this.tTrip) { this.newTrip(); this.tTrip += this.nextExp(this.cfg.demand); }
    this.launch();
    for (const ln of this.net.lanes) { if (ln.req.length) ln.req.length = 0; if (ln.drv && ln.drv.length) ln.drv.length = 0; }
    /* 건물로 꺾는 차의 꼬리 · 끼어드는 차 — 길가 차로의 차에게 앞차로 보인다 { s: 뒤끝 자리, c, wait }
       ★ 차로 목록에서 빠지는 순간 안 보이게 두면 뒤차가 꼬리를 뚫고 지나갔다 */
    for (const v of this.cars) {
      const e = v.edge; if (e.kind !== 'din' && e.kind !== 'dout') continue;
      const B = e.bld, q = B.lane.drv || (B.lane.drv = []);
      if (e.kind === 'din') { if (v.s < v.len + 1) q.push({ s: B.sIn + v.s - v.len, c: v }); }
      else if (v.go) q.push({ s: B.sOut - v.len - 0.5, c: v });
      else if (v.stopT > 6 && e.cars[e.cars.length - 1] === v) q.push({ s: B.sOut - v.len - 5, c: v, wait: true, at: B.sOut });
    }
    for (const v of this.cars) this.decide(v);
    this.unjam();
    // 간선마다 차의 순번 — accel 이 indexOf 로 찾으면 차가 많은 대도시에서 차로마다 n² 이었다
    const stamp = (this._stamp = (this._stamp || 0) + 1);
    for (const v of this.cars) { const e = v.edge; if (e._st !== stamp) { e._st = stamp; const a = e.cars; for (let i = 0; i < a.length; i++) a[i]._i = i; } }
    for (const v of this.cars) v.acc = this.accel(v);
    const fin = [];
    for (const v of this.cars) {
      const nv = Math.max(0, v.v + v.acc * dt);
      v.s += (v.v + nv) * 0.5 * dt; v.v = nv;
      v.brake = v.acc < -0.8 || (v.v < 0.1 && v.acc < 0.05);
      if (v.v < 0.3) { v.stopT += dt; if (v.moving) { v.stops++; v.moving = false; } } else { v.stopT = 0; if (v.v > 2) v.moving = true; }
      const e = v.edge;
      if (e.kind === 'lane' && (e.link.to.ctl === 'signal' || e.link.to.ctl === 'stop')) v.dAp += dt * (1 - Math.min(1, v.v / e.link.vLim));
      if (v.lc) v.lc = Math.sign(v.lc) * Math.max(0, Math.abs(v.lc) - dt * 1.3);
      v.lcT -= dt;
      if (v.teleport ? (v.tf = (v.tf || 0) + dt) > 1.2 : this.advance(v)) fin.push(v);
    }
    for (const v of fin) this.finish(v);
    if (this.ped) this.ped.step(dt);
    this.histT += dt;
    if (this.histT >= 10) { this.histT = 0; this.record(); }
  }

  decide(v) {
    const e = v.edge;
    if (e.kind !== 'lane') return;
    const L = e.link, want = this.wantLanes(v, L), dEnd = e.len - v.s, ok = want.includes(e);
    const c = e.cAt(v.s);
    // ★ 끝내 차로를 못 바꿔 서 있으면 이 차로에서 갈 수 있는 길로 바꾼다 (안 그러면 그 차로가 영영 막힌다)
    if (!ok && e.stopS - v.s < 4 && v.v < 0.5 && v.stopT > 8 && e.outTo.size) { this.detour(v); return; }
    let dir = 0;
    if (!ok) { let best = want[0]; for (const w of want) if (Math.abs(w.r - e.r) < Math.abs(best.r - e.r)) best = w; dir = best.r > e.r ? 1 : -1; }
    if (!ok && dEnd < Math.max(80, v.v * 5)) { const t = this.side(e, dir, c); if (t) t.req.push(v); }
    if (v.lcT > 0 || Math.abs(v.lc || 0) > 0.6) return;      // 먼저 바꾸던 것을 거의 마친 뒤에
    if (v.prevE && v.s - (v.prevE.bld ? v.prevE.bld.sOut : 0) < v.len + 0.5) return;      // ★ 꼬리가 아직 앞 길(진입로 · 교차로)에 있을 때 바꾸면 비스듬한 몸이 한순간에 펴진다
    let target = null, must = false;
    if (!ok) { target = this.side(e, dir, c); must = true; }
    else if (want.length > 1 && dEnd > 30 && v.v < L.vLim * 0.7) {
      const me = this.gapAhead(e, v);
      for (const dk of [-1, 1]) {
        const ln = this.side(e, dk, c);
        if (!ln || !want.includes(ln)) continue;
        const s2 = ln.sAtC(c), { lead } = this.around(ln, s2);
        const g = lead ? lead.s - lead.len - s2 : ln.len - s2;
        if (g > me + 25 && (!lead || lead.v > 1 || g > 40)) { target = ln; break; }
      }
    }
    if (!target) return;
    if (this.ped && L.xin && L.xin.ps.length && e.stopS - v.s < v.v * v.v / 7 + 5) return;      // 횡단보도에 사람이 있으면 정지선 앞에서 끼어들지 않는다 — 옮긴 차로의 사람 앞에서 못 섰다
    const s2 = target.sAtC(c);
    const { lead, fol } = this.around(target, s2);
    let gL = lead ? lead.s - lead.len - s2 : 1e9, gF = fol ? s2 - v.len - fol.s : 1e9;
    // 구간 시작 — 꼬리가 아직 교차로 안이면 안 바꾼다. 옆 차로로 막 들어올 차(연결로 위)도 뒷차로 본다
    if (s2 < v.len + 1) return;
    if (v.dest.bld && v.dest.bld.lane === target && Math.abs(v.dest.bld.sIn - s2) < 3) return;      // 진입로 바로 앞에서 옮기면 옆으로 튀며 꺾는다
    if (!fol && s2 < 40) for (const k of target.inConns || []) { const c = k.cars[k.cars.length - 1]; if (c && k.len - c.s + s2 - v.len < 2.5 + c.v * 0.9) return; }
    for (const q of target.drv || []) if (!q.wait && q.s < s2 + 2 + v.v && q.s + q.c.len > s2 - v.len - 1) return;
    const need = must && dEnd < 40 ? 0.6 : 1;
    // 속도 차만큼 더 — 느린 앞차 뒤로 빠르게 끼어들면 못 서고 포개졌다
    const dvL = lead ? Math.max(0, v.v - lead.v) : 0, dvF = fol ? Math.max(0, fol.v - v.v) : 0;
    if (gL < (2 + v.v * 0.5) * need + dvL * dvL / 6 || gF < (2.5 + (fol ? fol.v * 0.9 : 0)) * need + dvF * dvF / 6) return;
    this.remove(e, v); v.edge = target; v.prevE = null; v.lcE = e; v.s = s2; this.insertSorted(target, v);
    v.lc = (v.lc || 0) + L.offOf(e.slot, c) - L.offOf(target.slot, c);      // ★ 남은 옆 거리에 더한다 — 덮어쓰면 옆으로 튄다
    v.lcT = must ? 1.5 : 4;
    this.pickConn(v);
  }
  detour(v) {
    const e = v.edge, goal = this.goalOf(v.dest);
    let best = null, bc = Infinity, bg = null;
    for (const [lid] of e.outTo) {
      const r = this.route(this.net.links[lid], goal);
      if (!r) continue;
      let c = 0; for (const q of r) c += q.tt;
      if (c < bc) { bc = c; best = r; }
    }
    if (best) { v.route = v.route.slice(0, v.ri + 1).concat(best); this.pickConn(v); this.st.detour++; return; }
    // ★ 이 차로로는 목적지에 못 닿으면 닿는 가장 가까운 출입구로 나간다 — 안 그러면 정지선에서 영영 길을 막았다
    for (const [lid] of e.outTo) for (const g of this.gOut) {
      const r = this.route(this.net.links[lid], g.outL); if (!r) continue;
      let c = 0; for (const q of r) c += q.tt;
      if (c < bc) { bc = c; best = r; bg = g; }
    }
    if (!best) return;
    if (v.dest.bld) v.dest.bld.inbound--;
    v.dest = { gate: bg }; v.route = v.route.slice(0, v.ri + 1).concat(best); this.pickConn(v); this.st.detour++;
  }
  /** 마지막 장치 — 정지선 맨 앞에서 4 분 넘게 못 움직인 차는 도로망에서 뺀다 (교차로끼리 서로 막은 교착) */
  unjam() {
    if ((this._uj = (this._uj || 0) + 1) % 20) return;
    for (const v of this.cars) {
      if (v.stopT < CSIM.unjamT) continue;
      const e = v.edge;
      if (e.kind === 'dout') { if (v.stopT > CSIM.unjamT * 2) v.teleport = true; continue; }
      if (e.kind !== 'lane' || e.cars[e.cars.length - 1] !== v || e.len - v.s > 8) continue;
      v.teleport = true;
    }
  }
  gapAhead(e, v) { const i = e.cars.indexOf(v), l = e.cars[i + 1]; return l ? l.s - l.len - v.s : e.len - v.s; }

  /** 들어갈 차로에 내 차가 설 자리가 있나 (교차로 막기 금지)
      ★ 지금 빈 자리가 아니라 '앞차들이 다 섰을 때' 남을 자리로 잰다 — 막 건너가 달리는 앞차를 선 차로 보면
      녹색인데 뒤차를 정지선에 다시 세워, 차로당 녹색 용량이 절반(1000 대/시)이었다 */
  spaceOK(cn, v) {
    const out = cn.to, q = out.cars;
    let rear = out.len;                              // 마지막 차가 섰을 때의 꼬리
    for (let i = q.length - 1; i >= 0; i--) { const c = q[i]; rear = (c.v < 1 ? c.s : Math.max(c.s, Math.min(out.len, rear - 2))) - c.len; }
    for (const k of out.inConns) for (const c of k.cars) rear -= c.len + 2;
    return rear > v.len + 2.5 + (this.ped && out.link.xout ? 4.2 : 0);      // 보행자가 있으면 건너편 횡단보도도 비워 둔다
  }
  /** 교차로 안이 비었나 — 엇갈리는 길 위에 아직 엇갈림 점을 못 지난 차가 있으면 아니다.
      ahead 면 나보다 먼저인 길(높은 순위, onlyGreen 이면 녹색인 길)로 곧 들어올 차도 본다 */
  clear(cn, ahead, onlyGreen) {
    for (const c of cn.conf) {
      const k = c.k;
      for (const o of k.cars) if (o.s - o.len < c.sOt + 1.5) return false;
      if (!ahead) continue;
      if (onlyGreen ? this.sig(k) === 'R' : k.rank <= cn.rank) continue;
      const a = k.from;
      for (let q = a.cars.length - 1; q >= 0; q--) {
        const o = a.cars[q], d = a.len - o.s;
        if (d > 60) break;
        // 녹색인 차는 정지선에 서 있어도(이제 막 켜졌다) 먼저다 — 적신호 우회전이 좌회전 녹색을 가로챘다
        if (o.conn === k && d < Math.max(onlyGreen ? 16 : 6, o.v * 4.5)) return false;
      }
    }
    return true;
  }

  accel(v) {
    const e = v.edge;
    // ★ 연결로에는 link 가 없다 — 5 m/s 로 두었더니 녹색에 직진하는 차도 교차로마다 18 km/h 로 급제동했다. 앞뒤 구간의 제한속도를 쓴다
    const L = e.link, vLim = L ? L.vLim : e.vLim || 5;
    let vDes = e.kind === 'conn' ? Math.min(vLim * v.vMul, e.vmax) : e.kind === 'lane' ? vLim * v.vMul : e.vmax;
    let acc = Infinity;
    const lim = (gap, dv) => { const a = idmAccel(v.v, vDes, gap, dv, v.a, v.T, v.s0, v.sqrtAB); if (a < acc) acc = a; };
    // 앞차 — 이 간선, 없으면 갈 연결로 · 그 다음 차로
    const i = e.cars[v._i] === v ? v._i : e.cars.indexOf(v);
    let lead = e.cars[i + 1], gap = lead ? lead.s - lead.len - v.s : 0;
    const dist = e.len - v.s;
    if (!lead && (e.kind === 'lane' || e.kind === 'conn')) {
      let nx = e.kind === 'lane' ? v.conn : e.to, base = dist;
      for (let hop = 0; nx && hop < 2 && base < 90; hop++) {
        if (nx.cars.length) { lead = nx.cars[0]; gap = base + lead.s - lead.len; break; }
        base += nx.len; nx = nx.kind === 'conn' ? nx.to : null;
      }
    }
    if (lead) lim(gap, v.v - lead.v);
    // 차로를 바꾸는 중 — 몸이 아직 옛 차로에 걸쳐 있으면 옛 앞차도 본다 (안 보면 서 있는 옛 앞차 옆구리를 긁고 지나갔다)
    if (e.kind === 'lane' && v.lcE && Math.abs(v.lc) > 1.1 && v.lcE.link === L) {
      const s2 = v.lcE.sAtC(e.cAt(v.s)), old = this.around(v.lcE, s2).lead;
      if (old && old.s - old.len - s2 < 40) lim(Math.max(0.3, old.s - old.len - s2), v.v - old.v);
    }
    // 같은 차로로 모이는 다른 연결로의 차 — 끝에 가까운 차가 먼저 (안 보면 우회전 · 좌회전 차가 한 차로에 포개져 들어간다)
    if (e.kind === 'conn' && dist < 28 && e.to.inConns) for (const k of e.to.inConns) {
      if (k === e) continue;
      for (const c of k.cars) { const r = k.len - c.s; if (r < dist || (r === dist && c.id < v.id)) { const g = dist - r - c.len; if (g < 20) lim(Math.max(0.1, g), v.v - c.v); } }
    }
    // 같은 차로에서 다른 쪽으로 갈라진 앞차 — 꼬리가 아직 갈림목에 있는 동안
    const dv = e.kind === 'lane' ? (dist < 40 && v.conn ? v.conn.div : null) : e.kind === 'conn' ? e.div : null;
    if (dv) for (const { k, s: sd } of dv) for (const c of k.cars) {
      const back = c.s - c.len;            // ★ sd — 두 길이 차 폭만큼 벌어지는 곳. 4 m 로 잡으면 느리게 도는 우회전 차 옆구리를 직진 차가 긁었다
      if (back < sd && (e.kind === 'lane' || c.s > v.s)) lim(Math.max(0.1, e.kind === 'lane' ? dist + back : back - v.s), v.v - c.v);
    }
    if (e.drv && e.drv.length) for (const q of e.drv) {
      const g = q.s - v.s;
      if (q.wait) {        // 오래 기다린 차에게 한 대씩 — 앞이 막혀 천천히 갈 때만 자리를 비워 준다
        if (g > 0 && g < 12 && v.v < 4 && (!lead || (lead.s > q.at && lead.v < 3))) lim(Math.max(0.1, g), v.v);
      } else if (g > -q.c.len && g < 90) lim(Math.max(0.1, g), v.v - q.c.v);
    }
    // 굽은 길 — 앞 45 m 안의 곡률 속도까지 줄일 수 있게
    if (e.vk) {
      for (const d of [0, 12, 25, 45]) {
        const s = v.s + d;
        let vk = s <= e.len ? e.vmaxAt(s) : (e.kind === 'lane' && v.conn ? v.conn.vmax : 99);
        const va = Math.sqrt(vk * vk + 2 * 1.6 * d);
        if (va < vDes) vDes = va;
      }
    }
    if (e.kind === 'lane') {
      // 끼어들려는 옆 차에게 틈을 (살짝만 줄인다)
      if (e.req.length) for (const r of e.req) {
        if (r === v) continue;
        const rs = e.sAtC(r.edge.cAt(r.s)), g = rs - r.len - v.s;
        // ★ 거의 선 채 이미 바싹 붙었으면 양보하지 않는다 — 들어올 자리가 안 나는데 서로 기다려 좌회전 차로가 녹색에도 멈춰 있었다
        if (g > (v.v < 2 ? 1.9 : -1) && g < 10 + v.v * 1.2) { const a = idmAccel(v.v, vDes, Math.max(0.3, g), v.v - r.v, v.a, v.T, v.s0, v.sqrtAB); acc = Math.min(acc, Math.max(a, -2.5)); }
      }
      const last = v.ri === v.route.length - 1 || v.route[v.ri] !== L;
      // 목적지 건물 — 진입로 앞에서 걷듯이
      if (v.dest.bld && v.dest.bld.lane === e && last) {
        const ds = v.dest.bld.sIn - v.s;
        if (ds > -0.5) { const va = Math.sqrt(2 * 1.8 * Math.max(0, ds)) + 3.5; if (va < vDes) vDes = va; lim(1e4, 0); }
        if (this.ped && ds > -0.5 && ds < 12 && ((lead && lead.s < v.dest.bld.sIn) || !this.ped.claim(v.dest.bld, v))) lim(Math.max(0.05, ds - 0.4), v.v);
        if (lead && ds < 15 && gap - ds < 4) lim(Math.max(0.1, ds + 0.5), v.v);      // 앞차 꼬리가 꺾을 자리를 막고 있다
      }
      const N = L.to;
      if (this.ped && v.conn) {
        const sd = e.stopS - v.s;
        if (sd > 0.3 && sd < 45 && this.ped.holdIn(v, v.conn, sd)) { lim(Math.max(0.05, sd - 0.2), v.v); if (v.go && sd > -0.2) v.go = false; }
        else if (sd <= 0.3 && this.ped.holdOn(v, e)) lim(0.1, v.v);
      }
      if (N.ctl !== 'gate') {
        if (!v.conn) {
          if (!(v.dest.bld && v.dest.bld.link === L && last)) lim(Math.max(0.05, (e.stopS - v.s > -0.3 ? e.stopS - v.s : dist - 0.4) - 0.1), v.v);      // 차로를 못 바꾼 차도 정지선에 선다 (횡단보도를 막고 섰다)
        } else if (!v.go) {
          // ★ '정지선에 닿았다'는 IDM 정지 간격(s0, 1.6~2.4 m) 만큼 여유를 둔다 — 2 m 로 재면 영영 닿지 않아 일시정지에서 섰다
          const cn = v.conn, sd = e.stopS - v.s, near = v.s0 + 1.4;
          let stop = false;
          if (cn.mv !== 'S' || cn.vmax < vDes) {      // 회전 속도에 맞춰 미리
            const va = Math.sqrt(cn.vmax * cn.vmax + 2 * 1.6 * Math.max(0, dist));
            if (va < vDes) { vDes = va; lim(1e4, 0); }
          }
          if (N.ctl === 'signal') {
            const s = this.sig(cn);
            if (s === 'G') stop = sd < 25 && (!this.spaceOK(cn, v) || !this.clear(cn, false));
            else if (s === 'Y') { if (v.yDec == null) v.yDec = sd < v.v * v.v / (2 * 3.2) + 1.0; stop = !v.yDec; }
            else {
              stop = true;
              if (cn.mv === 'R' && v.stopT > 1.5 && sd < near && this.spaceOK(cn, v) && this.clear(cn, true, true)) { stop = false; v.go = true; }
            }
            if (s !== 'Y') v.yDec = null;
          } else if (N.ctl === 'stop') {
            if (cn.minor && !v.halted) { stop = true; if (v.v < 0.4 && sd < near) v.halted = true; }
            else if (sd < 20) { stop = !this.spaceOK(cn, v) || !this.clear(cn, true); if (!stop && sd < near) v.go = true; }
          } else if (cn.conf.length && dist < 25) {
            stop = !this.clear(cn, true);
            if (!stop && dist < near) v.go = true;
          }
          if (stop) lim(Math.max(0.05, (N.ctl === 'signal' || N.ctl === 'stop' ? sd : dist - 0.4) - 0.2), v.v);
        }
      }
    } else if (this.ped && e.kind === 'conn' && dist < 25 && this.ped.holdOut(v, e, dist)) {
      lim(Math.max(0.05, dist - 0.3), v.v);
    } else if (e.kind === 'dout') {
      // 길가 차로로 끼어들 틈이 날 때까지 진출로 끝에서 기다린다
      const w = e.bld.sWait - v.s;
      if (!v.go) { if (w < 4 && this.joinOK(v)) v.go = true; else if (w < 14) lim(Math.max(0.05, w + v.s0 - 0.3), v.v); }
    }
    if (acc === Infinity) acc = idmAccel(v.v, vDes, 1e4, 0, v.a, v.T, v.s0, v.sqrtAB);
    return clamp(acc, -8, v.a);
  }
  joinOK(v) {
    const B = v.edge.bld, ln = B.lane, s = B.sOut;
    const { lead, fol } = this.around(ln, s);
    // 기다리는 자리에서 차로까지 가는 데 2 초 남짓 — 그 사이 다가올 몫까지 본다
    if (lead && lead.s - lead.len - s < 5) return false;
    if (fol && s - v.len - fol.s < 4 + fol.v * 3.2) return false;
    for (const q of ln.drv || []) if (q.c !== v && !q.wait && q.s < s + 5 && q.s + q.c.len > s - v.len - 4) return false;
    for (const k of s < 40 ? ln.inConns || [] : []) { const c = k.cars[k.cars.length - 1]; if (c && k.len - c.s + s - v.len < 4 + c.v * 3.2) return false; }
    return true;
  }

  advance(v) {
    const e = v.edge;
    // 목적지 건물 — 길가 차로에서 진입로로
    if (e.kind === 'lane' && v.dest.bld && v.dest.bld.link === e.link && (v.ri === v.route.length - 1 || v.route[v.ri] !== e.link)) {
      const B = v.dest.bld;
      if (e === B.lane && v.s >= B.sIn - 0.3 && (!this.ped || this.ped.claim(B, v))) {
        this.remove(e, v); v.edge = B.din; v.s -= B.sIn; v.v = Math.min(v.v, 5); B.din.cars.unshift(v);
        return false;
      }
      if (e.cAt(v.s) > B.lane.cAt(B.sIn) + 3 && !v.looped) {     // 지나쳤다 — 한 바퀴 돌아 다시 온다
        const r = this.loopRoute(e.link);
        if (r) { v.route = v.route.slice(0, v.ri).concat(r); this.pickConn(v); v.looped = true; }
      }
    }
    while (v.s >= v.edge.len) {
      const cur = v.edge;
      if (cur.kind === 'lane') {
        if (cur.link.to.gate) return v.s > cur.len + cur.link.to.ext - 6;
        if (!v.conn) { v.s = cur.len; v.v = 0; return false; }
        this.remove(cur, v); v.s -= cur.len; v.edge = v.conn; v.conn.cars.unshift(v);
        const N = cur.link.to;
        if (N.ctl === 'signal' || N.ctl === 'stop') { N.dSum += v.dAp; N.dN++; }
        v.dAp = 0; v.go = false; v.halted = false; v.yDec = null;
      } else if (cur.kind === 'conn') {
        const out = cur.to;
        this.remove(cur, v); v.s -= cur.len; v.edge = out; v.prevE = cur; this.insertSorted(out, v);
        const L0 = v.route[v.ri]; if (L0) { const tt = this.time - v.tLink; L0.tt = L0.tt * 0.8 + tt * 0.2; L0.ttAt = this.time; }
        v.tLink = this.time; v.looped = false;
        v.ri++;
        if (v.route[v.ri] !== out.link) v.route = v.route.slice(0, v.ri).concat([out.link]);
        if (this.rng.chance(CSIM.reroute) && v.ri < v.route.length - 1) {
          const r = this.route(out.link, this.goalOf(v.dest));
          if (r && !(v.dest.bld && out.link === v.dest.bld.link)) v.route = v.route.slice(0, v.ri).concat(r);
        }
        this.pickConn(v);
      } else if (cur.kind === 'din') {
        return v.s > cur.len + v.len + 0.4;      // 꽁무니까지 문 안으로 들어간 뒤에
      } else if (cur.kind === 'dout') {
        const B = cur.bld;
        this.remove(cur, v); v.edge = B.lane; v.s = B.sOut + (v.s - cur.len); v.prevE = cur; this.insertSorted(B.lane, v);
        if (this.ped && B.pz) B.pz.tail = v;
        v.tLink = this.time; v.ri = 0; v.go = false;
        this.pickConn(v);
        return false;
      }
    }
    return false;
  }
  finish(v) {
    this.remove(v.edge, v);
    const i = this.cars.indexOf(v); if (i >= 0) this.cars.splice(i, 1);
    v.gone = true;
    if (v.teleport) { this.st.unjam++; if (v.dest.bld) v.dest.bld.inbound--; return; }
    if (v.dest.bld) { const B = v.dest.bld; B.inbound--; B.occ++; B.nIn++; this.st.bIn++; }
    const tt = this.time - v.trip.t0;
    this.st.done++;
    this.st.trips.push({ t: this.time, tt, delay: Math.max(0, tt - v.ff), stops: v.stops, ff: v.ff });
    if (this.st.trips.length > 5000) this.st.trips.shift();
  }

  /** 차체 자리 — 뒤끝도 온 길 위에 둔다. ★ 앞 범퍼의 방향만 쓰면 꺾는 순간 꼬리가 옆 차로로 휙 돌아 옆차와 겹쳤다 */
  pose(v) {
    const e = v.edge, p = e.at(v.s, this._pp || (this._pp = {})), px = p.x, py = p.y, pz = p.z;
    let h = p.h;
    const pe = e.kind === 'lane' ? v.prevE : null, s0 = pe && pe.bld ? pe.bld.sOut : 0;      // 앞서 온 길과 이 차로에 들어선 자리
    if (e.kind !== 'lane' || (pe && v.s - s0 < v.len)) {
      const sr = v.s - v.len, q = this._pq || (this._pq = {});
      let b = e, sb = sr;
      if (sr < 0) {
        if (e.kind === 'conn') { b = e.from; sb += b.len; }
        else if (e.kind === 'din') { b = e.bld.lane; sb += e.bld.sIn; }
      }
      if (pe && v.s - s0 < v.len) { b = pe; sb = pe.len + sr - s0; }
      b.at(sb, q);
      if (Math.hypot(px - q.x, py - q.y) > 0.5) h = Math.atan2(py - q.y, px - q.x);
    }
    let al = 1; if (e.kind === 'lane') { if (e.link.from.gate && v.s < 0) al = (v.s + e.link.from.ext - 6) / 45; else if (e.link.to.gate && v.s > e.len) al = (e.len + e.link.to.ext - 6 - v.s) / 45; }
    v.al = clamp(v.tf ? Math.min(al, 1 - v.tf / 1.2) : al, 0, 1);      // 도시 밖 길 끝에서 옅어지며 드나든다
    let x = px, y = py;
    if (v.lc) {      // 옆 거리는 도로 방향에 수직으로 — 넓어지는 차로(테이퍼)의 비스듬한 방향으로 재면 바꾸는 순간 0.8 m 앞뒤로 튄다
      const hr = e.kind === 'lane' ? e.link.center(e.cAt(v.s), this._pc || (this._pc = {})).h : h;
      x += Math.sin(hr) * v.lc; y -= Math.cos(hr) * v.lc;
    }
    v.h = h; v.p = p.p || 0;
    v.x = x - Math.cos(h) * v.len / 2; v.y = y - Math.sin(h) * v.len / 2; v.z = pz - Math.sin(v.p) * v.len / 2;
  }

  /* ----- 기록 ----- */
  record() {
    /* 구간 시간 고치기 — ★ 빠져나간 차로만 재면 꽉 막혀 아무도 못 나가는 구간은 옛 값(빠름)으로, 풀린 뒤 아무도 안 가는
       구간은 옛 값(느림)으로 영영 남았다. 서 있는 차의 나이로 올리고, 오래 안 쓰인 값은 처음 값으로 되돌린다 */
    for (const L of this.net.links) {
      let age = 0; for (const ln of L.endLanes) { const c = ln.cars[ln.cars.length - 1]; if (c && c.tLink != null) age = Math.max(age, this.time - c.tLink); }
      if (age > L.tt) L.tt += (age - L.tt) * 0.3;
      else if (this.time - (L.ttAt || 0) > 60) L.tt += (L.tt0 - L.tt) * 0.12;
    }
    const S = this.summary();
    this.st.hist.push({ t: this.time, n: S.n, vAvg: S.vAvg, done: this.st.done, queued: S.queued });
    if (this.st.hist.length > 720) this.st.hist.shift();
    for (const N of this.net.nodes) {
      if (N.dN) { const d = N.dSum / N.dN; N.seen = true; N.dEma = N.dEma ? N.dEma * 0.7 + d * 0.3 : d; N.dSum = 0; N.dN = 0; }
      if (N.dEma || N.seen) { N.seen = true; N.los = losCity(N.dEma); }
    }
  }
  summary() {
    let n = 0, vs = 0, queued = 0;
    for (const v of this.cars) { n++; vs += v.v; if (v.v < 1) queued++; }
    const rec = this.st.trips.filter((t) => this.time - t.t < 600);
    const avg = (f) => (rec.length ? rec.reduce((a, t) => a + f(t), 0) / rec.length : 0);
    let occ = 0, cap = 0; for (const B of this.bldOK) { occ += B.occ; cap += B.cap; }
    return {
      n, vAvg: n ? vs / n : 0, queued, done: this.st.done, perH: Math.round(rec.length * 3600 / Math.max(60, Math.min(600, this.time))),
      tt: avg((t) => t.tt), delay: avg((t) => t.delay), stops: avg((t) => t.stops), waiting: this.pendGate.length + this.pendBld.length, lost: this.st.lost, gaveUp: this.st.gaveUp, noWay: this.st.noWay,
      unjam: this.st.unjam, detour: this.st.detour, occ, cap, bIn: this.st.bIn, bOut: this.st.bOut,
    };
  }
}
/** 가중치로 하나 고르기 (모두 0 이면 null) */
function pickW(rng, arr, w) {
  let s = 0; for (const a of arr) s += Math.max(0, w(a));
  if (s <= 0) return null;
  let u = rng.next() * s;
  for (const a of arr) { u -= Math.max(0, w(a)); if (u <= 0) return a; }
  return arr[arr.length - 1];
}
/** HCM 신호교차로 서비스 수준 — 차당 제어지체 (s) */
function losCity(d) { return d <= 10 ? 'A' : d <= 20 ? 'B' : d <= 35 ? 'C' : d <= 55 ? 'D' : d <= 80 ? 'E' : 'F'; }
function heapPush(h, x) { h.push(x); let i = h.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (h[p][0] <= h[i][0]) break; [h[p], h[i]] = [h[i], h[p]]; i = p; } }
function heapPop(h) {
  const top = h[0], last = h.pop();
  if (h.length) { h[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < h.length && h[l][0] < h[m][0]) m = l; if (r < h.length && h[r][0] < h[m][0]) m = r; if (m === i) break; [h[m], h[i]] = [h[i], h[m]]; i = m; } }
  return top;
}
