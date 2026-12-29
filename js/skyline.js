/* =============================================================================
   skyline.js — 고속도로에서 보이는 도시

   나들목 너머(없으면 평평한 들)에 시가지를 놓는다. 가운데는 업무 빌딩, 둘레는 판상형 아파트 단지, 바깥은 낮은 집과 공장.
   땅은 terrain.js 가 이 표(rd.cities)를 보고 완만하게 고르고, 길 바닥(격자)은 땅 셰이더가 그린다.
   건물은 300 m 칸마다 한 덩이로 구워 GPU 에 두고, 창문은 셰이더가 층 · 칸 자리로 그린다 — 밤에는 창마다 켜지고 꺼진다.
   ★ 길 · 시설 · 램프 자리에는 짓지 않는다(rd.occupied · 본선에서 45 m).
   ========================================================================== */

const HwyCity = {
  BX: 108, BY: 84, ST: 9,                          // 구획 가로 · 세로 (길 가운데에서 가운데까지) · 길 반폭
  /** 도시 자리 고르기 — 나들목마다 하나, 그리고 비는 구간이 길면 더. hwyfx.js levelPads 가 부른다 */
  plan(rd, sites, T) {
    const C = [], spots = [], base = (x, y) => T(x, y);
    for (const s of sites) if (s.inf.type === 'ic' && (!s.G.three || s.corr.dir === s.G.sd)) spots.push([s.corr.roadS(s.s + 450 * 1), s.corr.dir, 1]);
    for (let s = 1500; s < rd.len - 1200; s += 700) for (const d of [1, -1]) spots.push([s, d, 0]);
    const score = (s, d, off, R) => {
      const g = rd.at(s), nx = Math.sin(g.hdg) * d, ny = -Math.cos(g.hdg) * d, x = g.x + nx * off, y = g.y + ny * off; let sum = 0, sq = 0, n = 0, wet = 0;
      for (let a = 0; a < 16; a++) for (const q of [0.35, 0.8]) { const z = base(x + Math.cos(a / 16 * TAU) * R * q, y + Math.sin(a / 16 * TAU) * R * q); sum += z; sq += z * z; n++; if (z < rd.waterZ + 1) wet++; }
      const m = sum / n; return { x, y, z: m, sd: Math.sqrt(Math.max(0, sq / n - m * m)), wet: wet / n, hdg: g.hdg, s, rz: g.z };
    };
    const far = (x, y, d) => C.every((c) => Math.hypot(c.x - x, c.y - y) > d);
    // 휘는 본선이 도시를 뚫고 지나지 않게 — 가운데에서 본선까지 가장 가까운 거리
    const clear = (x, y) => { let b = 1e18; for (let i = 0; i < rd.n; i += 12) { const d = (rd.X[i] - x) ** 2 + (rd.Y[i] - y) ** 2; if (d < b) b = d; } return Math.sqrt(b); };
    const cand = [];
    for (const [s, d, ic] of spots) {
      const r = ihash(Math.round(s) * 13 + d * 7 + rd.seed), R = ic ? 620 + 380 * r : 360 + 420 * r;
      for (const off of ic ? [R * 0.7 + 330, R * 0.7 + 420] : [R * 0.72 + 150]) { const q = score(s, d, off, R); cand.push(Object.assign(q, { R, ic, w: q.sd + q.wet * 60 + Math.abs(q.z - q.rz) * 0.35 - (ic ? 22 : 0) })); }
    }
    cand.sort((a, b) => a.w - b.w);
    const max = Math.max(3, Math.round(rd.len / 6500));
    for (const q of cand) {
      if (C.length >= max || q.w > 34) break;
      if (!far(q.x, q.y, 4200) || clear(q.x, q.y) < q.R * 0.62) continue;
      const a = q.hdg + (ihash(Math.round(q.x)) - 0.5) * 0.5;
      C.push({ x: q.x, y: q.y, z: Math.max(q.z, rd.waterZ + 5), R: q.R, c: Math.cos(a), sn: Math.sin(a), a, k: Math.round(q.x) * 31 + Math.round(q.y) });
    }
    return rd.cities = C;
  },
  /** 시가지 정도 0 ~ 1 — 둘레는 들쭉날쭉 */
  w(rd, x, y) {
    let k = 0; for (const c of rd.cities || []) { const dx = x - c.x, dy = y - c.y, d = Math.hypot(dx, dy); if (d > c.R * 1.5) continue; const a = Math.atan2(dy, dx), R = c.R * (1 + 0.14 * Math.sin(a * 3 + c.k) + 0.08 * Math.sin(a * 7 + c.k * 2)); k = Math.max(k, 1 - smoothstep((d / R - 0.86) / 0.22)); } return k;
  },
  /** 땅 고르기 — 시가지 안의 기복을 1/5 로 */
  grade(rd, x, y, z) {
    for (const c of rd.cities || []) { const d = Math.hypot(x - c.x, y - c.y); if (d > c.R * 1.75) continue; const k = 1 - smoothstep((d / c.R - 0.95) / 0.75); z = lerp(z, c.z + (z - c.z) * 0.2, k); } return z;
  },

  /* ---------- 건물 ---------- */
  sync(rd, env) {
    if (this.rd === rd && this.env === env) return; const gl = Render.gl;
    for (const t of this.tiles || []) if (t.b) gl.deleteBuffer(t.b);
    this.rd = rd; this.env = env; this.tiles = [];
    const S = 324;
    for (const c of rd.cities || []) for (let i = -Math.ceil(c.R * 1.15 / S); i < c.R * 1.15 / S; i++) for (let j = -Math.ceil(c.R * 1.15 / S); j < c.R * 1.15 / S; j++) {
      const u = (i + 0.5) * S, v = (j + 0.5) * S; if (Math.hypot(u, v) > c.R * 1.15 + S * 0.7) continue;
      this.tiles.push({ c, i, j, S, x: c.x + c.c * u - c.sn * v, y: c.y + c.sn * u + c.c * v, z: c.z + 30, r: S * 0.72 + 45 });
    }
  },
  /** 한 칸의 건물들 → [u, v, 가로, 세로, 층, 색, 갈래] (도시 좌표) */
  lots(c, t) {
    const { BX, BY, ST } = this, out = [], u0 = t.i * t.S, v0 = t.j * t.S, H = (a, b, k) => ihash(a * 7919 + b * 104729 + k * 1299709 + c.k);
    const WALL = ['#e9e6dc', '#dcd8cc', '#eceae6', '#d8dde0'], LOW = ['#c9b79c', '#d6cfc0', '#b98d6f', '#cfd4d6', '#a9785c'], OFF = ['#7f97a8', '#93a3ab', '#5f7585', '#b7bfc2', '#a99f8f'];
    for (let bi = Math.floor(u0 / BX); bi * BX < u0 + t.S; bi++) for (let bj = Math.floor(v0 / BY); bj * BY < v0 + t.S; bj++) {
      const cu = (bi + 0.5) * BX, cv = (bj + 0.5) * BY; if (cu < u0 || cu >= u0 + t.S || cv < v0 || cv >= v0 + t.S) continue;      // 구획은 가운데가 든 칸에
      const x = c.x + c.c * cu - c.sn * cv, y = c.y + c.sn * cu + c.c * cv, k = this.w(this.rd, x, y); if (k < 0.55) continue;
      const d = Math.hypot(cu, cv) / c.R, h = H(bi, bj, 1), W = BX - ST * 2 - 6, D = BY - ST * 2 - 6;
      const core = d < 0.24 + 0.08 * (h - 0.5), apt = !core && H(Math.floor(bi / 2), Math.floor(bj / 2), 2) < (d < 0.75 ? 0.62 : 0.3);
      if (H(bi, bj, 3) < 0.07) continue;                                  // 공원 · 운동장
      if (core) {
        const nx = 2 + (h > 0.5), wx = W / nx;
        for (let a = 0; a < nx; a++) for (let b = 0; b < 2; b++) { const r = H(bi * 5 + a, bj * 5 + b, 4), f = Math.round((c.R > 560 ? 9 : 6) + r * r * (c.R > 560 ? 30 : 12)); out.push([cu - W / 2 + (a + 0.5) * wx, cv + (b - 0.5) * D / 2, wx * (0.62 + 0.25 * r), D / 2 * 0.8, f, OFF[Math.floor(r * 97) % OFF.length], 1]); }
      } else if (apt) {                                                   // 판상형 아파트 — 같은 단지는 층수 · 색이 비슷하다
        const q = H(Math.floor(bi / 2), Math.floor(bj / 2), 5), fl = Math.round(13 + q * 15), col = WALL[Math.floor(q * 41) % WALL.length];
        for (let b = 0; b < 2; b++) for (let a = 0; a < 2; a++) { const r = H(bi * 3 + a, bj * 3 + b, 6); if (r < 0.1) continue; out.push([cu + (a - 0.5) * W / 2 + (r - 0.5) * 3, cv + (b - 0.5) * D * 0.56, W / 2 * 0.86, 12, fl - Math.floor(r * 4), col, 2]); }
      } else if (d > 0.72 && H(bi, bj, 7) < 0.3) {                        // 공장 · 창고
        out.push([cu, cv, W * 0.8, D * 0.62, 2.6, ['#5f86a8', '#c8cccb', '#7b9a86'][Math.floor(h * 31) % 3], 3]);
      } else {                                                            // 낮은 집
        const nx = 5, ny = 3; for (let a = 0; a < nx; a++) for (let b = 0; b < ny; b++) { const r = H(bi * 9 + a, bj * 9 + b, 8); if (r < 0.14) continue; out.push([cu - W / 2 + (a + 0.5) * W / nx, cv - D / 2 + (b + 0.5) * D / ny, W / nx * (0.6 + 0.2 * r), D / ny * 0.68, 2 + Math.floor(r * 3.4) + (d < 0.5 && r > 0.8 ? 3 : 0), LOW[Math.floor(r * 131) % LOW.length], 0]); }
      }
    }
    return out;
  },
  bake(t) {
    const gl = Render.gl, rd = this.rd, hg = rd.hg, c = t.c, L = this.lots(c, t), V = []; let lo = 1e9, hi = -1e9; t.oz = Math.round(c.z);
    const E = HwyTerra.E, FH = 3.0;
    for (const lowPass of [0, 1]) {                    // 높은 것 먼저 — 멀리서는 앞부분만 그린다
      for (const [u, v, w, d, f, col, ty] of L) {
        if ((f < 6) !== !!lowPass) continue;
        const x = c.x + c.c * u - c.sn * v, y = c.y + c.sn * u + c.c * v, q = hg.proj(x, y); if (q.far < 620 && q.au < q.Eo + 45 + w / 2) continue;
        if (rd.occupied0 && (rd.occupied0(x, y, 14 + w / 2) || rd.icZone(x, y))) continue;
        const g = hg.zr(x, y); if (g < rd.waterZ + 1.5) continue;
        const h = f * FH + (ty === 3 ? 2 : 0), r = parseInt(col.slice(1), 16), C = [(r >> 16) & 255, (r >> 8) & 255, r & 255], sd = Math.floor(ihash(Math.round(x * 3) + Math.round(y * 5)) * 250), z0 = g - 5 - t.oz, z1 = g + h - t.oz;
        lo = Math.min(lo, g); hi = Math.max(hi, g + h);
        const P = (a, b) => [x - t.x + c.c * a * w / 2 - c.sn * b * d / 2, y - t.y + c.sn * a * w / 2 + c.c * b * d / 2];
        const face = (p, q2, n, len) => {                // 벽 — uv: 가로 칸 · 층
          const li = [0, 1, 2].map((k) => clamp((E.amb[k] * 0.72 + E.sun[k] * Math.max(0, n[0] * E.W[0] + n[1] * E.W[1])) * C[k], 0, 255)), nb = ty === 3 ? 0 : Math.max(1, Math.round(len / (ty === 2 ? 4.2 : ty === 1 ? 2.6 : 3.4))), s0 = sd * 8;
          for (const [o, z, a, b] of [[p, z0, 0, -5 / FH], [q2, z0, nb, -5 / FH], [q2, z1, nb, f], [p, z0, 0, -5 / FH], [q2, z1, nb, f], [p, z1, 0, f]]) V.push(o[0], o[1], z, li[0], li[1], li[2], ty === 2 && nb < 5 ? 3 : ty, s0 + a, b);
        };
        const A = P(-1, -1), B = P(1, -1), G = P(1, 1), H = P(-1, 1);
        face(A, B, [c.sn, -c.c], w); face(B, G, [c.c, c.sn], d); face(G, H, [-c.sn, c.c], w); face(H, A, [-c.c, -c.sn], d);
        const T = ty === 3 ? C : [C[0] * 0.62, C[1] * 0.62, C[2] * 0.6], li = [0, 1, 2].map((k) => clamp((E.amb[k] + E.sun[k] * E.W[2]) * T[k], 0, 255));
        for (const o of [A, B, G, A, G, H]) V.push(o[0], o[1], z1, li[0], li[1], li[2], 3, 0, 0);
        if (ty > 0 && ty < 3) {                          // 옥탑 · 승강기실
          const sv = [w, d], ww = Math.min(8, w * 0.3), dd = Math.min(7, d * 0.55), a2 = ww / w, b2 = dd / d, zt = z1 + 4.2, Q = [P(-a2, -b2), P(a2, -b2), P(a2, b2), P(-a2, b2)]; void sv; hi = Math.max(hi, g + h + 4.2);
          for (let k = 0; k < 4; k++) { const p = Q[k], q3 = Q[(k + 1) % 4], m = 0.62 + 0.14 * (k & 1); for (const [o, z] of [[p, z1], [q3, z1], [q3, zt], [p, z1], [q3, zt], [p, zt]]) V.push(o[0], o[1], z, li[0] * m * 1.5, li[1] * m * 1.5, li[2] * m * 1.5, 3, 0, 0); }
          for (const o of [Q[0], Q[1], Q[2], Q[0], Q[2], Q[3]]) V.push(o[0], o[1], zt, li[0] * 1.2, li[1] * 1.2, li[2] * 1.2, 3, 0, 0);
        }
      }
      if (!lowPass) t.nT = V.length / 9;
    }
    t.n = V.length / 9; t.done = true; if (!t.n) return;
    const ab = new ArrayBuffer(t.n * 24), F = new Float32Array(ab), U = new Uint8Array(ab);
    for (let i = 0; i < t.n; i++) { const o = i * 9; F[i * 6] = V[o]; F[i * 6 + 1] = V[o + 1]; F[i * 6 + 2] = V[o + 2]; for (let k = 0; k < 4; k++) U[i * 24 + 12 + k] = clamp(V[o + 3 + k], 0, 255); F[i * 6 + 4] = V[o + 7]; F[i * 6 + 5] = V[o + 8]; }
    t.b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, t.b); gl.bufferData(gl.ARRAY_BUFFER, ab, gl.STATIC_DRAW);
    t.z = (lo + hi) / 2; t.r = Math.hypot(t.S * 0.75, (hi - lo) / 2) + 8;
  },
  prog() {
    if (this.P && this.tier === HwyTerra.tier) return this.P; this.tier = HwyTerra.tier; const L = HwyTerra.lite;
    const VS = 'attribute vec3 p;attribute vec4 c;attribute vec2 q;uniform vec3 o;uniform vec2 f;uniform vec2 d;uniform vec3 cR;uniform vec3 cU;uniform vec3 cF;varying vec4 v;varying vec2 u;varying vec3 c0;void main(){v=vec4(c.rgb/255.0,c.a);u=q;vec3 r=p+o;c0=vec3(dot(r,cR),dot(r,cU),dot(r,cF));gl_Position=vec4(c0.x*f.x,c0.y*f.y,d.x*c0.z+d.y,c0.z);}';
    // 창 — 갈래 0 낮은 집 · 1 업무(띠창) · 2 아파트(발코니) · 3 창 없음. 멀어지면 창과 벽의 평균 색으로 섞어 어른거리지 않게
    const FS = (L ? '#define LITE\n#define LITEF\n' : '') + HW_GLSL.head + 'varying vec4 v;varying vec2 u;varying vec3 c0;uniform float night;' + HW_GLSL.sky +
      'float hs(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}' +
      'void main(){vec3 col=v.rgb;if(v.a<2.5&&u.y>0.0){float D=length(c0);vec2 g=fract(u),i=floor(u);float x0=v.a>1.5?0.10:v.a>0.5?0.05:0.25,x1=1.0-x0,y0=v.a>0.5?0.28:0.34,y1=v.a>1.5?0.86:v.a>0.5?0.90:0.80;' +
      'float m=step(x0,g.x)*step(g.x,x1)*step(y0,g.y)*step(g.y,y1),fa=smoothstep(350.0,1100.0,D);m=mix(m,(x1-x0)*(y1-y0),fa);vec3 gl=mix(vec3(0.20,0.25,0.30),sBot*0.7,v.a>0.5&&v.a<1.5?0.45:0.2);col=mix(col,gl*(1.0-night)+col*0.25*night,m*0.8);' +
      'if(night>0.0){float on=step(v.a>1.5?0.52:v.a>0.5?0.62:0.60,hs(i));on=mix(on,0.38,smoothstep(1400.0,3200.0,D));col+=night*m*on*mix(vec3(1.0,0.78,0.45),vec3(0.85,0.92,1.0),step(0.72,hs(i+7.3)))*0.85;}}gl_FragColor=vec4(fogged(col,c0),1.0);}';
    return this.P = Render._prog(L ? HwyTerra.fogVS(VS, 'c0') : VS, FS);
  },
  draw(gl, n, F, sc) {
    const rd = this.rd, R = Render, T = this.tiles; if (!T || !T.length || sc.inTunnel) return;
    const lim = sc.weather === 'rain' ? 1700 : HwyTerra.eco ? 4200 : 7000, t1 = performance.now() + (this.first ? 60 : 4), L = []; this.first = false;
    for (const t of T) {
      const dx = t.x - R.cx, dy = t.y - R.cy, dz = t.z - R.cz, d = Math.hypot(dx, dy, dz) - t.r; if (d > lim) continue;
      const z = dx * R.fx + dy * R.fy + dz * R.fz, x = dx * R.rx + dy * R.ry + dz * R.rz, kx = R.W / 2 / R.focal; if (z < -t.r || Math.abs(x) > Math.max(0, z) * kx + t.r * Math.hypot(1, kx)) continue;
      if (!t.done) { if (performance.now() > t1) continue; this.bake(t); } if (t.b) { t.d = d; L.push(t); }
    }
    if (!L.length) return; L.sort((a, b) => a.d - b.d); this.list = L;
    const P = this.prog(), U = (k) => R._uni(P, k), W = gl.canvas.width, H = gl.canvas.height; gl.useProgram(P); HwyTerra.uniEnv(P);
    gl.uniform2f(U('f'), R.focal / (W / 2), R.focal / (H / 2)); gl.uniform2f(U('d'), (F + n) / (F - n), -2 * F * n / (F - n)); gl.uniform1f(U('night'), sc.timeOfDay === 'night' ? 1 : sc.timeOfDay === 'dusk' ? 0.55 : 0);
    gl.uniform3f(U('cR'), R.rx, R.ry, R.rz); gl.uniform3f(U('cU'), R.ux, R.uy, R.uz); gl.uniform3f(U('cF'), R.fx, R.fy, R.fz);
    const A = P._al || (P._al = ['p', 'c', 'q'].map((k) => gl.getAttribLocation(P, k))); for (let a = 0; a < 6; a++) if (!A.includes(a)) gl.disableVertexAttribArray(a); for (const a of A) if (a >= 0) gl.enableVertexAttribArray(a);
    const cut = HwyTerra.eco ? 800 : 2600;            // 이보다 멀면 낮은 집은 생략
    for (const t of L) {
      gl.uniform3f(U('o'), t.x - R.cx, t.y - R.cy, t.oz - R.cz); gl.bindBuffer(gl.ARRAY_BUFFER, t.b);
      gl.vertexAttribPointer(A[0], 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(A[1], 4, gl.UNSIGNED_BYTE, false, 24, 12); gl.vertexAttribPointer(A[2], 2, gl.FLOAT, false, 24, 16);
      gl.drawArrays(gl.TRIANGLES, 0, t.d > cut ? t.nT : t.n);
    }
  },
};
