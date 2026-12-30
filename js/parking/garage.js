/* =============================================================================
   garage.js — 주차장(주차타워 · 지하주차장) 배치와 주행망

   치수 근거 (주차장법 시행규칙 제3조 · 제6조)
     일반형 주차구획 2.5 × 5.0 m, 직각주차 차로 너비 6.0 m,
     직선 경사로 일방통행 너비 3.3 m 이상 · 종단경사 17 % 이하,
     경사로 시작과 끝에는 완화구간을 둔다.

   배치 (평면, x = 가로 · y = 세로)
     서쪽 띠 [0, RW] 는 경사로 칸 — 오르는 경사로 A 와 내려가는 경사로 B 가 나란히 있다.
     층마다 일방통행 순환로: 아래 횡단통로(동쪽으로) → 동쪽 끝 통로(북쪽으로) →
     위 횡단통로(서쪽으로) → 경사로 칸. 경사로 칸 바로 옆 첫 통로는 북쪽으로 흘러
     아래 횡단통로에서 위 횡단통로로 바로 잇는 지름길이고(경사로를 갈아타는 차가 층을 한 바퀴
     돌지 않게), 나머지 통로들은 위에서 아래로(남쪽으로) 흐른다.
     두 경사로 모두 위 횡단통로 끝에서 남쪽으로 들어가, A 는 한 층 위의 · B 는 한 층 아래의
     아래 횡단통로로 나온다. 그래서 한 층을 지나려면 그 층을 한 바퀴 돌아야 한다
     (실제 분리형 경사로 주차장의 동선).
     지상 1층(G) 남동쪽에 입구 · 출구가 나란히 있다. 앞 도로는 서쪽으로 흐르는 차로에서
     우회전으로 들어와 동쪽 끝 통로로 합류하고, 출구는 아래 횡단통로 끝에서 갈라져
     입구보다 하류(서쪽)에서 도로에 합류한다.
     ★ 출구 합류점을 입구 분기점보다 상류에 두면, 도로 위 입차 대기열이 출구를 막고
       출차 대기열이 순환로를 막아 입구가 막히는 고리 정체가 생긴다(실측: 30 분 안에 전부 멈춤).
   ========================================================================== */
'use strict';

const PK = {
  run: 150,          // 바깥 도로가 모의 구간 밖으로 더 달리는 길이 — 그 끝에서 옅어지며 드나든다
  H: 3.2,          // 층고 (바닥~바닥)
  slab: 0.28,      // 슬래브 두께
  stallW: 2.5, stallL: 5.0,
  aisle: 6.0,      // 직각주차 차로 너비
  laneW: 3.3,      // 경사로 일방 차로 너비
  RW: 7.6,         // 경사로 칸 너비 (0.3 벽 + 3.3 + 0.4 분리대 + 3.3 + 0.3 벽)
  xa: 1.95, xb: 5.65,
  r: 4.0,          // 통로 모서리 회전반경 (차로 중심선)
  ys: -16,         // 앞 도로 서행 차로 중심 (건물선 y = 0)
  colW: 0.6,       // 기둥 폭 — 3 면마다 하나
  disW: 3.3,       // 장애인전용 구획 폭 (장애인등편의법 시행규칙 별표 1)
  modW: 16,        // 통로 하나와 양쪽 주차열 (5 + 6 + 5)
};

/** 가로는 통로 간격 16 m 에 맞춰 짓는다 — 어중간한 폭은 동쪽에 쓰지 못하는 빈 바닥만 남긴다(64 m 에서 7 m 폭이 비었다) */
const gridN = (W) => clamp(Math.round((W - PK.RW - 0.3) / PK.modW), 2, 10);
const gridW = (W) => PK.RW + 0.3 + PK.modW * gridN(W);
const MIN_D = 36;    // 이보다 짧으면 한 층 오르는 경사로가 17 % 를 넘는다

/** 꼬불이(나선형 경사로 탑) 치수 — 주차장법 시행규칙 제6조: 곡선 경사로 차로 너비 3.6 m 이상 · 내변반경 6 m 이상
    (50 대 이하 5 m) · 곡선부 종단경사 14 % 이하, 50 대 이상이면 진입 · 진출 차로를 나눈다 → 상행 탑 · 하행 탑을 따로 둔다.
    탑은 건물 서쪽 벽 바깥에 붙은 원통이고, 층마다 벽에 출입구가 하나 뚫려 양방향 연결로로 그 층 서쪽 통로와 잇는다 */
const HX = { lane: 3.6, Ri: 6.0, tau: 0.12, th: 0.8 };
HX.R = HX.Ri + HX.lane / 2;              // 차로 중심 반경 7.8 m
HX.Rw = HX.Ri + HX.lane + 0.1;           // 바깥 벽 안쪽 면
HX.Rt = HX.Rw + 0.3;                     // 바깥 벽 바깥 면 (탑 반경)
HX.Rc = HX.Ri - 0.1;                     // 가운데 기둥
HX.cx = -(HX.Rt + 0.1);                  // 탑 중심 x — 바깥 면이 건물 서쪽 벽에 닿는다
HX.half = 1.8;                           // 연결로 한쪽 차로 중심 (출입구 가운데에서)
HX.d = (HX.R * Math.sin(HX.th) - HX.half) / Math.cos(HX.th);   // 출입구 안쪽 꺾임점 ~ 나선 합류점
HX.minD = 58;                            // 두 탑이 남북으로 나란히 · 연결로 분기점이 통로 모서리를 피하게

/* ---------- 폴리라인 ---------- */
/** 모서리마다 반경 r 의 원호를 넣은 경로를 촘촘히 샘플링한다 */
function filletPath(corners, r, step) {
  step = step || 0.25;
  const X = [], Y = [];
  const push = (x, y) => {
    const n = X.length;
    if (n && Math.hypot(x - X[n - 1], y - Y[n - 1]) < 1e-6) return;
    X.push(x); Y.push(y);
  };
  const line = (x0, y0, x1, y1) => {
    const L = Math.hypot(x1 - x0, y1 - y0), k = Math.max(1, Math.ceil(L / step));
    for (let i = 1; i <= k; i++) push(x0 + (x1 - x0) * i / k, y0 + (y1 - y0) * i / k);
  };
  push(corners[0][0], corners[0][1]);
  let cx = corners[0][0], cy = corners[0][1];
  for (let i = 1; i < corners.length - 1; i++) {
    const [px, py] = corners[i];
    const [nx, ny] = corners[i + 1];
    let d1x = px - cx, d1y = py - cy; const l1 = Math.hypot(d1x, d1y); d1x /= l1; d1y /= l1;
    let d2x = nx - px, d2y = ny - py; const l2 = Math.hypot(d2x, d2y); d2x /= l2; d2y /= l2;
    const cross = d1x * d2y - d1y * d2x, dot = d1x * d2x + d1y * d2y;
    const th = Math.atan2(cross, dot);                   // 회전각 (+ 좌회전)
    if (Math.abs(th) < 1e-4) { line(cx, cy, px, py); cx = px; cy = py; continue; }
    const t = Math.min(r * Math.tan(Math.abs(th) / 2), l1, l2 * 0.999);
    const rr = t / Math.tan(Math.abs(th) / 2);
    const ax = px - d1x * t, ay = py - d1y * t;
    line(cx, cy, ax, ay);
    const sg = th > 0 ? 1 : -1;
    const ox = ax - d1y * rr * sg, oy = ay + d1x * rr * sg;   // 원호 중심 (진행 방향 왼쪽/오른쪽)
    const a0 = Math.atan2(ay - oy, ax - ox);
    const k = Math.max(2, Math.ceil(Math.abs(th) * rr / step));
    for (let j = 1; j <= k; j++) {
      const a = a0 + th * j / k;
      push(ox + rr * Math.cos(a), oy + rr * Math.sin(a));
    }
    cx = px + d2x * t; cy = py + d2y * t;
  }
  const last = corners[corners.length - 1];
  line(cx, cy, last[0], last[1]);
  return { X, Y };
}

/** 촘촘한 점열을 일정 간격으로 다시 뽑고 누적거리 · 방위 · 곡률반경을 붙인다 */
function resample(X, Y, s0, s1, step) {
  const n = X.length, S = new Float64Array(n);
  for (let i = 1; i < n; i++) S[i] = S[i - 1] + Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1]);
  if (s0 == null) s0 = 0;
  if (s1 == null) s1 = S[n - 1];
  const L = s1 - s0, m = Math.max(2, Math.round(L / (step || 0.5)) + 1);
  const ox = new Float32Array(m), oy = new Float32Array(m);
  let j = 0;
  for (let i = 0; i < m; i++) {
    const s = s0 + L * i / (m - 1);
    while (j < n - 2 && S[j + 1] < s) j++;
    const t = clamp((s - S[j]) / ((S[j + 1] - S[j]) || 1), 0, 1);
    ox[i] = X[j] + (X[j + 1] - X[j]) * t; oy[i] = Y[j] + (Y[j + 1] - Y[j]) * t;
  }
  return { x: ox, y: oy, len: L };
}
function polyLen(X, Y) { let L = 0; for (let i = 1; i < X.length; i++) L += Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1]); return L; }

/** 경사로 종단 — 시작과 끝은 기울기가 선형으로 늘고 주는 완화구간 (u: 0~1 -> 0~1) */
function rampProfile(u, tau) {
  u = clamp(u, 0, 1);
  const m = 1 / (1 - tau);
  if (u < tau) return m * u * u / (2 * tau);
  if (u > 1 - tau) return 1 - m * (1 - u) * (1 - u) / (2 * tau);
  return m * (tau / 2 + (u - tau));
}

/* ---------- 주행망 ---------- */
class PNode {
  constructor(id, x, y, z, level) { this.id = id; this.x = x; this.y = y; this.z = z; this.level = level; this.ins = []; this.outs = []; this.res = null; }
  get merge() { return this.ins.length > 1; }
}

class PEdge {
  constructor(id, kind, level, x, y, zf) {
    this.id = id; this.kind = kind; this.level = level;
    const m = x.length;
    this.n = m; this.x = x; this.y = y;
    this.z = new Float32Array(m); this.h = new Float32Array(m); this.vc = new Float32Array(m);
    let L = 0; for (let i = 1; i < m; i++) L += Math.hypot(x[i] - x[i - 1], y[i] - y[i - 1]);
    this.len = L; this.step = L / (m - 1);
    for (let i = 0; i < m; i++) {
      const a = Math.max(0, i - 1), b = Math.min(m - 1, i + 1);
      this.h[i] = Math.atan2(y[b] - y[a], x[b] - x[a]);
      this.z[i] = zf ? zf(x[i], y[i], i / (m - 1)) : 0;
    }
    // 곡률 제한속도 — 1.0 m/s² 남짓의 횡가속도 (주차장 서행)
    for (let i = 0; i < m; i++) {
      const a = Math.max(0, i - 3), b = Math.min(m - 1, i + 3);
      const dh = Math.abs(wrapPi(this.h[b] - this.h[a])), ds = (b - a) * this.step;
      const R = dh > 1e-3 ? ds / dh : 1e9;
      this.vc[i] = Math.min(30, Math.sqrt(1.1 * R));
    }
    this.from = null; this.to = null;
    this.cars = [];          // 이 간선 위를 달리는 차 (앞범퍼 기준)
    this.hunt = 0; this.sortT = -1; this.two = this.rings = this.bb = undefined;      // 나중에 채우는 칸 — 모양을 한 가지로 (park.js PCar 와 같은 까닭)
    this.blk = [];           // 막힌 구간 [{s0, s1, own}] — 주차 · 출차 조작, 차단기
    this.stalls = [];
    this.vmax = 3.0;
    this.gate = null;
  }
  /** s 에서의 점 (보간). 범위를 벗어나면 끝 접선으로 연장한다 */
  at(s, out) {
    out = out || {};
    const m = this.n;
    if (s <= 0 || s >= this.len) {
      const e = s <= 0 ? 0 : m - 1, d = s <= 0 ? s : s - this.len;
      const h = this.h[e];
      out.x = this.x[e] + Math.cos(h) * d; out.y = this.y[e] + Math.sin(h) * d; out.z = this.z[e]; out.h = h;
      return out;
    }
    const f = s / this.step, i = Math.min(m - 2, f | 0), t = f - i;
    out.x = this.x[i] + (this.x[i + 1] - this.x[i]) * t;
    out.y = this.y[i] + (this.y[i + 1] - this.y[i]) * t;
    out.z = this.z[i] + (this.z[i + 1] - this.z[i]) * t;
    out.h = this.h[i] + wrapPi(this.h[i + 1] - this.h[i]) * t;
    return out;
  }
  vcAt(s) { return this.vc[clamp(Math.round(s / this.step), 0, this.n - 1)]; }
  /** 점을 이 간선에 투영 -> {s, d} */
  project(px, py) {
    let best = 1e9, bi = 0;
    for (let i = 0; i < this.n; i++) {
      const d = (this.x[i] - px) ** 2 + (this.y[i] - py) ** 2;
      if (d < best) { best = d; bi = i; }
    }
    return { s: bi * this.step, d: Math.sqrt(best) };
  }
}

/* ---------- 주차장 ---------- */
/**
 * @param cfg {W, D, U(지상 층수), B(지하 층수), seed}
 */
function buildGarage(cfg) {
  /* 남 · 북 가장자리 주차열을 둘지는 면이 많은 쪽으로 정한다.
     ★ 세로가 45 m 를 넘으면 무조건 두던 때는 세로를 44 → 46 m 로 키우자 290 → 254 면으로 줄었다 */
  const D = Math.max(MIN_D, cfg.ramp === 'helix' ? HX.minD : 0, +cfg.D || 0);
  // 가장자리 열을 두면 경사로가 그만큼 짧아져, 세로 46 m 아래에서는 17 % 를 넘는다
  const E = D - 2 * PK.stallL >= MIN_D ? layoutGarage(cfg, D, PK.stallL) : null;
  const A = E && (D > 60 || cfg.lanes === 2) ? null : layoutGarage(cfg, D, 0);      // 60 m 를 넘으면 늘 가장자리 열을 두는 쪽이 많다
  const G = !A || (E && E.stalls.length >= A.stalls.length) ? E : A;
  if (!cfg.est) { buildConflicts(G); findRings(G); }  // 면 수만 셀 때(설정 창)는 건너뛴다
  return G;
}
function layoutGarage(cfg, D, e) {
  const G = { cfg, nodes: [], edges: [], stalls: [], levels: [], columns: [], arrows: [] };
  const H = PK.H, r = PK.r;
  const U = cfg.U | 0, B = cfg.B | 0;
  const NL = Math.max(1, (U > 0 ? U : 1) + B);       // 지상 주차가 없어도 G(지면 광장)는 있다
  /* 층간 이동 — 'straight' 평행 직선 경사로(분리형) · 'helix' 꼬불이(건물 밖 나선 탑) — HX 참고.
     꼬불이면 경사로 칸은 층의 순환로를 닫는 남쪽 방향 평탄 통로 하나만 남는다 */
  const helix = cfg.ramp === 'helix' && NL > 1;
  const RW = PK.RW, xa = PK.xa, xb = PK.xb;
  const W = gridW(cfg.W);
  G.W = W; G.D = D; G.U = U; G.B = B; G.NL = NL; G.H = H;
  G.RW = RW; G.xa = xa; G.xb = xb; G.rampType = helix ? 'helix' : 'straight';
  const yb = e + 3, yt = D - e - 3;
  const y_rt = yt - r, y_rb = yb + r, Lr = y_rt - y_rb;
  const tau = Math.min(0.18, 3 / Lr);
  G.e = e; G.yb = yb; G.yt = yt; G.y_rt = y_rt; G.y_rb = y_rb; G.Lr = Lr;
  G.grade = H / Lr / (1 - tau);                      // 최대 종단경사
  if (helix) {
    // 상행 탑 A 는 북쪽, 하행 탑 B 는 남쪽 — 서쪽 통로의 분기 · 합류점이 통로 모서리(반경 r)를 피하게
    const off = 4.5 + HX.half + r;
    G.hx = { R: HX.R, Ri: HX.Ri, Rw: HX.Rw, Rt: HX.Rt, Rc: HX.Rc, L: xb, A: { x: HX.cx, y: yt - off }, B: { x: HX.cx, y: yb + off } };
    G.Lr = HX.R * (2 * Math.PI - 2 * HX.th);       // 한 층 오르내리는 나선 길이 (나머지는 평탄 착지부)
    G.grade = H / G.Lr / (1 - HX.tau);
  }
  G.gIdx = B;                                        // 지면층 번호
  for (let i = 0; i < NL; i++) {
    const rel = i - B;
    const name = rel < 0 ? 'B' + (-rel) : (rel + 1) + 'F';
    G.levels.push({ i, z: rel * H, name, park: !(rel === 0 && U === 0), under: rel < 0, roof: i === NL - 1 && rel >= 0 });
  }
  // 통로 배치 (y 방향 통로)
  const n = gridN(cfg.W);
  const xi = []; for (let j = 0; j < n; j++) xi.push(RW + 8 + PK.modW * j);
  const xf = xi[n - 1];
  G.xi = xi; G.xf = xf;
  // 진입로 · 진출로 (G 층 남쪽)
  const xe = xf, xx = xf - 4;
  G.xe = xe; G.xx = xx;
  const gateY = Math.min(-2, yb - r - 1.2);
  G.gateY = gateY;

  let nid = 0, eid = 0;
  const node = (x, y, z, lv) => { const o = new PNode(nid++, x, y, z, lv); G.nodes.push(o); return o; };
  const link = (ed, a, b) => { ed.from = a; ed.to = b; a.outs.push(ed); b.ins.push(ed); };
  const addEdge = (kind, level, X, Y, s0, s1, zf, vmax) => {
    const rs = resample(X, Y, s0, s1, 0.5);
    const ed = new PEdge(eid++, kind, level, rs.x, rs.y, zf);
    ed.vmax = vmax; G.edges.push(ed); return ed;
  };
  const zLv = (i) => G.levels[i].z;

  const hasA = (i) => i < NL - 1;   // 이 층에서 올라가는 경사로
  const hasB = (i) => i > 0;        // 이 층에서 내려가는 경사로
  G.loops = [];
  // 층마다 순환로 노드
  const lvN = [];
  for (let i = 0; i < NL; i++) {
    const L = G.levels[i], z = L.z, isG = i === B;
    /* 아래 횡단통로의 합류점 — 아래층에서 올라온 A (i>0), 위층에서 내려온 B (i<NL-1).
       층이 하나뿐이면 경사로 칸의 평탄 회차로가 A 자리를 쓴다 */
    const merges = [];
    if (helix) merges.push({ x: xb + r, k: 'W' });
    else {
      if (i > 0 || NL === 1) merges.push({ x: xa + r, k: 'A' });
      if (i < NL - 1) merges.push({ x: xb + r, k: 'B' });
    }
    if (L.park) for (let j = 1; j < n - 1; j++) merges.push({ x: xi[j] + r, k: 'a' + j });
    merges.sort((p, q) => p.x - q.x);
    const diverges = [];   // 위 횡단통로 (서쪽으로 가며 만나는 순)
    if (L.park) for (let j = n - 2; j >= 1; j--) diverges.push({ x: xi[j] + r, k: 'a' + j });
    if (helix) diverges.push({ x: xb + r, k: 'W' });
    else {
      if (hasB(i)) diverges.push({ x: xb + r, k: 'B' });
      if (hasA(i) || NL === 1) diverges.push({ x: xa + r, k: 'A' });
    }
    const xs = merges[0].x, xend = diverges[diverges.length - 1].x;
    const path = filletPath([[xs, yb], [xf, yb], [xf, yt], [xend, yt]], r);
    const Ltot = polyLen(path.X, path.Y);
    // 분기 · 합류 위치 (경로 위 거리)
    const marks = [];
    for (const m of merges) if (m.x > xs + 0.01) marks.push({ s: m.x - xs, kind: 'm', k: m.k });
    if (L.park) {            // 북쪽 지름길 통로 (첫 통로)
      marks.push({ s: (xi[0] - r) - xs, kind: 'd', k: 'a0' });
      marks.push({ s: Ltot - ((xi[0] - r) - xend), kind: 'm', k: 'a0' });
    }
    if (isG) {
      marks.push({ s: (xx - r) - xs, kind: 'd', k: 'X' });
      marks.push({ s: (xf - r - xs) + Math.PI / 2 * r, kind: 'm', k: 'E' });
    }
    for (const d of diverges) if (d.x > xend + 0.01) marks.push({ s: Ltot - (d.x - xend), kind: 'd', k: d.k });
    marks.sort((p, q) => p.s - q.s);
    const nStart = node(xs, yb, z, i);
    const nEnd = node(xend, yt, z, i);
    const byKey = { ['m' + merges[0].k]: nStart, ['d' + diverges[diverges.length - 1].k]: nEnd };
    let prevN = nStart, prevS = 0;
    const segs = [];
    for (const mk of marks) {
      const p = resample(path.X, path.Y, mk.s, mk.s, 0.5);
      const nd = node(p.x[0], p.y[0], z, i);
      byKey[mk.kind + mk.k] = nd;
      const ed = addEdge('loop', i, path.X, path.Y, prevS, mk.s, () => z, 3.3);
      link(ed, prevN, nd); segs.push(ed);
      prevN = nd; prevS = mk.s;
    }
    const edLast = addEdge('loop', i, path.X, path.Y, prevS, Ltot, () => z, 3.3);
    link(edLast, prevN, nEnd); segs.push(edLast);
    lvN.push(byKey);
    G.loops.push({ path, segs, xs, xend, Ltot });
  }
  // 통로 (위 -> 아래)
  G.aisles = [];
  for (let i = 0; i < NL; i++) {
    if (!G.levels[i].park) continue;
    const z = zLv(i);
    for (let j = 0; j < n - 1; j++) {
      const p = j === 0
        ? filletPath([[xi[j] - r, yb], [xi[j], yb], [xi[j], yt], [xi[j] - r, yt]], r)
        : filletPath([[xi[j] + r, yt], [xi[j], yt], [xi[j], yb], [xi[j] + r, yb]], r);
      const ed = addEdge('aisle', i, p.X, p.Y, 0, null, () => z, 2.8);
      link(ed, lvN[i]['da' + j], lvN[i]['ma' + j]);
      if (j === 0) ed.north = true;
      G.aisles.push(ed);
    }
  }
  // 경사로
  G.ramps = [];
  if (helix) buildHelix(G, lvN, node, link, addEdge);
  else for (let i = 0; i < NL; i++) {
    const z0 = zLv(i);
    if (hasA(i)) {
      const p = filletPath([[PK.xa + r, yt], [PK.xa, yt], [PK.xa, yb], [PK.xa + r, yb]], r);
      const ed = addEdge('rampA', i, p.X, p.Y, 0, null, (x, y) => z0 + H * rampProfile((y_rt - y) / Lr, tau), 3.0);
      link(ed, lvN[i].dA, lvN[i + 1].mA);
      ed.up = true; G.ramps.push(ed);
    }
    if (hasB(i)) {
      const p = filletPath([[PK.xb + r, yt], [PK.xb, yt], [PK.xb, yb], [PK.xb + r, yb]], r);
      const ed = addEdge('rampB', i, p.X, p.Y, 0, null, (x, y) => z0 - H * rampProfile((y_rt - y) / Lr, tau), 3.0);
      link(ed, lvN[i].dB, lvN[i - 1].mB);
      ed.up = false; G.ramps.push(ed);
    }
  }
  if (NL === 1) {      // 단층 — 경사로 칸을 평탄한 회차로로 쓴다
    const p = filletPath([[PK.xa + r, yt], [PK.xa, yt], [PK.xa, yb], [PK.xa + r, yb]], r);
    const ed = addEdge('loop', 0, p.X, p.Y, 0, null, () => 0, 3.0);
    link(ed, lvN[0].dA, lvN[0].mA);
    ed.flatReturn = true;
  }
  // 도로 (서행 차로) · 진입로 · 진출로
  const ys = PK.ys, gi = B;
  const xR = W + 140, xL = -140;
  const nS0 = node(xR, ys, 0, -1), nSe = node(xe + r, ys, 0, -1), nSx = node(xx - r, ys, 0, -1), nS1 = node(xL, ys, 0, -1);
  const st = (xa_, xb_) => { const p = filletPath([[xa_, ys], [xb_, ys]], r, 1); return p; };
  let p = st(xR, xe + r);
  const sA = addEdge('street', -1, p.X, p.Y, 0, null, () => 0, 12.5); link(sA, nS0, nSe);
  p = st(xe + r, xx - r);
  const sB = addEdge('street', -1, p.X, p.Y, 0, null, () => 0, 11); link(sB, nSe, nSx);
  p = st(xx - r, xL);
  const sC = addEdge('street', -1, p.X, p.Y, 0, null, () => 0, 12.5); link(sC, nSx, nS1);
  G.street = [sA, sB, sC];
  G.streetIn = sA; G.streetOut = sC;
  const mkGate = (ed, x, kind, y) => { ed.gate = { s: ed.project(x, y == null ? gateY : y).s, kind, busy: null, t: 0, open: null, lift: 0 }; };
  const lanes = cfg.lanes === 2 && e > 0 ? 2 : 1;       // 가장자리 열이 없으면 순환로가 벽에 붙어 두 갈래로 벌릴 자리가 없다
  G.lanes = lanes; G.gated = [];
  const pE = filletPath([[xe + r, ys], [xe, ys], [xe, yb + r]], r);
  const pX = filletPath([[xx - r, yb], [xx, yb], [xx, ys], [xx - r, ys]], r);
  if (lanes === 1) {
    const ent = addEdge('entry', gi, pE.X, pE.Y, 0, null, () => 0, 3.0); link(ent, nSe, lvN[gi].mE);
    const ext = addEdge('exit', gi, pX.X, pX.Y, 0, null, () => 0, 3.0); link(ext, lvN[gi].dX, nSx);
    mkGate(ent, xe, 'in'); mkGate(ext, xx, 'out');
    G.entry = ent; G.exit = ext; G.entryEnd = ent.to;
    G.gated.push(ent, ext);
  } else {
    /* 차단기 둘 — 차단기 앞에서 진입로가 두 갈래로 벌어졌다 다시 모인다(톨게이트처럼).
       정산 시간이 출구 처리량을 정하므로 차로를 둘로 하면 처리량이 거의 두 배가 된다.
       둘째 차로는 입구는 동쪽, 출구는 서쪽으로 3.3 m 벌린다(서로 겹치지 않게).
       ★ 나란한 구간은 차 한 대(5.2 m)보다 길어야 한다 — 짧으면 두 차로의 차체가 닿아 한쪽이 못 지나간다 */
    const split = (P, x, ySp, yJn, dx, kind, n0, n1) => {
      const L = polyLen(P.X, P.Y);
      const sAt = (yy) => { let best = 0, bd = 1e9; let acc = 0; for (let i = 1; i < P.X.length; i++) { acc += Math.hypot(P.X[i] - P.X[i - 1], P.Y[i] - P.Y[i - 1]); const d = Math.abs(P.X[i] - x) + Math.abs(P.Y[i] - yy); if (d < bd) { bd = d; best = acc; } } return best; };
      const s0 = sAt(ySp), s1 = sAt(yJn);
      const ndS = node(x, ySp, 0, gi), ndJ = node(x, yJn, 0, gi);
      const pre = addEdge(kind, gi, P.X, P.Y, 0, s0, () => 0, 3.0); link(pre, n0, ndS);
      const l1 = addEdge(kind, gi, P.X, P.Y, s0, s1, () => 0, 3.0); link(l1, ndS, ndJ);
      const sg = Math.sign(yJn - ySp);
      const q = filletPath([[x, ySp], [x + dx, ySp + 4 * sg], [x + dx, yJn - 4 * sg], [x, yJn]], 4);
      const l2 = addEdge(kind, gi, q.X, q.Y, 0, null, () => 0, 3.0); link(l2, ndS, ndJ);
      const post = addEdge(kind, gi, P.X, P.Y, s1, L, () => 0, 3.0); link(post, ndJ, n1);
      // 차단기는 갈라진 곳에서 차 한 대 + 벌어지는 길이만큼 안쪽에 — 가까우면 기다리는 차 꽁무니가 옆 차로 입구를 막아 한 줄이나 마찬가지였다
      const gy = kind === 'entry' ? gateY + 1 : gateY - 3.5;
      mkGate(l1, x, kind === 'entry' ? 'in' : 'out', gy); mkGate(l2, x + dx, kind === 'entry' ? 'in' : 'out', gy);
      G.gated.push(l1, l2);
      return { pre, l1, l2, post };
    };
    const E = split(pE, xe, gateY - 8.5, gateY + 6, 3.3, 'entry', nSe, lvN[gi].mE);
    const X = split(pX, xx, gateY + 6, gateY - 8.5, -3.3, 'exit', lvN[gi].dX, nSx);
    G.entry = E.l1; G.exit = X.pre; G.entryEnd = E.post.to;
  }
  // 통과 차로 — 서행 차로 안쪽 같은 방향 차로 · 반대 방향 차로 (주차장과 무관)
  roadLanes(G, cfg, ys, xL, xR, nS1, (xa, ya, xb, yb, vmax) => {
    const q = filletPath([[xa, ya], [xb, yb]], r, 1);
    const e = addEdge('street', -1, q.X, q.Y, 0, null, () => 0, vmax);
    const n1 = node(xb, yb, 0, -1); link(e, node(xa, ya, 0, -1), n1);
    return { e, end: n1 };
  });

  // 계단 · 승강기 동 — 북쪽 벽 바깥, 동쪽 끝 통로 위 (모서리 근처는 주차면이 없어 걸어갈 틈이 있다)
  G.core = { x: xf, x0: xf - 3.2, x1: xf + 3.2, y0: D, y1: D + 5.6, doorY: D - 0.5 };
  placeStalls(G);
  for (const ed of G.edges) ed.stalls.sort((a, b) => a.s - b.s);
  G.parkEdges = G.edges.filter((ed) => ed.stalls.length);
  // 통로 진행방향 화살표
  for (const ed of G.edges) {
    if (ed.kind !== 'aisle' && ed.kind !== 'loop') continue;
    for (let s = 6; s < ed.len - 4; s += 14) {
      const q = ed.at(s);
      const k = clamp(Math.round(s / ed.step), 0, ed.n - 1);
      if (ed.vc[k] < 2.5) continue;              // 모서리 원호에는 그리지 않는다
      G.arrows.push({ x: q.x, y: q.y, z: q.z, h: q.h, level: ed.level });
    }
  }
  return G;
}

/** 꼬불이 — 층마다 (1) 서쪽 통로(남쪽으로 흐르는 평탄 통로, 순환로를 닫는다), (2) 탑마다 양방향 연결로.
    탑은 둘 다 시계 반대 방향으로 돈다: 출입구(탑의 동쪽 점) 남쪽 반에서 나오는 길이 갈라지고(X, -th),
    북쪽 반에서 들어오는 길이 합류한다(J, +th). 우측통행 — 들어가는 차는 연결로 북쪽 반, 나오는 차는 남쪽 반.
    ★ 나오는 길(X)이 들어오는 길(J)보다 앞이라, 탑에 든 차는 한 바퀴를 돌아야 다음 층 출입구에 닿는다 —
      같은 층으로 되돌아 나오는 지름길이 생기지 않는다(출입구 한 점에 둘을 붙였을 때 찾는 차가 몰려 엉켰다).
    탑 안: J_k → X_{k±1} 가 한 층 오르내리는 나선(2π − 2th), X_k → J_k 는 출입구 앞 평탄 착지부 */
function buildHelix(G, lvN, node, link, addEdge) {
  const { NL, H, yb, yt } = G, r = PK.r, hx = G.hx, R = hx.R, L = hx.L, th = HX.th, hf = HX.half, d = HX.d;
  const ang = (c, a) => [c.x + R * Math.cos(a), c.y + R * Math.sin(a)];
  const arc = (c, a0, sweep) => {
    const X = [], Y = [], k = Math.ceil(Math.abs(sweep) * R / 0.25);
    for (let j = 0; j <= k; j++) { const a = a0 + sweep * j / k; X.push(c.x + R * Math.cos(a)); Y.push(c.y + R * Math.sin(a)); }
    return { X, Y };
  };
  const pcX = (c) => ang(c, th)[0] + Math.sin(th) * d;     // 출입구 안쪽 꺾임점 x (들 · 날 같다)
  const edge = (kind, lv, P, a, b, zf, tw, flags) => {
    const ed = addEdge(kind, lv, P.X, P.Y, 0, null, zf, 3.0);
    link(ed, a, b); ed.tower = tw; ed.up = tw === 'A'; Object.assign(ed, flags || {}); G.ramps.push(ed); return ed;
  };
  const T = { A: { c: hx.A, J: [], X: [] }, B: { c: hx.B, J: [], X: [] } };
  G.hxIn = [];                                   // 층마다 들어갈 수 있는 탑 { A, B }
  for (let k = 0; k < NL; k++) {
    const z = G.levels[k].z;
    // 탑마다 이 층에 들어가는 길이 있나 (A: 위층이 있으면, B: 아래층이 있으면) · 나오는 길이 있나
    const has = { A: { in: k < NL - 1, out: k > 0 }, B: { in: k > 0, out: k < NL - 1 } };
    G.hxIn[k] = { A: has.A.in, B: has.B.in };
    for (const t of ['A', 'B']) {
      const c = T[t].c;
      T[t].J[k] = has[t].in ? node(...ang(c, th), z, k) : null;
      T[t].X[k] = has[t].out ? node(...ang(c, -th), z, k) : null;
    }
    // 서쪽 통로 — 위 횡단통로 끝(dW)에서 남쪽으로, 탑 연결로 분기 · 합류점으로 잘라 아래 횡단통로 시작(mW)까지
    const wl = filletPath([[L + r, yt], [L, yt], [L, yb], [L + r, yb]], r);
    const sAt = (y) => Math.PI / 2 * r + (yt - r - y);
    const marks = [];
    for (const t of ['A', 'B']) {
      const c = T[t].c;
      if (has[t].in) marks.push({ s: sAt(c.y + hf + r), t, k: 'd' });
      if (has[t].out) marks.push({ s: sAt(c.y - hf - r), t, k: 'm' });
    }
    marks.sort((p, q) => p.s - q.s);
    let prevN = lvN[k].dW, prevS = 0;
    const wn = {};
    for (const mk of marks) {
      const p = resample(wl.X, wl.Y, mk.s, mk.s, 0.5);
      const nd = node(p.x[0], p.y[0], z, k);
      const ed = addEdge('loop', k, wl.X, wl.Y, prevS, mk.s, () => z, 3.3); link(ed, prevN, nd); ed.westLane = true;
      wn[mk.k + mk.t] = nd; prevN = nd; prevS = mk.s;
    }
    const last = addEdge('loop', k, wl.X, wl.Y, prevS, polyLen(wl.X, wl.Y), () => z, 3.3); link(last, prevN, lvN[k].mW); last.westLane = true;
    // 연결로 (평탄) — 들어가는 길: 서쪽 통로에서 우회전 → 출입구 북쪽 반 → 우회전해 나선에 합류
    for (const t of ['A', 'B']) {
      const c = T[t].c, px = pcX(c), kind = t === 'A' ? 'rampA' : 'rampB';
      if (has[t].in) wn['d' + t].twIn = { t, ed: edge(kind, k, filletPath([[L, c.y + hf + r], [L, c.y + hf], [px, c.y + hf], ang(c, th)], r), wn['d' + t], T[t].J[k], () => z, t, { conn: true }) };
      if (has[t].out) edge(kind, k, filletPath([ang(c, -th), [px, c.y - hf], [L, c.y - hf], [L, c.y - hf - r]], r), T[t].X[k], wn['m' + t], () => z, t, { conn: true });
    }
  }
  // 탑 안 — 착지부(평탄)와 한 층씩 오르내리는 나선
  const sweep = 2 * Math.PI - 2 * th;
  for (let k = 0; k < NL; k++) {
    const z0 = G.levels[k].z;
    for (const t of ['A', 'B']) {
      const c = T[t].c, kind = t === 'A' ? 'rampA' : 'rampB';
      if (T[t].X[k] && T[t].J[k]) edge(kind, k, arc(c, -th, 2 * th), T[t].X[k], T[t].J[k], () => z0, t, { helix: true, landing: true });
      const k2 = t === 'A' ? k + 1 : k - 1;
      if (T[t].J[k] && k2 >= 0 && k2 < NL) {
        const dz = G.levels[k2].z - z0;
        edge(kind, k, arc(c, th, sweep), T[t].J[k], T[t].X[k2], (x, y, u) => z0 + dz * rampProfile(u, HX.tau), t, { helix: true });
      }
    }
  }
}

/** 바깥 도로 — 방향마다 cfg.road(1~3) 차로. 서행 차로(주차장 쪽 첫 차로)는 이미 있고 나머지는 통과 차만 다닌다.
    차로 하나가 3.3 m — 서쪽으로 가는 차로가 주차장 쪽, 그 너머 중앙선, 동쪽으로 가는 차로 */
function roadLanes(G, cfg, ys, xL, xR, curbEnd, mk) {
  const n = clamp(cfg.road | 0, 1, 3), LW = 3.3;
  G.road = n; G.thruW = [G.streetIn]; G.thruE = [];
  G.yFar = ys - LW * (2 * n - 1) - 1.7;              // 맞은편 길가 (보도가 시작하는 곳)
  G.yCenter = ys - LW * (n - 1) - 1.8;               // 중앙선
  const sinks = [curbEnd.id];
  for (let k = 1; k < n; k++) { const L = mk(xR, ys - LW * k, xL, ys - LW * k, 13.9); G.thruW.push(L.e); sinks.push(L.end.id); }
  for (let j = 0; j < n; j++) { const L = mk(xL, ys - LW * (n + j), xR, ys - LW * (n + j), j ? 13.9 : 12.5); G.thruE.push(L.e); sinks.push(L.end.id); }
  G.streetEB = G.thruE[0];
  G.sinks = new Set(sinks);
}

/* ---------- 주차면 · 기둥 ---------- */
/** 간선 ed 의 s 지점에서 앞뒤로 차로가 곧게 뻗은 거리 (이어지는 간선까지) — 조작을 시작 · 끝내는 자세가 놓일 자리 */
function straightRun(ed, s) {
  const h0 = ed.at(s).h, ok = (h) => Math.abs(wrapPi(h - h0)) < 0.02;
  const scan = (e, k, dir) => {                       // 간선의 표본(0.5 m)을 따라 방향이 바뀌는 곳까지
    let d = 0;
    for (let g = 0; g < 8 && d < 14; g++) {
      for (; dir > 0 ? k < e.n : k >= 0; k += dir) { if (!ok(e.h[k])) return d; d += e.step; if (d > 14) return d; }
      const nx = (dir > 0 ? e.to.outs : e.from.ins).find((q) => q.level === ed.level && (q.kind === 'loop' || q.kind === 'aisle') && ok(q.h[dir > 0 ? 1 : q.n - 2]));
      if (!nx) return d;
      e = nx; k = dir > 0 ? 0 : e.n - 1;
    }
    return d;
  };
  const k0 = Math.round(s / ed.step);
  const r = s - k0 * ed.step;
  return { lo: -scan(ed, k0, -1) - r, hi: scan(ed, k0, 1) - r };
}
/** 면 앞 X m (진행방향 +) 지점의 간선과 그 위 거리, 그리고 거기까지 곧게 이어진 간선 줄 [뒤 ~ 앞] */
function laneAt(st, X) {
  const same = (q, at) => q.level === st.level && (q.kind === 'loop' || q.kind === 'aisle') && Math.abs(wrapPi(q.at(at).h - st.ed.at(st.s).h)) < 0.03;
  const L = [st.ed];
  let e = st.ed, s = st.s + X;
  while (s > e.len) { const n = e.to.outs.find((q) => same(q, 0.3)); if (!n) break; s -= e.len; e = n; L.push(e); }
  while (s < 0) { const n = e.from.ins.find((q) => same(q, q.len - 0.3)); if (!n) break; e = n; s += e.len; L.unshift(e); }
  return { ed: e, s, list: L };
}

/**
 * 층마다 주차열을 채운다. 열 하나 = 통로 한쪽을 따라 늘어선 면 — 3 면마다 기둥, 코어에 가까운 끝에 장애인전용(폭 3.3 m).
 * 면마다 앞뒤로 곧은 거리(lo · hi)를 재 두어, 통로 끝 면은 들어갈 수 있는 방향(전면 · 후면)으로만 쓴다.
 */
function placeStalls(G) {
  const { D, NL, xi, xf, e, yb, yt } = G;
  const r = PK.r, sw = PK.stallW;
  let sid = 0;
  /** [a, b] 를 채운 면 [중심, 폭] 과 기둥. dis: 장애인전용 수 (end 쪽 끝부터) */
  const run = (a, b, dis, end) => {
    const cs = [], cols = [];
    let x = a, k = 0;
    const L = b - a;
    while (true) {
      const w = k < dis ? PK.disW : sw;
      if (x + w > a + L + 1e-6) break;
      cs.push([x + w / 2, w]); x += w; k++;
      const w2 = k < dis ? PK.disW : sw;
      if (k % 3 === 0 && x + PK.colW + w2 <= b + 1e-6) { cols.push(x + PK.colW / 2); x += PK.colW; }
    }
    // 남는 길이는 양 끝에 나눈다
    const sh = (b - x) / 2, f = (q) => (end < 0 ? q + sh : a + b - q - sh);
    return { cs: cs.map(([c, w]) => [f(c), w]), cols: cols.map(f) };
  };
  const mk = (level, cx, cy, nx, ny, w) => {
    const ox = cx - nx * (PK.stallL / 2 + PK.aisle / 2), oy = cy - ny * (PK.stallL / 2 + PK.aisle / 2);
    let best = null, bd = 0.45;                       // 접하는 통로 간선
    for (const ed of G.lvEdges[level]) {
      const b = ed.bb || (ed.bb = [Math.min(...ed.x) - 1, Math.max(...ed.x) + 1, Math.min(...ed.y) - 1, Math.max(...ed.y) + 1]);
      if (ox < b[0] || ox > b[1] || oy < b[2] || oy > b[3]) continue;
      const pr = ed.project(ox, oy);
      if (pr.d < bd) { bd = pr.d; best = { ed, s: pr.s }; }
    }
    if (!best) return false;
    // 진입 완충 — 입구가 순환로에 닿는 곳에서 throat m 안에는 면을 두지 않는다 (들어오자마자 주차하는 차가 입구를 막지 않게)
    const th = +G.cfg.throat || 0, en = G.entryEnd;
    if (th > 0 && en && en.level === level && Math.hypot(cx - en.x, cy - en.y) < th) return false;
    const ed = best.ed, h = ed.at(best.s).h;
    if (Math.abs(Math.cos(h) * nx + Math.sin(h) * ny) > 0.02) return false;       // 모서리 원호 — 돌면서 넣을 수 없다
    // ★ 간선 끝을 조금 넘는 면의 s 를 끝으로 자르면 안 된다 — 나온 차가 그만큼(0.4 m) 튀었다
    const s = best.s + (ox - ed.at(best.s).x) * Math.cos(h) + (oy - ed.at(best.s).y) * Math.sin(h), sc = clamp(s, 0, ed.len);
    const run0 = straightRun(ed, sc), lo = run0.lo + sc - s, hi = run0.hi + sc - s;
    // 후면주차(지나쳐 선 뒤 후진)는 앞으로 6.2 m, 전면주차는 뒤로 3.7 m 가 곧아야 한다 (승용 · SUV 기준 — 차마다 다시 본다)
    const out = hi >= 6.2 && lo <= 0, inn = hi >= 0.3 && lo <= -3.7;
    if (!out && !inn) return false;
    const ax = Math.round(Math.cos(h)), ay = Math.round(Math.sin(h));
    const side = ax * ny - ay * nx > 0 ? 1 : -1;     // +1: 진행방향 왼쪽
    const st = { id: sid++, level, cx, cy, z: G.levels[level].z, nx, ny, ox, oy, ax, ay, side, ed, s, lo, hi, out, in: inn, w, state: 'free', car: null, hdg: Math.atan2(ny, nx), type: w > sw ? 'dis' : 'gen', nb: [null, null], next: null, kc: undefined };
    ed.stalls.push(st); G.stalls.push(st);
    return st;
  };
  G.lvEdges = G.levels.map((L) => G.edges.filter((ed) => ed.level === L.i && (ed.kind === 'loop' || ed.kind === 'aisle') && !ed.flatReturn && !ed.westLane));
  const m = 0.35;                                     // 가로지르는 통로와 첫 면 사이
  for (let i = 0; i < NL; i++) {
    if (!G.levels[i].park) continue;
    const isG = i === G.gIdx, loop = G.loops[i];
    /** 열 하나 — 진행 순서대로 놓고 이웃을 잇는다 (이웃이 비었는지에 따라 조작이 달라진다) */
    const row = (R, f) => {
      let prev = null;
      const L = R.cs.slice().sort((p, q) => p[0] - q[0]);
      for (const [c, w] of L) {
        const s = f(c, w) || null;
        if (s && prev) {                              // nb[0] 상류 쪽 이웃 · nb[1] 하류 쪽 이웃
          const fw = prev.ax * (s.ox - prev.ox) + prev.ay * (s.oy - prev.oy) > 0;
          prev.nb[fw ? 1 : 0] = s; s.nb[fw ? 0 : 1] = prev;
        }
        prev = s;
      }
    };
    // 층의 장애인전용 수 — 전체의 3 % (장애인등편의법 시행령 별표 2). 코어(북동쪽)에 가장 가까운 열 끝에 둔다
    // ★ 세로가 아니라 남북 열의 면 수로 정한다 — 넓은 구획이 하나 느는 때가 남북 열이 한 면씩 느는 때와 겹쳐야, 세로를 키웠는데 면이 주는 일이 없다
    const ry = run(yb + 3 + m, yt - 3 - m, 0, -1), hor = e > 0 ? Math.max(0, xf - r - loop.xend) / 2.7 * 2 : 0;
    const nDis = Math.max(1, Math.round((ry.cs.length * 2 * xi.length + hor) * 0.03));
    // 남북 통로 양옆
    const rE = e > 0 ? ry : run(yb + 3 + m, yt - 3 - m, nDis, 1);
    xi.forEach((x, j) => {
      row(ry, (c, w) => mk(i, x - 5.5, c, -1, 0, w));
      row(j === xi.length - 1 ? rE : ry, (c, w) => mk(i, x + 5.5, c, 1, 0, w));
      for (const c of ry.cols) G.columns.push({ x: x - 8, y: c, level: i });      // 기둥 — 등을 맞댄 두 열 사이 · 서쪽 벽
    });
    for (const c of rE.cols) G.columns.push({ x: xf + 8, y: c, level: i });
    // 남 · 북 가장자리 열
    if (e > 0) {
      const x1 = isG ? G.xx - r - 1.4 : xf - 1.5, n = run(G.RW + 0.3, xf - r + 1.0, nDis, 1), so = run(G.RW + 0.3, x1, 0, -1);
      row(n, (c, w) => mk(i, c, D - e / 2, 0, 1, w));
      row(so, (c, w) => mk(i, c, e / 2, 0, -1, w));
      for (const c of n.cols) G.columns.push({ x: c, y: D - 0.3, level: i });
      for (const c of so.cols) G.columns.push({ x: c, y: 0.3, level: i });
    }
  }
  /* 나머지 전용 구획 — 전기차 충전 5 % (코어에 가까운 순, 친환경자동차법), 경형 10 % (고르게 흩어).
     경형 구획은 크기를 일반형과 같게 두고 표시와 이용 규칙만 다르다 */
  for (let i = 0; i < NL; i++) {
    const all = G.stalls.filter((s) => s.level === i), ss = all.filter((s) => s.type === 'gen');
    if (!ss.length) continue;
    const d = (s) => Math.hypot(s.cx - xf, s.cy - D);
    ss.sort((a, b) => d(a) - d(b));
    const nEv = Math.max(1, Math.round(all.length * 0.05)), nMini = Math.round(all.length * 0.10);
    for (let k = 0; k < nEv && k < ss.length; k++) ss[k].type = 'ev';
    const rest = ss.slice(nEv), step = rest.length / Math.max(1, nMini);
    for (let k = 0; k < nMini && rest.length; k++) rest[Math.floor(k * step + step * 0.5) % rest.length].type = 'mini';
  }
}

/* ---------- 순환 고리 ---------- */
/**
 * 한 바퀴 돌아 제자리로 오는 길들 — 층 안의 고리(순환로 + 통로)와 층을 오르내리는 고리(오르막 → 위층 → 내리막 → 아래층).
 * 고리가 차로 꽉 차면 아무도 못 움직이므로(고리 교착), 밖에서 들어오는 차는 빈자리가 남을 때만 들인다 — park.js ringFull.
 */
function findRings(G) {
  G.rings = [];
  const seen = new Set(), add = (L) => {
    const key = L.map((e) => e.id).sort((a, b) => a - b).join();
    if (seen.has(key)) return; seen.add(key);
    const R = { edges: L, cap: Math.floor(L.reduce((a, e) => a + e.len, 0) / 6.6) };
    G.rings.push(R);
    for (const e of L) (e.rings || (e.rings = [])).push(R);
  };
  const inside = (e) => e.kind === 'loop' || e.kind === 'aisle' || e.kind === 'rampA' || e.kind === 'rampB';
  for (const e0 of G.edges) {
    if (!inside(e0)) continue;
    const flat = e0.kind === 'loop' || e0.kind === 'aisle', ok = (e) => (flat ? e.level === e0.level && (e.kind === 'loop' || e.kind === 'aisle') : inside(e));
    // 거리순으로 가장 짧은 되돌아오는 길 (다익스트라 — 노드가 적어 단순하게)
    const dist = new Map([[e0.to, 0]]), prev = new Map(), open = [e0.to], done = new Set();
    while (open.length) {
      let bi = 0; for (let i = 1; i < open.length; i++) if (dist.get(open[i]) < dist.get(open[bi])) bi = i;
      const u = open.splice(bi, 1)[0]; if (done.has(u)) continue; done.add(u);
      if (u === e0.from || dist.get(u) > 420) break;
      for (const e of u.outs) if (ok(e)) { const d = dist.get(u) + e.len; if (d < (dist.has(e.to) ? dist.get(e.to) : Infinity)) { dist.set(e.to, d); prev.set(e.to, e); open.push(e.to); } }
    }
    if (!done.has(e0.from) || (e0.from !== e0.to && !prev.has(e0.from))) continue;
    const L = [e0]; for (let u = e0.from; u !== e0.to; u = prev.get(u).from) L.push(prev.get(u));
    add(L);
  }
  /* ★ 가장 짧은 고리만 보면 모자란다 — 위층을 지름길이 아니라 둘레로 도는 긴 고리가 꽉 차 두 층이 통째로 멈췄다(업무시설 아침).
     경사로 한 쌍마다 두 층의 길(짧은 것부터 넷과 가장 긴 것)을 짝지어 모두 넣는다. 꼬불이는 층 출입이 탑 하나씩이라 위 것으로 된다 */
  if (G.hx) return;
  const ways = (from, to, lv) => {
    const out = [], go = (u, L, len) => {
      if (out.length > 60) return;
      if (u === to && L.length) { out.push({ L: L.slice(), len }); return; }
      for (const e of u.outs) if (e.level === lv && (e.kind === 'loop' || e.kind === 'aisle') && !L.some((x) => x === e || x.from === e.to)) { L.push(e); go(e.to, L, len + e.len); L.pop(); }
    };
    go(from, [], 0); out.sort((a, b) => a.len - b.len);
    return out.length > 5 ? out.slice(0, 4).concat(out[out.length - 1]) : out;
  };
  for (const A of G.edges) if (A.kind === 'rampA') for (const B of G.edges) {
    if (B.kind !== 'rampB' || B.from.level !== A.to.level || B.to.level !== A.from.level) continue;
    for (const p of ways(A.to, B.from, A.to.level)) for (const q of ways(B.to, A.from, A.from.level)) add([A, ...p.L, B, ...q.L]);
  }
}

/* ---------- 합류점의 충돌 구역 ---------- */
/**
 * 합류점마다, 들어오는 간선별로 '여기 서면 다른 길의 차와 닿지 않는' 거리 stop(노드까지 남은 앞범퍼 거리)을 잰다.
 * ★ 정지선을 노드 바로 앞에 두면 안 된다 — 두 길은 노드보다 4~7 m 앞에서 이미 차폭만큼 겹쳐, 기다리는 차를 본선 차가
 *   뚫고 지나갔다(움직이는 차의 33~89 % 가 한 번은 겹쳤다).
 * 가장 큰 차의 차체를 두 길에 0.5 m 마다 세워 보고 정한다. 길이 짧아 앞 노드까지 거슬러 올라가면 그 길도 따라간다.
 */
function buildConflicts(G) {
  const L = 5.15, W = 1.99, wb = 3.09, oh = 1.03, MAXD = 14, pad = 0.22;
  /** 노드에서 거슬러 오르는 길들 (간선 목록, 노드에 가까운 것부터) */
  const chains = (ed, need) => {
    const out = [];
    const go = (list, len) => {
      const e = list[list.length - 1];
      if (len >= need || !e.from.ins.length) { out.push(list); return; }
      for (const p of e.from.ins) if (!list.includes(p)) go(list.concat(p), len + p.len); 
    };
    go([ed], ed.len);
    return out;
  };
  const pt = (list, outE, d) => {                    // 노드까지 d m 남은 점 (음수면 지난 점)
    if (d < 0) { let o = outE, q = -d, g = 0; while (q > o.len && o.to.outs.length && g++ < 4) { q -= o.len; o = o.to.outs[0]; } return o.at(q); }
    let k = 0; while (d > list[k].len && k < list.length - 1) { d -= list[k].len; k++; }
    return list[k].at(list[k].len - d);
  };
  const pose = (list, outE, d) => {
    const f = pt(list, outE, d + oh), r = pt(list, outE, d + oh + wb), l = Math.hypot(f.x - r.x, f.y - r.y) || 1;
    return [(f.x + r.x) / 2, (f.y + r.y) / 2, (f.x - r.x) / l, (f.y - r.y) / l];
  };
  const memo = new Map();
  for (const nd of G.nodes) {
    nd.lock = { e: null, own: new Set(), wait: new Map() };
    if (nd.ins.length < 2) continue;
    nd.stop = new Map();
    const outE = nd.outs[0];
    if (!outE) continue;
    const C = nd.ins.map((e) => chains(e, MAXD + 6));
    // 층마다 같은 모양이 되풀이된다 — 길의 생김새가 같으면 한 번 잰 값을 쓴다
    const f1 = (q) => q.toFixed(1), key = C.map((l) => l.map((c) => c.map((e) => e.kind + f1(e.len) + f1(e.from.x) + ',' + f1(e.from.y)).join('<')).join(';')).join('|') + '>' + outE.kind + f1(outE.len) + f1(nd.x) + ',' + f1(nd.y);
    const done = memo.get(key);
    if (done) { nd.ins.forEach((e, a) => nd.stop.set(e, done.stop[a])); nd.zp = done.zp; continue; }
    nd.ins.forEach((e, a) => {
      let D = 0;
      for (const ce of C[a]) {
        const P = []; for (let d = 0; d <= MAXD; d += 0.5) P.push(pose(ce, outE, d));
        const occ = new Uint8Array(P.length + 4);
        nd.ins.forEach((f, b) => {
          if (a === b) return;
          for (const cf of C[b]) {
            const cut = cf.findIndex((x) => ce.includes(x));       // 갈라졌다 다시 만나는 길 — 갈라지기 전은 같은 줄이다
            const lim = cut < 0 ? MAXD : cf.slice(0, cut).reduce((q, x) => q + x.len, 0);
            for (let d = -L; d <= Math.min(MAXD, lim); d += 0.5) {
              const q = pose(cf, outE, d);
              for (let k = 0; k < P.length; k++) if (!occ[k] && boxPen(P[k][0], P[k][1], P[k][2], P[k][3], L / 2 + pad, W / 2 + pad, q[0], q[1], q[2], q[3], L / 2, W / 2) > 0) occ[k] = 1;
            }
          }
        });
        // 노드에서 거슬러 올라가며 처음 트이는 자리 — 더 위에서 다시 만나는 곳(차단기 두 차로가 갈라지는 목)은 이 합류와 상관없다
        let k = 0; while (k < P.length && (occ[k] || occ[k + 1] || occ[k + 2])) k++;
        D = Math.max(D, (k - 1) * 0.5);
      }
      nd.stop.set(e, D + 0.5);
    });
    // 충돌 구역 안에 놓일 수 있는 차체들 — 면의 조작이 이 구역을 쓰는지 볼 때 견준다
    nd.zp = [];
    nd.ins.forEach((e, a) => { for (const c of C[a]) for (let d = -L; d < nd.stop.get(e); d += 1) nd.zp.push(pose(c, outE, d)); });
    memo.set(key, { stop: nd.ins.map((e) => nd.stop.get(e)), zp: nd.zp });
  }
}

/** 최단경로 (간선 길이 + 경사로 가중) — from 노드에서 목표 간선까지 간선 목록 */
function routeTo(G, fromNode, goalEdge, forbidExit) {
  const N = G.nodes.length;
  const dist = new Float64Array(N).fill(Infinity), prev = new Array(N).fill(null);
  dist[fromNode.id] = 0;
  const open = [fromNode];
  const done = new Uint8Array(N);
  while (open.length) {
    let bi = 0; for (let i = 1; i < open.length; i++) if (dist[open[i].id] < dist[open[bi].id]) bi = i;
    const u = open[bi]; open[bi] = open[open.length - 1]; open.pop();
    if (done[u.id]) continue; done[u.id] = 1;
    for (const ed of u.outs) {
      if (ed === goalEdge) {
        const path = [ed]; let k = u;
        while (prev[k.id]) { path.push(prev[k.id]); k = prev[k.id].from; }
        return path.reverse();
      }
      if (forbidExit && (ed.kind === 'exit')) continue;
      if (ed.kind === 'street') continue;
      /* 줄이 보이는 통로는 피한다 — 간선 위 차 한 대마다 8 m 를 더한다. 오르는 차와 내려가는 차가
         같은 지름길에 몰려 서로의 경사로 입구를 막는 고리 교착을 줄인다 */
      const w = ed.len + (ed.kind === 'rampA' || ed.kind === 'rampB' ? 8 : 0) + (ed.north ? ed.cars.length * 8 : 0) + (ed.cars.some((c) => c.broken) ? 120 : 0);
      const v = ed.to;
      if (dist[u.id] + w < dist[v.id]) { dist[v.id] = dist[u.id] + w; prev[v.id] = ed; open.push(v); }
    }
  }
  return null;
}
