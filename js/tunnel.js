/* =============================================================================
   tunnel.js — 고속도로 구조물의 겉: 다리 · 터널의 콘크리트 노면 색, 터널 안벽과 방재시설

   터널은 한국 고속도로의 LED 조명 터널 사진(2013~2020 개통)과 「도로터널 방재 · 환기시설 설치 및 관리지침」을 따랐다.
     - 벽: 아래 3 m 는 밝은 판, 위는 얼룩진 콘크리트 라이닝(12 m 마다 시공이음), 길 옆은 방호벽. 꾸밈은 굴마다 네 가지(STYLE).
     - 비상구(피난연결통로): 300 m 간격, 두 굴을 잇는 통로라 안쪽 벽(운전자 왼쪽)에 있다. 앞뒤로 초록 화살 그림이 줄지어
       문 쪽을 가리키고, 천장에 유도등을 매달고, 방호벽이 문 앞에서 끊긴다.
     - 2 km 마다 졸음을 깨우는 천장 그림 — 무지개 · 하늘 · 밤하늘 · 노을.
     - 유도등: 비상구 쪽 벽 1.5 m 높이에 50 m 마다, 흰 바탕 녹색 — 양쪽으로 남은 거리.
     - 소화전함 50 m · 긴급전화 250 m 간격, 바깥 벽.
   ★ 굴의 타원(render.js boreGeom)은 여기서 바꾸지 않는다 — 지형이 같은 타원으로 굴 자리를 도려내므로 어긋나면 산이 굴 안으로 들어온다.
   ========================================================================== */

const HwyTunnel = {
  KERB: 0.40, PANEL: 3.05, EXIT: 300, WALL: 0.86, SHOW: 2000, ART: ['rainbow', 'sky', 'stars', 'dusk'],
  /** 굴의 겉모습 네 가지 — 차례로 돌아가며 쓴다.
      panel: 판 색(아래 → 위) · band: [z0, z1, 색] · arch: 라이닝 색 · lo/hi: 등에서 먼 곳 · 등 옆의 밝기 · lamp: [간격, [[시작, 길이] …], 폭(각)] · tex: 판에 붙이는 타일 그림 */
  STYLE: [
    { panel: ['#b5b1a2', '#d5d1c1', '#dedacb', '#d8d4c4'], band: [[2.12, 2.21, '#8d7236'], [1.78, 1.87, '#8d7236'], [2.99, 3.05, '#77746a']], arch: '#a3a098', lo: 0.55, hi: 0.40, lamp: [8, [[0, 0.5], [0.9, 0.5]], 0.030], box: true },
    { panel: ['#bdbdb4', '#dcddd6', '#e4e5de', '#dfe0d9'], band: [[2.66, 2.94, '#3d9455'], [2.52, 2.58, '#93c48a']], arch: '#aaa89f', lo: 0.66, hi: 0.40, lamp: [6, [[0, 2.6]], 0.020], tex: 'hill' },
    { panel: ['#b4b7b5', '#cfd2d0', '#d6d9d7', '#d2d5d3'], band: [], arch: '#c4c6c3', lo: 0.70, hi: 0.34, lamp: [4, [[0, 0.55]], 0.026], box: true },
    { panel: ['#b9b8b1', '#d9d9d3', '#e2e2dc', '#dadad3'], band: [[2.98, 3.05, '#6d6a62']], arch: '#918e85', lo: 0.46, hi: 0.46, lamp: [9, [[0, 0.7]], 0.030], tex: 'brick' },
  ],
  /** 굴의 차례에서 모습을 정하고, 2 km 마다 천장 그림 자리를 놓는다. 2 km 가 안 되는 굴에는 없다(노선에 긴 굴이 없으면 가장 긴 굴 가운데에 하나) */
  look(rd, st) {
    if (st.look) return st.look;
    const T = rd.structs.filter((q) => q.type === 'tunnel'), big = T.reduce((a, q) => (q.s1 - q.s0 > a.s1 - a.s0 ? q : a), T[0]); let n = 0;
    T.forEach((q, i) => {
      const L = q.s1 - q.s0, m = (q.s0 + q.s1) / 2; let k = Math.floor(L / this.SHOW); if (!k && q === big && L >= 500) k = 1;
      const E = this.plan(q).exits, art = [];
      for (let v = 0; v < k; v++) { let s = m + (v - (k - 1) / 2) * this.SHOW; const e = E.find((x) => Math.abs(x - s) < 62); if (e != null) s = e + 90; art.push({ s, kind: this.ART[n++ % 4] }); }      // 비상구 화살과 겹치지 않게
      q.look = Object.assign({ art }, this.STYLE[i % 4]);
    });
    return st.look;
  },

  /** 자리 s 의 구조물 (없으면 null). ★ 0.5 m 칸 표(road.struct)는 경계에서 반 칸 어긋나 노면 색이 다리 밖으로 새므로 실제 끝으로 잰다 */
  structAt(rd, s) { for (const q of rd.structs || []) if (s >= q.s0 && s <= q.s1) return q; return null; },

  /** 노면 색 한 벌. 아스팔트면 conc 가 false. 굴 안은 등빛이라 시간대와 무관하고, 갱구 25 m 남짓에서 바깥 빛과 섞인다 */
  pave(rd, pal, s, dist) {
    const st = this.structAt(rd, s), hz = (c) => Render.haze(c, dist);
    if (!st) return { conc: false, st: null, road: Scene.roadTone(s, dist), shoulder: hz(shade(pal.road, 0.86)), median: hz(shade(pal.road, 0.78)), oil: hz(shade(pal.road, 0.90)), base: pal.road };
    let base = pal.conc;
    if (st.type === 'tunnel') base = mixHex(pal.conc, '#94928a', 1 - Math.exp(-Math.min(s - st.s0, st.s1 - s) / 25));
    // 슬래브마다 색이 조금씩 다르다
    const mot = dist < 260 ? 0.97 + ihash(Math.floor(s / 6) + 91) * 0.06 : 1;
    return { conc: true, st, road: hz(shade(base, mot)), shoulder: hz(shade(base, 0.95)), median: hz(shade(base, 0.9)), oil: hz(shade(base, 0.945)), base };
  },
  /** 콘크리트 위 흰 선의 어두운 테두리 색 — 밝은 바닥에서도 차선이 또렷하게 */
  edge(pal, dist) { return Render.haze(pal.edge, dist); },

  /** 굴 하나의 시설 자리. 비상구는 정확히 300 m 간격으로 가운데 맞춤 — 갱구까지 남는 거리도 300 m 를 넘지 않는다 */
  plan(st) {
    if (st.fac) return st.fac;
    const L = st.s1 - st.s0, m = (st.s0 + st.s1) / 2, F = st.fac = { exits: [], signs: [], hyd: [], fans: [] };
    const n = Math.ceil(L / this.EXIT) - 1;
    for (let i = 0; i < n; i++) F.exits.push(m + (i - (n - 1) / 2) * this.EXIT);
    if (n) {
      const T = [st.s0, ...F.exits, st.s1];
      for (let k = Math.ceil((st.s0 + 30 - F.exits[0]) / 50); F.exits[0] + k * 50 < st.s1 - 30; k++) {
        const s = F.exits[0] + k * 50; if (F.exits.some((e) => Math.abs(e - s) < 10)) continue;
        let j = 0; while (T[j + 1] < s) j++;
        const r = (v) => Math.max(10, Math.round(v / 10) * 10);
        F.signs.push({ s, lo: r(s - T[j]), hi: r(T[j + 1] - s), loOut: j === 0, hiOut: j + 1 === T.length - 1 });
      }
    }
    for (let s = st.s0 + 25, k = 0; s < st.s1 - 10; s += 50, k++) F.hyd.push({ s, sos: k % 5 === 1 });
    if (L >= 500) { const f = Math.floor((L - 160) / 150); for (let i = 0; i <= f; i++) F.fans.push(m + (i - f / 2) * 150); }
    return F;
  },

  /* ---------- 단면 ----------
     벽 한쪽을 아래에서 위로 몇 점으로 잇는다. 아치는 점마다 색을 달리 준다(등 옆이 밝고 멀수록 어둡다). */
  NA: 12,
  prof(g) {
    const zt = (z) => Math.asin((z - g.zc) / g.B), L = [];
    for (const z of [this.KERB, 1.3, 2.2, this.PANEL]) L.push(zt(z));
    const t1 = L[3], out = L.map((t) => [g.A * Math.cos(t), g.zc + g.B * Math.sin(t)]);
    const arch = []; for (let k = 0; k <= this.NA; k++) { const t = lerp(t1, Math.PI - t1, k / this.NA); arch.push([t, Scene.borePt(g, t)]); }
    const tl = 0.97;                                  // 등이 달린 각
    const wx = out.concat([[g.A * Math.cos(arch[1][0]), arch[1][1][1]]]);
    return { wall: out, wx, arch, tl, foot: g.A * Math.cos(g.t0) };
  },
  /** 안벽까지의 가로 거리(굴 가운데에서) — 벽과 같은 점들을 이은 선. 표지 · 함이 벽에 묻히거나 뜨지 않게 */
  wallX(p, z) { const w = p.wx; let i = 0; while (i < w.length - 2 && w[i + 1][1] < z) i++; const t = (z - w[i][1]) / (w[i + 1][1] - w[i][1]); return lerp(w[i][0], w[i + 1][0], t); },
  /** 라이닝 밝기 — 등 옆이 밝다. s 를 주면 물 자국 같은 얼룩을 섞는다(자리로 정해지므로 도막이 만나는 곳에서 이어진다) */
  archTone(K, t, s, i) {
    const d = Math.min(Math.abs(t - 0.97), Math.abs(Math.PI - t - 0.97));
    return (K.lo + K.hi * Math.exp(-d * d / 0.10)) * (s == null ? 1 : 0.90 + 0.17 * ihash(Math.round(s / 4) * 31 + i * 7 + 5));
  },
  light(st, s, pal) { return 1 + (this.look(Scene.road, st).tex ? 0.08 : 0.22) * pal.amb * Math.exp(-Math.max(0, Math.min(s - st.s0, st.s1 - s)) / 14); },

  /** 굴 안 한 도막 (a ~ b 단면) */
  lining(sc, a, b, dist, st) {
    const S = Scene, pal = S.pal, near = dist < 200, K = this.look(S.road, st), [LP, LU, LW] = K.lamp;
    const la = this.light(st, a.sRoad, pal), lb = this.light(st, b.sRoad, pal), lm = (la + lb) / 2;
    const T = (c, k) => Render.color(shade(c, k)), BA = S.bores(a), BB = S.bores(b);
    const grain = Render.grain; Render.grain = false;
    for (let bi = 0; bi < 2; bi++) {
      const ga = S.boreGeom(...BA[bi]), gb = S.boreGeom(...BB[bi]), pa = this.prof(ga), pb = this.prof(gb);
      const A = (x, z) => S.pt(a, ga.c + x, z), B = (x, z) => S.pt(b, gb.c + x, z);
      S.quad(A(-pa.foot, -0.08), B(-pb.foot, -0.08), B(pb.foot, -0.08), A(pa.foot, -0.08), shade('#6f6d66', lm));      // 바닥 — 비워 두면 벽 밑으로 하늘이 보인다
      for (const sd of [-1, 1]) {
        // 방호벽과 그 뒤의 점검 통로(공동구)
        const inner = bi === 0 ? sd < 0 : sd > 0, wa = pa.wall, wb = pb.wall, H = this.KERB;
        const k = (q, g) => this.edgeX(q, bi, inner, g);
        this.walls(a, b, bi, sd, inner, dist, st, lm);
        S.quad(A(sd * (k(a, ga) + 0.3), H), B(sd * (k(b, gb) + 0.3), H), B(sd * wb[0][0], H), A(sd * wa[0][0], H), shade('#6f6d66', lm));
        // 타일판 — 아래는 매연으로 조금 어둡다
        const pc = K.panel;
        for (let i = 0; i < 3; i++) this.grad(A(sd * wa[i][0], wa[i][1]), B(sd * wb[i][0], wb[i][1]), B(sd * wb[i + 1][0], wb[i + 1][1]), A(sd * wa[i + 1][0], wa[i + 1][1]), T(pc[i], la), T(pc[i], lb), T(pc[i + 1], lb), T(pc[i + 1], la));
        Render.layer = 1;
        const ST = (z0, z1, c) => S.quad(A(sd * this.wallX(pa, z0), z0), B(sd * this.wallX(pb, z0), z0), B(sd * this.wallX(pb, z1), z1), A(sd * this.wallX(pa, z1), z1), c);
        for (const [z0, z1, c] of K.band) if (dist < 400 || z1 - z0 > 0.2) ST(z0, z1, shade(c, lm));
        if (near && !K.tex) ST(1.52, 1.55, '#a9a79e');
        Render.layer = 0;
      }
      // 아치 — 콘크리트 라이닝
      const cc = K.arch, R = pa.arch, Q = pb.arch, hop = dist > 400 ? 2 : 1;
      for (let i = 0; i < this.NA; i += hop) {
        const j = i + hop, C = (q, l, n) => T(cc, this.archTone(K, R[n][0], q.sRoad, n + bi * 40) * l);
        this.grad(S.pt(a, ...R[i][1]), S.pt(b, ...Q[i][1]), S.pt(b, ...Q[j][1]), S.pt(a, ...R[j][1]), C(a, la, i), C(b, lb, i), C(b, lb, j), C(a, la, j));
      }
      // 등 두 줄 · 케이블 트레이
      for (const sd of [-1, 1]) {
        const at = (g, t, off) => [g.c + sd * (g.A - off) * Math.cos(t), g.zc + (g.B - off) * Math.sin(t)];
        const strip = (sa, ga2, sb, gb2, t0, t1, off, c) => S.quad(S.pt(sa, ...at(ga2, t0, off)), S.pt(sb, ...at(gb2, t0, off)), S.pt(sb, ...at(gb2, t1, off)), S.pt(sa, ...at(ga2, t1, off)), c);
        if (dist < 400) { strip(a, ga, b, gb, 1.02, 1.085, 0.34, '#4a4945'); strip(a, ga, b, gb, 0.915, 0.925, 0.30, '#5d5b56'); }
        if (!near) { strip(a, ga, b, gb, 0.955, 0.985, 0.34, K.lamp[0] > 7 ? '#c9c6bb' : '#e4e1d6'); continue; }      // 멀리서는 한 줄로 이어져 보인다
        for (let k = Math.ceil(a.sRoad / LP - 1e-6); k * LP < b.sRoad - 1e-6; k++) for (const [o, w] of LU) {
          const s = k * LP + o; if (s + w > st.s1) continue;
          const q0 = S.section(s), q1 = S.section(s + w), G0 = S.boreGeom(...S.bores(q0)[bi]), G1 = S.boreGeom(...S.bores(q1)[bi]);
          strip(q0, G0, q1, G1, 0.97 - LW - 0.010, 0.97 + LW + 0.010, 0.36, '#57554f'); Render.layer = 1; strip(q0, G0, q1, G1, 0.97 - LW, 0.97 + LW, 0.38, '#ffffff'); Render.layer = 0;
        }
      }
    }
    Render.grain = grain;
  },
  /** 방호벽이 서는 가로 자리(굴 가운데에서) — 길어깨 끝 */
  edgeX(q, bi, inner, g) { return Math.abs((bi === 0 ? (inner ? q.aIn - 0.35 : q.aSh) : (inner ? q.bIn + 0.35 : q.bSh)) - g.c); },
  /** 비상구 문 앞에서 방호벽이 끊기는 구간 [s0, s1] */
  gap(s, bi) { const al = bi === 0 ? 1 : -1, a = s + al * -0.25, b = s + al * 2.7; return [Math.min(a, b), Math.max(a, b)]; },
  /** 방호벽 한 도막. 가까운 도막은 비상구 앞을 비우고 마구리를 막는다 */
  walls(a, b, bi, sd, inner, dist, st, lm) {
    const S = Scene, W = this.WALL, P = (q, x, z) => { const g = S.boreGeom(...S.bores(q)[bi]); return S.pt(q, g.c + sd * (this.edgeX(q, bi, inner, g) + x), z); };
    const run = (p, q) => {
      S.quad(P(p, 0, -0.1), P(q, 0, -0.1), P(q, 0.1, W), P(p, 0.1, W), shade('#b3b1a9', lm));
      S.quad(P(p, 0.1, W), P(q, 0.1, W), P(q, 0.3, W), P(p, 0.3, W), shade('#cbc9c1', lm));
    };
    if (dist > 200 || !inner) return run(a, b);
    let p = a;
    for (const e of this.plan(st).exits) {
      const [g0, g1] = this.gap(e, bi); if (g1 <= a.sRoad || g0 >= b.sRoad) continue;
      const q0 = g0 <= a.sRoad ? a : S.section(g0), q1 = g1 >= b.sRoad ? b : S.section(g1);
      if (g0 > a.sRoad) { run(p, q0); this.cap(P, q0, '#a09e96'); }
      if (g1 < b.sRoad) this.cap(P, q1, '#a09e96');
      S.quad(P(q0, 0, -0.1), P(q1, 0, -0.1), P(q1, 0, this.KERB), P(q0, 0, this.KERB), '#e0b43a');      // 문턱 — 노란 디딤
      S.quad(P(q0, 0, this.KERB), P(q1, 0, this.KERB), P(q1, 0.3, this.KERB), P(q0, 0.3, this.KERB), '#2f8a5c');
      p = g1 >= b.sRoad ? null : q1;
    }
    if (p) run(p, b);
  },
  cap(P, q, c) { Scene.quad(P(q, 0, -0.1), P(q, 0.3, -0.1), P(q, 0.3, this.WALL), P(q, 0.1, this.WALL), c); },
  /** 네 꼭짓점 색이 다른 사각형 (굽는 중에만) */
  grad(a, b, c, d, ca, cb, cc, cd) {
    const R = Render, B = R.bOp, al = 200 + R.layer * 8, V = (p, q) => R._vert(B, p[0] - R.cx, p[1] - R.cy, p[2] - R.cz, q, al);
    R._grow(B, 6); V(a, ca); V(b, cb); V(c, cc); V(a, ca); V(c, cc); V(d, cd);
  },

  /* ---------- 도막마다 한 번 놓는 것 ---------- */
  fixtures(rd, s0, s1, D) {
    for (const st of rd.structs) {
      if (st.type !== 'tunnel' || st.s1 < s0 || st.s0 > s1) continue;
      const F = this.plan(st), K = this.look(rd, st), S = Scene, has = (s) => s >= s0 && s < s1, a = Math.max(s0, st.s0), b = Math.min(s1, st.s1);
      const bore = (s) => { const q = S.section(s); return S.bores(q).map((B) => { const g = S.boreGeom(...B); return { q, g, p: this.prof(g) }; }); };
      // 등불 번짐 — 줄마다 24 m
      const LP = K.lamp[0], gs = (D < 400 ? 1 : 2) * (LP === 9 ? 27 : 24), g0 = K.lamp[1].reduce((m, q) => Math.max(m, q[0] + q[1]), 0) / 2;
      for (let k = Math.ceil(a / gs); k * gs < b; k++) for (const o of bore(k * gs + g0)) for (const sd of [-1, 1]) {
        const p = S.pt(o.q, o.g.c + sd * (o.g.A - 0.4) * Math.cos(0.97), o.g.zc + (o.g.B - 0.4) * Math.sin(0.97)); Render.rec.lamps.push([p[0], p[1], p[2], 170, 1.5, 34, '#fffbe8']);
      }
      if (D > 700) continue;
      for (const v of K.art) if (v.s > s0 - 40 && v.s < s1 + 40) this.show(K, v.kind, v.s, s0, s1);
      // 공동구 앞마구리 — 갱구에서 속이 빈 것처럼 보이지 않게
      for (const e of [st.s0, st.s1]) if (has(e) || e === s1) this.kerbEnd(S.section(e));
      for (const s of F.fans) if (has(s) && !K.art.some((v) => Math.abs(v.s - s) < 38)) for (const o of bore(s)) this.fans(o, s, D);
      for (const s of F.exits) if (has(s)) for (let bi = 0; bi < 2; bi++) this.exit(s, bi, D, K);
      if (D > 200) continue;
      for (const q of F.signs) if (has(q.s)) for (let bi = 0; bi < 2; bi++) this.guide(q, bi);
      for (const q of F.hyd) if (has(q.s)) for (let bi = 0; bi < 2; bi++) this.hydrant(q, bi, K);
      for (let k = Math.ceil(a / 10); k * 10 < b; k++) this.markers(k * 10);
      for (let k = Math.ceil((a + 0.5) / 12); k * 12 < b; k++) this.joint(k * 12, D < 60 ? 0.07 : 0.11, K);
      if (K.tex) for (let k = Math.floor(a / 6 + 1e-6); k * 6 < b - 1e-6; k++) { if (!K.art.some((v) => v.kind === 'rainbow' && k * 6 < v.s + 24 && k * 6 + 6 > v.s - 24)) this.tiles(k * 6, Math.max(a, k * 6) - k * 6, Math.min(b, k * 6 + 6) - k * 6, K.tex); }
      else if (D < 60) for (let k = Math.ceil(a / 3); k * 3 < b; k++) this.seam(k * 3);
    }
  },
  /** 벽에 붙은 자리 — side: 안쪽 벽 -1 · 바깥 벽 +1. x: 벽을 마주 본 사람의 오른쪽(m), z: 노면에서의 높이, off: 벽에서 길 쪽으로 */
  onWall(s, bi, side) {
    const S = Scene, dir = bi === 0 ? 1 : -1, sd = side * dir;      // 가로축에서 벽이 있는 쪽
    const cache = new Map(), sec = (v) => { let q = cache.get(v); if (!q) { const c = S.section(v), g = S.boreGeom(...S.bores(c)[bi]); cache.set(v, q = { c, g, p: this.prof(g) }); } return q; };
    const along = -sd;                                               // 오른손 쪽이 s 의 어느 쪽인가
    return { sd, along, w: (x, z, off) => { const q = sec(s + along * x); return S.pt(q.c, q.g.c + sd * (this.wallX(q.p, z) - off), z); },
      f: (x, z, off) => { const q = sec(s + along * x); return S.pt(q.c, q.g.c + sd * (q.p.wall[0][0] - off), z); } };
  },
  kerbEnd(q) {
    const S = Scene;
    for (let bi = 0; bi < 2; bi++) {
      const g = S.boreGeom(...S.bores(q)[bi]), x = this.prof(g).wall[0][0];
      for (const [e, sd] of bi === 0 ? [[q.aIn - 0.35, -1], [q.aSh, 1]] : [[q.bIn + 0.35, 1], [q.bSh, -1]])
        S.quad(S.pt(q, e, -0.1), S.pt(q, g.c + sd * x, -0.1), S.pt(q, g.c + sd * x, this.KERB), S.pt(q, e, this.KERB), shade('#c3beb2', S.pal.amb * 0.75 + 0.2)),
        this.cap((v, d, z) => S.pt(v, e + sd * d, z), q, shade('#c3beb2', S.pal.amb * 0.8 + 0.2));
    }
  },
  /** 라이닝 시공이음 · 타일판 세로 줄눈 */
  joint(s, w, K) {
    const S = Scene; Render.layer = 1;
    const A = S.section(s), B = S.section(s + w);
    for (let bi = 0; bi < 2; bi++) {
      const ga = S.boreGeom(...S.bores(A)[bi]), gb = S.boreGeom(...S.bores(B)[bi]), R = this.prof(ga), Q = this.prof(gb);
      for (let i = 0; i < this.NA; i++) S.quad(S.pt(A, ...R.arch[i][1]), S.pt(B, ...Q.arch[i][1]), S.pt(B, ...Q.arch[i + 1][1]), S.pt(A, ...R.arch[i + 1][1]), shade(K.arch, 0.74 * this.archTone(K, (R.arch[i][0] + R.arch[i + 1][0]) / 2)));
    }
    Render.layer = 0;
  },
  seam(s) {
    const S = Scene; Render.layer = 1;
    for (let bi = 0; bi < 2; bi++) for (const side of [-1, 1]) {
      const W = this.onWall(s, bi, side), z = [this.KERB, 1.3, 2.2, 2.72];
      for (let i = 0; i < 3; i++) S.quad(W.w(0, z[i], 0), W.w(0.035, z[i], 0), W.w(0.035, z[i + 1], 0), W.w(0, z[i + 1], 0), '#aaa89f');
    }
    Render.layer = 0;
  },
  /** 공동구 옆면의 시선유도표지 — 안쪽 노랑 · 바깥 흰색 */
  markers(s) {
    const S = Scene, a = S.section(s), b = S.section(s + 0.35); Render.layer = 1;
    for (const [u, v, c, d] of [[a.aIn - 0.35, b.aIn - 0.35, '#f2b632', -1], [a.aSh, b.aSh, '#f4f3ea', 1], [a.bIn + 0.35, b.bIn + 0.35, '#f2b632', 1], [a.bSh, b.bSh, '#f4f3ea', -1]])
      S.quad(S.pt(a, u + d * 0.06, 0.56), S.pt(b, v + d * 0.06, 0.56), S.pt(b, v + d * 0.07, 0.7), S.pt(a, u + d * 0.07, 0.7), c);
    Render.layer = 0;
  },
  /** 제트팬 한 쌍 — 천장 가운데 */
  fans(o, s, D) {
    const S = Scene, n = D < 60 ? 12 : 8, r = 0.62, z = 6.72, L = 2.3, q0 = S.section(s - L), q1 = S.section(s + L), bi = o.g.c > 0 ? 0 : 1;
    const c0 = S.boreGeom(...S.bores(q0)[bi]).c, c1 = S.boreGeom(...S.bores(q1)[bi]).c;
    for (const du of [-0.95, 0.95]) {
      const P = (q, c, i, k) => { const t = i / n * TAU; return S.pt(q, c + du + Math.cos(t) * r * k, z + Math.sin(t) * r * k); };
      for (let i = 0; i < n; i++) {
        const nz = Math.sin((i + 0.5) / n * TAU), sh = 0.62 + 0.25 * Math.abs(Math.cos((i + 0.5) / n * TAU)) + 0.1 * nz;
        S.quad(P(q0, c0, i, 1), P(q1, c1, i, 1), P(q1, c1, i + 1, 1), P(q0, c0, i + 1, 1), shade('#b4b7b8', sh));
      }
      for (const [q, c] of [[q0, c0], [q1, c1]]) for (const [k, col, ly] of [[1, '#8f9496', 0], [0.82, '#1f2123', 1], [0.3, '#75797b', 2]]) {
        Render.layer = ly; Render.begin(); for (let i = 0; i < n; i++) Render.add(...P(q, c, i, k)); Render.fill(col); Render.layer = 0;
      }
      for (const x of [-0.4, 0.4]) { const a = S.pt(o.q, o.g.c + du + x, z + 0.5), b = S.pt(o.q, o.g.c + du + x, 7.85), h = o.q.g.hdg, w = 0.06; S.quad([a[0] - Math.cos(h) * w, a[1] - Math.sin(h) * w, a[2]], [a[0] + Math.cos(h) * w, a[1] + Math.sin(h) * w, a[2]], [b[0] + Math.cos(h) * w, b[1] + Math.sin(h) * w, b[2]], [b[0] - Math.cos(h) * w, b[1] - Math.sin(h) * w, b[2]], '#5b5e60'); }
    }
  },
  /** 비상구(피난연결통로) — 벽에서 나온 문틀 + 방화문. 앞뒤로 화살 그림 · 난간, 위에 매단 유도등 */
  exit(s, bi, D, K) {
    const S = Scene, W = this.onWall(s, bi, -1), w = 2.7, z0 = this.KERB, z1 = 3.75, f = 0.1, back = -1.7;
    Render.texQuad('tunExit', () => this.texExit(), [W.f(-w, z0, f), W.f(w, z0, f), W.f(w, z1, f), W.f(-w, z1, f)], 1);
    for (const x of [-w, w]) S.quad(W.f(x, z0, f), W.f(x, z0, back), W.f(x, z1, back), W.f(x, z1, f), '#0b5a36');
    S.quad(W.f(-w, z1, f), W.f(w, z1, f), W.f(w, z1, back), W.f(-w, z1, back), '#0b5a36');
    Render.layer = 1; S.quad(W.f(-0.25, z0, f), W.f(w, z0, f), W.f(w, z0, f + 0.6), W.f(-0.25, z0, f + 0.6), '#2f8a5c'); Render.layer = 0;
    for (const e of [-1, 1]) for (let i = 0; i < (D > 400 ? 3 : 4); i++) this.chevron(W, e * (6.2 + i * 7.6), -e, D);
    this.hung(s, bi, D);
    if (D > 200) return;
    // 문 양쪽 끝의 불 켜진 표지 기둥 — 양쪽 차가 다 본다
    const g = this.gap(s, bi), q = g.map((v) => S.section(v)), P = (n, x, z) => { const G = S.boreGeom(...S.bores(q[n])[bi]); return S.pt(q[n], G.c + W.sd * (this.edgeX(q[n], bi, true, G) + x), z); };
    for (const n of [0, 1]) for (const e of [0, 1]) { const l = e ? 0.02 : 0.42, m = e ? 0.42 : 0.02, x = W.sd < 0 ? [m, l] : [l, m]; Render.texQuad('tunPost', () => this.texPost(), [P(n, x[0], this.WALL), P(n, x[1], this.WALL), P(n, x[1], 2.2), P(n, x[0], 2.2)], 1); }
    // 방호벽 위 난간
    const R = (v, z) => { const c = S.section(v), G = S.boreGeom(...S.bores(c)[bi]); return S.pt(c, G.c + W.sd * (this.edgeX(c, bi, true, G) + 0.2), z); }, H = this.WALL;
    for (const e of [-1, 1]) for (let i = 0; i < 6; i++) {
      const v0 = (e < 0 ? g[0] - 0.3 : g[1] + 0.3) + e * i * 3.6, v1 = v0 + e * 3.6;
      for (const z of [H + 0.36, H + 0.72]) S.quad(R(v0, z), R(v1, z), R(v1, z + 0.05), R(v0, z + 0.05), '#c3c7c8');
      for (const v of [v0, (v0 + v1) / 2]) S.quad(R(v, H), R(v + 0.06, H), R(v + 0.06, H + 0.74), R(v, H + 0.74), '#a9aeb0');
    }
  },
  /** 벽에 크게 그린 초록 화살 — 문 쪽으로 달리는 사람. dir: 벽을 마주 본 사람에게 +1 이면 오른쪽을 가리킨다 */
  chevron(W, x, dir, D) {
    const z = [0.95, 2.18, 3.4], L = 2.1, k = 1.8, o = 0.10;      // 달리는 차에서는 비스듬히 보이므로 실제처럼 가로로 길게
    const X = (n) => x + dir * (n === 1 ? k / 2 : -k / 2); Render.layer = 2;
    for (const i of [0, 1]) Scene.quad(W.w(X(i) - L, z[i], o), W.w(X(i) + L, z[i], o), W.w(X(i + 1) + L, z[i + 1], o), W.w(X(i + 1) - L, z[i + 1], o), '#12804f');
    Render.layer = 0; const w = 1.18;
    Render.texQuad(dir > 0 ? 'tunChR' : 'tunChL', () => this.texChev(dir), [W.w(x - w, 1.12, 0.15), W.w(x + w, 1.12, 0.15), W.w(x + w, 3.23, 0.15), W.w(x - w, 3.23, 0.15)], 1);
  },
  /** 천장에서 매단 유도등 — 1차로 위, 양쪽 차가 다 보게 두 면 */
  hung(s, bi, D) {
    const S = Scene, W = this.onWall(s, bi, -1), z0 = 4.78, z1 = 5.42, t = 0.1, w = 2.56, sd = W.sd;
    const q = [S.section(s - t), S.section(s + t)], g = q.map((c) => S.boreGeom(...S.bores(c)[bi])), G = g[0];
    const x1 = G.A * Math.sqrt(1 - ((z1 - G.zc) / G.B) ** 2) - 0.25, x0 = x1 - w, P = (n, x, z) => S.pt(q[n], g[n].c + sd * x, z);
    // n: 이 면이 향하는 쪽(0 뒤 · 1 앞). 그 면을 보는 차에게 벽이 왼쪽인가
    for (const n of [0, 1]) { const left = (n === 0) === (sd < 0), l = left ? x1 : x0, r = left ? x0 : x1; Render.texQuad(left ? 'tunHungL' : 'tunHungR', () => this.texHung(left), [P(n, l, z0), P(n, r, z0), P(n, r, z1), P(n, l, z1)], 1); }
    for (const z of [z0, z1]) S.quad(P(0, x0, z), P(1, x0, z), P(1, x1, z), P(0, x1, z), '#5f6567');
    for (const x of [x0, x1]) S.quad(P(0, x, z0), P(1, x, z0), P(1, x, z1), P(0, x, z1), '#5f6567');
    if (D < 400) for (const x of [x0 + 0.35, x1 - 0.35]) { const zt = G.zc + G.B * Math.sqrt(1 - (x / G.A) ** 2); S.quad(P(0, x - 0.03, z1), P(0, x + 0.03, z1), P(0, x + 0.03, zt), P(0, x - 0.03, zt), '#6b6e70'); }
    const p = S.pt(q[0], G.c + sd * (x0 + x1) / 2, (z0 + z1) / 2); Render.rec.lamps.push([p[0], p[1], p[2], 260, 3, 20, '#2fbf78']);
  },
  /** 6 m 짜리 타일 그림 — 방호벽 위로 보이는 데만 */
  tiles(s, p, q, kind) {
    const z = kind === 'hill' ? [0.7, 1.5, 2.5] : [0.7, 1.85, 2.98];
    for (let bi = 0; bi < 2; bi++) for (const side of [-1, 1]) {
      const W = this.onWall(s, bi, side), f = W.along > 0, a = f ? p : -q, b = f ? q : -p, u = f ? a / 6 : 1 + a / 6, v = f ? b / 6 : 1 + b / 6;
      for (const i of [0, 1]) Render.texQuad('tunW' + kind, () => this.texTiles(kind), [W.w(a, z[i], 0.015), W.w(b, z[i], 0.015), W.w(b, z[i + 1], 0.015), W.w(a, z[i + 1], 0.015)], 1, [[u, 1 - i / 2], [v, 1 - i / 2], [v, 0.5 - i / 2], [u, 0.5 - i / 2]]);
    }
  },
  /** 졸음 깨우기 — 무지개 조명(벽을 물들이는 빛) 또는 천장 그림(낮 하늘 · 별밤 · 노을). m: 가운데 자리 */
  show(K, kind, m, s0, s1) {
    const S = Scene, RB = ['#ff3a2e', '#ff8a1f', '#ffd92e', '#33c95a', '#2f7bff', '#8a3dff'], sky = kind !== 'rainbow', st = sky ? 8 : 2, n = sky ? 8 : 24;
    const cut = (s) => { const c = S.section(s); return S.bores(c).map((B) => { const g = S.boreGeom(...B), p = this.prof(g); return { c, g, L: [...p.wall.slice(1).map(([x, z]) => [-x, z]), ...p.arch.slice(1, -1).map((q) => [q[1][0] - g.c, q[1][1]]), ...p.wall.slice(1).reverse()], t: p.arch }; }); };
    for (let k = 0; k < n; k++) {
      const s = m + (k - n / 2) * st; if (s < s0 || s >= s1) continue;
      const A = cut(s), B = cut(s + st);
      for (let bi = 0; bi < 2; bi++) {
        const a = A[bi], b = B[bi];
        if (sky) {
          const o = (q, i) => { const v = q.t[i][1], e = 0.12, x = v[0] - q.g.c, z = v[1] - q.g.zc, h = Math.hypot(x, z); return S.pt(q.c, v[0] - x / h * e, v[1] - z / h * e); };
          for (let i = 1; i < this.NA - 1; i++) { const u0 = (i - 1) / (this.NA - 2), u1 = i / (this.NA - 2), v0 = k / n, v1 = (k + 1) / n; Render.texQuad('tunW' + kind, () => this.texSky(kind), [o(a, i + 1), o(a, i), o(b, i), o(b, i + 1)], 1, [[u1, v0], [u0, v0], [u0, v1], [u1, v1]]); }
          continue;
        }
        const col = RB[(k >> 1) % 6], last = a.L.length - 1, half = last / 2;
        const C = (i, e) => { const h = Math.min(i, last - i) / half, up = i > 1 && i < last - 1, base = up ? shade(K.arch, K.lo + 0.12) : K.panel[2]; return Render.color(mixHex(base, col, e * (0.95 - 0.5 * h))); };
        Render.layer = 1; const e0 = k % 2 ? 1 : 0.12, e1 = k % 2 ? 0.12 : 1;
        for (let i = 0; i < last; i++) this.grad(S.pt(a.c, a.g.c + a.L[i][0], a.L[i][1]), S.pt(b.c, b.g.c + b.L[i][0], b.L[i][1]), S.pt(b.c, b.g.c + b.L[i + 1][0], b.L[i + 1][1]), S.pt(a.c, a.g.c + a.L[i + 1][0], a.L[i + 1][1]), C(i, e0), C(i, e1), C(i + 1, e1), C(i + 1, e0));
        Render.layer = 0;
      }
    }
  },
  guide(q, bi) {
    const W = this.onWall(q.s, bi, -1), hi = W.along > 0, R = hi ? [q.hi, q.hiOut] : [q.lo, q.loOut], L = hi ? [q.lo, q.loOut] : [q.hi, q.hiOut];
    const P = (o) => [W.w(-0.75, 1.16, o), W.w(0.75, 1.16, o), W.w(0.75, 1.94, o), W.w(-0.75, 1.94, o)];
    Render.texQuad(`tunG:${L}:${R}`, () => this.texGuide(L, R), P(0.06), 1);
    Scene.quad(...P(0.04), '#55585a');
  },
  hydrant(q, bi, K) {
    const S = Scene, W = this.onWall(q.s, bi, 1), P = (x0, x1, z0, z1, o) => [W.w(x0, z0, o), W.w(x1, z0, o), W.w(x1, z1, o), W.w(x0, z1, o)];
    Render.texQuad('tunHyd', () => this.texHyd(), P(-1.0, 1.0, 1.0, 2.1, 0.05), 1); S.quad(...P(-1.04, 1.04, 0.96, 2.14, 0.03), '#84888a');
    S.quad(...P(-0.09, 0.09, 2.26, 2.42, 0.1), '#ff4a33');
    if (K.box) {      // 배전함과 위로 올라가는 배관, 그 끝의 물대포
      Render.layer = 1;
      for (const [x, w, h] of [[-2.5, 0.62, 1.15], [-1.78, 0.5, 0.95]]) { S.quad(...P(x, x + w, 1.0, 1.0 + h, 0.3), '#b4b9ba'); S.quad(W.w(x, 1.0, 0), W.w(x, 1.0, 0.3), W.w(x, 1 + h, 0.3), W.w(x, 1 + h, 0), '#83898b'); S.quad(W.w(x + w, 1.0, 0), W.w(x + w, 1.0, 0.3), W.w(x + w, 1 + h, 0.3), W.w(x + w, 1 + h, 0), '#83898b'); }
      S.quad(...P(-2.24, -2.17, 2.15, 3.55, 0.06), '#8f9597'); S.quad(...P(-2.34, -2.07, 3.45, 3.7, 0.32), '#c8301f'); S.quad(W.w(-2.24, 3.52, 0.3), W.w(-2.17, 3.52, 0.3), W.w(-2.17, 3.58, 0.8), W.w(-2.24, 3.58, 0.8), '#c8301f');
      Render.layer = 0;
    }
    if (!q.sos) return;
    Render.texQuad('tunSos', () => this.texSos(), P(1.7, 2.6, 1.0, 2.35, 0.12), 1); S.quad(...P(1.66, 2.64, 0.96, 2.39, 0.06), '#7f8385');
  },

  /* ---------- 그림 ---------- */
  cv(w, h, sx, sy, bg) { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g = cv.getContext('2d'); g.scale(w / sx, h / sy); g.fillStyle = bg; g.fillRect(0, 0, sx, sy); return { cv, g }; },
  /** 달리는 사람과 문 — 100 × 100 안에 (비상구 그림표지). flip 이면 왼쪽으로 달린다 */
  man(g, x, y, k, col, door, flip) {
    g.save(); g.translate(x, y); g.scale(k, k); if (flip) { g.translate(100, 0); g.scale(-1, 1); }
    g.fillStyle = col; g.fillRect(58, 4, 38, 92); g.fillStyle = door; g.fillRect(64, 10, 26, 86);
    g.strokeStyle = col; g.fillStyle = col; g.lineCap = g.lineJoin = 'round';
    const P = (w, ...q) => { g.lineWidth = w; g.beginPath(); g.moveTo(q[0], q[1]); for (let i = 2; i < q.length; i += 2) g.lineTo(q[i], q[i + 1]); g.stroke(); };
    // 문과 겹치는 팔다리가 읽히게 문 색으로 한 번 두른다
    g.strokeStyle = door; P(15, 50, 34, 66, 44, 78, 36); P(18, 42, 58, 60, 68, 58, 90);
    g.strokeStyle = col; P(13, 50, 34, 41, 57); P(7.5, 50, 33, 66, 44, 78, 36); P(7.5, 48, 33, 32, 34, 25, 47); P(9.5, 42, 58, 60, 68, 58, 90); P(9.5, 41, 58, 30, 76, 8, 78);
    g.beginPath(); g.arc(56, 16, 9, 0, TAU); g.fill();
    g.restore();
  },
  txt(g, s, x, y, px, col, al, wt) { g.fillStyle = col; g.textBaseline = 'alphabetic'; HwyFx.text(g, s, x, y, px, wt || 800, al || 'center'); },
  texExit() {
    const { cv, g } = this.cv(1024, 512, 540, 335, '#0c7d49');
    g.strokeStyle = '#eef3ee'; g.lineWidth = 5; g.strokeRect(10, 10, 520, 330);
    this.man(g, 62, 24, 1.12, '#f6f8f4', '#0c7d49');
    this.txt(g, '비상구', 118, 188, 54, '#f6f8f4'); this.txt(g, 'EXIT', 118, 224, 30, '#f6f8f4');
    // 방화문 두 짝
    g.fillStyle = '#4c5250'; g.fillRect(262, 60, 246, 275); g.fillStyle = '#eef3ee'; g.fillRect(262, 22, 246, 34);
    this.txt(g, '피난연결통로', 385, 48, 25, '#0c7d49');
    for (const x of [270, 387]) {
      const gr = g.createLinearGradient(0, 66, 0, 335); gr.addColorStop(0, '#dfe2dc'); gr.addColorStop(1, '#b9bdb6'); g.fillStyle = gr; g.fillRect(x, 67, 113, 268);
      g.fillStyle = '#2e4a40'; g.fillRect(x + 38, 92, 37, 72); g.fillStyle = '#5f8f7b'; g.fillRect(x + 41, 95, 31, 66);
      g.fillStyle = '#8c9290'; g.fillRect(x + 10, 206, 93, 9); g.fillStyle = '#6d7371'; g.fillRect(x + 10, 215, 93, 3);
      g.fillStyle = '#f2b632'; g.fillRect(x, 316, 113, 7);
    }
    return cv;
  },
  /** 화살 속 그림 — 흰 문을 배경으로 달리는 초록 사람 */
  texChev(dir) {
    const { cv, g } = this.cv(256, 256, 100, 122, '#12804f'), G = '#12804f';
    if (dir < 0) { g.translate(100, 0); g.scale(-1, 1); }
    g.fillStyle = '#f4f7f2'; g.beginPath(); g.moveTo(14, 4); g.lineTo(86, 12); g.lineTo(86, 110); g.lineTo(14, 118); g.closePath(); g.fill();
    g.strokeStyle = g.fillStyle = G; g.lineCap = g.lineJoin = 'round';
    const P = (w, ...q) => { g.lineWidth = w; g.beginPath(); g.moveTo(q[0], q[1]); for (let i = 2; i < q.length; i += 2) g.lineTo(q[i], q[i + 1]); g.stroke(); };
    P(14, 52, 44, 44, 68); P(8, 53, 42, 68, 54, 79, 45); P(8, 51, 42, 35, 44, 27, 58); P(10, 45, 69, 64, 79, 62, 103); P(10, 44, 69, 34, 89, 16, 92);
    g.beginPath(); g.arc(59, 25, 9.5, 0, TAU); g.fill();
    return cv;
  },
  texHung(left) {
    const { cv, g } = this.cv(1024, 256, 256, 64, '#0a8a4f'), W = '#ffffff';
    g.strokeStyle = W; g.lineWidth = 2; g.strokeRect(3, 3, 122, 58); g.strokeRect(131, 3, 122, 58);
    const o = left ? 0 : 128, ax = left ? 34 : 222, d = left ? -1 : 1;      // 화살표가 벽 쪽 끝에 온다
    g.fillStyle = W; g.beginPath(); for (const [x, y] of [[24, 32], [4, 14], [4, 25], [-22, 25], [-22, 39], [4, 39], [4, 50]]) g.lineTo(ax + d * x, y); g.closePath(); g.fill();
    this.man(g, left ? 68 : 138, 7, 0.5, W, '#0a8a4f', left);
    this.txt(g, '비상구', 192 - o, 34, 27, W); this.txt(g, 'EXIT', 192 - o, 55, 18, W);
    return cv;
  },
  texPost() {
    const { cv, g } = this.cv(128, 512, 42, 134, '#14a062');
    g.strokeStyle = '#eafff2'; g.lineWidth = 2; g.strokeRect(2.5, 2.5, 37, 129); this.man(g, 5, 8, 0.33, '#ffffff', '#14a062');
    ['비', '상', '구'].forEach((c, i) => this.txt(g, c, 21, 68 + i * 27, 24, '#ffffff'));
    return cv;
  },
  /** 벽 타일 — hill: 모자이크 타일에 초록 산줄기, brick: 흰 벽돌 타일 */
  texTiles(kind) {
    const hill = kind === 'hill', N = hill ? 60 : 24, M = hill ? 20 : 18, { cv, g } = this.cv(1024, 512, N, M, hill ? '#bfc2ba' : '#aaa9a2');
    const on = new Map();
    if (hill) for (const [f, c] of [[(x) => 5 + 4.4 * Math.abs(((x / 15) % 1) * 2 - 1) + 1.6 * Math.sin(x / 60 * TAU), '#4f9b52'], [(x) => 10 + 3.6 * Math.abs(((x / 12 + 0.4) % 1) * 2 - 1) - Math.sin(x / 60 * TAU), '#86bd63']])
      for (let x = 0; x < N; x++) { const a = Math.round(f(x)), b = Math.round(f(x + 1)); for (let y = Math.min(a, b); y <= Math.max(a, b); y++) on.set(x + ':' + y, c); }
    for (let y = 0; y < M; y++) for (let x = -1; x < N; x++) {
      const ox = hill ? x : x + (y % 2) * 0.5, h = ihash(((x + N) % N) * 57 + y * 131 + 3), c = on.get(x + ':' + y) || (hill ? '#e3e5dd' : '#e2e1da');
      g.fillStyle = shade(c, 0.94 + h * 0.08); g.fillRect(ox + 0.05, y + 0.07, 0.9, 0.86);
    }
    return cv;
  },
  /** 천장 하늘 — 가로는 아치를 가로지르고 세로는 길을 따른다. 양 끝과 가장자리는 라이닝 색으로 스민다 */
  texSky(kind) {
    const W = 512, H = 1024, { cv, g } = this.cv(W, H, W, H, '#5fa8dc'), star = kind === 'stars';
    const C = { sky: ['#b9dcef', '#6db3e3', '#4a9ad8'], stars: ['#27406f', '#16264f', '#0c1636'], dusk: ['#f2a65a', '#d9738a', '#6f5a9e'] }[kind], LF = star ? ['#0f1f2c', '#142a36', '#1a3640', '#21454c'] : kind === 'dusk' ? ['#3a2f3e', '#4a3a40', '#5e4640', '#7a5a48'] : ['#2f6b34', '#3f8440', '#5a9d4a', '#86bd5c'];
    const sk = g.createLinearGradient(0, 0, W, 0); for (const [o, c] of [[0, C[0]], [0.3, C[1]], [0.5, C[2]], [0.7, C[1]], [1, C[0]]]) sk.addColorStop(o, c); g.fillStyle = sk; g.fillRect(0, 0, W, H);
    let n = 1; const R = () => ihash(n++ * 97 + 13), blob = (x, y, r, c, a) => { const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, c + a); q.addColorStop(0.6, c + a); q.addColorStop(1, c + '00'); g.fillStyle = q; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); };
    if (star) for (let i = 0; i < 520; i++) { const y = R() * H, x = R() < 0.5 ? R() * W : 256 + (R() + R() - 1) * 90 + 40 * Math.sin(y / 160), r = 0.7 + R() ** 4 * 2.0; g.fillStyle = ['#ffffff', '#cfe2ff', '#ffeec2'][Math.floor(R() * 3)]; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); }
    else for (let i = 0; i < 9; i++) { const x = 120 + R() * 270, y = 60 + i * 112 + R() * 50; for (let k = 0; k < 16; k++) blob(x + (R() - 0.5) * 60, y + (R() - 0.5) * 120, 14 + R() * 26, kind === 'dusk' ? '#ffd9b0' : '#ffffff', '55'); }
    for (const e of [0, 1]) for (let i = 0; i < 420; i++) {
      const y = R() * H, reach = 62 + 38 * Math.sin(y / 70 + e * 2) + 22 * Math.sin(y / 23), x = R() ** 0.7 * reach, v = R();
      g.fillStyle = LF[Math.floor(v * 4 * (0.55 + 0.45 * x / 120)) % 4]; g.beginPath(); g.ellipse(e ? W - x : x, y, 6 + R() * 9, 4 + R() * 7, R() * 3, 0, TAU); g.fill();
    }
    const fade = (x0, y0, x1, y1) => { const q = g.createLinearGradient(x0, y0, x1, y1); q.addColorStop(0, '#99978f'); q.addColorStop(1, '#99978f00'); g.fillStyle = q; g.fillRect(0, 0, W, H); };
    fade(0, 0, 0, 90); fade(0, H, 0, H - 90); fade(0, 0, 26, 0); fade(W, 0, W - 26, 0);
    return cv;
  },
  texGuide(L, R) {
    const { cv, g } = this.cv(512, 256, 150, 78, '#f5f7f2'), G = '#0a7d47';
    g.strokeStyle = G; g.lineWidth = 2.5; g.strokeRect(2.5, 2.5, 145, 73);
    this.man(g, 52, 5, 0.46, G, '#f5f7f2');
    for (const [q, x, sg] of [[L, 27, -1], [R, 123, 1]]) {
      g.fillStyle = G; g.beginPath(); g.moveTo(x + sg * 17, 18); g.lineTo(x + sg * 3, 7); g.lineTo(x + sg * 3, 14); g.lineTo(x - sg * 16, 14); g.lineTo(x - sg * 16, 22); g.lineTo(x + sg * 3, 22); g.lineTo(x + sg * 3, 29); g.closePath(); g.fill();
      this.txt(g, q[1] ? '터널 밖' : '비상구', x, 45, 13, G); this.txt(g, q[0] + 'm', x, 66, 17, G);
    }
    this.txt(g, 'EXIT', 75, 68, 13, G);
    return cv;
  },
  texHyd() {
    const { cv, g } = this.cv(512, 256, 200, 110, '#c9cdca');
    g.fillStyle = '#c32a1f'; g.fillRect(6, 6, 120, 98); g.fillStyle = '#e8ebe6'; g.fillRect(132, 6, 62, 98);
    g.strokeStyle = '#7f1a13'; g.lineWidth = 1.5; g.strokeRect(6, 6, 120, 98); g.strokeStyle = '#8b908d'; g.strokeRect(132, 6, 62, 98);
    this.txt(g, '소화전', 66, 52, 33, '#ffffff'); this.txt(g, 'HYDRANT', 66, 78, 16, '#ffffff'); this.txt(g, '소화기', 163, 30, 17, '#b3261c');
    g.fillStyle = '#c32a1f'; for (const x of [145, 166]) { g.beginPath(); g.roundRect ? g.roundRect(x, 48, 15, 48, 5) : g.rect(x, 48, 15, 48); g.fill(); g.fillRect(x + 4, 40, 7, 9); }
    g.fillStyle = '#5c1410'; g.fillRect(114, 50, 5, 18);
    return cv;
  },
  texSos() {
    const { cv, g } = this.cv(256, 512, 90, 135, '#e8a21c');
    g.fillStyle = '#1d3f8f'; g.fillRect(6, 6, 78, 34); this.txt(g, 'SOS', 45, 33, 28, '#ffffff');
    this.txt(g, '긴급전화', 45, 58, 18, '#1c1d1f');
    g.fillStyle = '#26282a'; g.fillRect(20, 68, 50, 58); g.fillStyle = '#d9dcd8'; g.fillRect(27, 74, 12, 46); g.fillStyle = '#d33a2a'; g.beginPath(); g.arc(55, 88, 8, 0, TAU); g.fill();
    return cv;
  },
};
