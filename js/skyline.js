/* =============================================================================
   skyline.js — 고속도로에서 보이는 도시

   읍내(지름 1 km 남짓) · 시(2 ~ 3 km) · 대도시(5 × 5 km) 세 규모를 섞어 놓는다. 가운데와 부도심에는 고층 빌딩, 그 둘레는
   주상복합과 아파트 단지, 바깥은 낮은 집 · 학교 · 공장이다. 큰 도시일수록 랜드마크가 나올 확률이 높다.
   땅은 terrain.js 가 이 표(rd.cities)를 보고 완만하게 고르고, 길 바닥(격자 · 넓은 간선)은 땅 셰이더가 그린다.
   건물은 324 m 칸마다 한 덩이로 구워 GPU 에 두고, 창문은 셰이더가 층 · 칸 자리로 그린다 — 밤에는 창마다 켜지고 꺼진다.
   ★ 길 · 시설 · 램프 자리에는 짓지 않는다(rd.occupied · 본선에서 45 m).
   ★ 칸 안의 몸통은 높은 것부터 적는다 — 멀리서는 앞부분만 그려 낮은 집과 옥상을 아낀다(cut).
   ========================================================================== */

const HwyCity = {
  BX: 108, BY: 84, ST: 9, FH: 3.2, AX: 4, AY: 5,    // 구획 가로 · 세로 (길 가운데에서 가운데까지) · 길 반폭 · 층고 · 넓은 길이 몇 구획마다 하나
  /** 도시 안의 자리 (u, v) 와 가운데에서의 거리. 대도시는 네모에 가깝다 */
  uv(c, x, y) { const dx = x - c.x, dy = y - c.y; return [c.c * dx + c.sn * dy, -c.sn * dx + c.c * dy]; },
  dist(c, x, y) { const dx = x - c.x, dy = y - c.y; if (c.lv < 2) return Math.hypot(dx, dy); const u = c.c * dx + c.sn * dy, v = -c.sn * dx + c.c * dy, a = u * u, b = v * v; return Math.sqrt(Math.sqrt(a * a + b * b)); },

  /** 도시 자리 고르기 — 큰 것부터. 나들목 곁과 평평한 들을 먼저 쓴다. hwyfx.js levelPads 가 부른다 */
  plan(rd, sites, T) {
    const C = [], ic = [], any = [], H = (k) => ihash(rd.seed * 7 + k * 977);
    for (const s of sites) if (s.inf.type === 'ic' && (!s.G.three || s.corr.dir === s.G.sd)) ic.push([s.corr.roadS(s.s + 450), s.corr.dir, 1]);
    for (let s = 1500; s < rd.len - 1200; s += 700) for (const d of [1, -1]) any.push([s, d, 0]);
    // 땅의 기울기를 뺀 기복 · 물에 잠기는 몫
    const score = (s, d, off, R) => {
      const g = rd.at(s), nx = Math.sin(g.hdg) * d, ny = -Math.cos(g.hdg) * d, x = g.x + nx * off, y = g.y + ny * off, P = []; let m = 0, wet = 0, xx = 0, yy = 0, xz = 0, yz = 0;
      for (let a = 0; a < 16; a++) for (const q of R > 1200 ? [0.2, 0.45, 0.7, 0.95] : [0.35, 0.8]) { const dx = Math.cos(a / 16 * TAU) * R * q, dy = Math.sin(a / 16 * TAU) * R * q, z = T(x + dx, y + dy); P.push([dx, dy, z]); m += z; if (z < rd.waterZ + 1) wet++; }
      m /= P.length; for (const [dx, dy, z] of P) { xx += dx * dx; yy += dy * dy; xz += dx * (z - m); yz += dy * (z - m); }
      const gx = clamp(xz / xx, -0.02, 0.02), gy = clamp(yz / yy, -0.02, 0.02); let v = 0; for (const [dx, dy, z] of P) v += (z - m - gx * dx - gy * dy) ** 2;
      return { x, y, z: m, gx, gy, sd: Math.sqrt(v / P.length), wet: wet / P.length, hdg: g.hdg, s, d, rz: g.z };
    };
    // 휘는 본선이 도시 한가운데를 뚫고 지나지 않게 — 가운데에서 본선까지 가장 가까운 거리
    const clear = (x, y) => { let b = 1e18; for (let i = 0; i < rd.n; i += 12) { const d = (rd.X[i] - x) ** 2 + (rd.Y[i] - y) ** 2; if (d < b) b = d; } return Math.sqrt(b); };
    const put = (lv, k) => {
      let best = null; const L = ic.concat(any);
      for (let i = 0; i < L.length; i++) {
        const [s, d, near] = L[i], r = ihash(Math.round(s) * 13 + d * 7 + rd.seed), R = lv === 2 ? 2300 + 300 * r : lv === 1 ? 1050 + 450 * r : near ? 480 + 340 * r : 360 + 380 * r;
        for (const off of lv === 2 ? [R * 0.62 + 120, R * 0.78] : near ? [R * 0.7 + 330, R * 0.7 + 420] : [R * 0.72 + 150]) {
          const q = score(s, d, off, R), w = q.sd * (lv === 2 ? 0.7 : 1) + q.wet * 60 + Math.abs(q.z - q.rz) * 0.35 - (near ? 22 : 0); if (w > (lv === 2 ? 40 : 34) || best && w > best.w) continue;
          if (C.some((c) => Math.hypot(c.x - q.x, c.y - q.y) < c.R + R + 1500) || clear(q.x, q.y) < R * (lv === 2 ? 0.5 : 0.62)) continue;
          best = Object.assign(q, { R, lv, w });
        }
      }
      if (!best) return false; const q = best, a = q.hdg + (ihash(Math.round(q.x)) - 0.5) * 0.5 * (lv === 2 ? 0.5 : 1);
      const c = { x: q.x, y: q.y, z: Math.max(q.z, rd.waterZ + 5), gx: q.gx, gy: q.gy, R: q.R, lv, c: Math.cos(a), sn: Math.sin(a), a, k: Math.round(q.x) * 31 + Math.round(q.y) };
      const g = rd.at(q.s), t = this.uv(c, g.x, g.y), l = Math.hypot(t[0], t[1]) || 1; c.to = [t[0] / l, t[1] / l]; c.near = l;      // 본선 쪽
      c.hub = this.hubs(c); C.push(c); void k; return true;
    };
    if (rd.len > 18000 && H(3) < 0.8) put(2, 0);
    for (let i = 0; i < Math.max(1, Math.round(rd.len / 16000)); i++) put(H(20 + i) < 0.8 ? 1 : 0, i);
    const max = Math.max(3, Math.round(rd.len / 6500)); for (let i = 0; C.length < max && i < max; i++) put(0, i);
    for (const c of C) if (c.lv === 2) this.roadGrid(rd, c);
    return rd.cities = C;
  },
  /** 도심 · 부도심 [u, v, 세기, 반지름] — 하나는 고속도로에서 잘 보이는 쪽에 */
  hubs(c) {
    const h = (k) => ihash(c.k + k * 331), R = c.R, L = [[0, 0, 1, c.lv === 2 ? 640 : R * 0.31]];
    if (c.lv === 1) { if (h(1) < 0.7) { const a = h(2) * TAU; L.push([Math.cos(a) * R * 0.55, Math.sin(a) * R * 0.55, 0.74, R * 0.2]); } }
    if (c.lv === 2) { const q = Math.min(c.near - 560, R * 0.62), a0 = Math.atan2(c.to[1], c.to[0]); L.push([c.to[0] * q, c.to[1] * q, 0.86, 430]); for (let i = 1; i < 4; i++) { const a = a0 + i * TAU / 4 + (h(i) - 0.5) * 0.7, d = R * (0.52 + 0.2 * h(i + 5)); L.push([Math.cos(a) * d, Math.sin(a) * d, 0.7 + 0.14 * h(i + 9), 330 + 120 * h(i + 13)]); } }
    return L;
  },
  pot(c, u, v) { let k = 0; for (const [a, b, s, r] of c.hub) k = Math.max(k, s * Math.exp(-((u - a) ** 2 + (v - b) ** 2) / (r * r))); return k; },
  /** 본선까지의 거리 표 (대도시) — 도시 땅을 고르느라 굴이 지나는 산과 깎기 비탈까지 눕히지 않게 */
  roadGrid(rd, c) {
    const S = 80, N = Math.ceil(c.R * 3.4 / S), G = new Float32Array(N * N).fill(1e9), P = []; for (let i = 0; i < rd.n; i += 10) if (Math.hypot(rd.X[i] - c.x, rd.Y[i] - c.y) < c.R * 2.6) P.push([rd.X[i], rd.Y[i]]);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const x = c.x + (i - N / 2) * S, y = c.y + (j - N / 2) * S; let b = 1e18; for (const p of P) { const d = (p[0] - x) ** 2 + (p[1] - y) ** 2; if (d < b) b = d; } G[j * N + i] = Math.sqrt(b); }
    c.grid = { S, N, G };
  },
  roadDist(c, x, y) { const { S, N, G } = c.grid, fx = clamp((x - c.x) / S + N / 2, 0, N - 1.001), fy = clamp((y - c.y) / S + N / 2, 0, N - 1.001), i = fx | 0, j = fy | 0, u = fx - i, v = fy - j, k = j * N + i; return lerp(lerp(G[k], G[k + 1], u), lerp(G[k + N], G[k + N + 1], u), v); },
  /** 시가지 정도 0 ~ 1 — 둘레는 들쭉날쭉 */
  w(rd, x, y) {
    let k = 0; for (const c of rd.cities || []) { const d = this.dist(c, x, y); if (d > c.R * 1.5) continue; const a = Math.atan2(y - c.y, x - c.x), n = c.lv === 2 ? 0.45 : 1, R = c.R * (1 + n * (0.14 * Math.sin(a * 3 + c.k) + 0.08 * Math.sin(a * 7 + c.k * 2) + (n < 1 ? 0.06 * Math.sin(a * 17 + c.k) : 0))); k = Math.max(k, 1 - smoothstep((d / R - 0.86) / (c.lv === 2 ? 0.1 : 0.22))); } return k;
  },
  /** 땅 고르기 — 기울어진 한 면을 바탕으로 기복을 1/5 로. ★ 대도시에서는 본선 곁을 그대로 둔다 */
  grade(rd, x, y, z) {
    for (const c of rd.cities || []) {
      const d = this.dist(c, x, y), e = Math.min(c.R * 0.75, 900); if (d > c.R * 0.95 + e) continue; let k = 1 - smoothstep((d - c.R * 0.95) / e);
      if (c.grid) k *= smoothstep((this.roadDist(c, x, y) - 70) / 380);
      const p = Math.max(rd.waterZ + 4, c.z + c.gx * (x - c.x) + c.gy * (y - c.y)); z = lerp(z, p + (z - p) * 0.2, k);
    } return z;
  },

  /* ---------- 건물 ---------- */
  sync(rd, env) {
    if (this.rd === rd && this.env === env) return; const gl = Render.gl;
    for (const t of this.tiles || []) if (t.b) gl.deleteBuffer(t.b);
    this.rd = rd; this.env = env; this.tiles = [];
    const S = 324;
    for (const c of rd.cities || []) {
      this.marks(c); const n = Math.ceil(c.R * 1.15 / S);
      for (let i = -n; i < n; i++) for (let j = -n; j < n; j++) {
        const u = (i + 0.5) * S, v = (j + 0.5) * S; if ((c.lv === 2 ? Math.max(Math.abs(u), Math.abs(v)) : Math.hypot(u, v)) > c.R * 1.15 + S * 0.7) continue;
        this.tiles.push({ c, i, j, S, x: c.x + c.c * u - c.sn * v, y: c.y + c.sn * u + c.c * v, z: c.z + c.gx * (c.c * u - c.sn * v) + c.gy * (c.sn * u + c.c * v) + 30, r: S * 0.72 + 60 });
      }
      for (const m of c.lm) this.tiles.push({ c, lm: m, S: 0, x: m.x, y: m.y, z: m.g + 100, r: 330 });
    }
  },
  /** 랜드마크 고르기 — 규모마다 확률이 다르다: 읍내 12 % · 시 55 % · 대도시는 둘은 늘, 많으면 넷 */
  LM: {      // [필요한 구획 가로, 세로, 어디에(도심 세기), 어느 규모부터]
    spire: [2, 2, 0.7, 2], twin: [2, 2, 0.6, 1], gate: [2, 2, 0.5, 1], sail: [2, 2, 0.5, 1], obs: [2, 2, 0.12, 0], stadium: [3, 3, 0, 1], dome: [2, 2, 0, 1], hall: [2, 1, 0.3, 0],
  },
  marks(c) {
    if (c.lm) return; c.lm = []; c.used = new Set(); const h = (k) => ihash(c.k * 3 + k * 7717), rd = this.rd, hg = rd.hg, { BX, BY } = this;
    const n = c.lv === 2 ? 2 + (h(1) < 0.6) + (h(2) < 0.35) : c.lv === 1 ? (h(1) < 0.55) + (h(2) < 0.2) : +(h(1) < 0.12), pool = Object.keys(this.LM).filter((k) => c.lv >= this.LM[k][3]).map((k, i) => [k, h(20 + i) - (k === 'spire' ? 0.45 : 0)]).sort((a, b) => a[1] - b[1]);
    for (const [k] of pool) {
      if (c.lm.length >= n) break; const [nu, nv, want] = this.LM[k]; let best = null; const M = Math.floor(c.R * 0.9 / BX);
      for (let bi = -M; bi <= M; bi++) for (let bj = Math.floor(-c.R * 0.9 / BY); bj * BY < c.R * 0.9; bj++) {
        const u = (bi + nu / 2) * BX, v = (bj + nv / 2) * BY, p = this.pot(c, u, v), near = u * c.to[0] + v * c.to[1], w = Math.abs(p - want) * 4 - near / c.near * 0.9 + ihash(bi * 71 + bj * 131 + c.k) * 0.7; if (best && w >= best.w) continue;      // 고속도로 쪽을 좋아한다
        const x = c.x + c.c * u - c.sn * v, y = c.y + c.sn * u + c.c * v, r = Math.max(nu * BX, nv * BY) / 2; if (this.w(rd, x, y) < 0.8) continue;
        let bad = false; for (let a = 0; a < nu; a++) for (let b = 0; b < nv; b++) if (c.used.has((bi + a) + ',' + (bj + b))) bad = true; if (bad) continue;
        const q = hg.proj(x, y); if (q.far < 900 && q.au < q.Eo + 60 + r || rd.occupied0(x, y, r) || rd.icZone(x, y)) continue; const g = hg.zr(x, y); if (g < rd.waterZ + 2) continue;
        best = { k, u, v, x, y, g, w, bi, bj };
      }
      if (!best) continue; c.lm.push(best); for (let a = 0; a < nu; a++) for (let b = 0; b < nv; b++) c.used.add((best.bi + a) + ',' + (best.bj + b));
    }
  },
  /** 한 칸의 건물들 → { u, v, w, d, f 층, col, ty 창 갈래, sh 모양, … } (도시 좌표) */
  lots(c, t) {
    const { BX, BY, ST } = this, out = [], u0 = t.i * t.S, v0 = t.j * t.S, H = (a, b, k) => ihash(a * 7919 + b * 104729 + k * 1299709 + c.k), lv = c.lv;
    const WALL = ['#ebe8df', '#e0dbce', '#eceae6', '#d9dfe3', '#e6ddcf'], SIDE = ['#5f7f9c', '#8a9a78', '#b08a5e', '#7d6f8c', '#5e8f8a', '#c4c2ba'], LOW = ['#c9b79c', '#d6cfc0', '#b98d6f', '#cfd4d6', '#a9785c', '#bfae94'], OFF = ['#8d9ca6', '#a7adb0', '#6f8290', '#c2c4c0', '#b3a896', '#7a7f88'], GLASS = ['#5f86a0', '#6c98a6', '#4f6f8c', '#7fa0ae', '#5c7f86'], ROOF = ['#6f9a80', '#6f9a80', '#9aa09c', '#a65f4a', '#8b8f90'];
    const pick = (L, r) => L[Math.floor(r * 997) % L.length];
    for (let bi = Math.floor(u0 / BX); bi * BX < u0 + t.S; bi++) for (let bj = Math.floor(v0 / BY); bj * BY < v0 + t.S; bj++) {
      let cu = (bi + 0.5) * BX, cv = (bj + 0.5) * BY; if (cu < u0 || cu >= u0 + t.S || cv < v0 || cv >= v0 + t.S) continue;      // 구획은 가운데가 든 칸에
      if (c.used.has(bi + ',' + bj)) continue;
      const x = c.x + c.c * cu - c.sn * cv, y = c.y + c.sn * cu + c.c * cv; if (this.w(this.rd, x, y) < 0.55) continue;
      // 넓은 길에 닿은 쪽은 8 m 물린다
      const m = (a, n) => ((a % n) + n) % n, l = m(bi, this.AX) === 0 ? 8 : 0, r1 = m(bi + 1, this.AX) === 0 ? 8 : 0, b0 = m(bj, this.AY) === 0 ? 8 : 0, b1 = m(bj + 1, this.AY) === 0 ? 8 : 0;
      cu += (l - r1) / 2; cv += (b0 - b1) / 2; const W = BX - ST * 2 - 6 - l - r1, D = BY - ST * 2 - 6 - b0 - b1;
      const h = H(bi, bj, 1), p = this.pot(c, cu, cv) + 0.12 * (h - 0.5), rim = this.dist(c, x, y) / c.R, h3 = H(bi, bj, 3), Hq = H(Math.floor(bi / 2), Math.floor(bj / 2), 2);
      if (h3 < 0.06) continue;                                  // 공원
      const put = (o) => out.push(Object.assign({ u: cu, v: cv, w: W, d: D, f: 3, col: '#cccccc', ty: 0, sh: 'box' }, o));
      if (p > 0.5) {                                                      // 도심 — 두 채 또는 네 채
        const top = lv === 2 ? 62 : lv === 1 ? 38 : 13, big = p > 0.7 && h > 0.35 && lv, nx = big ? 1 + (h > 0.7) : 2, ny = big ? 1 : 2;
        for (let a = 0; a < nx; a++) for (let b = 0; b < ny; b++) {
          const r = H(bi * 5 + a, bj * 5 + b, 4), r2 = H(bi * 5 + a, bj * 5 + b, 9), f = Math.round((lv ? 9 : 4) + (0.18 + 0.82 * r * r) * top * clamp((p - 0.35) / 0.6, 0.2, 1)), gl = f > 20 ? r2 < 0.65 : r2 < 0.25, wx = W / nx, dy = D / ny, k = big ? 0.62 : 0.82;
          put({ u: cu - W / 2 + (a + 0.5) * wx, v: cv - D / 2 + (b + 0.5) * dy, w: Math.min(wx * k, 58), d: Math.min(dy * k, 48), f, col: pick(gl ? GLASS : OFF, r), ty: gl ? 4 : 1, sh: f > 17 ? pick(['step', 'crown', 'oct', 'taper', 'fin', 'step', 'box'], r2) : 'box', pod: big && f > 14 ? [wx * 0.92, dy * 0.92, 3 + Math.floor(r * 3)] : 0, r });
        }
      } else if (p > 0.26 && lv && Hq < 0.34) {                           // 주상복합 — 상가 밑단 위에 높은 탑 두셋
        const f = Math.round((lv === 2 ? 34 : 24) + 16 * h), col = pick(['#dfe2e2', '#c9d2d8', '#e4dccb'], Hq), n = 2 + (h > 0.5);
        put({ w: W * 0.94, d: D * 0.9, f: 4, col: '#b9b4a8', ty: 1 });
        for (let a = 0; a < n; a++) put({ u: cu + ((a + 0.5) / n - 0.5) * W * 0.9, v: cv + (a % 2 ? 1 : -1) * D * 0.14, w: 23, d: 23, f: f - ((a * 5 + Math.floor(h * 9)) % 7), col, ty: 4 - 2 * (h < 0.6), sh: 'cross', r: h });
      } else if (Hq < (lv === 0 ? 0.34 : rim < 0.75 ? 0.66 : 0.44)) {       // 아파트 단지 — 네 구획이 한 단지라 층수 · 색이 같다
        const q = H(Math.floor(bi / 2), Math.floor(bj / 2), 5), fl = Math.round((lv === 2 ? 17 : lv ? 14 : 9) + q * (lv === 2 ? 19 : lv ? 14 : 8)), col = pick(WALL, q), side = pick(SIDE, q * 7.3), tower = q > 0.62;
        if (tower) for (const [a, b] of [[-1, -1], [1, -1], [0, 1]]) put({ u: cu + a * W * 0.3, v: cv + b * D * 0.24, w: 25, d: 25, f: fl + 5 - ((a + b + 3) % 3), col, side, ty: 2, sh: 'cross', r: q });
        else for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) { const r = H(bi * 3 + a, bj * 3 + b, 6); if (r < 0.08) continue; put({ u: cu + (a - 0.5) * W / 2 + (r - 0.5) * 3, v: cv + (b - 0.5) * D * 0.56, w: W / 2 * 0.86, d: 12.5, f: fl - Math.floor(r * 4), col, side, ty: 2, sh: q < 0.24 && b ? 'ell' : 'slab', r }); }
      } else if (h3 > 0.94) {                                             // 학교 — ㄴ자 교사와 운동장
        put({ v: cv - D * 0.32, w: W * 0.84, d: 13, f: 4 + (h > 0.5), col: pick(['#e3d9c4', '#d8cfc0', '#cfd8d6'], h), ty: 0, r: h }); put({ u: cu - W * 0.36, v: cv - D * 0.05, w: 13, d: D * 0.4, f: 4, col: '#ddd2be', ty: 0, r: h });
        put({ u: cu + W * 0.1, v: cv + D * 0.14, w: W * 0.66, d: D * 0.5, f: 0, z: 0.5, col: h > 0.4 ? '#5f8f5a' : '#c2a67e', ty: 3, sh: 'pad' });
      } else if (rim > 0.72 && H(bi, bj, 7) < 0.3) {                      // 공장 · 창고 · 큰 마트
        const col = pick(['#5f86a8', '#c8cccb', '#7b9a86', '#b7bfc4'], h); put({ v: cv - D * 0.1, w: W * 0.8, d: D * 0.56, f: 0, z: 9 + 4 * h, col, ty: 3, sh: 'saw' }); put({ u: cu - W * 0.26, v: cv + D * 0.36, w: W * 0.3, d: 10, f: 3, col: '#d8d6cd', ty: 0, r: h }); if (h > 0.6) put({ u: cu + W * 0.43, v: cv + D * 0.3, w: 3.4, d: 3.4, f: 0, z: 32, col: '#c9c3ba', ty: 3, sh: 'stack' });
      } else {                                                            // 낮은 집 · 상가 · 빌라
        const nx = 5, ny = 3, tall = p > 0.2 ? 4 : 0; for (let a = 0; a < nx; a++) for (let b = 0; b < ny; b++) {
          const r = H(bi * 9 + a, bj * 9 + b, 8), r2 = H(bi * 9 + a, bj * 9 + b, 12); if (r < 0.12) continue; const o = { u: cu - W / 2 + (a + 0.5) * W / nx, v: cv - D / 2 + (b + 0.5) * D / ny, w: W / nx * (0.62 + 0.22 * r), d: D / ny * (0.62 + 0.12 * r2), r };
          if (a === 2 && b === 1 && h > 0.86) put(Object.assign(o, { w: 13, d: 17, f: 3, col: '#cdb9a4', ty: 0, sh: 'church' }));
          else if (lv < 2 && rim > 0.6 && r2 < 0.5) put(Object.assign(o, { w: 10, d: 9, f: 1 + (r > 0.6), col: pick(LOW, r), roof: pick(['#8d4f3f', '#5f6a72', '#4f6f8a', '#7a5a48'], r2), ty: 0, sh: 'gable' }));
          else put(Object.assign(o, { f: 2 + Math.floor(r * 3.4) + (tall && r2 > 0.5 ? tall + Math.floor(r2 * 4) : 0), col: pick(LOW, r), roof: pick(ROOF, r2), ty: tall && r2 > 0.5 ? 1 : 0 }));
        }
      }
    }
    return out;
  },

  /* ---------- 모양 ---------- */
  /** 굽는 붓 — 몸통은 body, 옥상 · 꾸밈은 det 에 모은다. 자리는 도시 좌표의 (u, v) 를 (ou, ov) 에 얹는다 */
  brush(c, t) {
    const E = HwyTerra.E, FH = this.FH, B = { ou: 0, ov: 0, g: 0, sd: 0, hi: -1e9, out: null, tx: t.x, ty: t.y, oz: t.oz }, PW = [3.4, 2.7, 4.2, 9, 1.9, 9];
    const W = (p) => { const u = B.ou + p[0], v = B.ov + p[1]; return [c.x - B.tx + c.c * u - c.sn * v, c.y - B.ty + c.sn * u + c.c * v]; };
    const rgb = (h) => { const r = parseInt(h.slice(1), 16); return [(r >> 16) & 255, (r >> 8) & 255, r & 255]; };
    const lit = (C, n, e) => e ? C : [0, 1, 2].map((k) => Math.min(255, (E.amb[k] * (0.72 + 0.28 * Math.max(0, n[2])) + E.sun[k] * Math.max(0, n[0] * E.W[0] + n[1] * E.W[1] + n[2] * E.W[2])) * C[k]));
    /** 위아래 다각형을 잇는 기둥. P · Q: 밑 · 위 꼭짓점, z: 땅에서의 높이, cols: 옆면마다 색(없으면 하나), cap: 지붕 색(false 면 없음). 5 갈래는 밤에 스스로 빛난다 */
    B.prism = (P, Q, z0, z1, col, ty, cap, cols, tys) => {
      let ar = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; ar += p[0] * q[1] - q[0] * p[1]; }
      if (ar < 0) { const s = Q === P; P = P.slice().reverse(); Q = s ? P : Q.slice().reverse(); }      // 늘 왼쪽으로 돈다 — 뒷면을 거르고 그리므로 거꾸로면 벽이 사라진다
      const n = P.length, a = P.map(W), b = Q === P ? a : Q.map(W), O = B.out, zz0 = B.g + z0 - B.oz, zz1 = B.g + z1 - B.oz, C0 = rgb(col); B.hi = Math.max(B.hi, B.g + z1);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, p = a[i], q = a[j], r = b[j], s = b[i], ex = q[0] - p[0], ey = q[1] - p[1], L = Math.hypot(ex, ey); if (L < 0.05 && Math.hypot(r[0] - s[0], r[1] - s[1]) < 0.05) continue;
        let nx = ey, ny = -ex, nz = 0; const h = zz1 - zz0; if (Q !== P) { const mx = (r[0] + s[0] - p[0] - q[0]) / 2, my = (r[1] + s[1] - p[1] - q[1]) / 2; nx = ey * h; ny = -ex * h; nz = ex * my - ey * mx; } const l = Math.hypot(nx, ny, nz) || 1;
        const T = tys ? tys[i % tys.length] : ty, g = B.inn ? -1 / l : 1 / l, li = lit(cols ? rgb(cols[i % cols.length]) : C0, [nx * g, ny * g, nz * g], T === 5), k = T === 3 || T === 5 ? 0 : Math.max(1, Math.round(L / PW[T])), s0 = B.sd * 8 + i * 19, v0 = z0 / FH, v1 = z1 / FH;
        const V = [[p, zz0, 0, v0], [q, zz0, k, v0], [r, zz1, k, v1], [p, zz0, 0, v0], [r, zz1, k, v1], [s, zz1, 0, v1]]; if (B.inn) V.reverse();
        for (const [o, z, x, y] of V) O.push(o[0], o[1], z, li[0], li[1], li[2], T, s0 + x, y);
      }
      if (cap === false) return; const li = lit(cap ? rgb(cap) : C0.map((v) => v * 0.64), [0, 0, 1], ty === 5);
      for (let i = 1; i + 1 < n; i++) for (const o of [b[0], b[i], b[i + 1]]) O.push(o[0], o[1], zz1, li[0], li[1], li[2], ty === 5 ? 5 : 3, 0, 0);
    };
    /** 안쪽에서 보이는 면 (경기장 관중석) */
    B.inside = (...a) => { B.inn = true; B.prism(...a); B.inn = false; };
    B.rect = (w, d, x, y) => [[(x || 0) - w / 2, (y || 0) - d / 2], [(x || 0) + w / 2, (y || 0) - d / 2], [(x || 0) + w / 2, (y || 0) + d / 2], [(x || 0) - w / 2, (y || 0) + d / 2]];
    B.ngon = (a, b, n, x, y, r) => { const L = []; for (let i = 0; i < n; i++) { const t = (i + (r == null ? 0.5 : r)) / n * TAU; L.push([(x || 0) + Math.cos(t) * a, (y || 0) + Math.sin(t) * b]); } return L; };
    B.oct = (w, d, k) => { const a = w / 2, b = d / 2, e = Math.min(w, d) * k; return [[-a + e, -b], [a - e, -b], [a, -b + e], [a, b - e], [a - e, b], [-a + e, b], [-a, b - e], [-a, -b + e]]; };
    B.box = (w, d, z0, z1, col, ty, cap, x, y) => { const P = B.rect(w, d, x, y); B.prism(P, P, z0, z1, col, ty, cap); };
    B.tube = (r, z0, z1, col, ty, cap, n, x, y, r2) => { const P = B.ngon(r, r, n || 12, x, y); B.prism(P, r2 == null ? P : B.ngon(r2, r2, n || 12, x, y), z0, z1, col, ty, cap); };
    return B;
  },
  /** 건물 한 채. body · det 두 묶음에 나눠 적는다 */
  shape(B, L, body, det) {
    const FH = this.FH, { w, d, f, col, ty, r = 0.5 } = L, h = L.z || f * FH, P = B.rect(w, d), T = (o) => { B.out = o; }; T(body);
    const roof = (w2, d2, z) => { T(det); const a = Math.min(9, w2 * 0.34), b = Math.min(8, d2 * 0.5); B.box(a, b, z, z + 4.4, '#b4b2ab', 3); if (r > 0.45) B.box(a * 0.5, b * 0.6, z, z + 2.4, '#8f9698', 3, undefined, w2 * 0.3, -d2 * 0.2); T(body); };
    const beacon = (z, x) => { T(det); B.box(1.6, 1.6, z, z + 1.6, '#ff3b2a', 5, undefined, x || 0, 0); T(body); };
    let z0 = -5; if (L.pod) { B.box(L.pod[0], L.pod[1], -5, L.pod[2] * FH + 1.4, '#b7b1a5', 1); z0 = L.pod[2] * FH + 1.4; }
    switch (L.sh) {
      case 'pad': B.box(w, d, -5, h, col, 3, col); return;
      case 'stack': B.tube(1.9, -5, h, col, 3, '#55504a', 8, 0, 0, 1.3); return;
      case 'saw': { B.box(w, d, -5, h - 2, col, 3, col); T(det); const n = 5; for (let i = 0; i < n; i++) { const x0 = -w / 2 + i * w / n, x1 = x0 + w / n, y = d / 2; B.prism([[x0, -y], [x1, -y], [x1, y], [x0, y]], [[x0 + 0.1, -y], [x0 + 0.2, -y], [x0 + 0.2, y], [x0 + 0.1, y]], h - 2, h + 2.2, i % 2 ? col : '#d5d9d8', 3, false); } return; }
      case 'gable': B.prism(P, P, -3, h, col, ty, false); B.prism(B.rect(w * 1.12, d * 1.16), B.rect(w * 1.12, 0.2), h, h + d * 0.36, L.roof, 3, false); return;
      case 'church': B.prism(P, P, -5, h, col, 0, false); B.prism(P, B.rect(0.2, d), h, h + 5, '#6a5148', 3, false); B.out = det; B.box(4.6, 4.6, -5, h + 9, col, 3, undefined, 0, -d / 2); B.prism(B.rect(4.6, 4.6, 0, -d / 2), B.rect(0.3, 0.3, 0, -d / 2), h + 9, h + 19, '#5a6a70', 3, false); B.box(0.5, 0.5, h + 18, h + 23, '#ff3a30', 5, undefined, 0, -d / 2); B.box(2.6, 0.5, h + 20.6, h + 21.2, '#ff3a30', 5, undefined, 0, -d / 2); return;
      case 'cross': { B.box(w, d * 0.52, -5, h, col, ty); B.box(w * 0.5, d, -5, h + 2.6, col, ty); if (L.side) { T(det); B.box(w * 1.004, 4, -5, h + 1.2, L.side, 3); } T(det); B.box(w * 0.3, d * 0.3, h + 2, h + 8, '#c9c7c0', 3); if (f > 34) beacon(h + 8); return; }
      case 'slab': case 'ell': {      // 판상형 — 옆벽은 창 없이 단지 색
        const S = [col, L.side], Y = [ty, 3]; B.prism(P, P, -5, h, col, ty, undefined, S, Y); if (L.sh === 'ell') B.box(12.5, 26, -5, h - FH * 2, col, ty, undefined, -w / 2 + 6.3, -18);
        T(det); for (const x of [-0.27, 0.27]) B.box(6, 6.4, h, h + 4.6, '#c4c1b8', 3, undefined, x * w, 0); B.box(w * 0.96, 0.7, h, h + 1.3, L.side, 3, undefined, 0, -d / 2 + 0.4); return; }
      case 'step': { const a = h * 0.55, b = h * 0.82; B.box(w, d, z0, a, col, ty); B.box(w * 0.8, d * 0.8, a, b, col, ty); B.box(w * 0.56, d * 0.56, b, h, col, ty); roof(w * 0.56, d * 0.56, h); if (f > 34) { T(det); B.tube(0.7, h, h + 24, '#c9ccce', 3, undefined, 4, 0, 0, 0.2); beacon(h + 24); } return; }
      case 'crown': { B.prism(P, P, z0, h, col, ty); T(det); const e = 1; for (const [x, y, a, b] of [[0, -d / 2 + e / 2, w, e], [0, d / 2 - e / 2, w, e], [-w / 2 + e / 2, 0, e, d], [w / 2 - e / 2, 0, e, d]]) B.box(a, b, h, h + 7, col, 3, undefined, x, y); B.box(w * 0.4, d * 0.4, h, h + 5, '#9aa0a2', 3); B.box(w * 1.01, 0.6, h + 4.6, h + 5.6, '#fff0c8', 5, undefined, 0, -d / 2); if (f > 34) beacon(h + 7, w / 2 - 1); return; }
      case 'oct': { const Q = B.oct(w, d, 0.24); B.prism(Q, Q, z0, h, col, ty); roof(w * 0.7, d * 0.7, h); if (f > 34) beacon(h + 4.4); return; }
      case 'taper': { const Q = B.oct(w, d, 0.12), R = B.oct(w * 0.68, d * 0.68, 0.2); B.prism(Q, R, z0, h, col, ty); T(det); B.prism(R, B.oct(w * 0.4, d * 0.1, 0.1), h, h + 11, '#cfd6da', 3); if (f > 34) beacon(h + 11); return; }
      case 'fin': { B.prism(P, P, z0, h, col, ty); B.box(w * 0.2, d * 1.08, z0, h + 9, '#d6d8d6', 3); roof(w * 0.6, d, h); if (f > 34) beacon(h + 9); return; }
      default: B.prism(P, P, z0, h, col, ty, L.roof); if (ty === 1 || ty === 4) roof(w, d, h);
    }
  },
  /** 랜드마크 — 가운데가 (0, 0) */
  landmark(B, k, r) {
    const FH = this.FH, W = '#e4e6e4';
    if (k === 'spire') {      // 초고층 탑 — 위로 갈수록 가늘어지다 끝이 둘로 갈라진다
      const H = 430 + 110 * r, Z = [0, 0.18, 0.4, 0.62, 0.82, 0.93], S = [66, 63, 57, 48, 37, 29]; B.box(170, 120, -6, 34, '#b9c1c4', 4, '#8c9494'); B.prism(B.oct(170, 120, 0.05), B.oct(150, 104, 0.05), 34, 40, '#8f9a9c', 3);
      for (let i = 0; i < 5; i++) B.prism(B.oct(S[i], S[i], 0.2), B.oct(S[i + 1], S[i + 1], 0.2), i ? Z[i] * H : 34, Z[i + 1] * H, '#9db7c6', 4);
      for (const s of [-1, 1]) { const P = [[s * 2.2, -13], [s * 14.5, -13], [s * 14.5, 13], [s * 2.2, 13]], Q = [[s * 2.2, -4], [s * 5.5, -4], [s * 5.5, 4], [s * 2.2, 4]]; B.prism(P, Q, Z[5] * H, H, '#c9dbe4', 4); B.box(1.2, 8, Z[5] * H, H - 3, '#fff2cf', 5, undefined, s * 1.8, 0); B.box(2, 2, H, H + 2.5, '#ff3b2a', 5, undefined, s * 4, 0); }
      for (const z of [0.4, 0.62, 0.82]) B.prism(B.oct(S[Z.indexOf(z)] + 0.8, S[Z.indexOf(z)] + 0.8, 0.2), B.oct(S[Z.indexOf(z)] + 0.6, S[Z.indexOf(z)] + 0.6, 0.2), z * H - 1.6, z * H + 0.6, '#ffe6b0', 5, false);
    } else if (k === 'obs') {      // 전망탑 — 둔덕 위 콘크리트 기둥, 원반 전망대, 붉고 흰 송신 기둥
      B.prism(B.ngon(88, 70, 20), B.ngon(44, 34, 20), -8, 26, '#5d7d4a', 3, '#6f8c58'); B.tube(26, 24, 34, '#d9d5ca', 1, '#aeb0aa', 20); B.tube(9, 26, 128, '#dcd9d0', 3, false, 16, 0, 0, 6);
      B.tube(8, 128, 136, '#cfd3d2', 3, false, 20, 0, 0, 20); B.tube(20, 136, 143, '#6f93a8', 4, false, 20); B.tube(21, 143, 144.6, '#ffe9b8', 5, false, 20); B.tube(21, 144.6, 150, W, 3, '#c4c8c8', 20, 0, 0, 14); B.tube(13, 150, 156, '#6f93a8', 4, '#c4c8c8', 16);
      for (let i = 0; i < 6; i++) B.tube(2.6 - i * 0.36, 156 + i * 14, 170 + i * 14, i % 2 ? '#e8e8e6' : '#c8402f', 3, undefined, 6, 0, 0, 2.3 - i * 0.36); B.box(2, 2, 240, 242.5, '#ff3b2a', 5);
    } else if (k === 'twin') {      // 쌍둥이 탑과 구름다리
      const f = 52 + Math.floor(r * 14), H = f * FH; B.box(150, 92, -6, 22, '#c0bdb3', 1, '#8f938f');
      for (const s of [-1, 1]) { const x = s * 40, P = B.ngon(19, 22, 12, x, 0), Q = B.ngon(14, 16, 12, x, 0); B.prism(P, P, 22, H * 0.78, '#8fb0b8', 4, '#a9b4b4'); B.prism(Q, Q, H * 0.78, H, '#8fb0b8', 4, '#a9b4b4'); B.prism(Q, B.ngon(0.6, 0.6, 12, x, 0), H, H + 30, '#d3dadb', 3, false); B.box(1.8, 1.8, H + 29, H + 31, '#ff3b2a', 5, undefined, x, 0); B.prism(B.ngon(19.5, 22.5, 12, x, 0), B.ngon(19.5, 22.5, 12, x, 0), H * 0.78 - 1.5, H * 0.78 + 0.6, '#ffe6b0', 5, false); }
      B.box(48, 9, H * 0.52, H * 0.52 + 9, '#cfd8da', 4, '#b9c2c4'); B.box(48, 9.4, H * 0.52 - 1, H * 0.52, '#ffe6b0', 5);
    } else if (k === 'gate') {      // 문 모양 빌딩
      const H = 128 + 40 * r; for (const s of [-1, 1]) B.prism(B.rect(34, 42, s * 42, 0), B.rect(30, 38, s * 38, 0), -6, H, '#c7ccca', 4, '#9ea4a2'); B.box(110, 38, H, H + 28, '#c7ccca', 4, '#8f9694'); B.box(50, 34, H - 1.4, H, '#ffe6b0', 5); B.box(24, 16, H + 28, H + 34, '#a9aeac', 3); B.box(1.8, 1.8, H + 34, H + 36, '#ff3b2a', 5);
    } else if (k === 'sail') {      // 돛 모양 빌딩 — 한쪽이 휘어 오른다
      const H = 190 + 70 * r, n = 9, X = (t) => 44 * Math.sqrt(Math.max(0, 1 - t * t * 0.96)); B.box(130, 80, -6, 16, '#c9c6bc', 1, '#949890');
      for (let i = 0; i < n; i++) { const a = i / n, b = (i + 1) / n, S = (t) => { const x = X(t), d = 17 * (1 - 0.35 * t); return [[-36, -d * 0.5], [-36 + x * 0.9, -d], [-36 + x * 1.7, 0], [-36 + x * 0.9, d], [-36, d * 0.5]]; }; B.prism(S(a), S(b), 16 + a * (H - 16), 16 + b * (H - 16), '#7fa9bd', 4, i === n - 1 ? '#b9c8cc' : false); }
      B.box(3, 20, 16, H + 26, '#e6e9e8', 3, undefined, -38, 0); B.box(1, 21, 20, H + 20, '#dff2ff', 5, undefined, -40, 0); B.box(1.8, 1.8, H + 26, H + 28, '#ff3b2a', 5, undefined, -38, 0);
    } else if (k === 'stadium') {      // 경기장 — 밖으로 벌어진 관중석 고리, 안으로 기운 지붕, 풀밭
      const n = 32, G = (a, b) => B.ngon(a, b, n); B.prism(G(112, 88), G(112, 88), -8, 0.6, '#b9b6ac', 3, '#b9b6ac'); B.prism(G(104, 80), G(118, 93), 0, 30, '#d9d7cf', 3, false, ['#e4e2da', '#b9c3c8']); B.prism(G(109.6, 85.2), G(110.8, 86.2), 12, 14.4, '#ffe6b0', 5, false); B.prism(G(118, 93), G(122, 97), 30, 34, W, 3, false); B.prism(G(122, 97), G(80, 56), 34, 41, '#eef0ee', 3, false); B.prism(G(80, 56), G(80, 56), 40, 41.2, '#fff4d6', 5, false);
      B.inside(G(70, 46), G(108, 84), 1.4, 28, '#6a8fae', 3, false, ['#5f86a8', '#c8d0d4', '#5f86a8']); B.inside(G(118, 93), G(80, 56), 30, 40, '#aeb6ba', 3, false); B.prism(B.rect(112, 72), B.rect(112, 72), 0, 1.6, '#4f9a4a', 3, '#57a551'); for (let i = 0; i < 4; i++) { const a = (i + 0.5) / 4 * TAU; B.tube(1.6, 0, 62, W, 3, undefined, 6, Math.cos(a) * 124, Math.sin(a) * 100, 0.8); B.box(1.6, 1.6, 62, 63.6, '#ff3b2a', 5, undefined, Math.cos(a) * 124, Math.sin(a) * 100); }
    } else if (k === 'dome') {      // 돔 경기장
      const n = 28, R = 72; B.tube(R + 6, -6, 12, '#cfccc2', 1, '#b4b6b1', n); for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI / 2, b = (i + 1) / 6 * Math.PI / 2; B.prism(B.ngon(R * Math.cos(a), R * Math.cos(a), n), B.ngon(Math.max(0.3, R * Math.cos(b)), Math.max(0.3, R * Math.cos(b)), n), 12 + 38 * Math.sin(a), 12 + 38 * Math.sin(b), '#edf0f0', 3, false, i % 2 ? ['#e2e7e9', '#f3f5f4'] : ['#f3f5f4', '#e2e7e9']); } B.tube(R + 6.3, 9.4, 10.8, '#ffe9b8', 5, false, n);
    } else {      // 시청 — 휜 유리 처마를 얹은 낮은 건물
      B.box(120, 30, -6, 26, '#cfd4d2', 4, '#9fa6a4', 0, 10); const n = 8; for (let i = 0; i < n; i++) { const a = i / n, b = (i + 1) / n, z = (t) => 40 + 16 * Math.sin(t * Math.PI), x = (t) => -66 + 132 * t; B.prism([[x(a), -26], [x(b), -26], [x(b), 28], [x(a), 28]], [[x(a), -26], [x(b), -26], [x(b), 28], [x(a), 28]], Math.min(z(a), z(b)) - 1, Math.max(z(a), z(b)), '#7fa9b4', 4, '#a9c4ca'); } B.box(14, 14, 26, 74, '#d9dcda', 1, undefined, 48, 14); B.box(1.5, 15, 60, 68, '#fff4d6', 5, undefined, 40.6, 14); for (const x of [-52, -26, 0, 26]) B.tube(1.2, -6, 42, W, 3, false, 6, x, -20);
    }
  },
  bake(t) {
    const gl = Render.gl, rd = this.rd, hg = rd.hg, c = t.c; t.oz = Math.round(t.lm ? t.lm.g : c.z); t.done = true;
    const B = this.brush(c, t), body = [], det = []; let lo = 1e9;
    if (t.lm) { const m = t.lm; B.ou = m.u; B.ov = m.v; B.g = m.g; B.sd = 40; B.out = body; lo = m.g; this.landmark(B, m.k, ihash(c.k + 99)); t.cut = null; }
    else {
      const L = this.lots(c, t).map((o) => (o.top = (o.z || o.f * this.FH), o)).sort((a, b) => b.top - a.top); t.cut = [0, 0]; let k = 0;
      for (const o of L) {
        while (k < 2 && o.top < [66, 24][k]) t.cut[k++] = body.length / 9;
        const x = c.x + c.c * o.u - c.sn * o.v, y = c.y + c.sn * o.u + c.c * o.v, e = Math.max(o.w, o.d) / 2, q = hg.proj(x, y); if (q.far < 620 && q.au < q.Eo + 45 + e) continue;
        if (rd.occupied0(x, y, 14 + e) || rd.icZone(x, y)) continue;
        const g = hg.zr(x, y); if (g < rd.waterZ + 1.5) continue;
        lo = Math.min(lo, g); B.ou = o.u; B.ov = o.v; B.g = g; B.sd = Math.floor(ihash(Math.round(x * 3) + Math.round(y * 5)) * 250); this.shape(B, o, body, det);
      }
      while (k < 2) t.cut[k++] = body.length / 9;
    }
    t.nB = body.length / 9; t.n = t.nB + det.length / 9; if (!t.n) return;
    const ab = new ArrayBuffer(t.n * 24), F = new Float32Array(ab), U = new Uint8Array(ab); let i = 0;
    for (const V of [body, det]) for (let o = 0; o < V.length; o += 9, i++) { F[i * 6] = V[o]; F[i * 6 + 1] = V[o + 1]; F[i * 6 + 2] = V[o + 2]; for (let k = 0; k < 4; k++) U[i * 24 + 12 + k] = clamp(V[o + 3 + k], 0, 255); F[i * 6 + 4] = V[o + 7]; F[i * 6 + 5] = V[o + 8]; }
    t.b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, t.b); gl.bufferData(gl.ARRAY_BUFFER, ab, gl.STATIC_DRAW);
    t.z = (lo + B.hi) / 2; t.r = Math.hypot(t.lm ? 135 : t.S * 0.75, (B.hi - lo) / 2) + 8;
  },
  prog() {
    if (this.P && this.tier === HwyTerra.tier) return this.P; this.tier = HwyTerra.tier; const L = HwyTerra.lite;
    const VS = 'attribute vec3 p;attribute vec4 c;attribute vec2 q;uniform vec3 o;uniform vec2 f;uniform vec2 d;uniform vec3 cR;uniform vec3 cU;uniform vec3 cF;varying vec4 v;varying vec2 u;varying vec3 c0;void main(){v=vec4(c.rgb/255.0,c.a);u=q;vec3 r=p+o;c0=vec3(dot(r,cR),dot(r,cU),dot(r,cF));gl_Position=vec4(c0.x*f.x,c0.y*f.y,d.x*c0.z+d.y,c0.z);}';
    // 창 — 갈래 0 낮은 집 · 1 업무(띠창) · 2 아파트(발코니) · 3 창 없음 · 4 유리벽(하늘을 비춘다) · 5 밤에 스스로 빛남. 멀어지면 창과 벽의 평균 색으로 섞어 어른거리지 않게
    const FS = (L ? '#define LITE\n#define LITEF\n' : '') + HW_GLSL.head + 'varying vec4 v;varying vec2 u;varying vec3 c0;uniform float night;' + HW_GLSL.sky +
      'float hs(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}' +
      'void main(){vec3 col=v.rgb;float ty=floor(v.a+0.5);if(ty>4.5)col*=0.85+0.55*night;else if(ty!=3.0&&u.y>0.0){float D=length(c0);vec2 g=fract(u),i=floor(u);bool gw=ty>3.5,ap=ty>1.5&&!gw,of=ty>0.5&&ty<1.5;float x0=gw?0.05:ap?0.10:of?0.05:0.25,x1=1.0-x0,y0=gw?0.10:of||ap?0.28:0.34,y1=gw?0.97:ap?0.86:of?0.90:0.80;' +
      'float m=step(x0,g.x)*step(g.x,x1)*step(y0,g.y)*step(g.y,y1),fa=smoothstep(gw?220.0:350.0,gw?800.0:1100.0,D);m=mix(m,(x1-x0)*(y1-y0),fa);vec3 gl=mix(vec3(0.20,0.25,0.30),sBot*0.7,of?0.45:0.2);if(gw)gl=mix(v.rgb*0.55,mix(sBot,sTop,clamp(0.35+c0.y/D*2.5,0.0,1.0))*(0.72+0.22*step(0.5,hs(i*0.37+3.0))),0.62);col=mix(col,gl*(1.0-night)+col*0.25*night,m*(gw?0.92:0.8));' +
      'if(night>0.0){float on=step(ap?0.52:of?0.62:gw?0.66:0.60,hs(i));on=mix(on,gw?0.30:0.38,smoothstep(1400.0,3200.0,D));col+=night*m*on*mix(vec3(1.0,0.78,0.45),vec3(0.85,0.92,1.0),step(gw?0.35:0.72,hs(i+7.3)))*(gw?0.6:0.85);}}gl_FragColor=vec4(fogged(col,c0),1.0);}';
    // 저사양의 낮 — 벽 색 · 유리 색 · 안개 · 창의 네모를 꼭짓점에서 다 셈해 두고, 픽셀은 창 안인지 밖인지만 본다. 밤에는 창마다 불빛이 달라야 해서 못 쓴다
    this.PE = null; if (HwyTerra.eco) this.PE = Render._prog(HW_GLSL.head + '#define LITE\n' + HW_GLSL.sky + VS.replace('varying vec4 v;varying vec2 u;varying vec3 c0;', 'varying vec4 v;varying vec4 gc;varying vec2 u;varying vec4 rc;').replace('v=vec4(c.rgb/255.0,c.a);u=q;', '').replace('c0=vec3', 'vec3 c0=vec3').replace(/\}$/,
      'vec3 k=c.rgb/255.0,G=k;float t=c.a;rc=t<0.5?vec4(0.25,0.75,0.34,0.80):t<1.5?vec4(0.05,0.95,0.28,0.90):t<2.5?vec4(0.10,0.90,0.28,0.86):vec4(0.05,0.95,0.10,0.97);' +
      'if(t<2.5)G=mix(k,mix(vec3(0.20,0.25,0.30),sBot*0.7,0.3),0.8);else if(t>3.5&&t<4.5)G=mix(k,mix(k*0.55,mix(sBot,sTop,0.35)*0.83,0.62),0.92);' +
      'vec4 g=fogv(c0);float av=(rc.y-rc.x)*(rc.w-rc.z);v=vec4(mix(k,g.rgb,g.a),av);gc=vec4(mix(G,g.rgb,g.a),smoothstep(260.0,900.0,length(c0)));u=q;}'),
      'precision mediump float;varying vec4 v;varying vec4 gc;varying highp vec2 u;varying vec4 rc;void main(){vec2 g=fract(u);float m=step(rc.x,g.x)*step(g.x,rc.y)*step(rc.z,g.y)*step(g.y,rc.w);gl_FragColor=vec4(mix(v.rgb,gc.rgb,mix(m,v.a,gc.a)),1.0);}');
    return this.P = Render._prog(L ? HwyTerra.fogVS(VS, 'c0') : VS, FS);
  },
  draw(gl, n, F, sc) {
    const rd = this.rd, R = Render, T = this.tiles; if (!T || !T.length || sc.inTunnel) return;
    const lim = sc.weather === 'rain' ? 1700 : HwyTerra.eco ? 4200 : 7000, t1 = performance.now() + (this.first ? 60 : 4), L = [], N = []; this.first = false;
    for (const t of T) {
      const dx = t.x - R.cx, dy = t.y - R.cy, dz = t.z - R.cz, d = Math.hypot(dx, dy, dz) - t.r; if (d > lim) { if (t.b && d > lim + 2500) { gl.deleteBuffer(t.b); t.b = null; t.done = false; } continue; }      // 지나온 도시는 비운다
      const z = dx * R.fx + dy * R.fy + dz * R.fz, x = dx * R.rx + dy * R.ry + dz * R.rz, kx = R.W / 2 / R.focal; if (z < -t.r || Math.abs(x) > Math.max(0, z) * kx + t.r * Math.hypot(1, kx)) continue;
      t.d = d; if (!t.done) N.push(t); else if (t.b) L.push(t);
    }
    // 아직 안 구운 칸 — 랜드마크와 가까운 것부터, 한 프레임에 조금씩
    if (N.length) { N.sort((a, b) => a.d - (a.lm ? 1e5 : 0) - b.d + (b.lm ? 1e5 : 0)); for (const t of N) { if (performance.now() > t1) break; this.bake(t); if (t.b) L.push(t); } }
    if (!L.length) return; L.sort((a, b) => a.d - b.d); this.list = L;
    this.prog(); const day = sc.timeOfDay !== 'night' && sc.timeOfDay !== 'dusk';
    gl.enable(gl.CULL_FACE); gl.frontFace(gl.CCW); gl.cullFace(gl.BACK); this.pass(gl, n, F, sc, day && this.PE || this.P, L);
    gl.disable(gl.CULL_FACE);
  },
  pass(gl, n, F, sc, P, L) {
    const R = Render, U = (k) => R._uni(P, k), W = gl.canvas.width, H = gl.canvas.height; gl.useProgram(P); HwyTerra.uniEnv(P);
    gl.uniform2f(U('f'), R.focal / (W / 2), R.focal / (H / 2)); gl.uniform2f(U('d'), (F + n) / (F - n), -2 * F * n / (F - n)); gl.uniform1f(U('night'), sc.timeOfDay === 'night' ? 1 : sc.timeOfDay === 'dusk' ? 0.55 : 0);
    gl.uniform3f(U('cR'), R.rx, R.ry, R.rz); gl.uniform3f(U('cU'), R.ux, R.uy, R.uz); gl.uniform3f(U('cF'), R.fx, R.fy, R.fz);
    const A = P._al || (P._al = ['p', 'c', 'q'].map((k) => gl.getAttribLocation(P, k))); for (let a = 0; a < 6; a++) if (!A.includes(a)) gl.disableVertexAttribArray(a); for (const a of A) if (a >= 0) gl.enableVertexAttribArray(a);
    const E = HwyTerra.eco;
    for (const t of L) {
      const [near, mid, far] = !E ? [1500, 2700, 5200] : t.c.lv === 2 ? [150, 420, 1200] : [260, 700, 1800];      // 옥상 꾸밈 · 낮은 집 · 중간 높이를 차례로 던다. 대도시는 앞줄이 뒤를 가려 일찍 던다
      gl.uniform3f(U('o'), t.x - R.cx, t.y - R.cy, t.oz - R.cz); gl.bindBuffer(gl.ARRAY_BUFFER, t.b);
      gl.vertexAttribPointer(A[0], 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(A[1], 4, gl.UNSIGNED_BYTE, false, 24, 12); gl.vertexAttribPointer(A[2], 2, gl.FLOAT, false, 24, 16);
      const m = !t.cut || t.d < near ? t.n : t.d < mid ? t.nB : t.cut[t.d < far ? 1 : 0]; if (m) gl.drawArrays(gl.TRIANGLES, 0, m);
    }
  },
};
