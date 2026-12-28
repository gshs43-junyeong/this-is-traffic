/* =============================================================================
   tunnel.js — 고속도로 구조물의 겉: 다리 · 터널의 콘크리트 노면 색, 터널 안벽과 방재시설

   터널은 한국 고속도로의 LED 조명 터널 사진(2013~2020 개통)과 「도로터널 방재 · 환기시설 설치 및 관리지침」을 따랐다.
     - 벽: 아래 3 m 는 밝은 타일판 + 색 띠, 위는 콘크리트 라이닝(12 m 마다 시공이음). 천장 양쪽에 등 두 줄과 케이블 트레이.
     - 비상구(피난연결통로): 300 m 간격, 두 굴을 잇는 통로라 안쪽 벽(운전자 왼쪽)에 있다. 녹색 바탕 흰 표지를 벽에서 내민다.
     - 유도등: 비상구 쪽 벽 1.5 m 높이에 50 m 마다, 흰 바탕 녹색 — 양쪽으로 남은 거리.
     - 소화전함 50 m · 긴급전화 250 m 간격, 바깥 벽.
   ★ 굴의 타원(render.js boreGeom)은 여기서 바꾸지 않는다 — 지형이 같은 타원으로 굴 자리를 도려내므로 어긋나면 산이 굴 안으로 들어온다.
   ========================================================================== */

const HwyTunnel = {
  KERB: 0.40, PANEL: 3.05, EXIT: 300,
  /** 띠 색 — 굴마다 다르다 [굵은 줄, 가는 줄] */
  BAND: [['#b9692f', '#3b4c78'], ['#2f6ea3', '#d9a441'], ['#3c8460', '#c9ccc4']],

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
    return { wall: out, arch, tl, foot: g.A * Math.cos(g.t0) };
  },
  /** 안벽까지의 가로 거리(굴 가운데에서) — 벽과 같은 점들을 이은 선. 표지 · 함이 벽에 묻히거나 뜨지 않게 */
  wallX(p, z) { const w = p.wall; let i = 0; while (i < w.length - 2 && w[i + 1][1] < z) i++; const t = (z - w[i][1]) / (w[i + 1][1] - w[i][1]); return lerp(w[i][0], w[i + 1][0], t); },
  archTone(t, day) {
    const d = Math.min(Math.abs(t - 0.97), Math.abs(Math.PI - t - 0.97));
    return (0.66 + 0.40 * Math.exp(-d * d / 0.10)) * day;
  },
  light(st, s, pal) { return 1 + 0.30 * pal.amb * Math.exp(-Math.max(0, Math.min(s - st.s0, st.s1 - s)) / 14); },

  /** 굴 안 한 도막 (a ~ b 단면) */
  lining(sc, a, b, dist, st) {
    const S = Scene, pal = S.pal, near = dist < 200, bd = this.BAND[Math.abs(Math.round(st.s0)) % 3];
    const la = this.light(st, a.sRoad, pal), lb = this.light(st, b.sRoad, pal), lm = (la + lb) / 2;
    const T = (c, k) => Render.color(shade(c, k)), BA = S.bores(a), BB = S.bores(b);
    const grain = Render.grain; Render.grain = false;
    for (let bi = 0; bi < 2; bi++) {
      const ga = S.boreGeom(...BA[bi]), gb = S.boreGeom(...BB[bi]), pa = this.prof(ga), pb = this.prof(gb);
      const A = (x, z) => S.pt(a, ga.c + x, z), B = (x, z) => S.pt(b, gb.c + x, z);
      S.quad(A(-pa.foot, -0.08), B(-pb.foot, -0.08), B(pb.foot, -0.08), A(pa.foot, -0.08), shade('#6f6d66', lm));      // 바닥 — 비워 두면 벽 밑으로 하늘이 보인다
      for (const sd of [-1, 1]) {
        // 공동구 — 길어깨 끝에서 벽까지 올라선 점검 통로
        const inner = bi === 0 ? sd < 0 : sd > 0, k = (q, g) => Math.abs((bi === 0 ? (inner ? q.aIn - 0.35 : q.aSh) : (inner ? q.bIn + 0.35 : q.bSh)) - g.c);
        const ka = k(a, ga), kb = k(b, gb), H = this.KERB, wa = pa.wall, wb = pb.wall;
        S.quad(A(sd * ka, -0.1), B(sd * kb, -0.1), B(sd * kb, H), A(sd * ka, H), shade('#a5a299', lm));
        S.quad(A(sd * ka, H), B(sd * kb, H), B(sd * wb[0][0], H), A(sd * wa[0][0], H), shade('#7e7c74', lm));
        // 타일판 — 아래는 매연으로 조금 어둡다
        const pc = ['#b9b7ad', '#d2d1c8', '#dbdad2', '#d6d5cc'];
        for (let i = 0; i < 3; i++) this.grad(A(sd * wa[i][0], wa[i][1]), B(sd * wb[i][0], wb[i][1]), B(sd * wb[i + 1][0], wb[i + 1][1]), A(sd * wa[i + 1][0], wa[i + 1][1]), T(pc[i], la), T(pc[i], lb), T(pc[i + 1], lb), T(pc[i + 1], la));
        // 띠 — 타일판 맨 위의 굵은 줄 · 그 아래 가는 줄
        Render.layer = 1;
        const ST = (z0, z1, c) => S.quad(A(sd * this.wallX(pa, z0), z0), B(sd * this.wallX(pb, z0), z0), B(sd * this.wallX(pb, z1), z1), A(sd * this.wallX(pa, z1), z1), c);
        ST(2.72, 2.96, shade(bd[0], lm)); if (dist < 700) ST(2.54, 2.62, shade(bd[1], lm));
        if (near) ST(1.52, 1.55, '#a9a79e');
        Render.layer = 0;
      }
      // 아치 — 콘크리트 라이닝
      const cc = '#a9a69c', R = pa.arch, Q = pb.arch, hop = dist > 400 ? 2 : 1;
      for (let i = 0; i < this.NA; i += hop) {
        const j = i + hop, c0 = this.archTone(R[i][0], 1), c1 = this.archTone(R[j][0], 1);
        this.grad(S.pt(a, ...R[i][1]), S.pt(b, ...Q[i][1]), S.pt(b, ...Q[j][1]), S.pt(a, ...R[j][1]), T(cc, c0 * la), T(cc, c0 * lb), T(cc, c1 * lb), T(cc, c1 * la));
      }
      // 등 두 줄 · 케이블 트레이
      for (const sd of [-1, 1]) {
        const at = (g, t, off) => [g.c + sd * (g.A - off) * Math.cos(t), g.zc + (g.B - off) * Math.sin(t)];
        const strip = (sa, ga2, sb, gb2, t0, t1, off, c) => S.quad(S.pt(sa, ...at(ga2, t0, off)), S.pt(sb, ...at(gb2, t0, off)), S.pt(sb, ...at(gb2, t1, off)), S.pt(sa, ...at(ga2, t1, off)), c);
        if (dist < 400) strip(a, ga, b, gb, 1.035, 1.085, 0.16, '#4c4a45');
        if (!near) { strip(a, ga, b, gb, 0.952, 0.985, 0.2, '#e4e1d6'); continue; }      // 멀리서는 한 줄로 이어져 보인다
        for (let k = Math.ceil(a.sRoad / 6 - 1e-6); k * 6 < b.sRoad - 1e-6; k++) {
          const s = k * 6; if (s + 2.6 > st.s1) continue;
          const q0 = S.section(s), q1 = S.section(s + 2.6), G0 = S.boreGeom(...S.bores(q0)[bi]), G1 = S.boreGeom(...S.bores(q1)[bi]);
          strip(q0, G0, q1, G1, 0.938, 0.998, 0.18, '#6b6963'); Render.layer = 1; strip(q0, G0, q1, G1, 0.950, 0.986, 0.2, '#ffffff'); Render.layer = 0;
        }
      }
    }
    Render.grain = grain;
  },
  /** 네 꼭짓점 색이 다른 사각형 (굽는 중에만) */
  grad(a, b, c, d, ca, cb, cc, cd) {
    const R = Render, B = R.bOp, al = 200 + R.layer * 8, V = (p, q) => R._vert(B, p[0] - R.cx, p[1] - R.cy, p[2] - R.cz, q, al);
    R._grow(B, 6); V(a, ca); V(b, cb); V(c, cc); V(a, ca); V(c, cc); V(d, cd);
  },

  /* ---------- 도막마다 한 번 놓는 것 ---------- */
  fixtures(rd, s0, s1, D) {
    for (const st of rd.structs) {
      if (st.type !== 'tunnel' || st.s1 < s0 || st.s0 > s1) continue;
      const F = this.plan(st), S = Scene, has = (s) => s >= s0 && s < s1, a = Math.max(s0, st.s0), b = Math.min(s1, st.s1);
      const bore = (s) => { const q = S.section(s); return S.bores(q).map((B) => { const g = S.boreGeom(...B); return { q, g, p: this.prof(g) }; }); };
      // 등불 번짐 — 줄마다 24 m
      const gs = D < 400 ? 24 : 48;
      for (let k = Math.ceil(a / gs); k * gs < b; k++) for (const o of bore(k * gs + 1.3)) for (const sd of [-1, 1]) {
        const p = S.pt(o.q, o.g.c + sd * (o.g.A - 0.3) * Math.cos(0.97), o.g.zc + (o.g.B - 0.3) * Math.sin(0.97)); Render.rec.lamps.push([p[0], p[1], p[2], 170, 1.5, 34, '#fffbe8']);
      }
      if (D > 700) continue;
      // 공동구 앞마구리 — 갱구에서 속이 빈 것처럼 보이지 않게
      for (const e of [st.s0, st.s1]) if (has(e) || e === s1) this.kerbEnd(S.section(e));
      for (const s of F.fans) if (has(s)) for (const o of bore(s)) this.fans(o, s, D);
      for (const s of F.exits) if (has(s)) for (let bi = 0; bi < 2; bi++) this.exit(s, bi, D);
      if (D > 200) continue;
      for (const q of F.signs) if (has(q.s)) for (let bi = 0; bi < 2; bi++) this.guide(q, bi);
      for (const q of F.hyd) if (has(q.s)) for (let bi = 0; bi < 2; bi++) this.hydrant(q, bi);
      for (let k = Math.ceil(a / 10); k * 10 < b; k++) this.markers(k * 10);
      for (let k = Math.ceil((a + 0.5) / 12); k * 12 < b; k++) this.joint(k * 12, D < 60 ? 0.07 : 0.11);
      if (D < 60) for (let k = Math.ceil(a / 3); k * 3 < b; k++) this.seam(k * 3);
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
        S.quad(S.pt(q, e, -0.1), S.pt(q, g.c + sd * x, -0.1), S.pt(q, g.c + sd * x, this.KERB), S.pt(q, e, this.KERB), shade('#c3beb2', S.pal.amb * 0.75 + 0.2));
    }
  },
  /** 라이닝 시공이음 · 타일판 세로 줄눈 */
  joint(s, w) {
    const S = Scene; Render.layer = 1;
    const A = S.section(s), B = S.section(s + w);
    for (let bi = 0; bi < 2; bi++) {
      const ga = S.boreGeom(...S.bores(A)[bi]), gb = S.boreGeom(...S.bores(B)[bi]), R = this.prof(ga), Q = this.prof(gb);
      for (let i = 0; i < this.NA; i++) S.quad(S.pt(A, ...R.arch[i][1]), S.pt(B, ...Q.arch[i][1]), S.pt(B, ...Q.arch[i + 1][1]), S.pt(A, ...R.arch[i + 1][1]), shade('#a9a69c', this.archTone((R.arch[i][0] + R.arch[i + 1][0]) / 2, 0.72)));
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
    for (const [u, v, c] of [[a.aIn - 0.35, b.aIn - 0.35, '#f2b632'], [a.aSh, b.aSh, '#f4f3ea'], [a.bIn + 0.35, b.bIn + 0.35, '#f2b632'], [a.bSh, b.bSh, '#f4f3ea']])
      S.quad(S.pt(a, u, 0.16), S.pt(b, v, 0.16), S.pt(b, v, 0.3), S.pt(a, u, 0.3), c);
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
  /** 비상구(피난연결통로) — 벽에서 나온 문틀 + 방화문, 위에 차도 쪽으로 내민 표지등 */
  exit(s, bi, D) {
    const S = Scene, W = this.onWall(s, bi, -1), w = 2.7, z0 = this.KERB, z1 = 3.75, f = 0.1, back = -1.7;
    Render.texQuad('tunExit', () => this.texExit(), [W.f(-w, z0, f), W.f(w, z0, f), W.f(w, z1, f), W.f(-w, z1, f)], 1);
    for (const x of [-w, w]) S.quad(W.f(x, z0, f), W.f(x, z0, back), W.f(x, z1, back), W.f(x, z1, f), '#0b5a36');
    S.quad(W.f(-w, z1, f), W.f(w, z1, f), W.f(w, z1, back), W.f(-w, z1, back), '#0b5a36');
    // 문 앞 바닥 — 녹색으로 칠한 통로
    Render.layer = 1; S.quad(W.f(-w, z0, f), W.f(w, z0, f), W.f(w, z0, f + 0.62), W.f(-w, z0, f + 0.62), '#2f8a5c'); Render.layer = 0;
    // 표지등 — 양쪽 차가 다 보게 두 면
    const a0 = -0.15, a1 = 1.45, t = 0.09, h0 = 3.95, h1 = 4.7;
    for (const e of [-1, 1]) {      // e: 이 면이 향하는 쪽(벽을 마주 본 사람의 왼쪽 -1 · 오른쪽 +1)
      const L = e < 0 ? a0 : a1, R = e < 0 ? a1 : a0, P = [W.f(e * t, h0, L), W.f(e * t, h0, R), W.f(e * t, h1, R), W.f(e * t, h1, L)];
      Render.texQuad(e < 0 ? 'tunExitA' : 'tunExitB', () => this.texLamp(e), P, 1);
    }
    for (const [o0, h] of [[a0, 0], [a1, 0], [0, h0], [0, h1]]) h ? S.quad(W.f(-t, h, a0), W.f(t, h, a0), W.f(t, h, a1), W.f(-t, h, a1), '#d5d8d2') : S.quad(W.f(-t, h0, o0), W.f(t, h0, o0), W.f(t, h1, o0), W.f(-t, h1, o0), '#d5d8d2');
    S.quad(W.f(0, h1 - 0.1, a0), W.f(0, h1 - 0.1, -1.6), W.f(0, h1, -1.6), W.f(0, h1, a0), '#6b6e70');
    const p = W.f(0, (h0 + h1) / 2, 0.65); Render.rec.lamps.push([p[0], p[1], p[2], 420, 4, 30, '#2fbf78']);
  },
  guide(q, bi) {
    const W = this.onWall(q.s, bi, -1), hi = W.along > 0, R = hi ? [q.hi, q.hiOut] : [q.lo, q.loOut], L = hi ? [q.lo, q.loOut] : [q.hi, q.hiOut];
    const P = (o) => [W.w(-0.75, 1.16, o), W.w(0.75, 1.16, o), W.w(0.75, 1.94, o), W.w(-0.75, 1.94, o)];
    Render.texQuad(`tunG:${L}:${R}`, () => this.texGuide(L, R), P(0.06), 1);
    Scene.quad(...P(0.04), '#55585a');
  },
  hydrant(q, bi) {
    const S = Scene, W = this.onWall(q.s, bi, 1), P = (x0, x1, z0, z1, o) => [W.w(x0, z0, o), W.w(x1, z0, o), W.w(x1, z1, o), W.w(x0, z1, o)];
    Render.texQuad('tunHyd', () => this.texHyd(), P(-1.0, 1.0, 0.62, 1.72, 0.05), 1); S.quad(...P(-1.04, 1.04, 0.58, 1.76, 0.03), '#84888a');
    const l = P(-0.09, 0.09, 1.86, 2.02, 0.1); S.quad(...l, '#ff4a33');
    if (!q.sos) return;
    Render.texQuad('tunSos', () => this.texSos(), P(1.7, 2.6, 0.75, 2.1, 0.12), 1); S.quad(...P(1.66, 2.64, 0.71, 2.14, 0.06), '#7f8385');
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
    this.man(g, 34, 34, 1.62, '#f6f8f4', '#0c7d49');
    this.txt(g, '비상구', 116, 262, 62, '#f6f8f4'); this.txt(g, 'EXIT', 116, 306, 34, '#f6f8f4');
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
  /** 내민 표지등 — 화살표는 벽 쪽을 가리킨다 (e < 0 이면 벽이 왼쪽) */
  texLamp(e) {
    const { cv, g } = this.cv(512, 256, 160, 75, '#0a8a4f'), L = e < 0;
    g.strokeStyle = '#f6fbf6'; g.lineWidth = 2.4; g.strokeRect(3, 3, 154, 69);
    this.man(g, L ? 8 : 92, 7.5, 0.6, '#ffffff', '#0a8a4f', L);
    this.txt(g, '비상구', L ? 112 : 47, 38, 27, '#ffffff'); this.txt(g, 'EXIT', L ? 112 : 47, 63, 19, '#ffffff');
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
