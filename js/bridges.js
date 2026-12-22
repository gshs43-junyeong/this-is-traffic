/* =============================================================================
   bridges.js — 본선 교량의 형식 고르기와 그 뼈대(주탑 · 케이블 · 아치 · 트러스)

   다리마다 밑의 강 폭 · 골 깊이 · 길이를 재어 형식을 정한다.
     현수교  강이 200 m 넘게 넓고 다리가 420 m 넘을 때 — 큰 주탑 둘, 늘어진 주케이블, 행어
     사장교  강 100 m 이상이거나 45 m 넘게 깊은 골 — 주탑에서 부챗살로 뻗은 케이블
     아치교  깊은 골은 길 아래 상로 아치, 낮은 강은 길 위 하로 아치
     트러스  낮고 중간 폭의 강
     거더교  나머지 (40 m 마다 교각)
   ★ 주경간 안에는 교각을 두지 않는다(inMain) — render.js bridge() 가 묻는다.
   ★ 주탑 · 기둥도 HwyFx.clearAt 으로 밑의 길을 피한다. 못 피하면 거더교로 둔다.
   바닥판은 본선 띠(render.js)가 그리고, 여기 것은 hwstatic.js 가 다리마다 한 덩이로 굽는다.
   ========================================================================== */

const HwyBridge = {
  NAME: { susp: '현수교', stay: '사장교', deckarch: '상로 아치교', tied: '하로 아치교', truss: '트러스교', girder: '거더교' },
  /** 노선이 바뀔 때 한 번 — structs 의 교량마다 kind · main [s0, s1] · towers 를 단다 */
  plan(rd) {
    const hg = rd.hg; if (!hg || rd.brPlan === hg) return; rd.brPlan = hg;
    for (const st of rd.structs) {
      if (st.type !== 'bridge') continue;
      st.kind = 'girder'; st.main = null;
      const L = st.s1 - st.s0, dep = [], ds = 8; let H = 0, best = [0, 0], cur = -1;
      for (let s = st.s0; s <= st.s1; s += ds) {
        const i = rd.idxOf(s), g = hg.zr(rd.X[i], rd.Y[i]), h = rd.z[i] - Math.max(g, rd.waterZ); dep.push(h); H = Math.max(H, h);
        if (g < rd.waterZ) { if (cur < 0) cur = s; if (s - cur > best[1] - best[0]) best = [cur, s]; } else cur = -1;
      }
      const W = best[1] - best[0], rnd = ihash(Math.round(st.s0) * 31 + rd.seed * 7);
      // 주경간 가운데 — 강이 있으면 강 가운데, 없으면 가장 깊은 곳
      let mid = (best[0] + best[1]) / 2; if (W < 40) mid = st.s0 + dep.indexOf(H) * ds;
      const ramp = (a, b) => { for (let s = a; s <= b; s += 10) { const i = rd.idxOf(s); if (hg.rOut[0][i] > 0 || hg.rOut[1][i] > 0) return true; } return false; };
      const tries = [];
      if (L >= 420 && W >= 200) tries.push(['susp', clamp(W + 40, 240, L * 0.62), 0.26]);
      if (L >= 260 && (W >= 100 || H >= 45)) tries.push(['stay', clamp(Math.max(W + 30, 150), 150, Math.min(300, L * 0.58)), 0.40]);
      if (L >= 90 && H >= 24 && W < 70) tries.push(['deckarch', clamp(L * 0.62, 60, 170), 0]);
      if (L >= 90 && W >= 40) tries.push(rnd < 0.55 ? ['tied', clamp(W + 24, 80, Math.min(170, L - 24)), 0] : ['truss', clamp(W + 24, 80, Math.min(240, L - 24)), 0]);
      for (const [kind, span, side] of tries) {
        const m = span * side + 12;                       // 옆경간 — 끝까지 들어갈 자리
        if (L < span + 2 * m) continue;
        let ok = null;
        for (const k of [0, 8, -8, 16, -16, 24, -24, 36, -36, 50, -50]) {
          const c = clamp(mid + k, st.s0 + m + span / 2, st.s1 - m - span / 2), a = c - span / 2, b = c + span / 2;
          if (ramp(a - span * side, b + span * side)) continue;
          if ([a, b].every((s) => this.legs(rd, s).every(([u]) => { const p = this.at(rd, s, u, 0), i = rd.idxOf(s); return HwyFx.clearAt(p[0], p[1], 2.4, rd.z[i] - 3, 'main'); }))) { ok = [a, b]; break; }
        }
        if (!ok) continue;
        st.kind = kind; st.main = ok; st.side = span * side; st.H = H; st.tone = rnd;
        break;
      }
    }
  },
  /** 본선 국소 (s, u) → 세계, 노면 위 dz */
  at(rd, s, u, dz) { const g = rd.at(s), nx = Math.sin(g.hdg), ny = -Math.cos(g.hdg); return [g.x + nx * u, g.y + ny * u, g.z + rd.crossZ(g, u) + dz]; },
  /** 그 자리의 바깥 끝 · 안쪽 끝 (케이블 면이 서는 줄) */
  edge(rd, s) { const hg = rd.hg, i = rd.idxOf(s); return { R: hg.edge[0][i] + 1.1, L: hg.edge[1][i] + 1.1, m: hg.med[i] }; },
  /** 주탑 다리 자리 [u, 짝 번호] — 차도가 벌어진 곳은 상행 · 하행 다리마다 문형 하나씩 */
  legs(rd, s) { const e = this.edge(rd, s); return e.m > 4.2 ? [[-e.L, 0], [-(e.m - 1.5), 0], [e.m - 1.5, 1], [e.R, 1]] : [[-e.L, 0], [e.R, 0]]; },
  /** 케이블 · 리브가 지나는 줄들 — s 마다 u 를 주는 함수 */
  planes(rd, st) {
    const w = st.main.every((s) => this.edge(rd, s).m > 4.2), E = (s) => this.edge(rd, s), P = [(s) => -E(s).L, (s) => E(s).R];
    if (w) P.push((s) => -Math.max(0.6, E(s).m - 1.5), (s) => Math.max(0.6, E(s).m - 1.5)); return P;
  },
  inMain(st, s, pad) { return !!(st && st.main) && s > st.main[0] - (pad || 0) && s < st.main[1] + (pad || 0); },
  structAt(rd, s) { for (const st of rd.structs) if (st.type === 'bridge' && s >= st.s0 - 0.5 && s <= st.s1 + 0.5) return st; return null; },

  /* ---------- 그리기 ---------- */
  /** 막대 — 네모 기둥(가까이) 또는 엇갈린 두 판(멀리 · 가는 것) */
  rod(p, q, w, col, thin) {
    const dx = q[0] - p[0], dy = q[1] - p[1], dz = q[2] - p[2], l = Math.hypot(dx, dy, dz) || 1, h = Math.hypot(dx, dy);
    // 막대에 수직인 두 축
    const ax = h > 0.01 * l ? [-dy / h, dx / h, 0] : [1, 0, 0], bx = [(dy * ax[2] - dz * ax[1]) / l, (dz * ax[0] - dx * ax[2]) / l, (dx * ax[1] - dy * ax[0]) / l], r = w / 2;
    const pt = (o, a, b) => [o[0] + ax[0] * a * r + bx[0] * b * r, o[1] + ax[1] * a * r + bx[1] * b * r, o[2] + ax[2] * a * r + bx[2] * b * r];
    const amb = Scene.pal.amb, f = (n) => shade(col, Scene.lit(n[0], n[1], n[2]) * amb + (1 - amb) * 0.42);
    if (thin) { const c = f([0, 0, 0.6]); Scene.quad(pt(p, -1, 0), pt(q, -1, 0), pt(q, 1, 0), pt(p, 1, 0), c); Scene.quad(pt(p, 0, -1), pt(q, 0, -1), pt(q, 0, 1), pt(p, 0, 1), c); return; }
    for (const [a0, b0, a1, b1, n] of [[1, -1, 1, 1, ax], [-1, -1, -1, 1, ax.map((v) => -v)], [-1, 1, 1, 1, bx], [-1, -1, 1, -1, bx.map((v) => -v)]]) Scene.quad(pt(p, a0, b0), pt(q, a0, b0), pt(q, a1, b1), pt(p, a1, b1), f(n));
  },
  /** 위로 갈수록 가늘어지는 기둥 */
  leg(p, q, hdg, l0, w0, l1, w1, col) {
    const c = Math.cos(hdg), s = Math.sin(hdg), P = (o, a, b, l, w) => [o[0] + c * a * l / 2 - s * b * w / 2, o[1] + s * a * l / 2 + c * b * w / 2, o[2]];
    const amb = Scene.pal.amb, f = (n) => shade(col, Scene.lit(n[0], n[1], n[2]) * amb + (1 - amb) * 0.42), k = [[1, -1, 1, 1, [c, s, 0]], [-1, -1, -1, 1, [-c, -s, 0]], [-1, 1, 1, 1, [-s, c, 0]], [-1, -1, 1, -1, [s, -c, 0]]];
    for (const [a0, b0, a1, b1, n] of k) Scene.quad(P(p, a0, b0, l0, w0), P(p, a1, b1, l0, w0), P(q, a1, b1, l1, w1), P(q, a0, b0, l1, w1), f(n));
    Scene.quad(P(q, -1, -1, l1, w1), P(q, 1, -1, l1, w1), P(q, 1, 1, l1, w1), P(q, -1, 1, l1, w1), f([0, 0, 1]));
  },
  build(rd, st, D) {
    if (!st.main) return;
    this.tw = D < 100 ? 1 : D < 500 ? 2.4 : 5;              // 가는 줄의 굵기 배수 — 멀어도 화면에서 한 점은 되게 (안 그러면 끊긴 점선이 된다)
    this[st.kind](rd, st, D > 700);
  },
  foot(rd, p) { return Math.min(rd.hg.zr(p[0], p[1]), rd.waterZ) < rd.waterZ - 0.1 ? Math.max(rd.hg.zr(p[0], p[1]), rd.waterZ - 8) - 1 : rd.hg.zr(p[0], p[1]) - 1.5; },
  /** 문형 주탑 — 다리 둘과 가로보. top: 노면 위 높이, lean: 위에서 안쪽으로 모이는 비율 */
  tower(rd, s, top, col, lean) {
    const g = rd.at(s), L = this.legs(rd, s), tip = [];
    for (const k of new Set(L.map((q) => q[1]))) {
      const G = L.filter((q) => q[1] === k).map((q) => q[0]), c = (G[0] + G[1]) / 2, T = G.map((u) => c + (u - c) * (1 - lean));
      G.forEach((u, i) => {
        const out = Math.sign(u - c) * 1.0, d0 = this.at(rd, s, u + out, -3), gz = this.foot(rd, d0), f = [d0[0], d0[1], gz], tp = this.at(rd, s, T[i] + out * (1 - lean), top);
        this.leg(f, d0, g.hdg, 5.2, 4.2, 4.4, 3.4, col); this.leg(d0, tp, g.hdg, 4.4, 3.4, 3.2, 2.6, col);
        if (gz < rd.waterZ) Scene.box(Render.ctx, f[0], f[1], rd.waterZ - 3, g.hdg, 11, 9, 4.6, 0, '#a9a599', 1, 200, false);      // 물 위 기초
        if (HwyFx.pierLog) HwyFx.pierLog.push([d0[0], d0[1], 2.2, d0[2], 'main']);
        tip.push([tp, u]);
      });
      const bar = (dz, h, w) => { const e = (dz + 3) / (top + 3), a = this.at(rd, s, lerp(G[0], T[0], Math.max(0, e)), dz), b = this.at(rd, s, lerp(G[1], T[1], Math.max(0, e)), dz); if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 1) this.beam(a, b, g.hdg, w, h, col); };
      bar(-5.2, 2.6, 3.6); if (lean < 0.6) { bar(top - 3, 2.8, 2.8); if (top > 30) bar(Math.max(9, top * 0.5), 2.2, 2.6); }
    }
    return tip;
  },
  beam(a, b, hdg, w, h, col) { Scene.box(Render.ctx, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2 - h / 2, hdg, w, Math.hypot(a[0] - b[0], a[1] - b[1]) + 0.6, h, 0, col, 1, 200, false); },

  susp(rd, st, far) {
    const [a, b] = st.main, S = b - a, top = S / 8 + 10, sd = Math.min(st.side + 20, a - st.s0 - 2, st.s1 - b - 2), con = '#c4c8cb', cab = '#d9dcdc';
    this.tower(rd, a, top, con, 0.06); this.tower(rd, b, top, con, 0.06);
    const zc = (s) => {           // 노면 위 케이블 높이
      if (s >= a && s <= b) { const x = (s - a) / S * 2 - 1; return 3.2 + (top - 3.2) * x * x; }
      const x = s < a ? (a - s) / sd : (s - b) / sd; return top * (1 - x) * (1 - x * 0.28) + 0.4 * x;
    };
    for (const U of this.planes(rd, st)) {
      const P = (s) => this.at(rd, s, U(s), zc(s)), st1 = far ? 24 : 12; let p = null;
      const xs = []; for (let s = a - sd; s < b + sd; s += st1) xs.push(s); xs.push(b + sd, a, b); xs.sort((x, y) => x - y);
      for (const s of xs) { const q = P(s); if (p) this.rod(p, q, far ? 1.5 : 0.8, cab, far); p = q; }
      for (let s = a - sd + 12; s < b + sd - 6; s += far ? 24 : 12) { const h = zc(s); if (h > 1.6 && Math.abs(s - a) > 5 && Math.abs(s - b) > 5) this.rod(this.at(rd, s, U(s), 0), P(s), 0.15 * this.tw, cab, true); }
      for (const s of [a - sd, b + sd]) { const g = rd.at(s), q = this.at(rd, s, U(s), -2.6); Scene.box(Render.ctx, q[0], q[1], q[2], g.hdg, 9, 3.4, 4.4, 0, '#aca89d', 1, 200, false); }      // 앵커리지
      this.stiff(rd, a - sd, b + sd, U, far);
    }
  },
  /** 바닥판 옆 보강 트러스 띠 */
  stiff(rd, s0, s1, U, far) {
    const c = '#9aa2a6', st = far ? 32 : 8;
    for (let s = s0; s < s1 - 1; s += st) {
      const e = Math.min(s1, s + st), u0 = U(s), u1 = U(e), A = (dz) => this.at(rd, s, u0, dz), B = (dz) => this.at(rd, e, u1, dz);
      this.rod(A(-0.5), B(-0.5), 0.5, c, true); this.rod(A(-3.4), B(-3.4), 0.5, c, true);
      if (!far) { this.rod(A(-0.5), B(-3.4), 0.22, c, true); this.rod(A(-3.4), A(-0.5), 0.22, c, true); }
    }
  },
  stay(rd, st, far) {
    const [a, b] = st.main, S = b - a, top = clamp(S * 0.27, 34, 74), con = '#d2d4d3', cab = st.tone < 0.4 ? '#e9c64a' : '#e6e8ea', lean = this.edge(rd, a).m > 4.2 ? 0.25 : 0.55;
    for (const [s0, dir] of [[a, 1], [b, -1]]) {
      const T = this.tower(rd, s0, top, con, lean), n = far ? 6 : 12, reach = S / 2 - 6, back = Math.min(st.side, dir > 0 ? a - st.s0 - 4 : st.s1 - b - 4);
      const Us = this.planes(rd, st);
      for (const U of Us) {
        const u0 = U(s0); let t = T[0]; for (const q of T) if (Math.abs(q[1] - u0) < Math.abs(t[1] - u0)) t = q;
        for (let k = 1; k <= n; k++) {
          const f = k / n, hz = t[0][2] - (1 - f) * top * 0.42 - 1.5, base = this.at(rd, s0, u0, 0), kk = clamp((hz - base[2]) / top, 0, 1), px = [lerp(base[0], t[0][0], kk), lerp(base[1], t[0][1], kk), hz];
          for (const [sg, R] of [[dir, reach], [-dir, back]]) { const s = s0 + sg * (10 + (R - 10) * f); this.rod(this.at(rd, s, U(s), 0.3), px, 0.18 * this.tw, cab, true); }
        }
      }
    }
  },
  /** 길 아래 아치 — 양 끝은 골짜기 비탈에 */
  deckarch(rd, st, far) {
    const [a, b] = st.main, S = b - a, con = '#bdb7a9', n = far ? 8 : 16, w = this.edge(rd, (a + b) / 2).m > 4.2;
    const P = [(s) => -this.edge(rd, s).L + 3.4, (s) => this.edge(rd, s).R - 3.4]; if (w) P.push((s) => -this.edge(rd, s).m - 2.4, (s) => this.edge(rd, s).m + 2.4);
    for (const U of P) {
      const foot = (s) => { const q = this.at(rd, s, U(s), 0); return Math.max(rd.hg.zr(q[0], q[1]), rd.waterZ) - q[2]; };
      const fa = Math.min(-10, foot(a)), fb = Math.min(-10, foot(b)), cr = -4.6, z = (x) => { const e = lerp(fa, fb, x), y = 2 * x - 1; return cr + (Math.max(e, -S * 0.42) - cr) * y * y; };
      let p = null;
      for (let k = 0; k <= n; k++) {
        const x = k / n, s = a + S * x, q = this.at(rd, s, U(s), z(x)); if (p) this.rod(p, q, 2.0, con); p = q;
        if (k > 0 && k < n && z(x) < -7) this.rod(q, this.at(rd, s, U(s), -2.9), 0.9, con);
      }
    }
  },
  /** 길 위 아치 — 행어로 바닥판을 매단다 */
  tied(rd, st, far) {
    const [a, b] = st.main, S = b - a, rise = clamp(S / 5.2, 15, 32), col = ['#c8443a', '#e4e6e6', '#3f78a8', '#d9c04a'][Math.floor(st.tone * 7.3) % 4], n = far ? 10 : 20, Us = this.planes(rd, st), R = [];
    for (const U of Us) {
      const pts = []; for (let k = 0; k <= n; k++) { const x = k / n, s = a + S * x; pts.push(this.at(rd, s, U(s), rise * 4 * x * (1 - x) - 0.6)); } R.push(pts);
      for (let k = 0; k < n; k++) this.rod(pts[k], pts[k + 1], 1.3, col);
      for (let k = 1; k < n; k++) { const s = a + S * k / n; this.rod(this.at(rd, s, U(s), 0), pts[k], 0.15 * this.tw, '#e2e4e4', true); }
    }
    // 가로 버팀 — 차가 지나는 높이(9 m) 위에서만
    const pair = Us.length === 4 ? [[0, 2], [3, 1]] : [[0, 1]];
    for (const [i, j] of pair) for (let k = 1; k < n; k += far ? 2 : 1) { const x = k / n; if (rise * 4 * x * (1 - x) > 9) { this.rod(R[i][k], R[j][k], 0.7, col, far); if (!far && k + 1 < n && rise * 4 * (x + 1 / n) * (1 - x - 1 / n) > 9) this.rod(R[i][k], R[j][k + 1], 0.35, col, true); } }
  },
  /** 트러스 — 양옆 벽과 지붕 버팀 */
  truss(rd, st, far) {
    const [a, b] = st.main, S = b - a, n = Math.max(4, Math.round(S / 10 / 2) * 2), h = 9.5, col = ['#7f9a8c', '#8c9aa6', '#a8685a'][Math.floor(st.tone * 5.7) % 3], Us = this.planes(rd, st), T = [];
    for (const U of Us) {
      const B = [], Q = []; for (let k = 0; k <= n; k++) { const s = a + S * k / n; B.push(this.at(rd, s, U(s), -0.4)); Q.push(this.at(rd, s, U(s), h)); } T.push(Q);
      for (let k = 0; k < n; k++) {
        this.rod(B[k], B[k + 1], 0.9, col, far); if (k > 0 && k < n - 1) this.rod(Q[k], Q[k + 1], 1.0, col, far);
        this.rod(k % 2 ? Q[k] : B[k], k % 2 ? B[k + 1] : Q[k + 1], 0.8, col, far); if (k > 0 && !far) this.rod(B[k], Q[k], 0.45, col, true);
      }
    }
    const pair = Us.length === 4 ? [[0, 2], [3, 1]] : [[0, 1]];
    for (const [i, j] of pair) for (let k = 1; k < n; k++) { this.rod(T[i][k], T[j][k], 0.45, col, true); if (!far && k + 1 < n) this.rod(T[i][k], T[j][k + 1], 0.25, col, true); }
  },
};
