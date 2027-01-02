/* =============================================================================
   hwyrest.js — 휴게소의 기둥 간판과 공중 휴게소 (hwyfx.js 의 HwyFx 에 붙는다. 마당 · 건물은 hwysite.js)

   · 기둥 간판: 흰 네모 기둥에 이름을 세로로. 붉고 푸른 물결이 아래를 감는다.
   · 공중 휴게소: 드물게(road.js SKY_P) 본선 위를 건너는 건물 하나가 양쪽 마당을 잇는다. 길과 나란한 날개 둘을 비스듬한 다리 건물이 묶는 Z 꼴.
   건물 좌표: 본선 가운데를 원점으로 x = 상행 방향, y = 상행 차도 쪽, z = 바닥판에서 위로.
   ========================================================================== */
'use strict';

Object.assign(HwyFx, {
  /* ---------- 기둥 간판 ---------- */
  PYLON: { w: 2.7, h: 14.6, t: 0.75 },
  /** (s, u) 갈림 코에 선다 */
  restPylon(site, s, u, d) {
    const corr = site.corr, X = this.PYLON, z = corr.rampDz(s - site.s) / 2, H = this.road.at(corr.roadS(s)).hdg, n = this.tone(0.62, 1), P = (a, b, k) => this.P(corr, s + a, u + b, z + k);
    const box = (lx, ly, k, h, c) => { const p = P(0, 0, k); Scene.box(this.ctx, p[0], p[1], p[2], H, lx, ly, h, 0, shade(c, n), 1, d, false); };
    box(1.5, X.w + 0.7, -0.9, 1.5, '#c9c7bf'); box(X.t, X.w, 0.6, X.h, '#f4f5f3');
    for (const e of [-1, 1]) { const a = e * (X.t / 2 + 0.02), m = e * X.w / 2, t = 0.6 + X.h; Render.texQuad('restpylon:' + site.name, () => this.texRestPylon(site), [P(a, m, 0.6), P(a, -m, 0.6), P(a, -m, t), P(a, m, t)], this.bright); }
  },
  texRestPylon(site) {
    const W = 320, H = 1730, { cv, g } = this.tcv(W, H, '#f6f7f5'), navy = '#22336f', red = '#e2232f', blue = '#1f6fc9', c = W / 2, N = [...site.inf.base], k = N.length, px = k > 2 ? 132 : 158, st = px * 1.14;
    g.fillStyle = navy; this.fit(g, '휴게소', c, 122, 84, 240, 800, 'center');
    const arc = (x0, x1, y, h, col) => { g.fillStyle = col; g.beginPath(); g.moveTo(x0, y); g.quadraticCurveTo((x0 + x1) / 2, y + h * 2.1, x1, y - h * 0.5); g.quadraticCurveTo((x0 + x1) / 2, y + h * 0.7, x0, y); g.fill(); };
    arc(44, 190, 150, 24, red); arc(168, 276, 158, -20, blue);
    g.fillStyle = navy; N.forEach((q, i) => this.text(g, q, c, 350 + i * st, px, 800, 'center')); this.fit(g, this.roman(site.inf.base), c, 350 + (k - 1) * st + 92, 62, 276, 700, 'center');
    // 물결 — 왼쪽 아래에서 오른쪽 위로 벌어지는 두 띠, 겹친 데는 보라
    const band = (y0, t0, y1, t1) => { g.beginPath(); g.moveTo(0, y0); g.bezierCurveTo(W * 0.42, y0 - 60, W * 0.8, y1 + 120, W, y1); g.lineTo(W, y1 + t1); g.bezierCurveTo(W * 0.78, y1 + t1 + 60, W * 0.4, y0 + t0 - 50, 0, y0 + t0); g.closePath(); };
    band(1290, 50, 1000, 230); g.fillStyle = red; g.fill(); g.save(); g.clip(); band(1360, 60, 1190, 110); g.fillStyle = '#4b2f8f'; g.fill(); g.restore();
    g.save(); g.beginPath(); g.rect(0, 0, W, H); band(1290, 50, 1000, 230); g.restore(); band(1360, 60, 1190, 110); g.save(); g.clip(); g.fillStyle = blue; g.fillRect(0, 0, W, H); band(1290, 50, 1000, 230); g.fillStyle = '#4b2f8f'; g.fill(); g.restore();
    g.fillStyle = red; g.save(); g.translate(c, 1560); g.transform(1.25, 0, -0.18, 1, 0, 0); this.text(g, 'ex', 0, 0, 96, 900, 'center'); g.restore(); g.fillStyle = navy; this.fit(g, '한국도로공사', c, 1616, 40, 250, 700, 'center');
    return cv;
  },

  /* ---------- 공중 휴게소 ---------- */
  /** 자리 — 바닥판 높이 · 날개 자리 · 중심선. 반대편 차도도 같은 자리에 마당이 있다 */
  skyGeom(site) {
    if (site.skyG) return site.skyG; const corr = site.corr, F = site.fr || (site.fr = this.frame(site)), rs = corr.roadS(F.o.s), g = this.road.at(rs), med = this.road.medHalfAt(rs), E = med + this.edgeU(corr, F.o.s), V = med + F.o.u + this.REST.V0, w = Math.min(10, (V - E) / 2 - 3), tw = (E + V) / 2;
    let z = -1e9; for (const c of [this.cA, this.cB]) if (c) for (const e of [-30, -15, 0, 15, 30]) for (const u of [0, this.edgeU(c, F.o.s)]) z = Math.max(z, this.P(c, (c.dir > 0 ? rs : c.L - rs) + e, u, 0)[2]);
    z += 6.3; const c = Math.cos(g.hdg), s = Math.sin(g.hdg), B = (x, y, k) => [g.x + c * x + s * y, g.y + s * x - c * y, z + (k || 0)];
    return site.skyG = { B, H: g.hdg, z, E, tw, w, x0: 26, x1: 66, med };
  },
  /** 중심선 — 날개(곧게) · 건너는 도막(S 꼴) · 날개. [x, y, 오른쪽 법선] */
  skyLine(S, n) {
    const P = [], { x0, x1, tw } = S, h = 40, m = Math.max(2, n / 3 | 0); for (let i = 0; i < m; i++) P.push([lerp(-x1, -x0, i / m), -tw]);
    for (let i = 0; i <= n; i++) { const t = i / n, q = 1 - t, a = q * q * q, b = 3 * q * q * t, c = 3 * q * t * t, e = t * t * t; P.push([-x0 * a + (h - x0) * b + (x0 - h) * c + x0 * e, tw * (-a - b + c + e)]); }
    for (let i = 1; i <= m; i++) P.push([lerp(x0, x1, i / m), tw]);
    P.forEach((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]); p.push(-(b[1] - a[1]) / l, (b[0] - a[0]) / l); }); return P;
  },
  restSky(site, d) {
    const S = this.skyGeom(site), { B, w } = S, near = d < 700, L = this.skyLine(S, near ? 15 : 8), n = this.tone(0.5, 1), white = shade('#f1f3f3', n), under = shade('#b9bdbf', n), night = this.sc.timeOfDay === 'night', N = L.length;
    /** 단면 — [가운데에서 거리, 높이]. 아래 입술 · 유리띠 · 처마 · 둥근 지붕 */
    const R = [[w - 3, 0], [w - 0.7, 0.45], [w, 1.7], [w - 0.25, 1.75], [w - 0.45, 5], [w + 0.9, 5.1], [w + 1.1, 5.8], [w - 0.5, 7.2], [w * 0.5, 8.2], [0, 8.6]], at = (p, e, q) => B(p[0] + p[2] * e * q[0], p[1] + p[3] * e * q[0], q[1]);
    for (let i = 0; i + 1 < N; i++) {
      const p = L[i], q = L[i + 1], c = B((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, 3.5), mid = Math.abs(p[1] + q[1]) / 2 < 13;
      this.face([at(p, -1, R[0]), at(q, -1, R[0]), at(q, 1, R[0]), at(p, 1, R[0])], under, c, d);
      for (const e of [-1, 1]) {
        for (let k = 0; k < R.length - 1; k++) { if (k === 3) continue; this.face([at(p, e, R[k]), at(q, e, R[k]), at(q, e, R[k + 1]), at(p, e, R[k + 1])], mid && k > 5 && (k > 6 || e > 0) ? shade('#3c5f78', n) : k === 4 ? under : white, c, d); }      // 본선 위 지붕은 푸른 유리
        const [a, b] = e > 0 ? [p, q] : [q, p]; Render.texQuad('restskyg:' + (night ? 1 : 0), () => this.texSkyGlass(night), [at(a, e, R[3]), at(b, e, R[3]), at(b, e, R[4]), at(a, e, R[4])], this.bright);
      }
    }
    for (const [p, e] of [[L[0], -1], [L[N - 1], 1]]) {      // 양 끝 — 온통 유리
      const O = (y, z, o) => B(p[0] + e * o, p[1] + y, z), c = O(0, 4, -4), ring = []; for (const k of [0, 1, 2, 6, 7, 8, 9]) ring.push(O(-R[k][0], R[k][1], 0)); for (const k of [8, 7, 6, 2, 1, 0]) ring.push(O(R[k][0], R[k][1], 0)); this.face(ring, white, c, d);
      const m = e * (w - 1.3); Render.texQuad('restskye:' + (night ? 1 : 0), () => this.texHall(night), [O(m, 0.7, 0.06), O(-m, 0.7, 0.06), O(-m, 6.2, 0.06), O(m, 6.2, 0.06)], this.bright);
    }
    // 아래층 — 날개 밑 유리 로비와 기둥
    const K = { box: (x, y, z, lx, ly, h, col) => { const p = B(x, y, z); Scene.box(this.ctx, p[0], p[1], p[2], S.H, lx, ly, h, 0, shade(col, n), 1, d, false); } };
    for (const sd of [-1, 1]) {
      const xm = sd * (S.x0 + S.x1 + 4) / 2, g = B(xm, sd * S.tw, 0), zf = this.skyFloor(site, sd), fl = Math.min(this.ground(g[0], g[1]), zf) - S.z, lx = S.x1 - S.x0 - 10, ly = w * 2 - 7, h = S.z - zf;
      K.box(xm, sd * S.tw, fl - 1.5, lx, ly, -fl + 1.6, '#d9dcdc');
      for (const e of [-1, 1]) { const y = sd * S.tw + e * (ly / 2 + 0.05), x0 = xm - e * lx / 2, x1 = xm + e * lx / 2; Render.texQuad('restskyl:' + (night ? 1 : 0), () => this.texHall(night), [B(x0, y, -h + 0.1), B(x1, y, -h + 0.1), B(x1, y, -0.3), B(x0, y, -0.3)], this.bright); }
      for (const e of [-1, 1]) { const x = xm + e * (lx / 2 + 0.05), m = e * (ly / 2 - 0.3), y = sd * S.tw; Render.texQuad('restskyl:' + (night ? 1 : 0), () => this.texHall(night), [B(x, y + m, -h + 0.1), B(x, y - m, -h + 0.1), B(x, y - m, -0.3), B(x, y + m, -0.3)], this.bright, [[0, 1], [0.45, 1], [0.45, 0], [0, 0]]); }
      if (near) for (let i = 0; i <= 3; i++) for (const e of [-1, 1]) K.box(lerp(S.x0 + 1, S.x1 - 3, i / 3) * sd, sd * S.tw + e * (w - 2.2), fl - 1.5, 0.8, 0.8, -fl + 1.6, '#e9ebea');
    }
    // 건너는 도막을 받치는 기둥 — 중앙분리대와 양쪽 길가. 차로에는 서지 않는다
    for (const y of [0, -(S.E + 2.4), S.E + 2.4]) {
      let p = L[0]; for (const q of L) if (Math.abs(q[1] - y) < Math.abs(p[1] - y)) p = q; const j = L.indexOf(p), o = L[j + (p[1] < y ? 1 : -1)] || p, f = o === p ? 0 : (y - p[1]) / (o[1] - p[1]), x = lerp(p[0], o[0], f), D = y ? 5 : 3.4;
      for (const e of [-1, 1]) K.box(x + e * D, y, -9.5, 1.5, y ? 1.5 : 1.1, 9.6, '#c8cac7');
      K.box(x, y, -0.9, D * 2 + 2.6, y ? 1.7 : 1.3, 0.95, '#c8cac7');
    }
    // 이름 — 다가오는 차도 위, 아래 입술에 붙인 흰 띠
    for (const e of [-1, 1]) {
      const M = (S.med + S.E) / 2, j = L.findIndex((q, i) => i && (e > 0 ? q[1] > M - 1e-6 && L[i - 1][1] <= M : q[1] > -M && L[i - 1][1] <= -M)), a = L[j - 1], b = L[j], f = ((e > 0 ? M : -M) - a[1]) / (b[1] - a[1]), x = lerp(a[0], b[0], f), y = lerp(a[1], b[1], f), l = Math.hypot(b[0] - a[0], b[1] - a[1]), tx = (b[0] - a[0]) / l, ty = (b[1] - a[1]) / l, nx = -ty * e, ny = tx * e, W = 7.6, o = w + 1.25;
      /* ★ 상행(e 1)은 −x 쪽에서, 하행은 +x 쪽에서 온다 — 건물의 그쪽 옆면에 붙어야 보인다 */
      const V = (u, z) => B(x + nx * o + tx * u * e, y + ny * o + ty * u * e, z); Render.texQuad('restskyn:' + site.name, () => this.texSkyName(site), [V(-W, 5.05), V(W, 5.05), V(W, 7.05), V(-W, 7.05)], this.bright);
      const c = B(x, y, 6), I = (u, z) => B(x + nx * (o - 0.3) + tx * u * e, y + ny * (o - 0.3) + ty * u * e, z);
      for (const [A, C] of [[[-W, 7.05], [W, 7.05]], [[-W, 5.05], [W, 5.05]], [[-W, 5.05], [-W, 7.05]], [[W, 5.05], [W, 7.05]]]) this.face([V(...A), V(...C), I(...C), I(...A)], white, c, d);
    }
  },
  /** 마당 바닥 높이 — 날개가 선 쪽 */
  skyFloor(site, sd) { const k = sd > 0 ? 1 : -1, o = this.sites.find((q) => q.name === site.name && q.corr.dir === k); if (!o) return this.skyGeom(site).z - 6.3; const F = o.fr || (o.fr = this.frame(o)); return F.P(46, 0, 0)[2]; },
  texSkyGlass(night) {
    const W = 512, H = 200, { cv, g } = this.tcv(W, H, '#000'), q = g.createLinearGradient(0, 0, 0, H); if (night) { q.addColorStop(0, '#ffe3a4'); q.addColorStop(1, '#d8a45c'); } else { q.addColorStop(0, '#5f86a3'); q.addColorStop(0.5, '#34556f'); q.addColorStop(1, '#22394c'); } g.fillStyle = q; g.fillRect(0, 0, W, H);
    if (!night) { g.fillStyle = '#ffffff16'; for (const x of [60, 300]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 90, 0); g.lineTo(x + 20, H); g.lineTo(x - 70, H); g.fill(); } }
    g.fillStyle = this.tone('#4a3a26', '#dfe5e8'); for (let k = 0; k <= 4; k++) g.fillRect(k * W / 4 - 3, 0, 6, H); g.fillRect(0, 128, W, 5); return cv;
  },
  texSkyName(site) { const { cv, g } = this.tcv(1024, 135, '#f4f6f5'); g.fillStyle = '#22336f'; this.fit(g, site.inf.base + '휴게소', 512, 100, 100, 960, 800, 'center'); return cv; },
  /** 승용차 뒷줄을 덮는 태양광 지붕 */
  restSolar(F, d) {
    const X = this.REST, [c0, c1] = X.car, [g0, g1] = X.gap, n = this.tone(0.62, 1);
    for (const [p, q] of [[c0, (c0 + g0) / 2 - 0.3], [(c0 + g0) / 2 + 0.3, g0], [g1, (g1 + c1) / 2 - 0.3], [(g1 + c1) / 2 + 0.3, c1]]) {
      const K = this.rigid(F, (p + q) / 2, (X.r3 + X.walk) / 2, 0), l = q - p, b = (...a) => { a[6] = shade(a[6], n); K.box(...a, d); };
      b(0, 0, 3.75, l, 6, 0.16, '#d5d9da'); b(0, 0, 3.92, l - 0.3, 5.7, 0.06, '#27477f'); if (d < 700) { for (const x of [-l / 2 + 1, 0, l / 2 - 1]) b(x, 2.5, 0, 0.24, 0.24, 3.75, '#c5cacc'); for (const y of [-0.95, 0.95]) b(0, y, 3.93, l - 0.3, 0.1, 0.06, '#8fa3bf'); }
    }
  },
});
