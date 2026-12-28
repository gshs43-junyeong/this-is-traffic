/* =============================================================================
   hwyfx.js — 고속도로 시설의 생김새: 도로 표지판 · 휴게소 · 영업소(요금소) · 분기점 연결로

   표지판 (한국 고속도로 안내표지와 비슷하게 — 녹색 바탕에 흰 글씨, 휴게소는 청색 바탕)
     놓는 자리   출구(감속차로 시작)까지 2 km · 1 km 는 차로 위 문형 표지, 500 m · 0 m 는 갓길 기둥에서 팔을 뻗은 외팔식 표지,
                 갈림목 코에 작은 분류 표지.
     나들목(IC)   본판 — 왼쪽 일반국도 번호(파란 타원), 갈 곳 둘(한글 크게 · 로마자 옆), 오른쪽 ↗ (예고는 ↗ 와 거리).
                 본판 위 오른쪽에 붙은 출구 꼬리표 — 검은 칸의 출구 번호 · IC 이름 · 나가는 차로 그림.
     분기점(JCT)  본판의 번호가 고속국도 방패(위 빨강 · 아래 파랑), 꼬리표 이름은 '○○JC'.
                 2 km · 1 km 문형 표지는 판 둘 — 왼쪽 본선(방패 · 갈 곳 · 차로마다 ↓), 오른쪽 갈라지는 노선.
     휴게소       청색 바탕, 시설 그림(주유 · 식당 · 화장실 · 주차), 출구 번호 없음, 2 km 표지 밑에 '다음 휴게소 ○○ km'.
   시설 (나들목 고리 — 감속차로에서 나간 램프와 다시 들어오는 램프가 바깥 접속점에서 만난다)
     나들목  바깥 접속점에 영업소(지붕 · 부스) 와 바깥으로 나가는 지방도.
     분기점  바깥 접속점에서 고가 연결로가 다른 고속도로로 휘어 올라간다.
     휴게소  고리 바깥에 주차장 · 휴게소 건물 · 주유소 · 기둥 간판.

   글씨는 캔버스에 그려 render.js 의 그림 붙인 사각형(texQuad)으로 올린다 — 깊이 판정을 받아
   앞을 지나는 화물차나 교량에 제대로 가린다.
   ========================================================================== */
'use strict';

const ROMAN = {
  금호: 'Geumho', 청계: 'Cheonggye', 대덕: 'Daedeok', 운암: 'Unam', 서하: 'Seoha', 북평: 'Bukpyeong', 신흥: 'Sinheung',
  용마: 'Yongma', 백현: 'Baekhyeon', 수산: 'Susan', 태봉: 'Taebong', 옥천: 'Okcheon', 가평: 'Gapyeong', 문경: 'Mungyeong',
  상주: 'Sangju', 해평: 'Haepyeong', 월성: 'Wolseong', 남원: 'Namwon', 동곡: 'Donggok', 오현: 'Ohyeon', 삼포: 'Sampo',
  연화: 'Yeonhwa', 무흘: 'Muheul', 장현: 'Janghyeon', 초계: 'Chogye',
};
const MAIN_AR = 1024 / 440, TAB_AR = 1024 / 280, PLATE_AR = 1024 / 156;   // 본판 · 꼬리표 · 보조판 가로세로비
const SIGN = {
  green: '#0f6a3e', blue: '#1150a8', white: '#f4f6f2', steel: '#8b9298', back: '#7c8287',
  // 로마자 · 숫자는 SignLatin, 그 글꼴에 없는 한글은 SignHangul 로 넘어간다 (index.html @font-face)
  font: 'SignLatin,SignHangul,"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",sans-serif',
  routes: [10, 12, 15, 16, 25, 27, 30, 35, 40, 45, 50, 55, 60, 65],
};

const HwyFx = {
  /* ---------- 자리 계산 ---------- */
  prepare(road, corrA, corrB) {
    this.road = road; this.cA = corrA; this.cB = corrB;
    this.loadFonts();
    const h = (str) => { let x = 2166136261; for (const c of String(str)) x = Math.imul(x ^ c.charCodeAt(0), 16777619); return x >>> 0; };
    this.mainRoute = SIGN.routes[h('main' + road.seed) % SIGN.routes.length];
    // 출구 번호 — 노선 시작부터 나들목 · 분기점에만 차례로 (휴게소는 번호가 없다)
    const sorted = road.ics.slice().sort((a, b) => a.s - b.s);
    let k = 0;
    this.info = new Map();
    for (const ic of sorted) {
      const type = ic.rest ? 'rest' : /분기점$/.test(ic.name) ? 'jct' : 'ic';
      const base = ic.name.replace(/(제\d+)?(IC|분기점|휴게소)$/, '');
      const pick = (salt) => { const c = PLACE.filter((p) => p !== base); return c[h(ic.name + salt) % c.length]; };
      let route = SIGN.routes[h(ic.name) % SIGN.routes.length]; if (route === this.mainRoute) route = SIGN.routes[(SIGN.routes.indexOf(route) + 3) % SIGN.routes.length];
      this.info.set(ic.name, { type, base, no: type === 'rest' ? null : ++k, dest: [pick('a'), pick('b')], route, nat: 1 + h(ic.name + 'n') % 79, otherDest: [pick('c'), pick('d')] });
    }
    // 방향마다 본선 끝 갈 곳
    this.dirDest = { 1: PLACE[h('end1' + road.seed) % PLACE.length], [-1]: PLACE[h('end2' + road.seed) % PLACE.length] };
    this.sites = [];
    for (const corr of [corrA, corrB]) {
      if (!corr) continue;
      const list = corr.icLocal;
      list.forEach((ic, i) => {
        const inf = this.info.get(ic.name);
        if (!inf) return;
        // 다음 휴게소까지 (이 방향으로)
        let nextRest = null;
        for (let j = i + 1; j < list.length; j++) if (list[j].rest) { nextRest = list[j]; break; }
        const prevEnd = i > 0 ? list[i - 1].s + ON_GORE + 200 : 0;
        this.sites.push({ corr, s: ic.s, name: ic.name, inf, nextRest: nextRest ? Math.round((nextRest.s - ic.s) / 1000) : null, prevEnd });
      });
    }
    this.jctBuildAll();
    this.siteBuild();
    this.siteTrees();
    this.levelPads();
  },
  /* ★ 캔버스는 아직 안 읽힌 웹 글꼴을 기다려 주지 않고 대체 글꼴로 그린다 — 그 그림이 텍스처로 굳으므로
     글꼴이 다 읽히면 그림을 버려 다시 그리게 한다 */
  loadFonts() {
    if (this._fontP || typeof document === 'undefined' || !document.fonts) return;
    this._fontP = Promise.all([document.fonts.load('800 40px SignHangul', '가나'), document.fonts.load('800 40px SignLatin', 'Ab1')])
      .then(() => { this.fontVer = (this.fontVer || 0) + 1; Render.texDrop(); }).catch(() => {});
  },
  /** 그리기 전에 — 도로 · 방향이 바뀌었으면 다시 잰다 (지형 고르기는 본선 띠를 그리기 전에 있어야 한다) */
  sync(sc) { if (this.road !== sc.road || this.cA !== sc.corrA || this.cB !== sc.corrB) this.prepare(sc.road, sc.corrA, sc.corrB); },
  /* ★ 휴게소 주차장 · 영업소 자리의 땅을 고른다 — 지형을 그대로 두면 깎기 구간에서 휴게소가 산에 묻혀 안 보였다.
     자리마다 돌린 직사각형(본선 방향)을 두고, 바닥판보다 0.7 m 낮게(더 붙이면 먼 거리에서 깊이가 겹쳐 잔디가 바닥을 뚫는다), 안에서는 그 높이, 밖으로 35 m 에 걸쳐 원래 지형으로 돌아간다 */
  levelPads() {
    const rd = this.road;
    if (!rd._terr0) rd._terr0 = rd.terrain.bind(rd);
    const pads = []; rd.benches = [];
    for (const site of this.sites) {
      const t = site.inf.type; if (t === 'jct') continue;
      const corr = site.corr, o = this.outer(corr, site.s);
      // 휴게소: 주차장 · 건물 / 영업소: 접속로 · 요금소 광장 · 사무실, 그리고 일반국도 띠
      const z = this.P(corr, o.s, o.u, o.dz)[2] - 0.7;
      const boxes = t === 'rest' ? [[o.u - 6, o.u + 84, 250]] : [[o.u - 6, o.u + this.TOLL.vRoad - 4, 70], [o.u + this.TOLL.vRoad - 14, o.u + this.TOLL.vRoad + 14, 70]];
      if (t === 'rest') rd.benches.push({ k: corr.dir > 0 ? 0 : 1, s: corr.roadS(o.s), ha: 232, u1: o.u + 80, dz: (a) => corr.rampDz(RAMP_LEN - Math.min(RAMP_LEN, Math.abs(a))) - 0.7 });
      for (const [u0, u1, ha] of boxes) {
        const c = this.P(corr, o.s, (u0 + u1) / 2, 0), f = this.P(corr, o.s + 1, (u0 + u1) / 2, 0);
        const fx = f[0] - c[0], fy = f[1] - c[1], L = Math.hypot(fx, fy) || 1;
        pads.push({ x: c[0], y: c[1], z, fx: fx / L, fy: fy / L, ha, hc: (u1 - u0) / 2 });
      }
    }
    rd.pads = pads;
    HwyCity.plan(rd, this.sites, (x, y) => rd._terr0(x, y));
    /* 덧길 표본 — 64 m 칸으로 찾는다. 길마다 가장 가까운 표본 하나 */
    rd.auxPts = [];
    const H = new Map(), put = (id, x, y, z, h, dx, dy) => {
      rd.auxPts.push(x, y);
      const q = { id, x, y, z, h, dx, dy, T: rd._terr0(x, y) };
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const k = (Math.floor(x / 64) + a) + ',' + (Math.floor(y / 64) + b); if (!H.has(k)) H.set(k, []); H.get(k).push(q); }
    };
    (this.jx || []).forEach((G, g) => {
      for (let t = G.t0; t <= G.t1; t += 8) if (Math.abs(t) > this.JX.BR + 2) { const p = this.W(G, t, 0); put('x' + g, p[0], p[1], this.zX(G, t), 16, G.nx, G.ny); }
      G.dirs.forEach((D, d) => [[D.loop.pts.slice(3, D.loopEnd), 'l'], [D.onP.pts.slice(D.onStart, -2), 'o']].forEach(([P, w]) => { for (let i = 0; i < P.length; i++) {
        const p = P[i], n = P[i + 1] || p, m = Math.max(1, Math.ceil(Math.hypot(n.x - p.x, n.y - p.y) / 2.5));      // 2.5 m 마다 — 성기면 표본 사이에서 땅이 노면을 덮는다
        if (Math.abs(p.tl) < this.JX.BR && Math.abs(p.wl) < 24) continue;
        for (let k = 0; k < (n === p ? 1 : m); k++) { const f = k / m; put(w + g + d, lerp(p.x, n.x, f), lerp(p.y, n.y, f), lerp(p.z, n.z, f), 5, p.dx, p.dy); }
      } }));
    });
    this.sites.forEach((site, k) => { if (site.inf.type !== 'ic') return; site.natId = 'n' + k; [site.fx.nat.path.pts, site.fx.arcOff, site.fx.arcOn].forEach((P, w) => { const id = w ? 'i' + k + w : site.natId, h = w ? 5 : 8; for (let i = 0; i < P.length; i++) { const p = P[i], n = P[i + 1] || p; for (let f = 0; f < (n === p ? 1 : 4); f++) put(id, lerp(p.x, n.x, f / 4), lerp(p.y, n.y, f / 4), lerp(p.z, n.z, f / 4), h, p.dx, p.dy); } }); });
    const none = [], aux = (x, y) => {
      const L = H.get(Math.floor(x / 64) + ',' + Math.floor(y / 64)); if (!L) return none;
      const best = new Map();
      for (const q of L) { const d = (x - q.x) ** 2 + (y - q.y) ** 2, o = best.get(q.id); if (!o || d < o[1]) best.set(q.id, [q, d]); }
      const out = [];
      for (const [q, d] of best.values()) { const dx = x - q.x, dy = y - q.y, al = dx * q.dx + dy * q.dy, u = Math.abs(dx * q.dy - dy * q.dx); const lat = Math.abs(al) > 16 ? Math.sqrt(d) : u; if (lat < 60) out.push([q, lat]); }
      return out;
    };
    /** 건너는 길 둘레에서는 원경 산줄기를 재운다 (0 = 없음 · 1 = 그대로) */
    rd.quiet = (x, y) => { let k = 1; for (const G of this.jx || []) { const [t, w] = this.TW(G, x, y), e = Math.max(0, t - G.t1, G.t0 - t); k = Math.min(k, smoothstep((Math.hypot(w, e) - 90) / 800)); }
      for (const c of rd.cities) k = Math.min(k, smoothstep((Math.hypot(x - c.x, y - c.y) / c.R - 1.05) / 1.1)); return k; };
    rd.onAux = (x, y) => { for (const [q, lat] of aux(x, y)) if (lat < q.h && q.z - q.T < 7) return true; return false; };
    rd.auxAt = aux;
    /** 시설 · 덧길이 앉은 자리인가 (나무 · 숲을 두지 않는다) */
    rd.occupied = (x, y, m) => HwyCity.w(rd, x, y) > 0.3 || rd.occupied0(x, y, m);
    rd.occupied0 = (x, y, m) => {
      for (const p of rd.pads) { const dx = x - p.x, dy = y - p.y; if (Math.abs(dx * p.fx + dy * p.fy) - p.ha < (m || 0) && Math.abs(-dx * p.fy + dy * p.fx) - p.hc < (m || 0)) return true; }
      for (const [q, lat] of aux(x, y)) if (lat < q.h + 5 + (m || 0)) return true;
      return false;
    };
    rd.terrain = (x, y, berm) => {
      let z = HwyCity.grade(rd, x, y, rd._terr0(x, y));
      for (const p of rd.pads) {
        const dx = x - p.x, dy = y - p.y, a = Math.abs(dx * p.fx + dy * p.fy) - p.ha, b = Math.abs(-dx * p.fy + dy * p.fx) - p.hc;
        if (a > 35 || b > 35) continue;
        const d = Math.hypot(Math.max(0, a), Math.max(0, b)), w = 1 - smoothstep(d / 35);
        z = z + (p.z - z) * w;
      }
      // 분기점의 건너는 길 · 연결로 — 땅깎기(1 : 1.3) · 낮은 흙쌓기(1 : 1.6). 7 m 넘게 뜨는 곳은 교량이라 땅을 두고 간다
      // ★ 길마다 차례로 덮지 말 것 — 나중 길의 흙쌓기가 앞 길을 묻는다. 쌓기는 가장 높은 것, 깎기는 가장 낮은 것 하나로 모으고 깎기가 이긴다
      let hi = 1e9, lo = -1e9;
      for (const [q, lat] of aux(x, y)) {
        const w = Math.max(0, lat - q.h - Math.max(2, (berm || 0) - 1)), zb = q.z - 0.5;
        hi = Math.min(hi, zb + w / 1.3); lo = Math.max(lo, zb - w / 1.6 - 60 * smoothstep((q.z - q.T - 6) / 2));
      }
      z = Math.min(Math.max(z, lo), hi); rd.auxHi = hi;
      return z;
    };
  },
  /** 휴게소 주차장 · 영업소 광장의 조명 기둥 — 밤에는 바닥에 빛이 고인다 */
  yardLights(site, t, mode) {        // mode 1: 기둥만 · 2: 불빛만
    if (!this.road.hg) return;
    const corr = site.corr, o = this.outer(corr, site.s), lit = this.sc.timeOfDay === 'day' ? 0 : this.sc.timeOfDay === 'dusk' ? 0.5 : 1;
    for (const [ds, v] of this.yardSpots(t)) {
      const p = (site.fr || (site.fr = this.frame(site))).P(ds, v, 0), d = Render.distTo([p[0], p[1], p[2]]); if (d > 1500 || Render.depth(p[0], p[1], p[2]) < -20) continue;
      if (d < 700 && mode !== 2) { Scene.box(this.ctx, p[0], p[1], p[2] - 0.8, 0, 0.22, 0.22, 11.8, 0, '#8d9095', 1, d, false); Scene.box(this.ctx, p[0], p[1], p[2] + 11, 0, 1.5, 1.5, 0.25, 0, '#c9ccd0', 1, d, false); }
      if (!lit || mode === 1) continue;
      Render.glow(p[0], p[1], p[2] + 10.8, clamp(420 / d, 1.6, 34) * Render.H / 720, '#fff0cc', '#fff0cc55', 0.95 * lit);
      const R = 27, z = p[2] + 0.25; Render.pool([p[0] - R, p[1] - R, z], [p[0] + R, p[1] - R, z], [p[0] + R, p[1] + R, z], [p[0] - R, p[1] + R, z], '#ffe2ae', 0.55 * lit);
    }
  },
  /** 차로 바깥 가장자리 (국소 횡거, 갓길 끝) */
  edgeU(corr, s) { return RoadStd.shL + RoadStd.laneW * (corr.nLane + corr.auxWidth(s)) + RoadStd.shR; },
  /** 방향 국소 좌표 (s, u, 노면 위 dz) → 세계 */
  P(corr, s, u, dz) {
    const rd = this.road, g = rd.at(corr.roadS(clamp(s, 0, corr.L)));
    const uu = corr.toRoadU(s, u), nx = Math.sin(g.hdg), ny = -Math.cos(g.hdg);
    return [g.x + nx * uu, g.y + ny * uu, g.z + rd.crossZ(g, uu) + (dz || 0)];
  },
  inTunnel(corr, s) { return this.road.structAt(corr.roadS(clamp(s, 0, corr.L))) === 2; },

  /* ---------- 그리기 ---------- */
  draw(ctx, sc) {
    this.sync(sc);
    const night = sc.timeOfDay === 'night', dusk = sc.timeOfDay === 'dusk', day = !night && !dusk;
    this.bright = night ? 0.62 : dusk ? 0.8 : 1;       // 반사지 — 밤에도 전조등에 꽤 밝다
    this.ctx = ctx; this.sc = sc; this._crossDone = new Set();
    if (Render.gpuFog) {        // 시설은 구워 둔 조각이 그린다 — 여기서는 움직이는 것 · 밤 불빛만
      for (const G of this.jx || []) if (Math.hypot(G.cx - Render.cx, G.cy - Render.cy) < 3200) this.drawCross(G);
      this.drawParked();
      if (!day) for (const site of this.sites) if (site.inf.type !== 'jct' && Math.abs(site.corr.roadS(site.s) - sc.sCam) < 2200) this.yardLights(site, site.inf.type, 2);
      return;
    }
    for (const site of this.sites) {
      const corr = site.corr;
      const sr = corr.roadS(site.s), d0 = Math.abs(sr - sc.sCam);
      if (d0 > 3200) continue;
      const t = site.inf.type;
      this.signs(site, t);
      if (d0 < 2200) {
        if (t !== 'jct') this.yardLights(site, t);
        if (t === 'rest') this.restArea(site);
        else if (t === 'jct') this.jct(site);
        else this.tollPlaza(site);
      }
    }
  },
  /** 기록 시작 — 시설 코드가 보는 장면 값을 맞춘다 */
  recBegin(sc) { this.ctx = Render.ctx; this.sc = sc; this.bright = sc.timeOfDay === 'night' ? 0.62 : sc.timeOfDay === 'dusk' ? 0.8 : 1; this._crossDone = new Set(); },
  /** 구워 둘 조각들 — { key, c 가운데, r 반지름, lod: [[이 거리까지, 표현 거리]…], build(D) } */
  staticItems() {
    const out = [];
    for (const site of this.sites) {
      const corr = site.corr, t = site.inf.type, id = `${corr.dir}:${Math.round(site.s)}`;
      this.signList(site, t).forEach(([s, fn], i) => { const p = this.P(corr, s, 6, 5); out.push({ key: `sg${id}:${i}`, c: p, r: 16, far: t === 'rest' ? 1500 : 1500, lod: [[1e9, 150]], build: fn }); });
      if (t === 'jct') continue;
      const o = this.outer(corr, site.s), c = this.P(corr, o.s, o.u + (t === 'rest' ? 40 : 150), 0);
      out.push({ key: 'st' + id, c, r: t === 'rest' ? 300 : 560, lod: [[520, 200], [1e9, 1000]], build: (D) => { if (D < 700) this.yardLights(site, t, 1); if (t === 'rest') this.restArea(site); else this.tollPlaza(site); } });
    }
    for (const st of this.road.structs) {
      if (st.type !== 'bridge' || !st.main) continue;
      const g = this.road.at((st.main[0] + st.main[1]) / 2), L = st.main[1] - st.main[0];
      out.push({ key: 'br' + Math.round(st.s0), c: [g.x, g.y, g.z + 10], r: L / 2 + (st.side || 0) + 60, lod: [[140, 60], [480, 300], [1e9, 1000]], build: (D) => HwyBridge.build(this.road, st, D) });
    }
    for (const G of this.jx || []) {
      for (let t = Math.floor(G.t0 / 400) * 400; t < G.t1; t += 400) {
        const a = Math.max(t, G.t0), b = Math.min(t + 400, G.t1); if (b - a < 1) continue;
        const m = this.W(G, (a + b) / 2, 0); out.push({ key: `jx${G.key}:${t}`, c: [m[0], m[1], this.zX(G, (a + b) / 2)], r: 225, lod: [[330, 200], [1e9, 1000]], build: () => this.crossRoad(G, a, b) });
      }
      G.dirs.forEach((D, i) => {
        const c = this.W(G, D.sg * 180, D.sg * 180); out.push({ key: `jr${G.key}:${i}`, c: [c[0], c[1], G.z0 + 5], r: 520, lod: [[420, 200], [1e9, 1000]], build: () => this.jctRamps(D) });
      });
    }
    return out;
  },
  /** 그 자리가 지금 그릴 만큼 가깝고 앞에 있나 */
  /** 카메라에서 그 자리까지 거리 (앞뒤 상관없이) — 넓게 퍼진 시설은 조각마다 따로 가린다 */
  dist(corr, s, u, lim) {
    const p = this.P(corr, s, u, 3), d = Render.distTo([p[0], p[1], p[2]]);
    return d < lim ? Math.max(1, Render.depth(p[0], p[1], p[2])) : -1;
  },
  near(corr, s, lim) {
    const p = this.P(corr, s, 6, 3), d = Render.depth(p[0], p[1], p[2]);
    return d > -30 && d < (lim || Render.drawDist + 200) ? d : -1;
  },

  /* ----- 표지판 ----- */
  signs(site, t) { for (const [, fn] of this.signList(site, t)) fn(); },
  /** 표지 하나하나 — [자리 s, 그리기] */
  signList(site, t) {
    const out = [];
    const corr = site.corr, S = site.s, inf = site.inf, ex = S - 320;     // 감속차로 시작 = 출구
    for (const D of [2000, 1000, 500, 0]) {
      const s = ex - D;
      if (s < site.prevEnd || s < 60 || this.inTunnel(corr, s)) continue;
      const dist = D >= 1000 ? D / 1000 + 'km' : D ? D + 'm' : null;
      out.push([s, () => {
        if (D < 1000) this.roadside(site, s, dist);
        else if (t === 'jct') this.gantry(site, s, dist);
        else this.overhead(site, s, dist, t === 'rest' && D === 2000 ? site.nextRest : null);
      }]);
    }
    // 갈림목 코 — 램프가 본선에서 4.5 m 넘게 벌어진 곳
    let tg = 60;
    for (; tg < 300; tg += 5) if (corr.rampLat(tg) - corr.rampHalf(tg) - (RoadStd.shL + RoadStd.laneW * corr.nLane + RoadStd.shR * 0.5) > 4.5) break;
    const ug = (corr.rampLat(tg) - corr.rampHalf(tg) + RoadStd.shL + RoadStd.laneW * corr.nLane) / 2 + 1.2;
    out.push([S + tg, () => {
      const d = this.near(corr, S + tg, 1400); if (d < 0) return;
      const key = `${t}g:${t === 'jct' ? inf.route : ''}`;
      const make = () => (t === 'rest' ? this.texGore('휴게소', SIGN.blue) : t === 'jct' ? this.texGoreJct(inf) : this.texGore('출구', SIGN.green));
      this.posts(corr, S + tg + 0.3, [ug - 0.8, ug + 0.8], 1.0 + 2.0, 0.12, d);
      this.panel(corr, S + tg, ug, 1.0, 3.0, 2.0, key, make, d);
    }]);
    return out;
  },
  /** 본판 열쇠 · 그림 */
  mainKey(site, dist) { return `${site.inf.type}m:${site.name}:${dist || '0'}`; },
  /** 출구 꼬리표 — 본판 위, 오른쪽 끝(uR)에 맞춰 붙인다 */
  tab(site, s, uR, zb, h, d) {
    const W = h * TAB_AR;
    this.panel(site.corr, s, uR - W / 2, zb, W, h, `tab:${site.name}`, () => this.texTab(site), d);
  },
  /** 차로 위 문형 표지 (나들목 · 휴게소) — 본선 가운데에 본판, 위에 꼬리표, 밑에 보조판 */
  overhead(site, s, dist, nextKm) {
    const corr = site.corr, d = this.near(corr, s); if (d < 0) return;
    const t = site.inf.type, n = corr.nLane, lw = RoadStd.laneW, sl = RoadStd.shL;
    const pr = this.edgeU(corr, s) + 1.6, pl = -0.25, hb = 5.6;
    const W = Math.min(lw * n - 0.6, 9.4), H = W / MAIN_AR, uc = sl + lw * n / 2;
    const plate = nextKm != null ? W / PLATE_AR : 0, tabH = t === 'rest' ? 0 : H * 0.3;
    const zb = hb + plate;
    this.posts(corr, s + 0.5, [pl, pr], zb + H + tabH + 0.2, 0.34, d);
    this.beam(corr, s + 0.5, pl, pr, zb + H * 0.75, 0.32, d);
    this.beam(corr, s + 0.5, pl, pr, zb + H * 0.2, 0.26, d);
    if (plate) this.panel(corr, s, uc, hb, W, plate, `restnext:${nextKm}`, () => this.texNextRest(nextKm), d);
    this.panel(corr, s, uc, zb, W, H, this.mainKey(site, dist), () => this.texMain(site, dist), d);
    if (tabH) this.tab(site, s, uc + W / 2, zb + H + 0.06, tabH, d);
  },
  /** 외팔식 표지 (500 m · 0 m) — 갓길 밖 기둥에서 팔을 뻗어 바깥 차로 위에 본판 (판 아래 5.6 m).
      ★ 기둥 · 팔은 판 뒤(s + 0.4)에 둔다 — 판과 같은 자리면 판 앞으로 튀어나와 글씨 위에 철봉이 보인다 */
  roadside(site, s, dist) {
    const corr = site.corr, d = this.near(corr, s); if (d < 0) return;
    const t = site.inf.type, W = 6.0, H = W / MAIN_AR, tabH = t === 'rest' ? 0 : H * 0.3, hb = 5.6;
    const eu = this.edgeU(corr, s), pu = eu + 1.4, uc = RoadStd.shL + RoadStd.laneW * (corr.nLane - 0.5) + 1.0, sb = s + 0.4;
    this.posts(corr, sb, [pu], hb + H + tabH + 0.2, 0.34, d);
    this.beam(corr, sb, uc - W / 2 + 0.3, pu, hb + H * 0.75, 0.24, d);
    this.beam(corr, sb, uc - W / 2 + 0.3, pu, hb + H * 0.25, 0.2, d);
    if (tabH) this.beam(corr, sb, uc + W / 2 - tabH * TAB_AR + 0.3, pu, hb + H + tabH * 0.5, 0.16, d);
    this.panel(corr, s, uc, hb, W, H, this.mainKey(site, dist), () => this.texMain(site, dist), d);
    if (tabH) this.tab(site, s, uc + W / 2, hb + H + 0.05, tabH, d);
  },
  /** 분기점 문형 표지 — 중앙분리대 쪽과 갓길 밖 기둥 · 가로보 · 판 둘 (본선 · 갈라지는 길) */
  gantry(site, s, dist) {
    const corr = site.corr, d = this.near(corr, s); if (d < 0) return;
    const pr = this.edgeU(corr, s) + 1.6, pl = -0.25, hb = 5.6, H = 3.4, tabH = H * 0.3;
    const n = corr.nLane, lw = RoadStd.laneW, sl = RoadStd.shL;
    this.posts(corr, s + 0.5, [pl, pr], hb + H + tabH + 0.2, 0.34, d);
    this.beam(corr, s + 0.5, pl, pr, hb + H * 0.75, 0.32, d);
    this.beam(corr, s + 0.5, pl, pr, hb + H * 0.2, 0.26, d);
    // 왼쪽 판 — 본선 차로들 위 (바깥 한 차로를 뺀 폭)
    const wL = lw * (n - 1) + 0.6, cL = sl + lw * (n - 1) / 2;
    const tag = dist || 'x';
    this.panel(corr, s, cL, hb, wL, H, `jctm:${site.name}:${tag}:${corr.dir}:${n}`, () => this.texJctMain(site, n - 1, dist, wL / H), d);
    // 오른쪽 판 — 바깥 차로(나가는 쪽) 위, 그 위에 출구 꼬리표
    const wR = lw + 1.6, cR = sl + lw * (n - 0.5) + 0.8;
    this.panel(corr, s, cR, hb, wR, H, `jcto:${site.name}:${tag}`, () => this.texJctOut(site, dist, wR / H), d);
    this.tab(site, s, cR + wR / 2, hb + H + 0.06, tabH, d);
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
  posts(corr, s, us, top, w, dist) {
    for (const u of us) {
      const a = this.P(corr, s, u, 0), g = this.road.at(corr.roadS(s));
      Scene.box(this.ctx, a[0], a[1], a[2] - 0.6, g.hdg, w, w, top + 0.6, 0, SIGN.steel, 1, dist, false);
    }
  },
  beam(corr, s, u0, u1, z, w, dist) {
    const a = this.P(corr, s, u0, z), b = this.P(corr, s, u1, z);
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), h = Math.atan2(b[1] - a[1], b[0] - a[0]);
    Scene.box(this.ctx, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, h, L, w, w, -w / 2, SIGN.steel, 1, dist, false);
  },

  /* ----- 시설 ----- */
  /** 고리 바깥 접속점 (국소 s, u) — 나가는 램프와 들어오는 램프가 만나는 곳 */
  outer(corr, S) { return { s: S + RAMP_LEN, u: corr.rampLat(RAMP_LEN), dz: corr.rampDz(RAMP_LEN) }; },
  /** 국소 (s, u) 점들 → 진행 방향을 단 세계 점들 { x, y, z, dx, dy } (z 는 zf(i, 점) 로) */
  path(corr, su, zf) {
    const P = su.map(([s, u]) => this.P(corr, s, u, 0));
    return P.map((p, i) => {
      const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
      const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
      return { x: p[0], y: p[1], z: zf(i, p), dx: dx / L, dy: dy / L };
    });
  },
  /** 점 p 에서 진행 방향 오른쪽으로 off 만큼 */
  side(p, off, dz) { return [p.x + p.dy * off, p.y - p.dx * off, p.z + (dz || 0)]; },
  ground(x, y) { const rd = this.road; return rd.hg ? rd.hg.z(x, y) : Math.max(rd.terrain(x, y), rd.waterZ); },
  /**
   * 길 한 줄 — 노면(왼쪽 wl · 오른쪽 wr), 노면 표시, 난간, 그리고 땅과의 사이(성토 비탈 또는 교량 거더 · 교각).
   * o: { marks: [[off, w, color, dash]], par: [왼쪽, 오른쪽], parSkip(i, side), surf(i) 노면색, pierEvery }
   */
  strip(pts, wl, wr, o, d) {
    Render.grain = !!Render.gpuFog;
    try { return this.stripIn(pts, wl, wr, o, d); } finally { Render.grain = false; }
  },
  /** (x, y) 에 지름 r 의 기둥을 세워도 되나 — top 아래로 지나는 길(본선 · 덧길 · 시설 터)을 건드리지 않아야 한다. own: 이 기둥이 받치는 길 */
  clearAt(x, y, r, top, own) {
    const rd = this.road, hg = rd.hg;
    if (hg && own !== 'main') { const q = hg.proj(x, y); if (q.au < q.Eo + r + 0.8 && hg.dT[q.i] < 0 && rd.z[q.i] < top - 1) return false; }
    if (rd.auxAt) for (const [q, lat] of rd.auxAt(x, y)) if (q.id !== own && lat < q.h + r + 0.8 && q.z < top - 1) return false;
    for (const p of rd.pads || []) { const dx = x - p.x, dy = y - p.y; if (Math.abs(dx * p.fx + dy * p.fy) < p.ha + r && Math.abs(-dx * p.fy + dy * p.fx) < p.hc + r && p.z < top - 1) return false; }
    return true;
  },
  /** 한 줄의 교각 — at(w): 가로 w 자리의 세계 점, ws: 바라는 기둥 자리들. 막힌 기둥은 안쪽이면 빼고 바깥이면 길 밖까지 벌려 세운 뒤 코핑으로 잇는다 */
  pierSet(at, ws, top, hdg, size, own, d, color) {
    const lo = ws[0], hi = ws[ws.length - 1], out = [], r = size * 0.7, gnd = (p) => this.ground(p[0], p[1]);
    const c = at((lo + hi) / 2); if (top - gnd(c) < 1.2) return;
    const ok = (w) => { const p = at(w); return this.clearAt(p[0], p[1], r, top, own); };
    for (const w of ws) if (ok(w)) out.push(w);
    if (out.length < ws.length) {
      const go = (w, sg) => { for (let k = 0; k <= 26; k += 0.5) if (ok(w + sg * k)) return w + sg * k; return null; };
      if (ws.length === 1) { out.length = 0; const a = go(lo - 3, -1), b = go(hi + 3, 1); if (a == null || b == null) return; out.push(a, b); }
      else { if (!out.includes(lo)) { const a = go(lo, -1); if (a == null) return; out.unshift(a); } if (!out.includes(hi)) { const b = go(hi, 1); if (b == null) return; out.push(b); } }
    }
    const L = Math.min(...out), R = Math.max(...out), one = R - L < 0.1, cap = 1.4, col = color || '#b9b6ad';
    for (const w of out) {
      const p = at(w), g = Math.min(gnd(p), top - 0.5);
      if (this.pierLog) this.pierLog.push([p[0], p[1], size / 2, top, own]);
      Scene.box(this.ctx || Render.ctx, p[0], p[1], g - 1, hdg, size, size, top - cap - g + 1, 0, col, 1, d, true);
    }
    { const m = at((L + R) / 2); Scene.box(this.ctx || Render.ctx, m[0], m[1], top - cap, hdg, size * 1.15, one ? 5.2 : R - L + size * 1.4, cap, 0, col, 1, d, false); }
  },
  /** 연결로 한 점의 왼쪽 · 오른쪽 포장 끝 — h: 차로 반폭, sr: 오른쪽 길어깨 */
  wL(p) { return p.h + RAMP_SH_IN; }, wR(p) { return p.h + p.sr; },
  stripIn(pts, wl, wr, o, d) {
    const ctx = this.ctx, night = this.sc.timeOfDay === 'night', pierC = '#b9b6ad';
    let run = 0;
    /* 다리 위 노면은 콘크리트 — 뜬 높이가 문턱을 오르내려도 색이 얼룩지지 않게 4 도막보다 짧은 다리 · 틈은 이웃에 맞춘다 */
    const cb = []; for (let i = 0; i + 1 < pts.length; i++) {
      let h = -1; for (const f of [-1, 1]) { const e = (p) => { const q = this.side(p, f < 0 ? -this.wL(p) : this.wR(p)); return p.z - this.ground(q[0], q[1]); }; h = Math.max(h, Math.min(e(pts[i]), e(pts[i + 1]))); }
      cb.push(h > 2.6 || !!(o.bridge && o.bridge(i)));
    }
    for (const want of [false, true]) for (let i = 0, j; i < cb.length; i = j) { for (j = i + 1; j < cb.length && cb[j] === cb[i];) j++; if (cb[i] === want && j - i < 4 && i > 0 && j < cb.length) cb.fill(!want, i, j); }
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1];
      const seg = Math.hypot(b.x - a.x, b.y - a.y); run += seg;
      const depth = Render.depth(a.x, a.y, a.z);
      if (depth < -60 || depth > Render.drawDist + 300) continue;
      d = Math.max(1, Render.distTo([a.x, a.y, a.z]));   // 안개는 이 조각까지의 거리로
      const asph = cb[i] ? Scene.haze(shade(Scene.pal.conc, 0.97 + ihash(Math.floor(run / 6)) * 0.06), d) : Scene.roadTone(run, d), bar = Scene.haze('#cfcdc4', d), deck = Scene.haze('#a9a69d', d), fillC = Scene.haze('#6d7f4b', d);
      const surf = o.surf ? Scene.haze(o.surf(i), d) : asph;
      const la = -this.wL(a), lb = -this.wL(b), ra = this.wR(a), rb = this.wR(b);
      Scene.quad(this.side(a, la), this.side(b, lb), this.side(b, rb), this.side(a, ra), surf);
      // 양쪽 가장자리선 — 본선 램프와 같은 자리(차로 끝에서 0.22 m 안) · 같은 흰색이라 이어서 보인다
      Render.layer = 2;
      const white = Scene.haze(night ? '#eceade' : '#f2f2ec', d), up = (p) => 0.03 + (p.z3 ? 0.04 : 0);
      if (d < 900) for (const sd of [-1, 1]) {
        if (o.markSkip && o.markSkip(i, sd)) continue;
        const oa = sd * (a.h - 0.22), ob = sd * (b.h - 0.22);
        if (cb[i] && d < 400) { Render.layer = 1; Scene.quad(this.side(a, oa - 0.17, up(a)), this.side(b, ob - 0.17, up(b)), this.side(b, ob + 0.17, up(b)), this.side(a, oa + 0.17, up(a)), HwyTunnel.edge(Scene.pal, d)); Render.layer = 2; }
        Scene.quad(this.side(a, oa - 0.09, up(a)), this.side(b, ob - 0.09, up(b)), this.side(b, ob + 0.09, up(b)), this.side(a, oa + 0.09, up(a)), white);
      }
      Render.layer = 0;
      const forced = o.bridge && o.bridge(i);
      if (forced) Scene.quad(this.side(a, la, -1.8), this.side(b, lb, -1.8), this.side(b, rb, -1.8), this.side(a, ra, -1.8), Scene.haze('#8f8c84', d));
      for (const [k, off, ofb] of [[0, la, lb], [1, ra, rb]]) {
        const e0 = this.side(a, off), e1 = this.side(b, ofb);
        const g0 = this.ground(e0[0], e0[1]), g1 = this.ground(e1[0], e1[1]);
        const h = Math.min(a.z - g0, b.z - g1);
        if (h > 2.6 || forced) {      // 교량 — 거더 옆면 (두께 1.8 m)
          Scene.quad([e0[0], e0[1], e0[2] - 1.8], [e1[0], e1[1], e1[2] - 1.8], e1, e0, deck);
        } else if (!this.road.hg && (a.z > g0 + 0.05 || b.z > g1 + 0.05) && !(o.noFill && o.noFill(i))) {   // 성토 — 1 : 1.5 비탈로 땅까지
          const s = off < 0 ? -1 : 1, w0 = Math.max(0, a.z - g0) * 1.5 + 0.5, w1 = Math.max(0, b.z - g1) * 1.5 + 0.5;
          const f0 = this.side(a, off + s * w0), f1 = this.side(b, off + s * w1);
          f0[2] = this.ground(f0[0], f0[1]) - 0.2; f1[2] = this.ground(f1[0], f1[1]) - 0.2;
          Scene.quad(e0, e1, f1, f0, fillC);
        }
        // 난간 — 교량 · 높은 성토에만 (낮은 곳까지 세우면 기본 램프와 만나는 자리에서 벽이 뚝 끊겼다)
        if ((o.par || [])[k] && !(o.parSkip && o.parSkip(i, k)) && (h > 1.5 || forced)) {
          Scene.quad(e0, e1, [e1[0], e1[1], e1[2] + 1.0], [e0[0], e0[1], e0[2] + 1.0], bar);
        }
      }
      // 교각 — 땅에서 높이 뜬 곳에만. 밑에 다른 길이 있으면 그 밖으로 벌려 문형으로 (pierSet)
      const pe = o.pierEvery || 3;
      if (i % pe === 1 && !(o.noPier && o.noPier(i))) this.pierSet((w) => this.side(a, w), [0.3], a.z - 1.8, Math.atan2(a.dy, a.dx), 1.5, o.id, d, pierC);
    }
  },

  /** 교차로 앞 일반국도 방향 표지 — 왼쪽 · 오른쪽 갈 곳과 국도 번호 */
  texJunction(site) {
    const { cv, g } = this.canvas(512, 256, SIGN.blue), inf = site.inf;
    this.natShield(g, 256, 70, 46, 34, inf.nat);
    g.fillStyle = SIGN.white;
    this.fit(g, '← ' + inf.dest[0], 30, 170, 64, 220, 800);
    this.fit(g, inf.dest[1] + ' →', 482, 170, 64, 220, 800, 'right');
    this.fit(g, this.roman(inf.dest[0]), 34, 222, 30, 200, 700);
    this.fit(g, this.roman(inf.dest[1]), 478, 222, 30, 200, 700, 'right');
    return cv;
  },

  /* ----- 분기점 -----
     다른 고속도로(왕복 4 차로 — 한쪽 2 차로)가 노즈 자리에서 본선을 거더 교량으로 직각으로 건넌다. 방향마다(이 차도 국소 좌표):
       고리     진출로가 노즈에서 JCT_LOOP_T 만큼 간 뒤 오른쪽으로 270° 돌아, 건너는 길(본선 쪽으로 오는 차도)에 붙어
                '차로 늘어남'으로 합류한다 — 늘어난 3 차로는 끝까지 이어진다.
       바깥     건너는 길 같은 차도의 '진출 전용' 3 차로가 끝나는 곳에서 갈라져 큰 반지름으로 오른쪽으로 돌아
                바깥 접속점 O 에서 본선 진입로로 이어진다(고리를 둘러 간다).
     모의의 분기점 진출 · 진입 차(traffic.js JCT_*)는 rampT 를 이 길 위의 거리로 읽어 그대로 달린다(rampPose).
     건너는 길의 1 · 2 차로에는 배경 차가 차로마다 같은 속도로 다닌다 — 앞지르지 않으니 겹칠 일이 없다.
     좌표: 교차점(노즈의 본선 중심) 기준 t = 본선 오른쪽(n) 거리, w = 본선 진행(f) 거리. 국소(tl, wl) = 방향 부호 × (t, w). */
  JX: { LEN: 4000, RUN: 1350, LW: 3.6, L1: 1.6, SHO: 2.8, C: 14.0, R2: 400, BR: 64 },
  /** w (한쪽 차도의 바깥쪽 거리) → 선 · 끝 */
  jxEdge(a) { return this.JX.L1 + this.JX.LW * (2 + a) + this.JX.SHO; },
  jctBuildAll() {
    this.jx = []; this.jdirs = [];
    const done = new Map();
    for (const site of this.sites) {
      if (site.inf.type !== 'jct') continue;
      const key = Math.round(site.corr.roadS(site.s));
      let G = done.get(key);
      if (!G) { G = this.jctGroup(key); done.set(key, G); this.jx.push(G); }
      const D = this.jctDir(G, site); G.dirs.push(D); this.jdirs.push(D);
    }
    for (const G of this.jx) G.cars = this.crossCars(G);
  },
  jctGroup(key) {
    const rd = this.road, g = rd.at(key), X = this.JX, T0 = rd._terr0 || rd.terrain.bind(rd);
    const G = { key, cx: g.x, cy: g.y, fx: Math.cos(g.hdg), fy: Math.sin(g.hdg), nx: Math.sin(g.hdg), ny: -Math.cos(g.hdg), z0: g.z, dirs: [] };
    /* 종단 — 본선 위 8.5 m 교량에서 시작해 지형을 따르되 경사 4 % 를 넘지 않는다.
       ★ 지형을 그대로 따르게 두면 먼 언덕을 수십 도로 오르내렸다(롤러코스터) — 깎기는 지형을 파서 맞춘다(levelPads) */
    const ds = 10, n = Math.round(2 * (X.LEN + 60) / ds) + 1, ts = [], gr = [];
    for (let i = 0; i < n; i++) {
      const t = -(X.LEN + 60) + i * ds; ts.push(t);
      let m = -1e9;
      for (const w of [-15, 0, 15]) { const p = this.W(G, t, w); m = Math.max(m, T0(p[0], p[1]), rd.waterZ); }
      gr.push(m);
    }
    const tgt = gr.map((_, i) => { let s = 0, k = 0; for (let j = -8; j <= 8; j++) { s += gr[clamp(i + j, 0, n - 1)]; k++; } return s / k + 1.2; });
    /* ★ 교량 높이는 본선 위 8.5 m 와, 본선 깎기 비탈 위 땅(|t| 40~110 m) + 0.8 m 중 높은 쪽 —
       깎기 구간에서 본선 기준으로만 잡으면 건너는 길이 본선 비탈 속에 묻혀 끊겨 보였다 */
    let zTop = -1e9;
    for (let i = 0; i < n; i++) if (Math.abs(ts[i]) > 40 && Math.abs(ts[i]) < 110) zTop = Math.max(zTop, gr[i]);
    const zc = Math.max(g.z + 8.5, zTop + 0.8), z = new Float32Array(n), ic = Math.round((0 - ts[0]) / ds), lim = 0.04 * ds;
    const bridge = (t) => Math.abs(t) <= X.BR - 4;
    for (let i = 0; i < n; i++) if (bridge(ts[i])) z[i] = zc;
    for (let i = ic + 1; i < n; i++) if (!bridge(ts[i])) z[i] = clamp(tgt[i], z[i - 1] - lim, z[i - 1] + lim);
    for (let i = ic - 1; i >= 0; i--) if (!bridge(ts[i])) z[i] = clamp(tgt[i], z[i + 1] - lim, z[i + 1] + lim);
    // 종단 곡선 — 꺾임을 둥글게 (교량 구간은 그대로)
    for (let pass = 0; pass < 3; pass++) {
      const z2 = z.slice();
      for (let i = 2; i < n - 2; i++) if (!bridge(ts[i])) z2[i] = (z[i - 2] + z[i - 1] + z[i] + z[i + 1] + z[i + 2]) / 5;
      z.set(z2);
    }
    for (let i = 0; i < n; i++) z[i] = Math.max(z[i], rd.waterZ + 1.6);
    G.ts = ts; G.zs = z; G.ds = ds; G.gr = gr;
    // 양쪽 팔 끝 — 휘어 돌아온 본선과 다시 만나기 전에 멈춘다
    G.t0 = -X.LEN; G.t1 = X.LEN;
    for (const sg of [1, -1]) for (let t = 600; t < X.LEN; t += 50) {
      const p = this.W(G, sg * t, 0); let hit = false;
      for (let i = 0; i < rd.n && !hit; i += 20) if (Math.abs(rd.X[i] - p[0]) < 220 && Math.abs(rd.Y[i] - p[1]) < 220) hit = true;
      if (hit) { if (sg > 0) G.t1 = Math.max(600, t - 60); else G.t0 = -Math.max(600, t - 60); break; }
    }
    return G;
  },
  /** (t, w) → 세계 [x, y] */
  W(G, t, w) { return [G.cx + G.nx * t + G.fx * w, G.cy + G.ny * t + G.fy * w]; },
  TW(G, x, y) { const dx = x - G.cx, dy = y - G.cy; return [dx * G.nx + dy * G.ny, dx * G.fx + dy * G.fy]; },
  zX(G, t) {
    const f = clamp((t - G.ts[0]) / G.ds, 0, G.ts.length - 1.001), i = Math.floor(f);
    return G.zs[i] + (G.zs[i + 1] - G.zs[i]) * (f - i);
  },
  /** 한 방향의 고리 · 바깥 연결로 */
  jctDir(G, site) {
    const corr = site.corr, sg = corr.dir, X = this.JX, S = site.s, TB = JCT_LOOP_T;
    /* ★ 국소 좌표(tl 옆 · wl 앞)는 건너는 길 곁(wl < C + 6)에서는 곧은 교차 좌표, 멀어지면(C + 46 넘어) 본선을 따라
       휘는 좌표(본선 s = S + wl, 중심선에서 tl). 곧은 좌표만 쓰면 휘어 가는 본선이 고리 · 연결로 밑으로 파고들어
       난간만 본선 차로 위에 떠 보였다 */
    const rd = this.road, medAt = (s) => rd.at(corr.roadS(clamp(s, 0, corr.L))).med;
    const Wl = (tl, wl) => {
      const g0 = this.W(G, sg * tl, sg * wl), k = smoothstep((wl - X.C - 6) / 40);
      if (k <= 0) return g0;
      const p = this.P(corr, S + wl, tl - medAt(S + wl), 0);
      return [g0[0] + (p[0] - g0[0]) * k, g0[1] + (p[1] - g0[1]) * k];
    };
    const zAtL = (tl) => this.zX(G, sg * tl);
    const D = { corr, S, name: site.name, sg, G };
    const mk = (pts) => {           // [tl, wl, z, 반폭, 오른쪽 길어깨] → { x, y, z, h, sr, dx, dy } + 누적 길이
      const out = pts.map(([tl, wl, z, h, sr]) => { const p = Wl(tl, wl); return { x: p[0], y: p[1], z, tl, wl, h: h || RAMP_HALF, sr: sr || RAMP_SH, dx: 0, dy: 0 }; });
      const len = [0];
      for (let i = 0; i < out.length; i++) {
        const a = out[Math.max(0, i - 1)], b = out[Math.min(out.length - 1, i + 1)];
        const dx = b.x - a.x, dy = b.y - a.y, l = Math.hypot(dx, dy) || 1; out[i].dx = dx / l; out[i].dy = dy / l;
        if (i) len.push(len[i - 1] + Math.hypot(out[i].x - out[i - 1].x, out[i].y - out[i - 1].y));
      }
      return { pts: out, len, L: len[len.length - 1] };
    };
    const lane3 = X.L1 + X.LW * 2.5;                 // 3 차로 가운데 (10.6)
    // 고리 — 진출로 TB 지점에서
    const b0 = this.P(corr, S + TB, corr.rampLat(TB), corr.rampDz(TB));
    const t0 = corr.rampLat(TB) + medAt(S + TB), w0 = TB;
    const ph0 = Math.atan2(corr.rampLat(TB + 2) - corr.rampLat(TB), 2), RL = (w0 - X.C) / (1 + Math.sin(ph0));
    const loop = [], nArc = 64;
    let zM = zAtL(t0 + RL);
    for (let k = 0; k <= nArc; k++) {
      const ph = ph0 + (1.5 * Math.PI - ph0) * k / nArc;
      loop.push([t0 + RL * (-Math.cos(ph) + Math.cos(ph0)), w0 + RL * (Math.sin(ph) - Math.sin(ph0)), b0[2] + (zM - b0[2]) * smoothstep(k / nArc), corr.rampHalf(TB + RL * (1.5 * Math.PI - ph0) * k / nArc)]);
    }
    const tA = loop[loop.length - 1][0];
    D.mS = tA - 15; D.mE = tA - 115;                  // 합류 — 붙어 달리다(15 m) 100 m 에 걸쳐 3 차로로
    for (let tl = tA - 5; tl > -X.RUN; tl -= (tl > D.mE - 40 ? 5 : 20)) {
      const k = smoothstep((D.mS - tl) / (D.mS - D.mE));
      loop.push([tl, X.C + (lane3 - X.C) * k, zAtL(tl) - (tl > D.mE ? 0.03 : 0), RAMP_HALF, lerp(RAMP_SH, 2.58, k)]);
    }
    // ★ 땅 위로 — 사이를 직선으로 이으면 언덕에 묻힌다. 땅 + 0.5 m 아래로 내려가지 않게 하고 경사 6 % 로 다듬는다
    /* ★ 땅 위로 — 양 끝을 직선(종단)으로 이으면 사이의 언덕에 묻힌다. 땅 + 0.5 m 까지 올리되, 양 끝에서 6 % 로
       닿을 수 있는 높이까지만 — 그 이상 올리면 본선 깎기 구간의 시작점에서 계단이 졌다 */
    const lift = (arr, from, to) => {
      const d = [0];
      for (let i = from + 1; i <= to; i++) { const q0 = Wl(arr[i - 1][0], arr[i - 1][1]), q1 = Wl(arr[i][0], arr[i][1]); d.push(d[d.length - 1] + Math.hypot(q1[0] - q0[0], q1[1] - q0[1])); }
      const z0 = arr[from][2], z1 = arr[to][2], Lt = d[d.length - 1];
      for (let i = from + 1; i < to; i++) {
        const q = Wl(arr[i][0], arr[i][1]), k = i - from;
        const cap = Math.min(this.ground(q[0], q[1]) + 0.5, z0 + 0.06 * d[k], z1 + 0.06 * (Lt - d[k]));
        arr[i][2] = Math.max(arr[i][2], cap);
      }
      for (let q = 0; q < 6; q++) { let pz = arr[from][2]; for (let i = from + 1; i < to; i++) { const z = arr[i][2]; arr[i][2] = (pz + z * 2 + arr[i + 1][2]) / 4; pz = z; } }      // 잔 땅 기복은 다듬는다
    };
    /* ★ 고리는 본선 노면 높이 아래로 내려가지 않는다 — 본선이 오르막인 쪽(반대 방향)에서는 고리가 갈라진 자리의
       노면 · 풀밭 밑으로 묻혀 난간만 본선 곁에 떠 보였다 */
    for (let i = 0; i <= nArc; i++) {
      const [tl, wl] = loop[i], fl = this.P(corr, S + wl, tl - medAt(S + wl), 0)[2] + 0.04;
      loop[i][2] = Math.max(loop[i][2], fl);
    }
    lift(loop, 0, nArc);
    D.loop = mk(loop); D.nArc = nArc;
    D.loopEnd = D.loop.pts.findIndex((p) => p.tl <= D.mE);
    // 바깥 연결로 — 먼 곳의 진출 전용 3 차로 → 갈라짐 → 큰 원호 → O
    const o0 = this.P(corr, S + RAMP_LEN, corr.rampLat(RAMP_LEN), corr.rampDz(RAMP_LEN));
    const tO = corr.rampLat(RAMP_LEN) + medAt(S + RAMP_LEN), wO = RAMP_LEN;
    const R2 = Math.min(X.R2, wO - X.C - 25), tD = tO + R2;
    D.xS = tD + 120; D.xE = tD + 20;                  // 갈라짐 — 3 차로에서 100 m 에 걸쳐 빠져나와 50 m 붙어 달린다(tD+20 → tD)
    const out = [];
    for (let tl = X.RUN; tl > tD; tl -= (tl > D.xS + 40 ? 20 : 5)) {
      const k = smoothstep((D.xS - tl) / (D.xS - D.xE));
      out.push([tl, lane3 + (X.C - lane3) * k, zAtL(tl) - (tl < D.xS ? 0.03 : 0), RAMP_HALF, lerp(2.58, RAMP_SH, k)]);
    }
    const zD = zAtL(tD), nA = 70, arcL = R2 * Math.PI / 2, strL = Math.max(0, wO - (X.C + R2));
    for (let k = 0; k <= nA; k++) {
      const ph = 1.5 * Math.PI + 0.5 * Math.PI * k / nA, f = (arcL * k / nA) / (arcL + strL);
      out.push([tD + R2 * (-Math.cos(ph)), X.C + R2 * (Math.sin(ph) + 1), zD + (o0[2] - zD) * smoothstep(f)]);
    }
    for (let w = X.C + R2 + 6; w < wO; w += 6) out.push([tO, w, zD + (o0[2] - zD) * smoothstep((arcL + w - X.C - R2) / (arcL + strL))]);
    out.push([tO, wO, o0[2]]);
    lift(out, out.findIndex((q) => q[0] <= tD), out.length - 1);
    D.onP = mk(out);
    D.onStart = D.onP.pts.findIndex((p) => p.tl < D.xS);
    return D;
  },
  /** 3 차로가 있나 (0 · 1) — 이 차도 국소 tl */
  jxLane3(D, tl) { return tl <= D.mE || tl >= D.xS ? 1 : 0; },
  /** 경로 위 거리 d 의 자리 */
  pathAt(P, d) {
    let lo = 0, hi = P.len.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (P.len[m] <= d) lo = m; else hi = m; }
    const a = P.pts[lo], b = P.pts[hi], f = clamp((d - P.len[lo]) / Math.max(1e-6, P.len[hi] - P.len[lo]), 0, 1);
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f + 0.03, hdg: Math.atan2(b.y - a.y, b.x - a.x) };
  },
  /** 모의 램프 차의 자리 — 분기점이 아니면 null (기본 램프 그대로) */
  rampPose(v, corr) {
    const q = this.sitePose(v, corr); if (q || !this.jdirs || !this.jdirs.length) return q;
    if (v.onRamp) {
      if (!v.onRamp.jct || v.rampT <= RAMP_LEN) return null;
      const D = this.jdirs.find((x) => x.corr === corr && x.name === v.onRamp.name); if (!D) return null;
      const d = D.onP.L - (v.rampT - RAMP_LEN);
      return d < 0 ? { hide: true } : this.pathAt(D.onP, d);
    }
    if (v.rampT <= JCT_LOOP_T) return null;
    const S = v.s - v.rampT, D = this.jdirs.find((x) => x.corr === corr && Math.abs(x.S - S) < 1); if (!D) return null;
    const d = v.rampT - JCT_LOOP_T;
    return d > D.loop.L ? { hide: true } : this.pathAt(D.loop, d);
  },
  /** 건너는 길의 배경 차 — 차로마다 같은 속도 · 고정 간격 */
  crossCars(G) {
    const rng = new RNG(G.key * 31 + 7), cars = [], X = this.JX;
    const cfg = { limit: 100 };
    for (const side of [1, -1]) for (let lane = 0; lane < 2; lane++) {
      const v0 = lane === 0 ? 27.5 : 24.0, span = G.t1 - G.t0;
      let ph = rng.range(0, 60);
      while (ph < span) {
        const r = rng.next(), cls = r < 0.78 ? 'car' : r < 0.93 ? 'truck' : 'bus';
        const v = new Vehicle().init(cls, rng, cfg);
        v.jx = { side, w: side * (X.L1 + X.LW * (lane + 0.5)), v0, ph };
        cars.push(v);
        ph += v.len + rng.range(lane === 0 ? 70 : 45, lane === 0 ? 260 : 190);
      }
    }
    return cars;
  },
  jct(site) {
    const G = this.jx && this.jx.find((g) => g.key === Math.round(site.corr.roadS(site.s))); if (!G) return;
    if (this._crossDone.has(G.key)) return;
    this._crossDone.add(G.key);
    const d0 = Math.hypot(G.cx - Render.cx, G.cy - Render.cy); if (d0 > 3200) return;
    this.crossRoad(G);
    for (const D of G.dirs) this.jctRamps(D);
    this.drawCross(G);
  },
  /** 건너는 길의 배경 차 */
  drawCross(G) {
    const T = this.sc.time || performance.now() / 1000, span = G.t1 - G.t0;
    for (const v of G.cars) {
      const q = v.jx, s = ((q.ph + q.v0 * T) % span + span) % span, t = q.side > 0 ? G.t1 - s : G.t0 + s;
      const p = this.W(G, t, q.w), z = this.zX(G, t) + 0.03;
      const dep = Render.depth(p[0], p[1], z); if (dep < 1 || dep > Render.drawDist) continue;
      const h = Math.atan2(G.ny, G.nx) + (q.side > 0 ? Math.PI : 0);
      v.pose = { x: p[0], y: p[1], z, hdg: h }; v.v = q.v0; v.a = 0;
      Scene.vehicle(this.ctx, v, this.sc.corrA, this.sc);
    }
  },
  /** 건너는 고속도로 — 노면 · 노면 표시 · 중앙분리대 · 방호 · 교량(거더 · 교각) · 성토 */
  crossRoad(G, ta0, tb0) {
    const X = this.JX, night = this.sc.timeOfDay === 'night', ctx = this.ctx;
    const A = G.dirs.find((D) => D.sg > 0), B = G.dirs.find((D) => D.sg < 0);
    const a3 = (side, t) => { const D = side > 0 ? A : B; return D ? this.jxLane3(D, side * t) : 0; };
    // 붙어 달리는 연결로가 있는 곳 — 그쪽 방호를 비운다
    const attached = (side, t) => { const D = side > 0 ? A : B; if (!D) return false; const tl = side * t; return (tl < D.loop.pts[D.nArc].tl + 4 && tl > D.mE - 2) || (tl > D.xE - 60 && tl < D.xS + 2); };
    const P3 = (t, w, dz) => { const p = this.W(G, t, w); return [p[0], p[1], this.zX(G, t) + (dz || 0)]; };
    const stations = [];
    const T0 = ta0 == null ? G.t0 : ta0, T1 = tb0 == null ? G.t1 : tb0, cs = Render.rec && Render.rec.D > 500 ? 20 : 5;
    for (let t = T0; t < T1; t += Math.abs(t) < 260 ? cs : 20) stations.push(t);
    stations.push(T1);
    for (let i = 0; i + 1 < stations.length; i++) {
      const ta = stations[i], tb = stations[i + 1], tm = (ta + tb) / 2;
      const pm = P3(tm, 0), d = Math.max(1, Render.distTo([pm[0], pm[1], pm[2]]));
      const dep = Render.depth(pm[0], pm[1], pm[2]); if (dep < -40 || dep > Render.drawDist + 200) continue;
      
      const white = Scene.haze(night ? '#eceade' : '#f2f2ec', d), conc = Scene.haze('#cfcdc4', d), deck = Scene.haze('#a9a69d', d), fillC = Scene.haze('#6d7f4b', d);
      const Q = (t0, t1, w0, w1, dz, col) => Scene.quad(P3(t0, w0, dz), P3(t1, w0, dz), P3(t1, w1, dz), P3(t0, w1, dz), col);
      const ga = Math.max(this.ground(...this.W(G, tm, -14)), this.ground(...this.W(G, tm, 14)));
      const zr = this.zX(G, tm), isBr = Math.abs(tm) < X.BR || zr - ga > 7;
      const asph = isBr ? Scene.haze(shade(Scene.pal.conc, 0.97 + ihash(Math.floor(ta / 6)) * 0.06), d) : Scene.roadTone(ta, d), shoulder = Scene.haze(isBr ? shade(Scene.pal.conc, 0.95) : shade(Scene.pal.road, 0.86), d);
      const mk = (t0, t1, w0, w1, dz) => {      // 흰 선 — 콘크리트 위에서는 어두운 테두리를 먼저 깐다
        if (isBr && d < 400) { const e = Math.sign(w1 - w0) * 0.08; Render.layer = 1; Q(t0, t1, w0 - e, w1 + e, dz, HwyTunnel.edge(Scene.pal, d)); Render.layer = 2; }
        Q(t0, t1, w0, w1, dz, white);
      };
      for (const side of [1, -1]) {
        const a = a3(side, tm), E = this.jxEdge(a), eL = X.L1 + X.LW * (2 + a);
        Render.grain = !!Render.gpuFog;
        Q(ta, tb, side * 0.6, side * eL, 0, asph);
        Q(ta, tb, side * eL, side * E, 0, attached(side, tm) ? asph : shoulder);       // 연결로가 붙는 곳은 같은 아스팔트로 — 색 띠가 끊겨 보였다
        Render.grain = false;
        Render.layer = 2;
        if (d < 900) {
          mk(ta, tb, side * (X.L1 - 0.22), side * (X.L1 - 0.08), 0.03);                         // 안쪽 가장자리
          const dash = (w, wid, on, per) => { for (let k = Math.floor(ta / per); k * per < tb; k++) { const p = Math.max(ta, k * per), q = Math.min(tb, k * per + on); if (q > p) mk(p, q, side * (w - wid / 2), side * (w + wid / 2), 0.03); } };      // 자리로 끊는다 — 단면 간격으로 끊으면 먼 데서 실선이 됐다
          dash(X.L1 + X.LW, 0.15, 8, 20);
          if (a) { const D = side > 0 ? A : B, tl = side * tm, nearX = D && (Math.abs(tl - D.mE) < 220 || Math.abs(tl - D.xS) < 300); dash(X.L1 + 2 * X.LW, nearX ? 0.3 : 0.15, nearX ? 3 : 8, nearX ? 6 : 20); }
          mk(ta, tb, side * (eL - 0.09), side * (eL + 0.09), 0.03);
        }
        Render.layer = 0;
        // 바깥 — 교량이면 콘크리트 난간 · 거더, 아니면 성토 비탈과 높은 곳만 가드레일
        const e0 = P3(ta, side * E), e1 = P3(tb, side * E);
        if (isBr) {
          Scene.quad([e0[0], e0[1], e0[2] - 1.8], [e1[0], e1[1], e1[2] - 1.8], e1, e0, deck);
          if (!attached(side, tm)) { Scene.quad(e0, e1, [e1[0], e1[1], e1[2] + 1.0], [e0[0], e0[1], e0[2] + 1.0], conc); Scene.quad([e0[0], e0[1], e0[2] + 1.0], [e1[0], e1[1], e1[2] + 1.0], P3(tb, side * (E - 0.4), 1.0), P3(ta, side * (E - 0.4), 1.0), conc); }
        } else {
          const g0 = this.ground(e0[0], e0[1]), g1 = this.ground(e1[0], e1[1]);
          if (!this.road.hg && (e0[2] > g0 + 0.05 || e1[2] > g1 + 0.05)) {
            const w0 = Math.max(0, e0[2] - g0) * 1.5 + 0.6, w1 = Math.max(0, e1[2] - g1) * 1.5 + 0.6;
            const f0 = P3(ta, side * (E + w0)), f1 = P3(tb, side * (E + w1));
            f0[2] = this.ground(f0[0], f0[1]) - 0.2; f1[2] = this.ground(f1[0], f1[1]) - 0.2;
            Scene.quad(e0, e1, f1, f0, fillC);
          }
          if (!attached(side, tm) && zr - Math.min(g0, g1) > 2.0) {
            const r0 = P3(ta, side * (E - 0.5)), r1 = P3(tb, side * (E - 0.5)), beam = Scene.haze('#b9b9b4', d);
            Scene.quad([r0[0], r0[1], r0[2] + 0.55], [r1[0], r1[1], r1[2] + 0.55], [r1[0], r1[1], r1[2] + 0.8], [r0[0], r0[1], r0[2] + 0.8], beam);
          }
        }
      }
      // 중앙분리대 — 콘크리트 방호벽
      Q(ta, tb, -0.3, -0.3, 0, conc);
      Scene.quad(P3(ta, -0.3), P3(tb, -0.3), P3(tb, -0.3, 0.9), P3(ta, -0.3, 0.9), conc);
      Scene.quad(P3(ta, 0.3), P3(tb, 0.3), P3(tb, 0.3, 0.9), P3(ta, 0.3, 0.9), conc);
      Q(ta, tb, -0.3, 0.3, 0.9, conc);
      if (isBr) {
        // 바닥판 아랫면 · 교각 (본선 차로 위에는 세우지 않는다)
        const Ea = this.jxEdge(a3(1, tm)), Eb = this.jxEdge(a3(-1, tm));
        Q(ta, tb, -Eb, Ea, -1.8, deck);
        if (Math.abs(ta) > 24 && Math.floor(ta / 32) !== Math.floor(tb / 32)) this.pierSet((w) => P3(ta, w), [-(Eb - 4), 0, Ea - 4], this.zX(G, ta) - 1.8, Math.atan2(G.fy, G.fx), 1.8, 'x' + this.jx.indexOf(G), d, '#b9b6ad');
      }
    }
  },
  /** 한 방향의 고리 · 바깥 연결로와 합류 · 분류부 노면 표시 */
  jctRamps(D) {
    const X = this.JX, G = D.G, sg = D.sg, lane3 = X.L1 + X.LW * 2.5;
    const loopPts = D.loop.pts.slice(0, D.loopEnd + 1), onPts = D.onP.pts.slice(Math.max(0, D.onStart - 1));
    // 본선 램프와 만나는 두 끝은 4 m 겹친다 — 단면 방향이 조금 달라 쐐기 틈이 났다
    const ext = (p, k) => Object.assign({}, p, { x: p.x + p.dx * k, y: p.y + p.dy * k, z: p.z - 0.015 });
    loopPts.unshift(ext(loopPts[0], -4)); onPts.push(ext(onPts[onPts.length - 1], 4));
    // 건너는 길에 붙어 달리는 구간 — 고리는 원호 다음, 바깥 연결로는 원호 앞
    const tD = D.xE - 20;
    for (let i = 0; i < D.loop.pts.length; i++) D.loop.pts[i].z3 = i >= D.nArc && D.loop.pts[i].tl > D.mE - 2;
    for (const p of D.onP.pts) p.z3 = p.tl >= tD - 0.5 && p.tl < D.xS + 2 && Math.abs(p.wl - X.C) < 6;
    const zone = (p) => p.z3;
    const under = (p) => Math.abs(p.tl) < X.BR && Math.abs(p.wl) < 22;      // 건너는 길 곁에서 본선 · 진출로 위를 지나는 곳
    const opt = (pts) => ({
      par: [1, 1], parSkip: (i, k) => k === 0 && zone(pts[i]), noFill: (i) => zone(pts[i]), bridge: (i) => under(pts[i]),
      pierEvery: 3,
    });
    const gi = this.jx.indexOf(G) + '' + G.dirs.indexOf(D);
    this.strip(loopPts, 0, 0, Object.assign(opt(loopPts), { id: 'l' + gi }), 0);
    this.strip(onPts, 0, 0, Object.assign(opt(onPts), { id: 'o' + gi }), 0);
    // 합류 · 분류부 — 연결로 왼쪽 가장자리(흰 실선)와 그 사이 빗금
    const gore = (pts) => {
      let prev = null;
      for (const p of pts) {
        if (!zone(p)) { prev = null; continue; }
        const tl = p.tl, wr = p.wl - p.h + 0.22, w0 = X.L1 + 2 * X.LW;
        if (prev && Math.abs(prev.tl - tl) > 0.5) {
          const dist = Math.max(1, Render.distTo([p.x, p.y, p.z]));
          if (dist < 700) {
            const white = Scene.haze('#f2f2ec', dist);
            const L = (tt, ww) => { const q = this.W(G, sg * tt, sg * ww); return [q[0], q[1], this.zX(G, sg * tt) + 0.05]; };
            if (wr - w0 > 0.15) {
              Render.layer = 2;
              // 빗금 — 4 m 마다 비스듬히
              if (Math.floor(prev.tl / 4) !== Math.floor(tl / 4) && wr - w0 > 0.6) {
                const tm = Math.round(tl / 4) * 4;
                Scene.quad(L(tm, w0 + 0.1), L(tm + 0.35, w0 + 0.1), L(tm + 0.35 + (wr - w0) * 0.8, wr - 0.2), L(tm + (wr - w0) * 0.8, wr - 0.2), white);
              }
              Render.layer = 0;
            }
          }
        }
        prev = p;
      }
    };
    gore(D.loop.pts.slice(0, D.loopEnd + 2)); gore(onPts);
    void lane3;
  },
  /** 두 점(아래 가장자리 왼쪽 · 오른쪽)과 높이로 세운 판 */
  panelFree(a, b, H, key, make, dist) {
    Render.texQuad(key, make, [a, b, [b[0], b[1], b[2] + H], [a[0], a[1], a[2] + H]], this.bright);
  },

  /* ---------- 표지 그림 (캔버스) ---------- */
  canvas(w, h, bg) {
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    // 흰 테 (둥근 모서리)
    g.strokeStyle = SIGN.white; g.lineWidth = Math.max(4, h * 0.022);
    const r = h * 0.06, m = g.lineWidth * 1.4;
    g.beginPath(); g.roundRect ? g.roundRect(m, m, w - m * 2, h - m * 2, r) : g.rect(m, m, w - m * 2, h - m * 2); g.stroke();
    g.fillStyle = SIGN.white; g.textBaseline = 'alphabetic';
    return { cv, g };
  },
  text(g, s, x, y, px, weight, align) { g.font = `${weight || 800} ${px}px ${SIGN.font}`; g.textAlign = align || 'left'; g.fillText(s, x, y); return g.measureText(s).width; },
  roman(base) { return ROMAN[base] || ''; },
  /** 화살표 — 굵은 막대 + 머리, ang 은 화면 기준(0 = 위, 시계방향 +) */
  arrow(g, x, y, L, ang, w) {
    g.save(); g.translate(x, y); g.rotate(ang); g.fillStyle = SIGN.white;
    const hw = w || L * 0.14, hh = L * 0.36;
    g.fillRect(-hw / 2, -L / 2 + hh * 0.9, hw, L - hh * 0.9);
    g.beginPath(); g.moveTo(0, -L / 2); g.lineTo(hh * 0.8, -L / 2 + hh); g.lineTo(-hh * 0.8, -L / 2 + hh); g.closePath(); g.fill();
    g.restore();
  },
  /** 고속국도 노선 방패 — 위 빨강 · 아래 파랑 · 흰 숫자 */
  shield(g, x, y, s, no) {
    g.save(); g.translate(x, y);
    const w = s, h = s * 1.08;
    const path = () => { g.beginPath(); g.moveTo(-w / 2, -h / 2); g.quadraticCurveTo(0, -h / 2 + h * 0.1, w / 2, -h / 2); g.lineTo(w / 2, h * 0.05); g.quadraticCurveTo(w / 2, h * 0.42, 0, h / 2); g.quadraticCurveTo(-w / 2, h * 0.42, -w / 2, h * 0.05); g.closePath(); };
    path(); g.fillStyle = '#ffffff'; g.fill();
    g.save(); path(); g.clip();
    g.fillStyle = '#1b4fa0'; g.fillRect(-w, -h, w * 2, h * 2);
    g.fillStyle = '#d42a26'; g.fillRect(-w, -h, w * 2, h * 0.78);      // 위 28 % 빨강
    g.restore();
    path(); g.lineWidth = s * 0.06; g.strokeStyle = '#ffffff'; g.stroke();
    g.fillStyle = '#ffffff'; g.font = `900 ${s * (no >= 100 ? 0.4 : 0.5)}px ${SIGN.font}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(no), 0, h * 0.12);
    g.restore(); g.textBaseline = 'alphabetic';
  },
  /** 글씨를 maxW 안에 맞춘다 (넘치면 줄인다) — 그린 폭을 돌려준다 */
  fit(g, str, x, y, px, maxW, weight, align) {
    g.font = `${weight || 800} ${px}px ${SIGN.font}`;
    const w = g.measureText(str).width;
    if (w > maxW) { px *= maxW / w; }
    return this.text(g, str, x, y, px, weight, align);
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
  /** 나가는 차로 그림 — 좁아지는 차로 둘과 오른쪽으로 갈라지는 화살표 */
  exitPicto(g, x, y, w, h) {
    g.save(); g.fillStyle = SIGN.white; g.strokeStyle = SIGN.white;
    g.beginPath(); g.moveTo(x, y + h); g.lineTo(x + w * 0.24, y + h); g.lineTo(x + w * 0.34, y); g.lineTo(x + w * 0.22, y); g.closePath(); g.fill();
    g.beginPath(); g.moveTo(x + w * 0.42, y + h); g.lineTo(x + w * 0.58, y + h); g.lineTo(x + w * 0.56, y + h * 0.5); g.lineTo(x + w * 0.47, y + h * 0.5); g.closePath(); g.fill();
    g.lineWidth = w * 0.13; g.lineCap = 'butt';
    g.beginPath(); g.moveTo(x + w * 0.515, y + h * 0.56); g.quadraticCurveTo(x + w * 0.56, y + h * 0.22, x + w * 0.8, y + h * 0.2); g.stroke();
    g.beginPath(); g.moveTo(x + w, y + h * 0.18); g.lineTo(x + w * 0.74, y - h * 0.04); g.lineTo(x + w * 0.76, y + h * 0.44); g.closePath(); g.fill();
    g.restore();
  },
  /** 출구 꼬리표 — 검은 칸의 출구 번호 · 이름 · 나가는 차로 그림 */
  texTab(site) {
    const W = 1024, H = 280, inf = site.inf, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const g = cv.getContext('2d'), m = 10, r = 26;
    const rr = (x, y, w, h, rad) => { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, rad) : g.rect(x, y, w, h); };
    g.fillStyle = SIGN.green; g.fillRect(0, 0, W, H);
    g.font = `800 172px ${SIGN.font}`;
    const wN = Math.max(250, g.measureText(String(inf.no)).width + 80);
    g.fillStyle = '#000'; rr(m + 12, m + 12, wN, H - 2 * (m + 12), r * 0.6); g.fill();
    g.fillStyle = SIGN.white; this.text(g, String(inf.no), m + 12 + wN / 2, H * 0.73, 172, 800, 'center');
    g.strokeStyle = SIGN.white; g.lineWidth = 12; rr(m, m, W - 2 * m, H - 2 * m, r); g.stroke();
    g.fillStyle = SIGN.white;
    this.fit(g, inf.base + (inf.type === 'jct' ? 'JC' : ''), m + wN + 60, H * 0.72, 160, W - wN - 330, 800);
    this.exitPicto(g, W - 230, 52, 180, 176);
    return cv;
  },
  /** 본판 — 나들목 · 분기점 (휴게소는 texRest). dist 가 없으면 출구 자리 표지(↗ 만) */
  texMain(site, dist) {
    const inf = site.inf, t = inf.type;
    if (t === 'rest') return this.texRest(site, dist);
    const { cv, g } = this.canvas(1024, 440, SIGN.green);
    if (t === 'jct') this.shield(g, 128, 220, 160, inf.route);
    else this.natShield(g, 128, 220, 88, 66, inf.nat);
    const dests = t === 'jct' ? inf.otherDest : [inf.base, inf.dest[0]];
    const x0 = 238, xR = 815;
    dests.forEach((p, i) => {
      const y = i ? 375 : 195;
      const w = this.fit(g, p, x0, y, 118, 280, 800);
      this.fit(g, this.roman(p), x0 + w + 20, y - 6, 56, xR - (x0 + w + 20), 700);
    });
    if (dist) { this.arrow(g, 912, 150, 180, Math.PI / 4, 48); this.fit(g, dist, 912, 392, 84, 160, 800, 'center'); }
    else this.arrow(g, 895, 225, 270, Math.PI / 4, 66);
    return cv;
  },
  /** 분기점 문형 표지 왼쪽 판 — 본선 (방패 · 갈 곳 · 차로마다 ↓) */
  texJctMain(site, nLanes, dist, aspect) {
    const W = 1024, H = Math.round(W / aspect / 2) * 2, { cv, g } = this.canvas(W, Math.min(1024, H), SIGN.green);
    const h = cv.height, dest = this.dirDest[site.corr.dir];
    this.shield(g, 120, h * 0.27, h * 0.34, this.mainRoute);
    const w = this.fit(g, dest, 230, h * 0.36, h * 0.245, W * 0.45, 800);
    this.fit(g, this.roman(dest), 250 + w, h * 0.35, h * 0.1, W * 0.3, 700);
    if (dist) this.text(g, dist, W - 50, h * 0.35, h * 0.18, 800, 'right');
    for (let i = 0; i < nLanes; i++) this.arrow(g, W * (i + 0.5) / nLanes, h * 0.75, h * 0.32, Math.PI, h * 0.05);
    return cv;
  },
  /** 분기점 문형 표지 오른쪽 판 — 갈라지는 노선 (방패 · 갈 곳 · ↘) */
  texJctOut(site, dist, aspect) {
    const W = 512, { cv, g } = this.canvas(W, Math.min(1024, Math.round(W / aspect)), SIGN.green), inf = site.inf, h = cv.height;
    this.shield(g, W / 2, h * 0.19, h * 0.26, inf.route);
    this.fit(g, inf.otherDest[0], W / 2, h * 0.5, h * 0.145, W * 0.86, 800, 'center');
    this.fit(g, inf.otherDest[1], W / 2, h * 0.67, h * 0.145, W * 0.86, 800, 'center');
    if (dist) this.text(g, dist, W / 2, h * 0.93, h * 0.14, 800, 'center');
    else this.arrow(g, W / 2, h * 0.84, h * 0.22, Math.PI / 4, h * 0.05);
    return cv;
  },
  texGore(word, bg) {
    const { cv, g } = this.canvas(512, 340, bg);
    this.fit(g, word, 256, 160, 136, 440, 900, 'center');
    this.arrow(g, 256, 262, 130, Math.PI / 4, 32);
    return cv;
  },
  texGoreJct(inf) {
    const { cv, g } = this.canvas(512, 340, SIGN.green);
    this.shield(g, 130, 150, 150, inf.route);
    this.fit(g, inf.otherDest[0], 360, 182, 100, 230, 900, 'center');
    this.arrow(g, 256, 280, 100, Math.PI / 4, 26);
    return cv;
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
    if (dist) { this.arrow(g, 912, 150, 180, Math.PI / 4, 48); this.fit(g, dist, 912, 392, 84, 160, 800, 'center'); }
    else this.arrow(g, 895, 225, 270, Math.PI / 4, 66);
    return cv;
  },
  texNextRest(km) {
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 156;
    const g = cv.getContext('2d'); g.fillStyle = SIGN.blue; g.fillRect(0, 0, 1024, 156);
    g.strokeStyle = SIGN.white; g.lineWidth = 8; g.strokeRect(10, 10, 1004, 136);
    g.fillStyle = SIGN.white; this.text(g, '다음 휴게소', 50, 104, 70); this.text(g, km + 'km', 974, 108, 80, 900, 'right');
    return cv;
  },
  texRestPylon(site) {
    const { cv, g } = this.canvas(512, 512, SIGN.blue);
    this.text(g, site.inf.base, 256, 150, 110, 900, 'center');
    this.text(g, '휴게소', 256, 260, 96, 900, 'center');
    const k = 0.62, wP = (3 * 1.18 + 1) * 150 * k;
    g.save(); g.translate((512 - wP) / 2, 318); g.scale(k, k); this.pictos(g, 0, 0, 150); g.restore();
    return cv;
  },
};
