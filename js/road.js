/* =============================================================================
   road.js — 지형 / 평면선형 / 종단선형 / 구조물(교량·터널) / 인터체인지

   설계 근거
   - 평면선형: 직선 - 완화곡선(클로소이드) - 원곡선 - 완화곡선 - 직선.
     클로소이드는 곡률 k 가 거리 s 에 대해 선형으로 변하는 곡선이므로,
     곡률 프로파일 k(s) 를 구간별 선형으로 두는 것만으로 정확히 재현된다.
   - 최소곡선반경  R_min = V^2 / (127 (e + f))            (AASHTO Green Book / 도로구조규칙)
   - 편경사        e(R)  = e_max (2(R_min/R) - (R_min/R)^2)  (AASHTO Method 5 근사)
   - 완화곡선장    L_s   = 0.0214 V^3 / (R C),  C = 1.2 m/s^3 (횡가속 변화율 한계)
   - 종단선형: 안내선 평활 -> PVI 추출 -> 경사 4.2% 제한 -> 포물선 종단곡선 L = K·A
   - 구조물: 계획고와 원지반의 차(성토고/절토고)로 교량·터널을 자동 판정한다.
     실제 노선 설계에서 교량·터널이 놓이는 자리와 같은 논리다.
   ========================================================================== */
'use strict';

/* 설계속도 100 km/h 고속도로 표준 단면 */
const RoadStd = {
  Vd: 100,           // 설계속도 km/h
  laneW: 3.60,       // 차로폭 m
  shR: 3.00,         // 우측 길어깨(갓길) m
  shRnarrow: 1.25,   // 교량·터널의 축소 갓길 m
  shL: 1.00,         // 좌측 길어깨 m
  medHalf: 1.60,     // 중앙분리대 반폭 m
  barrierH: 0.85,    // 콘크리트 방호벽 높이 m
  maxGrade: 0.042,   // 최대 종단경사
  eMax: 0.06,        // 최대 편경사
  fMax: 0.12,        // 횡방향 미끄럼마찰계수 (V=100)
  fCom: 0.11,        // 곡선부에서 운전자가 감수하는 횡마찰 (주행 쾌적 한계)
  crown: 0.02,       // 직선부 횡단경사(배수구배)
  Kcrest: 60,        // 볼록 종단곡선 변화비 m/%
  Ksag: 45,          // 오목 종단곡선 변화비 m/%
  /* 터널 내공 — 타원 단면.
     노면 아래에서 잘린 타원이라, 노면 높이에서 필요한 폭을 확보하면서도
     중간 높이에서 가장 넓어지고 정점으로 좁아지는 실제 도로터널의 형태가 된다. */
  tunnelH: 7.9,      // 아치 정점 높이 m
  tunnelCz: 2.5,     // 타원 중심 높이 m (노면 기준) — 가장 넓어지는 높이
};
/* 연결로 단면 — ★ 본선 끝 차로와 같다: 차로 3.6 · 오른쪽 길어깨 3.0 · 왼쪽 1.0 m. 폭을 달리 두면 노즈에서 길 끝이 꺾이고 선이 어긋난다.
   반폭은 가장자리선 가운데(차로 끝)보다 0.22 m 밖이라 양쪽 길어깨에서 그만큼 뺀다 */
const RAMP_HALF = RoadStd.laneW / 2 + 0.22, RAMP_SH = RoadStd.shR - 0.22, RAMP_SH_IN = RoadStd.shL - 0.22;
RoadStd.Rmin = RoadStd.Vd * RoadStd.Vd / (127 * (RoadStd.eMax + RoadStd.fMax)); // ≈ 437 m

/** 바깥 길어깨를 좁히는 구조물인가 — 200 m 이하 다리는 길어깨를 그대로 잇는다 (render.js · terrain.js 가 같이 묻는다) */
const narrows = (st) => st.type !== 'bridge' || st.len > 200;

/* 인터체인지·휴게소 이름 재료 */
const PLACE = ['금호', '청계', '대덕', '운암', '서하', '북평', '신흥', '용마', '백현', '수산',
  '태봉', '옥천', '가평', '문경', '상주', '해평', '월성', '남원', '동곡', '오현',
  '삼포', '연화', '무흘', '장현', '초계'];

/** 지형 설정 — 사용자가 직접 정하는 세 축
    relief    : 산의 높이(기복)      0~100
    density   : 산이 들어찬 정도     0~100
    ruggedness: 사면이 날선 정도     0~100
    이 셋이 정해지면 노선 설계가 감당해야 할 지형 난이도가 정해지고,
    그에 맞춰 곡선반경·종단경사·구조물 판정 문턱이 자동으로 따라간다. */
const TerrainDefault = { relief: 55, density: 50, ruggedness: 50 };

/** 세 축을 하나의 지형 난이도 0~1 로 접는다.
    높이가 지배적이고(0.45), 밀도(0.32)·날카로움(0.23)이 뒤를 받친다. */
function terrainRoughness(t) {
  const r = clamp(t.relief / 100, 0, 1);
  const d = clamp(t.density / 100, 0, 1);
  const g = clamp(t.ruggedness / 100, 0, 1);
  return clamp(0.45 * r + 0.32 * d + 0.23 * g, 0, 1);
}

/** 지형 난이도로부터 노선 설계 상수를 유도한다.
    평지에서는 길게 뻗은 완만한 선형이, 산지에서는 최소반경에 가까운
    굽이진 선형이 나온다 — 실제 노선이 지형을 따라가는 방식 그대로다. */
function roadParamsFor(t) {
  const w = terrainRoughness(t);
  const w2 = w * w;
  return {
    rough: w,
    // 산지일수록 최소반경에 가까운 곡선을 쓴다 (설계기준 하한 437 m 는 넘지 않는다)
    minR: Math.max(RoadStd.Rmin * 1.06, 2600 - 2140 * w),
    maxR: 6000 - 4200 * w,
    // 곡선을 쓰는 데 드는 비용 — 산지에서는 곡선이 오히려 싸다
    curvPen: 11.5 - 9.6 * w,
    // 전체 진행방향을 지키려는 힘 — 산지에서는 크게 우회해도 된다
    headPen: 165 - 118 * w,
    // 토공량 가중 — 산지에서는 땅을 덜 건드리는 쪽이 훨씬 유리하다
    earthW: 0.75 + 1.85 * w,
    // 직선 구간 길이
    tanMin: 320 - 230 * w, tanMax: 900 - 640 * w,
    // 종단경사 한계 3.0% ~ 4.2%. 산지라고 경사를 키우지 않는다 —
    // 실제 설계도 중차량 등판을 위해 경사를 묶어 두고, 대신 산을 뚫고 골을 건넌다.
    // 이 제약이 곧 터널과 교량을 불러오는 힘이다.
    maxGrade: 0.030 + 0.012 * w,
    // 계획고 안내선 평활 폭 — 산지일수록 길게 잡아 능선과 계곡을 가로지른다
    guideSmooth: 380 + 250 * w,
    // 구조물 판정 문턱. 터널 쪽 문턱을 낮게 두어 능선은 뚫고 지나가게 한다
    brgFill: 13 + 7 * w, brgRun: 95 + 45 * w,
    tunCut: 13 + 4 * w, tunRun: 105 + 25 * w,
    // 최대 절·성토 (이보다 깊어지면 구조물 단가로 대체된다)
    earthCap: 13 + 9 * w2,
  };
}

/** 지형 고도장 (m)
    산줄기(저주파) + 능선(마루) + 잔주름 위에 하천 계곡을 파낸다.
    능선은 터널을, 계곡은 교량을 자연스럽게 불러온다 — 실제 노선에서 구조물이
    놓이는 자리가 바로 이 두 곳이다.
    relief 는 진폭을, density 는 마루가 차지하는 면적을, ruggedness 는
    사면의 날카로움(마루 폭이 좁아지고 계곡이 깊어지는 정도)을 정한다. */
function makeTerrain(seed, t) {
  t = t || TerrainDefault;
  const nA = makeNoise2D(new RNG(seed ^ 0x9e3779b9));
  const nB = makeNoise2D(new RNG((seed * 7 + 13) >>> 0));
  const nC = makeNoise2D(new RNG((seed * 31 + 101) >>> 0));
  const nD = makeNoise2D(new RNG((seed * 131 + 57) >>> 0));
  const nE = makeNoise2D(new RNG((seed * 977 + 401) >>> 0));

  const rel = clamp(t.relief / 100, 0, 1);
  const den = clamp(t.density / 100, 0, 1);
  const rug = clamp(t.ruggedness / 100, 0, 1);

  const ampBase = 14 + 178 * rel;                // 산줄기 진폭 14 ~ 192 m
  const ampRidge = 10 + 168 * rel;               // 마루 높이 10 ~ 178 m
  // 밀도가 높을수록 마루로 판정되는 문턱이 내려가 산이 촘촘해진다
  const ridgeThr = 0.40 - 0.34 * den;
  // 험준할수록 문턱에서 정상까지의 폭이 좁아 사면이 급해진다
  const ridgeSpan = 0.30 - 0.20 * rug;
  // 산이 촘촘할수록 산줄기 파장이 짧아진다
  const fMain = 1 / (4200 - 2000 * den);
  const fRidge = 1 / (2000 - 1050 * den);
  const valleyW = 0.070 - 0.045 * rug;           // 계곡 폭
  const valleyD = 14 + 78 * rel * (0.4 + 0.6 * rug);

  return function (x, y) {
    let z = nA(x, y, fMain, 4, 0.5) * ampBase;                       // 산줄기
    const rg = clamp((nB(x, y, fRidge, 3, 0.5) - ridgeThr) / ridgeSpan, 0, 1);
    z += rg * rg * (3 - 2 * rg) * ampRidge;                          // 마루
    // 이차 능선 — 큰 산의 어깨에서 갈라져 나온 줄기. 지형을 덜 단조롭게 한다
    const rg2 = clamp((nE(x, y, fRidge * 2.4, 2, 0.5) - 0.16) / 0.24, 0, 1);
    z += rg2 * rg2 * (3 - 2 * rg2) * ampRidge * 0.34 * (0.35 + 0.65 * rug);
    z += nC(x, y, 1 / 240, 2, 0.5) * (2.0 + 9.0 * rug);              // 잔주름
    z += nC(y * 0.7 - 400, x * 0.7 + 900, 1 / 90, 2, 0.5) * (0.8 + 3.4 * rug);  // 미세 요철
    // 하천 계곡: 저주파 노이즈의 영점선을 따라 좁고 깊은 골을 판다
    const v = nD(x, y, 1 / 1700, 2, 0.5);
    const ch = clamp(1 - Math.abs(v) / valleyW, 0, 1);
    z -= ch * ch * (3 - 2 * ch) * valleyD;
    return z;
  };
}

class Road {
  /**
   * @param {{seed:number, length:number}} opt
   */
  constructor(opt) {
    this.seed = opt.seed | 0;
    this.L = opt.length;
    this.ds = 2;                     // 중심선 표본 간격 m
    this.rng = new RNG(this.seed * 2654435761 + 17);
    this.tcfg = Object.assign({}, TerrainDefault, opt.terrain || {});
    this.P = roadParamsFor(this.tcfg);          // 지형에서 유도한 설계 상수
    this.tunnelSep = opt.tunnelSep != null ? opt.tunnelSep : 26;  // 쌍굴 이격 (m)
    this.icSpacing = opt.icSpacing != null ? opt.icSpacing : 6000; // 인터체인지 평균 간격 (m)
    // 구조물 중 교량이 차지할 길이 비율 0~1 (null 이면 지형대로)
    this.bridgeShare = opt.bridgeShare != null && opt.bridgeShare >= 0 ? clamp(opt.bridgeShare, 0, 1) : null;
    this.terrain = makeTerrain(this.seed, this.tcfg);

    this._horizontal();
    this._ranges();                  // 평면선형은 큰 산줄기를 모르고 정한다 — 피해 돌지 않고 밑으로 뚫는다
    this._vertical();
    this._superelevation();
    this._structures();
    this._interchanges();             // IC 자리의 작은 구조물을 걷어 내므로 이격·비탈보다 먼저
    this._separation();
    this._daylight();
    this._water();
  }

  /* ======================= 평면선형 ======================= */
  /** 완화곡선장 — 횡가속 변화율 C=1.2 m/s^3 기준, 최소 2초 주행거리 */
  _spiralLen(R) {
    const V = RoadStd.Vd;
    const Ls = Math.max(0.0214 * V * V * V / (R * 1.2), V / 1.8);
    return Math.round(Ls / this.ds) * this.ds;
  }

  /** 후보 곡선을 미리 그려 보고 지형 적합도를 점수화한다 (낮을수록 좋음) */
  _curveCost(x0, y0, h0, R, tgt) {
    const T = this.terrain;
    const Ls = R ? this._spiralLen(Math.abs(R)) : 0;
    let La = 0;
    if (R) {
      const need = wrapPi(tgt - h0);
      const same = sgn(need) === sgn(R) || need === 0;
      const theta = same ? clamp(Math.abs(need) + 0.10, 0.10, 0.95) : 0.16;
      La = clamp(theta * Math.abs(R) - Ls, 70, 1200);
    }
    // 후보 경로를 25 m 간격으로 미리 적분
    const step = 25;
    const total = R ? (2 * Ls + La + 420) : 620;
    const N = Math.max(4, Math.round(total / step));
    const px = new Float64Array(N), py = new Float64Array(N), zt = new Float64Array(N);
    let x = x0, y = y0, h = h0, s = 0;
    for (let i = 0; i < N; i++) {
      // 현재 s 에서의 곡률
      let k = 0;
      if (R) {
        const k0 = 1 / R;
        if (s < Ls) k = k0 * (s / Ls);
        else if (s < Ls + La) k = k0;
        else if (s < 2 * Ls + La) k = k0 * (1 - (s - Ls - La) / Ls);
      }
      const hm = h + k * step * 0.5;
      x += Math.cos(hm) * step; y += Math.sin(hm) * step; h += k * step; s += step;
      px[i] = x; py[i] = y; zt[i] = T(x, y);
    }
    // 토공량 대용 지표: 등경사 최적선(경사 제한)과 원지반의 평균 절대차
    let sx = 0, sy = 0, sxx = 0, sxy = 0;
    for (let i = 0; i < N; i++) { sx += i; sy += zt[i]; sxx += i * i; sxy += i * zt[i]; }
    const den = N * sxx - sx * sx || 1;
    let slope = (N * sxy - sx * sy) / den;                       // m per step
    const maxSlopeStep = this.P.maxGrade * step;
    slope = clamp(slope, -maxSlopeStep, maxSlopeStep);
    const icept = (sy - slope * sx) / N;
    // 절·성토가 일정 높이를 넘으면 터널·교량으로 처리되므로 비용이 더 이상 급증하지 않는다.
    // 이 상한이 없으면 노선이 능선을 무조건 피해 돌아가 터널이 생기지 않는다.
    let earth = 0;
    const cap = this.P.earthCap;
    for (let i = 0; i < N; i++) {
      const d = Math.abs(zt[i] - (icept + slope * i));
      earth += d > cap ? cap + (d - cap) * 0.15 : d;
    }
    earth /= N;
    // 횡단 경사: 도로 좌우 15 m 지점의 고도차 -> 편절편성(비탈면) 부담
    let cross = 0;
    for (let i = 1; i < N; i++) {
      const dx = px[i] - px[i - 1], dy = py[i] - py[i - 1], d = Math.hypot(dx, dy) || 1;
      const nx = dy / d, ny = -dx / d;                            // 진행방향 오른쪽 법선
      cross += Math.abs(T(px[i] + nx * 15, py[i] + ny * 15) - T(px[i] - nx * 15, py[i] - ny * 15)) / 30;
    }
    cross /= Math.max(1, N - 1);
    const P = this.P;
    const curvPen = R ? 900 / Math.abs(R) * P.curvPen : 0;        // 곡선을 쓰는 값
    const headPen = Math.abs(wrapPi(h - tgt)) * P.headPen;        // 전체 진행방향 유지
    const cost = earth * P.earthW + cross * 130 + curvPen + headPen;
    return { cost, R, La, Ls };
  }

  _horizontal() {
    const rng = this.rng, ds = this.ds;
    const X = [0], Y = [0], H = [0], K = [0];
    let hdg = 0, tgt = 0;

    const emit = (len, k0, k1) => {
      const n = Math.max(1, Math.round(len / ds));
      for (let i = 0; i < n; i++) {
        const k = lerp(k0, k1, (i + 0.5) / n);
        const hm = hdg + k * ds * 0.5;
        const li = X.length - 1;
        X.push(X[li] + Math.cos(hm) * ds);
        Y.push(Y[li] + Math.sin(hm) * ds);
        hdg += k * ds; H.push(hdg); K.push(k);
      }
    };

    // 후보 반경 — 지형이 험할수록 최소반경 쪽으로 촘촘히 내려간다
    const P = this.P;
    const CAND = [0];
    for (let k = 0; k < 7; k++) CAND.push(Math.round(P.minR * Math.pow(P.maxR / P.minR, k / 6)));
    let guard = 0;
    while ((X.length - 1) * ds < this.L && guard++ < 800) {
      emit(rng.range(P.tanMin, P.tanMax), 0, 0);                  // 직선부
      if ((X.length - 1) * ds >= this.L) break;
      const wob = 0.24 + 0.55 * P.rough;
      tgt = clamp(tgt + rng.range(-wob, wob), -1.5, 1.5);
      const li = X.length - 1;
      let best = null;
      for (const R of CAND) {
        const signs = R === 0 ? [1] : [1, -1];
        for (const sg of signs) {
          const c = this._curveCost(X[li], Y[li], hdg, R * sg, tgt);
          if (!best || c.cost < best.cost) best = c;
        }
      }
      if (!best.R) { emit(rng.range(P.tanMin, P.tanMax * 0.8), 0, 0); continue; }
      const k = 1 / best.R;
      emit(best.Ls, 0, k); emit(best.La, k, k); emit(best.Ls, k, 0);
    }

    const n = Math.min(X.length, Math.floor(this.L / ds) + 1);
    this.n = n;
    this.len = (n - 1) * ds;
    this.X = Float64Array.from(X.slice(0, n));
    this.Y = Float64Array.from(Y.slice(0, n));
    this.H = Float64Array.from(H.slice(0, n));
    this.K = Float32Array.from(K.slice(0, n));
  }

  /* ======================= 큰 산줄기 =======================
     가파른 지형(산악부 이상)에는 노선을 가로지르는 산맥을 40 km 에 1 ~ 2 줄기 세운다. 길은 그 밑을 거의 한 경사로
     지나므로 5 km 넘는 굴이 된다. 잔 산과 골만으로는 덮개가 끊겨 굴이 2 km 를 넘지 못했다. */
  _ranges() {
    this.ranges = [];
    const w = this.P.rough, ds = this.ds; if (w < 0.7 || this.L < 18000) return;
    const rng = new RNG(this.seed * 6007 + 29), T0 = this.terrain, nz = makeNoise2D(new RNG((this.seed * 613 + 77) >>> 0));
    const z0 = new Float32Array(this.n); for (let i = 0; i < this.n; i++) z0[i] = T0(this.X[i], this.Y[i]);
    const G = smoothArray(z0, Math.round(this.P.guideSmooth / ds)), J = (s) => clamp(Math.round(s / ds), 0, this.n - 1);
    const want = Math.max(1, Math.round(this.L / 40000 * rng.range(0.85, 2.15)));
    for (let q = 0; q < want; q++) {
      const len = rng.range(5500, q ? 6600 : 8200), h = len / 2 + 250;
      let best = null;
      for (let c = h + 2600; c < this.len - h - 2600; c += 200) {
        if (this.ranges.some((o) => Math.abs(o.c - c) < o.h + h + 5000)) continue;
        const a = J(c - h), b = J(c + h), g = (G[b] - G[a]) / ((b - a) * ds);
        let need = 0; for (let i = a; i <= b; i += 10) need = Math.max(need, G[a] + g * (i - a) * ds - z0[i]);
        const cost = Math.abs(g) * 100 * 0.8 + need / 60 + rng.next() * 1.2;       // 경사가 순하고 골이 얕은 자리
        if (Math.abs(g) < 0.028 && (!best || cost < best.cost)) best = { cost, c, h, need, a, b };
      }
      if (!best) continue;
      const { a, b } = best, hd = Math.atan2(this.Y[b] - this.Y[a], this.X[b] - this.X[a]), D = Math.hypot(this.X[b] - this.X[a], this.Y[b] - this.Y[a]);
      this.ranges.push(Object.assign(best, { x: (this.X[a] + this.X[b]) / 2, y: (this.Y[a] + this.Y[b]) / 2, cx: Math.cos(hd), cy: Math.sin(hd), w: D / 2, H: clamp(best.need * 1.25 + 90, 260, 520) }));
    }
    if (!this.ranges.length) return;
    const R = this.ranges;
    this.terrain = (x, y) => {
      let z = T0(x, y);
      for (const o of R) {
        const dx = x - o.x, dy = y - o.y, d = Math.abs(dx * o.cx + dy * o.cy); if (d > o.w + 250) continue;
        const l = Math.abs(dy * o.cx - dx * o.cy); if (l > 11000) continue;
        const e = smoothstep(clamp((o.w + 60 - d) / 1000, 0, 1)) * (1 - smoothstep(clamp((l - 6500) / 4500, 0, 1)));
        z += o.H * e * (1 + 0.32 * nz(x, y, 1 / 1500, 3, 0.5));
      }
      return z;
    };
  }

  /* ======================= 종단선형 ======================= */
  _vertical() {
    const n = this.n, ds = this.ds;
    const zt = new Float32Array(n);
    for (let i = 0; i < n; i++) zt[i] = this.terrain(this.X[i], this.Y[i]);
    this.zt = zt;

    // 1) 원지반을 크게 평활해 계획고 안내선을 만든다
    const guide = smoothArray(zt, Math.round(this.P.guideSmooth / ds));
    // 큰 산줄기 밑은 양쪽 산자락을 곧게 잇는다
    for (const o of this.ranges) { const za = guide[o.a], zb = guide[o.b]; for (let i = o.a; i <= o.b; i++) guide[i] = lerp(za, zb, (i - o.a) / (o.b - o.a)); }

    // 2) 안내선을 종단변화점(PVI) 몇 개로 단순화
    const stepPVI = Math.max(1, Math.round(120 / ds));
    const gx = [], gy = [];
    for (let i = 0; i < n; i += stepPVI) { gx.push(i * ds); gy.push(guide[i]); }
    if (gx[gx.length - 1] !== this.len) { gx.push(this.len); gy.push(guide[n - 1]); }
    const idx = simplifyDP(gx, gy, 3.0);
    let ps = idx.map(i => gx[i]);
    let pz = idx.map(i => gy[i]);

    // PVI 간 최소 간격 350 m — 종단곡선이 겹치지 않게
    for (let i = 1; i < ps.length - 1;) {
      if (ps[i] - ps[i - 1] < 420) { ps.splice(i, 1); pz.splice(i, 1); } else i++;
    }

    // 3) 종단경사 제한 (전진/후진 스윕을 번갈아 수렴시킨다)
    const mg = this.P.maxGrade;
    for (let it = 0; it < 30; it++) {
      let worst = 0;
      for (let i = 1; i < ps.length; i++) {
        const d = ps[i] - ps[i - 1];
        const g = (pz[i] - pz[i - 1]) / d;
        if (Math.abs(g) > mg) {
          worst = Math.max(worst, Math.abs(g) - mg);
          const over = (Math.abs(g) - mg) * d * sgn(g);
          pz[i] -= over * 0.5; pz[i - 1] += over * 0.5;     // 양쪽으로 나눠 완화
        }
      }
      if (worst < 1e-5) break;
    }

    // 4) 접선 경사 + 포물선 종단곡선으로 계획고를 계산
    const m = ps.length;
    const grades = new Float64Array(m - 1);
    for (let i = 0; i < m - 1; i++) grades[i] = (pz[i + 1] - pz[i]) / (ps[i + 1] - ps[i]);

    const vc = [];   // 각 PVI 의 종단곡선 {s, L, g1, g2, zPVI}
    for (let i = 1; i < m - 1; i++) {
      const g1 = grades[i - 1], g2 = grades[i];
      const A = Math.abs(g2 - g1) * 100;                    // 대수차 (%)
      const K = (g2 < g1) ? RoadStd.Kcrest : RoadStd.Ksag;  // 볼록/오목
      let L = Math.max(A * K, 80);
      const room = Math.min(ps[i] - ps[i - 1], ps[i + 1] - ps[i]) * 1.8;
      L = Math.min(L, room);
      vc.push({ s: ps[i], L, g1, g2, z: pz[i] });
    }

    const z = new Float32Array(n);
    let seg = 0;
    for (let i = 0; i < n; i++) {
      const s = i * ds;
      while (seg < m - 2 && s > ps[seg + 1]) seg++;
      // 접선 고도
      let zz = pz[seg] + grades[seg] * (s - ps[seg]);
      // 인접 종단곡선의 보정량을 더한다
      for (let c = Math.max(0, seg - 1); c <= Math.min(vc.length - 1, seg); c++) {
        const v = vc[c]; if (!v) continue;
        const half = v.L / 2, d = s - (v.s - half);
        if (d > 0 && d < v.L) {
          const A = v.g2 - v.g1;
          // 접선(진입경사 연장) 기준 포물선: y = A/(2L) x^2
          const zTanIn = v.z + v.g1 * (s - v.s);
          zz = zTanIn + A / (2 * v.L) * d * d;
        }
      }
      z[i] = zz;
    }
    this.z = z;
    this.pvi = { ps, pz, vc };

    // 종단경사 (진행방향 +s 기준)
    const grade = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      grade[i] = (z[b] - z[a]) / ((b - a) * ds);
    }
    this.grade = grade;
  }

  /* ======================= 편경사 ======================= */
  _superelevation() {
    const n = this.n;
    const e = new Float32Array(n);
    const Rmin = RoadStd.Rmin;
    for (let i = 0; i < n; i++) {
      const k = this.K[i];
      const R = Math.abs(k) > 1e-9 ? 1 / Math.abs(k) : Infinity;
      if (!isFinite(R)) { e[i] = 0; continue; }
      const r = clamp(Rmin / R, 0, 1);
      e[i] = clamp(RoadStd.eMax * (2 * r - r * r), 0, RoadStd.eMax) * sgn(k);
    }
    // 편경사 접속설치(runoff) — 완화곡선을 따라 부드럽게
    this.e = smoothArray(e, Math.round(40 / this.ds));
    // 곡선부 주행 한계속도 (m/s)
    const vc = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const k = Math.abs(this.K[i]);
      if (k < 1e-7) { vc[i] = 999; continue; }
      const R = 1 / k;
      vc[i] = Math.sqrt(127 * R * (Math.abs(this.e[i]) + RoadStd.fCom)) * KMH;
    }
    this.vCurve = smoothArray(vc, Math.round(60 / this.ds));
  }

  /* ======================= 구조물 판정 ======================= */
  /* 교량:터널 비율. 문턱을 서로 반대로 움직이는 값 x 를 이분법으로 찾아 목표 비율에 맞춘다.
     x > 0 이면 교량 문턱이 낮아지고(얕은 골도 건넌다) 터널 문턱이 높아진다(얕은 산은 깎는다).
     ★ 터널 문턱은 9 m 아래로 내리지 않는다 — 굴 높이 7.9 m 위에 덮개가 남아야 산에 뚫린 굴로 보인다.
     0 이나 1 은 한쪽을 아예 끈다 (그 자리는 높은 성토·깊은 절토로 남는다). */
  _structures() {
    const n = this.n, ds = this.ds;
    const fill = new Float32Array(n);
    for (let i = 0; i < n; i++) fill[i] = this.z[i] - this.zt[i];
    this.fill = fill;
    const P0 = this.P, b = this.bridgeShare;
    const run = (x) => {
      const kB = Math.exp(-1.1 * x), kT = Math.exp(1.1 * x);
      this.P = Object.assign({}, P0, {
        brgFill: b === 0 ? 1e9 : Math.max(6, P0.brgFill * kB), brgRun: P0.brgRun * Math.sqrt(kB), brgLow: 4.2 * Math.max(1, kB),
        tunCut: b === 1 ? 1e9 : Math.max(9, P0.tunCut * kT), tunRun: P0.tunRun * Math.sqrt(kT),
      });
      this._structuresAt(fill);
      let lb = 0, lt = 0;
      for (const st of this.structs) if (st.type === 'bridge') lb += st.len; else lt += st.len;
      return lb + lt > 0 ? lb / (lb + lt) : 0.5;
    };
    if (b == null || b === 0 || b === 1) run(0);
    else {
      let lo = -1.6, hi = 1.6;
      for (let it = 0; it < 14; it++) {
        const mid = (lo + hi) / 2;
        if (run(mid) < b) lo = mid; else hi = mid;
      }
      run((lo + hi) / 2);
    }
    this.P = P0;
  }
  _structuresAt(fill) {
    const n = this.n, ds = this.ds;

    const flag = new Uint8Array(n);   // 0 토공 / 1 교량 / 2 터널
    const runs = [];

    const scan = (test, expand, minLen, code, deep) => {
      let i = 0;
      while (i < n) {
        if (!test(fill[i])) { i++; continue; }
        let a = i, b = i, peak = 0;
        while (b + 1 < n && test(fill[b + 1])) b++;
        for (let k = a; k <= b; k++) peak = Math.max(peak, Math.abs(fill[k]));
        // 짧아도 깊으면 구조물이다 — 좁고 깊은 골을 50 m 넘는 흙둑으로 메우지 않는다
        if ((b - a) * ds >= minLen || peak > deep) {
          while (a > 0 && expand(fill[a - 1])) a--;
          while (b < n - 1 && expand(fill[b + 1])) b++;
          runs.push({ code, a, b });
        }
        i = b + 1;
      }
    };
    const P = this.P;
    // 교량: 성토고가 문턱을 넘는 구간이 충분히 길 때 / 터널: 절토고 기준
    scan(f => f > P.brgFill, f => f > P.brgFill * 0.8, P.brgRun, 1, P.brgFill * 2.6);
    scan(f => f < -P.tunCut, f => f < -P.tunCut * 0.44, P.tunRun, 2, P.tunCut * 2.6);

    runs.sort((p, q) => p.a - q.a);
    const kept = [];
    for (const r of runs) {
      const last = kept[kept.length - 1];
      if (last && r.a <= last.b + Math.round((r.code === 1 && last.code === 1 ? 70 : 260) / ds)) {
        if (r.code === last.code) { last.b = Math.max(last.b, r.b); continue; }   // 같은 종류는 하나로
        /* ★ 종류가 다르면 둘 다 남기고 맞붙인다(산악 고속도로에 흔한 '교량 → 터널').
           예전에는 짧은 쪽을 버려, 버려진 자리가 높이 100 m 넘는 성토·절토로 남아
           지형이 크게 깨져 보였다. */
        const a2 = Math.max(r.a, last.b + 1);
        if (r.b - a2 < 4) continue;
        kept.push({ ...r, a: a2 });
        continue;
      }
      kept.push({ ...r });
    }
    // 3 km 를 넘는 다리는 땅이 가장 가까운 자리에서 흙둑으로 끊는다
    for (let k = 0; k < kept.length; k++) {
      const r = kept[k], M = 3000 / ds; if (r.code !== 1 || r.b - r.a <= M) continue;
      let m = -1; for (let i = Math.max(r.a + 100, r.b - M + 40); i <= Math.min(r.b - 100, r.a + M - 40); i++) if (m < 0 || fill[i] < fill[m]) m = i;
      if (m < 0) m = r.a + M - 40;
      kept.splice(k, 1, { ...r, b: m - 40 }, { ...r, a: m + 40 });
    }
    this._streams(kept, fill);
    this.structs = [];
    for (const r of kept) {
      if ((r.b - r.a) * ds < 60 && !r.small) {                      // 짧은 구조물은 60 m 로 늘린다 (깊은 골 · 좁은 능선)
        const pad = Math.ceil((60 / ds - (r.b - r.a)) / 2);
        r.a = Math.max(0, r.a - pad); r.b = Math.min(n - 1, r.b + pad);
      }
      for (let i = r.a; i <= r.b; i++) flag[i] = r.code;
      this.structs.push({
        type: r.code === 1 ? 'bridge' : 'tunnel',
        s0: r.a * ds, s1: r.b * ds, len: (r.b - r.a) * ds,
        name: null,
      });
    }
    this.struct = flag;
    // 이름 붙이기
    const rng = new RNG(this.seed * 7919 + 3);
    for (const st of this.structs) {
      const p = rng.pick(PLACE);
      st.name = p + (st.type === 'bridge' ? (st.len < 500 ? '교' : '대교') : '터널');
    }
  }

  /** 작은 내 · 농로를 건너는 50 ~ 200 m 다리 — 실제 고속도로 다리의 대부분이다.
      성토가 볼록하게 높아지는 자리(= 땅이 움푹한 곳)마다 놓는다. 옆으로 기운 땅은 상판에 걸리므로 뺀다. */
  _streams(kept, fill) {
    const P = this.P, ds = this.ds, n = this.n; if (P.brgFill > 1e8) return;
    const lo = P.brgLow || 4.2, busy = new Uint8Array(n), pad = Math.round(80 / ds);
    for (const r of kept) busy.fill(1, Math.max(0, r.a - pad), Math.min(n, r.b + pad + 1));
    const w = Math.round(90 / ds), add = [];
    for (let i = 150; i < n - 150; i += 5) {
      if (busy[i] || fill[i] < lo) continue;
      let top = true; for (let j = i - w; j <= i + w && top; j += 5) if (fill[j] > fill[i] + 1e-4) top = false;
      if (!top) continue;
      const f = Math.max(3.2, fill[i] * 0.62); let a = i, b = i;
      while (i - a < 50 && !busy[a - 1] && fill[a - 1] > f) a--;
      while (b - i < 50 && !busy[b + 1] && fill[b + 1] > f) b++;
      if (b - a < 25) { a = i - 13; b = i + 13; }
      if (busy[a] || busy[b]) continue;
      let ok = true;
      for (const j of [a, i, b]) for (const u of [-19, 19]) if (this.z[j] - this.terrain(this.X[j] + Math.sin(this.H[j]) * u, this.Y[j] - Math.cos(this.H[j]) * u) < (j === i ? 3 : 1.2)) ok = false;
      if (!ok) continue;
      add.push({ code: 1, a, b, small: true }); busy.fill(1, Math.max(0, a - pad), Math.min(n, b + pad + 1));
    }
    kept.push(...add); kept.sort((p, q) => p.a - q.a);
  }

  /* ======================= 쌍굴 이격 =======================
     터널에서는 두 방향 차도를 일정 거리만큼 벌려 각각 독립된 굴로 뚫는다.
     사이에 남는 암반이 중앙 필러가 되며, 실제 고속도로 터널이 이 방식이다.
     본선에서는 이격 0, 터널에서는 tunnelSep 으로 일정하게 유지하고,
     그 사이는 완화구간에서 부드럽게 벌렸다 좁힌다. */
  _separation() {
    const n = this.n, ds = this.ds;
    const half = this.tunnelSep / 2;
    const sep = new Float32Array(n);
    // 완화구간 길이. smoothstep 의 최대 기울기는 1.5·half/T 이므로
    // 1:40 보다 완만해지도록 T 를 잡는다.
    const T = clamp(half * 60, 260, 1100);
    for (const st of this.structs) {
      if (st.type !== 'tunnel') continue;
      const a = st.s0, b = st.s1;
      const j0 = clamp(Math.floor((a - T) / ds), 0, n - 1);
      const j1 = clamp(Math.ceil((b + T) / ds), 0, n - 1);
      for (let j = j0; j <= j1; j++) {
        const x = j * ds;
        let f;
        if (x < a) f = smoothstep((x - (a - T)) / T);
        else if (x <= b) f = 1;
        else f = smoothstep(((b + T) - x) / T);
        const v = half * clamp(f, 0, 1);
        if (v > sep[j]) sep[j] = v;          // 터널이 가까이 붙어 있으면 큰 쪽을 쓴다
      }
    }
    this.sep = sep;
    // 이격의 변화율 — 각 차도의 진행방향이 중심선과 어긋나는 각을 여기서 얻는다.
    // 이 각을 반영하지 않으면 차가 옆으로 게걸음을 친다.
    const grad = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      grad[i] = (sep[b] - sep[a]) / ((b - a) * ds);
    }
    this.sepGrad = grad;
  }

  /** 이 지점에서 중심선부터 각 차도 안쪽 가장자리까지의 거리 */
  medHalfAt(s) {
    const i = this.idxOf(s);
    return RoadStd.medHalf + (this.sep ? this.sep[i] : 0);
  }
  medHalfIdx(i) { return RoadStd.medHalf + (this.sep ? this.sep[i] : 0); }

  /** 노면 바깥 비탈면이 원지반과 만나는 지점(비탈끝)을 미리 계산한다 */
  _daylight() {
    const n = this.n, ds = this.ds, T = this.terrain;
    const step = Math.max(1, Math.round(8 / ds));           // 8 m 마다 계산 후 보간
    const dR = new Float32Array(n), dRz = new Float32Array(n);
    const dL = new Float32Array(n), dLz = new Float32Array(n);
    const halfWBase = RoadStd.shL + RoadStd.laneW * 5 + RoadStd.shR;   // 차도 한쪽 폭(최대)

    const solve = (i, side) => {
      const halfW = this.medHalfIdx(i) + halfWBase;
      const h = this.H[i], nx = Math.sin(h) * side, ny = -Math.cos(h) * side;
      const x0 = this.X[i], y0 = this.Y[i], z0 = this.z[i];
      const f = z0 - T(x0 + nx * halfW, y0 + ny * halfW);
      const slope = f >= 0 ? -1 / 1.8 : 1 / 1.2;            // 성토 1:1.8 / 절토 1:1.2
      let d = halfW, zz = z0;
      for (let k = 0; k < 60; k++) {          // 최대 240 m — 옆으로 꺼지는 골짜기도 만나게
        const nd = d + 4;
        const zr = z0 + slope * (nd - halfW);
        const zg = T(x0 + nx * nd, y0 + ny * nd);
        if ((f >= 0 && zr <= zg) || (f < 0 && zr >= zg)) { d = nd; zz = zg; break; }
        d = nd; zz = zr;
      }
      return [d, zz];
    };

    for (let i = 0; i < n; i += step) {
      const [a, az] = solve(i, 1); dR[i] = a; dRz[i] = az;
      const [b, bz] = solve(i, -1); dL[i] = b; dLz[i] = bz;
    }
    {   // 마지막 칸이 표본 자리가 아니면 보간이 0 m 를 끌어와 끝에서 지형이 꺼졌다
      const i = n - 1;
      const [a, az] = solve(i, 1); dR[i] = a; dRz[i] = az;
      const [b, bz] = solve(i, -1); dL[i] = b; dLz[i] = bz;
    }
    /* ★ 표본끼리 이웃을 섞어 다듬는다. 성토가 옆 골짜기로 끝없이 내려가다
       바로 다음 표본에서 절토로 뒤집히면 (110 m, −31 m) 와 (32 m, +17 m) 가
       이웃해 비탈면 사각형이 꼬이고, 지느러미 같은 지형 조각이 섰다. */
    const W = [1, 2, 3, 2, 1];
    for (const arr of [dR, dRz, dL, dLz]) {
      const src = Float32Array.from(arr);
      for (let i = 0; i < n; i += step) {
        let acc = 0, wsum = 0;
        for (let k = -2; k <= 2; k++) {
          const j = i + k * step;
          if (j < 0 || j >= n) continue;
          acc += src[j] * W[k + 2]; wsum += W[k + 2];
        }
        arr[i] = acc / wsum;
      }
    }
    for (let i = 0; i < n; i++) {
      if (i % step === 0) continue;
      const a = i - (i % step), b = Math.min(n - 1, a + step);
      const t = (i - a) / (b - a || 1);
      dR[i] = lerp(dR[a], dR[b], t); dRz[i] = lerp(dRz[a], dRz[b], t);
      dL[i] = lerp(dL[a], dL[b], t); dLz[i] = lerp(dLz[a], dLz[b], t);
    }
    this.dayR = dR; this.dayRz = dRz; this.dayL = dL; this.dayLz = dLz;
  }

  /* ======================= 인터체인지 ======================= */
  _interchanges() {
    const rng = new RNG(this.seed * 104729 + 11);
    const ds = this.ds;
    this.ics = [];
    let s = rng.range(1800, this.icSpacing * 0.7);
    while (s < this.len - 2600) {
      // 구조물 밖, 경사·곡률이 완만한 자리를 근처에서 찾는다
      let bi = -1, bScore = Infinity;
      const j0 = Math.round(520 / ds), j1 = Math.round(1450 / ds);
      /* 1차: 얕은 땅 · 짧은 구조물만. 못 찾으면 높은 성토·긴 구조물도, 끝으로 긴 굴 · 다리 한가운데도 끊어 자리를 낸다 —
         산악부에서는 구조물이 노선의 절반이 넘어 나들목이 40 km 에 3.4 곳뿐이고 26 km 가 비기도 했다 */
      for (const [fLim, sLim] of [[38, 450], [64, 1000], [64, 9000], [74, 9000]]) {
      if (bi > 0) break;
      /* 구조물이 촘촘한 산지에서는 ±1.7 km 안에 빈자리가 없어 IC 가 통째로 빠졌다.
         간격의 60 % 까지 넓혀 찾고, 다음 IC 는 실제로 놓은 자리에서부터 잰다. */
      const R = Math.max(1700, this.icSpacing * 0.6);
      for (let d = -R; d <= R; d += 40) {
        const ss = s + d;
        if (ss < 1400 || ss > this.len - 1800) continue;
        const i = Math.round(ss / ds);
        /* ★ 구조물이 하나라도 걸리면 버리던 때는 산지에서 IC 가 0~1 개뿐이었다.
           이제는 계획고가 땅에 가까운(성·절토가 얕은) 자리를 고르고, 그 안의 구조물은 걷어 낸다.
           깊은 골·높은 능선(38 m 넘게 메우거나 깎아야 하는 곳)과 긴 구조물(450 m 넘음)은 피한다. */
        let bad = 0, blocked = false, deep = 0;
        for (let j = i - j0; j <= i + j1; j++) {
          const jj = clamp(j, 0, this.n - 1);
          const f = Math.abs(this.fill[jj]);
          if (f > fLim) { blocked = true; break; }
          if (f > deep) deep = f;
          bad += Math.abs(this.grade[jj]) * 40 + Math.abs(this.K[jj]) * 900 + f * 0.012;
        }
        if (!blocked) for (const st of this.structs) {
          if (st.s1 > (i - j0) * ds && st.s0 < (i + j1) * ds && (st.len > sLim || st.len > 3000)) { blocked = true; break; }
        }
        if (blocked) continue;
        const score = bad / (j0 + j1) + Math.abs(d) / 3000;
        if (this.ics.length && ss - this.ics[this.ics.length - 1].s < this.icSpacing * 0.45) continue;
        if (score < bScore) { bScore = score; bi = i; }
      }
      }
      if (bi > 0) {
        // IC 범위의 구조물을 걷어 낸다 (걸친 것은 잘라 내고, 60 m 가 안 남으면 지운다)
        const w0 = (bi - j0) * ds - 40, w1 = (bi + j1) * ds + 40;
        const keep = [];
        for (const st of this.structs) {
          if (st.s1 <= w0 || st.s0 >= w1) { keep.push(st); continue; }
          for (const [a, b] of [[st.s0, Math.min(st.s1, w0)], [Math.max(st.s0, w1), st.s1]]) {
            if (b - a >= 60) keep.push(Object.assign({}, st, { s0: a, s1: b, len: b - a }));
          }
        }
        this.structs = keep;
        for (let j = Math.max(0, Math.floor(w0 / ds)); j <= Math.min(this.n - 1, Math.ceil(w1 / ds)); j++) this.struct[j] = 0;
        const rest = rng.chance(0.28);
        this.ics.push({
          s: bi * ds,
          name: rng.pick(PLACE) + (rest ? '휴게소' : (rng.chance(0.22) ? '분기점' : 'IC')),
          rest,
        });
      }
      const gap = this.icSpacing * rng.range(0.62, 1.42); s = bi > 0 ? bi * ds + gap : s + Math.min(gap, 2400);   // 간격은 매번 임의로
    }
    // 이름 중복 제거
    const seen = new Set();
    for (const ic of this.ics) {
      let nm = ic.name, k = 2;
      while (seen.has(nm)) nm = ic.name.replace(/(IC|분기점|휴게소)$/, m => '제' + (k++) + m);
      ic.name = nm; seen.add(nm);
    }
  }

  _water() {
    // 물길: 주변 지형 고도 분포의 하위 8% 를 수면으로 본다
    const rng = new RNG(this.seed + 991);
    const samp = [];
    for (let k = 0; k < 900; k++) {
      const i = Math.floor(rng.next() * this.n);
      const off = rng.range(-260, 260);
      const h = this.H[i], nx = Math.sin(h), ny = -Math.cos(h);
      samp.push(this.terrain(this.X[i] + nx * off, this.Y[i] + ny * off));
    }
    samp.sort((a, b) => a - b);
    let lo = 1e9; for (let i = 0; i < this.n; i++) if (this.z[i] < lo) lo = this.z[i];
    this.waterZ = Math.min(samp[Math.floor(samp.length * 0.08)], lo - 1.8);       // ★ 가장 낮은 노면보다 아래 — 안 그러면 길이 호수에 잠긴다
  }

  /* ======================= 조회 ======================= */
  /** 도로 station(=중심선 거리)에서의 기하 상태 */
  at(s) {
    const t = clamp(s, 0, this.len - 1e-6) / this.ds;
    const i = t | 0, f = t - i, j = Math.min(i + 1, this.n - 1);
    return {
      i,
      x: lerp(this.X[i], this.X[j], f),
      y: lerp(this.Y[i], this.Y[j], f),
      z: lerp(this.z[i], this.z[j], f),
      zt: lerp(this.zt[i], this.zt[j], f),
      hdg: lerp(this.H[i], this.H[j], f),
      kap: lerp(this.K[i], this.K[j], f),
      e: lerp(this.e[i], this.e[j], f),
      grade: lerp(this.grade[i], this.grade[j], f),
      vCurve: lerp(this.vCurve[i], this.vCurve[j], f),
      struct: this.struct[i],
      // 차도 안쪽 가장자리까지의 거리 (터널에서는 쌍굴 이격만큼 벌어진다)
      med: RoadStd.medHalf + (this.sep ? lerp(this.sep[i], this.sep[j], f) : 0),
      medGrad: this.sepGrad ? lerp(this.sepGrad[i], this.sepGrad[j], f) : 0,
    };
  }
  idxOf(s) { return clamp(Math.round(s / this.ds), 0, this.n - 1); }
  structAt(s) { return this.struct[this.idxOf(s)]; }
  /** 구조물 정보(이름 포함) */
  structInfo(s) {
    for (const st of this.structs) if (s >= st.s0 && s <= st.s1) return st;
    return null;
  }

  /** 중심선 기준 횡거 u(오른쪽 +), 노면 위 높이 dz 의 3차원 좌표 */
  world(g, u, dz) {
    const nx = Math.sin(g.hdg), ny = -Math.cos(g.hdg);
    return [g.x + nx * u, g.y + ny * u, g.z + u * this.crossK(g.e, u) + (dz || 0)];
  }
  /** u 쪽 차도의 기울기. 직선에서는 양쪽 다 바깥으로 2 % 내려가고(배수), 곡선으로 들어가며 바깥 차도만 0 을 지나 반대로 눕는다.
      ★ '편경사가 2 % 를 넘으면 편경사, 아니면 배수구배' 로 갈라 쓰면 그 경계에서 바깥 차도가 한 단면에 4 % 뒤집혀 길 끝이 0.7 m 끊겼다 */
  crossK(e, u) {
    const c = RoadStd.crown, a = Math.abs(e), s = u < 0 ? -1 : 1;
    if (a >= c) return e;
    return e * s <= 0 ? -c * s : (2 * a - c) * s;
  }
  /** 노면 횡단경사 (u 위치의 고도 보정량) */
  crossZ(g, u) {
    const cs = this.crossK(g.e, u);
    // ★ 차도 바깥(램프 · 시설)은 갓길 끝 높이에서 평평하게 — 경사를 끝없이 늘이면 본선 램프와 연결로 · 영업소가 0.5 ~ 0.9 m 어긋났다
    const m = (g.med || 1.6) + 18.4;
    return clamp(u, -m, m) * cs;
  }
}
