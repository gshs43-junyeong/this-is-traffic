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
     나들목 · 분기점의 연결로는 형식마다 다르다 (hwyic.js).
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
      let route = SIGN.routes[h(ic.name) % SIGN.routes.length]; for (let i = SIGN.routes.indexOf(route); (route - this.mainRoute) % 2 === 0;) route = SIGN.routes[++i % SIGN.routes.length];      // 가로지르는 노선 — 본선과 축이 다르다(홀짝)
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
        this.sites.push({ corr, s: ic.s, name: ic.name, sky: !!ic.sky, inf, nextRest: nextRest ? Math.round((nextRest.s - ic.s) / 1000) : null, prevEnd });
      });
    }
    // 도시 자리를 정하려면 나들목이, 건너는 길의 높이를 정하려면 고른 도시 땅이 있어야 한다 — 나들목을 두 번 놓는다
    if (!road._terrN) road._terrN = road.terrain.bind(road); road._terr0 = road._terrN; this.sdOf = null;
    this.jctBuildAll(); HwyCity.plan(road, this.sites, road._terrN); HwyCity.ground(road);
    road._terr0 = (x, y) => HwyCity.grade(road, x, y, road._terrN(x, y)); this.sdOf = new Map(this.jx.map((G) => [G.key, { sd: G.sd, form: G.form }])); this.jctBuildAll();
    HwyCity.ground(road, this.cityLines());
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
  /** 도시를 지나는 건너는 길 · 국도의 가운데 [x, y, z] — 도시 땅이 이 높이에 맞춰 붙는다 */
  cityLines() {
    const L = []; for (const G of this.jx) {
      if (!G.toll) for (let t = G.t0; t <= G.t1; t += 12) if (Math.abs(t) > G.BR + 120) { const p = this.W(G, t, 0); L.push([p[0], p[1], this.zX(G, t) - 0.6]); }
      if (G.nat) for (const p of G.nat.path.pts) L.push([p.x, p.y, p.z - 0.6]);
    } return L;
  },
  /* ★ 휴게소 주차장 · 영업소 자리의 땅을 고른다 — 지형을 그대로 두면 깎기 구간에서 휴게소가 산에 묻혀 안 보였다.
     자리마다 돌린 직사각형(본선 방향)을 두고, 바닥판보다 0.7 m 낮게(더 붙이면 먼 거리에서 깊이가 겹쳐 잔디가 바닥을 뚫는다), 안에서는 그 높이, 밖으로 35 m 에 걸쳐 원래 지형으로 돌아간다 */
  levelPads() {
    const rd = this.road;
    const pads = []; rd.benches = [];
    for (const site of this.sites) {
      const t = site.inf.type, G = site.G;
      if (t !== 'rest') {      // 요금소 광장 · 사무실, 그리고 일반국도 띠
        if (G.tsite !== site) continue; const T = this.TOLL, H = G.hdg;
        for (const [v0, v1] of [[this.TV - 25, T.vRoad - 4], [T.vRoad - 14, T.vRoad + 14]]) { const c = site.fr.P(0, (v0 + v1) / 2, -0.7); pads.push({ x: c[0], y: c[1], z: c[2], fx: Math.cos(H), fy: Math.sin(H), ha: 70, hc: (v1 - v0) / 2 }); }
        continue;
      }
      const corr = site.corr, o = this.outer(corr, site.s);
      const z = this.P(corr, o.s, o.u, o.dz)[2] - 0.7, boxes = [[o.u - 6, o.u + 84, 250]];
      rd.benches.push({ k: corr.dir > 0 ? 0 : 1, s: corr.roadS(o.s), ha: 232, u1: o.u + 80, dz: (a) => corr.rampDz(RAMP_LEN - Math.min(RAMP_LEN, Math.abs(a))) - 0.7 });
      for (const [u0, u1, ha] of boxes) {
        const c = this.P(corr, o.s, (u0 + u1) / 2, 0), f = this.P(corr, o.s + 1, (u0 + u1) / 2, 0);
        const fx = f[0] - c[0], fy = f[1] - c[1], L = Math.hypot(fx, fy) || 1;
        pads.push({ x: c[0], y: c[1], z, fx: fx / L, fy: fy / L, ha, hc: (u1 - u0) / 2 });
      }
    }
    rd.pads = pads;
    /* 덧길 표본 — 64 m 칸으로 찾는다. 길마다 가장 가까운 표본 하나 */
    rd.auxPts = [];
    const H = new Map(), put = (id, x, y, z, h, dx, dy, cut) => {
      rd.auxPts.push(x, y);
      const q = { id, x, y, z, h, dx, dy, cut, T: rd._terr0(x, y) };
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const k = (Math.floor(x / 64) + a) + ',' + (Math.floor(y / 64) + b); if (!H.has(k)) H.set(k, []); H.get(k).push(q); }
      return q;
    };
    /* 흙쌓기냐 다리냐 — 이어진 표본 한 줄을 통째로 본다. 물 · 본선 위와 20 m 넘게 뜨는 골짜기만 다리로 남기고 나머지는 흙으로 받친다.
       ★ 표본마다 높이로 자르지 말 것 — 맨땅 위 7 m 에도 다리가 서고, 6 ~ 8 m 사이는 반만 쌓여 무릎 높이 다리가 났다 */
    const fill = (L, G) => {
      const n = L.length; if (!n) return; const T = L.map((q) => Math.max(q.T, this.mainFill(G, q.x, q.y))), h = L.map((q, i) => q.z - T[i]), wet = L.map((q, i) => T[i] < rd.waterZ + 0.3 && q.z > rd.waterZ + 1.5), s = [0], up = new Uint8Array(n);
      for (let i = 1; i < n; i++) s.push(s[i - 1] + Math.hypot(L[i].x - L[i - 1].x, L[i].y - L[i - 1].y));
      const runs = (v, f) => { for (let i = 0, j; i < n; i = j) { for (j = i + 1; j < n && up[j] === up[i];) j++; if (up[i] === v) f(i, j, s[j - 1] - s[i]); } };
      for (let i = 0; i < n; i++) up[i] = h[i] > 9 || wet[i] || L[i].cut ? 1 : 0;
      runs(1, (i, j, len) => { let m = 0, keep = false; for (let k = i; k < j; k++) { m = Math.max(m, h[k]); keep = keep || wet[k] || L[k].cut; } if (!keep && m < (len < 60 ? 24 : 20)) up.fill(0, i, j); });
      runs(0, (i, j, len) => { let m = 0; for (let k = i; k < j; k++) m = Math.max(m, h[k]); if (i > 0 && j < n && len < 45 && m > 4) up.fill(1, i, j); });      // 다리 사이의 짧은 흙섬은 잇는다
      let d = 1e9; for (let i = 0; i < n; i++) { d = up[i] ? d + (i ? s[i] - s[i - 1] : 0) : 0; L[i].r = d / 1.5; } d = 1e9; for (let i = n - 1; i >= 0; i--) { d = up[i] ? d + (i < n - 1 ? s[i + 1] - s[i] : 0) : 0; L[i].r = Math.min(L[i].r, d / 1.5); }      // r: 다리 밑으로 흙이 내려간 깊이 — 끝 비탈 1 : 1.5
      for (let i = 0; i < n; i++) L[i].m = Math.max(0, Math.min(h[i], 24) - L[i].r - 6) * 1.6;      // m: 높이 쌓은 비탈이 더 차지하는 폭
    };
    (this.jx || []).forEach((G) => {
      const lim = G.form === 'diamond' ? G.c0 - 12 : G.BR + 2; for (const sg of [-1, 1]) { const A = []; for (let t = G.t0; t <= G.t1; t += 8) if (t * sg > G.c0 - 24) { const p = this.W(G, t, 0); A.push(put('x' + G.key, p[0], p[1], this.zX(G, t), Math.max(this.xW(G, t, 1), this.xW(G, t, -1)) + 0.5, G.nx, G.ny, Math.abs(t) <= lim)); } fill(A, G); }      // 다리 끝 곁은 다리로(cut) — 밑의 연결로를 비운다
      // ★ 고리는 제 위를 넘는다 — 앞뒤 반을 다른 길로 적는다. 한 길로 적으면 가장 가까운 표본 하나가 위층이 되어 아래층이 땅에 묻혔다
      const line = (id, P, h) => { const A = []; for (let i = 0; i < P.length; i++) {
        const p = P[i], n = P[i + 1] || p, m = Math.max(1, Math.ceil(Math.hypot(n.x - p.x, n.y - p.y) / 2.5));      // 2.5 m 마다 — 성기면 표본 사이에서 땅이 노면을 덮는다
        const cut = p.t !== undefined && this.overMain(G, p);      // 본선 위 — 쌓지 않고, 산허리가 노면보다 높으면 깎기만
        for (let k = 0; k < (n === p ? 1 : m); k++) { const f = k / m; A.push(put(i * 2 > P.length ? id + '~' : id, lerp(p.x, n.x, f), lerp(p.y, n.y, f), lerp(p.z, n.z, f), h, p.dx, p.dy, cut)); }
      } fill(A, G); };
      for (const s of G.strips) line(s.id, s.pts, 5);
      for (const g of G.gates || []) for (let i = 0; i + 1 < g.base.length; i++) for (const e of [0, 0.5]) { const p = g.base[i], q = g.base[i + 1], f = lerp(p.f, q.f, e) * this.GATE.off / 2 + 1, z = lerp(p.z, q.z, e); if (f > 1.1) put(g.id, lerp(p.x, q.x, e) + p.dy * f, lerp(p.y, q.y, e) - p.dx * f, z, 4.5 + f, p.dx, p.dy); }      // 요금소가 넓힌 쪽
      if (G.nat) line('n' + G.key, G.nat.path.pts, 8);
    });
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
      for (const c of rd.cities) k = Math.min(k, smoothstep((HwyCity.dist(c, x, y) - c.R * 1.05) / Math.min(c.R * 1.1, 1000))); return k; };
    /** 시가지 길을 비워야 하나 — 터 · 연결로 곁. 땅에 붙은 건너는 길 · 국도는 도시 길과 맞닿게 둔다 */
    rd.noStreet = (x, y, z) => {
      if (rd.icZone(x, y)) return true;
      for (const p of rd.pads) { const dx = x - p.x, dy = y - p.y; if (Math.abs(dx * p.fx + dy * p.fy) - p.ha < 10 && Math.abs(-dx * p.fy + dy * p.fx) - p.hc < 10) return true; }
      for (const [q, lat] of aux(x, y)) if ((q.id[0] === 'x' || q.id[0] === 'n') && !q.cut && Math.abs(q.z - z) < 1.6 ? false : lat < q.h + 14 + (q.m || 0)) return true;
      return false;
    };
    rd.onAux = (x, y) => { for (const [q, lat] of aux(x, y)) if (lat < q.h && !(q.r > 0.5)) return true; return false; };
    rd.auxAt = aux;
    /** 시설 · 덧길이 앉은 자리인가 (나무 · 숲을 두지 않는다) */
    rd.occupied = (x, y, m) => HwyCity.w(rd, x, y) > 0.3 || rd.occupied0(x, y, m);
    rd.occupied0 = (x, y, m) => {
      for (const p of rd.pads) { const dx = x - p.x, dy = y - p.y; if (Math.abs(dx * p.fx + dy * p.fy) - p.ha < (m || 0) && Math.abs(-dx * p.fy + dy * p.fx) - p.hc < (m || 0)) return true; }
      for (const [q, lat] of aux(x, y)) if (lat < q.h + 5 + (m || 0) + (q.m || 0)) return true;
      return false;
    };
    /** 연결로에 둘러싸인 터 — 건물을 두지 않는다 (고리 안에 아파트가 섰다) */
    rd.icZone = (x, y) => this.jx.some((G) => { const [t, w] = this.TW(G, x, y); if (Math.abs(w) > 400 || Math.abs(t) > 420) return false; const z = G.zone || (G.zone = zone(G)); return Math.abs(t) < z[t < 0 ? 0 : 1][Math.floor((w + 405) / 30)]; });
    /* 가장 바깥 연결로까지만 비운다 — 네모로 크게 비우면 마름모 나들목 곁에 빈터가 넓게 남았다 */
    const zone = (G) => { const z = [0, 1].map(() => new Float32Array(28)); for (const s of G.strips) for (const p of s.pts) { const [t, w] = this.TW(G, p.x, p.y), i = Math.floor((w + 405) / 30); for (let k = i - 1; k <= i + 1; k++) if (k >= 0 && k < 28) z[t < 0 ? 0 : 1][k] = Math.max(z[t < 0 ? 0 : 1][k], Math.min(300, Math.abs(t)) + 16); } return z; };
    rd.terrain = (x, y, berm) => {
      let z = rd._terr0(x, y);
      for (const p of rd.pads) {
        const dx = x - p.x, dy = y - p.y, a = Math.abs(dx * p.fx + dy * p.fy) - p.ha, b = Math.abs(-dx * p.fy + dy * p.fx) - p.hc;
        if (a > 35 || b > 35) continue;
        const d = Math.hypot(Math.max(0, a), Math.max(0, b)), w = 1 - smoothstep(d / 35);
        z = z + (p.z - z) * w;
      }
      // 분기점의 건너는 길 · 연결로 — 땅깎기(1 : 1.3) · 흙쌓기(1 : 1.6). 다리로 정한 자리(fill)는 땅을 두고 간다
      // ★ 길마다 차례로 덮지 말 것 — 나중 길의 흙쌓기가 앞 길을 묻는다. 쌓기는 가장 높은 것, 깎기는 가장 낮은 것 하나로 모으고 깎기가 이긴다
      let hi = 1e9, lo = -1e9;
      for (const [q, lat] of aux(x, y)) {
        const w = Math.max(0, lat - q.h - Math.max(2, (berm || 0) - 1)), zb = q.z - 0.5;
        hi = Math.min(hi, zb + w / 1.3); lo = Math.max(lo, zb - w / 1.6 - Math.max(0, w - 34) ** 2 * 0.05 - (q.r || 0));      // 높은 둑의 발치는 표본을 찾는 거리 안에서 끝낸다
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
      if (!day) for (const site of this.sites) if ((site.inf.type === 'rest' || site.toll) && Math.abs(site.corr.roadS(site.s) - sc.sCam) < 2200) this.yardLights(site, site.inf.type, 2);
      return;
    }
    for (const site of this.sites) {
      const corr = site.corr;
      const sr = corr.roadS(site.s), d0 = Math.abs(sr - sc.sCam);
      if (d0 > 3200) continue;
      const t = site.inf.type;
      this.signs(site, t);
      if (d0 < 2200) {
        if (t === 'rest' || site.toll) this.yardLights(site, t);
        if (t === 'rest') { this.restArea(site); if (site.sky && corr.dir > 0) this.restSky(site, Math.max(1, d0)); }
        else { this.jct(site); if (site.toll) this.tollPlaza(site); }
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
      this.signList(site, t).forEach(([s, fn, at], i) => { const p = at || this.P(corr, s, 6, 5); out.push({ key: `sg${id}:${i}`, c: p, r: 16, far: t === 'rest' ? 1500 : 1500, lod: [[1e9, 150]], build: fn }); });
      if (t !== 'rest') this.guideItems(site, out);
      if (t !== 'rest' && !site.toll) continue;
      const o = this.outer(corr, site.s), c = site.toll ? site.fr.P(0, 230, 0) : this.P(corr, o.s, o.u + 40, 0);
      out.push({ key: 'st' + id, c, r: t === 'rest' ? 300 : 560, lod: [[520, 200], [1e9, 1000]], build: (D) => { if (D < 700) this.yardLights(site, t, 1); if (t === 'rest') this.restArea(site); else this.tollPlaza(site); } });
    }
    for (const st of this.road.structs) {
      if (st.type !== 'bridge' || !st.main) continue;
      const g = this.road.at((st.main[0] + st.main[1]) / 2), L = st.main[1] - st.main[0];
      out.push({ key: 'br' + Math.round(st.s0), c: [g.x, g.y, g.z + 10], r: L / 2 + (st.side || 0) + 60, lod: [[140, 60], [480, 300], [1e9, 1000]], build: (D) => HwyBridge.build(this.road, st, D) });
    }
    for (const G of this.jx || []) this.icItems(G, out);
    for (const site of this.sites) if (site.sky && site.corr.dir > 0) { const S = this.skyGeom(site); out.push({ key: 'sky' + Math.round(site.s), c: S.B(0, 0, 3), r: 90, lod: [[560, 200], [1e9, 1000]], build: (D) => this.restSky(site, D) }); }
    HwyIts.road = this.road; HwyIts.items(out); HwyCam.items(out);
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
  pierSet(at, ws, top, hdg, size, own, d, color) { const w = this.pierPlan(at, ws, top, size, own); if (w) this.pierDraw(at, w, top, hdg, size, own, d, color); return !!w; },
  /** 기둥을 세울 가로 자리들 — 세울 수 없으면 null */
  pierPlan(at, ws, top, size, own) {
    const lo = ws[0], hi = ws[ws.length - 1], out = [], r = size * 0.7;
    { const c = at((lo + hi) / 2); if (top - this.ground(c[0], c[1]) < 1.2) return null; }
    const ok = (w) => { const p = at(w); return this.clearAt(p[0], p[1], r, top, own); };
    for (const w of ws) if (ok(w)) out.push(w);
    if (out.length < ws.length) {
      const go = (w, sg) => { for (let k = 0; k <= 26; k += 0.5) if (ok(w + sg * k)) return w + sg * k; return null; };
      if (ws.length === 1) { out.length = 0; const a = go(lo - 3, -1), b = go(hi + 3, 1); if (a == null || b == null) return null; out.push(a, b); }
      else { if (!out.includes(lo)) { const a = go(lo, -1); if (a == null) return null; out.unshift(a); } if (!out.includes(hi)) { const b = go(hi, 1); if (b == null) return null; out.push(b); } }
    }
    return out;
  },
  pierDraw(at, out, top, hdg, size, own, d, color) {
    const L = Math.min(...out), R = Math.max(...out), one = R - L < 0.1, cap = 1.4, col = color || '#b9b6ad';
    for (const w of out) {
      const p = at(w), g = Math.min(this.ground(p[0], p[1]), top - 0.5);
      if (this.pierLog) this.pierLog.push([p[0], p[1], size / 2, top, own]);
      Scene.box(this.ctx || Render.ctx, p[0], p[1], g - 1, hdg, size, size, top - cap - g + 1, 0, col, 1, d, true);
    }
    { const m = at((L + R) / 2); Scene.box(this.ctx || Render.ctx, m[0], m[1], top - cap, hdg, size * 1.15, one ? 5.2 : R - L + size * 1.4, cap, 0, col, 1, d, false); }
  },
  /**
   * 다리 도막 정하기 — h[i]: 점 i 가 땅에서 뜬 가장 큰 높이, force(i): 도막 i 는 무조건 다리. 돌려주는 값: 도막마다 1(다리) · 0
   * ★ 도막마다 따로 정하지 말 것. 흙쌓기가 끝나는 한 칸에서 한쪽 끝만 떠 있으면 거더도 난간도 빠져 다리가 끊어져 보였다
   */
  decks(h, force, step) {
    const n = h.length - 1, br = new Uint8Array(n), gap = Math.round(28 / step), run = (v, f) => { for (let i = 0, j; i < n; i = j) { for (j = i + 1; j < n && br[j] === br[i];) j++; if (br[i] === v) f(i, j); } };
    for (let i = 0; i < n; i++) br[i] = (force && force(i)) || Math.max(h[i], h[i + 1]) > 1.6 ? 1 : 0;
    run(0, (i, j) => { if (i > 0 && j < n && j - i <= gap) br.fill(1, i, j); });      // 짧은 틈은 잇는다
    run(1, (i, j) => { let m = 0; for (let k = i; k <= j; k++) { if (k < j && force && force(k)) return; m = Math.max(m, h[k]); } if (m < 3) br.fill(0, i, j); });      // 건널 것 없이 조금 뜬 데는 옹벽으로
    const e = br.slice(); for (let i = 0; i < n; i++) if (!e[i] && (e[i - 1] || e[i + 1])) br[i] = 1;      // 양 끝은 한 칸 더 — 흙 속으로 들어간 뒤에 끝난다
    return br;
  },
  /** 왼쪽 · 가운데 · 오른쪽이 뜬 높이에서 다리로 볼 높이 — 가운뎃값. 한쪽만 뜬 데(아래 길 곁)는 다리가 아니라 옹벽이다 */
  lift(g) { return g.sort((a, b) => a - b)[1]; },
  /** 다리 끝의 받침벽 — 흙과 거더 사이를 막는다. p: 끝의 한가운데 [x, y, z], g: 바닥 */
  abutment(x, y, z, g, hdg, wid, d) { if (z - g > 0.9) Scene.box(this.ctx || Render.ctx, x, y, g - 1, hdg, 1.4, wid, z - 0.06 - g + 1, 0, '#a9a69d', 1, d, false); },
  /** 길 하나의 다리 계획 — 도막 · 받침벽 · 교각 자리. 땅이 바뀌지 않는 한 한 번만 */
  deckPlan(pts, o) {
    const rd = this.road, key = rd.hg || rd; if (pts._dk && pts._dk.key === key) return pts._dk;
    const n = pts.length, h = new Float32Array(n), lo = new Float32Array(n), len = [0];
    for (let i = 0; i < n; i++) { const p = pts[i]; lo[i] = 1e9; const g = [-this.wL(p), 0, this.wR(p)].map((w) => { const q = this.side(p, w), g = this.ground(q[0], q[1]); lo[i] = Math.min(lo[i], g); return p.z - g; }); h[i] = this.lift(g); if (i) len.push(len[i - 1] + Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y)); }
    const br = this.decks(h, o.bridge, len[n - 1] / Math.max(1, n - 1)), ends = [], piers = [];
    let last = null; const gap = o.pierGap || 32;
    for (let i = 0; i < n; i++) {
      const L = i > 0 && br[i - 1], R = i < n - 1 && br[i]; if (!L && !R) { last = null; continue; }
      if (L !== R && i > 0 && i < n - 1) { const s = R ? 1 : -1; let k = i; for (let q = 0; q < 3 && h[k] < 1.6 && k + s > 0 && k + s < n - 1; q++) k += s; ends.push([k, lo[k]]); last = len[i]; continue; }      // 뜨기 시작하는 자리에
      if (last == null) last = len[i] - gap / 2;
      // 세울 수 없는 자리(밑으로 길이 지난다 · 다른 다리에 얹혔다)는 다음 점에서 다시 — 건너뛰면 그 뒤로 한참 받침이 없었다
      if (len[i] - last < gap || (o.noPier && o.noPier(i)) || pts[i].lo) continue; const p = pts[i], ws = this.pierPlan((w) => this.side(p, w), [0.3], p.z - 1.8, 1.5, o.id); if (ws) { piers.push([i, ws]); last = len[i]; }
    }
    return pts._dk = { key, br, ends, piers };
  },
  /** 연결로 한 점의 왼쪽 · 오른쪽 포장 끝 — h: 차로 반폭, sr: 오른쪽 길어깨 */
  wL(p) { return p.h + RAMP_SH_IN; }, wR(p) { return p.h + p.sr; },
  stripIn(all, wl, wr, o, d) {
    const night = this.sc.timeOfDay === 'night', K = this.deckPlan(all, o), n = all.length, st = o.step || 1, dOf = (p) => Math.max(1, Render.distTo([p.x, p.y, p.z])), out = (p) => { const q = Render.depth(p.x, p.y, p.z); return q < -60 || q > Render.drawDist + 300; };
    let run = 0;
    for (let i = 0, j; i + 1 < n; i = j) {
      j = Math.min(n - 1, i + st); let br = 0; for (let k = i; k < j; k++) br |= K.br[k]; const lastI = j - 1;      // 멀면 몇 점씩 건너뛴다 — 다리인지는 그 사이 하나라도
      const a = all[i], b = all[j], any = (f) => { for (let k = i; k <= lastI; k++) if (f(k)) return true; return false; };
      const seg = Math.hypot(b.x - a.x, b.y - a.y); run += seg;
      if (out(a)) continue;
      d = dOf(a);   // 안개는 이 조각까지의 거리로
      const asph = br ? Scene.haze(shade(Scene.pal.conc, 0.97 + ihash(Math.floor(run / 6)) * 0.06), d) : Scene.roadTone(run, d), bar = Scene.haze('#cfcdc4', d), deck = Scene.haze('#a9a69d', d), fillC = Scene.haze('#6d7f4b', d);
      const surf = o.surf ? Scene.haze(o.surf(i), d) : asph;
      const la = -this.wL(a), lb = -this.wL(b), ra = this.wR(a), rb = this.wR(b);
      Scene.quad(this.side(a, la), this.side(b, lb), this.side(b, rb), this.side(a, ra), surf);
      // 양쪽 가장자리선 — 본선 램프와 같은 자리(차로 끝에서 0.22 m 안) · 같은 흰색이라 이어서 보인다
      Render.layer = 2;
      const white = Scene.haze(night ? '#eceade' : '#f2f2ec', d), up = (p) => 0.03 + (p.z3 ? 0.04 : 0);
      if (d < 900) for (const sd of [-1, 1]) {
        if (o.markSkip && any((k) => o.markSkip(k, sd))) continue;
        const oa = sd * (a.h - 0.22), ob = sd * (b.h - 0.22);
        if (sd > 0 && o.dash && o.dash(i)) {      // 옆 차로와 나뉘는 점선 — 3 m 긋고 3 m 띄운다
          const pt = (f, w) => { const p = this.side(a, oa + w, up(a)), q = this.side(b, ob + w, up(b)); return [lerp(p[0], q[0], f), lerp(p[1], q[1], f), lerp(p[2], q[2], f)]; };
          for (let k = Math.floor((run - seg) / 6); k * 6 < run; k++) { const f0 = clamp((k * 6 - run + seg) / seg, 0, 1), f1 = clamp((k * 6 + 3 - run + seg) / seg, 0, 1); if (f1 > f0) Scene.quad(pt(f0, -0.075), pt(f1, -0.075), pt(f1, 0.075), pt(f0, 0.075), white); }
          continue;
        }
        if (br && d < 400) { Render.layer = 1; Scene.quad(this.side(a, oa - 0.17, up(a)), this.side(b, ob - 0.17, up(b)), this.side(b, ob + 0.17, up(b)), this.side(a, oa + 0.17, up(a)), HwyTunnel.edge(Scene.pal, d)); Render.layer = 2; }
        Scene.quad(this.side(a, oa - 0.09, up(a)), this.side(b, ob - 0.09, up(b)), this.side(b, ob + 0.09, up(b)), this.side(a, oa + 0.09, up(a)), white);
      }
      Render.layer = 0;
      if (br) Scene.quad(this.side(a, la, -1.8), this.side(b, lb, -1.8), this.side(b, rb, -1.8), this.side(a, ra, -1.8), Scene.haze('#8f8c84', d));
      for (const [k, off, ofb] of [[0, la, lb], [1, ra, rb]]) {
        const e0 = this.side(a, off), e1 = this.side(b, ofb), skip = o.parSkip && any((q) => o.parSkip(q, k));
        if (br) {      // 교량 — 거더 옆면 (두께 1.8 m) · 난간
          Scene.quad([e0[0], e0[1], e0[2] - 1.8], [e1[0], e1[1], e1[2] - 1.8], e1, e0, deck);
          if ((o.par || [])[k] && !skip) this.parapet(e0, e1, this.side(a, off * 0.93), this.side(b, ofb * 0.93), bar);
          continue;
        }
        const g0 = this.ground(e0[0], e0[1]), g1 = this.ground(e1[0], e1[1]);
        if (!this.road.hg && (a.z > g0 + 0.05 || b.z > g1 + 0.05) && !(o.noFill && o.noFill(i))) {   // 성토 — 1 : 1.5 비탈로 땅까지
          const s = off < 0 ? -1 : 1, w0 = Math.max(0, a.z - g0) * 1.5 + 0.5, w1 = Math.max(0, b.z - g1) * 1.5 + 0.5;
          const f0 = this.side(a, off + s * w0), f1 = this.side(b, off + s * w1);
          f0[2] = this.ground(f0[0], f0[1]) - 0.2; f1[2] = this.ground(f1[0], f1[1]) - 0.2;
          Scene.quad(e0, e1, f1, f0, fillC);
        } else if (this.road.hg && !skip) this.shoulder(e0, e1, g0, g1, (o.par || [])[k], d);
      }
    }
    for (const [i, g] of K.ends) { const p = all[i]; if (out(p)) continue; const m = this.side(p, (this.wR(p) - this.wL(p)) / 2); this.abutment(m[0], m[1], p.z, g, Math.atan2(p.dy, p.dx), this.wR(p) + this.wL(p) - 0.1, dOf(p)); }
    for (const [i, ws] of K.piers) { const p = all[i]; if (!out(p)) this.pierDraw((w) => this.side(p, w), ws, p.z - 1.8, Math.atan2(p.dy, p.dx), 1.5, o.id, dOf(p), '#b9b6ad'); }
  },
  /** 콘크리트 난간 — 바깥 면 · 윗면 · 안쪽 면. i0 · i1: 안쪽 자리 */
  parapet(e0, e1, i0, i1, col) {
    const z = (p, h) => [p[0], p[1], p[2] + h], t0 = z(e0, 1), t1 = z(e1, 1), u0 = z(i0, 1), u1 = z(i1, 1);
    Scene.quad(e0, e1, t1, t0, shade(col, 0.93)); Scene.quad(t0, t1, u1, u0, col); Scene.quad(i0, i1, u1, u0, shade(col, 0.86));
  },
  /** 흙 위 길의 갓 — 포장 끝과 땅 사이가 뜬 만큼 막고, 원래 땅보다 높이 쌓은 데는 가드레일을 세운다 */
  shoulder(e0, e1, g0, g1, rail, d) {
    if (Math.max(e0[2] - g0, e1[2] - g1) > 0.75) Scene.quad(e0, e1, [e1[0], e1[1], Math.min(g1, e1[2]) - 0.3], [e0[0], e0[1], Math.min(g0, e0[2]) - 0.3], Scene.haze('#8b8a7c', d));
    const T = this.road._terr0; if (!rail || !T || d > 700 || Math.min(e0[2] - T(e0[0], e0[1]), e1[2] - T(e1[0], e1[1])) < 2.4) return;
    Scene.quad([e0[0], e0[1], e0[2] + 0.42], [e1[0], e1[1], e1[2] + 0.42], [e1[0], e1[1], e1[2] + 0.76], [e0[0], e0[1], e0[2] + 0.76], Scene.haze('#b4b9bd', d));
    if (d < 250) Scene.box(this.ctx || Render.ctx, e0[0], e0[1], e0[2] - 0.1, 0, 0.12, 0.12, 0.8, 0, '#8d9398', 1, d, true);
  },

};
