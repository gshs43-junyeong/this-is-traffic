/* =============================================================================
   traffic.js — 미시 교통류 모델

   차두 추종 : IDM (Intelligent Driver Model)
       Treiber, Hennecke & Helbing (2000), "Congested traffic states in
       empirical observations and microscopic simulations", Phys. Rev. E 62, 1805.
         dv/dt = a [ 1 - (v/v0)^delta - (s*(v,dv)/s)^2 ]
         s*(v,dv) = s0 + max(0, v T + v dv / (2 sqrt(a b)))

   확률 가속 : 차량별 Ornstein-Uhlenbeck 가속도 잡음.
       교란을 제공하지만 정체파의 발생은 수요, 밀도, 병목, 과거 교란에도 좌우된다.

   지각 지연 : 반응시간만큼 지연된 최근접 선행차 상태를 참조한다.
       HDM 의 시간·공간 예측과 지각 오차 전체를 구현한 것은 아니다.

   차로 변경 : MOBIL (Minimizing Overall Braking Induced by Lane changes)
       Kesting, Treiber & Helbing (2007), TRR 1999, 86.
         안전  : a_new_follower > -b_safe
         유인  : da_self + p (da_new_follower + da_old_follower) > da_th + bias
       bias 에 우측주행 원칙(지정차로제)과 강제 차로변경 압력을 싣는다.

   차로변경 후 완화 : 차로 변경 뒤 차두시간과 최소 간격을 줄이는 자체 휴리스틱.

   동력 한계 : 엔진출력·구름저항·공기저항·종단경사를 반영해 자유가속을 제한한다.
       중차량이 오르막에서 기어 다니며 이동 병목(moving bottleneck)을 만든다.
   ========================================================================== */
'use strict';

/* 차종 제원
   기본값은 Treiber & Kesting (2013) Table 11.2.
   희망 차두시간 T 는 도로용량편람(2013)의 기본구간 용량 2,200 승용차/시/차로에
   맞춰 재보정했다. 표의 대표값 1.5 s 를 그대로 쓰면 IDM 평형해의 용량이
   1,700 대/시/차로 수준에 그쳐 실측과 맞지 않는다. */
const VCLASS = {
  car: {
    key: 'car', name: '승용차', share: 0.85,
    len: 4.70, wid: 1.83, hei: 1.46, mass: 1500, power: 110e3, CdA: 0.66, Cr: 0.010,
    v0: 122 * KMH, T: 0.98, s0: 1.9, a: 1.55, b: 2.00, delta: 4,
    politeness: 0.25, aNoise: 0.24, pce: 1.0, heavy: false,
  },
  bus: {
    key: 'bus', name: '버스', share: 0.05,
    len: 12.0, wid: 2.50, hei: 3.35, mass: 15000, power: 235e3, CdA: 4.80, Cr: 0.008,
    v0: 101 * KMH, T: 1.25, s0: 2.5, a: 0.95, b: 1.70, delta: 4,
    politeness: 0.35, aNoise: 0.16, pce: 1.5, heavy: true,
  },
  truck: {
    key: 'truck', name: '화물차', share: 0.10,
    len: 16.70, wid: 2.50, hei: 4.00, mass: 32000, power: 340e3, CdA: 6.20, Cr: 0.007,
    v0: 90 * KMH, T: 1.50, s0: 3.0, a: 0.75, b: 1.50, delta: 4,
    politeness: 0.40, aNoise: 0.14, pce: 1.5, heavy: true,
  },
};

/* 한국 승용차 차체색 분포에 가깝게 */
/* 한국 승용차 차체색 분포에 가깝게. 채도를 낮게 두어 내 차(단색 파랑)가 구분된다 */
const CAR_COLORS = [
  ['#e6e8ea', 30], ['#8a8f96', 18], ['#292b2f', 19], ['#b2b7be', 12],
  ['#3a4a63', 7], ['#7d3a3a', 5], ['#3a5348', 3], ['#6e5c40', 3], ['#a08344', 3],
];
const TRUCK_COLORS = [['#e6e8ea', 40], ['#2a4a86', 20], ['#9aa1a8', 15], ['#8f2f2f', 10], ['#2f6b4a', 8], ['#c9a227', 7]];
const BUS_COLORS = [['#e8e9ec', 35], ['#2b5ea8', 25], ['#1f7a52', 15], ['#9c2b2b', 12], ['#d8a72a', 13]];

/* 차종별 파생 상수 — 매 스텝 나눗셈을 피하려고 미리 접어 둔다 */
for (const k in VCLASS) {
  const p = VCLASS[k];
  p.powEff = 0.9 * p.power / p.mass;      // 구동효율 반영 출력/질량
  p.dragK = 0.5 * RHO * p.CdA / p.mass;   // 공기저항 계수
  p.CrG = GRAV * p.Cr;                    // 구름저항 가속도
}

const MOBIL = { bSafe: 4.0, dAth: 0.20, keepRight: 0.85 };
const DT = 0.04;                 // 물리 적분 간격 (s)
const NOISE_K = Math.sqrt(2 * DT / 6);   // OU 잡음 확산항 계수 (tau = 6 s)
const U_LERP = 1 - Math.exp(-DT / 0.62);  // 횡방향 접근 계수
const HIST = 48;                 // 지각지연용 이력 버퍼 길이 (48 * 0.04 = 1.92 s)
const RAMP_LEN = 450;            // 진출·진입 곡선 길이 (m)
const RAMP_OFF = 33;             // 램프 종점의 본선 이격 (m)
const ACCEL_LEN = 450;           // 진입 가속차로 길이 (m)
/* 정체 기억 (Treiber & Helbing 2003, Phys. Rev. E 68, 046119):
   정체를 겪은 운전자는 한동안 차두시간을 늘린다. 정체 출구의 유출량이 유입보다
   작아지는 용량 저하(capacity drop)가 여기서 나오고, 정체파가 사라지지 않고
   상류로 이동한다. 빨리 늘고(8 s) 천천히 돌아온다(80 s). */
const MEM = { vRef: 70 * KMH, gain: 0.1, tauUp: 8, tauDown: 80 };   // 용량 저하 실측 10~20 % 에 맞춘 세기
/* 차로 간 마찰 (Daganzo 2002; Jang & Cassidy 2012): 옆 차로가 막혀 있으면 빈 차로도 그보다 크게 빠르게 달리지 않는다.
   ★ 허용 차이는 옆 차로가 느릴수록 좁다 — 잘 달릴 때 dvFree, 거의 섰을 때 dvJam. 늘 40 km/h 로 두면 끝차로가
   15 km/h 로 기는 옆에서 1차로가 60 으로 지나가, 세 차로가 다 막히는 일이 없었다(혼잡 구간의 0~7 %). */
const FRICTION = { dvFree: 40 * KMH, dvJam: 8 * KMH, v0: 40 * KMH, v1: 85 * KMH, far: 0.1, look: 70, block: 30 * KMH, head: 25 * KMH };
/** 속도 m 으로 가는 흐름에서 d 차로 떨어진 차의 속도 상한 */
const frictionCap = (m, d) => m + lerp(FRICTION.dvJam, FRICTION.dvFree, clamp((m - FRICTION.v0) / (FRICTION.v1 - FRICTION.v0), 0, 1)) * (1 + FRICTION.far * (d - 1));
/* 과속단속카메라 — 이만큼 앞에서부터 마음을 쓰고(far), 이 앞에서 맞춰(near) 지나고 나서 푼다(past). m. 줄이는 세기는 차마다 다르다 */
const CAM = { far: 480, near: 25, past: 14, brake: (v) => 0.8 + 1.1 * (v.id * 0.377 % 1) };
/* 합류 뒤 완화 — 끼어든 차와 그 뒤차는 좁은 간격을 받아들였다가 천천히 벌린다 (Laval & Leclercq 2008). 초 */
const RELAX = { lane: 4, merge: 16 };
const MERGE = { force: 0.3 };
/* 사고차 뒤에 선 차 — squeeze 초 뒤부터는 뒤차가 3 m/s² 안쪽으로 줄이면 되는 틈에 밀고 들어가고, yield 초가 지나면 옆 차로가 끼워 준다 */
/* 나갈 차가 한 차로를 옮기는 데 두는 거리 — 차로마다 near + span 앞에서 서두르기 시작해 near 에서 가장 절박하다 (m) */
const EXIT = { near: 180, span: 550, force: 0.4 };
const PASS = { squeeze: 8, yield: 40, brake: 3 };
/* 램프 한 곳의 유입 상한 (한 차로, 대/시) */
const RAMP_QMAX = 1500;
const ON_GORE = RAMP_LEN * 2;
/* 램프 앞뒤만 본선과 나란한 기본 곡선이고, 노즈에서 이만큼 간 뒤는 제 길로 간다 — 휴게소는 hwysite.js, 나들목 · 분기점은 형식마다
   다른 연결로를 hwyic.js 가 놓는다. 기본 램프 노면은 여기까지만 그린다 */
const REST_T0 = 235, IC_T0 = 90;

let _vid = 1;

class Vehicle {
  constructor() { this.hs = new Float32Array(HIST); this.hv = new Float32Array(HIST); }
  init(cls, rng, cfg) {
    this.id = _vid++; this._look = null;      // ★ 다 쓴 차를 다시 쓴다 — 겉모양을 안 지우면 승용차였던 화물차가 트레일러 없이 나와 그리다 터진다
    this.cls = cls; this.p = VCLASS[cls];
    const p = this.p;
    this.len = p.len; this.wid = p.wid; this.hei = p.hei;
    // 희망속도: 개인차(표준편차 10%) x 제한속도 준수도
    const comp = clamp(rng.normal(1.08, 0.07), 0.90, 1.30);
    this.v0own = Math.max(15, p.v0 * clamp(rng.normal(1, 0.10), 0.75, 1.30));
    this.comp = comp; this.v0lim = cfg.limit * KMH * comp;
    this.Tbase = Math.max(0.5, p.T * clamp(rng.normal(1, 0.12), 0.65, 1.5));
    this.aggr = clamp(rng.normal(1, 0.15), 0.6, 1.5);   // 공격성 — 가속·차로변경 성향
    this.sqrtAB = Math.sqrt(p.a * this.aggr * p.b);
    this.color = rng.weighted(cls === 'car' ? CAR_COLORS : cls === 'truck' ? TRUCK_COLORS : BUS_COLORS);
    this.s = 0; this.v = 0; this.a = 0; this.u = 0; this.uT = 0;
    this.lane = 0; this.laneT = 0; this.yawRel = 0;
    this.eta = 0; this.relax = 0; this.relaxTau = RELAX.lane; this.blink = 0; this.blinkPhase = rng.next() * 1.25;
    this.pendingLane = -1; this.signalT = 0; this.lcCool = 0; this.decide = rng.next() * 0.4;
    this.exitS = Infinity; this.t0 = 0; this.s0enter = 0;
    this.obstacle = false; this.isPlayer = false; this.brake = 0; this.alive = true;
    this.phantomTargetV = 0; this.phantomUntil = 0;
    this.mem = 1; this.vAdj = Infinity;
    this.lcFrom = 0; this.lcTo = 0; this.lcT = 0; this.lcDur = 0; this.ghostLead = null; this.ghostStamp = -1;
    this.dz = 0; this.rampT = 0;
    this.hn = 0; this.hs.fill(0); this.hv.fill(0);
    this.wreck = this.hazard = false; this.missed = false; this.onRamp = this.offRamp = this.stall = null; this.rampEnd = 0; this.rs = 0;
    this.courteous = rng.chance(0.72);      // 양보하는 운전자 비율
    this.exitSeen = -1; this.al = 1; this.offU = 0; this.pose = null; this.rev = false;
    // ★ 차가 갖는 칸은 여기서 다 만든다 — 나중에 붙이면 만든 순서마다 모양이 갈라져 계산이 1.5 배 느려졌다
    this.idx = 0; this.ruleBreaker = false; this.eps = 0; this.why = null; this.jx = null;
    this.yieldStamp = -1; this.yieldTo = null; this.yieldUrg = 0;
    this.stuck = 0;
    return this;
  }
  /** 이력 기록 (지각 지연에 쓴다) */
  pushHist() { this.hs[this.hn] = this.s; this.hv[this.hn] = this.v; this.hn = (this.hn + 1) % HIST; }
  /** delaySteps 스텝 전의 상태 */
  pastS(d) { return this.hs[(this.hn - 1 - d + HIST * 2) % HIST]; }
  pastV(d) { return this.hv[(this.hn - 1 - d + HIST * 2) % HIST]; }
}

/* ---------- IDM ---------- */
/**
 * IDM 가속도. 가속지수 delta 는 모든 차종에서 4 이므로 x^4 로 특수화했다
 * (매 스텝 수만 번 불리는 지점이라 Math.pow 비용이 그대로 프레임에 나타난다).
 * @param v      자차 속도
 * @param v0     유효 희망속도
 * @param s      순 차두거리 (범퍼 간)
 * @param dv     접근속도 v - v_lead
 * @param sqrtAB sqrt(a*b) — 차량마다 상수
 */
function idmAccel(v, v0, s, dv, aMax, T, s0, sqrtAB) {
  const sStar = s0 + Math.max(0, v * T + v * dv / (2 * sqrtAB));
  const g = s > 0.15 ? s : 0.15;
  let x = v0 > 0.1 ? v / v0 : 3; if (x < 0) x = 0; else if (x > 3) x = 3;
  const x2 = x * x, r = sStar / g;
  return aMax * (1 - x2 * x2 - r * r);
}

/* =============================================================================
   Corridor — 한 방향의 차도
   ========================================================================== */
class Corridor {
  /**
   * @param {Road} road
   * @param {number} dir  +1 주행(계측) 방향 / -1 반대 방향
   */
  constructor(road, dir, cfg, seed) {
    this.road = road; this.dir = dir; this.cfg = cfg;
    this.L = road.len;
    this.rng = new RNG(seed);
    this.nLane = cfg.lanes;
    this.lanes = [];
    for (let i = 0; i <= this.nLane; i++) this.lanes.push([]);   // 마지막 = 부가차로
    this.pool = [];
    this.time = 0;
    this.buildAux();
    this.buildRamps();
    this.precompute();
    this.phantomRng = new RNG(seed + 65537);
    this.phantomSites = this.buildPhantomSites();
    for (const site of this.phantomSites) site.nextAt = this.time + this.phantomDelay(site, this.phantomPressure());
    this.spawnWait = 0;
    // 경계에서 바로 투입할 수 없는 수요차량을 차로별 FIFO 대기열에 보존한다.
    this.upstreamVehicles = Array.from({ length: this.nLane }, () => []);
    this.upstreamHead = new Array(this.nLane).fill(0);
    this.upstreamMeters = new Array(this.nLane).fill(0);
    this.queueUp = 0;
    this.entered = 0;
    this.stepId = 0;
    this.incidents = [];
    this.wrecks = [];          // 받혀서 서고 있는 차
    this.ghosts = [];          // 차로를 바꾸는 중이라 아직 원래 차로를 물고 있는 차
    this.incidentTimer = this.rng.exp(1);      // 남은 '사고 몫' — 발생률만큼 닳으므로 막대를 움직이면 그때부터 바로 먹는다
    this.stat = {
      exited: 0, vehSec: 0, delaySec: 0, distM: 0,
      byCls: { car: { n: 0, tt: 0, ff: 0 }, bus: { n: 0, tt: 0, ff: 0 }, truck: { n: 0, tt: 0, ff: 0 } },
    };
    if (dir > 0) this.buildDetectors();
  }

  /* ---------- 부가차로(가감속차로·오르막차로) ---------- */
  buildAux() {
    const L = this.L, dir = this.dir;
    const raw = [];
    this.icLocal = [];
    for (const ic of this.road.ics) {
      /* ★ 반대 방향 나들목 · 휴게소는 같은 도로 구간 [ic.s, ic.s + ON_GORE] 에서 마주 본다 — 노선이 그 구간의 터널 · 교량을 비워 둔다.
         노즈를 같은 자리에 두면 반대쪽 램프가 비우지 않은 구간으로 뻗어, 네 곳 가운데 한 곳꼴로 굴 안에서 갈라지고 합쳐졌다.
         분기점도 같다 — 건너는 길은 두 노즈의 한가운데에서 본선을 넘는다(hwyic.js) */
      const sl = dir > 0 ? ic.s : L - ic.s - ON_GORE;
      if (sl < 900 || sl > L - 1400) continue;
      this.icLocal.push({ s: sl, name: ic.name, rest: ic.rest, sky: ic.sky });
      raw.push({ s0: sl - 320, s1: sl, type: 'decel', ic: sl });        // 감속차로
      // 진출 램프 끝과 진입 램프 시작은 같은 바깥 접속점에서 만나며,
      // 가속차로는 합류 뒤 450 m 를 확보한다.
      raw.push({ s0: sl + ON_GORE, s1: sl + ON_GORE + ACCEL_LEN, type: 'accel', ic: sl });
    }
    this.icLocal.sort((a, b) => a.s - b.s);

    // 오르막차로 — 3% 이상 오르막이 700 m 넘게 이어지면 설치한다
    const ds = 8;
    let runS = -1;
    for (let s = 0; s <= L; s += ds) {
      const g = this.gradeAt(s);
      if (g >= 0.03) { if (runS < 0) runS = s; }
      else {
        if (runS >= 0 && s - runS >= 700) raw.push({ s0: runS + 150, s1: Math.min(L - 60, s + 250), type: 'climb', ic: -1 });
        runS = -1;
      }
    }
    /* 오르막차로는 터널 안으로 이어 가지 않는다 — 갱구 150 m 앞에서 끝내고,
       터널 안에서 시작하는 것은 출구 뒤로 미룬다. */
    const tun = this.road.structs.filter(st => st.type === 'tunnel')
      .map(st => dir > 0 ? [st.s0, st.s1] : [L - st.s1, L - st.s0]);
    for (const r of raw) {
      if (r.type !== 'climb') continue;
      for (const [t0, t1] of tun) {
        if (r.s0 >= t0 - 150 && r.s0 < t1) r.s0 = t1 + 60;
        if (r.s1 > t0 - 150 && r.s0 < t0) r.s1 = t0 - 150;
      }
      /* 잘려서 짧아진 오르막차로는 두지 않는다. 경사 한가운데서 끝나는 500 m 남짓한
         차로는 기어오르는 화물차를 본선에 다시 밀어 넣는 차로 감소 병목일 뿐이었다. */
      if (r.s1 - r.s0 < 600) r.s1 = r.s0;
    }
    // 겹치면 하나의 연속 부가차로로 합친다
    raw.sort((a, b) => a.s0 - b.s0);
    const out = [];
    for (const r of raw) {
      r.s0 = clamp(r.s0, 0, L); r.s1 = clamp(r.s1, 0, L);
      if (r.s1 - r.s0 < 80) continue;
      const last = out[out.length - 1];
      if (last && r.s0 <= last.s1 + 90) { last.s1 = Math.max(last.s1, r.s1); last.type = last.type === r.type ? last.type : 'aux'; }
      else out.push({ ...r });
    }
    this.aux = out;
  }

  /** station 의 부가차로 (없으면 null) */
  auxAt(s) {
    if (!this.auxA) {                                   // precompute 이전 (buildRamps 중) 대비
      for (const a of this.aux) if (s >= a.s0 && s <= a.s1) return a;
      return null;
    }
    const a = this.auxA[this.jOf(s)];
    return a < 0 ? null : this.aux[a];
  }
  /** 부가차로 폭 계수 0..1.
      테이퍼 방향은 차로 종류마다 다르다. 가속차로는 노즈(s0)에서 이미 온전한 폭이어야
      램프가 합류할 자리가 있고, 감속차로는 노즈(s1) 쪽이 온전해야 빠져나갈 자리가 있다.
      양 끝을 똑같이 좁히면 정작 필요한 곳에서 차로가 사라진다. */
  auxWidth(s) {
    const a = this.auxAt(s); if (!a) return 0;
    const inT = clamp((s - a.s0) / 70, 0, 1), outT = clamp((a.s1 - s) / 70, 0, 1);
    if (a.type === 'accel') return smoothstep(outT);
    if (a.type === 'decel') return smoothstep(inT);
    return smoothstep(Math.min(inT, outT));
  }

  /** 램프 차로 반폭 — 노즈에서 끝까지 본선 차로와 같다 */
  rampHalf() { return RAMP_HALF; }
  nLaneAt(s) { return this.nLane + (this.auxAt(s) ? 1 : 0); }

  /* ---------- 램프 ----------
     노즈에서 평행 접속점까지의 횡거와 높이차. 곡선 양 끝의 접선은 본선과 나란하다. */
  rampCurve(t) {
    const x = clamp(t / RAMP_LEN, 0, 1);
    return x * x * (3 - 2 * x);
  }
  rampLat(t) {
    const base = this.laneU(this.nLane);
    if (t <= 0) return base;
    return base + RAMP_OFF * this.rampCurve(t);
  }
  /* 램프 종단은 본선보다 아주 조금만 내려간다. 크게 내리면 주변 지형에 묻혀
     화면에서 사라진다 — 실제로도 인터체인지 근처는 완만하게 붙인다. */
  rampDz(t) {
    if (t <= 0) return 0;
    const x = this.rampCurve(t);
    return -1.5 * x * x;
  }
  /** 본선 갓길 바깥 가장자리 (램프가 여기서부터 모습을 드러낸다) */
  outerEdge() { return RoadStd.shL + RoadStd.laneW * this.nLane + RoadStd.shR; }
  get rampLen() { return RAMP_LEN; }

  buildRamps() {
    this.onRamps = []; this.offRamps = [];
    for (const ic of this.icLocal) {
      const acc = this.auxAt(ic.s + ON_GORE + 40);
      const jct = /분기점$/.test(ic.name), cut = ic.rest ? REST_T0 : IC_T0;      // 기본 램프 노면은 여기까지
      this.onRamps.push({
        s: ic.s + ON_GORE, name: ic.name, queue: [], len: RAMP_LEN, wait: 0, jct, paveT: cut, served: 0, rejected: 0,
        auxEnd: acc ? acc.s1 : ic.s + ON_GORE + ACCEL_LEN, qDelay: 0, size: 1, hold: 0,
      });
      this.offRamps.push({ s: ic.s, name: ic.name, taken: 0, size: 1, out: [], len: RAMP_LEN, jct, paveT: cut });
    }
    this.sizeRamps();
  }

  /* 나들목마다 드나드는 양이 다르다 — 들어오는 쪽과 나가는 쪽의 평균은 1 이라 노선 전체로는 균형이 맞고,
     들어오는 차가 더 많은 나들목이 병목이 된다. 휴게소는 나간 차가 그대로 돌아온다.
     교통 난수(this.rng)를 쓰지 않는다 — 자리와 이름이 같으면 크기도 같다. */
  sizeRamps() {
    const N = this.onRamps.length; if (!N) return;
    const rng = new RNG(this.road.seed * 7919 + (this.dir > 0 ? 3 : 5));
    for (let i = 0; i < N; i++) {
      const on = this.onRamps[i], off = this.offRamps[i];
      if (this.icLocal[i].rest) { on.size = off.size = 0.5; continue; }
      const w = on.jct ? 1.3 : rng.range(0.7, 1.3), tilt = rng.range(0.75, 1.3);
      on.size = w * tilt; off.size = w / tilt;
    }
    for (const list of [this.onRamps, this.offRamps]) {
      const g = list.filter((r, i) => !this.icLocal[i].rest), m = g.reduce((a, r) => a + r.size, 0) / (g.length || 1);
      for (const r of g) r.size /= m;
    }
  }

  /* ---------- 도로 상태 조회 (진행 방향 기준) ---------- */
  /* 매 스텝 수만 번 불리는 경로이므로, 차량과 무관한 도로 측 값은 진행방향
     기준 배열로 미리 펴 두고 인덱스 한 번으로 읽는다. */
  precompute() {
    const R = this.road, n = R.n, ds = R.ds;
    this.ds = ds; this.nS = n;
    this.capA = new Float32Array(n);    // 곡선부 한계속도 (m/s)
    this.multA = new Float32Array(n);   // 터널·기상에 의한 희망속도 배율
    this.hfA = new Float32Array(n);     // 차두시간 배율
    this.gradeA = new Float32Array(n);  // 진행방향 종단경사
    this.structA = new Uint8Array(n);
    this.auxA = new Int16Array(n);
    const rain = this.cfg.weather === 'rain';
    for (let j = 0; j < n; j++) {
      const i = this.dir > 0 ? j : (n - 1 - j);
      const st = R.struct[i];
      this.capA[j] = R.vCurve[i];
      this.multA[j] = (st === 2 ? 0.93 : 1) * (rain ? 0.90 : 1);
      this.hfA[j] = (st === 2 ? 1.12 : 1) * (rain ? 1.15 : 1);
      this.gradeA[j] = R.grade[i] * this.dir;
      this.structA[j] = st;
      this.auxA[j] = -1;
    }
    for (let a = 0; a < this.aux.length; a++) {
      const j0 = clamp(Math.round(this.aux[a].s0 / ds), 0, n - 1);
      const j1 = clamp(Math.round(this.aux[a].s1 / ds), 0, n - 1);
      for (let j = j0; j <= j1; j++) this.auxA[j] = a;
    }
  }
  /** 기상 조건이 바뀌면 배율 배열을 다시 만든다 */
  rebuildCaps() { this.precompute(); }

  jOf(s) { const j = (s / this.road.ds + 0.5) | 0; return j < 0 ? 0 : j >= this.road.n ? this.road.n - 1 : j; }
  roadS(s) { return this.dir > 0 ? s : this.L - s; }
  geo(s) { return this.road.at(this.roadS(s)); }
  gradeAt(s) {
    if (!this.gradeA) return this.road.grade[this.road.idxOf(this.roadS(s))] * this.dir;  // precompute 이전
    return this.gradeA[this.jOf(s)];
  }
  /** 사고로 인한 감속 배율 (구경 지체) */
  incidentMult(s) {
    let m = 1;
    for (let i = 0; i < this.incidents.length; i++) {
      const d = s - this.incidents[i].s;
      if (d > -450 && d < 160) m *= this.incidents[i].lane < 0 ? 0.88 : 0.72;
    }
    return m;
  }
  /** 위치별 유효 희망속도 상한 (m/s) */
  limitAt(s, veh) {
    const j = this.jOf(s);
    let lim = veh.v0own < veh.v0lim ? veh.v0own : veh.v0lim;
    if (this.capA[j] < lim) lim = this.capA[j];
    lim *= this.multA[j];
    if (this.camA) { const c = this.camCap(s, veh, j); if (c < lim) lim = c; }
    return this.incidents.length ? lim * this.incidentMult(s) : lim;
  }
  /* ---------- 과속단속카메라 앞에서만 줄이는 운전 ----------
     제한속도를 넘겨 달리던 차가 카메라 앞에서 제한속도 안으로 줄였다가 지나면 도로 밟는다.
     ★ 희망속도만 낮추지 말 것 — IDM 은 희망속도를 조금 넘은 차를 거의 줄이지 않아 카메라를 108 km/h 로 지났다. accelFor 가 이 선을 따라 제동까지 건다 */
  setCams(L) {
    const n = this.road.n, A = this.camA = new Float32Array(n).fill(1e9), ds = this.road.ds;
    for (const c of L) for (let j = Math.max(0, Math.ceil((c - CAM.far) / ds)), e = Math.min(n - 1, Math.floor((c + CAM.past) / ds)); j <= e; j++) A[j] = c;
  }
  /** 카메라를 보고 지킬 속도 (m/s) — 차마다 줄이기 시작하는 자리와 맞추는 속도가 다르다 */
  camCap(s, v, j) {
    const c = this.camA[j === undefined ? this.jOf(s) : j]; if (c > 1e8) return 1e9; const d = c - s - CAM.near, t = this.cfg.limit * KMH * (0.99 - 0.07 * (v.id * 0.618 % 1));
    return d <= 0 ? t : Math.sqrt(t * t + 2 * CAM.brake(v) * d);
  }
  /** 차두시간 보정 (터널·강우 시 커진다) */
  headwayFactor(s) { return this.hfA[this.jOf(s)]; }

  /* ---------- 차로 기하 ---------- */
  /* 횡거 u 는 '차도 안쪽(중앙분리대 쪽) 가장자리'에서 잰다.
     중심선 기준이 아니다 — 터널의 쌍굴 이격 때문에 두 차도 사이 간격이
     구간마다 달라지므로, 중심선 기준으로 두면 차량 위치가 어긋난다. */
  laneU(i) { return RoadStd.shL + RoadStd.laneW * (i + 0.5); }
  /** 차도 안쪽 가장자리의 중심선 기준 위치 (부호 포함) */
  medAt(s) { return this.road.medHalfAt(this.roadS(s)); }
  /** 차도 국소 횡거 -> 중심선 기준 횡거 */
  toRoadU(s, u) { return this.dir > 0 ? this.medAt(s) + u : -(this.medAt(s) + u); }
  /** 중차량이 들어갈 수 있는 가장 왼쪽 차로 (지정차로제) */
  heavyMinLane() {
    if (!this.cfg.laneRule) return 0;
    return this.nLane >= 4 ? 2 : this.nLane >= 3 ? 1 : 0;
  }
  laneAllowed(veh, i, s) {
    if (i < 0) return false;
    const nl = this.nLaneAt(s);
    if (i >= nl) return false;
    if (i === this.nLane) {                       // 부가차로
      const a = this.auxAt(s); if (!a) return false;
      // 가속차로는 램프 진입차 전용, 감속차로는 유출차 전용, 오르막차로만 저속차에 열려 있다.
      // 이 구분이 없으면 본선 차량이 부가차로를 주행차로로 써 버려 종점마다 병목이 생긴다.
      /* 오르막차로는 저속 중차량용이다. 예전처럼 '79 km/h 미만이면 누구나'로 두면
         정체가 오는 순간 우측 우선에 끌려 승용차까지 모두 내려왔다가 종점에서 다시
         지퍼 합류해, 스스로 3 km 넘는 고정 정체를 만들었다. */
      if (a.type === 'climb') {
        if (!veh.p.heavy) return false;
        if (veh.lane === i) return true;
        /* ★ 본선이 이미 기고 있으면 내려가지 않는다 — 비켜 줄 까닭이 없는데 내려갔다가, 끝에서 거의 선 채
           오르막에서 다시 끼어들어 본선 통과량이 차로당 1,100 대로 떨어졌다. 끝이 가까워도 마찬가지 */
        if (a.s1 - s < 350) return false;
        const arr = this.lanes[this.nLane - 1], l = arr[this.seek(arr, s)];
        return !l || l.s - s > 120 || l.v > 55 * KMH;
      }
      if (a.type === 'accel') return false;
      return isFinite(veh.exitS) && veh.exitS <= a.s1 + 60;
    }
    if (veh.p.heavy && i < this.heavyMinLane() && !veh.ruleBreaker) return false;
    return true;
  }

  /* ---------- 이웃 탐색 ---------- */
  /** 차로 배열에서 s 보다 앞(큰 s)의 첫 차량 인덱스 */
  seek(arr, s) {
    let lo = 0, hi = arr.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m].s <= s) lo = m + 1; else hi = m; }
    return lo;
  }

  /* =========================== 스텝 =========================== */
  step(dt, player) {
    this.time += dt;
    if (this.limNow !== this.cfg.limit) this.applyLimit();
    this.updateFeaturePhantomJams();
    // 고정된 전체 구간을 계산한다. 플레이어가 멀어져도 차량과 정체파는 계속 남는다.
    if (this.filledTo == null) this.filledTo = this.L;
    if (this.L > this.filledTo + 60) {
      this.fillRange(this.filledTo, this.L, Math.max(600, this.nLane * 300));
      this.filledTo = this.L;
    }
    const dSteps = Math.round(this.cfg.reactionTime / DT);

    // 1) 배열 정렬 및 인덱스 갱신
    for (let li = 0; li < this.lanes.length; li++) {
      const arr = this.lanes[li];
      insertionSortByS(arr);
      for (let j = 0; j < arr.length; j++) arr[j].idx = j;
    }
    // 2) 협조 양보 표시 — 강제 합류 중인 차 뒤에 자리를 내주게 한다
    this.markYields();
    this.markGhosts();
    // 3) 가속도 계산
    for (let li = 0; li < this.lanes.length; li++) {
      const arr = this.lanes[li];
      for (let j = 0; j < arr.length; j++) {
        const v = arr[j];
        if (v.obstacle) continue;
        if (v.isPlayer && !player.auto) continue;
        if (v.wreck) { v.a = -7; continue; }
        v.a = this.accelFor(v, arr[j + 1], dSteps, arr[j + 2]);
      }
    }
    // 4) 차로 변경 판단
    for (let li = 0; li < this.lanes.length; li++) {
      const arr = this.lanes[li];
      for (let j = arr.length - 1; j >= 0; j--) {
        const v = arr[j];
        if (v.obstacle) continue;
        if (v.isPlayer && !player.auto) continue;
        v.decide -= dt;
        if (v.decide > 0 || v.wreck) continue;
        v.decide = 0.30 + this.rng.next() * 0.25;
        this.updateFriction(v);
        this.considerExit(v);
        this.tryLaneChange(v, dSteps);
      }
    }
    // 5) 적분
    for (let li = 0; li < this.lanes.length; li++) {
      const arr = this.lanes[li];
      for (let j = 0; j < arr.length; j++) {
        const v = arr[j];
        if (v.obstacle) continue;
        if (v.isPlayer && !player.auto) { v.pushHist(); continue; }
        this.integrate(v, dt);
      }
    }
    // 6) 유출입·사고·검지
    this.handleRamps(dt);
    this.spawn(dt);
    this.cull();
    if (this.wrecks.length) this.updateWrecks();
    this.updateIncidents(dt);
    if (this.dir > 0) this.sampleDetectors(dt);
  }

  /** 내 차를 어디에 있든(차로 · 램프) 빼낸다 */
  dropPlayer(p) {
    const cut = (a) => { const k = a.indexOf(p); if (k >= 0) a.splice(k, 1); };
    this.lanes.forEach(cut); for (const r of this.onRamps) { cut(r.queue); if (r.guest === p) r.guest = null; } for (const o of this.offRamps) cut(o.out); for (const r of this.onRamps) if (r.lot) r.lot.drop(p); p.pose = null; p.rev = false;
    p.onRamp = p.offRamp = p.stall = null; p.rampEnd = 0; this.playerAt = null;
  }
  /** 받힌 차 — 급히 서서 비상등을 켜고, 다 서면 돌발상황이 된다 (updateWrecks) */
  wreck(v) { if (v.obstacle || v.wreck) return; v.wreck = v.hazard = true; v.blink = 0; v.lcDur = 0; this.wrecks.push(v); }
  updateWrecks() {
    for (let i = this.wrecks.length - 1; i >= 0; i--) {
      const v = this.wrecks[i];
      if (v.v > 0.1 && v.alive && v.lane >= 0) continue;
      this.wrecks.splice(i, 1); v.wreck = false;
      if (!v.alive || v.lane < 0) { v.hazard = false; continue; }      // 멈추기 전에 램프로 빠져나갔다
      v.obstacle = true; v.v = v.a = 0; const w = v.why, t = w ? w.t : this.rng.range(70, 120); v.why = null;
      this.incidents.push({ s: v.s, lane: v.lane, t, total: t, veh: v, cls: v.cls, kind: w ? w.kind : '추돌 사고' });
    }
  }

  /** 제한속도를 바꾸면 이미 달리는 차도 따른다 — 만들 때 값만 쓰면 40 km 노선이 다 물갈이될 때까지 옛 속도였다 */
  applyLimit() {
    this.limNow = this.cfg.limit;
    const set = (v) => { if (v) v.v0lim = this.limNow * KMH * v.comp; };
    for (const a of this.lanes) a.forEach(set);
    for (const r of this.onRamps) r.queue.forEach(set);
    for (const o of this.offRamps) o.out.forEach(set);
    for (const q of this.upstreamVehicles) q.forEach(set);
  }

  /** IDM + 동력한계 + 종단경사 + 강제 감속요인 */
  accelFor(v, lead, dSteps, lead2) {
    const p = v.p;
    const s = v.s;
    let v0 = this.limitAt(s, v);
    const cap = this.camA ? this.camCap(s, v) : 1e9;
    const hf = this.headwayFactor(s);
    /* 끼어든 직후의 차두 완화. 너무 너그러우면 밀집한 우측 차로로 복귀하는 차가
       뒤차를 전혀 흔들지 않아, 실측 정체의 가장 흔한 시작점이 사라진다. */
    const relaxT = 1 - 0.40 * v.relax, relaxS = 1 - 0.35 * v.relax;
    const T = v.Tbase * hf * relaxT * v.mem;
    const s0 = p.s0 * relaxS;
    const aMax = p.a * v.aggr;

    let acc = 1e9, gapNow = Infinity;
    // 선행차 (지각 지연 반영)
    if (lead) {
      gapNow = lead.s - v.s - lead.len;
      let gap, dv;
      if (dSteps > 0 && !lead.obstacle) {
        // 반응시간 만큼 지연된 선행차 상태를 본다 (Human Driver Model).
        gap = lead.pastS(dSteps) - v.pastS(dSteps) - lead.len;
        dv = v.pastV(dSteps) - lead.pastV(dSteps);
        // 다만 실제 간격이 위험할 만큼 좁아졌으면 즉시 현재 값으로 반응한다.
        // (이 보정을 상시 적용하면 늘 더 좁은 쪽을 보게 되어 용량이 과소평가된다)
        const now = lead.s - v.s - lead.len;
        if (now < gap * 0.62 || now < 6) { gap = now; dv = v.v - lead.v; }
      } else { gap = lead.s - v.s - lead.len; dv = v.v - lead.v; }
      acc = Math.min(acc, idmAccel(v.v, v0, gap, dv, aMax, T, s0, v.sqrtAB));
    } else {
      let x = v.v / v0; if (x > 3) x = 3;
      acc = Math.min(acc, aMax * (1 - x * x * x * x));
    }
    /* 다중 선행차 예측 (HDM — Treiber, Kesting & Helbing 2006): 두 대 앞 차의 브레이크등도
       본다. 평형 상태에서는 두 대 앞과의 간격이 넉넉해 아무 영향이 없고, 두 대 앞이
       급제동할 때만 미리 늦춘다. 이게 없으면 정지파 머리에서 0.7 s 지연이 차마다 쌓여
       뒤로 갈수록 제동이 세지다 추돌했다. */
    if (lead && lead2 && !lead.obstacle) {
      const g2 = lead2.s - lead2.len - v.s - lead.len - lead.p.s0;
      if (g2 > 0.5) {
        const a2 = idmAccel(v.v, v0, g2, v.v - lead2.v, aMax, T, s0, v.sqrtAB);
        if (a2 < acc) acc = a2;
      }
    }
    /* 차로 간 마찰 — 상한에 닿을 때만 더 못 빨라지게 한다. 희망속도를 낮추는 식이면 상한 근처에서 가속이 미리 죽어
       정체 머리에서 빠져나가는 양까지 줄었다 */
    if (v.vAdj < 200) {
      const aF = clamp((v.vAdj - v.v) * 0.5, -1.5, 3);
      if (aF < acc) acc = aF;
    }
    // 옆 차로에서 넘어오며 이 차로를 물고 있는 차 — 실제 앞차처럼 대한다
    if (v.ghostStamp === this.stepId && v.ghostLead) {
      const gl = v.ghostLead, gg = gl.s - gl.len - v.s;
      if (gg > -gl.len) {
        const aG = idmAccel(v.v, v0, Math.max(gg, 0.3), v.v - gl.v, aMax, T * 0.8, s0, v.sqrtAB);
        if (aG < acc) acc = aG < -6 ? -6 : aG;
      }
    }
    // 협조 양보 — 합류차를 부드럽게 선행차로 취급한다 (급제동은 하지 않는다)
    if (v.yieldStamp === this.stepId && v.yieldTo) {
      const m = v.yieldTo;
      const gap = m.s - v.s - m.len - 1.0;
      const aY = idmAccel(v.v, v0, gap, v.v - m.v, aMax, T * (0.35 + 0.45 * v.yieldUrg), s0 * 0.5, v.sqrtAB);
      const soft = aY < -2.6 ? -2.6 : aY;
      if (soft < acc) acc = soft;
    }
    /* 합류 동기화: 가속·오르막 차로에서 합류를 기다리는 차는 본선 차로의 앞차를
       느슨한 차두로 함께 따라가 그 뒤 틈에 속도를 맞춘다 (본선보다 빨리 끝까지
       달려가 멈추지 않는다). 나란히 겹친 차는 건너뛰고 꽁무니가 앞에 있는 차를 본다. */
    if (v.lane === this.nLane && !v.isPlayer) {
      const ax = this.auxAt(s);
      if (ax && ax.type !== 'decel' && !this.isExiting(v, ax)) {
        const tarr = this.lanes[this.nLane - 1];
        let k = this.seek(tarr, s);
        while (k < tarr.length && tarr[k].s - tarr[k].len < s + 1) k++;
        const tl = tarr[k];
        if (tl && !tl.obstacle) {
          const urg = clamp(1 - (ax.s1 - s) / 620, 0, 1);
          const aS = idmAccel(v.v, v0, tl.s - tl.len - s, v.v - tl.v, aMax, T * (0.6 - 0.3 * urg), s0 * 0.6, v.sqrtAB);
          const soft = aS < -3 ? -3 : aS;
          if (soft < acc) acc = soft;
        }
      }
    }
    /* 나갈 차도 옮겨 갈 차로의 앞차에 속도를 맞춰 그 뒤 틈으로 들어간다. ★ 제 속도로 줄 옆을 지나치기만 하면
       '앞이 좁다 · 뒤가 좁다'를 되풀이하다 출구를 놓쳤다 */
    if (v.lane < this.nLane - 1 && v.exitS - s < 3000 && !v.isPlayer) {
      const urg = this.exitUrg(v);
      if (urg > 0.1) {
        const tarr = this.lanes[v.lane + 1];
        let k = this.seek(tarr, s);
        while (k < tarr.length && tarr[k].s - tarr[k].len < s + 1) k++;
        const tl = tarr[k];
        if (tl && !tl.obstacle) {
          const aS = idmAccel(v.v, v0, tl.s - tl.len - s, v.v - tl.v, aMax, T * (0.6 - 0.3 * urg), s0 * 0.6, v.sqrtAB), lim = -0.8 - 1.7 * urg;
          if (Math.max(aS, lim) < acc) acc = Math.max(aS, lim);
        }
      }
    }
    // 부가차로 종점 / 램프 종점 / 사고 차단 — 가상의 정지 장애물
    const stopAt = this.hardStopAhead(v);
    if (stopAt !== null) {
      const gap = stopAt - v.s;
      acc = Math.min(acc, idmAccel(v.v, v0, gap, v.v, aMax, T, s0, v.sqrtAB));
    }
    // 동력·저항 한계 — 종단경사는 여기(구동력 여유)에 들어간다.
    // IDM 이 낸 요구가속에서 g·i 를 그냥 빼면 승용차마저 오르막에서 감속해 버린다.
    // 실제로는 여유 출력이 있는 차는 경사에서도 희망속도를 유지하고,
    // 출력이 모자란 중차량만 등판 평형속도까지 떨어진다(이동 병목).
    const grade = this.gradeAt(s);
    const aFree = p.powEff / (v.v > 4 ? v.v : 4) - p.CrG - p.dragK * v.v * v.v - GRAV * grade;
    if (acc > aFree) acc = aFree;
    // 구조물·합류부 접근에서 확률적으로 시작된 짧은 선행차 감속.
    // 속도를 순간 변경하지 않고 완만한 감속 목표를 주어 추종 차량이 파동을 키운다.
    if (v.phantomUntil > this.time && v.v > v.phantomTargetV) {
      const aPhantom = clamp((v.phantomTargetV - v.v) * 0.85, -2.2, -0.25);
      if (aPhantom < acc) acc = aPhantom;
    }
    // 유색잡음 (Ornstein-Uhlenbeck)
    const tauN = 6;
    v.eta += (-v.eta / tauN) * DT + p.aNoise * this.cfg.noise * NOISE_K * this.rng.normalFast();
    v.eta = clamp(v.eta, -0.8, 0.8);
    // 바짝 붙은 상태에서는 잡음이 가속 쪽으로 밀지 못하게 한다 (추종 중 추돌 방지)
    acc += (v.eta > 0 && gapNow < 2 * s0) ? 0 : v.eta;
    if (v.v > cap - 0.3) { const a = Math.max(-3.5, (this.camA[this.jOf(s)] - s > CAM.near ? -CAM.brake(v) : 0) - 1.2 * (v.v - cap)); if (a < acc) acc = a; }
    return clamp(acc, -9.5, 4.0);
  }

  /** 원래 차로를 아직 물고 있는 차를 그 차로 뒤차의 앞차로 걸어 둔다 (선을 문 차를 뚫고 지나가지 않게) */
  markGhosts() {
    const G = this.ghosts;
    for (let i = G.length - 1; i >= 0; i--) {
      const g = G[i], v = g.v;
      if (!v.alive || v.lcDur <= 0 || v.lcT > 0.6 * v.lcDur || v.lane === g.lane) { G[i] = G[G.length - 1]; G.pop(); continue; }
      const arr = this.lanes[g.lane];
      if (!arr) continue;
      const f = arr[this.seek(arr, v.s - 0.01) - 1];
      if (!f || f.obstacle) continue;
      if (f.ghostStamp === this.stepId && f.ghostLead && f.ghostLead.s < v.s) continue;   // 더 가까운 쪽을 남긴다
      f.ghostLead = v; f.ghostStamp = this.stepId;
    }
  }

  /** 이 차로 앞 400 m 안이 사고로 막혔는가 — 선 줄 옆을 지나는 차는 더 빨리 지나간다 (한 차로가 막힌 3차로의 남는 용량은 약 절반, HCM) */
  blockedAhead(lane, s) { for (const c of this.incidents) if (c.lane === lane && c.s > s - 20 && c.s - s < 400) return true; return false; }

  flowV(l1, l2) { return Math.max(l1.v, l2.v); }
  /** 다른 주행차로의 앞 흐름에 맞춘 속도 상한 — 차로 간 마찰 (부가차로는 보지 않는다).
      ★ 바로 옆 차로만 보면 안 된다 — 한 차로 건널 때마다 허용 차이가 쌓여, 4 · 5 차로에서는 끝차로가 40 km/h 로
      막혀도 1차로가 75~84 로 달렸다. 도로 폭 전체를 보고, 먼 차로일수록 조금만 더 봐준다. */
  updateFriction(v) {
    let m = Infinity;
    if (v.lane < this.nLane) {
      const ax = this.auxAt(v.s), head = ax && ax.type !== 'decel' && ax.s1 - v.s < ACCEL_LEN ? FRICTION.head : 0;      // 합류 구간 = 정체 머리
      for (let tl = 0; tl < this.nLane; tl++) {
        if (tl === v.lane) continue;
        // 앞쪽 두 대의 평균 — 한 대만 보면 정체 머리에서 막 출발한 화물차 하나가 옆 차로까지 붙잡는다
        const arr = this.lanes[tl], k = this.seek(arr, v.s), l1 = arr[k], l2 = arr[k + 1], d = Math.abs(tl - v.lane);
        if (!l1 || l1.obstacle || l1.s - v.s >= FRICTION.look) continue;
        const pack = l2 && !l2.obstacle && l2.s - v.s < FRICTION.look * 1.6;
        // 홀로 느린 차(오르막 화물차)는 흐름이 아니다 — 바로 옆 차로만 조심하고 크게 앞질러 간다
        if (!pack && d > 1) continue;
        const cap = (pack ? frictionCap(this.flowV(l1, l2), d) : l1.v + FRICTION.dvFree) + (this.blockedAhead(tl, v.s) ? FRICTION.block : head);
        if (cap < m) m = cap;
      }
    }
    v.vAdj = m;
  }

  /* ---------- 협조 양보 ----------
     MOBIL 만으로는 강제 합류가 성립하지 않는다. 본선 차량이 아무도 자리를
     내주지 않으면 가속차로 종점에서 합류차가 그대로 서 버리기 때문이다.
     실제 교통에서 관측되는 양보 거동(courtesy yielding)을 넣어 준다. */
  markYields() {
    this.stepId++;
    const auxArr = this.lanes[this.nLane];
    for (let i = 0; i < auxArr.length; i++) {
      const v = auxArr[i];
      if (v.obstacle) continue;
      const a = this.auxAt(v.s);
      if (this.isExiting(v, a)) continue;      // 빠져나가는 차는 자리를 청하지 않는다
      const end = a ? a.s1 : v.s;
      const merge = !!a && a.type !== 'decel';   // 가속·오르막 차로 끝은 모두 합류점
      const urg = clamp(1 - (end - v.s) / (merge ? 620 : 260), 0, 1);
      if (urg < (merge ? 0.12 : 0.20)) continue;
      // 램프 차량에게는 본선 뒤차가 실제로 간격을 열어 주도록 합류 우선권을 준다.
      this.requestYield(v, this.nLane - 1, urg, merge && urg > 0.20);
    }
    // 나갈 차 — 한 차로 옆으로 옮길 틈을 뒤차가 열어 준다
    for (const o of this.offRamps) for (let l = 0; l < this.nLane - 1; l++) {
      const arr = this.lanes[l];
      for (let i = this.seek(arr, o.s - 2200), e = this.seek(arr, o.s - 60); i < e; i++) {
        const v = arr[i]; if (v.exitS !== o.s || v.obstacle) continue;
        const urg = this.exitUrg(v);
        if (urg > 0.35) this.requestYield(v, l + 1, urg, urg > 0.7);
      }
    }
    for (let n = 0; n < this.incidents.length; n++) {
      const inc = this.incidents[n];
      if (inc.lane < 0) continue;
      const arr = this.lanes[inc.lane];
      /* ★ 옆 차로의 양보는 사고차 바로 뒤에서 한참 기다린 한 대에게만. 줄 선 차마다 자리를 내주게 하면 옆 차로가 막힌 줄과
         같은 속도로 기어, 남은 두 차로가 2,100~2,400 대/시밖에 못 보냈다(관측 약 2,900 — 3차로 용량의 절반) */
      const v = arr[this.seek(arr, inc.s - 0.01) - 1];
      if (v && !v.obstacle && inc.s - v.s < 60 && v.stuck > PASS.yield) this.requestYield(v, this.awayLane(v), 0.9, true);
    }
  }
  requestYield(v, tl, urg, priority) {
    if (tl < 0 || tl >= this.lanes.length) return;
    const arr = this.lanes[tl];
    /* ★ 양보는 합류차 꽁무니보다 완전히 뒤에 있는 차가 한다. 이미 나란히 선 차에게
       '뒤로 물러서라'고 하면 그 자리에서 서 버리고, 합류차는 옆이 막혀 못 들어가
       둘 다 영원히 멈췄다(오르막차로 끝 교착 — 3차로가 통째로 막혔다). */
    let k = this.seek(arr, v.s);
    while (k > 0 && arr[k - 1].s > v.s - v.len - 1.5) k--;
    const foll = arr[k - 1];
    if (!foll || foll.obstacle || (!foll.courteous && !priority)) return;
    if (v.s - foll.s > 75) return;
    if (foll.yieldStamp === this.stepId && foll.yieldUrg >= urg) return;
    foll.yieldStamp = this.stepId; foll.yieldTo = v; foll.yieldUrg = urg;
  }

  /** 이 부가차로가 이 차에게 '출구'인가 (감속차로를 타고 인터체인지로 빠지는 중) */
  isExiting(v, a) {
    return !!a && isFinite(v.exitS) && v.exitS >= a.s1 - 5 && v.exitS <= a.s1 + 60;
  }

  /** 앞에서 반드시 멈춰야 하는 지점 (없으면 null) */
  hardStopAhead(v) {
    if (v.lane !== this.nLane) return null;
    const a = this.auxAt(v.s);
    // 감속차로를 타고 빠져나가는 차에게 종점은 출구다. 여기서 세우면
    // 정작 빠져야 할 차가 노즈 앞에서 급제동하고 본선으로 되돌아간다.
    if (this.isExiting(v, a)) return null;
    return a ? a.s1 - 6 : v.s + 2;                     // 종점 / 이미 벗어난 비정상 상태
  }

  integrate(v, dt) {
    const vNew = v.v + v.a * dt;
    if (vNew < 0) { v.s += Math.max(0, -0.5 * v.v * v.v / v.a); v.v = 0; }
    else { v.s += (v.v + 0.5 * v.a * dt) * dt; v.v = vNew; }
    v.brake = v.a < -0.6 ? 1 : 0;
    if (v.v < 1.5) v.stuck += dt; else v.stuck = 0;
    v.relax = Math.max(0, v.relax - dt / v.relaxTau);
    {
      const x = 1 - v.v / MEM.vRef;
      const gain = this.cfg.jamMemory != null ? this.cfg.jamMemory : MEM.gain;
      const target = 1 + gain * (x > 0 ? (x < 1 ? x : 1) : 0);
      v.mem += (target - v.mem) * dt / (target > v.mem ? MEM.tauUp : MEM.tauDown);
    }
    v.lcCool = Math.max(0, v.lcCool - dt);
    // 횡방향 — 차로 중심으로 부드럽게 이동
    const uPrev = v.u;
    if (v.lcDur > 0) {
      // 차로 변경 — 정해진 시간 동안 S 자로 옮겨 간다 (처음과 끝은 천천히, 가운데서 선을 문다)
      v.lcT += dt;
      const x = v.lcT >= v.lcDur ? 1 : v.lcT / v.lcDur;
      v.u = v.lcFrom + (v.uT - v.lcFrom) * x * x * (3 - 2 * x);
      if (x >= 1) v.lcDur = 0;
    } else {
      v.u += (v.uT - v.u) * U_LERP;      // 차로 중심으로 지수 접근 (tau = 0.62 s) — 램프·작은 보정
    }
    v.yawRel += clamp(((v.v > 1 ? clamp(Math.atan2((v.u - uPrev) / dt, v.v), -0.35, 0.35) : v.yawRel) - v.yawRel) * 0.3, -0.03, 0.03);      // 서 있다 움직이는 순간 몸이 홱 돌지 않게
    // 지시 시간은 지시등이 실제로 켜져 있을 때만 흐른다 — 틈을 기다리며 꺼 둔 동안은 멈춰 있다
    if (v.pendingLane >= 0 && v.blink) v.signalT = Math.max(0, v.signalT - dt);
    if (v.pendingLane < 0 && Math.abs(v.u - v.uT) < 0.06) v.blink = 0;
    v.pushHist();
  }

  /* ---------- MOBIL ---------- */
  tryLaneChange(v, dSteps) {
    // 부가차로 종점에서 오래 갇힌 차는 물리적 여유만 있으면 밀고 들어간다.
    // 실제로도 이런 차 때문에 본선이 한 번 출렁이며 용량 저하(capacity drop)가 일어난다.
    if (v.stuck > 12 && v.lane === this.nLane && !this.isExiting(v, this.auxAt(v.s))) {
      const tl = this.nLane - 1, arr = this.lanes[tl];
      const k = this.seek(arr, v.s);
      const lead = arr[k] || null, foll = arr[k - 1] || null;
      if ((!lead || lead.s - v.s - lead.len > 1.5) && (!foll || v.s - foll.s - v.len > 1.5)) {
        this.doLaneChange(v, tl, 1); v.stuck = 0; return;
      }
    }
    if (v.lcCool > 0) return;
    const cur = v.lane;
    const nl = this.nLaneAt(v.s);
    const opts = [];
    if (cur - 1 >= 0 && this.laneAllowed(v, cur - 1, v.s)) opts.push(cur - 1);
    if (cur + 1 < this.lanes.length && this.laneAllowed(v, cur + 1, v.s)) opts.push(cur + 1);
    if (!opts.length) return;

    const mand = this.mandatory(v);        // {dir:-1|0|1, urg:0..1}
    // 터널 안은 앞지르기 금지 장소다(도로교통법 제22조 3항) — 합류 · 유출 · 사고처럼 꼭 해야 하는 변경만 한다
    if (this.structA[this.jOf(v.s)] === 2 && !mand.dir) { v.pendingLane = -1; v.signalT = 0; if (!v.lcDur) v.blink = 0; return; }
    let bestGain = -Infinity, bestLane = -1;

    const arrCur = this.lanes[cur];
    const leadCur = arrCur[v.idx + 1] || null;
    const aCur = this.mobilAccel(v, leadCur, v.s, v.v);
    const followCur = arrCur[v.idx - 1] || null;
    const aOldF = followCur && !followCur.obstacle ? this.mobilAccel(followCur, v, followCur.s, followCur.v) : 0;
    const aOldFn = followCur && !followCur.obstacle ? this.mobilAccel(followCur, leadCur, followCur.s, followCur.v) : 0;

    for (const tl of opts) {
      const arr = this.lanes[tl];
      const k = this.seek(arr, v.s);
      const lead = arr[k] || null, foll = arr[k - 1] || null;
      const dirLC = tl > cur ? 1 : -1;
      const urg = (mand.dir === dirLC) ? mand.urg : 0;
      const mergeAux = cur === this.nLane ? this.auxAt(v.s) : null;
      const mergeLane = !!mergeAux && mergeAux.type !== 'decel' && mand.dir === dirLC;
      const followerYielding = !!foll && foll.yieldStamp === this.stepId && foll.yieldTo === v;
      const forcedMerge = mergeLane && urg >= MERGE.force && (!foll || followerYielding);
      // 보통 차로변경은 간격을 지킨다. 합류차에 뒤차가 양보한 경우에는
      // 속도에 맞는 최소 여유만 확인하고, 정체된 가속차로 끝에서 막히지 않게 한다.
      // 일반 차로변경도 범퍼 사이 1.5 m + 속도 비례 여유는 둔다 (0.6 m 이면 정체 꼬리에서
      // 기어가던 뒤차가 반응 지연 동안 끼어든 차에 닿았다)
      const minFront = forcedMerge ? Math.max(2, v.v * 0.35) : Math.max(1.5, v.v * 0.3);
      const minBack = forcedMerge ? Math.max(2, foll ? foll.v * 0.25 : 0) : Math.max(1.5, foll ? foll.v * 0.45 : 0);
      if (lead && lead.s - v.s - lead.len < minFront) continue;
      if (foll && v.s - foll.s - v.len < minBack) continue;
      if (this.ghostIn(tl, v, minFront, minBack)) continue;

      const aNew = this.mobilAccel(v, lead, v.s, v.v);
      const aNewF = foll && !foll.obstacle ? this.mobilAccel(foll, lead, foll.s, foll.v) : 0;
      const aNewFn = foll && !foll.obstacle ? this.mobilAccel(foll, v, foll.s, foll.v) : 0;

      const bSafe = lerp(MOBIL.bSafe, 9.5, urg) * (foll && foll.p.heavy ? 0.8 : 1);
      const squeeze = v.stuck > PASS.squeeze && mand.dir === dirLC && cur < this.nLane && foll && foll.v * foll.v / (2 * Math.max(0.5, v.s - foll.s - v.len - 1)) < PASS.brake;
      if (foll && !foll.obstacle && aNewFn < -bSafe && !followerYielding && !squeeze) continue;
      /* ★ 뒤의 사고차는 몸이 닿을 만큼 가까울 때만 막는다 — 거리를 안 보면 몇 km 뒤 사고차 때문에 아무도 그 차로로 못 들어가
         하류가 끝까지 비고, 하류 옆 차로에 사고가 또 나면 빈 차로를 옆에 두고 줄이 통째로 멈췄다 */
      if (foll && foll.obstacle && v.s - v.len - foll.s < 3) continue;
      if (lead && lead.obstacle && lead.s - v.s < 120) continue;   // 사고 차로로는 안 들어간다

      // 우측주행 원칙: 오른쪽으로 가면 유인, 왼쪽으로 가면 저항
      // 지정차로제가 켜져 있으면 오른쪽 차로를 확실히 우선한다.
      // 왼쪽 이동은 현재 차로의 느린 선행차를 추월할 만큼 이득이 있을 때 선택된다.
      /* 도로교통법 시행규칙 별표 9: 고속도로 1차로는 추월차로지만 '통행량 증가 등으로
         부득이하게 80 km/h 미만으로 통행할 수밖에 없는 경우'는 예외다. 그래서 80 km/h
         이상에서는 우측 우선을 그대로 지키고, 그 아래로 느려지면 풀어 60 km/h 이하에서는
         혼잡한 모든 차로를 고르게 쓴다. 이게 없으면 정체가 와도 1차로가 비어 있었다. */
      const kr = MOBIL.keepRight * clamp((v.v - 60 * KMH) / (20 * KMH), 0, 1);
      let bias = this.cfg.laneRule ? (dirLC > 0 ? -kr : kr) : 0;
      if (v.p.heavy && this.cfg.laneRule) bias += dirLC > 0 ? -0.25 : 0.45;
      // 강제 차로변경 압력
      if (mand.dir === dirLC) bias -= 7.0 * urg;
      else if (mand.dir === -dirLC) bias += 5.0 * mand.urg;

      const p = v.p.politeness;
      const gain = (aNew - aCur) + p * ((aNewFn - aNewF) + (aOldFn - aOldF)) - bias;
      const thr = MOBIL.dAth / v.aggr;
      // 나갈 차는 자리만 맞으면 들어간다 — 옮긴 뒤 앞차가 가까워 손해라는 셈에 막혀 나란히 달리다 출구를 지나쳤다
      const forcedExit = isFinite(v.exitS) && cur < this.nLane && urg >= EXIT.force;
      const acceptedGain = forcedMerge || forcedExit ? Math.max(gain, thr + 0.01) : gain;
      if (acceptedGain > thr && acceptedGain > bestGain) { bestGain = acceptedGain; bestLane = tl; }
    }
    /* ★ 해야 하는 차로변경(합류·유출)은 틈이 잠깐 사라져도 지시등을 끄지 않는다.
       틈이 깨질 때마다 지시등과 대기시간을 처음부터 다시 세면, 틈이 흘러가는 밀집
       차로에서는 끝내 못 들어가 가속차로 끝에 멈춰 섰다가 정지 상태로 밀고 들어갔다.
       그 급제동이 합류부에 큰 정체를 고정해 다른 곳의 정체를 모두 가렸다. */
    const mandLane = mand.dir !== 0 && mand.urg > 0.1 && opts.includes(cur + mand.dir) ? cur + mand.dir : -1;
    if (v.pendingLane >= 0 && v.pendingLane !== bestLane && v.pendingLane !== mandLane) {
      v.pendingLane = -1; v.signalT = 0; v.blink = 0;
    }
    if (bestLane < 0) {
      if (mandLane >= 0 && v.pendingLane < 0) {
        v.pendingLane = mandLane;
        v.signalT = 0.85 + this.rng.next() * 0.35;
      }
      /* 들어갈 틈이 없어 기다리는 동안은 지시등을 끈다 — 틈이 생겨 실제로 옮겨 갈 때 켠다.
         그래야 지시등이 '지금 들어간다'는 뜻으로 읽힌다. 다만 합류 끝이 가까워 절박하면
         (urg ≥ 0.7) 실제 운전자처럼 켜 두고 뒤차의 양보를 구한다. */
      if (v.pendingLane >= 0) v.blink = mand.urg >= 0.7 ? (v.pendingLane > cur ? 1 : -1) : 0;
      return;
    }
    if (v.pendingLane !== bestLane) {
      // 방향지시등을 먼저 켜고 안전한 틈이 유지되는지 다음 판단에서 다시 확인한다.
      v.pendingLane = bestLane;
      v.signalT = 0.85 + this.rng.next() * 0.35;
      v.blink = bestLane > cur ? 1 : -1;
      return;
    }
    v.blink = bestLane > cur ? 1 : -1;      // 기다리다 틈이 생겼다 — 이제 지시등을 켠다
    if (v.signalT <= 0) this.doLaneChange(v, bestLane, mand.dir === (bestLane > cur ? 1 : -1) ? mand.urg : 0);
  }

  /** 그 차로를 떠나는 중이지만 아직 몸이 걸쳐 있는 차가 들어갈 자리에 있는가.
      ★ 차로 배열에서는 이미 빠졌으므로 따로 봐야 한다 — 안 보면 가운데 차로에서 나란히 겹치며 급제동했고,
      양옆에서 들어오는 차로가 많은 5 차로에서 급제동이 3 차로의 네 배였다. */
  ghostIn(lane, v, front, back) {
    for (const g of this.ghosts) {
      const x = g.v;
      if (g.lane === lane && x !== v && x.alive && x.lcDur > 0 && x.lcT < 0.6 * x.lcDur && x.s > v.s - v.len - back && x.s - x.len < v.s + front) return true;
    }
    return false;
  }

  /** MOBIL 내부용 간이 IDM (잡음·동력한계 제외) */
  mobilAccel(v, lead, s, vel) {
    const p = v.p;
    const v0 = this.limitAt(s, v);
    const T = v.Tbase * this.headwayFactor(s);
    if (!lead) { let x = clamp(vel / v0, 0, 3); return p.a * v.aggr * (1 - x * x * x * x); }
    const gap = lead.s - s - lead.len;
    return idmAccel(vel, v0, gap, vel - lead.v, p.a * v.aggr, T, p.s0, v.sqrtAB);
  }

  /* 막힌 차로에서 비켜 갈 차로. ★ 그 차가 실제로 갈 수 있는 쪽이어야 한다 — 늘 왼쪽으로 정하면 1차로에 못 들어가는
     화물차가 사고차 뒤에 서고, 1차로 차들은 그 화물차에 양보하느라 서서 아무도 못 움직였다. 양쪽이 다 되면 나눠 간다. */
  awayLane(v) {
    const min = v.p.heavy && !v.ruleBreaker ? this.heavyMinLane() : 0, l = v.lane - 1 >= min, r = v.lane + 1 < this.nLane;
    return l && (!r || v.id & 1) ? v.lane - 1 : r ? v.lane + 1 : Math.max(0, v.lane - 1);
  }
  /** 나갈 차가 끝차로로 옮겨야 하는 절박도 — 남은 차로 수로 나눈 거리로 잰다 (차로가 많을수록 일찍 서두른다) */
  exitUrg(v) {
    const n = this.nLane - 1 - v.lane;
    return n > 0 ? clamp(1 - ((v.exitS - v.s - 260) / n - EXIT.near) / EXIT.span, 0, 1) : 0;
  }
  /** 강제 차로변경 필요성 — 방향과 절박도 */
  mandatory(v) {
    let dir = 0, urg = 0;
    // (a) 부가차로 종점 — 단, 출구로 빠지는 차는 그대로 두어야 한다
    if (v.lane === this.nLane) {
      const a = this.auxAt(v.s);
      if (this.isExiting(v, a)) return { dir: 0, urg: 0 };
      const end = a ? a.s1 : v.s;
      const merge = !!a && a.type !== 'decel';   // 가속·오르막 차로 끝은 모두 합류점
      urg = clamp(1 - (end - v.s) / (merge ? 620 : 260), 0, 1);
      return { dir: -1, urg: Math.max(urg, 0.15) };
    }
    // (b) 전방 차단 사고 — 나갈 차라도 막힌 차로부터 비킨다
    for (const inc of this.incidents) {
      if (inc.lane !== v.lane) continue;
      const d = inc.s - v.s;
      if (d > 0 && d < 700) {
        return { dir: this.awayLane(v) - v.lane, urg: clamp(1 - d / 500, 0, 1) };
      }
    }
    // (c) 유출 예정
    if (isFinite(v.exitS)) {
      const d = v.exitS - v.s;
      if (d > -30) {
        if (v.lane < this.nLane - 1) return { dir: 1, urg: this.exitUrg(v) };
        const aux = this.auxAt(v.s);
        /* ★ 끝차로에 닿았으면 거기서 기다린다. 아무 뜻도 없는 차로 두면 앞 화물차를 추월하러 왼쪽으로 다시 나갔다가
           출구를 지나쳤다(나가려던 차의 44 %) */
        return { dir: 1, urg: aux && aux.type !== 'climb' && d < 320 ? clamp(1.2 - d / 400, 0.4, 1) : 0.35 };
      }
    }
    // (d) 지정차로제 위반 상태의 중차량
    if (v.p.heavy && this.cfg.laneRule && v.lane < this.heavyMinLane() && !v.ruleBreaker) {
      return { dir: 1, urg: 0.5 };
    }
    return { dir, urg };
  }

  /* ★ 차로 변경은 순간이동이 아니다. 실측 평균 약 4.6 s (Toledo & Zohar 2007, TRR 1999)라
     차마다 2.8~7 s 에 걸쳐 S 자로 옮기고(중차량은 길게, 급한 합류는 짧게), 앞쪽 60 % 동안은
     원래 차로를 물고 있는 차로 남겨 그 차로의 뒤차도 이 차를 앞차로 본다(markGhosts).
     예전에는 0.62 s 시정수로 바로 붙어 다른 차들이 '휙' 옮겨 다녔다. */
  doLaneChange(v, tl, urg) {
    const fromLane = v.lane;
    let dur = clamp(this.rng.normal(4.6, 0.9), 2.8, 7.0) * (v.p.heavy ? 1.2 : 1);
    if (urg > 0.6) dur *= 0.65;
    v.lcFrom = v.u; v.lcT = 0; v.lcDur = dur;
    this.ghosts.push({ v, lane: fromLane });
    const from = this.lanes[v.lane];
    const k = from.indexOf(v);
    if (k >= 0) from.splice(k, 1);
    v.lane = tl;
    const arr = this.lanes[tl];
    arr.splice(this.seek(arr, v.s), 0, v);
    v.uT = this.laneU(tl);
    const merge = fromLane === this.nLane || (urg > 0.2 && this.blockedAhead(fromLane, v.s));      // 사고를 비켜 끼는 것도 합류다 — 뒤차가 곧바로 간격을 되찾으려 서지 않는다
    v.relax = 1; v.relaxTau = merge ? RELAX.merge : RELAX.lane;
    if (merge) { const f = arr[arr.indexOf(v) - 1]; if (f && !f.obstacle) { f.relax = 1; f.relaxTau = RELAX.merge; } }
    v.lcCool = Math.max(1.6, (v.lcDur || 0) + 0.8);   // 옮겨 가는 도중에 또 바꾸지 않는다
    v.pendingLane = -1; v.signalT = 0;
    v.blink = tl > fromLane ? 1 : -1;
    v.laneT = tl;
  }

  /* ---------- 유입 ---------- */
  demandNow() {
    const c = this.cfg;
    let q = c.demand * c.lanes;
    if (c.peak) {
      // 첨두 프로파일: 30분에 걸쳐 수요가 용량을 넘어섰다가 되돌아온다
      if (this.peakAt == null) this.peakAt = this.time;      // 켠 때부터 센다 — 모의 시작부터 세면 나중에 켰을 때 이미 지나간 첨두다
      const t = (this.time - this.peakAt) / 60;
      const f = 0.62 + 0.55 * Math.exp(-Math.pow((t - 22) / 13, 2));
      q *= f;
    } else this.peakAt = null;
    return q;
  }

  pickClass() {
    const c = this.cfg;
    const tr = c.truckPct / 100, bs = c.busPct / 100;
    const r = this.rng.next();
    if (r < tr) return 'truck';
    if (r < tr + bs) return 'bus';
    return 'car';
  }

  newVehicle(cls) {
    const v = this.pool.pop() || new Vehicle();
    v.init(cls, this.rng, this.cfg);
    if (v.p.heavy && this.cfg.laneRule && this.rng.chance(0.04)) v.ruleBreaker = true; else v.ruleBreaker = false;
    return v;
  }

  /* 차량이 각 램프에 다가갈 때마다 해당 램프의 유출 여부를 한 번 판단한다. */
  assignExit(v, fromS) { v.exitS = Infinity; v.exitSeen = -1; }

  considerExit(v) {
    if (v.isPlayer || isFinite(v.exitS)) return;
    const p0 = this.cfg.exitPct / 100;
    if (p0 <= 0) return;
    for (let i = 0; i < this.offRamps.length; i++) {
      const d = this.offRamps[i].s - v.s;
      if (d < 480 || d > 1900 + 400 * Math.max(0, this.nLane - 3)) continue;
      if (v.exitSeen === this.offRamps[i].s) return;   // 이 램프는 이미 판단했다
      v.exitSeen = this.offRamps[i].s;
      if (this.rng.chance(Math.min(0.6, p0 * this.offRamps[i].size))) v.exitS = this.offRamps[i].s;
      return;
    }
  }

  /** 모의 대상 구간 — 실제 노선 전체를 계속 계산한다 */
  window() {
    return [0, this.L];
  }

  /* 시작할 때 전체 노선을 목표 수요에 맞춰 채운다.
     이후에는 모든 차량을 계속 계산해 차로별 정체파와 긴 대기행렬을 보존한다. */
  prefill(maxVeh) {
    const w = this.window();
    const estimated = Math.ceil(this.L * this.demandNow() / (3600 * 20) * 1.2);
    const n = this.fillRange(w[0], w[1], maxVeh || Math.max(4000, estimated));
    this.filledTo = w[1];
    return n;
  }

  /* 터널·교량·IC·긴 경사 접근부를 유령정체 발생 후보로 만든다.
     사이트 위치는 각 시설의 상류에 놓고, 가까운 후보는 하나로 합친다. */
  buildPhantomSites() {
    const raw = [];
    for (const st of this.road.structs) {
      if (st.type === 'bridge' && st.len < 300) continue;      // 짧은 하천 다리에서는 아무도 속도를 늦추지 않는다
      const s0 = this.dir > 0 ? st.s0 : this.L - st.s1;
      raw.push({
        s: s0 - (st.type === 'tunnel' ? 240 : 180),
        kind: st.type,
        weight: st.type === 'tunnel' ? 1.2 : 0.95,
      });
    }
    for (const ic of this.icLocal) {
      raw.push({ s: ic.s - 470, kind: 'interchange-exit', weight: 0.9 });
      raw.push({ s: ic.s + ON_GORE - 300, kind: 'interchange-merge', weight: 1.3 });
    }

    const ds = 16;
    let runS = -1, gradeSum = 0, gradeN = 0;
    const addGradeRun = (endS) => {
      if (runS >= 0 && endS - runS >= 260) {
        const meanGrade = gradeSum / Math.max(gradeN, 1);
        raw.push({
          s: runS - 100,
          kind: meanGrade >= 0 ? 'uphill' : 'downhill',
          weight: meanGrade >= 0 ? 1.35 : 0.85,
        });
      }
      runS = -1; gradeSum = 0; gradeN = 0;
    };
    for (let s = 0; s <= this.L; s += ds) {
      const g = this.gradeAt(s);
      if (Math.abs(g) >= 0.028) {
        if (runS < 0) runS = s;
        gradeSum += g; gradeN++;
      } else addGradeRun(s);
    }
    addGradeRun(this.L);

    raw.sort((a, b) => a.s - b.s);
    const sites = [];
    for (const c of raw) {
      if (c.s < 500 || c.s > this.L - 300) continue;
      const prev = sites[sites.length - 1];
      if (prev && c.s - prev.s < 420) {
        prev.weight = Math.min(2.2, prev.weight + c.weight * 0.22);
        if (c.weight > prev.weight * 0.55) prev.kind += '+' + c.kind;
      } else sites.push({ ...c });
    }
    return sites;
  }

  phantomPressure() {
    const qPerLane = this.demandNow() / Math.max(this.nLane, 1) * (1 + (this.cfg.rampPct || 0) / 100 * 0.35);
    return clamp((qPerLane - 1250) / 750, 0, 1);
  }

  phantomDelay(site, pressure) {
    const ratePerHour = 2.0 * site.weight * (0.4 + pressure);   // 작은 교란은 흔하다
    return this.phantomRng.exp(3600 / Math.max(ratePerHour, 0.02));
  }

  /* 유령정체의 씨앗은 '한 사람의 가벼운 브레이크'다 (Sugiyama et al. 2008).
     그 자리에서 가장 붐비는 주행차로의 차 한 대가 3~5 초 동안 15~35 % 감속한다.
     밀도가 임계 부근이면 뒤따르는 차들의 반응 지연과 정체 기억이 이것을
     정지파로 키우고, 한산하면 몇 대 뒤에서 흡수되어 사라진다 — 이 차이가 핵심이다.
     ★ 모든 차로에 차가 있어야 발동하게 하면 지정차로제로 1차로가 비는 순간
     아예 발동하지 않는다. */
  seedPhantomAtSite(site, force) {
    const band = 200;
    let best = -1, bestN = 0;
    for (let li = 0; li < this.nLane; li++) {
      const arr = this.lanes[li];
      const n = this.seek(arr, site.s + band) - this.seek(arr, site.s - band);
      if (n > bestN) { bestN = n; best = li; }
    }
    if (best < 0) return 0;
    const dens = bestN / (2 * band / 1000);                 // 대/km/차로
    if (!force && dens < 15) return 0;
    const arr = this.lanes[best];
    let k = this.seek(arr, site.s), pick = null;
    for (let d = 0; d < 8 && !pick; d++) {
      for (const j of [k + d, k - 1 - d]) {
        const v = arr[j];
        if (v && !v.obstacle && !v.isPlayer && v.v > 14 && v.phantomUntil <= this.time) { pick = v; break; }
      }
    }
    if (!pick) return 0;
    pick.phantomTargetV = pick.v * this.phantomRng.range(force ? 0.45 : 0.65, force ? 0.6 : 0.85);
    pick.phantomUntil = this.time + this.phantomRng.range(3, 5);
    site.events = (site.events || 0) + 1;
    return 1;
  }

  seedFeaturePhantomJams(force) {
    if (!this.phantomSites.length) return 0;
    const pressure = this.phantomPressure();
    if (!force && !this.phantomRng.chance(0.08 + 0.72 * pressure)) return 0;
    const candidates = this.phantomSites.slice();
    let seeded = 0;
    const targetCount = force && pressure > 0.8 ? 2 : 1;
    while (candidates.length && seeded < targetCount) {
      let total = 0;
      for (const site of candidates) total += site.weight;
      let pick = this.phantomRng.next() * total, index = candidates.length - 1;
      for (let i = 0; i < candidates.length; i++) {
        pick -= candidates[i].weight;
        if (pick <= 0) { index = i; break; }
      }
      const site = candidates.splice(index, 1)[0];
      if (this.seedPhantomAtSite(site, force)) {
        site.nextAt = this.time + this.phantomDelay(site, pressure);
        seeded++;
      }
    }
    return seeded;
  }

  updateFeaturePhantomJams() {
    if (!this.phantomSites.length) return;
    const pressure = this.phantomPressure();
    for (const site of this.phantomSites) {
      if (this.time < site.nextAt) continue;
      site.nextAt = this.time + this.phantomDelay(site, pressure);
      this.seedPhantomAtSite(site, false);
    }
  }

  /* 유령정체 프리셋은 무작위 상류 후보에서 시작 파동을 반드시 하나 만든다. */
  seedPhantomPerturbation() {
    return this.seedFeaturePhantomJams(true);
  }

  /** [s0, s1] 구간을 목표 밀도로 채운다 */
  fillRange(s0, s1, cap) {
    const q = this.demandNow();
    if (q <= 0 || s1 <= s0) return 0;
    let placed = 0;
    const minLane = this.heavyMinLane();
    const heavyLanes = Math.max(1, this.nLane - minLane);
    // 중차량이 갈 수 있는 차로에만 몰아 넣되, 전체 구성비는 유지되게 비율을 키운다
    const heavyBoost = this.nLane / heavyLanes;
    const perLane = q / this.nLane;
    const meanHw = 3600 / Math.max(perLane, 1);          // 평균 차두시간 (s)

    for (let li = 0; li < this.nLane; li++) {
      const arr = this.lanes[li];
      let s = s0 + this.rng.range(5, 90);
      while (s < s1 && placed < cap) {
        let cls = this.pickClass();
        if (VCLASS[cls].heavy) {
          if (li < minLane || !this.rng.chance(Math.min(1, heavyBoost))) cls = 'car';
        }
        const v = this.newVehicle(cls);
        const j = this.jOf(s);
        const vDes = Math.min(v.v0own, v.v0lim, this.capA[j]) * this.multA[j];
        v.s = s; v.v = vDes * this.rng.range(0.94, 1.0);
        const k = this.seek(arr, s);
        const lead = arr[k] || null, follower = arr[k - 1] || null;
        const leadGap = lead ? lead.s - lead.len - s : Infinity;
        const followerGap = follower ? s - v.len - follower.s : Infinity;
        if (leadGap < v.p.s0 + v.v * v.Tbase * 0.55 ||
            (follower && followerGap < follower.p.s0 + follower.v * follower.Tbase * 0.55)) {
          // 기존 플레이어/차량과 겹치지 않게 후보 위치만 건너뛴다.
          s += v.len + v.p.s0 + v.v * v.Tbase * 0.85;
          v.alive = false;
          if (this.pool.length < 2500) this.pool.push(v);
          continue;
        }
        v.lane = li; v.laneT = li;
        v.u = v.uT = this.laneU(li);
        v.t0 = this.time; v.s0enter = s;
        for (let h = 0; h < HIST; h++) { v.hs[h] = v.s - v.v * (HIST - h) * DT; v.hv[h] = v.v; }
        this.assignExit(v, s);
        arr.splice(k, 0, v);
        placed++;
        /* 다음 차까지 — 최소 안전 차두 + 지수분포(이동한 포아송 도착).
           ★ 평균 간격은 희망속도가 아니라 실제로 낼 속도(희망속도의 0.8)에 맞춘다.
           예전처럼 희망속도 기준으로 잡고 최소 차두를 max 로 덧씌우면 평균 간격이
           부풀어, 시작 직후 노선 교통량이 수요의 70% 남짓에 그쳤다. */
        const minGap = v.len + v.p.s0 + v.v * v.Tbase * 0.85;
        const meanGap = (0.94 - 0.14 * clamp(perLane / 2000, 0, 1)) * v.v * meanHw;   // 한산하면 희망속도에 가깝다
        s += minGap + this.rng.exp(Math.max(meanGap - minGap, 2));
      }
    }
    for (let li = 0; li < this.lanes.length; li++) {
      insertionSortByS(this.lanes[li]);
      for (let k = 0; k < this.lanes[li].length; k++) this.lanes[li][k].idx = k;
    }
    this.entered += placed;
    return placed;
  }

  spawn(dt) {
    const q = this.demandNow();
    if (q > 0) {
      this.spawnWait -= dt;
      if (this.spawnWait <= 0) {
        const v = this.newVehicle(this.pickClass());
        v.t0 = this.time;                 // 경계 대기시간도 총 통행시간에 포함한다
        const lane = this.entryLane(v);
        if (lane >= 0) {
          this.upstreamVehicles[lane].push(v);
          this.upstreamMeters[lane] += v.len + v.p.s0 + 2;
          this.queueUp++;
        } else {
          v.alive = false;
          if (this.pool.length < 2500) this.pool.push(v);
        }
        this.spawnWait += this.rng.exp(3600 / q);
      }
    }
    this.releaseUpstreamVehicles();
  }

  /* 유입 차량은 가장 여유가 있는 허용 차로의 상류 대기열에 합류한다. */
  entryLane(v) {
    let best = -1, bestScore = -Infinity;
    const minLane = v.p.heavy ? this.heavyMinLane() : 0;
    for (let li = minLane; li < this.nLane; li++) {
      const lead = this.lanes[li][0] || null;
      const gap = lead ? lead.s - lead.len : 1e5;
      const score = gap - this.upstreamMeters[li];
      if (score > bestScore) { bestScore = score; best = li; }
    }
    return best;
  }

  /* 경계에서 실제 차두 간격을 확보한 차량만 차로별 FIFO 순서로 본선에 보낸다.
     대기 차량 객체를 버리지 않으므로 과포화 유입도 보존된다. */
  releaseUpstreamVehicles() {
    const bnd = 0;
    for (let li = 0; li < this.nLane; li++) {
      const queue = this.upstreamVehicles[li];
      const arr = this.lanes[li];
      while (this.upstreamHead[li] < queue.length) {
        const v = queue[this.upstreamHead[li]];
        const lead = arr[0] || null; // 모든 본선 차량은 s >= 0 이다
        const gap = lead ? lead.s - lead.len - bnd : 1e5;
        const vDes = Math.min(v.v0own, v.v0lim);
        const need = v.p.s0 + vDes * v.Tbase * 0.55 + 1.5;
        if (gap < need) break;

        v.s = bnd; v.lane = li; v.laneT = li;
        v.u = v.uT = this.laneU(li);
        v.v = Math.min(vDes, lead ? Math.max(lead.v, 8) : vDes);
        v.s0enter = bnd;
        for (let h = 0; h < HIST; h++) {
          v.hs[h] = v.s - v.v * (HIST - h) * DT;
          v.hv[h] = v.v;
        }
        this.assignExit(v, bnd);
        arr.splice(this.seek(arr, bnd), 0, v);
        queue[this.upstreamHead[li]++] = null;
        this.upstreamMeters[li] = Math.max(0, this.upstreamMeters[li] - v.len - v.p.s0 - 2);
        this.queueUp--;
        this.entered++;
      }
      if (this.upstreamHead[li] > 1024 && this.upstreamHead[li] * 2 > queue.length) {
        this.upstreamVehicles[li] = queue.slice(this.upstreamHead[li]);
        this.upstreamHead[li] = 0;
      } else if (this.upstreamHead[li] === queue.length) {
        this.upstreamVehicles[li] = [];
        this.upstreamHead[li] = 0;
      }
    }
  }

  /* ---------- 램프 ---------- */
  /** 램프 한 곳의 유입 수요 (대/시).
      ★ 비율은 램프마다의 값이다. 노선 전체 유입으로 보고 램프 수로 나누던 때는 한 곳에 시간당 135 대뿐이라
      나가는 차(나들목마다 12 %)가 늘 더 많았고, 하류로 갈수록 비어 합류부가 한 번도 병목이 되지 못했다. */
  rampDemand(r) { return Math.min(RAMP_QMAX, this.demandNow() * (this.cfg.rampPct / 100) * r.size); }
  handleRamps(dt) {
    for (const r of this.onRamps) {
      // 램프 도착 — 램프가 꽉 차면 어귀에서 기다린다 (같은 자리에 겹쳐 놓지 않는다)
      const qr = this.rampDemand(r);
      if (qr > 0) { r.wait -= dt; if (r.wait <= 0) { r.wait = Math.max(0, r.wait + this.rng.exp(3600 / qr)); r.hold++; } }
      if (r.lot) r.lot.step(dt, r, this);      // 휴게소 — 서 있던 차가 칸에서 빠져나와 떠난다 (hwysite.js)
      else {
        const tail = r.queue[r.queue.length - 1];
        if (r.guest) { if (this.enterRamp(r, r.guest, r.gate || r.len, null, 12)) r.guest = null; }      // 나들목에서 돌아오는 내 차
        else if (r.hold > 0 && (!tail || tail.s - tail.len - (r.s - r.len) > 12)) { this.enterRamp(r, this.newVehicle(this.pickClass()), r.len, null, 0); r.hold--; }
      }
      // 램프 위 주행 (자체 IDM)
      /* queue[0] 이 가장 앞선 차다(먼저 들어온 차가 더 멀리 갔다).
         선행차는 i-1 이지 i+1 이 아니다. 뒤집혀 있어서 램프 위의 차들이
         서로를 못 보고 겹쳐 지나갔고, 노즈에서의 합류 판단도 엉뚱한 차가 했다. */
      for (let i = 0; i < r.queue.length; i++) {
        const v = r.queue[i];
        /* ★ 램프 맨 앞차의 앞차는 가속차로에 이미 선 줄의 꼬리다. 안 보면 노즈까지 달려와 줄을 들이받았다. */
        const auxL = this.lanes[this.nLane], ahead = i ? r.queue[i - 1] : auxL[this.seek(auxL, r.s - 1)] || null;
        const lead = ahead && ahead.s - v.s < 400 ? ahead : null;
        const v0 = Math.min(v.v0own, 80 * KMH, r.vmax ? r.vmax(v.rampT, v) : 99);
        let acc;
        if (lead) acc = idmAccel(v.v, v0, lead.s - v.s - lead.len, v.v - lead.v, v.p.a * v.aggr, v.Tbase, v.p.s0, v.sqrtAB);
        else { const x = clamp(v.v / v0, 0, 3); acc = v.p.a * v.aggr * (1 - x * x * x * x); }
        // 합류 가능 여부 — 불가하면 노즈에서 정지
        if (!i) {
          const aux = auxL, k = this.seek(aux, r.s);
          const nose = aux[k] || null, back = aux[k - 1] || null;
          const room = (!nose || nose.s - r.s - nose.len > 6) && (!back || r.s - back.s - v.len > 4);
          if (!room) acc = Math.min(acc, idmAccel(v.v, v0, Math.max(r.s - v.s, 0.2), v.v, v.p.a, v.Tbase, v.p.s0, v.sqrtAB));
        }
        const aF = v.p.powEff / Math.max(v.v, 4) - v.p.CrG - v.p.dragK * v.v * v.v - GRAV * this.gradeAt(v.s);
        acc = clamp(Math.min(acc, aF), -8, 3.5);
        v.a = acc;
        const vn = v.v + acc * dt;
        if (vn < 0) { v.v = 0; } else { v.s += (v.v + 0.5 * acc * dt) * dt; v.v = vn; }
        const tr = Math.max(0, r.s - v.s);
        v.u = this.rampLat(tr); v.dz = this.rampDz(tr);
        v.rampT = tr;
        v.pushHist();
        if (v.s >= r.s) {
          // 본선 가속차로로 진입
          const aux = this.lanes[this.nLane];
          const k = this.seek(aux, v.s);
          const nose = aux[k] || null, back = aux[k - 1] || null;
          if ((!nose || nose.s - v.s - nose.len > 3) && (!back || v.s - back.s - v.len > 3)) {
            r.queue.splice(i, 1); i--;
            v.onRamp = null; v.relax = 1; v.s0enter = v.s; v.dz = 0; v.rampT = 0;
            v.lane = this.nLane; v.laneT = this.nLane; v.uT = this.laneU(this.nLane);
            aux.splice(k, 0, v);
            this.assignExit(v, v.s);
            r.served++; this.entered++;
          } else { v.s = r.s - 0.2; v.v = Math.min(v.v, 3); }
        }
      }
      r.qDelay += r.queue.length * dt;
    }
    // 진출 램프 — 빠져나간 차를 램프 끝까지 굴려 보낸다.
    // 노즈에서 그냥 사라지면 통행이 어수선해 보인다.
    for (const o of this.offRamps) {
      for (let i = o.out.length - 1; i >= 0; i--) {
        const v = o.out[i];
        let lead = o.out[i + 1] || null;
        if (o.assign) {      // 휴게소 — 칸으로 돌아 들어간 차는 통로를 비웠다 (안 그러면 한 대가 설 때마다 뒤가 본선까지 밀린다)
          lead = null; for (const q of o.out) if (q !== v && q.s > v.s && !(q.stall && q.rampT > o.fx.T0 + q.stall.d0 + 5) && (!lead || q.s < lead.s)) lead = q;
        } else if (o.apart) { lead = null; for (const q of o.out) if (q !== v && q.s > v.s && (!lead || q.s < lead.s) && !o.apart(v, q)) lead = q; }      // 갈림길을 지난 다른 갈래 차는 앞차가 아니다
        const v0 = Math.min(v.v0own, 72 * KMH, o.vmax ? o.vmax(v.rampT, v) : 99);
        let acc;
        if (lead) acc = idmAccel(v.v, v0, lead.s - v.s - lead.len, v.v - lead.v, v.p.a * v.aggr, v.Tbase, v.p.s0, v.sqrtAB);
        else { const x = clamp(v.v / v0, 0, 3); acc = v.p.a * v.aggr * (1 - x * x * x * x); }
        v.a = clamp(acc, -6, 3);
        const vn = v.v + v.a * dt;
        if (vn < 0) v.v = 0; else { v.s += (v.v + 0.5 * v.a * dt) * dt; v.v = vn; }
        const t = Math.max(0, v.s - o.s);
        v.u = this.rampLat(t) + v.offU * (1 - smoothstep(t / 75)); v.dz = this.rampDz(t); v.rampT = t; if (!v.isPlayer) v.yawRel *= 0.96;
        v.pushHist();
        if (t > (v.rampEnd || o.len) && v.isPlayer) { if (o.done) o.done(v); o.out.splice(i, 1); v.offRamp = v.stall = null; v.rampEnd = 0; v.v = v.a = 0; this.playerAt = o; continue; }
        // done 이 참이면 그 차는 남는다 — 휴게소 칸에 섰거나 그대로 지나간다
        if (t > (v.rampEnd || o.len)) { o.out.splice(i, 1); if (o.done && o.done(v)) continue; v.alive = false; v.offRamp = v.stall = null; v.rampEnd = 0; if (this.pool.length < 2500) this.pool.push(v); }
      }
    }
  }

  /** 진입 램프 노즈에서 t m 앞에 차를 세운다. gap: 앞뒤로 비어 있어야 할 거리 — 자리가 없으면 false */
  enterRamp(r, v, t, v0, gap) {
    const s = r.s - t, Q = r.queue; let k = 0; while (k < Q.length && Q[k].s > s) k++; const f = Q[k - 1], b = Q[k];
    if (gap && ((f && f.s - f.len - s < gap) || (b && s - v.len - b.s < gap + b.v * 1.2))) return false;
    v.lcDur = v.eps = v.rs = v.stuck = v.blink = 0; v.pendingLane = -1; v.exitS = Infinity; v.exitSeen = -1; v.pose = null; v.rev = false; v.offRamp = v.stall = null; v.rampEnd = 0;
    v.v = v0 != null ? v0 : Math.min(52 * KMH, r.vmax ? r.vmax(t, v) : 99, f ? f.v + 4 : 99); v.t0 = this.time; v.onRamp = r; v.s = s; v.lane = v.laneT = this.nLane; v.rampT = t;
    v.u = v.uT = this.rampLat(t); v.dz = this.rampDz(t); for (let h = 0; h < HIST; h++) { v.hs[h] = s; v.hv[h] = v.v; }
    Q.splice(k, 0, v); return true;
  }

  /* ---------- 이탈 ---------- */
  cull() {
    for (let li = 0; li < this.lanes.length; li++) {
      const arr = this.lanes[li];
      for (let j = arr.length - 1; j >= 0; j--) {
        const v = arr[j];
        if (v.obstacle) continue;
        let out = false, exitedHere = null;
        if (v.s >= this.L - 5) out = true;
        // 유출 램프에서 빠져나감 (부가차로에 있고 노즈를 지났을 때)
        if (!out && isFinite(v.exitS) && li === this.nLane && v.s >= v.exitS - 2 && v.s < v.exitS + 120) {
          out = true;
          const r = this.offRamps.find(o => Math.abs(o.s - v.exitS) < 1);
          if (r) { r.taken++; exitedHere = r; }
        }
        if (!out && isFinite(v.exitS) && v.s > v.exitS + 80) { v.missed = true; v.exitS = Infinity; }
        if (out) {
          if (!v.isPlayer) this.record(v);
          arr.splice(j, 1);
          // 인터체인지로 빠지는 차는 램프 위에서 계속 달리게 넘긴다 (내 차도 같은 길로)
          if (exitedHere) {
            v.lane = -1; v.dz = 0; v.rampT = 0; v.offRamp = exitedHere; v.offU = v.u - this.rampLat(0); v.lcDur = 0;      // ★ 차로를 다 옮기기 전에 노즈를 지나면 남은 옆 거리를 램프 위에서 마저 좁힌다 — 버리면 한 차로만큼 튄다
            v.rampEnd = exitedHere.end ? exitedHere.end(v) : 0; v.stall = null; if (exitedHere.assign) exitedHere.assign(v);
            exitedHere.out.push(v);
            exitedHere.out.sort((a, b) => a.s - b.s);
            continue;
          }
          if (v.isPlayer) { v.s = 0; v.t0 = this.time; this.playerWrapped = true; arr.splice(0, 0, v); continue; }
          v.alive = false;
          if (this.pool.length < 2500) this.pool.push(v);
        }
      }
    }
  }

  record(v) {
    const dist = v.s - v.s0enter;
    if (dist < 200) return;
    const tt = this.time - v.t0;
    const vff = Math.min(v.v0own, v.v0lim);
    const ff = dist / vff;
    const st = this.stat;
    st.exited++; st.vehSec += tt; st.delaySec += Math.max(0, tt - ff); st.distM += dist;
    const c = st.byCls[v.cls]; c.n++; c.tt += tt; c.ff += ff;
  }

  /* ---------- 사고·고장 ---------- */
  updateIncidents(dt) {
    this.incidentTimer -= dt * this.cfg.incidentRate / 3600;
    if (this.incidentTimer <= 0) {
      this.incidentTimer = this.rng.exp(1);
      this.addIncident();
    }
    for (let i = this.incidents.length - 1; i >= 0; i--) {
      const inc = this.incidents[i];
      if (inc.lane < 0 && inc.veh) this.shoulder(inc, i, dt);
      else { inc.t -= dt; if (inc.t <= 0) this.removeIncident(i); }
      if (inc.veh && inc.veh.al < 1) inc.veh.al = Math.min(1, inc.veh.al + dt);
    }
  }

  /* 넓은 이동 정체(wide moving jam)를 깔아 둔다 — Kerner (2004)의 정체 상태 그대로:
     차로당 약 140 대/km 로 거의 서 있고, 겪은 운전자라 정체 기억이 이미 차 있다.
     머리는 차가 빠져나가며 상류로 물러나고, 꼬리는 들어오는 차가 쌓으며 자라거나 준다.
     꼬리 뒤 250 m 는 감속 구간으로 만들어 상류 차가 정지열에 부딪히지 않게 한다. */
  seedWideJam(sFront, len) {
    const s1 = clamp(sFront, 400, this.L - 300), s0 = Math.max(150, s1 - len);
    if (s1 - s0 < 50) return 0;
    const gain = this.cfg.jamMemory != null ? this.cfg.jamMemory : MEM.gain;
    const TAIL = 250;
    let n = 0;
    for (let li = 0; li < this.nLane; li++) {
      const arr = this.lanes[li];
      let keep = null;
      for (let j = arr.length - 1; j >= 0; j--) {
        const v = arr[j];
        if (v.s < s0 - 5 || v.s > s1 + 5 || v.obstacle) continue;
        if (v.isPlayer) { keep = v; continue; }
        arr.splice(j, 1); v.alive = false;
        if (this.pool.length < 2500) this.pool.push(v);
      }
      let s = s1;
      while (s > s0) {
        let cls = this.pickClass();
        if (cls !== 'car' && this.cfg.laneRule && li < this.heavyMinLane()) cls = 'car';
        const v = this.newVehicle(cls);
        if (keep && Math.abs(keep.s - s) < v.len + 8) { s = keep.s - keep.len - 3; continue; }
        v.s = s; v.v = this.rng.range(0, 1.6); v.a = 0;
        v.lane = v.laneT = li; v.u = v.uT = this.laneU(li);
        v.mem = 1 + gain; v.t0 = this.time; v.s0enter = s;
        for (let h = 0; h < HIST; h++) { v.hs[h] = v.s - v.v * (HIST - h) * DT; v.hv[h] = v.v; }
        this.assignExit(v, s);
        arr.push(v); n++;
        s -= v.len + v.p.s0 * this.rng.range(1.0, 1.35) + 0.4;
      }
      // 꼬리 앞 감속 구간 — 상류 차를 미리 늦춰 둔다
      for (const v of arr) {
        const d = s0 - v.s;
        if (d > 0 && d < TAIL && !v.isPlayer && !v.obstacle) {
          const vMax = 2 + (d / TAIL) * 24;
          if (v.v > vMax) { v.v = vMax; for (let h = 0; h < HIST; h++) { v.hs[h] = v.s - v.v * (HIST - h) * DT; v.hv[h] = v.v; } }
        }
      }
      insertionSortByS(arr);
      for (let k = 0; k < arr.length; k++) arr[k].idx = k;
    }
    this.entered += n;
    return n;
  }

  /** opt: { laneBlock, s, lane, real } — real 이거나 저절로 난 것은 달리던 차가 멈춰 선다. 검사 도구는 자리를 못박아 놓는다 */
  addIncident(opt) {
    const laneBlock = opt ? opt.laneBlock : this.rng.chance(0.32);
    let s = opt ? opt.s : this.rng.range(this.L * 0.15, this.L * 0.85);
    const lane = laneBlock ? (opt && opt.lane != null ? opt.lane : this.rng.int(0, this.nLane - 1)) : -1;
    if (!opt || opt.real) { const q = this.strike(s, lane, laneBlock ? this.rng.range(500, 1500) : this.rng.range(360, 1100), laneBlock ? '차로 차단 사고' : '갓길 고장차'); if (q) return q; }
    // 달리던 차 코앞에 불쑥 놓지 않는다 — 하류 400 m 안에서 뒤차가 멈출 거리가 넉넉한 첫 자리, 없으면 가장 넉넉한 자리
    if (laneBlock) {
      const arr = this.lanes[lane]; let best = s, slack = -1e9;
      for (let q = s; q < s + 400 && slack < 0; q += 6) {
        const j = this.seek(arr, q), f = arr[j - 1], l = arr[j];
        if (l && l.s - l.len < q + 1) continue;
        const d = f ? q - 17 - f.s - (6 + f.v * 0.9 + f.v * f.v / 11) : 0;
        if (d > slack) { slack = d; best = q; }
      }
      s = best;
    }
    const inc = {
      s, lane, t: laneBlock ? this.rng.range(500, 1500) : this.rng.range(360, 1100),
      total: 0, veh: null, cls: this.rng.weighted([['car', 6], ['truck', 3], ['bus', 1]]),
      kind: laneBlock ? '차로 차단 사고' : '갓길 고장차',
    };
    inc.total = inc.t; const near = (o) => { if (!opt || opt.real) o.al = 0; };      // 곁에 달리던 차가 없을 때만 새로 놓는다 — 서서히 드러난다
    if (laneBlock) {
      const o = this.newVehicle(inc.cls);
      o.obstacle = o.hazard = true; o.v = 0; o.a = 0; o.s = s; o.lane = lane;
      o.u = o.uT = this.laneU(lane); o.yawRel = this.rng.range(-0.35, 0.35); near(o);
      inc.veh = o;
      const arr = this.lanes[lane];
      arr.splice(this.seek(arr, s), 0, o);
    } else {
      const o = this.newVehicle(inc.cls);
      o.obstacle = o.hazard = true; o.v = 0; o.a = 0; o.s = s; o.lane = -1;
      o.u = o.uT = this.laneU(this.nLane - 1) + RoadStd.laneW * 0.5 + RoadStd.shR * 0.55; near(o);
      inc.veh = o;      // 갓길 차량은 차로 배열에 넣지 않는다
    }
    this.incidents.push(inc);
    return inc;
  }

  /** 처리가 끝나면 막고 섰던 차가 다시 움직인다 — ★ 지우면 눈앞의 차가 사라진다 */
  removeIncident(i) {
    const inc = this.incidents[i], v = inc.veh; this.incidents.splice(i, 1);
    if (v && inc.lane >= 0 && this.lanes[inc.lane].includes(v)) this.revive(v);
  }
  revive(v) {
    v.obstacle = v.hazard = v.wreck = false; v.a = v.stuck = v.brake = 0; v.uT = this.laneU(v.lane); v.lcCool = 6; v.relax = 1; v.exitS = Infinity; if (!v.s0enter) { v.s0enter = v.s; v.t0 = this.time; }
    for (let h = 0; h < HIST; h++) { v.hs[h] = v.s; v.hv[h] = v.v; }
  }
  /** 달리던 차를 고장 · 사고차로 — lane: 막을 차로(−1 갓길). 알맞은 차가 없으면 null */
  strike(s, lane, t, kind) {
    const arr = this.lanes[lane < 0 ? this.nLane - 1 : lane]; let best = null, bd = lane < 0 ? 500 : 260;
    for (const v of arr) { const d = Math.abs(v.s - s); if (d < bd && !v.isPlayer && !v.obstacle && !v.wreck && !(v.lcDur > 0) && v.v > 3 && !(lane < 0 && (this.auxAt(v.s) || this.auxAt(v.s + 250)))) { bd = d; best = v; } }
    const v = best; if (!v) return null; v.exitS = Infinity;
    if (lane >= 0) { this.wreck(v); v.why = { t, kind }; return { s: v.s + v.v * v.v / 14, lane, t, total: t, veh: v, cls: v.cls, kind }; }
    arr.splice(arr.indexOf(v), 1); v.lane = -1; v.hazard = true; v.blink = 0; v.pendingLane = -1; v.lcFrom = v.u; v.lcT = 0; v.uT = this.laneU(this.nLane - 1) + RoadStd.laneW * 0.5 + RoadStd.shR * 0.55;
    const inc = { s: v.s, lane: -1, t, total: t, veh: v, cls: v.cls, kind, st: 'in', at: this.time }; this.incidents.push(inc); return inc;
  }
  /** 갓길 고장차 — 비상등을 켜고 갓길로 붙어 서고(in), 고친 뒤에는 갓길에서 속도를 붙여 틈에 끼어든다(out) */
  shoulder(inc, i, dt) {
    const v = inc.veh, move = (T) => { const u0 = v.u; v.lcT += dt; v.u = lerp(v.lcFrom, v.uT, smoothstep(v.lcT / T)); v.yawRel += ((v.v > 1 ? Math.atan2((v.u - u0) / dt, v.v) : 0) - v.yawRel) * 0.3; v.s += v.v * dt; inc.s = v.s; };
    if (inc.at === this.time) return;      // 이번 걸음은 차로에서 이미 움직였다
    if (inc.st === 'in') { v.a = v.lcT < 2.4 ? -0.6 : -2.4; v.brake = 1; v.v = Math.max(0, v.v + v.a * dt); move(3.6); if (v.v <= 0) { inc.st = null; v.obstacle = true; v.brake = 0; } return; }
    if (inc.st !== 'out') { inc.t -= dt; if (inc.t > 0) return; inc.st = 'out'; inc.s1 = v.s + 220; v.obstacle = v.hazard = false; v.blink = -1; v.lcFrom = v.uT = v.u; v.lcT = 0; }
    v.v = Math.min(v.v + 1.3 * dt, 17, Math.sqrt(2.4 * Math.max(0, inc.s1 - v.s))); v.a = 0; move(1);
    const li = this.nLane - 1, arr = this.lanes[li], k = this.seek(arr, v.s), f = arr[k], b = arr[k - 1];
    if ((v.v < 9 && inc.s1 - v.s > 60) || (f && f.s - f.len - v.s < 6 + v.v * 0.6) || (b && v.s - v.len - b.s < 5 + b.v * 0.8 + Math.max(0, b.v * b.v - v.v * v.v) / 5)) return;
    this.incidents.splice(i, 1); v.lane = v.laneT = li; arr.splice(k, 0, v); this.revive(v); v.lcFrom = v.u; v.lcT = 0; v.lcDur = 4.2;
  }

  /* ---------- 검지기 / 시공간 속도장 ---------- */
  buildDetectors() {
    this.detSpacing = 500;
    this.dets = [];
    // 경계 유입의 영향을 받는 상류 500 m 는 계측에서 뺀다
    for (let s = this.detSpacing; s <= this.L - 200; s += this.detSpacing) {
      this.dets.push({ s, n: 0, invV: 0, pce: 0, acc: 0, q: 0, v: 0, k: 0, hist: [] });
    }
    this.aggT = 60;                    // 집계 간격 (s)
    this.aggAcc = 0;
    this.fd = [];                      // 교통량-밀도 산점 (기본구간 도표)
    // 시공간 속도장
    this.cellLen = 100;
    this.nCell = Math.ceil(this.L / this.cellLen);
    this.stRows = [];                  // 각 행: 차로별 셀 속도 (lane * nCell + cell)
    this.stQueueRows = [];             // 같은 시각의 차로별 가상 상류 대기 길이 (m)
    this.stAcc = 0; this.stPeriod = 3;
    this.maxRows = 2400;               // 최대 2시간 이력
  }

  sampleDetectors(dt) {
    // 검지기 통과 계수 — 지난 스텝 위치와 비교
    for (let li = 0; li < this.lanes.length; li++) {
      const arr = this.lanes[li];
      for (let j = 0; j < arr.length; j++) {
        const v = arr[j];
        if (v.obstacle) continue;
        const prev = v.pastS(1);
        const i0 = Math.floor(prev / this.detSpacing), i1 = Math.floor(v.s / this.detSpacing);
        if (i1 > i0 && i1 >= 0 && i1 < this.dets.length && v.v > 0.1) {
          const d = this.dets[i1];
          d.n++; d.invV += 1 / Math.max(v.v, 0.5);
          d.pce += v.p.pce + 20 * Math.max(0, Math.abs(this.gradeAt(v.s)) - 0.02) * (v.p.heavy ? 1 : 0);
        }
      }
    }
    this.aggAcc += dt;
    if (this.aggAcc >= this.aggT) {
      const T = this.aggAcc; this.aggAcc = 0;
      for (const d of this.dets) {
        d.q = d.n * 3600 / T;                                   // veh/h
        d.v = d.n > 0 ? (d.n / d.invV) : NaN;                   // 공간평균속도 m/s
        d.k = d.n > 0 ? d.q / (d.v * 3.6) : 0;                  // veh/km
        const pceRate = d.n > 0 ? d.pce / d.n : 1;
        if (d.n >= 3) {
          this.fd.push({ k: d.k * pceRate / this.nLane, q: d.q * pceRate / this.nLane, v: d.v * 3.6 });
          if (this.fd.length > 4000) this.fd.shift();
        }
        d.hist.push({ q: d.q, v: d.v, k: d.k });
        if (d.hist.length > 240) d.hist.shift();
        d.n = 0; d.invV = 0; d.pce = 0;
      }
    }
    // 시공간 속도장
    this.stAcc += dt;
    if (this.stAcc >= this.stPeriod) {
      this.stAcc = 0;
      const sum = Array.from({ length: this.nLane }, () => new Float32Array(this.nCell));
      const cnt = Array.from({ length: this.nLane }, () => new Float32Array(this.nCell));
      for (let li = 0; li < this.nLane; li++) {
        const arr = this.lanes[li];
        for (const v of arr) {
          if (v.obstacle) continue;
          const c = clamp(Math.floor(v.s / this.cellLen), 0, this.nCell - 1);
          sum[li][c] += v.v; cnt[li][c]++;
        }
      }
      const row = new Float32Array(this.nCell * this.nLane);
      row.fill(-1);
      for (let li = 0; li < this.nLane; li++) {
        for (let c = 0; c < this.nCell; c++) {
          if (cnt[li][c] > 0) row[li * this.nCell + c] = sum[li][c] / cnt[li][c];
        }
      }
      this.stRows.push(row);
      this.stQueueRows.push(Float32Array.from(this.upstreamMeters));
      if (this.stRows.length > this.maxRows) this.stRows.shift();
      if (this.stQueueRows.length > this.maxRows) this.stQueueRows.shift();
    }
  }

  /* ---------- 정체 가려내기 ----------
     실측 정체의 머리(하류 끝)는 병목에 붙어 있거나 15~20 km/h 로 상류로 물러난다 (Treiber, Kesting & Helbing 2010).
     시공간 속도장에서 90 초 평균 속도가 45 km/h 아래인 구간을 묶고, 4 분 전 머리와 견주어 둘을 가른다.
     정체 안의 가다 서다(짧게 풀린 틈 600 m 이하)는 한 정체로 본다. */
  slowZones(end) {
    const N = this.nCell, L = this.nLane, i0 = Math.max(0, end - 30), sum = new Float32Array(N), cnt = new Float32Array(N), slow = new Float32Array(N * L), sn = new Float32Array(N * L);
    for (let t = i0; t < end; t++) { const row = this.stRows[t]; for (let l = 0; l < L; l++) for (let i = 0; i < N; i++) { const v = row[l * N + i]; if (v >= 0) { sum[i] += v; cnt[i]++; slow[l * N + i] += v; sn[l * N + i]++; } } }
    const out = []; let z = null;
    for (let i = 0; i < N; i++) {
      if (!cnt[i] || sum[i] / cnt[i] >= 45 * KMH) continue;
      if (z && (i - z.i1) * this.cellLen <= 600) { z.i1 = i; z.n++; } else out.push(z = { i0: i, i1: i, n: 1 });
    }
    return out.filter((q) => (q.i1 - q.i0 + 1) * this.cellLen >= 300).map((q) => {
      const v = []; for (let l = 0; l < L; l++) { let a = 0, b = 0; for (let i = q.i0; i <= q.i1; i++) { a += slow[l * N + i]; b += sn[l * N + i]; } v.push(b ? a / b * 3.6 : NaN); }
      return { tail: q.i0 * this.cellLen, head: (q.i1 + 1) * this.cellLen, v };
    });
  }
  /** 지금 있는 정체들 — { tail, head, v[차로별 km/h], kind: 'fixed' | 'moving' | 'new', w(머리 속도 km/h), at(병목 이름) } */
  jamList() {
    const n = this.stRows.length, lag = Math.round(240 / this.stPeriod);
    if (n < 30) return [];
    const was = n - lag >= 30 ? this.slowZones(n - lag) : [];
    return this.slowZones(n).map((z) => {
      let best = null;
      for (const p of was) { const d = z.head - p.head; if (d > -2200 && d < 800 && (best === null || Math.abs(d) < Math.abs(best))) best = d; }
      z.w = best === null ? NaN : best / 1000 / (240 / 3600);
      z.kind = best === null || best > 400 ? 'new' : best < -300 ? 'moving' : 'fixed';
      z.at = this.bottleneckAt(z.head);
      return z;
    });
  }
  /** 정체 머리 가까이의 병목 이름 (없으면 '') */
  bottleneckAt(s) {
    let best = '', bd = 1e9;
    const see = (q, name, up = 400) => { const d = s - q; if (d > -up && d < 900 && Math.abs(d) < bd) { bd = Math.abs(d); best = name; } };
    for (const c of this.incidents) see(c.s, c.kind);
    for (const r of this.onRamps) see(r.auxEnd - ACCEL_LEN / 2, r.name + ' 합류부', 600);      // 머리는 합류 구간 안에 선다
    for (const r of this.offRamps) see(r.s, r.name + ' 진출부');
    for (const a of this.aux) if (a.type === 'climb') see(a.s1, '오르막차로 끝');
    for (const st of this.road.structs) if (st.type === 'tunnel') see(this.dir > 0 ? st.s0 : this.L - st.s1, '터널 입구');
    return best;
  }

  /* ---------- 조회 ---------- */
  count() { let n = 0; for (const arr of this.lanes) for (const v of arr) if (!v.obstacle) n++; return n; }
  /** 상류 경계에 밀려 대기 중인 차량 수 */
  upstreamQueue() {
    return this.queueUp;
  }
  upstreamQueueByLane() {
    return this.upstreamVehicles.map((queue, li) =>
      queue.length - this.upstreamHead[li]);
  }
  /** 차로별 상류 대기열의 추정 길이 (차량 길이 + 정지 간격 합) */
  upstreamQueueLengthByLane() {
    return this.upstreamMeters.slice();
  }
  /** 특정 위치 주변의 교통 상태 (밀도 veh/km/차로, 평균속도) */
  localState(s, win) {
    win = win || 500;
    let n = 0, sv = 0, pce = 0;
    for (const arr of this.lanes) {
      const a = this.seek(arr, s - win), b = this.seek(arr, s + win);
      for (let i = a; i < b; i++) { const v = arr[i]; if (v.obstacle) continue; n++; sv += v.v; pce += v.p.pce; }
    }
    const km = 2 * win / 1000;
    return { n, k: n / km / this.nLane, kp: pce / km / this.nLane, v: n ? sv / n * 3.6 : NaN };
  }
  /** 다음 인터체인지 */
  nextIC(s) { for (const ic of this.icLocal) if (ic.s > s) return ic; return null; }
}

/** 거의 정렬된 배열용 삽입정렬 — 매 스텝 순서가 조금만 바뀌므로 O(n) 에 가깝다 */
function insertionSortByS(arr) {
  for (let i = 1; i < arr.length; i++) {
    const x = arr[i]; let j = i - 1;
    while (j >= 0 && arr[j].s > x.s) { arr[j + 1] = arr[j]; j--; }
    arr[j + 1] = x;
  }
}

/** 소통 등급 A ~ E 의 아래 끝 속도(km/h) — F 는 늘 30 미만. HCM 은 밀도로 나누지만, 그러면 90 km/h 로 달려도 D 가 나와 느낌과 어긋났다.
    제한속도가 100 보다 낮으면 A ~ D 도 그만큼 내려온다(60 제한에서 A 는 48 부터) */
function losCuts(limit) {
  const f = clamp((Math.min(limit || 100, 100) * 0.8 - 30) / 50, 0, 1);
  return [80, 70, 60, 45].map((v) => Math.round(30 + (v - 30) * f)).concat(30);
}
function losOf(v, limit) {
  if (!isFinite(v)) return '-';
  const c = losCuts(limit); let i = 0; while (i < 5 && Math.round(v) < c[i]) i++;      // 화면에 뜨는 반올림 값으로 가른다
  return 'ABCDEF'[i];
}
