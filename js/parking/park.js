/* =============================================================================
   park.js — 주차장 안의 미시 교통 (차량 단위)

   주행     : IDM (traffic.js 의 idmAccel 을 그대로 쓴다). 주차장 서행값으로 다시 맞춘
              v0 ≈ 10 km/h, T = 1.0 s, s0 = 1.5 m. 모서리는 곡률 제한속도(횡가속 1.1 m/s²).
   합류     : 두 길의 차체가 닿기 시작하는 곳(garage.js buildConflicts)을 한 덩어리로 예약한다. 같은 길의 차는 줄지어
              함께 지나고, 다른 길의 차는 그 앞 정지선에서 기다린다. 지나간 뒤 차 한 대가 설 자리가 없으면 예약하지 않는다.
   겹침 방지: 앞차 말고도, 내 차체가 쓸고 갈 자리에 걸린 차(갈라져 나가는 차의 꽁무니 · 조작 중인 차가 쓸 자리)를
              직접 재서 그 앞에 선다.
   주차     : 조작 궤적(maneuver.js)이 쓸 자리를 통째로 비워 확인하고 잡은 뒤에만 시작한다. 후면주차(한국에서 흔함)는
              면을 지나쳐 멈춘 뒤 후진하고, 전면주차는 앞뒤로 몇 번 꺾는다. 뒤차는 그 자리 밖에서 기다린다.
   출차     : 같은 방식 — 궤적이 쓸 자리가 비고 다가오는 차가 설 수 있을 때만 나온다.
   탐색     : 유도 시스템이 없으면 아직 보지 않은 가장 가까운 통로를 차례로 돈다
              (층을 다 보면 다음 층). 통로 입구에서 빈 면이 하나도 안 보이면 75 % 는 건너뛴다.
              유도 시스템이 있으면 차단기에서 빈 면을 하나 배정받아 최단경로로 간다.
   ========================================================================== */
'use strict';

const PCLASS = [
  { key: 'mini', name: '경차', share: 0.10, len: 3.60, wid: 1.60, hei: 1.52 },
  { key: 'sedan', name: '승용', share: 0.48, len: 4.75, wid: 1.84, hei: 1.45 },
  { key: 'suv', name: 'SUV', share: 0.32, len: 4.70, wid: 1.90, hei: 1.72 },
  { key: 'van', name: '승합', share: 0.10, len: 5.15, wid: 1.99, hei: 1.86 },
];
/** 가장 까다로운 차 — 긴 승합이 댈 수 없는 면(통로 끝)을 셀 때 쓴다. ★ s.out 으로 세면 안 된다: 승용만 후진으로 드는 면이 있어 자리 없는 승합이 들어왔다 */
const VAN = { cls: PCLASS[3], len: PCLASS[3].len, wid: PCLASS[3].wid, wb: PCLASS[3].len * 0.6, ohF: PCLASS[3].len * 0.2, ohR: PCLASS[3].len * 0.2 };
const PDT = 0.05;
const V_MAN_F = 1.5, V_MAN_R = 1.0;

class PCar {
  constructor(sim, role, forceKey) {
    const rng = sim.rng;
    const c = forceKey ? PCLASS.find((k) => k.key === forceKey) : rng.weighted(PCLASS.map((k) => [k, k.share]));
    this.id = sim.seq = (sim.seq || 0) + 1;      // 모의마다 1 부터 — 번호로 정하는 버릇이 있어, 이어 세면 같은 시드가 다르게 흘러간다
    this.cls = c; this.role = role;
    this.len = c.len; this.wid = c.wid; this.hei = c.hei;
    this.wb = this.len * 0.6; this.ohF = this.len * 0.2; this.ohR = this.len * 0.2;
    this.color = rng.weighted(CAR_COLORS); this.al = 1; this.tj = 0;
    this.mode = 'drive';
    this.edge = null; this.s = 0; this.v = 0; this.acc = 0;
    this.route = []; this.ri = 0; this.path = null;
    this.prev = null;
    this.vMul = rng.range(0.85, 1.18);
    this.T = rng.range(0.85, 1.25); this.s0 = rng.range(1.2, 1.9);
    this.a = rng.range(1.0, 1.5); this.b = 1.9;
    this.sqrtAB = Math.sqrt(this.a * this.b);
    this.stall = null; this.plan = null; this.man = null;
    this.visited = new Set(); this.seen = new Set(); this.laps = 0;
    this.res = [];              // 예약한 합류 노드들
    this.blink = 0; this.brake = false; this.rev = false;
    this.x = 0; this.y = 0; this.z = 0; this.h = 0; this.p = 0; this.c = 1; this.sn = 0; this.steer = 0;
    this.fp = null;             // 조작이 쓸 자리 (예약한 뒤부터)
    this.t0 = sim.time; this.tGate = 0; this.tPark = 0; this.tReq = 0; this.waitT = 0; this.stopT = 0;
    this.searching = false; this.leaving = false; this.pref = 1;
    this.blinkPhase = rng.next();
    // 전용 구획 자격 — 장애인 표지 4 %, 전기차 15 % (경차 제외), 경형 구획은 경차만
    this.dis = rng.chance(0.04); this.ev = c.key !== 'mini' && rng.chance(0.15);
    this.rude = rng.chance(0.04);          // 전용 구획을 무시하는 운전자
    /* 나중에 쓰는 칸도 미리 만들어 둔다 — 차마다 다른 순서로 붙으면 엔진이 차를 저마다 다른 모양으로 보아 걸음 계산이 느려진다.
       ★ inside 는 false 가 아니라 undefined (아직 길 위 · 나간 뒤 false 와 다르다) */
    this.qW = this.cruise = this.tbT = this.tblink = this.outW = this.planW = this.planT = this.tryT = this.leadGap = 0;
    this.nose = this.inside = this.tArr = this.sw = this.zby = this.why = this.zring = this.zok = this.zw = this.holdAt = this.revPick = undefined;
    this.driverAway = this.balkChk = this.balk = this.noBalk = this.giveUp = this.guided = this.waitFor = this.done = this.broken = undefined;
    this.brokenUntil = this.claim = this.claimZ = this.zones = this.waitX = this.tUnpark = this.nearT = this.missed = undefined;
  }
}

/** 이 차가 이 면을 써도 되는가 (전용 구획) */
function stallOk(v, s) {
  if (!s.type || s.type === 'gen') return true;
  if (v.rude) return s.type !== 'dis';
  if (s.type === 'dis') return v.dis;
  if (s.type === 'ev') return v.ev;
  if (s.type === 'mini') return v.cls.key === 'mini';
  return true;
}

class ParkSim {
  constructor(G, cfg) {
    this.G = G; this.cfg = cfg;
    this.rng = new RNG('park:' + (cfg.seed | 0));
    this.time = 0;
    this.cars = [];
    this.tIn = this.nextExp(cfg.inRate); this.tOut = this.nextExp(cfg.outRate);
    this.tThru = this.nextExp(cfg.thruRate); this.tThruE = this.nextExp(cfg.thruRate);
    this.pending = 0;
    this.st = { inN: 0, outN: 0, lost: 0, gaveUp: 0, search: [], exitT: [], queueT: [], hist: [] };
    this.histT = 0;
    this.peds = [];
    this.prefill(cfg.initOcc);
  }
  /** 통로 고장 — 통로를 달리던 차 한 대가 2~4 분 비상등을 켜고 선다 */
  incident() {
    if (this.brokenCar) return null;
    const c = (this.act || this.cars).filter((v) => v.mode === 'drive' && v.inside && v.v > 0.5 && v.edge && (v.edge.kind === 'loop' || v.edge.kind === 'aisle'));
    if (!c.length) return null;
    const v = this.rng.pick(c);
    v.broken = true; v.brokenUntil = this.time + this.rng.range(120, 240); v.blink = 2;
    this.brokenCar = v;
    return v;
  }
  /** 지금 n 대를 더 들여보낸다 (앞 도로에 차례로 나타난다) */
  addArrivals(n) { this.batch = (this.batch || 0) + n; }
  /** 세워 둔 차 n 대에게 지금 출차를 시킨다 (오래 세운 차부터) */
  addDepartures(n) {
    const cand = this.cars.filter((v) => v.mode === 'parked' && !v.leaving).sort((a, b) => a.tPark - b.tPark);
    let k = 0;
    for (const v of cand) { if (k >= n) break; this.callDriver(v); k++; }
    return k;
  }
  /** 시각 (0~24 h) — 하루 패턴은 아침 7 시에서 시작한다 */
  hour() { return ((this.cfg.pattern && this.cfg.pattern !== 'flat' ? 7 : 0) + this.time / 3600) % 24; }
  /** 시각별 수요 비율 (최대 1). 업무시설: 출근 8~9 시 · 퇴근 18~19 시, 상가: 오후 · 저녁 */
  profile() {
    const P = this.cfg.pattern;
    if (!P || P === 'flat') return { in: 1, out: 1, thru: 1 };
    const h = this.hour(), g = (c, w) => Math.exp(-0.5 * ((h - c) / w) ** 2);
    if (P === 'office') return {
      in: Math.min(1, 0.03 + g(8.4, 0.7) + 0.1 * g(13.1, 0.5) + 0.06 * g(19.5, 1.2)),
      out: Math.min(1, 0.015 + g(18.3, 0.8) + 0.08 * g(12.1, 0.5) + 0.03 * g(15, 2)),
      thru: Math.min(1, 0.25 + 0.75 * Math.max(g(8.3, 1.2), g(18.3, 1.3))),
    };
    return {          // 상가 · 쇼핑
      in: Math.min(1, 0.03 + 0.55 * g(12.3, 1.2) + g(16.5, 2.0) + 0.6 * g(19.5, 1.2)),
      out: Math.min(1, 0.03 + 0.45 * g(14, 1.3) + 0.9 * g(18.8, 2.0) + 0.7 * g(21.2, 0.9)),
      thru: Math.min(1, 0.3 + 0.7 * g(17.5, 3)),
    };
  }
  nextExp(rate) { return rate > 0 ? this.rng.exp(3600 / rate) : Infinity; }

  /* ---------- 시작 점유 ---------- */
  prefill(frac) {
    const st = this.G.stalls.slice();
    for (let i = st.length - 1; i > 0; i--) { const j = Math.floor(this.rng.next() * (i + 1)); const t = st[i]; st[i] = st[j]; st[j] = t; }
    const n = Math.round(st.length * clamp(frac, 0, 1));
    for (let i = 0; i < n; i++) {
      const s = st[i];
      // 전용 구획에는 자격 있는 차를 — 장애인전용은 절반쯤 비워 둔다
      if (s.type === 'dis' && this.rng.chance(0.5)) continue;
      const v = new PCar(this, 'park', s.type === 'mini' ? 'mini' : s.out ? null : this.rng.pick(['sedan', 'suv', 'sedan']));
      if (s.type === 'dis') v.dis = true;
      if (s.type === 'ev') v.ev = true;
      if (!this.kinds(v, s, true).length) continue;
      this.parkAt(v, s, this.rng.chance(this.cfg.revShare) ? 'out' : 'in');
      v.tPark = -this.rng.range(0, 3600);
      this.cars.push(v);
    }
  }
  /** 처음부터 서 있던 차를 면에 놓는다. nose: 'out' = 후면주차(머리가 통로 쪽), 'in' = 전면주차 */
  parkAt(v, s, nose) {
    const j = this.rng;
    nose = this.kinds(v, s, nose === 'out')[0] === 'revIn' ? 'out' : 'in';
    this.toWorld(s, j.range(-0.08, 0.08), MV.restY(v, nose) + j.range(-0.06, 0.06), nose === 'out' ? Math.PI / 2 : -Math.PI / 2, v);
    this.settle(v, s, nose);
  }
  /** ★ 자세는 건드리지 않는다 — 조작이 끝난 자리 그대로 둔다 (면 가운데로 다시 놓으면 경차가 0.6 m 튀었다) */
  settle(v, s, nose) {
    v.mode = 'parked'; v.stall = s; v.nose = nose; v.v = 0; v.edge = null; v.steer = 0;
    this.setSt(s, 'occ'); s.car = v;
    v.blink = 0; v.brake = false; v.rev = false; v.inside = true;
    this.dirty = true; this.actDirty = true;
  }

  /* ---------- 진행 ---------- */
  step(dtTotal) {
    let t = dtTotal;
    while (t > 1e-6) {
      const dt = Math.min(PDT, t);
      this.sub(dt);
      t -= dt;
    }
  }
  sub(dt) {
    const G = this.G, cfg = this.cfg;
    this.time += dt;
    // 도착 — 주차하러 오는 차 · 통과 교통
    /* 하루 패턴이면 설정값을 최대치로 두고 시각별 비율로 솎아 낸다(비균질 포아송 — thinning) */
    const pf = this.profile();
    if (this.time >= this.tIn) { if (this.rng.next() < pf.in) this.pending++; this.tIn = this.time + this.nextExp(cfg.inRate); }
    if (this.pending > 0 && this.spawn(G.streetIn, 'park')) this.pending--;
    if (this.batch > 0) { const v = this.spawn(G.streetIn, 'park'); if (v) { v.noBalk = true; this.batch--; } }   // 일부러 보낸 차는 지나치지 않는다
    // 통과 교통 — 방향마다 thruRate, 차로가 여럿이면 고루 나눈다 (한 차로면 난수를 더 뽑지 않는다)
    const lane = (a) => (a.length > 1 ? a[Math.floor(this.rng.next() * a.length)] : a[0]);
    if (this.time >= this.tThru) { if (this.rng.next() > pf.thru || this.spawn(lane(G.thruW), 'thru')) this.tThru = this.time + this.nextExp(cfg.thruRate); }
    if (this.time >= this.tThruE) { if (this.rng.next() > pf.thru || this.spawn(lane(G.thruE), 'thru')) this.tThruE = this.time + this.nextExp(cfg.thruRate); }
    // 출차 요청 — 세워 둔 차 하나를 고른다
    if (this.time >= this.tOut && this.rng.next() >= pf.out) this.tOut = this.time + this.nextExp(cfg.outRate);
    if (this.time >= this.tOut) {
      this.tOut = this.time + this.nextExp(cfg.outRate);
      // 무작위로 몇 번 뽑아 보고(수천 대를 매번 훑지 않게), 안 되면 전부 훑는다
      const ok = (v) => v && v.mode === 'parked' && !v.leaving && this.time - v.tPark > 45;
      let pick = null;
      for (let t = 0; t < 30 && !pick; t++) { const v = this.cars[Math.floor(this.rng.next() * this.cars.length)]; if (ok(v)) pick = v; }
      if (!pick) { const cand = this.cars.filter(ok); if (cand.length) pick = this.rng.pick(cand); }
      if (pick) this.callDriver(pick);
    }
    // 움직이는 차만 돈다 — 세워 둔 차는 출차할 때까지 건드리지 않는다
    if (this.actDirty || !this.act) this.rebuildAct();
    this.binBodies();
    for (const v of this.act) {
      if (v.mode === 'drive') this.drive(v, dt);
      else if (v.mode === 'man') this.maneuver(v, dt);
      else if (v.mode === 'parked' && v.leaving) {
        if (v.driverAway) continue;          // 운전자가 아직 차로 걸어오는 중
        v.outW = (v.outW || 0) + dt;
        v.tryT -= dt;
        if (v.tryT <= 0) { v.tryT = 0.5; this.tryUnpark(v); }
        v.blink = (v.nose === 'out' ? 1 : -1) * v.stall.side * -1;
      }
    }
    // 간선 위 차 정렬
    for (const v of this.act) if (v.edge && v.edge.cars.length > 1 && v.edge.sortT !== this.time) { v.edge.sortT = this.time; sortByS(v.edge.cars); }
    if (this.peds.length) this.walk(dt);
    if (this.brokenCar && this.time > this.brokenCar.brokenUntil) { this.brokenCar.broken = false; this.brokenCar.blink = 0; this.brokenCar = null; }
    // 교착 풀기 — 합류점 앞에서 4 분 넘게 선 차는 경로 앞의 빈자리로 옮긴다 (SUMO 의 teleport 와 같은 장치)
    this.jamT = (this.jamT || 0) + dt;
    if (this.jamT > 5) {
      this.jamT = 0;
      for (const v of this.act) if (v.mode === 'drive' && v.stopT > 240 && !v.plan && v.edge.kind !== 'entry' && v.edge.kind !== 'exit' && v.edge.kind !== 'street') this.unjam(v);
    }
    // 기록
    this.histT += dt;
    if (this.histT >= 10) { this.histT = 0; this.record(); }
  }

  rebuildAct() {
    let k = 0;
    for (const v of this.cars) if (v.mode !== 'done') this.cars[k++] = v;
    this.cars.length = k;
    this.act = this.cars.filter((v) => v.mode === 'drive' || v.mode === 'man' || (v.mode === 'parked' && v.leaving));
    this.actDirty = false;
  }
  spawn(ed, role) {
    const last = ed.cars[0];
    if (last && last.s - last.len + PK.run < 14) return false;
    const v = new PCar(this, role);
    v.edge = ed; v.s = 2 - PK.run; v.v = ed.vmax * 0.85; v.route = [ed]; v.ri = 0;
    if (role === 'park') {
      const G = this.G;
      v.pref = G.B === 0 ? 1 : G.U === 0 ? -1 : (this.rng.chance(G.B / (G.U + G.B)) ? -1 : 1);
      v.tArr = this.time;
    }
    ed.cars.unshift(v);
    this.cars.push(v); this.actDirty = true;
    this.planAhead(v);
    this.pose(v);
    return v;
  }

  /* ---------- 경로 ---------- */
  planAhead(v, n) {
    while (v.route.length - v.ri <= (n || 3)) {
      const last = v.route[v.route.length - 1];
      const nd = last.to;
      if (!nd.outs.length) break;
      const nx = this.choose(v, nd);
      if (!nx) break;
      v.route.push(nx);
    }
  }
  /** 경로를 다시 정한다. ★ 이미 잡은 합류점까지는 그대로 간다 — 그 앞에서 길을 바꾸면 잡은 구역 가운데 서거나 둘째 구역만 쥔 채 멈춘다 */
  replan(v) {
    let k = v.ri;
    for (let i = v.ri; i < v.route.length; i++) if (v.res.includes(v.route[i].to)) k = Math.max(k, i);
    v.route.length = k + 1; v.path = null;
    this.planAhead(v);
  }
  choose(v, nd) {
    const outs = nd.outs;
    if (outs.length === 1) return outs[0];
    // 차단기 차로가 둘이면 줄이 짧은 쪽으로
    if (outs.every((e) => e.gate)) {
      let best = outs[0], bc = Infinity;
      for (const e of outs) { const c = e.cars.length + (e.gate.busy ? 1 : 0) + this.rng.next() * 0.5; if (c < bc) { bc = c; best = e; } }
      return best;
    }
    if (v.role === 'thru' || v.done) return outs.find((e) => e.kind === 'street') || outs[0];
    if (v.path && v.path.length) {
      if (v.path[0].from === nd) return v.path.shift();
      v.path = null;
    }
    const G = this.G;
    if (v.leaving || v.giveUp) {
      const p = routeTo(G, nd, G.exit) || [];
      v.path = p; return v.path.shift() || outs[0];
    }
    if (!v.inside) {   // 도로 위 — 진입로로
      const ent = outs.find((e) => e.kind === 'entry');
      if (ent && !v.balk) return ent;
      return outs.find((e) => e.kind === 'street');
    }
    if (v.stall) {
      const p = routeTo(G, nd, v.stall.ed, true);
      if (p) { v.path = p; return v.path.shift(); }
    }
    /* 꼬불이 — 빈 자리를 찾는 차는 층을 한 바퀴 돌아 서쪽 통로의 탑 입구에 닿으면 탑을 탄다(가려던 쪽, 없으면 다른 쪽).
       ★ 서쪽 통로로 같은 층을 계속 돌게 두면 찾는 차가 한 층에 몰려(최대 48 대, 평행 경사로는 20 대) 통로 고리가 막혔다 */
    if (G.hx && nd.twIn && v.searching && !v.plan) {
      const want = v.pref === 1 ? 'A' : 'B', has = G.hxIn[nd.level];
      if (nd.twIn.t === want || !has[want]) return nd.twIn.ed;
    }
    return this.searchChoice(v, nd);
  }
  /** 탐색 — 아직 안 본 가장 가까운 주차 통로로 (층을 옮기면 벌점, 선호 방향을 거스르면 큰 벌점) */
  searchChoice(v, nd) {
    const G = this.G, rng = this.rng;
    // 통로 입구에서 들여다보기 — 빈 면이 안 보이면 대개 건너뛴다
    for (const e of nd.outs) {
      if (e.kind === 'aisle' && !v.visited.has(e.id) && !v.seen.has('g' + e.id)) {
        v.seen.add('g' + e.id);
        let free = 0; for (const s of e.stalls) if ((s.state === 'free' || (s.state === 'leave' && s.car && !s.car.driverAway)) && stallOk(v, s)) free++;
        if (!free && rng.chance(0.75)) v.visited.add(e.id);
        else if (free) v.seen.add('f' + e.id);
      }
    }
    for (let pass = 0; pass < 2; pass++) {
      const best = this.nearestUnvisited(v, nd);
      if (best) return best;
      v.visited.clear(); v.seen.clear();   // 다 봤다 — 처음부터 다시 돈다
      // 두 바퀴를 다 돌고도 못 찾으면 나간다 (만차인데 들여보낸 차가 끝없이 맴돌지 않게)
      if (++v.laps >= 2 && !v.stall && !v.plan) { v.giveUp = true; v.searching = false; this.st.gaveUp++; return this.choose(v, nd); }
    }
    return nd.outs.find((e) => e.kind !== 'exit') || nd.outs[0];
  }
  nearestUnvisited(v, nd) {
    const G = this.G, N = G.nodes.length;
    const dist = this._d || (this._d = new Float64Array(N));
    const first = this._f || (this._f = new Array(N));
    dist.fill(Infinity); first.fill(null);
    dist[nd.id] = 0;
    const open = [nd], done = this._dn || (this._dn = new Uint8Array(N)); done.fill(0);
    let best = null, bc = Infinity;
    const lv0 = nd.level, lvF = this.vacancy().lv, lvH = this.vacancy().hl;
    while (open.length) {
      let bi = 0; for (let i = 1; i < open.length; i++) if (dist[open[i].id] < dist[open[bi].id]) bi = i;
      const u = open[bi]; open[bi] = open[open.length - 1]; open.pop();
      if (done[u.id]) continue; done[u.id] = 1;
      if (dist[u.id] > bc) break;
      for (const ed of u.outs) {
        if (ed.kind === 'exit' || ed.kind === 'street') continue;
        const f = u === nd ? ed : first[u.id];
        /* ★ 줄 선 간선(서 있는 차)은 덜 고른다 — 가까운 통로로만 몰리면 그 줄이 경사로까지 올라가고, 만차 직전에는
           찾는 차가 순환 고리를 꽉 채워 서로 막는다 */
        let jam = 0; for (const c of ed.cars) if (c.v < 1 && c !== v) jam++;
        if (ed.stalls.length && !v.visited.has(ed.id) && !v.route.includes(ed, v.ri)) {      // 이미 가기로 한 통로는 본 것으로 친다 — 아니면 같은 고리를 되풀이해 예약한다
          const dl = ed.level - lv0;
          /* 면이 많은 통로를 먼저 (같은 거리에서 둘레길 3 면보다 통로 16 면을 고른다).
             입구에서 들여다보고 빈 면을 본 통로는 더 끌린다 */
          let c = dist[u.id] + Math.abs(dl) * 45 - Math.min(30, ed.stalls.length * 2);
          if (v.seen.has('f' + ed.id)) c -= 25;
          if (dl !== 0 && Math.sign(dl) !== v.pref) c += 350;
          if (dl !== 0 && lvF[ed.level] <= lvH[ed.level]) c += 500;       // 경사로 앞의 층별 표시를 본다 — 빈 면보다 찾는 차가 많은 층으로 몰리면 두 층을 이은 고리가 찬다
          c += jam * 10;
          if (c < bc) { bc = c; best = f; }
        }
        const w = ed.len + (ed.kind === 'rampA' || ed.kind === 'rampB' ? 8 : 0) + (ed.cars.some((c) => c.broken) ? 120 : 0) + jam * 10;
        const to = ed.to;
        if (dist[u.id] + w < dist[to.id]) { dist[to.id] = dist[u.id] + w; first[to.id] = f; open.push(to); }
      }
    }
    return best;
  }

  /* ---------- 주행 ---------- */
  drive(v, dt) {
    const acc = this.accel(v);
    v.brake = acc < -0.6 || (v.v < 0.05 && acc < 0.05);
    v.acc = acc;
    const nv = Math.max(0, v.v + acc * dt);
    if (!v.inside && v.role === 'park' && nv < 1.0) v.qW = (v.qW || 0) + dt;    // 입구 대기 — 들어가기 전 서 있던 시간만
    v.s += (v.v + nv) * 0.5 * dt;
    v.v = nv;
    if (v.v < 0.1) v.stopT += dt; else v.stopT = 0;
    if (v.searching && v.inside && v.edge) v.edge.hunt = (v.edge.hunt || 0) + dt;      // 탐색 열지도
    if (v.inside && !v.leaving && !v.giveUp && !v.done) v.cruise = (v.cruise || 0) + v.v * dt;   // 차단기 → 주차까지 달린 거리
    // 간선 넘기기
    while (v.edge && v.s > v.edge.len) {
      const nx = v.route[v.ri + 1];
      if (!nx) {
        if (this.G.sinks.has(v.edge.to.id)) { if (v.s > v.edge.len + PK.run) { this.finish(v); return; } break; }      // 보이는 길을 따라 더 달리며 옅어진다
        v.s = v.edge.len; v.v = 0; break;
      }
      v.s -= v.edge.len;
      this.moveTo(v, nx);
    }
    if (v.mode !== 'drive') return;
    this.releaseRes(v);
    if (v.role === 'park' && !v.inside && !v.balkChk && !v.noBalk && v.edge === this.G.streetIn && v.edge.len - v.s < 45) {
      v.balkChk = true;
      // 입구 대기열이 길거나 '만차' 표시가 켜져 있으면 대개 들어가지 않고 지나간다
      const S = this.summary();
      if (S.qIn >= this.cfg.balk || (!this.admit(v) && this.rng.chance(0.8))) { v.balk = true; this.st.lost++; v.role = 'thru'; this.replan(v); }
    }
    // ★ 면을 잡았거나 주차 계획이 있는 차는 포기시키지 않는다 — 계획(후진 대기 구간)을 쥔 채 포기하면 통로가 영영 막힌다
    // 도로에서 입구 차례를 기다리다 만차가 이어지면 포기하고 지나간다 (진입로에 들어선 차는 차단기 앞에서 기다린다)
    if (v.role === 'park' && !v.inside && v.edge.kind === 'street' && v.stopT > 45 && (v.stopT > 120 || !this.admit(v))) {
      v.balk = true; this.st.lost++; v.role = 'thru'; this.replan(v);
    }
    if (v.inside && v.searching && !v.giveUp && !v.stall && !v.plan && this.time - v.tGate > 720) {
      v.giveUp = true; v.searching = false; this.st.gaveUp++;
      this.replan(v);
    }
    if (v.waitFor) {
      v.waitT = (v.waitT || 0) + dt;
      if (v.waitT > 45 || !v.stall || v.stall.next !== v) this.dropStall(v);
    }
    this.gateLogic(v, dt);
    /* 차단기가 둘이면 갈라지는 목에서 짧은 줄로 바꿔 선다 — 멀리서 정한 차로를 고집하면 옆 차단기가 비어도 한 줄로 서서
       차로를 늘린 보람이 없었다 */
    const E = v.edge, two = E.two != null ? E.two : (E.two = E.to.outs.length > 1 && E.to.outs.every((e) => e.gate));
    if (two && E.len - v.s < 7) {
      const q = (e) => e.cars.length + (e.gate.busy ? 0.5 : 0), cur = v.route[v.ri + 1], b = E.to.outs.reduce((p, e) => (q(e) < q(p) ? e : p));
      if (cur && b !== cur && q(b) < q(cur) - 0.4 && !v.res.includes(cur.to)) { v.route.length = v.ri + 1; v.route.push(b); v.path = null; this.planAhead(v); }
    }
    if (v.inside && !v.leaving && !v.giveUp) this.parkLogic(v, dt);
    this.pose(v);
    // 갈림길에서 꺾기 전 방향지시등 (15 m 앞까지)
    v.tbT = (v.tbT || 0) - dt;
    if (v.tbT <= 0) {
      v.tbT = 0.5; v.tblink = 0;
      let d = v.edge.len - v.s;
      for (let i = v.ri; i < v.route.length - 1 && d < 15; i++) {
        const e = v.route[i], nx = v.route[i + 1];
        if (e.to.outs.length > 1) {
          const dh = wrapPi(nx.at(Math.min(5, nx.len)).h - e.h[e.n - 1]);
          if (Math.abs(dh) > 0.6) v.tblink = Math.sign(dh);
          break;
        }
        d += nx.len;
      }
    }
  }
  moveTo(v, nx) {
    const old = v.edge;
    const i = old.cars.indexOf(v); if (i >= 0) old.cars.splice(i, 1);
    // 차단기 차로가 짧으면 꽁무니가 차단기를 지나기 전에 다음 간선으로 넘어간다 — 그때 닫는다
    if (old.gate && old.gate.open === v) { old.gate.open = null; old.gate.close = 1; }
    v.edge = nx; v.ri++;
    nx.cars.push(v);
    if (nx.stalls.length && v.searching) v.visited.add(nx.id);
    // 지나온 길은 차체가 걸친 만큼만 남긴다 (꽁무니 자세 · 예약 풀기에 쓴다)
    if (v.ri > 9) { v.route.splice(0, v.ri - 5); v.ri = 5; }
    this.planAhead(v);
  }
  finish(v) {
    const i = v.edge.cars.indexOf(v); if (i >= 0) v.edge.cars.splice(i, 1);
    this.dropRes(v);
    v.mode = 'done'; this.actDirty = true;
  }

  /* ---------- 자리 재기 (겹침 방지) ---------- */
  /** 움직이는 차 · 조작이 잡은 자리를 높이 3.2 m 칸으로 나눠 둔다 */
  binBodies() {
    const B = this.bins || (this.bins = new Map());
    for (const a of B.values()) a.length = 0;
    for (const v of this.act) {
      if (v.mode === 'parked' && !v.fp) continue;
      const k = Math.floor((v.z + 1.6) / 3.2), a = B.get(k);
      if (a) a.push(v); else B.set(k, [v]);
    }
  }
  /** 걸음 가운데 새로 자리를 잡은 차를 더한다 */
  binAdd(v) { const B = this.bins, k = Math.floor((v.z + 1.6) / 3.2); let a = B.get(k); if (!a) B.set(k, a = []); if (!a.includes(v)) a.push(v); }
  /** v 근처(같은 높이)의 움직이는 차마다 f(c) — true 를 돌려주면 멈춘다 */
  nearBodies(v, r, f) {
    const k0 = Math.floor((v.z + 1.6) / 3.2);
    for (let k = k0 - 1; k <= k0 + 1; k++) {
      const a = this.bins && this.bins.get(k); if (!a) continue;
      for (const c of a) {
        if (c === v || c.mode === 'done' || Math.abs(c.z - v.z) > 1.5) continue;
        const dx = c.x - v.x, dy = c.y - v.y;
        if (dx * dx + dy * dy < r * r && f(c)) return true;
      }
    }
    return false;
  }
  /** 경로를 따라 s 만큼 나아간 자세 (앞축 · 뒤축을 길 위에 놓는다) */
  poseAt(v, s, o) {
    const f = this.ptAt(v, s - v.ohF, this._pf || (this._pf = {})), r = this.ptAt(v, s - v.ohF - v.wb, this._pr || (this._pr = {}));
    const dx = f.x - r.x, dy = f.y - r.y, l = Math.sqrt(dx * dx + dy * dy) || 1;      // 가장 자주 도는 식이라 느린 Math.hypot 을 쓰지 않는다
    o.x = (f.x + r.x) / 2; o.y = (f.y + r.y) / 2; o.z = (f.z + r.z) / 2; o.c = dx / l; o.s = dy / l; o.dz = f.z - r.z; o.l = l; o.fh = f.h;
    return o;
  }
  /** 조작이 쓸 자리 — 궤적 위 자세들을 세계 좌표로 */
  footprint(v, s, P, dx) {
    const n = P.poses.length, a = new Float32Array(n * 4), hn = -s.side;
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    P.poses.forEach((q, i) => {
      const X = q[0] + dx + Math.cos(q[2]) * v.wb / 2, Y = q[1] + Math.sin(q[2]) * v.wb / 2, ct = Math.cos(q[2]), st = Math.sin(q[2]);
      const wx = s.ox + X * s.ax - Y * s.nx, wy = s.oy + X * s.ay - Y * s.ny;
      a[i * 4] = wx; a[i * 4 + 1] = wy; a[i * 4 + 2] = ct * s.ax - st * s.nx; a[i * 4 + 3] = ct * s.ay - st * s.ny;
      x0 = Math.min(x0, wx); x1 = Math.max(x1, wx); y0 = Math.min(y0, wy); y1 = Math.max(y1, wy);
    });
    return { a, n, from: 0, hl: v.len / 2, hw: v.wid / 2, x: (x0 + x1) / 2, y: (y0 + y1) / 2, r: Math.hypot(x1 - x0, y1 - y0) / 2 + v.len / 2 + 0.3, hn };
  }
  /** 자리 fp 와 차체(가운데 · 방향 · 반길이 · 반폭)가 닿는가 */
  fpHit(fp, x, y, c, s, hl, hw) {
    const R = hl + fp.hl + 0.6;
    if ((x - fp.x) ** 2 + (y - fp.y) ** 2 > (fp.r + hl + 0.3) ** 2) return false;
    for (let i = fp.from; i < fp.n; i++) {
      const a = fp.a, k = i * 4, dx = a[k] - x, dy = a[k + 1] - y;
      if (dx * dx + dy * dy < R * R && boxPen(x, y, c, s, hl, hw, a[k], a[k + 1], a[k + 2], a[k + 3], fp.hl, fp.hw) > 0) return true;
    }
    return false;
  }
  /** 자리 fp 로 파고든 깊이 (가장 깊은 곳) */
  fpPen(fp, x, y, c, s, hl, hw) {
    const R = (hl + fp.hl + 0.6) ** 2, a = fp.a; let m = 0;
    if ((x - fp.x) ** 2 + (y - fp.y) ** 2 > (fp.r + hl + 0.3) ** 2) return 0;
    for (let k = fp.from * 4; k < fp.n * 4; k += 4) {
      const dx = a[k] - x, dy = a[k + 1] - y;
      if (dx * dx + dy * dy < R) { const p = boxPen(x, y, c, s, hl, hw, a[k], a[k + 1], a[k + 2], a[k + 3], fp.hl, fp.hw); if (p > m) m = p; }
    }
    return m;
  }
  /** c 가 내 앞길 위에 통째로 있는가 — 그러면 경로 거리로 재는 앞차 추종이 맡는다 */
  onRoute(v, c) {
    for (let i = v.ri, b = -v.s; i < v.route.length && b < 25; b += v.route[i++].len) {   // 한 바퀴 돌아 다시 지날 먼 간선은 앞길이 아니다
      if (v.route[i] !== c.edge) continue;
      let t = c.s - c.len, j = i, k = c.ri;
      while (t < 0) { j--; k--; if (j < 0 || k < 0 || v.route[j] !== c.route[k]) return false; t += v.route[j].len; }
      return true;
    }
    return false;
  }
  /**
   * 내 차체가 쓸고 갈 자리에 걸린 것까지의 거리. ★ 앞차 추종만으로는 못 막는다 — 갈림길에서 옆 간선으로 들어간 앞차의
   * 꽁무니는 내 경로의 차가 아니라서 보이지 않았고, 뒤차가 그대로 뚫고 지나갔다.
   */
  sweep(v, look, hit) {
    const step = look > 14 ? 1 : 0.5, N = Math.min(40, Math.ceil(look / step)), S = this._sw || (this._sw = []);
    let m = 0;                                          // 지금까지 만든 표본 수
    const P = (k) => { while (m <= k) { this.poseAt(v, v.s + m * step, S[m] || (S[m] = {})); m++; } return S[k]; };
    const hl = v.len / 2, hw = v.wid / 2 + 0.1;
    const scan = (test, out) => {                       // 이미 닿아 있으면(좁은 곳) 더 파고들 때만 막는다
      const p0 = test(P(0));
      if (out && p0 > 0) return -1;                     // 찜한 자리 안에 있던 차는 막지 않는다 — 빠져나가야 그 자리가 빈다
      for (let k = 1; k <= N; k++) { const p = test(P(k)); if (p > 0 && p > p0 + 0.03) return (k - 1) * step; }
      return -1;
    };
    this.nearBodies(v, look + 14, (c) => {
      if (c.mode === 'drive' || c.mode === 'man') {
        // 뒤에 통째로 있는 차는 건너뛴다 — 10 m 안에서 되돌아 도는 길은 없다
        const behind = (c.mode === 'drive' && c.edge === v.edge && c.s < v.s) || (c.x - v.x) * v.c + (c.y - v.y) * v.sn < -(hl + c.len / 2 + 1);
        if (!behind && !(c.mode === 'drive' && this.onRoute(v, c)) && (c.x - v.x) ** 2 + (c.y - v.y) ** 2 < (look + 6) ** 2) {
          const chl = c.len / 2, chw = c.wid / 2, R2 = (hl + chl + 0.3) ** 2;
          const g = scan((q) => ((q.x - c.x) ** 2 + (q.y - c.y) ** 2 > R2 ? 0 : boxPen(q.x, q.y, q.c, q.s, hl, hw, c.x, c.y, c.c, c.sn, chl, chw)));
          if (g >= 0) hit(g, c.mode === 'drive' ? Math.max(0, c.v * (c.c * v.c + c.sn * v.sn)) : 0, c);
        }
      }
      // 찜한 자리(claim)가 쓸 합류점을 내가 쥐고 있으면 먼저 지나간다 — 서로 기다리다 둘 다 못 움직인다
      if (c.fp && !(c.claim && v.res.some((nd) => c.claimZ.includes(nd)))) {
        const fp = c.fp;
        if ((fp.x - v.x) ** 2 + (fp.y - v.y) ** 2 < (look + fp.r + 4) ** 2) {
          const g = scan((q) => this.fpPen(fp, q.x, q.y, q.c, q.s, hl, hw), !!c.claim);
          if (g >= 0) hit(g, 0, c);
        }
      }
    });
  }

  /** 앞을 훑어 가장 강한 감속 요인을 IDM 으로 낸다 */
  accel(v) {
    const G = this.G;
    if (v.broken) { v.why = 'broken'; return -Math.min(3, v.v / 0.3 + 0.5); }      // 고장 — 그 자리에 선다
    let ed = v.edge, base = -v.s, k = v.ri;
    // 희망속도 — 간선 제한 · 탐색 서행 · 앞쪽 곡률
    let v0 = ed.vmax * v.vMul;
    if (v.searching && ed.stalls.length) v0 = Math.min(v0, 2.1 * v.vMul);
    let acc = Infinity;
    const brake = v.v * v.v / (2 * 1.6), look = 8 + v.v * 6;
    let curv = Infinity, why = null;
    const self = v;
    const obst = (gap, vl, w) => {
      const a = idmAccel(v.v, v0, gap, v.v - vl, v.a, v.T, v.s0, v.sqrtAB);
      if (a < acc) { acc = a; why = w; }
    };
    let leaderFound = false, lead = null, leadD = 0, room = Infinity;          // room: 앞으로 비어 있는 거리 (합류점 너머에 설 자리가 있는지)
    const M = this._M || (this._M = []); M.length = 0;  // 앞으로 지날 합류점
    const W = v.sw || (v.sw = { t: -1, s: 0, h: [], curv: Infinity });
    const fresh = this.time - W.t > (v.v < 0.05 ? 0.19 : 0.09) || W.e !== v.edge;      // 곡률 · 쓸고 갈 자리는 0.1 초마다 (멈춘 차는 0.2 초)
    for (let guard = 0; guard < 12 && ed; guard++) {
      // 곡률
      if (fresh) for (let d = Math.max(0, -base); d < ed.len && base + d < 14; d += 1.0) {
        const vc = ed.vcAt(d), dd = Math.max(0, base + d);
        const va = Math.sqrt(vc * vc + 2 * 0.9 * dd);
        if (va < curv) curv = va;
      }
      // 앞차
      if (!leaderFound) {
        let best = null, bs = Infinity;
        for (const c of ed.cars) {
          if (c === self) continue;
          const d = base + c.s;
          if (d > 0.01 && d < bs) { bs = d; best = c; }
        }
        if (best) { obst(bs - best.len, best.v, best); leaderFound = true; lead = best; leadD = bs; room = bs - best.len + (best.v > 0.8 ? best.v * 2 : 0); }
      }
      // 주차 정지 목표 — 조작이 시작되는 자세에 정확히 선다
      if (v.plan && v.plan.ed === ed) {
        const d = base + v.plan.s, vt = Math.sqrt(2 * 1.0 * Math.max(0, d - 0.02));
        const a = clamp((vt - v.v) / 0.25, -5, v.a);
        if (a < acc) { acc = a; why = 'plan'; }
      }
      // 나가는 차를 기다린다 — 그 차의 조작이 쓸 자리 뒤에서
      if (v.waitFor && v.stall && v.stall.ed === ed && v.stall.car) {
        const hold = v.stall.s + v.waitX;
        if (base + hold > -0.5) obst(Math.max(0.05, base + hold + v.s0), 0, 'wait');
      }
      if (v.holdAt != null && v.stall && v.stall.ed === ed) obst(Math.max(0.05, base + v.holdAt + v.s0), 0, 'hold');
      // 차단기
      if (ed.gate && ed.gate.open !== self) {
        const d = base + ed.gate.s;
        if (d > -0.3) { obst(Math.max(0.05, d + v.s0 - 0.8), 0, ed.gate); room = Math.min(room, d); }
      }
      const nd = ed.to, dN = base + ed.len;
      if (nd.stop) M.push({ nd, ed, d: dN, stop: dN - nd.stop.get(ed) });
      // 길이 끝 (경로가 안 정해졌다)
      let nx = v.route[k + 1];
      if (!nx && dN < look + 12 && !G.sinks.has(nd.id) && nd.outs.length && !v.plan) { this.planAhead(v, k - v.ri + 1); nx = v.route[k + 1]; }
      if (!nx) { if (!G.sinks.has(nd.id)) { obst(Math.max(0.05, dN), 0, 'end'); if (!nd.outs.length) room = Math.min(room, dN); } break; }
      base += ed.len; k++;
      ed = nx;
      if (base > look + 12) break;
    }
    v.zby = lead;
    v.leadGap = lead ? leadD - lead.len : Infinity;
    // 내 차체가 쓸고 갈 자리에 걸린 것
    if (fresh) W.curv = curv; else curv = W.curv;
    if (fresh) { W.t = this.time; W.e = v.edge; W.s = v.s; W.h.length = 0; this.sweep(v, brake + 4, (g, vl, c) => W.h.push(g, vl, c)); }
    for (let i = 0; i < W.h.length; i += 3) {
      const g = Math.max(0, W.h[i] - (v.s - W.s)), vl = W.h[i + 1];
      obst(Math.max(0.05, g + v.s0 - 0.45), vl, W.h[i + 2]);
      const r = g + (vl > 0.8 ? vl * 2 : 0); if (r < room) { room = r; v.zby = W.h[i + 2]; }
    }
    // 합류점 — 충돌 구역을 통째로 잡아야 정지선을 넘는다
    for (let i = 0; i < M.length; i++) {
      const m = M[i];
      if (m.nd.lock.own.has(v)) {
        // 출차한 차가 앞에 끼어들었으면 쥔 구역을 놓는다 — 줄의 앞차가 먼저 지나가야 풀린다
        if (lead && leadD < m.d && !m.nd.lock.own.has(lead) && m.stop > brake) { this.free(v, m.nd); v.res.splice(v.res.indexOf(m.nd), 1); } else continue;
      }
      if (m.stop > brake + 6) break;
      if (m.stop < brake + 1.5 && this.takeZone(v, M, i, room, lead, leadD)) continue;
      obst(Math.max(0.05, m.stop + v.s0), 0, m.nd);
      if (m.stop < 2 && v.v < 0.4 && !v.zw) { v.zw = m.nd; m.nd.lock.wait.set(m.ed, { t: this.time, v }); }
      break;
    }
    // 차 앞을 건너는 사람 — 차체 폭 + 0.6 m 안, 9 m 앞까지
    if (this.peds.length && v.inside !== false) {
      // 4 초 넘게 서로 서 있으면 틈을 좁혀 본다 — 옆에 비켜 선 사람 때문에 통로가 막히지 않게
      const tol = v.stopT > 4 ? 0.15 : 0.6;
      const ch = v.c, sh = v.sn, fx = v.x + ch * v.len / 2, fy = v.y + sh * v.len / 2;
      for (const p of this.peds) {
        const dx = p.x - fx, dy = p.y - fy;
        if (dx * dx + dy * dy > 90 || p.delay > 0 || Math.abs(p.z - v.z) > 1.3) continue;
        const al = dx * ch + dy * sh, lt = -dx * sh + dy * ch;
        if (al > -0.6 && al < 9 && Math.abs(lt) < v.wid / 2 + tol) obst(Math.max(0.1, al - 0.9), 0, p);
        else if (Math.abs(v.steer) > 0.08 && dx * dx + dy * dy < 36) for (let d = 0.8; d < 4; d += 0.8) {      // 돌고 있으면 쓸고 갈 자리로
          const q = this.poseAt(v, v.s + d, this._pq || (this._pq = {})), ex = p.x - q.x, ey = p.y - q.y;
          if (Math.abs(ex * q.c + ey * q.s) < v.len / 2 && Math.abs(-ex * q.s + ey * q.c) < v.wid / 2 + Math.min(tol, 0.35)) { obst(Math.max(0.1, d - 0.8), 0, p); break; }
        }
      }
    }
    v.why = why;
    if (curv < v0) v0 = curv;
    const free = idmAccel(v.v, v0, 1e4, 0, v.a, v.T, v.s0, v.sqrtAB);
    acc = Math.min(acc, free);
    // 정지 마찰 — 멈춘 차가 아주 작은 가속으로 기어가지 않게
    return clamp(acc, -7, v.a);
  }
  /**
   * 합류점 i 의 충돌 구역을 잡는다. 지나간 뒤 다음 합류점의 정지선 앞에 차 한 대가 못 서면 그 구역까지 한꺼번에 —
   * 하나만 잡고 들어가 구역 가운데 서면 서로 막는다.
   */
  takeZone(v, M, i, room, lead, leadD) {
    let j = i;
    while (j + 1 < M.length && M[j + 1].stop < M[j].d + v.len - 0.4) j++;
    // 너머에 설 자리가 없거나 고리가 꽉 찼으면 못 들어간다 — 그런 차는 기다린 시간을 내세우지도 못한다(zok). 안 그러면
    // 들어갈 수 없는 차의 차례를 지키느라 들어갈 수 있는 차까지 선다
    v.zring = false;
    v.zok = room >= M[j].d + v.len - 0.2;
    for (let k = i; k <= j && v.zok; k++) if (this.ringFull(M[k].nd.outs[0], M[k].ed)) { v.zok = false; v.zring = true; }
    if (!v.zok) return false;
    const waited = v.zw === M[i].nd ? this.time - (M[i].nd.lock.wait.get(M[i].ed) || { t: this.time }).t : 0;
    for (let k = i; k <= j; k++) {
      const m = M[k], L = m.nd.lock;
      if (L.own.has(v)) continue;
      if (L.own.size && L.e !== m.ed) return false;
      if (lead && leadD < m.d && !L.own.has(lead)) return false;      // 줄의 앞차가 먼저다
      // 다른 길에서 4 초 넘게 기다린 차가 있으면 줄지어 지나가지 않고 양보한다 (교대 합류)
      for (const [e, w] of L.wait) {
        if (w.v.zw !== m.nd || w.v.mode !== 'drive') { L.wait.delete(e); continue; }
        // 자리가 모자라 못 든 차라도 나와 같은 곳으로 가면, 내가 들 자리가 생겼을 때 그 차도 들 수 있다.
        // ★ 출차할 차가 찜한 자리에 막힌 차는 빼야 한다 — 그 자리를 비워 줄 차가 바로 나일 수 있다 (층 전체가 영영 멈췄다)
        if (e !== m.ed && (w.v.zok || (!w.v.zring && !(w.v.zby && w.v.zby.claim) && w.v.zby !== v && this.after(w.v, m.nd) === this.after(v, m.nd))) && this.time - w.t > this.patience(m.nd, e) && this.time - w.t > waited && (v.v < 0.6 || m.stop > v.v * v.v / 3.2)) return false;
      }
    }
    // 곁가지에서 들어가는 차는 본선 차가 2.8 초 안에 닿으면 기다린다. 3 초를 넘기면 끼어든다
    const m = M[i], major = m.nd.ins.find((e) => e.kind === 'loop' || e.kind === 'street');
    if (major && major !== m.ed && waited < this.patience(m.nd, m.ed) - 1 && !m.nd.lock.own.size) {
      const D = m.nd.stop.get(major), chk = (E, extra) => E.cars.some((c) => {
        const d = E.len - c.s + extra - D;
        return c !== v && d > -1 && d < 30 && (d / Math.max(c.v, 0.6) < 2.8 || d < 1);
      });
      if (chk(major, 0) || major.from.ins.some((P) => chk(P, major.len))) return false;
    }
    for (let k = i; k <= j; k++) this.own(v, M[k].nd, M[k].ed);
    return true;
  }
  /**
   * 곁가지 차가 끼어들기까지 참는 시간. ★ 입구에서 들어오는 차는 안에서 도는 차에게 오래 양보한다(회전교차로와 같은 원리) —
   * 번갈아 들이면 1층 순환로 줄이 출구 갈림목을 덮어, 나가는 차와 들어오는 차가 서로를 막았다
   */
  patience(nd, e) { return e.kind === 'entry' ? 20 : 4; }
  /** 합류점을 지난 다음다음 간선 — 두 차가 같은 곳으로 가는지 본다 */
  after(v, nd) { for (let i = v.ri; i < v.route.length; i++) if (v.route[i].to === nd) return v.route[i + 2] || null; return null; }
  /** 간선 to 가 든 순환 고리가 (from 에서 오는 차까지 받으면) 꽉 차는가 — from 이 같은 고리면 자리를 옮길 뿐이라 늘지 않는다 */
  ringFull(to, from) {
    if (!to || !to.rings) return false;
    for (const R of to.rings) {
      if (from && R.edges.includes(from)) continue;
      let n = 0; for (const e of R.edges) n += e.cars.length;
      if (n >= R.cap - 2) return true;
    }
    return false;
  }
  own(v, nd, e) {
    const L = nd.lock;
    if (!L.own.size) L.e = e;
    if (!L.own.has(v)) { L.own.add(v); v.res.push(nd); }
    if (v.zw === nd) { v.zw = null; for (const [k, w] of L.wait) if (w.v === v) L.wait.delete(k); }
  }
  free(v, nd) { nd.lock.own.delete(v); if (!nd.lock.own.size) nd.lock.e = null; }
  /** 예약한 합류점을 차 꽁무니가 지나면 놓는다 (경로상 아직 앞에 있으면 붙든다) */
  releaseRes(v) {
    for (let k = v.res.length - 1; k >= 0; k--) {
      const nd = v.res[k];
      let passed = true, acc = 0;
      for (let i = v.ri; i >= 0; i--) {                 // 지나온 쪽 — 꽁무니가 노드를 넘었나 (정지선을 0.5 m 넉넉히 잡아 두어 조금 걸쳐도 닿지 않는다)
        const e = v.route[i];
        if (e.from === nd) { passed = acc + v.s - v.len > -0.3; break; }
        if (i > 0) acc += v.route[i - 1].len;
      }
      // 아직 앞에 있으면 쥐고 있는다 — 다만 한 바퀴 돌아 다시 만날 먼 앞은 셈하지 않는다(쥔 채로 층을 돌아 모두를 막았다)
      for (let i = v.ri, d = -v.s; i < v.route.length && d < 30; i++) { d += v.route[i].len; if (d < 30 && v.route[i].to === nd) passed = false; }
      if (passed) { this.free(v, nd); v.res.splice(k, 1); }
    }
    if (v.zw && !v.route.some((e, i) => i >= v.ri && e.to === v.zw)) v.zw = null;
  }
  /** 차체가 구역 밖에 있는 예약만 놓는다 — 구역 안에 선 채로 놓으면 다른 길의 차와 서로 막는다 */
  dropFar(v) {
    for (let k = v.res.length - 1; k >= 0; k--) { const nd = v.res[k]; if (!nd.zp || !nd.zp.some((z) => boxPen(v.x, v.y, v.c, v.sn, v.len / 2, v.wid / 2, z[0], z[1], z[2], z[3], 2.6, 1.0) > 0)) { this.free(v, nd); v.res.splice(k, 1); } }
  }
  dropRes(v) { for (const nd of v.res) this.free(v, nd); v.res.length = 0; v.zw = null; }

  /* ---------- 차단기 ---------- */
  gateLogic(v, dt) {
    const g = v.edge.gate;
    if (!g) return;
    // 연 차 · 정산 중인 차가 이 차로를 떠났으면(교착 풀기로 옮겨진 경우 등) 풀어 준다
    if (g.open && g.open.edge !== v.edge) g.open = null;
    if (g.busy && (g.busy.edge !== v.edge || g.busy.mode !== 'drive')) g.busy = null;
    if (g.open === v) {
      if (v.s - v.len > g.s + 0.6) { g.open = null; g.close = 1; }
      return;
    }
    if (g.busy === v) {
      g.t -= dt;
      if (g.t <= 0) {
        if (g.kind === 'in' && !this.admit(v)) { g.t = 1.0; g.full = true; return; }
        if (g.kind === 'in' && this.crowded()) { g.t = 1.0; g.hold = true; return; }
        g.hold = false;
        g.full = false;
        g.busy = null; g.open = v; g.lift = 0;
        this.passGate(v, g);
      }
      return;
    }
    if (!g.busy && !g.open && v.v < 0.25 && g.s - v.s < 1.6 && g.s - v.s > -0.4) {
      g.busy = v;
      const lpr = this.cfg.gate === 'lpr';
      g.t = g.kind === 'in' ? (lpr ? this.rng.range(1.4, 2.6) : this.rng.range(5, 9))
        : (lpr ? this.rng.range(1.6, 3.2) : this.rng.range(9, 22));
      g.tot = g.t;
    }
  }
  /** ★ 면 상태는 꼭 이것으로 바꾼다 — s.state 에 바로 쓰면 vacancy 가 옛 빈 면 수로 차를 들인다 */
  setSt(s, st) { s.state = st; this._vf = null; }
  /** 빈 면과 찾는 차를 종류별로 센다. 찾는 차는 앞으로 빈 면 하나씩을 가져갈 몫 */
  vacancy() {
    if (this._vc && this._vc.t === this.time) return this._vc;
    // 빈 면은 면 상태가 바뀐 때만 다시 센다(setSt 가 _vf 를 비운다) — 1만 8천 면을 걸음마다 훑으면 그것만 전체의 1/5 이었다
    let F = this._vf;
    if (!F) {
      F = this._vf = { free: { gen: 0, ev: 0, dis: 0, mini: 0 }, nFree: 0, noseIn: 0, lv: this.G.levels.map(() => 0) };
      for (const s of this.G.stalls) if (s.state === 'free') { F.free[s.type || 'gen']++; F.nFree++; if (s.type === 'gen') F.lv[s.level]++; if (s.type === 'gen' && !this.kinds(VAN, s, true).length) F.noseIn++; }
    }
    const V = { t: this.time, free: F.free, hunt: { gen: 0, ev: 0, dis: 0, mini: 0 }, nFree: F.nFree, nHunt: 0, hl: F.lv.map(() => 0), noseIn: F.noseIn, lv: F.lv };
    for (const v of this.act || []) if (v.inside && v.searching && !v.stall && v.mode === 'drive') { V.hunt[v.dis ? 'dis' : v.ev ? 'ev' : v.cls.key === 'mini' ? 'mini' : 'gen']++; V.nHunt++; if (v.edge.level >= 0) V.hl[v.edge.level]++; }
    /* 일반 차가 쓸 수 있는 면 — 전용 구획을 쓸 수 있는 차도 일반 면을 가져갈 수 있어, 전용 면이 모자란 몫은 일반 면에서 뺀다 */
    let gen = V.free.gen - V.hunt.gen;
    for (const k of ['ev', 'dis', 'mini']) gen -= Math.max(0, V.hunt[k] - V.free[k]);
    V.gen = gen;
    return (this._vc = V);
  }
  /**
   * 이 차를 들여보내도 되는가 — 그 차가 쓸 수 있는 빈 면이, 이미 들어와 찾는 차들 몫을 빼고도 남아야 한다.
   * ★ 전용 구획까지 합쳐 세면 안 된다. 장애인전용 면만 비었는데 일반 차를 들여보내, 만차 간판 아래로 차가 들어가
   *   한 바퀴씩 돌고 나갔다(점유 98 % · 유도 켬에서 들어온 차의 41 %).
   * '만차여도 들여보냄' 차단기는 늘 연다 (만차 표시도 없다)
   */
  admit(v) {
    if (this.cfg.fullGate === 'open' && !this.G.mech) return true;
    const V = this.vacancy(), k = v && (v.dis ? 'dis' : v.ev ? 'ev' : v.cls.key === 'mini' ? 'mini' : null);
    if (v && !MV.canNoseIn(v)) return V.gen - V.noseIn > 0;      // 승합은 통로 끝의 전면주차 전용 면에 못 넣는다
    return V.gen > 0 || (!!k && V.free[k] - V.hunt[k] > 0);
  }
  /**
   * 안의 통로가 차로 붐비는가 — 차로에 나와 있는 차가 줄 세울 수 있는 대수의 1/3 을 넘으면 차단기를 잠시 멈춘다.
   * ★ 이것이 없으면 만차 직전에 찾는 차 50 여 대가 두 층의 순환로와 경사로를 이어 한 바퀴를 꽉 채우고, 아무도 못 움직인다
   *   (아침 출근 뒤 한 시간에 포기 190 대). '들여보낸다' 정책은 붐비는 것을 보려는 것이라 절반까지 들인다.
   */
  crowded() {
    const G = this.G;
    if (!G.laneCap) G.laneCap = G.edges.reduce((a, e) => a + (e.level >= 0 && e.kind !== 'entry' && e.kind !== 'exit' && e.kind !== 'street' ? e.len : 0), 0) / 6.6;
    let n = 0; for (const v of this.act) if (v.inside && v.mode !== 'parked') n++;
    if (this.cfg.fullGate === 'open') return n > G.laneCap * 0.5;
    const V = this.vacancy();
    return n > G.laneCap * 0.33 || V.nHunt > 10 + V.free.gen * 0.4;      // 빈 면이 적을수록 찾는 데 오래 걸린다 — 찾는 차도 줄여 들인다
  }
  passGate(v, g) {
    if (g.kind === 'in') {
      v.inside = true; v.tGate = this.time; this.st.inN++;
      this.st.queueT.push(v.qW || 0);
      // 입구의 층별 표시를 보고 가려던 쪽(위 · 아래)이 찾는 차 몫을 빼고 남은 면이 없으면 반대쪽으로 — 지하가 80 면 비었는데 위만 돌다 포기했다
      const V = this.vacancy(), B = this.G.B | 0, room = [0, 0];
      V.lv.forEach((n, l) => { room[l < B ? 0 : 1] += Math.max(0, n - V.hl[l]); });
      if (B && this.G.U && room[v.pref > 0 ? 1 : 0] <= room[v.pref > 0 ? 0 : 1] * 0.35) v.pref = -v.pref;
      v.searching = true; this._vc = null;
      if (this.cfg.guide) this.assign(v);
      this.replan(v);
    } else {
      // ★ 못 찾고 나가는 차는 출차가 아니다 — 호출 시각(tReq)이 없어 출차 소요에 넣으면 '시작부터 지난 시간'이 섞인다
      if (v.leaving) { this.st.outN++; this.st.exitT.push(this.time - v.tReq); this.logEvt('출차', v, this.time - v.tReq); }
      else if (v.tGate) this.logEvt('포기', v, this.time - v.tGate);
      v.done = true; v.inside = false;
      this.replan(v);
    }
  }
  /** 유도 시스템 — 진입로 끝에서 가까운 빈 면 (같은 거리면 아래층 · 낮은 번호) */
  assign(v) {
    const G = this.G;
    if (!G._dEnt) {        // 진입로 끝에서 모든 간선 시작점까지 — 다익스트라 한 번
      G._dEnt = new Map();
      const N = G.nodes.length, dist = new Float64Array(N).fill(Infinity), done = new Uint8Array(N);
      const from = G.entryEnd; dist[from.id] = 0;
      const open = [from];
      while (open.length) {
        let bi = 0; for (let i = 1; i < open.length; i++) if (dist[open[i].id] < dist[open[bi].id]) bi = i;
        const u = open[bi]; open[bi] = open[open.length - 1]; open.pop();
        if (done[u.id]) continue; done[u.id] = 1;
        for (const ed of u.outs) {
          if (ed.kind === 'exit' || ed.kind === 'street') continue;
          const w = ed.len + (ed.kind === 'rampA' || ed.kind === 'rampB' ? 8 : 0);
          if (dist[u.id] + w < dist[ed.to.id]) { dist[ed.to.id] = dist[u.id] + w; open.push(ed.to); }
        }
      }
      for (const ed of G.parkEdges) G._dEnt.set(ed.id, dist[ed.from.id]);
    }
    let best = null, bc = Infinity;
    for (const s of G.stalls) {
      if (s.state !== 'free' || !stallOk(v, s) || !this.kinds(v, s, true).length) continue;
      const c = G._dEnt.get(s.ed.id) + s.s + this.rng.range(0, 25) - (((s.type === 'ev' && v.ev) || (s.type === 'dis' && v.dis)) ? 40 : 0);
      if (c < bc) { bc = c; best = s; }
    }
    if (best) { this.setSt(best, 'res'); best.car = v; v.stall = best; v.guided = true; v.searching = false; }
  }

  /* ---------- 주차 ---------- */
  /** 경로를 따라 간선 ed 의 s 까지 남은 거리 (경로에 없으면 null) */
  routeDist(v, ed, s) {
    let b = -v.s;
    for (let i = v.ri; i < v.route.length; i++) { if (v.route[i] === ed) return b + s; b += v.route[i].len; }
    return null;
  }
  /** 이 차가 이 면에 넣을 수 있는 방법들 — 통로 끝 면은 한쪽으로만 들어간다 */
  kinds(v, s, rev) {
    const C = s.kc || (s.kc = {}), k = v.cls.key;
    if (!C[k]) {
      /* 조작이 끝나는(시작하는) 자세의 두 축이 곧은 차로 위에 놓여야 한다 — 모서리에 걸치면 차가 순간이동한다.
         나올 때 옆이 찰 수도 있으니 좁은 궤적까지 되는 면만 쓴다 */
      const ok = (P) => { const x = P.x1 || P.x0; return s.lo <= x + 0.1 && s.hi >= x + v.wb - 0.2; };
      C[k] = [ok(MV.plan(v, 'outFwd', true)), MV.canNoseIn(v) && ok(MV.plan(v, 'outRev', true)) && ok(MV.plan(v, 'outRev', false))];
    }
    const [o, i] = C[k];
    return o && i ? (rev ? ['revIn', 'fwdIn'] : ['fwdIn', 'revIn']) : o ? ['revIn'] : i ? ['fwdIn'] : [];
  }
  /** 머리가 쓸고 가는 쪽(하류) 이웃 면에 차가 있거나 들어올 예정이면 좁은 궤적으로 */
  tight(s) { const n = s.nb[1]; return !!n && n.state !== 'free'; }
  outPlan(v) { const s = v.stall; return MV.plan(v, v.nose === 'out' ? 'outFwd' : 'outRev', this.tight(s)); }
  dropStall(v) {
    const s = v.stall;
    if (s) { if (s.next === v) s.next = null; else if (s.car === v && s.state === 'res') { this.setSt(s, 'free'); s.car = null; } }
    v.stall = null; v.waitFor = false; v.waitT = 0; v.holdAt = null; v.planW = 0; v.blink = 0; v.revPick = null;
    if (v.guided) { v.guided = false; }
    v.searching = true;
  }
  parkLogic(v, dt) {
    if (v.plan) {
      const P = v.plan, d = v.edge === P.ed ? P.s - v.s : 9;
      if (d < 0.08 && v.v < 0.15) { this.startMan(v); return; }
      // 앞이 막혀 시작 자리에 못 닿은 채 20 초 — 잡은 자리를 놓아야 그 앞의 차들이 풀린다
      if (v.stopT > 20) { v.fp = null; v.plan = null; this.dropFar(v); this.dropStall(v); v.stopT = 0; this.replan(v); }
      return;
    }
    if (v.v < 0.1 && v.stopT > 1.5 && (v.nearT = (v.nearT || 0) - dt) <= 0 && !v.guided && !v.waitFor) { v.nearT = 1; if (this.parkHere(v)) return; }
    if (v.stall) { if (!v.waitFor) this.tryPlan(v, dt); return; }
    if (!v.searching) return;
    // 앞쪽 빈 면 고르기 (면마다 한 번만 판단)
    let base = -v.s;
    for (let i = v.ri; i < v.route.length && base < 16; base += v.route[i].len, i++) for (const s of v.route[i].stalls) {
      const d = base + s.s;
      if (d < 2 || d > 16) continue;
      if (v.seen.has(s.id)) continue;
      // 나가려는 차는 운전자가 타서 깜빡이를 켰을 때만 '곧 빈다'로 보인다
      if (s.state !== 'free' && !(s.state === 'leave' && !s.next && s.car && !s.car.driverAway)) continue;
      if (!stallOk(v, s) || !this.kinds(v, s, true).length) continue;
      v.seen.add(s.id);
      // 자기 전용 구획(충전 · 장애인)은 거의 늘 고르고, 그런 차는 일반 면을 조금 덜 고른다 (전용 구획을 찾아 더 간다)
      const mine = (s.type === 'ev' && v.ev) || (s.type === 'dis' && v.dis);
      const pAcc = s.state === 'leave' ? 0.7 : mine ? 0.99 : (v.ev || v.dis) ? 0.8 : 0.92;
      if (!this.rng.chance(pAcc)) continue;
      if (s.state === 'leave') {
        const x = this.outPlan(s.car).xMin - 0.9;
        if (s.car.mode === 'man' || d + x < v.v * v.v / 3) continue;
        s.next = v; v.stall = s; v.waitFor = true; v.waitX = x; v.waitT = 0; v.blink = s.side; return;
      }
      this.setSt(s, 'res'); s.car = v; v.stall = s; v.revPick = this.rng.chance(this.cfg.revShare); v.planW = 0; v.planT = 0;
      this.tryPlan(v, dt);
      return;
    }
  }
  /** 앞차가 넣고 빼는 동안 선 차 — 그 자리에서 바로 넣을 수 있는 빈 면이 있으면 그리로 바꾼다 (줄 선 차들이 나란히 주차하게) */
  parkHere(v) {
    let base = -v.s;
    for (let i = v.ri; i < v.route.length && base < 9; base += v.route[i].len, i++) for (const s of v.route[i].stalls) {
      const d = base + s.s;
      if (s.state !== 'free' || d < -8 || d > 9 || !stallOk(v, s)) continue;
      for (const k of this.kinds(v, s, v.revPick == null ? this.rng.chance(this.cfg.revShare) : v.revPick)) {
        const P = MV.plan(v, k, this.tight(s)), X = P.x0 + v.wb + v.ohF, g = d + X;
        if (g < 0.1 || g > 5 || v.leadGap < g + 0.3) continue;
        if (!this.commit(v, s, P, 0, false)) continue;
        if (v.stall) this.dropStall(v);
        this.setSt(s, 'res'); s.car = v; v.stall = s; this.setPlan(v, s, P, X, 0);
        return true;
      }
    }
    return false;
  }
  /** 조작을 시작할 자리까지 곧장 가는 경로와 계획 */
  setPlan(v, s, P, X, dx) {
    const L = laneAt(s, X + dx), i0 = v.route.indexOf(s.ed, v.ri), k = L.list.indexOf(s.ed);
    if (i0 >= 0) { v.route.length = i0 + 1; for (let q = k + 1; q < L.list.length; q++) v.route.push(L.list[q]); }
    v.path = null; v.plan = { P, dx, ed: L.ed, s: L.s }; v.holdAt = null; v.blink = s.side;
  }
  /**
   * 고른 면에 넣을 조작을 정하고, 그 궤적이 쓸 자리를 통째로 잡는다. 못 잡으면 시작할 자리 앞에서 기다리며 다시 본다
   * (먼저 원하던 방법 → 3 초 뒤 다른 방법 → 12 초 뒤 그 면을 놓고 다시 찾는다).
   */
  tryPlan(v, dt) {
    const s = v.stall, d0 = this.routeDist(v, s.ed, s.s);
    if (d0 == null || d0 > 18) { v.holdAt = null; return false; }
    if ((v.planT -= dt) > 0) return false;
    v.planT = 0.2;
    if (v.revPick == null) v.revPick = this.rng.chance(this.cfg.revShare);
    v.blink = s.side;
    if (v.v < 0.5) v.planW = (v.planW || 0) + 0.2;
    const brake = v.v * v.v / (2 * 1.0) + 0.1;
    let hold = Infinity;
    const K = this.kinds(v, s, v.revPick);
    for (let i = 0; i < K.length; i++) {
      const P = MV.plan(v, K[i], this.tight(s), K[i] === 'revIn' && ihash(v.id) < 0.4), X = P.x0 + v.wb + v.ohF, d = d0 + X;
      if (d < brake) continue;                          // 시작 자리를 이미 지나쳤다
      hold = Math.min(hold, s.s + X);
      if (v.leadGap < d + 0.5) continue;                // ★ 앞차 너머의 자리는 잡지 않는다 — 앞차가 내 자리에 막혀 서고 나는 앞차에 막혀 선다
      if (i > 0 && v.planW < 3 && hold < Infinity && K.length > 1 && this.reach(v, s, K[0], d0, brake)) continue;
      const dx = this.rng.range(-0.1, 0.1);
      if (!this.commit(v, s, P, dx, false)) continue;
      this.setPlan(v, s, P, X, dx);
      return true;
    }
    if (hold === Infinity || v.planW > 12) {            // 지나쳤거나 끝내 못 넣는다
      if (hold === Infinity && v.guided && (v.missed = (v.missed || 0) + 1) < 3) { v.holdAt = null; v.path = null; this.replan(v); }
      else this.dropStall(v);
      return false;
    }
    v.holdAt = hold;
    return false;
  }
  reach(v, s, kind, d0, brake) { const P = MV.plan(v, kind, this.tight(s)); return d0 + P.x0 + v.wb + v.ohF >= brake; }

  /** 이 자리(fp)와 충돌 구역이 겹치는 합류점들 — 면 · 궤적마다 한 번만 잰다 */
  zonesOf(v, s, P, fp) {
    const C = s.zn || (s.zn = new Map()), k = v.cls.key + P.kind + (P.xMin * 100 | 0);
    let Z = C.get(k);
    if (!Z) {
      Z = [];
      const lane = laneAt(s, 14).list.concat(laneAt(s, -14).list);
      for (const nd of this.G.nodes) {
        if (!nd.zp || nd.level !== s.level || Math.hypot(nd.x - fp.x, nd.y - fp.y) > 26) continue;
        if (nd.zp.some((q) => this.fpHit(fp, q[0], q[1], q[2], q[3], 2.6, 1.0))) Z.push([nd, nd.ins.find((e) => lane.includes(e)) || null]);
      }
      C.set(k, Z);
    }
    return Z;
  }
  /**
   * 조작이 쓸 자리를 잡는다 — 그 안에 차가 있거나, 멈추지 못하고 들어올 차가 있거나, 다른 조작 · 합류 예약과 겹치면 실패.
   * calm: 다가오는 차가 브레이크를 밟게 하지 않는다 (출차가 처음 몇 초 동안 양보하는 몫)
   */
  commit(v, s, P, dx, calm) {
    const fp = this.footprint(v, s, P, dx);
    // 구역을 어느 길로 쓰는가 — 옆 통로에서 돌아 들어오는 차를 면이 있는 길의 차로 적으면 두 길의 차가 함께 들어간다
    const Z = this.zonesOf(v, s, P, fp).map(([nd, e]) => {
      if (v.mode === 'drive') for (let i = v.ri, d = -v.s; i < v.route.length && d < 30; d += v.route[i++].len) if (v.route[i].to === nd) return [nd, v.route[i]];
      return [nd, e];
    });
    for (const [nd, e] of Z) {
      const L = nd.lock;
      // 이 면이 비기를 기다리며 서 있는 차(s.next)는 궤적 밖에 있다 — 그 차가 쥔 구역 때문에 못 나오면 둘이 서로 기다린다
      let other = false; for (const c of L.own) if (c !== v && c !== s.next) other = true;
      if (other && (!e || L.e !== e)) return false;
      // 합류점에서 오래 기다린 차가 먼저다 — 조작이 연달아 구역을 이어 잡으면 곁가지가 몇 분씩 선다
      for (const w of L.wait.values()) if (w.v !== v && w.v.zw === nd && w.v.mode === 'drive' && w.v.zok && this.time - w.t > 8 + (v.outW || 0) * 0.3) return false;
    }
    const q = this._cq || (this._cq = {});
    const bad = this.nearBodies(v, 40, (c) => {
      if (c.fp && !c.claim) for (let i = 0; i < fp.n; i++) { const a = fp.a, k = i * 4; if (this.fpHit(c.fp, a[k], a[k + 1], a[k + 2], a[k + 3], fp.hl + 0.05, fp.hw + 0.05)) return true; }
      if (c.mode !== 'drive' && c.mode !== 'man') return false;
      if (this.fpHit(fp, c.x, c.y, c.c, c.sn, c.len / 2 + 0.1, c.wid / 2 + 0.05)) return true;
      if (c.mode !== 'drive' || (c.x - fp.x) ** 2 + (c.y - fp.y) ** 2 > (fp.r + 16) ** 2) return false;
      let h = c.v * c.v / 3.2 + 0.4 + (calm ? c.v * 1.5 : 0);
      if (c.plan) { const d = this.routeDist(c, c.plan.ed, c.plan.s); if (d != null) h = Math.max(h, d); }
      for (let d = 0.7; d < h + 0.7; d += 0.7) { this.poseAt(c, c.s + Math.min(d, h), q); if (this.fpHit(fp, q.x, q.y, q.c, q.s, c.len / 2, c.wid / 2 + 0.05)) return true; }
      return false;
    });
    if (bad) return false;
    v.fp = fp; v.claim = 0;
    this.binAdd(v);                                     // 같은 걸음에 옆 차가 겹치는 자리를 또 잡지 않게
    v.zones = Z.map(([nd, e]) => { this.own(v, nd, e); return nd; });
    return true;
  }

  /* ---------- 조작 ---------- */
  startMan(v) {
    // ★ 실제로 선 자세에서 시작한다 — 계획한 자리로 옮겨 놓으면 0.2 m 튄다
    let { P } = v.plan; const q = this.localOf(v.stall, v), e = q.x - P.x0 - v.plan.dx;
    // 멈춘 자리가 계획보다 10 cm 넘게 어긋나면 그만큼 곧게 고쳐 서고 시작한다 (그대로 돌면 면 안에서 옆으로 치우친다)
    if (Math.abs(e) > 0.1) P = Object.assign({}, P, { segs: [[0, Math.abs(e), e > 0 ? -1 : 1], ...P.segs], x0: P.x0 + e, len: P.len + Math.abs(e) });
    v.man = { kind: P.kind, P, dx: q.x - P.x0, u: 0, sp: 0, wait: this.rng.range(0.5, 1.1), ey: q.y - P.y0, eh: wrapPi(q.h - P.h0) };
    const i = v.edge.cars.indexOf(v); if (i >= 0) v.edge.cars.splice(i, 1);
    // 조작 자리와 겹치지 않는 합류점 예약은 놓는다
    for (let k = v.res.length - 1; k >= 0; k--) if (!v.zones.includes(v.res[k])) { this.free(v, v.res[k]); v.res.splice(k, 1); }
    v.zw = null; v.plan = null; v.mode = 'man'; v.searching = false; v.blink = v.stall.side;
  }
  /** 차의 뒤축 자세를 면 국소좌표로 */
  localOf(s, v) {
    const dx = v.x - v.c * v.wb / 2 - s.ox, dy = v.y - v.sn * v.wb / 2 - s.oy;
    return { x: dx * s.ax + dy * s.ay, y: -(dx * s.nx + dy * s.ny), h: Math.atan2(-(v.c * s.nx + v.sn * s.ny), v.c * s.ax + v.sn * s.ay) };
  }
  /** 면 국소좌표의 뒤축 자세를 세계로 */
  toWorld(s, X, Y, th, v) {
    const wx = s.ox + X * s.ax - Y * s.nx, wy = s.oy + X * s.ay - Y * s.ny, c0 = Math.cos(th), s0 = Math.sin(th);
    v.c = c0 * s.ax - s0 * s.nx; v.sn = c0 * s.ay - s0 * s.ny; v.h = Math.atan2(v.sn, v.c);
    v.x = wx + v.c * v.wb / 2; v.y = wy + v.sn * v.wb / 2; v.z = s.z; v.p = 0;
  }
  maneuver(v, dt) {
    const M = v.man, P = M.P, s = v.stall, inward = P.kind === 'revIn' || P.kind === 'fwdIn';
    // 다음에 멈출 곳 — 앞뒤가 바뀌는 곳과 끝
    let stop = 0, i = 0;
    for (; i < P.segs.length; i++) { stop += P.segs[i][1]; if (stop > M.u + 1e-4 && (i === P.segs.length - 1 || P.segs[i + 1][2] !== P.segs[i][2])) break; }
    const last = i >= P.segs.length - 1, q0 = MV.at(P, Math.min(P.len, M.u + 0.02)), dir = q0.d;
    // 바퀴는 멈춰 있을 때도 다음 원호에 맞춰 미리 돌린다 (국소좌표는 면이 왼쪽이면 거울상)
    v.steer += clamp(Math.atan(q0.k * v.wb) * -s.side - v.steer, -1.1 * dt, 1.1 * dt);
    v.rev = dir < 0;
    if (M.wait > 0) { M.wait -= dt; v.v = 0; M.sp = 0; v.brake = true; return; }
    const rem = stop - M.u, vm = dir > 0 ? V_MAN_F : V_MAN_R;
    let tgt = last && !inward ? vm : Math.min(vm, Math.sqrt(0.004 + 2 * 0.6 * Math.max(0, rem)));
    // 사람이 비키지 못하면 5 초 뒤 좁게 보고 천천히 간다
    if (this.pedAhead(v, dir, (M.pw || 0) > 5 ? 0.05 : 0.45)) { tgt = 0; M.pw = (M.pw || 0) + dt; } else M.pw = Math.max(0, (M.pw || 0) - dt * 0.5);
    M.sp = M.sp < tgt ? Math.min(tgt, M.sp + 0.8 * dt) : Math.max(tgt, M.sp - 2 * dt);
    M.u = Math.min(stop, M.u + M.sp * dt);
    v.v = M.sp; v.brake = M.sp < 0.12 || tgt < M.sp;
    const q = MV.at(P, M.u);
    const w = Math.max(0, 1 - M.u / 2.5);
    this.toWorld(s, q.x + M.dx, q.y + M.ey * w, q.h + M.eh * w, v);
    if (v.fp) v.fp.from = Math.min(v.fp.n - 1, Math.floor(M.u / P.len * (v.fp.n - 1)));      // 지나온 자리는 돌려준다
    // 남은 궤적이 합류점의 충돌 구역을 벗어나면 바로 풀어 준다 — 끝날 때까지 쥐면 순환로가 20 초씩 선다
    if (v.res.length && (M.relT = (M.relT || 0) + dt) > 0.4) {
      M.relT = 0;
      for (let k = v.res.length - 1; k >= 0; k--) { const nd = v.res[k]; if (!nd.zp.some((z) => this.fpHit(v.fp, z[0], z[1], z[2], z[3], 2.6, 1.0))) { this.free(v, nd); v.res.splice(k, 1); } }
    }
    if (stop - M.u < 1e-3) {
      if (last) this.endMan(v);
      else M.wait = this.rng.range(0.45, 0.9);
    }
  }
  /** 조작하는 차 바로 앞(후진이면 뒤)에 사람이 있나 — 있으면 멈춘다 */
  pedAhead(v, dir, tol) {
    for (const p of this.peds) {
      if (p.delay > 0 || Math.abs(p.z - v.z) > 1.3) continue;
      const dx = p.x - v.x, dy = p.y - v.y, al = (dx * v.c + dy * v.sn) * dir, lt = -dx * v.sn + dy * v.c;
      if (al > v.len / 2 - 0.3 && al < v.len / 2 + (tol < 0.1 ? 0.5 : 1.3) && Math.abs(lt) < v.wid / 2 + tol) return true;
    }
    return false;
  }
  endMan(v) {
    const M = v.man, s = v.stall, P = M.P;
    v.fp = null; v.man = null;
    if (P.kind === 'revIn' || P.kind === 'fwdIn') {
      this.dropRes(v);
      this.st.search.push(this.time - v.tGate); this.logEvt('주차', v, this.time - v.tGate, s);
      (this.st.cruise || (this.st.cruise = [])).push(v.cruise || 0);
      v.revPick = null; v.outW = 0;
      this.settle(v, s, P.kind === 'revIn' ? 'out' : 'in');
      v.tPark = this.time;
      this.spawnPed(v, false);                // 운전자가 내려 계단실로 걸어간다
      return;
    }
    // 출차 끝 — 통로 위 주행으로 넘긴다. 꽁무니가 걸친 간선까지 경로에 넣어야 예약을 제때 놓는다
    const X = P.x1 + M.dx + v.wb + v.ohF, F = laneAt(s, X), B = laneAt(s, X - v.len - 6).list, i = F.list.indexOf(F.ed);
    this.setSt(s, s.next ? 'res' : 'free');
    s.car = s.next || null;
    if (s.next) { s.next.waitFor = false; s.next.waitT = 0; s.next.planT = 0; s.next.planW = 0; }
    s.next = null;
    this.dirty = true;
    v.stall = null; v.mode = 'drive'; v.rev = false; v.blink = 0;
    // 뒤 간선 줄 + 면의 간선 + 앞 간선 줄에서 앞범퍼가 놓인 간선까지
    const all = B.slice(0, B.indexOf(s.ed)).concat(F.list.slice(F.list.indexOf(s.ed)));
    const k = all.indexOf(F.ed) >= 0 ? all.indexOf(F.ed) : i;
    v.route = all.slice(0, k + 1); v.ri = k; v.edge = F.ed; v.s = F.s; v.v = Math.max(0.3, M.sp); v.path = null;
    v.edge.cars.push(v);
    this.planAhead(v);
    this.pose(v);
  }
  /** 출차 — 궤적이 쓸 자리가 비면 시작한다 */
  tryUnpark(v) {
    const s = v.stall, P = this.outPlan(v), r = this.localOf(s, v), dx = r.x, y = r.y;
    if (this.ringFull(s.ed, null) || !this.commit(v, s, P, dx, v.outW < 8)) {
      /* 12 초 넘게 못 나온 차는 나올 자리를 미리 찜한다 — 새로 오는 차는 그 앞에 서고, 안에 있던 차가 빠지면 나온다.
         줄이 선 통로에서도 실제 운전자는 나가려는 차 앞을 비워 준다. 25 초가 지나도 안 되면 풀고 다시 기다린다 */
      if (v.claim && this.time - v.claim > 25) { v.fp = null; v.claim = 0; v.outW = 4; } else if (!v.claim && v.outW > 12) { v.fp = this.footprint(v, s, P, dx); v.claim = this.time; v.claimZ = this.zonesOf(v, s, P, v.fp).map((z) => z[0]); }
      return;
    }
    v.tUnpark = this.time; v.outW = 0; v.rev = v.nose === 'in';
    v.man = { kind: P.kind, P, dx, u: 0, sp: 0, wait: this.rng.range(0.8, 1.8), ey: y - P.y0, eh: wrapPi(r.h - P.h0) };
    v.mode = 'man'; v.searching = false;
  }

  /* ---------- 자세 ---------- */
  /** 주행 중 차: 앞축 · 뒤축을 경로 위에서 잡아 방위 · 피치 · 조향각을 낸다 (회전 시 뒤축이 안쪽으로 붙는다) */
  pose(v) {
    const o = this.poseAt(v, v.s, this._po || (this._po = {}));
    v.c = o.c; v.sn = o.s; v.h = Math.atan2(o.s, o.c);
    v.x = o.x; v.y = o.y; v.z = o.z; v.p = Math.atan2(o.dz, o.l);
    const e = v.edge; v.al = !e || v.mode !== 'drive' ? 1 : v.s < 0 ? clamp((v.s + PK.run) / 50, 0, 1) : v.s > e.len && this.G.sinks.has(e.to.id) ? clamp((e.len + PK.run - v.s) / 50, 0, 1) : 1; if (v.tj) v.al *= clamp((this.time - v.tj) / 1.2, 0, 1);
    v.steer = clamp(wrapPi(o.fh - v.h), -0.65, 0.65);
  }
  /** 경로 위 s 지점 (지금 간선의 시작에서 잰 거리 — 음수면 지나온 간선, 길이를 넘으면 앞 간선) */
  ptAt(v, s, o) {
    const R = v.route; let i = v.ri;
    while (s < 0 && i > 0) s += R[--i].len;
    while (s > R[i].len && i < R.length - 1) s -= R[i++].len;
    return R[i].at(s, o);
  }

  /** 교착 풀기 — 경로 앞에서 차체가 아무것에도 닿지 않는 첫 자리로 옮긴다 (합류점의 충돌 구역은 비켜서) */
  unjam(v) {
    this.planAhead(v, 14);
    const q = {}, Z = []; let b = -v.s, end = 0;
    for (let i = v.ri; i < v.route.length; i++) {
      const e = v.route[i];
      if (i > v.ri && (e.kind === 'street' || e.gate || e.kind === 'exit' || e.kind === 'entry')) break;
      b += e.len; end = b;
      if (e.to.stop) Z.push([b - e.to.stop.get(e), b + v.len + 1]);
    }
    for (let d = 5; d < end - 0.5; d += 1) {
      if (Z.some(([a, c]) => d > a && d < c)) continue;
      this.poseAt(v, v.s + d, q);
      const hit = this.act.some((c) => c !== v && c.mode !== 'done' && Math.abs(c.z - q.z) < 1.5 && ((c.mode !== 'parked' && Math.hypot(c.x - q.x, c.y - q.y) < 9 && boxPen(q.x, q.y, q.c, q.s, v.len / 2 + 1, v.wid / 2 + 0.1, c.x, c.y, c.c, c.sn, c.len / 2, c.wid / 2) > 0) || (c.fp && this.fpHit(c.fp, q.x, q.y, q.c, q.s, v.len / 2 + 0.5, v.wid / 2 + 0.1))));
      if (hit) continue;
      this.dropRes(v); v.tj = this.time; (this.fades || (this.fades = [])).push(Object.assign({}, v));      // 옮기는 순간이 튀지 않게 — 옛 자리에서 옅어지는 동안 새 자리에서 짙어진다
      v.s += d; v.v = 0.3; v.stopT = 0;
      while (v.s > v.edge.len) { v.s -= v.edge.len; this.moveTo(v, v.route[v.ri + 1]); }
      this.st.unjam = (this.st.unjam || 0) + 1;
      this.pose(v);
      return true;
    }
    v.stopT = 180;                                      // 옮길 자리가 없다 — 1 분 뒤 다시 본다
    return false;
  }
  /* ---------- 사람 (운전자) ---------- */
  /** 출차 — 운전자를 계단실에서 차로 걸어오게 한다. 도착해야 차가 움직인다 */
  callDriver(v) {
    v.leaving = true; v.tReq = this.time; v.tryT = 0;
    if (v.stall) this.setSt(v.stall, 'leave');
    v.driverAway = true;
    if (!this.spawnPed(v, true)) { v.driverAway = false; v.tryT = this.rng.range(0, 3); }
    this.actDirty = true;
  }
  spawnPed(v, toCar) {
    const s = v.stall; if (!s) return null;
    const pts = this.walkPath(v, s);
    if (!pts) return null;
    if (toCar) pts.reverse();
    const rng = this.rng;
    const p = {
      pts, k: 0, u: 0, sp: rng.range(1.15, 1.5), z: s.z, car: v, toCar, level: s.level,
      delay: toCar ? 0 : rng.range(2.5, 6), x: pts[0][0], y: pts[0][1], h: 0, ph: rng.next() * 6,
      shirt: rng.pick(['#3b5b8c', '#8c3b3b', '#2f6b52', '#d0d0cc', '#2a2a2e', '#a07a3c', '#6b4f8c']),
      pants: rng.pick(['#26282d', '#3a4256', '#6b6455', '#1f2a3a']), hei: rng.range(1.6, 1.82), wait: 0,
    };
    this.peds.push(p);
    if (this.onPed) this.onPed(p);
    return p;
  }
  /** 차 문 -> 면 앞 통로 가장자리 -> 통로를 따라(양방향으로 걸을 수 있다) -> 계단실 문 */
  walkPath(v, s) {
    const G = this.G, L = s.level;
    // 운전석(왼쪽) 문으로 내려 옆 면과의 틈을 따라 통로 가장자리로 나온다 — 문에서 통로로 곧장 이으면 제 차 모서리를 지나갔다
    const lx = -v.sn, ly = v.c, o = v.wid / 2 + 0.3;
    const door = [v.x + lx * o - v.c * 0.2, v.y + ly * o - v.sn * 0.2], half = (s.w || 2.5) / 2;
    const X = clamp((door[0] - s.ox) * s.ax + (door[1] - s.oy) * s.ay, -half, half);
    const gap = [s.ox + X * s.ax + s.nx * 2.55, s.oy + X * s.ay + s.ny * 2.55];
    if (!G.pedNet) G.pedNet = {};
    let net = G.pedNet[L];
    if (!net) {
      const eds = G.edges.filter((e) => e.level === L && (e.kind === 'loop' || e.kind === 'aisle'));
      const adj = new Map();
      const add = (n, o) => { if (!adj.has(n.id)) adj.set(n.id, []); adj.get(n.id).push(o); };
      for (const e of eds) { add(e.from, { e, fwd: true, to: e.to }); add(e.to, { e, fwd: false, to: e.from }); }
      // 계단실 문에 가장 가까운 순환로 점
      const cx = G.core.x - 2.5, cy = G.yt;
      let best = null, bd = 1e9;
      for (const e of eds) { const pr = e.project(cx, cy); if (pr.d < bd) { bd = pr.d; best = { e, s: pr.s }; } }
      net = G.pedNet[L] = { adj, T: best };
      if (!best) return null;
    }
    const T = net.T;
    if (!T) return null;
    // 다익스트라 (무향)
    const dist = new Map(), prev = new Map();
    const pq = [];
    const push = (node, d, via) => { if (d < (dist.get(node.id) ?? Infinity)) { dist.set(node.id, d); prev.set(node.id, via); pq.push(node); } };
    push(s.ed.from, s.s, { start: true, e: s.ed, a: s.s, b: 0 });
    push(s.ed.to, s.ed.len - s.s, { start: true, e: s.ed, a: s.s, b: s.ed.len });
    const done = new Set();
    while (pq.length) {
      let bi = 0; for (let i = 1; i < pq.length; i++) if (dist.get(pq[i].id) < dist.get(pq[bi].id)) bi = i;
      const u = pq[bi]; pq[bi] = pq[pq.length - 1]; pq.pop();
      if (done.has(u.id)) continue; done.add(u.id);
      for (const o of net.adj.get(u.id) || []) push(o.to, dist.get(u.id) + o.e.len, { from: u, e: o.e, a: o.fwd ? 0 : o.e.len, b: o.fwd ? o.e.len : 0 });
    }
    // 목표 간선으로 들어가는 두 길 중 짧은 쪽
    let pieces = null;
    if (T.e === s.ed) pieces = [{ e: s.ed, a: s.s, b: T.s }];
    else {
      const dA = (dist.get(T.e.from.id) ?? Infinity) + T.s, dB = (dist.get(T.e.to.id) ?? Infinity) + (T.e.len - T.s);
      if (!isFinite(Math.min(dA, dB))) return null;
      const endNode = dA <= dB ? T.e.from : T.e.to;
      pieces = [{ e: T.e, a: dA <= dB ? 0 : T.e.len, b: T.s }];
      let n = endNode;
      for (let g = 0; g < 200; g++) {
        const via = prev.get(n.id); if (!via) break;
        pieces.unshift({ e: via.e, a: via.a, b: via.b });
        if (via.start) break;
        n = via.from;
      }
    }
    const pts = [door, gap];
    for (const pc of pieces) {
      const L2 = Math.abs(pc.b - pc.a), k = Math.max(1, Math.ceil(L2 / 1.5)), dir = Math.sign(pc.b - pc.a) || 1;
      for (let i = 0; i <= k; i++) {
        const q = pc.e.at(pc.a + (pc.b - pc.a) * i / k);
        const off = 2.2 * dir;                     // 걷는 쪽의 오른편 가장자리
        pts.push([q.x + Math.sin(q.h) * off, q.y - Math.cos(q.h) * off]);
      }
    }
    pts.push([G.core.x, G.core.doorY - 1.5], [G.core.x, G.core.doorY]);
    return pts;
  }
  /** 점이 차체(여유 m 포함) 안에 있는가 */
  inCar(c, x, y, m) { const dx = x - c.x, dy = y - c.y; return Math.abs(dx * c.c + dy * c.sn) < c.len / 2 + m && Math.abs(-dx * c.sn + dy * c.c) < c.wid / 2 + m; }
  walk(dt) {
    let k = 0;
    const N = this._pn || (this._pn = []);
    for (const p of this.peds) {
      if (p.delay > 0) { p.delay -= dt; this.peds[k++] = p; continue; }
      const own = p.car, last = p.pts.length - 1;
      // 둘레의 차 — 움직이는 차와 제 차 · 옆 차
      N.length = 0;
      if (!this.G.mech) {
        this.nearBodies(p, 9, (c) => { if (c.mode === 'drive' || c.mode === 'man') N.push(c); });
        if (own && own.stall && own.mode === 'parked' && Math.hypot(own.x - p.x, own.y - p.y) < 7) { N.push(own); for (const n of own.stall.nb) if (n && n.car && n.car.mode === 'parked') N.push(n.car); }
      }
      // 다가오는 차가 바로 앞이면 기다린다. 차가 멈춰 비켜 주면 간다 (둘 다 서로 양보하다 서지 않게 멈춘 차는 셈하지 않는다)
      let hold = false;
      if (p.k > 1) for (const c of N) {
        if (c.mode === 'parked' || c.v < 0.35) continue;
        const dir = c.rev ? -1 : 1, dx = p.x - c.x, dy = p.y - c.y, al = (dx * c.c + dy * c.sn) * dir, lt = -dx * c.sn + dy * c.c;
        const front = al - c.len / 2;
        let near = al > 0 && front < 2 + c.v * 1.3 && Math.abs(lt) < c.wid / 2 + 0.7;
        // 모서리를 도는 차는 옆구리가 다가온다 — 0.6 · 1.2 초 뒤 자리로 본다
        if (!near && c.mode === 'drive' && dx * dx + dy * dy < (c.len / 2 + 1.5 + c.v * 1.2) ** 2) for (const t of [0.6, 1.2]) { const q = this.poseAt(c, c.s + c.v * t, this._wq || (this._wq = {})); if (Math.abs((p.x - q.x) * q.c + (p.y - q.y) * q.s) < c.len / 2 + 0.3 && Math.abs(-(p.x - q.x) * q.s + (p.y - q.y) * q.c) < c.wid / 2 + 0.35) near = true; }
        // 6 초 넘게 기다렸으면 차가 설 수 있을 때 건너기 시작한다 — 차가 끊임없이 이어지는 통로에서 몇 분씩 서 있었다
        if (near && !(p.wait > 6 && front > c.v * c.v / 3 + 0.8)) { hold = true; break; }
      }
      p.wait = hold ? p.wait + dt : 0;
      if (p.dodge > 0) {
        p.dodge -= dt;
        let b = null, bd = 25; for (const v of N) { const q = (v.x - p.x) ** 2 + (v.y - p.y) ** 2; if (v.mode !== 'parked' && q < bd) { bd = q; b = v; } }
        if (!b) p.dodge = 0;
        else {
          const lt = -(p.x - b.x) * b.sn + (p.y - b.y) * b.c, g = lt >= 0 ? 1 : -1, L = p.sp * dt;
          if (Math.abs(lt) < b.wid / 2 + 0.9) { p.x -= b.sn * g * L; p.y += b.c * g * L; p.ph += dt * p.sp * 3.2; }
        }
        p.stuck = 0;
      } else if (!hold) {
        let tx = p.pts[Math.min(p.k + 1, last)][0], ty = p.pts[Math.min(p.k + 1, last)][1], d = Math.hypot(tx - p.x, ty - p.y);
        const step = p.sp * dt;
        /* 갈 자리에 차가 서 있으면 옆으로 비켜 돌아간다. ★ 정해진 선 위로만 걷게 하면 제 차 모서리와 지나는 차를 뚫는다 */
        let go = false;
        if (d > 1e-3) {
          const ux = (tx - p.x) / d, uy = (ty - p.y) / d;
          const hit = (wx, wy) => N.find((v) => { const m = v === own || v.mode === 'parked' ? 0.12 : 0.3; const x = p.x + wx * 0.35, y = p.y + wy * 0.35; return this.inCar(v, x, y, 0.06) || (this.inCar(v, x, y, m) && !this.inCar(v, p.x, p.y, m)); });
          const free = (p.stuck || 0) >= 20, b = free ? null : hit(ux, uy);
          if (!b) p.clr = (p.clr || 0) + dt; else p.clr = 0;
          if (p.clr > 0.6) p.sd = 0;
          /* 도는 쪽은 한 번 정하면 바꾸지 않는다 — 걸음마다 가까운 쪽을 고르면 차 옆구리에서 왔다 갔다 하며 못 빠져나온다.
             차의 뒤쪽 끝으로 돈다 (앞으로 돌면 그 차가 떠날 때 치인다) */
          if (b && !p.sd) p.sd = ux * -b.sn + uy * b.c > 0 === ((p.x - b.x) * b.c + (p.y - b.y) * b.sn < b.len / 2 - 0.6) ? 1 : -1;
          for (const a of b || p.sd ? [0, 0.4, 0.8, 1.2, 1.57, 2, 2.5] : [0]) {
            const g = a * (p.sd || 1), c = Math.cos(g), q = Math.sin(g), wx = ux * c - uy * q, wy = ux * q + uy * c, L = a ? step : Math.min(step, d);
            if (!free && hit(wx, wy)) continue;
            p.x += wx * L; p.y += wy * L; go = true;
            p.h += wrapPi(Math.atan2(wy, wx) - p.h) * Math.min(1, dt * 8);
            break;
          }
          if (!go) p.sd = -(p.sd || 1);
        } else go = true;
        // 앞이 막혔으면 서 있는 차의 옆으로 비켜서서 3 초 기다린다 — 비켰다가 곧바로 돌아가면 그 사람 때문에 선 차와 서로 기다린다
        if (!go || p.stuck > 1.5) { if (!(p.dodge > 0)) p.dodge = 3; }
        if (go) { p.ph += dt * p.sp * 3.2; p.stuck = Math.max(0, (p.stuck || 0) - dt * 0.5); } else p.stuck = (p.stuck || 0) + dt;
        // 다음 점으로 — 닿았거나, 비켜 도느라 지나쳤거나, 그 점이 차 밑이면
        while (p.k < last) {
          const b = p.pts[p.k + 1], c = p.pts[Math.min(p.k + 2, last)], dd = Math.hypot(b[0] - p.x, b[1] - p.y);
          const past = p.k + 1 < last && dd < 2.5 && (c[0] - b[0]) * (p.x - b[0]) + (c[1] - b[1]) * (p.y - b[1]) > 0;
          if (dd < (p.k + 1 < last ? 0.25 : 0.03) || (past && p.k > 0) || (p.k + 1 < last && p.k > 0 && dd < 2.5 && N.some((v) => v.mode !== 'parked' && this.inCar(v, b[0], b[1], 0.35)))) p.k++; else break;
        }
      } else p.stuck = Math.max(0, (p.stuck || 0) - dt);
      if (p.k >= last) {
        if (p.hold) {                                // 기다리는 사람 — 끝점에 서 있다 (기계식 로비)
          const e = p.pts[last]; p.x = e[0]; p.y = e[1]; p.ph = 0;
          this.peds[k++] = p; continue;
        }
        if (p.toCar && own) { own.driverAway = false; own.tryT = this.rng.range(2.5, 5); }
        p.gone = true;
        if (this.onPedEnd) this.onPedEnd(p);
        continue;                                   // 문에 닿았다 / 차에 탔다
      }
      this.peds[k++] = p;
    }
    this.peds.length = k;
  }

  /* ---------- 통계 ---------- */
  /** 차마다의 기록 (CSV 내려받기용) — 최근 2 만 건 */
  logEvt(kind, v, dur, stall) {
    const L = this.st.log || (this.st.log = []);
    L.push({ t: this.time, kind, id: v.id, cls: v.cls.name, dur, level: stall ? this.G.levels[stall.level].name : '', type: stall ? stall.type || '' : '', cruise: kind === '주차' ? (v.cruise || 0) : '' });
    if (L.length > 20000) L.shift();
  }
  record() {
    const S = this.summary();
    this.st.hist.push({ t: this.time, occ: S.occ, hunt: S.hunting, qIn: S.qIn, qOut: S.qOut });
    if (this.st.hist.length > 720) this.st.hist.shift();
    // 내려받기용 긴 시계열 (10 초 간격, 하루치까지)
    const H = this.st.hist2 || (this.st.hist2 = []);
    H.push({ t: this.time, h: this.hour(), occ: S.occ, total: S.total, hunt: S.hunting, man: S.man, qIn: S.qIn, qOut: S.qOut, inN: S.inN, outN: S.outN, lost: S.lost });
    if (H.length > 8640) H.shift();
  }
  summary() {
    const G = this.G;
    let occ = 0, res = 0;
    const per = G.levels.map(() => ({ n: 0, occ: 0, free: 0 }));
    for (const s of G.stalls) {
      per[s.level].n++;
      if (s.state === 'occ' || s.state === 'leave') { occ++; per[s.level].occ++; }
      else if (s.state === 'res') res++;
      else per[s.level].free++;
    }
    let hunting = 0, man = 0, qIn = 0, qOut = 0, inside = 0, wantOut = 0;
    for (const v of this.cars) {
      if (v.mode === 'man') man++;
      if (v.inside && v.mode === 'drive') inside++;
      if (v.inside && v.searching) hunting++;
      if (v.mode === 'parked' && v.leaving && !v.driverAway) wantOut++;      // 운전자가 아직 걸어오는 차는 기다리는 차가 아니다
      if (v.mode === 'drive' && v.role === 'park' && !v.inside && !v.done && (v.edge.kind === 'entry' || (v.edge === G.street[0] && v.v < 1.5 && v.edge.len - v.s < 60))) qIn++;
      if (v.mode === 'drive' && v.leaving && !v.done && (v.edge.kind === 'exit' || (v.edge === G.exit.from.ins[0] && v.v < 0.5))) qOut++;
    }
    const avg = (a, n) => { const b = a.slice(-n); return b.length ? b.reduce((p, q) => p + q, 0) / b.length : 0; };
    const V = this.vacancy();
    return {
      open: G.mech ? (this.admit() ? 1 : 0) : V.gen, freeBy: V.free,      // open: 일반 차가 더 들어올 수 있는 수 (만차 판정과 같은 셈)
      total: G.stalls.length, occ, res, free: G.stalls.length - occ - res, per,
      hunting, man, qIn, qOut, inside, wantOut, coming: (this.pending | 0) + (this.batch | 0),
      inN: this.st.inN, outN: this.st.outN, lost: this.st.lost, gaveUp: this.st.gaveUp, unjam: this.st.unjam | 0,
      searchAvg: avg(this.st.search, 40), exitAvg: avg(this.st.exitT, 40), queueAvg: avg(this.st.queueT, 40),
    };
  }
}

function sortByS(a) {
  for (let i = 1; i < a.length; i++) {
    const x = a[i]; let j = i - 1;
    while (j >= 0 && a[j].s > x.s) { a[j + 1] = a[j]; j--; }
    a[j + 1] = x;
  }
}
