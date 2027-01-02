/* =============================================================================
   hwysign.js — 고속도로 안내표지 (hwyfx.js 의 HwyFx 에 붙는다)

   출구 하나에 서는 차례 (감속차로가 시작하는 곳 = 0 m). 도로표지 개선안과 도로표지규칙의 번호를 따른다.
     2.5 km   거리표지 — 다음 나들목 · 노선 끝까지
     2 · 1 km 차로 위 문형 — 노선 번호 · 갈 곳 둘 · ↗ 와 거리, 위에 출구 번호 꼬리표
     500 m    방향 그림표지
     300 · 200 · 100 m  출구 감속 유도표시 (빗금 셋 · 둘 · 하나)
     150 m    외팔식
     0 m      나들목은 외팔식, 분기점은 문형 — 왼쪽에 본선 차로지정표지(차로마다 ↓), 오른쪽에 나가는 표지
     갈림 코  나가는 곳 · 출구 번호 (423-5). 휴게소는 이름을 세로로 쓴 기둥 간판
     램프     두 방향으로 갈리는 분기점은 A · B 꼬리표를 단 방향표지 둘(425-4), 한 방향이면 고속국도명표지(437-1)
     합류 뒤  노선 확인표지 (426-2)
   글씨는 캔버스에 그려 render.js 의 그림 붙인 사각형(texQuad)으로 올린다.
   ========================================================================== */
'use strict';

const MAIN_AR = 1024 / 440, TAB_AR = 1024 / 270, PLATE_AR = 1024 / 156;   // 본판 · 꼬리표 · 보조판 가로세로비
const SIGN = {
  green: '#06714a', blue: '#1150a8', white: '#f4f6f2', steel: '#8b9298', back: '#7c8287',
  // 로마자 · 숫자는 SignLatin, 그 글꼴에 없는 한글은 SignHangul 로 넘어간다 (index.html @font-face)
  font: 'SignLatin,SignHangul,"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",sans-serif',
  routes: [10, 12, 15, 16, 25, 27, 30, 35, 40, 45, 50, 55, 60, 65],
};
const COMPASS = { N: ['북', 'N'], S: ['남', 'S'], E: ['동', 'E'], W: ['서', 'W'] };

Object.assign(HwyFx, {
  /* ---------- 노선의 방향 ----------
     고속국도 번호는 홀수가 남북, 짝수가 동서다. 상행(dir 1)을 남 · 동으로 두고, 건너는 노선은 본선과 어긋나는 축을 쓴다 */
  mainDir(dir) { return COMPASS[this.mainRoute % 2 ? (dir > 0 ? 'S' : 'N') : dir > 0 ? 'E' : 'W']; },
  /** 건너는 노선에서 오른쪽(side 1) · 왼쪽(−1) 으로 가면 어느 방향인가 — corr 를 달리는 차가 볼 때 */
  crossDir(corr, side) { const t = side * corr.dir; return COMPASS[this.mainRoute % 2 ? (t > 0 ? 'W' : 'E') : t > 0 ? 'S' : 'N']; },
  /** 갈 곳 [왼쪽, 오른쪽]. ★ 건너는 길은 반대편 차도에서 보면 좌우가 바뀐다. 한쪽에서 끝나는 길은 요금소 앞 삼거리에서 갈리므로 어디서 와도 같다 */
  turns(site) { const inf = site.inf, L = inf.type === 'jct' ? inf.otherDest : [inf.base, inf.dest[0]], G = site.G; return G && !G.three && site.corr.dir < 0 ? [L[1], L[0]] : L; },
  offsOf(site) { const D = site.G && site.G.dirs.find((d) => d.site === site); return (D && D.offs) || []; },

  /* ---------- 자리 ---------- */
  signs(site, t) { for (const [, fn] of this.signList(site, t)) fn(); },
  /** 표지 하나하나 — [자리 s, 그리기, 가운데(본선을 벗어난 것만)] */
  signList(site, t) {
    const out = [], corr = site.corr, S = site.s, inf = site.inf, ex = S - 320, rest = t === 'rest', jct = t === 'jct';     // 감속차로 시작 = 출구
    const put = (s, fn) => { if (s >= site.prevEnd && s >= 60 && s < corr.L - 60 && !this.inTunnel(corr, s)) out.push([s, fn]); };
    const dist = (D) => (D >= 1000 ? D / 1000 + ' km' : D ? D + ' m' : null);
    if (rest) for (const D of [2000, 1000, 500, 0]) put(ex - D, () => (D < 1000 ? this.roadside(site, ex - D, dist(D)) : this.overhead(site, ex - D, dist(D), D === 2000 ? site.nextRest : null)));
    else {
      const ahead = this.aheadOf(site, ex - 2500); if (ahead) put(ex - 2500, () => this.arm(corr, ex - 2500, 5.2, 5.2 / 1.55, `sdist:${site.name}:${corr.dir}`, () => this.texDist(ahead)));
      for (const D of [2000, 1000]) put(ex - D, () => this.overhead(site, ex - D, dist(D)));
      put(ex - 500, () => this.arm(corr, ex - 500, 5, 5 / 1.42, `sdia:${site.name}:${corr.dir}`, () => this.texDiagram(site, '500 m')));
      for (const k of [3, 2, 1]) put(ex - k * 100, () => this.countdown(corr, ex - k * 100, k));
      put(ex - 150, () => this.roadside(site, ex - 150, dist(150)));
      put(ex, () => (jct ? this.gantry(site, ex) : this.roadside(site, ex, null)));
    }
    // 갈림 코 — 램프가 본선에서 벌어진 곳. 휴게소는 기둥 간판이 설 만큼 더 벌어진 데를 찾는다
    const gap = rest ? 6.5 : 4.5; let tg = 60;
    for (; tg < 300; tg += 5) if (corr.rampLat(tg) - corr.rampHalf(tg) - (RoadStd.shL + RoadStd.laneW * corr.nLane + RoadStd.shR * 0.5) > gap) break;
    const ug = (corr.rampLat(tg) - corr.rampHalf(tg) + RoadStd.shL + RoadStd.laneW * corr.nLane) / 2 + 1.2;
    out.push([S + tg, () => {
      const d = this.near(corr, S + tg, 1400); if (d < 0) return;
      if (rest) { this.restPylon(site, S + tg, ug, d); return; }
      const W = 3.4, H = W / 2.55; this.posts(corr, S + tg + 0.3, [ug - W * 0.32, ug + W * 0.32], 1.9 + H, 0.13, d);
      this.panel(corr, S + tg, ug, 1.9, W, H, 'sexit:' + inf.no, () => this.texExit(inf.no), d);
    }]);
    if (jct) this.rampSigns(site, out);
    if (!rest) put(S + ON_GORE + ACCEL_LEN + 150, () => {
      const s = S + ON_GORE + ACCEL_LEN + 150, d = this.near(corr, s, 900); if (d < 0) return; const u = this.edgeU(corr, s) + 1.15;
      this.posts(corr, s + 0.15, [u], 3.9, 0.12, d); this.panel(corr, s, u, 2.2, 1.45, 1.45 * 1.08, `sroute:${this.mainRoute}:${corr.dir}`, () => this.texRoute(corr.dir), d);
    });
    return out;
  },
  /** 거리표지에 적을 곳 — 이 출구 다음 나들목과 노선 끝. [이름, km] 먼 곳부터 */
  aheadOf(site, s) {
    const corr = site.corr, L = [], n = corr.icLocal.find((c) => c.s > site.s + 100 && !c.rest), km = (x) => Math.round((x - s) / 1000), end = this.dirDest[corr.dir];
    if (corr.L - s > 4000) L.push([end, km(corr.L)]); if (n && corr.L - n.s > 2500) L.push([this.info.get(n.name).base, km(n.s)]); return L.length > 1 && L[0][0] !== L[1][0] ? L : null;
  },
  /** 램프 위의 표지 — 분기점에서 본선을 벗어난 차가 본다 */
  rampSigns(site, out) {
    const L = this.offsOf(site), T0 = site.G && site.G.T0; if (!L.length || !T0) return; const inf = site.inf, corr = site.corr, two = L.length > 1;
    // 갈리는 데서는 두 길 사이에 풀밭이 나는 데까지 더 간다 — 기둥이 포장 위에 서지 않는다
    const max = Math.min(...L.map((q) => q.L)) - 20, sep = (d) => { const a = this.pathAt(L[0], d), b = this.pathAt(L[1], d); return Math.hypot(a.x - b.x, a.y - b.y); };
    let d0 = two ? this.split(L) + 4 : 46; if (two) while (d0 < max && sep(d0) < 10.5) d0 += 1; if (!(d0 < max)) return;
    const q = this.pathAt(L[0], d0), k = two ? this.pathAt(L[1], d0) : q, o = two ? [(q.x + k.x) / 2, (q.y + k.y) / 2, Math.max(q.z, k.z)] : [q.x + Math.sin(q.hdg) * 6.6, q.y - Math.cos(q.hdg) * 6.6, q.z];
    // ★ 판은 그 자리 길의 방향이 아니라 45 m 앞에서 다가오는 차를 마주 본다 — 굽은 램프에서 길 방향을 쓰면 14 ~ 18° 틀어져 보인다
    const e0 = this.pathAt(L[0], Math.max(0, d0 - 45)), h = Math.atan2(o[1] - e0.y, o[0] - e0.x), r = [Math.sin(h), -Math.cos(h)];
    const P = (u, b, z) => [o[0] + r[0] * u + Math.cos(h) * b, o[1] + r[1] * u + Math.sin(h) * b, o[2] + z], site2 = site.name + ':' + corr.dir;
    const pole = (u, top, w, d) => { const p = P(u, 0.35, -2.5); Scene.box(this.ctx, p[0], p[1], p[2], h, w, w, top + 2.5, 0, SIGN.steel, 1, d, false); };
    const board = (u, z, W, H, key, make, d) => { const a = P(u - W / 2, 0, z), b = P(u + W / 2, 0, z), A = P(u - W / 2, 0.12, z), B = P(u + W / 2, 0.12, z), up = (p) => [p[0], p[1], p[2] + H], c = Scene.haze(SIGN.back, d); this.panelFree(a, b, H, key, make, d); Scene.quad(A, B, up(B), up(A), c); Scene.quad(a, b, B, A, c); Scene.quad(up(a), up(b), up(B), up(A), c); Scene.quad(a, A, up(A), up(a), c); Scene.quad(b, B, up(B), up(b), c); };
    out.push([site.s + T0 + d0, () => {
      const c = P(0, 0, 4), d = Render.depth(c[0], c[1], c[2]); if (d < -30 || d > 1500) return; const [l, rt] = this.turns(site);
      if (!two) { const W = 4, H = W / 2.15; pole(-W * 0.3, 2 + H, 0.16, d); pole(W * 0.3, 2 + H, 0.16, d); board(0, 2, W, H, 'sname:' + site2, () => this.texName(site), d); return; }
      // 갈림 코에 선 T 자 기둥 — 판 둘이 좌우 갈래 위로 벌어진다
      const W = 3.5, H = W / 1.16, z = 5.4, th = 0.72, x = W / 2 + 0.25; pole(0, z + H * 0.8, 0.36, d);
      for (const k of [0.3, 0.72]) { const a = P(-W - 0.1, 0.35, z + H * k), b = P(W + 0.1, 0.35, z + H * k), L = Math.hypot(b[0] - a[0], b[1] - a[1]); Scene.box(this.ctx, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, a[2], Math.atan2(b[1] - a[1], b[0] - a[0]), L, 0.2, 0.2, 0, SIGN.steel, 1, d, false); }
      // 먼저 갈라지는 쪽(오른쪽 갈래)이 A
      for (const [e, name, tag] of [[-1, l, 'B'], [1, rt, 'A']]) { const key = `${site2}:${tag}`; board(e * x, z, W, H, 'sway:' + key, () => this.texWay(site, name, e), d); board(e * x + e * (W / 2 - th * TAB_AR / 2), z + H + 0.06, th * TAB_AR, th, 'stabw:' + key, () => this.texTab(site, tag), d); }
    }, [...P(0, 0, 5)]]);
  },

  /* ---------- 세우기 ---------- */
  /** 본판 열쇠 · 그림 */
  mainKey(site, dist) { return `${site.inf.type}m:${site.name}:${site.corr.dir}:${dist || '0'}`; },
  /** 출구 꼬리표 — 본판 위, 오른쪽 끝(uR)에 맞춰 붙인다 */
  tab(site, s, uR, zb, h, d) { const W = h * TAB_AR; this.panel(site.corr, s, uR - W / 2, zb, W, h, `tab:${site.name}`, () => this.texTab(site), d); },
  /** 차로 위 문형 표지 (2 · 1 km) — 바깥 차로 쪽에 본판, 위에 꼬리표, 밑에 보조판 */
  overhead(site, s, dist, nextKm) {
    const corr = site.corr, d = this.near(corr, s); if (d < 0) return;
    const t = site.inf.type, n = corr.nLane, lw = RoadStd.laneW, sl = RoadStd.shL, pr = this.edgeU(corr, s) + 1.6, pl = -0.25, hb = 5.6;
    const W = Math.min(lw * n - 0.6, 8.6), H = W / MAIN_AR, uc = sl + lw * n - 0.1 - W / 2, plate = nextKm != null ? W / PLATE_AR : 0, tabH = t === 'rest' ? 0 : H * 0.27, zb = hb + plate;
    this.posts(corr, s + 0.5, [pl, pr], zb + H * 0.88, 0.34, d);
    this.beam(corr, s + 0.5, pl, pr, zb + H * 0.75, 0.32, d); this.beam(corr, s + 0.5, pl, pr, zb + H * 0.2, 0.26, d);
    if (plate) this.panel(corr, s, uc, hb, W, plate, `restnext:${nextKm}`, () => this.texNextRest(nextKm), d);
    this.panel(corr, s, uc, zb, W, H, this.mainKey(site, dist), () => this.texMain(site, dist), d);
    if (tabH) this.tab(site, s, uc + W / 2, zb + H + 0.06, tabH, d);
  },
  /** 외팔식 — 갓길 밖 기둥에서 팔을 뻗어 바깥 차로 위에 판 (판 아래 5.6 m).
      ★ 기둥 · 팔은 판 뒤(s + 0.4)에 둔다 — 판과 같은 자리면 판 앞으로 튀어나와 글씨 위에 철봉이 보인다 */
  arm(corr, s, W, H, key, make, site) {
    const d = this.near(corr, s); if (d < 0) return; const tabH = site ? H * 0.28 : 0, hb = 5.6, pu = this.edgeU(corr, s) + 1.4, uc = RoadStd.shL + RoadStd.laneW * corr.nLane + 2.3 - W / 2, sb = s + 0.4;
    this.posts(corr, sb, [pu], hb + H + tabH * 0.8, 0.34, d);
    this.beam(corr, sb, uc - W / 2 + 0.3, pu, hb + H * 0.75, 0.24, d); this.beam(corr, sb, uc - W / 2 + 0.3, pu, hb + H * 0.25, 0.2, d);
    if (tabH) this.beam(corr, sb, uc + W / 2 - tabH * TAB_AR + 0.3, pu, hb + H + tabH * 0.5, 0.16, d);
    this.panel(corr, s, uc, hb, W, H, key, make, d); if (tabH) this.tab(site, s, uc + W / 2, hb + H + 0.05, tabH, d);
  },
  roadside(site, s, dist) { const W = 6; this.arm(site.corr, s, W, W / MAIN_AR, this.mainKey(site, dist), () => this.texMain(site, dist), site.inf.type === 'rest' ? null : site); },
  /** 분기점 0 m 문형 — 본선 차로들을 덮는 차로지정표지와, 그 바깥 나가는 쪽의 표지 */
  gantry(site, s) {
    const corr = site.corr, d = this.near(corr, s); if (d < 0) return; const n = corr.nLane, lw = RoadStd.laneW, sl = RoadStd.shL, hb = 5.6;
    const wL = lw * n - 0.3, H = Math.min(3, wL / 2.6), wR = 5.4, hR = wR / MAIN_AR, uR = sl + lw * n + 0.1 + wR / 2, pr = uR + wR / 2 + 0.5, pl = -0.25, tabH = hR * 0.28;
    this.posts(corr, s + 0.5, [pl], hb + H * 0.9, 0.34, d); this.posts(corr, s + 0.5, [pr], hb + H * 0.9, 0.34, d, 3.5);
    this.beam(corr, s + 0.5, pl, pr, hb + H * 0.72, 0.32, d); this.beam(corr, s + 0.5, pl, pr, hb + H * 0.18, 0.26, d);
    this.panel(corr, s, sl + lw * n / 2 - 0.05, hb, wL, H, `slane:${corr.dir}:${n}`, () => this.texLanes(corr.dir, n, wL / H), d);
    this.panel(corr, s, uR, hb, wR, hR, this.mainKey(site, null), () => this.texMain(site, null), d); this.tab(site, s, uR + wR / 2, hb + hR + 0.05, tabH, d);
  },
  /** 출구 감속 유도표시 — 갓길 밖 낮은 기둥 */
  countdown(corr, s, k) {
    const d = this.near(corr, s, 900); if (d < 0) return; const u = this.edgeU(corr, s) + 1.05, W = 0.95, H = W * 2.35;
    this.posts(corr, s + 0.12, [u], 1.2 + H * 0.9, 0.1, d); this.panel(corr, s, u, 1.2, W, H, 'scnt:' + k, () => this.texCount(k), d);
  },
  panel(corr, s, uc, hb, W, H, key, make, dist) {
    const P = [this.P(corr, s, uc - W / 2, hb), this.P(corr, s, uc + W / 2, hb), this.P(corr, s, uc + W / 2, hb + H), this.P(corr, s, uc - W / 2, hb + H)];
    Render.texQuad(key, make, P, this.bright);
    // 뒷면 · 테두리 두께
    const Q = [this.P(corr, s + 0.12, uc - W / 2, hb), this.P(corr, s + 0.12, uc + W / 2, hb), this.P(corr, s + 0.12, uc + W / 2, hb + H), this.P(corr, s + 0.12, uc - W / 2, hb + H)];
    const back = Scene.haze(SIGN.back, dist);
    Scene.quad(Q[0], Q[1], Q[2], Q[3], back);
    Scene.quad(P[0], P[1], Q[1], Q[0], back); Scene.quad(P[3], P[2], Q[2], Q[3], back);
  },
  /** deep: 노면 아래로 더 내리는 길이 — 갓길에서 멀리 선 기둥은 비탈까지 닿아야 한다 */
  posts(corr, s, us, top, w, dist, deep = 0.6) {
    for (const u of us) { const a = this.P(corr, s, u, 0), g = this.road.at(corr.roadS(s)); Scene.box(this.ctx, a[0], a[1], a[2] - deep, g.hdg, w, w, top + deep, 0, SIGN.steel, 1, dist, false); }
  },
  beam(corr, s, u0, u1, z, w, dist) {
    const a = this.P(corr, s, u0, z), b = this.P(corr, s, u1, z), L = Math.hypot(b[0] - a[0], b[1] - a[1]), h = Math.atan2(b[1] - a[1], b[0] - a[0]);
    Scene.box(this.ctx, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, h, L, w, w, -w / 2, SIGN.steel, 1, dist, false);
  },
  /** 두 점(아래 가장자리 왼쪽 · 오른쪽)과 높이로 세운 판 */
  panelFree(a, b, H, key, make, dist) { Render.texQuad(key, make, [a, b, [b[0], b[1], b[2] + H], [a[0], a[1], a[2] + H]], this.bright); },

  /* ---------- 그리는 도구 (캔버스) ---------- */
  canvas(w, h, bg) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    // 흰 테 (둥근 모서리)
    g.strokeStyle = SIGN.white; g.lineWidth = Math.max(4, h * 0.022); const r = h * 0.06, m = g.lineWidth * 1.4;
    g.beginPath(); g.roundRect ? g.roundRect(m, m, w - m * 2, h - m * 2, r) : g.rect(m, m, w - m * 2, h - m * 2); g.stroke();
    g.fillStyle = SIGN.white; g.textBaseline = 'alphabetic'; return { cv, g };
  },
  text(g, s, x, y, px, weight, align) { g.font = `${weight || 800} ${px}px ${SIGN.font}`; g.textAlign = align || 'left'; g.fillText(s, x, y); return g.measureText(s).width; },
  /** 글씨를 maxW 안에 맞춘다 (넘치면 줄인다) — 그린 폭을 돌려준다 */
  fit(g, str, x, y, px, maxW, weight, align) { g.font = `${weight || 800} ${px}px ${SIGN.font}`; const w = g.measureText(str).width; if (w > maxW) px *= maxW / w; return this.text(g, str, x, y, px, weight, align); },
  roman(base) { const s = /하늘$/.test(base); return (ROMAN[s ? base.slice(0, -2) : base] || '') + (s ? ' Haneul' : ''); },
  /** 막대 화살 (요금소 판) — 굵은 막대 + 머리, ang 은 화면 기준(0 = 위, 시계방향 +) */
  arrow(g, x, y, L, ang, w) {
    g.save(); g.translate(x, y); g.rotate(ang); g.fillStyle = SIGN.white; const hw = w || L * 0.14, hh = L * 0.36;
    g.fillRect(-hw / 2, -L / 2 + hh * 0.9, hw, L - hh * 0.9);
    g.beginPath(); g.moveTo(0, -L / 2); g.lineTo(hh * 0.8, -L / 2 + hh); g.lineTo(-hh * 0.8, -L / 2 + hh); g.closePath(); g.fill(); g.restore();
  },
  /** 점들을 이은 흰 꼴 — 모서리를 조금 둥글린다 */
  blob(g, pts, k) { g.fillStyle = g.strokeStyle = SIGN.white; g.lineJoin = 'round'; g.lineWidth = k; g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fill(); g.stroke(); },
  /** 나가는 화살 — 촉이 넓고 밑이 벌어진 굵은 화살. L: 길이 · ang: 0 이 위 */
  exitArrow(g, x, y, L, ang) { g.save(); g.translate(x, y); g.rotate(ang); this.blob(g, [[0, -0.5], [0.44, -0.06], [0.36, 0.07], [0.115, -0.17], [0.15, 0.47], [-0.15, 0.47], [-0.115, -0.17], [-0.36, 0.07], [-0.44, -0.06]].map((p) => [p[0] * L, p[1] * L]), L * 0.05); g.restore(); },
  /** 차로지정 화살 ↓ — 날개가 옆으로 길다 */
  laneArrow(g, x, y, H) { this.blob(g, [[0, 0.5], [0.7, -0.1], [0.68, -0.14], [0.125, 0.12], [0.125, -0.48], [-0.125, -0.48], [-0.125, 0.12], [-0.68, -0.14], [-0.7, -0.1]].map((p) => [x + p[0] * H, y + p[1] * H]), H * 0.03); },
  /** 방향 글자 — 한글 크게, 로마자 조금 작게 */
  dirTag(g, x, y, d, px) { g.fillStyle = SIGN.white; g.font = `800 ${px}px ${SIGN.font}`; const a = g.measureText(d[0]).width; g.font = `700 ${px * 0.82}px ${SIGN.font}`; const b = g.measureText(d[1]).width, x0 = x - (a + b + px * 0.08) / 2; this.text(g, d[0], x0, y, px, 800); this.text(g, d[1], x0 + a + px * 0.08, y, px * 0.82, 700); },
  /** 고속국도 노선 방패 — 봉우리 셋 달린 빨간 머리 · 허리가 들어간 파란 몸 · 흰 숫자 */
  shield(g, x, y, s, no) {
    g.save(); g.translate(x, y); g.lineJoin = 'round';
    const side = (k) => { g.bezierCurveTo(k * 0.37 * s, -0.1 * s, k * 0.4 * s, 0, k * 0.45 * s, 0.08 * s); g.bezierCurveTo(k * 0.53 * s, 0.22 * s, k * 0.45 * s, 0.37 * s, k * 0.25 * s, 0.385 * s); };
    g.beginPath(); g.moveTo(-0.5 * s, -0.24 * s); g.lineTo(-0.27 * s, -0.46 * s); g.quadraticCurveTo(-0.135 * s, -0.33 * s, 0, -0.46 * s); g.quadraticCurveTo(0.135 * s, -0.33 * s, 0.27 * s, -0.46 * s); g.lineTo(0.5 * s, -0.24 * s);
    side(1); g.quadraticCurveTo(0.09 * s, 0.39 * s, 0, 0.46 * s); g.quadraticCurveTo(-0.09 * s, 0.39 * s, -0.25 * s, 0.385 * s); g.bezierCurveTo(-0.45 * s, 0.37 * s, -0.53 * s, 0.22 * s, -0.45 * s, 0.08 * s); g.bezierCurveTo(-0.4 * s, 0, -0.37 * s, -0.1 * s, -0.5 * s, -0.24 * s); g.closePath();
    g.strokeStyle = '#fff'; g.lineWidth = s * 0.075; g.stroke();
    g.save(); g.clip(); g.fillStyle = '#1c43d4'; g.fillRect(-s, -s, s * 2, s * 2); g.fillStyle = '#cf2a35'; g.fillRect(-s, -s, s * 2, s * 0.775); g.fillStyle = '#fff'; g.fillRect(-s, -0.235 * s, s * 2, s * 0.035); g.restore();
    g.fillStyle = '#fff'; g.font = `800 ${s * (no >= 100 ? 0.37 : 0.46)}px ${SIGN.font}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(no), 0, s * 0.1); g.restore(); g.textBaseline = 'alphabetic';
  },
  /** 일반국도 번호 — 파란 타원 · 흰 테 · 흰 숫자 */
  natShield(g, x, y, rx, ry, no) {
    g.save();
    g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, TAU); g.fillStyle = SIGN.white; g.fill();
    g.beginPath(); g.ellipse(x, y, rx * 0.9, ry * 0.86, 0, 0, TAU); g.fillStyle = '#1d3ccf'; g.fill();
    g.fillStyle = SIGN.white; g.font = `800 ${ry * (no >= 10 ? 1.2 : 1.35)}px ${SIGN.font}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(no), x, y + ry * 0.06);
    g.restore(); g.textBaseline = 'alphabetic';
  },
  /** 이 출구가 잇는 길의 번호 — 분기점은 고속국도 방패, 나들목은 국도 타원 */
  routeNo(g, inf, x, y, s) { if (inf.type === 'jct') this.shield(g, x, y, s, inf.route); else this.natShield(g, x, y, s * 0.52, s * 0.39, inf.nat); },

  /* ---------- 판 ---------- */
  /** 출구 꼬리표 — 검은 칸의 출구 번호 · 이름. way: 램프에서 갈리는 쪽 (A · B) */
  texTab(site, way) {
    const W = 1024, H = 270, inf = site.inf, { cv, g } = this.tcv(W, H, SIGN.green), m = 12, r = 34, no = inf.no + (way || ''), rr = (x, y, w, h, q) => { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, q) : g.rect(x, y, w, h); };
    g.font = `800 170px ${SIGN.font}`; const wN = Math.max(210, g.measureText(no).width + 76);
    rr(m, m, W - 2 * m, H - 2 * m, r); g.save(); g.clip(); g.fillStyle = '#000'; g.fillRect(0, 0, m + wN, H); g.fillStyle = SIGN.white; g.fillRect(m + wN, 0, 10, H); g.restore();
    g.fillStyle = SIGN.white; this.text(g, no, m + wN / 2 + 3, H * 0.725, 170, 800, 'center'); g.strokeStyle = SIGN.white; g.lineWidth = 12; rr(m, m, W - 2 * m, H - 2 * m, r); g.stroke();
    const x0 = m + wN + 10, w = W - m - x0; this.fit(g, inf.base + (inf.type === 'jct' ? '분기점' : '나들목'), x0 + w / 2, H * 0.71, 150, w - 56, 800, 'center'); return cv;
  },
  /** 본판 — 번호 · 갈 곳 둘 · ↗ 와 거리 (휴게소는 texRest). dist 가 없으면 출구 자리 표지(↗ 만) */
  texMain(site, dist) {
    const inf = site.inf; if (inf.type === 'rest') return this.texRest(site, dist);
    const { cv, g } = this.canvas(1024, 440, SIGN.green), one = inf.type === 'jct' && site.G && site.G.three, x0 = 250, xR = 800;
    if (one) { this.dirTag(g, 132, 118, this.crossDir(site.corr, site.G.sd * site.corr.dir), 70); this.shield(g, 132, 250, 190, inf.route); } else this.routeNo(g, inf, 132, 220, 196);
    this.turns(site).forEach((p, i) => { const y = i ? 372 : 192, w = this.fit(g, p, x0, y, 122, 290, 800); this.fit(g, this.roman(p), x0 + w + 22, y - 4, 60, xR - (x0 + w + 22), 700); });
    this.outArrow(g, dist); return cv;
  },
  /** 본판 오른쪽 — ↗ 와 거리 */
  outArrow(g, dist) { if (dist) { this.exitArrow(g, 906, 176, 212, Math.PI / 4); g.fillStyle = SIGN.white; this.fit(g, dist, 906, 388, 78, 176, 800, 'center'); } else this.exitArrow(g, 898, 224, 250, Math.PI / 4); },
  /** 거리표지 — [[곳, km] …] */
  texDist(L) {
    const { cv, g } = this.canvas(768, 496, SIGN.green);
    L.forEach(([p, km], i) => { const y = i ? 404 : 208, w = this.fit(g, p, 54, y, 124, 290, 800); this.fit(g, this.roman(p), 54 + w + 20, y - 4, 50, 200, 700); const k = this.text(g, 'km', 716, y, 62, 700, 'right'); this.text(g, String(km), 716 - k - 12, y, 116, 800, 'right'); }); return cv;
  },
  /** 방향 그림표지 — 양쪽으로 갈리면 고리로 왼쪽 · 바깥으로 오른쪽, 한쪽에서 끝나는 분기점은 곧장과 오른쪽 */
  texDiagram(site, dist) {
    const W = 852, { cv, g } = this.canvas(W, 600, SIGN.green), inf = site.inf, jct = inf.type === 'jct', one = jct && site.G && site.G.three, c = W / 2, corr = site.corr, T = this.turns(site);
    const col = (x, no, d, name, name2) => { if (d) this.dirTag(g, x, 112, d, 62); if (no) this.shield(g, x, 202, 148, no); else this.natShield(g, x, 180, 78, 58, inf.nat); this.fit(g, name, x, 378, 96, 214, 800, 'center'); if (name2) this.fit(g, name2, x, 484, 96, 214, 800, 'center'); else this.fit(g, this.roman(name), x, 438, 52, 214, 700, 'center'); };
    if (one) { col(150, this.mainRoute, this.mainDir(corr.dir), this.dirDest[corr.dir]); col(W - 150, inf.route, this.crossDir(corr, site.G.sd * corr.dir), T[0], T[1]); }
    else { col(150, jct && inf.route, jct && this.crossDir(corr, -1), T[0]); col(W - 150, jct && inf.route, jct && this.crossDir(corr, 1), T[1]); }
    g.strokeStyle = g.fillStyle = SIGN.white; g.lineCap = 'butt'; g.lineJoin = 'round';
    const line = (w, f) => { g.lineWidth = w; g.beginPath(); f(); g.stroke(); }, head = (x, y, a, s) => { g.save(); g.translate(x, y); g.rotate(a); g.beginPath(); g.moveTo(0, -s * 0.62); g.lineTo(s * 0.6, s * 0.3); g.lineTo(-s * 0.6, s * 0.3); g.closePath(); g.fill(); g.restore(); };
    line(30, () => { g.moveTo(c - 22, 490); g.lineTo(c - 22, 110); }); head(c - 22, 92, 0, 70);
    if (one) { line(22, () => { g.moveTo(c - 22, 440); g.quadraticCurveTo(c - 12, 330, c + 78, 318); }); head(c + 88, 317, Math.PI / 2, 64); }
    else {
      line(20, () => { g.moveTo(c - 22, 450); g.quadraticCurveTo(c - 14, 372, c + 78, 366); }); head(c + 88, 366, Math.PI / 2, 60);
      // 고리 — 본선을 넘어 왼쪽으로. 겹치는 데는 바탕색으로 틈을 둔다
      const loop = () => { g.moveTo(c + 8, 392); g.bezierCurveTo(c + 96, 320, c + 92, 226, c + 40, 226); g.lineTo(c - 100, 226); };
      g.strokeStyle = SIGN.green; g.lineWidth = 38; g.beginPath(); g.moveTo(c + 22, 226); g.lineTo(c - 62, 226); g.stroke(); g.strokeStyle = SIGN.white; line(20, loop); head(c - 112, 226, -Math.PI / 2, 60);
    }
    this.text(g, dist, c - 10, 560, 64, 800, 'center'); return cv;
  },
  /** 차로지정표지 — 본선 번호 · 갈 곳, 차로마다 ↓ (425-7 · 425-8) */
  texLanes(dir, n, aspect) {
    const W = 1280, h = Math.round(W / aspect / 2) * 2, { cv, g } = this.canvas(W, h, SIGN.green), dest = this.dirDest[dir], rom = this.roman(dest), k = h / 400;
    g.font = `800 ${120 * k}px ${SIGN.font}`; const a = g.measureText(dest).width; g.font = `700 ${62 * k}px ${SIGN.font}`; const b = g.measureText(rom).width, x = (W - (190 * k + a + b + 50 * k)) / 2;
    this.dirTag(g, x + 78 * k, 84 * k, this.mainDir(dir), 54 * k); this.shield(g, x + 78 * k, 176 * k, 158 * k, this.mainRoute); this.text(g, dest, x + 184 * k, 212 * k, 120 * k, 800); this.text(g, rom, x + 184 * k + a + 24 * k, 208 * k, 62 * k, 700);
    for (let i = 0; i < n; i++) this.laneArrow(g, W * (i + 0.5) / n, 322 * k, 84 * k); return cv;
  },
  /** 나가는 곳 — 갈림 코에 선다 (423-5) */
  texExit(no) {
    const W = 768, H = 301, { cv, g } = this.tcv(W, H, SIGN.green), m = 11, rr = () => { g.beginPath(); g.roundRect ? g.roundRect(m, m, W - 2 * m, H - 2 * m, 30) : g.rect(m, m, W - 2 * m, H - 2 * m); };
    rr(); g.save(); g.clip(); g.fillStyle = '#000'; g.fillRect(0, 0, 196, H); g.fillStyle = SIGN.white; g.fillRect(196, 0, 10, H); g.restore(); rr(); g.strokeStyle = SIGN.white; g.lineWidth = 10; g.stroke();
    g.fillStyle = SIGN.white; this.fit(g, String(no), 103, 200, 142, 150, 800, 'center'); this.fit(g, '나가는 곳', 236, 138, 106, 420, 800); this.text(g, 'Exit', 238, 248, 92, 700); this.exitArrow(g, 668, 202, 128, Math.PI / 4); return cv;
  },
  /** 출구 감속 유도표시 — 거리와 오른쪽 위로 오르는 빗금 k 개 */
  texCount(k) {
    const W = 256, H = 602, { cv, g } = this.canvas(W, H, SIGN.green); g.fillStyle = SIGN.white; this.text(g, String(k * 100), W / 2, 124, 112, 800, 'center'); this.text(g, 'm', W / 2, 206, 92, 700, 'center');
    g.save(); g.beginPath(); g.rect(22, 226, W - 44, H - 250); g.clip(); for (let i = 0; i < k; i++) { const y = 516 - (k < 2 ? 46 : k < 3 ? 16 : 0) - i * 108; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y - 128); g.lineTo(W, y - 66); g.lineTo(0, y + 62); g.closePath(); g.fill(); } g.restore(); return cv;
  },
  /** 램프에서 갈리는 방향표지 — e: −1 왼쪽 ↖ · 1 오른쪽 ↗ (425-4) */
  texWay(site, name, e) {
    const { cv, g } = this.canvas(600, 517, SIGN.green), inf = site.inf; this.dirTag(g, 170, 106, this.crossDir(site.corr, e), 62); this.shield(g, 170, 204, 176, inf.route);
    this.fit(g, name, 286, 222, 122, 270, 800); this.fit(g, this.roman(name), 290, 296, 62, 262, 700); this.exitArrow(g, e < 0 ? 104 : 496, 416, 128, e * Math.PI / 4); return cv;
  },
  /** 고속국도명표지 — 이름은 잇는 두 곳을 딴다 (437-1) */
  texName(site) {
    const { cv, g } = this.canvas(860, 400, SIGN.green), inf = site.inf; this.dirTag(g, 146, 112, this.crossDir(site.corr, site.G.sd * site.corr.dir), 66); this.shield(g, 146, 234, 196, inf.route);
    this.fit(g, inf.otherDest.join(''), 272, 176, 104, 360, 800); this.fit(g, '고속도로', 272, 306, 104, 360, 800); this.exitArrow(g, 740, 194, 166, Math.PI / 4); return cv;
  },
  /** 노선 확인표지 (426-2) */
  texRoute(dir) { const W = 384, { cv, g } = this.canvas(W, 415, SIGN.green); this.fit(g, '고속국도', W / 2, 88, 76, 320, 800, 'center'); g.fillRect(12, 112, W - 24, 8); this.dirTag(g, W / 2, 190, this.mainDir(dir), 58); this.shield(g, W / 2, 300, 176, this.mainRoute); return cv; },
  /** 교차로 앞 일반국도 방향 표지 — 왼쪽 · 오른쪽 갈 곳과 국도 번호 */
  texJunction(site) {
    const { cv, g } = this.canvas(512, 256, SIGN.blue), inf = site.inf, [l, r] = this.turns(site);
    this.natShield(g, 256, 70, 46, 34, inf.nat); g.fillStyle = SIGN.white;
    this.fit(g, '← ' + l, 30, 170, 64, 220, 800); this.fit(g, r + ' →', 482, 170, 64, 220, 800, 'right');
    this.fit(g, this.roman(l), 34, 222, 30, 200, 700); this.fit(g, this.roman(r), 478, 222, 30, 200, 700, 'right'); return cv;
  },
  /** 휴게소 시설 그림 — 흰 칸 안에 청색 그림 */
  pictos(g, x, y, s) {
    const items = ['fuel', 'food', 'wc', 'park'];
    items.forEach((it, i) => {
      const X = x + i * (s * 1.18);
      g.fillStyle = SIGN.white; g.beginPath(); g.roundRect ? g.roundRect(X, y, s, s, s * 0.1) : g.rect(X, y, s, s); g.fill();
      g.fillStyle = SIGN.blue; g.strokeStyle = SIGN.blue;
      const c = (a) => X + s * a, r = (a) => y + s * a;
      if (it === 'fuel') { g.fillRect(c(0.25), r(0.2), s * 0.34, s * 0.62); g.fillStyle = SIGN.white; g.fillRect(c(0.31), r(0.28), s * 0.22, s * 0.16); g.fillStyle = SIGN.blue; g.lineWidth = s * 0.06; g.beginPath(); g.moveTo(c(0.59), r(0.4)); g.lineTo(c(0.74), r(0.48)); g.lineTo(c(0.74), r(0.72)); g.stroke(); }
      if (it === 'food') { g.lineWidth = s * 0.06; for (const fx of [0.3, 0.38, 0.46]) { g.beginPath(); g.moveTo(c(fx), r(0.2)); g.lineTo(c(fx), r(0.42)); g.stroke(); } g.fillRect(c(0.35), r(0.4), s * 0.07, s * 0.42); g.beginPath(); g.moveTo(c(0.64), r(0.2)); g.quadraticCurveTo(c(0.78), r(0.35), c(0.66), r(0.5)); g.lineTo(c(0.66), r(0.82)); g.lineTo(c(0.6), r(0.82)); g.lineTo(c(0.6), r(0.2)); g.fill(); }
      if (it === 'wc') { for (const [hx, f] of [[0.32, 0], [0.68, 1]]) { g.beginPath(); g.arc(c(hx), r(0.24), s * 0.07, 0, TAU); g.fill(); if (f) { g.beginPath(); g.moveTo(c(hx), r(0.33)); g.lineTo(c(hx + 0.13), r(0.66)); g.lineTo(c(hx - 0.13), r(0.66)); g.fill(); g.fillRect(c(hx - 0.06), r(0.62), s * 0.04, s * 0.2); g.fillRect(c(hx + 0.02), r(0.62), s * 0.04, s * 0.2); } else { g.fillRect(c(hx - 0.08), r(0.33), s * 0.16, s * 0.28); g.fillRect(c(hx - 0.07), r(0.6), s * 0.05, s * 0.22); g.fillRect(c(hx + 0.02), r(0.6), s * 0.05, s * 0.22); } } g.fillRect(c(0.49), r(0.18), s * 0.02, s * 0.64); }
      if (it === 'park') { g.font = `900 ${s * 0.72}px ${SIGN.font}`; g.textAlign = 'center'; g.fillText('P', c(0.5), r(0.78)); }
    });
    g.fillStyle = SIGN.white;
  },
  /** 휴게소 본판 — dist 가 없으면 출구 자리 표지(↗ 만) */
  texRest(site, dist) {
    const { cv, g } = this.canvas(1024, 440, SIGN.blue), inf = site.inf;
    this.fit(g, inf.base + '휴게소', 60, 160, 136, 720, 800);
    this.fit(g, this.roman(inf.base) + ' Service Area', 64, 228, 52, 720, 700);
    this.pictos(g, 60, 262, 140);
    this.outArrow(g, dist);
    return cv;
  },
  texNextRest(km) {
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 156;
    const g = cv.getContext('2d'); g.fillStyle = SIGN.blue; g.fillRect(0, 0, 1024, 156);
    g.strokeStyle = SIGN.white; g.lineWidth = 8; g.strokeRect(10, 10, 1004, 136);
    g.fillStyle = SIGN.white; this.text(g, '다음 휴게소', 50, 104, 70); this.text(g, km + 'km', 974, 108, 80, 900, 'right');
    return cv;
  },
});
