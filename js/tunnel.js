/* =============================================================================
   tunnel.js — 고속도로 구조물의 겉: 다리 · 터널의 콘크리트 노면 색, 터널 안벽과 방재시설

   터널은 한국 고속도로의 LED 조명 터널 사진(2013~2020 개통)과 「도로터널 방재 · 환기시설 설치 및 관리지침」을 따랐다.
     - 벽: 아래 3 m 는 밝은 판, 위는 얼룩진 콘크리트 라이닝(12 m 마다 시공이음), 길 옆은 방호벽. 꾸밈은 굴마다 네 가지(STYLE), 벽 그림은 tunwall.js.
     - 비상구(피난연결통로): 300 m 간격, 두 굴을 잇는 통로라 안쪽 벽(운전자 왼쪽)에 있다. 벽을 뚫은 굴 모양 입구 안쪽에 철문이 있고
       옆에 번호판, 천장에 번호를 적은 유도등. 앞뒤로 초록 화살 그림이 줄지어 문 쪽을 가리키고, 방호벽이 문 앞에서 끊긴다.
     - LED 등: 들어가서 100 m 는 틈 없는 한 줄, 다음 100 m 는 성긴 줄, 그 뒤는 하나씩. 등마다 번짐 · 떨어진 빛.
     - 2 km 마다 졸음을 깨우는 천장 그림 · 색 조명 — 종류와 차례는 tunart.js.
     - 유도등: 비상구 쪽 벽 1.5 m 높이에 50 m 마다, 흰 바탕 녹색 — 양쪽으로 남은 거리.
     - 소화전함 50 m · 긴급전화 250 m 간격, 바깥 벽.
   ★ 굴의 타원(render.js boreGeom)은 여기서 바꾸지 않는다 — 지형이 같은 타원으로 굴 자리를 도려내므로 어긋나면 산이 굴 안으로 들어온다.
   ========================================================================== */

const HwyTunnel = {
  KERB: 0.40, PANEL: 3.05, EXIT: 300, WALL: 0.86, SHOW: 2000,
  /** 굴의 겉모습 네 가지. pic 이면 벽에 tunwall.js 의 무늬가 붙는다 — KINDS 는 흐르는 선, REAL 은 국내 터널 사진의 타일 · 골 판.
      panel: 판 색(아래 → 위) · band: [z0, z1, 색] · arch: 라이닝 색 · lo/hi: 등에서 먼 곳 · 등 옆의 밝기 · lamp: 기본 구간의 등 [간격, [[시작, 길이] …], 폭(각)] */
  STYLE: [
    { panel: ['#b5b1a2', '#d5d1c1', '#dedacb', '#d8d4c4'], band: [[2.12, 2.21, '#8d7236'], [1.78, 1.87, '#8d7236'], [2.99, 3.05, '#77746a']], arch: '#a3a098', lo: 0.55, hi: 0.40, lamp: [12, [[0, 0.5]], 0.044], box: true },
    { panel: ['#bdbdb4', '#dcddd6', '#e4e5de', '#dfe0d9'], band: [], arch: '#aaa89f', lo: 0.66, hi: 0.40, lamp: [14, [[0, 0.5]], 0.044], pic: 'KINDS' },
    { panel: ['#b4b7b5', '#cfd2d0', '#d6d9d7', '#d2d5d3'], band: [], arch: '#c4c6c3', lo: 0.70, hi: 0.34, lamp: [12, [[0, 0.5]], 0.044], box: true, pic: 'KINDS' },
    { panel: ['#b9b8b1', '#d9d9d3', '#e2e2dc', '#dadad3'], band: [], arch: '#a29c8e', lo: 0.52, hi: 0.42, lamp: [14, [[0, 0.5]], 0.044], pic: 'REAL' },
  ],
  ORDER: [3, 1, 2, 3, 0, 1, 3, 2],
  /** 굴의 차례에서 모습을 정하고, 2 km 마다 천장 그림 자리를 놓는다. 2 km 가 안 되는 굴에는 없다(노선에 긴 굴이 없으면 가장 긴 굴 가운데에 하나) */
  look(rd, st) {
    if (st.look) return st.look;
    const T = rd.structs.filter((q) => q.type === 'tunnel'), big = T.reduce((a, q) => (q.s1 - q.s0 > a.s1 - a.s0 ? q : a), T[0]), next = TunArt.bag(), wall = { KINDS: TunArt.bag(Object.keys(TunWall.KINDS)), REAL: TunArt.bag(Object.keys(TunWall.REAL)) }, n0 = 8 - T.indexOf(big) % 8;      // 가장 긴 굴에는 늘 그림이 있게 차례를 맞춘다
    T.forEach((q, i) => {
      const L = q.s1 - q.s0, m = (q.s0 + q.s1) / 2; let k = Math.floor(L / this.SHOW); if (!k && q === big && L >= 500) k = 1;
      const E = this.plan(q).exits, art = [];
      for (let v = 0; v < k; v++) { let s = m + (v - (k - 1) / 2) * this.SHOW; const e = E.find((x) => Math.abs(x - s) < 62); if (e != null) s = e + 90; art.push({ s, kinds: [next(), next()] }); }      // 비상구 화살과 겹치지 않게. 상행 · 하행 굴의 그림이 서로 다르다
      const Y = this.STYLE[this.ORDER[(i + n0) % 8]];
      q.look = Object.assign({ art, wall: Y.pic && [0, 1].map(() => art.concat(0).map(() => wall[Y.pic]())) }, Y);
    });
    return st.look;
  },

  /** 자리 s 의 벽 그림. 2 km 마다 천장 그림을 지나면 다음 그림으로 바뀐다 */
  wallKind(K, bi, s) { return K.wall ? K.wall[bi][K.art.filter((v) => v.s < s).length] : null; },
  bands(K, bi, s) { return K.wall ? TunWall.band(this.wallKind(K, bi, s)) : K.band; },

  /** 자리 s 의 구조물 (없으면 null). ★ 0.5 m 칸 표(road.struct)는 경계에서 반 칸 어긋나 노면 색이 다리 밖으로 새므로 실제 끝으로 잰다 */
  structAt(rd, s) { for (const q of rd.structs || []) if (s >= q.s0 && s <= q.s1) return q; return null; },

  /** 노면 색 한 벌. 아스팔트면 conc 가 false. 굴 안은 등빛이라 시간대와 무관하고, 갱구 25 m 남짓에서 바깥 빛과 섞인다 */
  pave(rd, pal, s, dist) {
    const st = this.structAt(rd, s), hz = (c) => Render.haze(c, dist);
    if (!st) return { conc: false, st: null, road: Scene.roadTone(s, dist), shoulder: hz(shade(pal.road, 0.86)), median: hz(shade(pal.road, 0.78)), oil: hz(shade(pal.road, 0.90)), base: pal.road };
    let base = pal.conc;
    if (st.type === 'tunnel') { base = mixHex(pal.conc, '#94928a', 1 - Math.exp(-Math.min(s - st.s0, st.s1 - s) / 25)); if (!Scene.G) base = shade(base, this.lux(st, 0, s, pal.amb)); }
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
    return (K.lo + K.hi * Math.exp(-d * d / 0.10)) * (s == null ? 1 : HwyTerra.eco ? 0.78 + 0.34 * ihash(Math.round(s / 4) * 31 + i * 7 + 5) : 0.90 + 0.17 * ihash(Math.round(s / 4) * 31 + i * 7 + 5));
  },
  /** 갱구에서 들어온 거리 — 등 배치의 기준. 굴마다 한 방향이라 들어오는 쪽이 서로 반대다 */
  into(st, bi, s) { return bi ? st.s1 - s : s - st.s0; },
  /** 등 자리 [시작, 길이, 구역]. 들어가서 100 m 는 틈 없이 한 줄(0), 다음 100 m 는 성긴 줄(1), 그 뒤는 하나씩(2) —
      밝은 바깥에서 온 눈이 익을 때까지 밝기를 단계로 낮추는 실제 입구부 · 이행부 · 기본부 조명 */
  ZONE: 100,
  lamps(st, K, bi) {
    const M = st.lampsB || (st.lampsB = []); if (M[bi]) return M[bi];
    const L = M[bi] = [], len = st.s1 - st.s0, Z = this.ZONE, [LP, LU] = K.lamp, put = (d, w, z) => { if (d + w < len - 0.3) L.push([bi ? st.s1 - d - w : st.s0 + d, w, z]); };
    for (let k = 0; k * 2.5 < Z; k++) put(0.4 + k * 2.5, 2.42, 0);
    for (let k = 0; k * 3.2 < Z - 1; k++) put(Z + 1.4 + k * 3.2, 1.3, 1);
    for (let d = Z * 2 + 3; d < len; d += LP) for (const [o, w] of LU) put(d + o, w, 2);
    return L;
  },
  /** 굴 안 밝기 0 ~ 1 — 촘촘한 줄 · 성긴 줄 · 하나씩. 갱구 20 m 남짓은 바깥 빛이 든다 */
  LUX: [0.76, 0.58, 0.40],
  /** 졸음 깨우는 구간 [밝기, 둘레로 번지는 길이 m]. ★ 어둡게 하지 말 것 — 굴 안이 어두운 채 그림만 있으면 졸음을 못 깨운다 */
  WAKE: [1.14, 36],
  lux(st, bi, s, amb) {
    const d = this.into(st, bi, s), Z = this.ZONE, [a, b, c] = this.LUX, k = c + (b - c) * (1 - smoothstep((d - 2 * Z + 20) / 40)) + (a - b) * (1 - smoothstep((d - Z + 20) / 40));
    return lerp(k, 1, amb * Math.exp(-Math.max(0, Math.min(d, st.s1 - st.s0 - d)) / 16));
  },
  /** 구운 도막의 점마다 밝기를 곱하는 함수 (hwstatic.js record). 그리는 쪽은 밝은 굴로 그리고 어둠은 여기서 한 번에 입힌다 —
      비상구 둘레는 방호벽 뒤에 숨긴 등이 벽을 비추므로(간접조명) 벽에서 멀어질수록 옅어지게 되살린다 */
  /** 제 빛을 내는 표지의 최소 밝기 */
  /** 벽 그림은 벽을 비추는 등을 받아 둘레보다 밝다 — 굴이 어두워 그대로 두면 빛깔이 죽는다 */
  wash(k) { k = k.startsWith('tunW') ? k.slice(4) : ''; return TunWall.KINDS[k] ? 1.6 : TunWall.REAL[k] ? 1.5 : 1; },
  selfLit(k) { return k.startsWith('tunW') ? 0 : k === 'tunHyd' ? 0.6 : 0.88; },
  dimmer(rd, s0, s1) {
    const S = Scene, L = []; for (const st of rd.structs) if (st.type === 'tunnel' && st.s1 > s0 && st.s0 < s1) L.push(st); if (!L.length) return null;
    const amb = S.pal.amb, H = 4, a0 = s0 - 40, N = Math.ceil((s1 - s0 + 80) / H) + 1, T = [];
    for (let k = 0; k < N; k++) {
      const s = clamp(a0 + k * H, 0, rd.len), st = L.find((q) => s > q.s0 - H && s < q.s1 + H), c = S.section(s), o = { x: c.g.x, y: c.g.y, z: c.g.z, sn: Math.sin(c.g.hdg), cs: Math.cos(c.g.hdg), B: null }; T.push(o); if (!st) continue;
      const K = this.look(rd, st), ex = this.plan(st).exits; let e = 1e9; for (const v of ex) e = Math.min(e, Math.abs(v - s));
      const art = [0, 0], gl = [[1, 1, 1], [1, 1, 1]]; for (const v of K.art) v.kinds.forEach((k, i) => { const w = 1 - smoothstep((Math.abs(v.s - s) - (TunArt.isLight(k) ? 24 : 32)) / this.WAKE[1]); if (w > art[i]) { art[i] = w; gl[i] = TunArt.glow(k).map((c) => 1 + (c - 1) * 0.55 * w); } });
      o.B = S.bores(c).map((B, bi) => { const g = S.boreGeom(...B), z = (u) => rd.crossZ(c.g, u); return { c: g.c, A: g.A, zc: g.zc, h: g.B, z0: z(g.c), sl: (z(g.c + 3) - z(g.c - 3)) / 6, k: lerp(this.lux(st, bi, s, amb), this.WAKE[0], art[bi]), R: gl[bi][0], G: gl[bi][1], L: gl[bi][2], a: art[bi], w: 1 - smoothstep((e - 30) / 16) }; });
    }
    const rng = (s) => L.some((q) => s > q.s0 - 0.05 && s < q.s1 + 0.05);
    const T3 = [1, 1, 1], F = (x, y, z) => {
      T3[0] = T3[1] = T3[2] = 1; let s = (s0 + s1) / 2, o; for (let n = 0; n < 4; n++) { o = T[clamp(Math.round((s - a0) / H), 0, N - 1)]; s = a0 + Math.round((s - a0) / H) * H + (x - o.x) * o.cs + (y - o.y) * o.sn; }
      if (!rng(s)) return 1;
      const f = clamp((s - a0) / H, 0, N - 1.001), i = f | 0, t = f - i; let p = T[i], q = T[i + 1]; if (!p.B) p = q; if (!q.B) q = p; if (!p.B) return 1;
      const u = (x - o.x) * o.sn - (y - o.y) * o.cs, bi = u > 0 ? 0 : 1, a = p.B[bi], b = q.B[bi], M = (k) => a[k] + (b[k] - a[k]) * t, du = u - M('c');
      const dz = z - (T[i].z + (T[i + 1].z - T[i].z) * t) - M('z0') - du * M('sl'), A = M('A'); if (dz < -0.7 || Math.abs(du) > A + 2 || (du / (A + 0.25)) ** 2 + (Math.max(0, dz - a.zc) / (a.h + 0.25)) ** 2 > 1 && dz > a.zc) return 1;
      T3[0] = M('R'); T3[1] = M('G'); T3[2] = M('L'); const k = M('k') * (1 + 0.34 * M('a') * smoothstep((dz - 2.8) / 1.2)), w = M('w'); if (w < 0.01) return k;      // 그림 곁의 천장은 판보다 더 밝힌다 — 콘크리트 색이 짙어 같은 빛으로는 회색으로 남는다
      const dw = Math.max(0, bi ? A - du : du + A) ;
      return k + Math.max(0, 1 - k) * w * Math.exp(-dw / 3.2) * Math.exp(-Math.max(0, dz - 3) / 1.6);
    };
    F.tint = T3; return F;      // 마지막으로 잰 자리에 번진 빛깔
  },
  light(st, s, pal) { return 1 + (this.look(Scene.road, st).wall ? 0.08 : 0.22) * pal.amb * Math.exp(-Math.max(0, Math.min(s - st.s0, st.s1 - s)) / 14); },

  /** 천장에 콘크리트 그림을 붙이는 자리인가. 저사양은 점 색의 얼룩과 시공이음으로 대신한다(천장이 화면의 절반이라 그림이 10 % 를 더 먹는다) */
  bare(K, bi, s) { return !HwyTerra.eco && !K.art.some((v) => TunArt.isLight(v.kinds[bi]) && Math.abs(v.s - s) < 60); },
  /** 굴 안 한 도막 (a ~ b 단면) */
  lining(sc, a, b, dist, st) {
    const S = Scene, pal = S.pal, near = dist < 200, K = this.look(S.road, st);
    const T = (c, k) => Render.color(shade(c, k)), BA = S.bores(a), BB = S.bores(b);
    const grain = Render.grain; Render.grain = false;
    for (let bi = 0; bi < 2; bi++) {
      const la = this.light(st, a.sRoad, pal), lb = this.light(st, b.sRoad, pal), lm = (la + lb) / 2;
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
        const pc = K.panel, hole = near && inner && this.holeAt(st, bi, (a.sRoad + b.sRoad) / 2) != null;      // 비상구 자리는 비운다 — exit() 이 아치 둘레를 메운다
        if (!hole) for (let i = 0; i < 3; i++) this.grad(A(sd * wa[i][0], wa[i][1]), B(sd * wb[i][0], wb[i][1]), B(sd * wb[i + 1][0], wb[i + 1][1]), A(sd * wa[i + 1][0], wa[i + 1][1]), T(pc[i], la), T(pc[i], lb), T(pc[i + 1], lb), T(pc[i + 1], la));
        Render.layer = 1;
        const ST = (z0, z1, c) => S.quad(A(sd * this.wallX(pa, z0), z0), B(sd * this.wallX(pb, z0), z0), B(sd * this.wallX(pb, z1), z1), A(sd * this.wallX(pa, z1), z1), c);
        for (const [z0, z1, c] of hole ? [] : this.bands(K, bi, (a.sRoad + b.sRoad) / 2)) if (dist < 400 || z1 - z0 > 0.2) ST(z0, z1, shade(c, lm));
        if (near && !K.wall && !hole) ST(1.52, 1.55, '#a9a79e');
        Render.layer = 0;
      }
      // 아치 — 콘크리트 라이닝
      const cc = K.arch, R = pa.arch, Q = pb.arch, hop = dist > 400 ? 2 : 1;
      const skip = near && this.holeAt(st, bi, (a.sRoad + b.sRoad) / 2) != null ? (bi ? this.NA - 1 : 0) : -1;
      // 가까운 도막은 콘크리트 그림을 붙인다. 색 조명이 번지는 자리는 점 색으로만 물들일 수 있어 뺀다. 24 m 마다 뒤집어 되풀이가 안 보이게
      const sm = (a.sRoad + b.sRoad) / 2, k0 = Math.floor(sm / 24), fu = ihash(k0 * 3 + bi) < 0.5, fv = ihash(k0 * 5 + bi + 9) < 0.5, stain = near && this.bare(K, bi, sm), X = Render.rec && Render.rec.tex;
      for (let i = 0; i < this.NA; i += hop) {
        if (i === skip) continue;
        const j = i + hop;
        if (stain) {
          const v = (n) => fv ? 1 - n / this.NA : n / this.NA, u = (s) => { const x = (s - k0 * 24) / 24; return fu ? 1 - x : x; }, m = (n, l) => this.archTone(K, R[n][0]) * l * 1.12;
          Render.texQuad('tunWarch' + cc, () => TunWall.vault(cc), [S.pt(a, ...R[j][1]), S.pt(a, ...R[i][1]), S.pt(b, ...Q[i][1]), S.pt(b, ...Q[j][1])], 1, [[u(a.sRoad), v(j)], [u(a.sRoad), v(i)], [u(b.sRoad), v(i)], [u(b.sRoad), v(j)]]);
          X[X.length - 1].mul = [m(j, la), m(i, la), m(i, lb), m(j, lb)]; continue;
        }
        const C = (q, l, n) => T(cc, this.archTone(K, R[n][0], q.sRoad, n + bi * 40) * l);
        this.grad(S.pt(a, ...R[i][1]), S.pt(b, ...Q[i][1]), S.pt(b, ...Q[j][1]), S.pt(a, ...R[j][1]), C(a, la, i), C(b, lb, i), C(b, lb, j), C(a, la, j));
      }
      // 등 두 줄 · 케이블 트레이
      for (const sd of [-1, 1]) {
        const at = (g, t, off) => [g.c + sd * (g.A - off) * Math.cos(t), g.zc + (g.B - off) * Math.sin(t)];
        const strip = (sa, ga2, sb, gb2, t0, t1, off, c) => S.quad(S.pt(sa, ...at(ga2, t0, off)), S.pt(sb, ...at(gb2, t0, off)), S.pt(sb, ...at(gb2, t1, off)), S.pt(sa, ...at(ga2, t1, off)), c);
        if (dist < 400) { strip(a, ga, b, gb, 1.02, 1.085, 0.34, '#4a4945'); strip(a, ga, b, gb, 0.915, 0.925, 0.30, '#5d5b56'); }
        // 멀리서는 한 줄로 이어져 보인다. 등이 하나씩 떨어진 구역은 fixtures 가 놓는다
        const zn = this.into(st, bi, (a.sRoad + b.sRoad) / 2) / this.ZONE;
        if (!near && (zn < 2 || dist > 700)) strip(a, ga, b, gb, zn < 1 ? 0.945 : 0.955, zn < 1 ? 0.995 : 0.985, 0.34, zn < 1 ? '#ffffff' : zn < 2 ? '#fffef8' : '#cfccc0');
      }
    }
    Render.grain = grain;
  },
  /** 방호벽이 서는 가로 자리(굴 가운데에서) — 길어깨 끝 */
  edgeX(q, bi, inner, g) { return Math.abs((bi === 0 ? (inner ? q.aIn - 0.35 : q.aSh) : (inner ? q.bIn + 0.35 : q.bSh)) - g.c); },
  /** 비상구 — 벽을 마주 보고 왼쪽 끝 x0 · 오른쪽 끝 x1, 반원이 시작하는 높이, 문이 벽 밑동에서 들어간 깊이. 꼭대기는 3.75 m */
  DOOR: { x0: -0.5, x1: 2.7, z: 2.15, dep: 1.35 },
  /** 굴 입구의 아치 — x 자리마다의 높이 */
  archZ(x) { const o = this.DOOR, R = (o.x1 - o.x0) / 2, d = x - (o.x0 + o.x1) / 2; return o.z + Math.sqrt(Math.max(0, R * R - d * d)); },
  /** 가까운 도막에서 벽을 뚫어 두는 구간들 (안쪽 벽) — 도막을 여기서 자른다(hwstatic.js road1) */
  holeAt(st, bi, s) { return this.plan(st).exits.find((e) => { const g = this.gap(e, bi); return s > g[0] && s < g[1]; }); },
  /** 비상구 문 앞에서 방호벽이 끊기는 구간 [s0, s1] — 벽을 뚫은 폭과 같다 */
  gap(s, bi) { const al = bi === 0 ? 1 : -1, a = s + al * this.DOOR.x0, b = s + al * this.DOOR.x1; return [Math.min(a, b), Math.max(a, b)]; },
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
      if (g0 > a.sRoad) run(p, q0);
      if (g0 >= a.sRoad - 1e-6) this.cap(P, q0, '#a09e96');
      if (g1 <= b.sRoad + 1e-6) this.cap(P, q1, '#a09e96');
      // 디딤턱 — 모서리만 노랗다. ★ 방호벽 앞면과 같은 기울기로 눕힌다(곧게 세우면 끝에 틈이 벌어져 바깥이 비친다)
      const k = (z) => 0.1 * (z + 0.1) / (W + 0.1), H = this.KERB, F = (z0, z1, c) => S.quad(P(q0, k(z0), z0), P(q1, k(z0), z0), P(q1, k(z1), z1), P(q0, k(z1), z1), c);
      F(-0.1, 0.32, shade('#a9a79f', lm)); F(0.32, H, '#e0b43a');
      S.quad(P(q0, k(H), H), P(q1, k(H), H), P(q1, 0.3, this.KERB), P(q0, 0.3, this.KERB), shade('#bcbab2', lm));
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

  /* ---------- 등 ----------
     등 하나 = 하얀 발광면 + 번짐 + 천장 · 벽 · 노면에 떨어진 빛. 빛은 더하기로 칠한다(render.js pool · glow) */
  leds(st, K, bi, a, b, D) {
    const S = Scene, near = D < 200, LW = K.lamp[2], far = D > 700, V = Render.rec, W = '#fff9ea'; let last = -1e9;
    for (const [s, w, z] of this.lamps(st, K, bi)) {
      const m = s + w / 2; if (m < a || m >= b) continue;
      if (far ? Math.abs(m - last) < 48 : !near && z < 2 && Math.abs(m - last) < 9) continue; last = m;      // 멀리서는 성기게
      const q = S.section(m), g = S.boreGeom(...S.bores(q)[bi]), at = (c, sd, t, off) => S.pt(c.q, c.g.c + sd * (c.g.A - off) * Math.cos(t), c.g.zc + (c.g.B - off) * Math.sin(t)), C = { q, g };
      const ends = (l) => [m - l, m + l].map((v) => { const e = S.section(v); return { q: e, g: S.boreGeom(...S.bores(e)[bi]) }; });
      const E = !far && (near || z === 2) ? ends(w / 2) : null, spot = near && (z === 2 ? ends(4.4) : Math.round(this.into(st, bi, m) / (z ? 3.2 : 2.5)) % 2 ? null : ends(z ? 5.4 : 6));      // 촘촘한 구역은 넓게 겹쳐 고르게
      for (const sd of [-1, 1]) {
        const strip = (Q, t0, t1, off, c) => S.quad(at(Q[0], sd, t0, off), at(Q[1], sd, t0, off), at(Q[1], sd, t1, off), at(Q[0], sd, t1, off), c);
        if (E) { const lw = z === 2 ? LW : 0.020; if (near) strip(E, 0.97 - lw - 0.010, 0.97 + lw + 0.010, 0.36, '#57554f'); Render.layer = 1; strip(E, 0.97 - lw, 0.97 + lw, 0.38, '#ffffff'); Render.layer = 0; }
        const p = at(C, sd, 0.97, 0.46);
        V.lamps.push(z === 2 ? [p[0], p[1], p[2], 520, 1.8, 60, W, 0.62] : [p[0], p[1], p[2], z ? 600 : 760, 1.8, 74, W, z ? 0.5 : 0.42]);
        if (!spot) continue;
        const u = (e, x, h) => S.pt(e.q, e.g.c + sd * x, h), F = (e) => e.g.A * 0.52, [e0, e1] = spot, k = z === 2 ? 0.55 : z ? 0.5 : 0.4;
        V.pools.push([at(e0, sd, 0.40, 0.12), at(e1, sd, 0.40, 0.12), at(e1, sd, 1.50, 0.12), at(e0, sd, 1.50, 0.12), W, 0.34 * k, z]);      // 천장
        V.pools.push([u(e0, F(e0) - 4.2, 0.03), u(e1, F(e1) - 4.2, 0.03), u(e1, F(e1) + 4.2, 0.03), u(e0, F(e0) + 4.2, 0.03), W, 0.24 * k, z]);      // 노면
      }
    }
  },

  /* ---------- 도막마다 한 번 놓는 것 ---------- */
  fixtures(rd, s0, s1, D) {
    for (const st of rd.structs) {
      if (st.type !== 'tunnel' || st.s1 < s0 || st.s0 > s1) continue;
      const F = this.plan(st), K = this.look(rd, st), S = Scene, has = (s) => s >= s0 && s < s1, a = Math.max(s0, st.s0), b = Math.min(s1, st.s1);
      const bore = (s) => { const q = S.section(s); return S.bores(q).map((B) => { const g = S.boreGeom(...B); return { q, g, p: this.prof(g) }; }); };
      for (let bi = 0; bi < 2; bi++) this.leds(st, K, bi, a, b, D);
      if (D > 700) continue;
      for (const v of K.art) if (v.s > s0 - 40 && v.s < s1 + 40) v.kinds.forEach((kind, bi) => this.show(K, kind, v.s, s0, s1, bi));
      // 공동구 앞마구리 — 갱구에서 속이 빈 것처럼 보이지 않게
      for (const e of [st.s0, st.s1]) if (has(e) || e === s1) this.kerbEnd(S.section(e));
      for (const s of F.fans) if (has(s) && !K.art.some((v) => Math.abs(v.s - s) < 38)) for (const o of bore(s)) this.fans(o, s, D);
      F.exits.forEach((s, i) => { if (has(s)) for (let bi = 0; bi < 2; bi++) this.exit(s, bi, D, K, st, i + 1); });
      if (D > 200) continue;
      for (const q of F.signs) if (has(q.s)) for (let bi = 0; bi < 2; bi++) this.guide(q, bi);
      for (const q of F.hyd) if (has(q.s)) for (let bi = 0; bi < 2; bi++) this.hydrant(q, bi, K);
      for (let k = Math.ceil(a / 10); k * 10 < b; k++) this.markers(k * 10, st);
      for (let k = Math.ceil((a + 0.5) / 12); k * 12 < b; k++) this.joint(k * 12, D < 60 ? 0.07 : 0.11, K, st);
      if (K.wall) for (let k = Math.floor(a / 6 + 1e-6); k * 6 < b - 1e-6; k++) for (let bi = 0; bi < 2; bi++) { if (!K.art.some((v) => TunArt.isLight(v.kinds[bi]) && k * 6 < v.s + 24 && k * 6 + 6 > v.s - 24) && !K.art.some((v) => Math.abs(k * 6 + 3 - v.s) < 6)) this.tiles(k * 6, Math.max(a, k * 6) - k * 6, Math.min(b, k * 6 + 6) - k * 6, this.wallKind(K, bi, k * 6 + 3), st, bi); }
      else if (D < 60) for (let k = Math.ceil(a / 3); k * 3 < b; k++) this.seam(k * 3, st);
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
  joint(s, w, K, st) {
    const S = Scene; Render.layer = 1;
    const A = S.section(s), B = S.section(s + w);
    for (let bi = 0; bi < 2; bi++) {
      if (this.bare(K, bi, s)) continue;      // 이음까지 그려진 콘크리트 그림이 있다
      const ga = S.boreGeom(...S.bores(A)[bi]), gb = S.boreGeom(...S.bores(B)[bi]), R = this.prof(ga), Q = this.prof(gb);
      const skip = this.holeAt(st, bi, s) != null ? (bi ? this.NA - 1 : 0) : -1;
      for (let i = 0; i < this.NA; i++) if (i !== skip) S.quad(S.pt(A, ...R.arch[i][1]), S.pt(B, ...Q.arch[i][1]), S.pt(B, ...Q.arch[i + 1][1]), S.pt(A, ...R.arch[i + 1][1]), shade(K.arch, 0.74 * this.archTone(K, (R.arch[i][0] + R.arch[i + 1][0]) / 2)));
    }
    Render.layer = 0;
  },
  seam(s, st) {
    const S = Scene; Render.layer = 1;
    for (let bi = 0; bi < 2; bi++) for (const side of [-1, 1]) {
      if (side < 0 && this.holeAt(st, bi, s) != null) continue;
      const W = this.onWall(s, bi, side), z = [this.KERB, 1.3, 2.2, 2.72];
      for (let i = 0; i < 3; i++) S.quad(W.w(0, z[i], 0), W.w(0.035, z[i], 0), W.w(0.035, z[i + 1], 0), W.w(0, z[i + 1], 0), '#aaa89f');
    }
    Render.layer = 0;
  },
  /** 공동구 옆면의 시선유도표지 — 안쪽 노랑 · 바깥 흰색 */
  markers(s, st) {
    const S = Scene, a = S.section(s), b = S.section(s + 0.35); Render.layer = 1;
    for (const [u, v, c, d, bi] of [[a.aIn - 0.35, b.aIn - 0.35, '#f2b632', -1, 0], [a.aSh, b.aSh, '#f4f3ea', 1], [a.bIn + 0.35, b.bIn + 0.35, '#f2b632', 1, 1], [a.bSh, b.bSh, '#f4f3ea', -1]])
      if (bi == null || this.holeAt(st, bi, s) == null && this.holeAt(st, bi, s + 0.35) == null)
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
  /** 비상구(피난연결통로) — 벽에 뚫린 굴 모양 입구 안쪽의 철문, 옆에 번호판. 앞뒤로 화살 그림 · 난간, 위에 매단 유도등.
      no: 굴 안에서 몇 번째인가 (두 굴을 잇는 통로라 양쪽이 같은 번호) */
  exit(s, bi, D, K, st, no) {
    const S = Scene, W = this.onWall(s, bi, -1), O = this.DOOR, H0 = this.KERB, near = D < 200, n = D < 60 ? 14 : 8, R0 = (O.x1 - O.x0) / 2, xc = (O.x0 + O.x1) / 2;
    // 아치를 따라가는 x 자리 — 끝으로 갈수록 촘촘해야 둥글다
    const X = []; for (let i = 0; i <= n; i++) X.push(xc - R0 * Math.cos(Math.PI * i / n));
    const at = near ? (x, z) => W.f(x, z, -O.dep) : (x, z) => W.w(x, z, 0.1);
    for (let i = 0; i < n; i++) {
      const u = [X[i], X[i + 1]], h = u.map((x) => this.archZ(x)), U = u.map((x) => (x - O.x0) / (O.x1 - O.x0)), V = (z) => 1 - (z - H0) / (O.z + R0 - H0);
      Render.texQuad('tunWdoor', () => this.texDoor(), [at(u[0], H0), at(u[1], H0), at(u[1], h[1]), at(u[0], h[0])], 1, [[U[0], 1], [U[1], 1], [U[1], V(h[1])], [U[0], V(h[0])]]);
    }
    if (near) this.mouth(s, bi, K, st, W, X);
    // 번호판
    const b0 = -2.85, b1 = -0.78, c0 = 1.12, c1 = 3.4, B = (o) => [W.w(b0, c0, o), W.w(b1, c0, o), W.w(b1, c1, o), W.w(b0, c1, o)], F = B(0.16), G = B(0);
    Render.texQuad('tunExit' + no, () => this.texExit(no), F, 1);
    if (near) for (let i = 0; i < 4; i++) S.quad(F[i], F[(i + 1) % 4], G[(i + 1) % 4], G[i], '#6d7371');
    for (const e of [-1, 1]) for (let i = 0; i < (D > 400 ? 3 : 4); i++) this.chevron(W, e * (6.2 + i * 7.6), -e, D);
    this.hung(s, bi, D, no);
    if (D > 200) return;
    // 간접조명 — 방호벽 뒤에 숨긴 등이 화살 사이의 벽을 아래에서 비춘다
    for (const e of [-1, 1]) for (let i = 0; i < 4; i++) { const x = e * (2.6 + i * 7.6) + (e < 0 ? -1.6 : 1.4); Render.rec.pools.push([W.w(x - 3.4, -0.9, 0.17), W.w(x + 3.4, -0.9, 0.17), W.w(x + 3.4, 4.2, 0.17), W.w(x - 3.4, 4.2, 0.17), '#fff1d6', 0.30, 2]); }
    // 문 양쪽 끝의 불 켜진 표지 기둥 — 양쪽 차가 다 본다
    const g = this.gap(s, bi), q = g.map((v) => S.section(v)), P = (n, x, z) => { const G = S.boreGeom(...S.bores(q[n])[bi]); return S.pt(q[n], G.c + W.sd * (this.edgeX(q[n], bi, true, G) + x), z); };
    for (const n of [0, 1]) for (const e of [0, 1]) { const l = e ? 0.02 : 0.42, m = e ? 0.42 : 0.02, x = W.sd < 0 ? [m, l] : [l, m]; Render.texQuad('tunPost', () => this.texPost(), [P(n, x[0], this.WALL), P(n, x[1], this.WALL), P(n, x[1], 2.2), P(n, x[0], 2.2)], 1); }
    // 방호벽 위 난간
    const R = (v, z) => { const c = S.section(v), G = S.boreGeom(...S.bores(c)[bi]); return S.pt(c, G.c + W.sd * (this.edgeX(c, bi, true, G) + 0.2), z); }, H = this.WALL;
    for (const e of [-1, 1]) for (let i = 0; i < 6; i++) {
      const v0 = (e === -W.along ? s - W.along * 3 : e < 0 ? g[0] - 0.3 : g[1] + 0.3) + e * i * 3.6, v1 = v0 + e * 3.6;
      for (const z of [H + 0.36, H + 0.72]) S.quad(R(v0, z), R(v1, z), R(v1, z + 0.05), R(v0, z + 0.05), '#c3c7c8');
      for (const v of [v0, (v0 + v1) / 2]) S.quad(R(v, H), R(v + 0.06, H), R(v + 0.06, H + 0.74), R(v, H + 0.74), '#a9aeb0');
    }
  },
  /** 굴 모양 입구의 둘레 — 뚫어 둔 벽에서 아치 위를 메우고, 안벽 · 바닥 · 테두리를 두른다 */
  mouth(s, bi, K, st, W, X) {
    const S = Scene, O = this.DOOR, H0 = this.KERB, n = X.length - 1, g = this.gap(s, bi), pal = S.pal, T = (c, k) => Render.color(shade(c, k));
    const E = [O.x0, O.x1].map((x) => { const v = s + W.along * x, c = S.section(v), p = this.prof(S.boreGeom(...S.bores(c)[bi])); return { v, p, l: this.light(st, v, pal) }; });
    const zt = E[0].p.wx[4][1], Z = [H0, 1.3, 2.2, this.PANEL, zt], N = bi ? [this.NA, this.NA - 1] : [0, 1];
    // 벽 색 — 옆 도막과 같은 규칙(lining)으로 셈해 이음매가 없게
    const tone = E.map((e) => N.map((k) => this.archTone(K, e.p.arch[k][0], e.v, k + bi * 40)));
    const col = (x, r, z) => {
      const f = (x - O.x0) / (O.x1 - O.x0), l = lerp(E[0].l, E[1].l, f), k = (z - Z[r]) / (Z[r + 1] - Z[r]);
      if (r === 3) return T(K.arch, l * lerp(lerp(tone[0][0], tone[1][0], f), lerp(tone[0][1], tone[1][1], f), k));
      const a = T(K.panel[r], l), b = T(K.panel[r + 1], l); return a.map((v, i) => v + (b[i] - v) * k);
    };
    // 6 m 타일 그림의 경계에서도 자른다
    const cut = X.slice(); for (let k = Math.ceil(g[0] / 6); k * 6 < g[1]; k++) cut.push((k * 6 - s) * W.along); cut.sort((a, b) => a - b);
    const over = (z0, z1, fn) => { for (let i = 0; i + 1 < cut.length; i++) { const x0 = cut[i], x1 = cut[i + 1]; if (x1 - x0 < 1e-4) continue; const a = clamp(this.archZ(x0), z0, z1), b = clamp(this.archZ(x1), z0, z1); if (a < z1 - 1e-4 || b < z1 - 1e-4) fn(x0, x1, a, b, z1); } };
    for (let r = 1; r < 4; r++) over(Z[r], Z[r + 1], (x0, x1, a, b, z) => this.grad(W.w(x0, a, 0), W.w(x1, b, 0), W.w(x1, z, 0), W.w(x0, z, 0), col(x0, r, a), col(x1, r, b), col(x1, r, z), col(x0, r, z)));
    Render.layer = 1; for (const [z0, z1, c] of this.bands(K, bi, s)) over(z0, z1, (x0, x1, a, b, z) => S.quad(W.w(x0, a, 0), W.w(x1, b, 0), W.w(x1, z, 0), W.w(x0, z, 0), shade(c, E[0].l))); Render.layer = 0;
    const kind = this.wallKind(K, bi, s), per = TunWall.per(kind); if (kind) { const q = TunWall.zone(kind); for (const i of [0, 1]) over(q[i], q[i + 1], (x0, x1, a, b, z) => {
      const m = Math.floor((s + W.along * (x0 + x1) / 2) / per) * per, U = (x) => { const u = (s + W.along * x - m) / per; return W.along > 0 ? 1 - u : u; }, V = (h) => (1 - (h - q[i]) / (q[i + 1] - q[i])) / 2 + (i ? 0 : 0.5);
      Render.texQuad('tunW' + kind, () => this.texTiles(kind), [W.w(x0, a, 0.015), W.w(x1, b, 0.015), W.w(x1, z, 0.015), W.w(x0, z, 0.015)], 1, [[U(x0), V(a)], [U(x1), V(b)], [U(x1), V(z)], [U(x0), V(z)]]);
    }); }
    // 안벽 — 바닥에서 아치를 넘어 반대쪽 바닥까지. 안으로 갈수록 어둡다. 테두리는 벽에서 12 cm 나온다
    // ★ 안벽은 벽을 뚫은 자리보다 5 cm 안쪽이다. 딱 맞추면 앞으로 당겨 그리는 타일 끝이 안벽에 점점이 비친다
    const xc = (O.x0 + O.x1) / 2, w = 0.2, sh = 1 - 0.05 / (O.x1 - xc), nr = (x, z) => [xc + (x - xc) * sh, O.z + (z - O.z) * sh], ring = [[nr(O.x0, 0)[0], H0], ...X.map((x) => nr(x, this.archZ(x))), [nr(O.x1, 0)[0], H0]];
    const out = ring.map(([x, z]) => { if (z <= O.z + 1e-6) return [x + Math.sign(x - xc) * w, z]; const d = Math.hypot(x - xc, z - O.z); return [x + (x - xc) / d * w, z + (z - O.z) / d * w]; });
    const lit = ([x, z]) => z <= O.z + 1e-6 ? 0.86 : 0.86 - 0.2 * (z - O.z) / (O.x1 - xc);
    for (let i = 0; i + 1 < ring.length; i++) {
      const a = ring[i], b = ring[i + 1], c = out[i], d = out[i + 1], ka = T('#c6c4bc', lit(a)), kb = T('#c6c4bc', lit(b)), da = T('#c6c4bc', lit(a) * 0.68), db = T('#c6c4bc', lit(b) * 0.68);
      this.grad(W.w(a[0], a[1], 0.12), W.w(b[0], b[1], 0.12), W.f(b[0], b[1], -O.dep), W.f(a[0], a[1], -O.dep), ka, kb, db, da);
      S.quad(W.w(a[0], a[1], 0.12), W.w(b[0], b[1], 0.12), W.w(d[0], d[1], 0.12), W.w(c[0], c[1], 0.12), '#c9c7bf');
      S.quad(W.w(c[0], c[1], 0.12), W.w(d[0], d[1], 0.12), W.w(d[0], d[1], 0), W.w(c[0], c[1], 0), '#8f8d85');
    }
    // 바닥 — 방호벽이 끊긴 자리부터 문 앞까지 한 판
    const e = (x) => { const c = S.section(s + W.along * x), G = S.boreGeom(...S.bores(c)[bi]); return S.pt(c, G.c + W.sd * (this.edgeX(c, bi, true, G) + 0.2), H0 + 0.004); };
    this.grad(e(O.x0), e(O.x1), W.f(O.x1, H0 + 0.004, -O.dep), W.f(O.x0, H0 + 0.004, -O.dep), T('#bcbab2', 1), T('#bcbab2', 1), T('#bcbab2', 0.72), T('#bcbab2', 0.72));
    // 천장 등 두 줄
    for (const x of [xc - 0.42, xc + 0.18]) { const z = this.archZ(x) - 0.06; S.quad(W.f(x, z, -0.25), W.f(x + 0.24, z, -0.25), W.f(x + 0.24, z, -1.0), W.f(x, z, -1.0), '#ffffff'); }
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
  hung(s, bi, D, no) {
    const S = Scene, W = this.onWall(s, bi, -1), z0 = 4.78, z1 = 5.42, t = 0.1, w = 2.56, sd = W.sd;
    const q = [S.section(s - t), S.section(s + t)], g = q.map((c) => S.boreGeom(...S.bores(c)[bi])), G = g[0];
    const x1 = G.A * Math.sqrt(1 - ((z1 - G.zc) / G.B) ** 2) - 0.25, x0 = x1 - w, P = (n, x, z) => S.pt(q[n], g[n].c + sd * x, z);
    // n: 이 면이 향하는 쪽(0 뒤 · 1 앞). 그 면을 보는 차에게 벽이 왼쪽인가
    for (const n of [0, 1]) { const left = (n === 0) === (sd < 0), l = left ? x1 : x0, r = left ? x0 : x1; Render.texQuad('tunHung' + (left ? 'L' : 'R') + no, () => this.texHung(left, no), [P(n, l, z0), P(n, r, z0), P(n, r, z1), P(n, l, z1)], 1); }
    for (const z of [z0, z1]) S.quad(P(0, x0, z), P(1, x0, z), P(1, x1, z), P(0, x1, z), '#5f6567');
    for (const x of [x0, x1]) S.quad(P(0, x, z0), P(1, x, z0), P(1, x, z1), P(0, x, z1), '#5f6567');
    if (D < 400) for (const x of [x0 + 0.35, x1 - 0.35]) { const zt = G.zc + G.B * Math.sqrt(1 - (x / G.A) ** 2); S.quad(P(0, x - 0.03, z1), P(0, x + 0.03, z1), P(0, x + 0.03, zt), P(0, x - 0.03, zt), '#6b6e70'); }
  },
  /** 벽 그림 6 m 어치 — 방호벽 위로 보이는 데만 */
  tiles(s, p, q, kind, st, bi) {
    const z = TunWall.zone(kind), per = TunWall.per(kind), ph = ((s % per) + per) % per;
    for (const side of [-1, 1]) {
      const W = this.onWall(s, bi, side), f = W.along > 0, part = [[p, q]];
      if (side < 0) for (const e of this.plan(st).exits) { const g = this.gap(e, bi).map((v) => v - s); for (let i = part.length - 1; i >= 0; i--) { const [m, n] = part[i]; if (g[0] < n && g[1] > m) part.splice(i, 1, ...[[m, g[0]], [g[1], n]].filter((v) => v[1] - v[0] > 1e-3)); } }
      for (const [m, n] of part) {
        const a = f ? m : -n, b = f ? n : -m, T = (x) => { const u = (ph + W.along * x) / per; return (W.along > 0) === (side > 0) ? u : 1 - u; }, u = T(a), v = T(b);      // 새 · 물고기가 양쪽 벽에서 모두 차와 같은 쪽으로 간다
        for (const i of [0, 1]) Render.texQuad('tunW' + kind, () => this.texTiles(kind), [W.w(a, z[i], 0.015), W.w(b, z[i], 0.015), W.w(b, z[i + 1], 0.015), W.w(a, z[i + 1], 0.015)], 1, [[u, 1 - i / 2], [v, 1 - i / 2], [v, 0.5 - i / 2], [u, 0.5 - i / 2]]);
      }
    }
  },
  /** 졸음 깨우기 — 벽을 물들이는 빛 또는 천장 그림 (tunart.js). m: 가운데 자리 */
  show(K, kind, m, s0, s1, bi) {
    const S = Scene, RB = ['#ff3a2e', '#ff8a1f', '#ffd92e', '#33c95a', '#2f7bff', '#8a3dff'], sky = !TunArt.isLight(kind), st = sky ? 8 : 2, n = sky ? 8 : 24, NA = this.NA;
    const cut = (s) => { const c = S.section(s), g = S.boreGeom(...S.bores(c)[bi]), p = this.prof(g); return { c, g, L: [...p.wall.slice(1).map(([x, z]) => [-x, z]), ...p.arch.slice(1, -1).map((q) => [q[1][0] - g.c, q[1][1]]), ...p.wall.slice(1).reverse()], t: p.arch }; };
    for (let k = 0; k < n; k++) {
      const s = m + (k - n / 2) * st; if (s < s0 || s >= s1) continue;
      const a = cut(s), b = cut(s + st);
      if (sky) {
        const o = (q, i) => { const v = q.t[i][1], e = 0.12, x = v[0] - q.g.c, z = v[1] - q.g.zc, h = Math.hypot(x, z); return S.pt(q.c, v[0] - x / h * e, v[1] - z / h * e); };
        // 그림의 위쪽이 달려오는 차 쪽이다 — 반대로 달리는 굴에서는 돌려 붙인다
        const U = (i, v) => { const u = (i - 1) / (NA - 2); return bi ? [1 - u, 1 - v] : [u, v]; }, X = Render.rec.tex;
        // 그림은 뒤에서 비추는 판이라 환하다. 가장자리만 둘레의 어둠에 녹인다
        const l = (i, v) => i <= 1 || i >= NA - 1 || v <= 0 || v >= 1 ? 0 : 1.06;
        for (let i = 1; i < NA - 1; i++) {
          const v0 = k / n, v1 = (k + 1) / n; Render.texQuad('tunWart_' + kind, () => TunArt.pic(kind), [o(a, i + 1), o(a, i), o(b, i), o(b, i + 1)], 1, [U(i + 1, v0), U(i, v0), U(i, v1), U(i + 1, v1)]);
          X[X.length - 1].lit = [l(i + 1, v0), l(i, v0), l(i, v1), l(i + 1, v1)];
        }
        continue;
      }
      const last = a.L.length - 1, half = last / 2, e0 = k % 2 ? 1 : 0.12, e1 = k % 2 ? 0.12 : 1;
      const C = (i, x, e) => {
        const h = Math.min(i, last - i) / half, up = i > 1 && i < last - 1, base = up ? shade(K.arch, K.lo + 0.12) : K.panel[2];
        const [c, w] = kind === 'rainbow' ? [RB[(k >> 1) % 6], e * (0.95 - 0.5 * h)] : TunArt.tint(kind, x / n, i / last); return Render.color(mixHex(base, c, w));
      };
      Render.layer = 1;
      for (let i = 0; i < last; i++) this.grad(S.pt(a.c, a.g.c + a.L[i][0], a.L[i][1]), S.pt(b.c, b.g.c + b.L[i][0], b.L[i][1]), S.pt(b.c, b.g.c + b.L[i + 1][0], b.L[i + 1][1]), S.pt(a.c, a.g.c + a.L[i + 1][0], a.L[i + 1][1]), C(i, k, e0), C(i, k + 1, e1), C(i + 1, k + 1, e1), C(i + 1, k, e0));
      Render.layer = 0;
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
  /** 비상구 그림표지 — 흰 문간(100 × 120)을 달려 나가는 사람. 몸은 바탕색이라 문 밖으로 나간 발끝이 바탕에 녹아든다. flip 이면 왼쪽으로 달린다 */
  man(g, x, y, k, col, bg, flip) {
    g.save(); g.translate(x, y); g.scale(k, k); if (!flip) { g.translate(100, 0); g.scale(-1, 1); }
    g.fillStyle = col; g.fillRect(0, 0, 100, 120); this.body(g, bg);
    g.restore();
  },
  body(g, c) {
    g.save(); g.beginPath(); g.rect(-2, 0, 104, 121); g.clip(); g.fillStyle = g.strokeStyle = c; g.lineJoin = 'round'; g.lineCap = 'butt';
    g.beginPath(); g.ellipse(34, 16, 12.5, 11, 0, 0, TAU); g.fill();
    const F = (...q) => { g.beginPath(); for (let i = 0; i < q.length; i += 2) g.lineTo(q[i], q[i + 1]); g.closePath(); g.fill(); };
    F(27, 29, 60, 29, 66, 32, 91, 52, 87, 59, 80, 58, 57, 43, 60, 66, 73, 88, 103, 88, 103, 98, 66, 98, 51, 76, 24, 95, 8, 98, 9, 92, 32, 68, 34, 43, 19, 54, 0, 53, 0, 47, 15, 46);      // 몸 · 두 팔 · 뒤로 뻗은 다리 · 앞 넓적다리
    F(12, 101, 25, 99, 42, 121, 27, 121);      // 앞 정강이 — 무릎에서 한 번 끊긴다
    g.restore();
  },
  txt(g, s, x, y, px, col, al, wt) { g.fillStyle = col; g.textBaseline = 'alphabetic'; HwyFx.text(g, s, x, y, px, wt || 800, al || 'center'); },
  /** 비상구 번호판 — 왼쪽에 그림표지 · 비상구 EXIT, 오른쪽에 큰 번호 */
  texExit(no) {
    const { cv, g } = this.cv(512, 512, 207, 228, '#0c8a4e');
    g.strokeStyle = '#eef6f0'; g.lineWidth = 3; g.strokeRect(5, 5, 197, 218);
    this.man(g, 17, 16, 1.0, '#f6faf6', '#0c8a4e', false);
    this.txt(g, '비상구', 67, 176, 36, '#f6faf6'); this.txt(g, 'EXIT', 67, 209, 28, '#f6faf6');
    g.fillStyle = '#f6faf6'; g.fillRect(126, 16, 66, 196); this.num(g, no, 159, 114, 56, 118, '#0c8a4e');
    return cv;
  },
  /** 번호 — 폭 w · 높이 h 에 꽉 차게. 두 자리는 글자를 옆으로 눌러 높이를 지킨다 */
  num(g, no, x, y, w, h, col) {
    const s = String(no); g.save(); g.fillStyle = col; g.font = `800 100px ${SIGN.font}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    const k = h / 72; g.translate(x, y + h / 2); g.scale(Math.min(k, w / g.measureText(s).width), k); g.fillText(s, 0, 0); g.restore();
  },
  /** 철문 — 세로로 이어 붙인 강판, 가운데 두 짝이 열린다. 아치 위쪽은 붙박이 */
  texDoor() {
    const { cv, g } = this.cv(512, 512, 320, 335, '#777b7c'), L = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
    [0, 52, 104, 160, 216, 268, 320].forEach((x, i, a) => { if (!i) return; const p = a[i - 1], q = g.createLinearGradient(p, 0, x, 0), d = [0.9, 0.97, 1.06, 1.04, 0.96, 0.88][i - 1]; q.addColorStop(0, shade('#707576', d)); q.addColorStop(0.35, shade('#8d9293', d)); q.addColorStop(1, shade('#6b7071', d)); g.fillStyle = q; g.fillRect(p, 0, x - p, 335); });
    for (let i = 0; i < 260; i++) { const y = ihash(i * 13 + 5) * 335; g.fillStyle = i % 2 ? 'rgba(255,255,255,.035)' : 'rgba(0,0,0,.04)'; g.fillRect(ihash(i * 7) * 260 - 20, y, 60 + ihash(i * 31) * 120, 1); }      // 솔질 자국
    const q = g.createLinearGradient(0, 0, 0, 335); q.addColorStop(0, 'rgba(255,255,255,.20)'); q.addColorStop(0.3, 'rgba(255,255,255,.04)'); q.addColorStop(1, 'rgba(0,0,0,.28)'); g.fillStyle = q; g.fillRect(0, 0, 320, 335);
    for (const x of [52, 104, 160, 216, 268]) { L(x - 1.2, 92, 2.4, 243, x === 160 ? '#1f2223' : '#3b3f40'); L(x + 1.2, 92, 1, 243, 'rgba(255,255,255,.22)'); }
    L(0, 88, 320, 5, '#2f3334'); L(0, 93, 320, 1.5, 'rgba(255,255,255,.25)');
    for (const x of [30, 82, 134, 186, 238, 290]) for (const y of [106, 318]) { g.fillStyle = '#4b5051'; g.beginPath(); g.arc(x, y, 1.6, 0, TAU); g.fill(); }
    for (const x of [112, 172]) { L(x, 226, 36, 5, '#cfd3d3'); L(x, 231, 36, 1.5, '#3b3f40'); L(x + 3, 178, 30, 28, '#f3f4f1'); this.txt(g, '방화문', x + 18, 191, 9.5, '#c2281d'); this.txt(g, '닫아 두세요', x + 18, 201, 6, '#c2281d'); }
    return cv;
  },
  /** 화살 속 그림 — 흰 문간을 달려 나가는 초록 사람 */
  texChev(dir) {
    const { cv, g } = this.cv(256, 256, 100, 122, '#12804f');
    if (dir > 0) { g.translate(100, 0); g.scale(-1, 1); }
    g.translate(8, 5); g.scale(0.84, 0.94); g.fillStyle = '#f4f7f2'; g.fillRect(0, 0, 100, 120); this.body(g, '#12804f');
    return cv;
  },
  /** 매단 유도등 — 화살표 · 그림표지 · 비상구 EXIT · 번호 */
  texHung(left, no) {
    const { cv, g } = this.cv(1024, 256, 256, 64, '#0a8a4f'), W = '#ffffff', X = (x, w) => left ? x : 256 - x - w;      // 화살표가 벽 쪽 끝에 온다
    g.strokeStyle = W; g.lineWidth = 2; g.strokeRect(3, 3, 250, 58);
    const ax = left ? 32 : 224, d = left ? -1 : 1;
    g.fillStyle = W; g.beginPath(); for (const [x, y] of [[23, 32], [3, 14], [3, 25], [-21, 25], [-21, 39], [3, 39], [3, 50]]) g.lineTo(ax + d * x, y); g.closePath(); g.fill();
    this.man(g, X(62, 40), 8, 0.4, W, '#0a8a4f', left);
    const tx = X(108, 82) + 41; this.txt(g, '비상구', tx, 33, 28, W); this.txt(g, 'EXIT', tx, 54, 19, W);
    g.fillStyle = W; g.fillRect(X(196, 52), 8, 52, 48); this.num(g, no, X(196, 52) + 26, 32, 42, 34, '#0a8a4f');
    return cv;
  },
  texPost() {
    const { cv, g } = this.cv(128, 512, 42, 134, '#14a062');
    g.strokeStyle = '#eafff2'; g.lineWidth = 2; g.strokeRect(2.5, 2.5, 37, 129); this.man(g, 6, 7, 0.30, '#ffffff', '#14a062');
    ['비', '상', '구'].forEach((c, i) => this.txt(g, c, 21, 68 + i * 27, 24, '#ffffff'));
    return cv;
  },
  /** 벽 타일 — 모자이크 타일에 초록 산줄기. 나머지는 tunwall.js */
  texTiles(kind) {
    if (kind !== 'hill') return TunWall.pic(kind);
    const N = 60, M = 20, { cv, g } = this.cv(1024, 512, N, M, '#bfc2ba');
    const on = new Map();
    for (const [f, c] of [[(x) => 5 + 4.4 * Math.abs(((x / 15) % 1) * 2 - 1) + 1.6 * Math.sin(x / 60 * TAU), '#4f9b52'], [(x) => 10 + 3.6 * Math.abs(((x / 12 + 0.4) % 1) * 2 - 1) - Math.sin(x / 60 * TAU), '#86bd63']])
      for (let x = 0; x < N; x++) { const a = Math.round(f(x)), b = Math.round(f(x + 1)); for (let y = Math.min(a, b); y <= Math.max(a, b); y++) on.set(x + ':' + y, c); }
    for (let y = 0; y < M; y++) for (let x = -1; x < N; x++) {
      const h = ihash(((x + N) % N) * 57 + y * 131 + 3), c = on.get(x + ':' + y) || '#e3e5dd';
      g.fillStyle = shade(c, 0.94 + h * 0.08); g.fillRect(x + 0.05, y + 0.07, 0.9, 0.86);
    }
    return cv;
  },
  texGuide(L, R) {
    const { cv, g } = this.cv(512, 256, 150, 78, '#f5f7f2'), G = '#0a7d47';
    g.strokeStyle = G; g.lineWidth = 2.5; g.strokeRect(2.5, 2.5, 145, 73);
    this.man(g, 56, 6, 0.38, G, '#f5f7f2');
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
