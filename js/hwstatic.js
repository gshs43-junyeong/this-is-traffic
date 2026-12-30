/* =============================================================================
   hwstatic.js — 움직이지 않는 것(노면 · 표시 · 방호벽 · 교량 · 터널 · 표지 · 시설)을 한 번만 만들어 GPU 에 둔다

   ★ 예전에는 이 모두를 매 프레임 JS 로 다시 계산해 올렸다. 휴대폰에서는 그 계산이 한 장의 절반을 넘었다.
     그리는 코드(render.js strip · hwyfx.js 시설)는 그대로 두고, 카메라를 '원점에 놓인 단위 축'으로 바꿔 부르면
     다각형이 세계 좌표 그대로 버퍼에 쌓인다 — 그것을 조각마다 구워 둔다(Render.rec).
     거리에 따라 달라지던 표현은 조각마다 단계(LOD)를 두고, 화면을 따라 도는 것(등불 번짐 · 반사지)은 목록만 적어
     두었다가 그때그때 그린다.
   조각의 기준이 되는 빛(시간대 · 날씨)이나 노선이 바뀌면 모두 버리고 다시 굽는다.
   ========================================================================== */

const HwStatic = {
  items: null, ver: '', budget: 4,
  /** 정점 투명도 칸 = 200 + 층 × 8 + (노면이면 4). 층은 카메라 쪽으로 당기는 양이라 셰이더가 푼다 */
  prog() {
    if (this.pS && this.tier === HwyTerra.tier) return this.pS;
    const R = Render, L = HwyTerra.lite; this.tier = HwyTerra.tier;
    const VS = 'attribute vec3 p;attribute vec4 c;uniform vec3 o;uniform vec3 oW;uniform vec2 f;uniform vec2 d;uniform vec3 cR;uniform vec3 cU;uniform vec3 cF;varying vec4 v;varying vec3 c0;varying vec3 w;' +
      'void main(){float k=floor(c.a*255.0+0.5)-200.0;float ly=floor(k/8.0);v=vec4(c.rgb,k-ly*8.0>2.0?0.98824:1.0);vec3 r=p+o;c0=vec3(dot(r,cR),dot(r,cU),dot(r,cF))*(1.0-ly*0.0025);w=p+oW;gl_Position=vec4(c0.x*f.x,c0.y*f.y,d.x*c0.z+d.y,c0.z);}';
    this.pS = R._prog(L ? HwyTerra.fogVS(VS, 'c0') : VS, R.hwyFS());
    const TV = 'attribute vec3 p;attribute vec3 q;uniform vec3 o;uniform vec2 f;uniform vec2 d;uniform vec3 cR;uniform vec3 cU;uniform vec3 cF;uniform float pl;varying vec3 w;varying vec3 c0;void main(){w=q;vec3 r=p+o;c0=vec3(dot(r,cR),dot(r,cU),dot(r,cF))*(1.0-pl);gl_Position=vec4(c0.x*f.x,c0.y*f.y,d.x*c0.z+d.y,c0.z);}';
    this.pT = R._prog(L ? HwyTerra.fogVS(TV, 'c0') : TV, (L ? '#define LITE\n#define LITEF\n' : '') + HW_GLSL.head + 'varying vec3 w;varying vec3 c0;uniform sampler2D t;uniform float k;' + HW_GLSL.sky + 'void main(){vec4 c=texture2D(t,w.xy);gl_FragColor=vec4(fogged(c.rgb*k*w.z,c0),1.0);}');
    return this.pS;
  },
  /** 기록 — fn 이 부르는 그리기를 (원점 org 기준) 버퍼에 담아 온다. D: 이 조각을 보는 거리(표현 단계) */
  record(org, D, fn) {
    const R = Render, sv = {}, K = ['cx', 'cy', 'cz', 'rx', 'ry', 'rz', 'ux', 'uy', 'uz', 'fx', 'fy', 'fz', 'bOp', 'bTr', 'bMk', 'layer', 'grain'];
    for (const k of K) sv[k] = R[k];
    const mk = () => ({ p: new Float32Array(3 * 4096), c: new Uint8Array(4 * 4096), q: null, n: 0 });
    const S = this._scr || (this._scr = { op: mk(), tr: mk() }); S.op.n = S.tr.n = 0;
    R.cx = org[0]; R.cy = org[1]; R.cz = org[2]; R.rx = 1; R.ry = R.rz = 0; R.uy = 1; R.ux = R.uz = 0; R.fz = 1; R.fx = R.fy = 0;
    R.bOp = S.op; R.bTr = S.tr; R.layer = 0; R.grain = false;
    const rec = R.rec = { D, tex: [], marks: [], lamps: [], pools: [], cars: [] };
    try { fn(); } catch (e) { oops('굽기', e); } finally { R.rec = null; for (const k of K) R[k] = sv[k]; }
    const dim = rec.dim;      // 굴 안의 어둠 (tunnel.js dimmer). 새하얀 면은 등이라 그대로 둔다
    if (rec.tex.length > 1) rec.tex.sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);      // 같은 그림끼리 — 한 번에 그린다
    const gl = R.gl, out = { org, tex: rec.tex, marks: rec.marks, lamps: rec.lamps, pools: rec.pools, cars: rec.cars, n: S.op.n, b: null, tb: null, r: 1, c: [0, 0, 0] };
    // 공 — 시야 밖 조각을 거르는 데 쓴다
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], P = S.op.p;
    for (let i = 0; i < S.op.n; i++) for (let k = 0; k < 3; k++) { const v = P[i * 3 + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
    for (const t of rec.tex) for (const q of t.P) for (let k = 0; k < 3; k++) { const v = q[k] - org[k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
    if (hi[0] >= lo[0]) { out.c = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2 + org[k]); out.r = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2 + 1; }
    if (S.op.n && dim) for (let i = 0, C = S.op.c, P = S.op.p; i < S.op.n; i++) {
      const j = i * 4; if (C[j] + C[j + 1] + C[j + 2] === 765) continue;
      const k = dim(P[i * 3] + org[0], P[i * 3 + 1] + org[1], P[i * 3 + 2] + org[2]); const t = dim.tint; if (k === 1) continue;
      const r = C[j] * t[0], g = C[j + 1] * t[1], b = C[j + 2] * t[2], e = Math.min(k, Math.max(1, 246 / Math.max(r, g, b, 1))); C[j] = r * e; C[j + 1] = g * e; C[j + 2] = b * e;      // 가장 센 성분이 넘치기 전까지만 밝힌다 — 넘기면 색이 하얗게 날아간다
    }
    if (S.op.n) {
      const ab = new ArrayBuffer(S.op.n * 16), F = new Float32Array(ab), U = new Uint8Array(ab), C = S.op.c;
      for (let i = 0; i < S.op.n; i++) { F[i * 4] = P[i * 3]; F[i * 4 + 1] = P[i * 3 + 1]; F[i * 4 + 2] = P[i * 3 + 2]; U[i * 16 + 12] = C[i * 4]; U[i * 16 + 13] = C[i * 4 + 1]; U[i * 16 + 14] = C[i * 4 + 2]; U[i * 16 + 15] = C[i * 4 + 3]; }
      out.b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, out.b); gl.bufferData(gl.ARRAY_BUFFER, ab, gl.STATIC_DRAW);
    }
    if (rec.tex.length) {
      const F = new Float32Array(rec.tex.length * 36), UV0 = [[0, 1], [1, 1], [1, 0], [0, 0]]; let j = 0;
      for (const t of rec.tex) for (const i of [0, 1, 2, 0, 2, 3]) { const UV = t.uv || UV0; F[j++] = t.P[i][0] - org[0]; F[j++] = t.P[i][1] - org[1]; F[j++] = t.P[i][2] - org[2]; F[j++] = UV[i][0]; F[j++] = UV[i][1]; F[j++] = dim ? (t.lit && t.lit[i]) || Math.max(Math.min(1.1, dim(...t.P[i]) * HwyTunnel.wash(t.key) * (t.mul ? t.mul[i] : 1)), HwyTunnel.selfLit(t.key)) : 1; }
      out.tb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, out.tb); gl.bufferData(gl.ARRAY_BUFFER, F, gl.STATIC_DRAW);
    }
    return out;
  },
  free(m) { const gl = Render.gl; if (!gl) return; if (m.b) gl.deleteBuffer(m.b); if (m.tb) gl.deleteBuffer(m.tb); },
  clear() { if (this.mesh) for (const m of this.mesh.values()) this.free(m); this.mesh = new Map(); this.items = null; },

  forget() { this.pS = this.pT = null; this.mesh = new Map(); this.list = null; this.fresh = true; },

  /* ---------- 조각 목록 ---------- */
  sync(sc) {
    const ver = [sc.timeOfDay, sc.weather, HwyFx.fontVer || 0].join('|');
    if (this.road !== sc.road || this.ver !== ver) { const nr = this.road !== sc.road; this.clear(); this.road = sc.road; this.ver = ver; this.fresh = true; void nr; }
    if (!this.items) this.items = HwyFx.staticItems();
    this.sc = sc;
  },
  /** 본선 [s0, s1] 한 도막 */
  road1(s0, s1, D, step) {
    const rd = this.road, sc = this.sc, m = rd.at((s0 + s1) / 2), org = [Math.round(m.x), Math.round(m.y), Math.round(m.z)];
    return this.record(org, D, () => {
      const near = [];
      for (const corr of [sc.corrA, sc.corrB]) {
        if (!corr) continue;
        const lo = (corr.dir > 0 ? s0 : corr.L - s1) - 2, hi = (corr.dir > 0 ? s1 : corr.L - s0) + 2, len = corr.rampLen + RAMP_VISUAL_EXTENSION;
        for (const r of corr.onRamps) if (r.s > lo && r.s - len < hi) near.push({ corr, s: r.s, on: 1, maxT: len, paveT: r.paveT });
        for (const o of corr.offRamps) if (o.s + len > lo && o.s < hi) near.push({ corr, s: o.s, on: 0, maxT: len, paveT: o.paveT });
      }
      const sv = Scene.activeRamps; Scene.activeRamps = near;
      const st = [];
      for (let s = s0; s < s1 - 0.01;) { st.push(s); const e = rd.struct[rd.idxOf(s)] === 2 ? Math.min(step, D < 400 ? 8 : 32) : step; s = (Math.floor(s / e + 1e-6) + 1) * e; }
      st.push(s1);
      const cut = (v) => { if (v > s0 && v < s1) st.push(v); };
      for (const q of rd.structs) { cut(q.s0); cut(q.s1); if (D < 200 && q.type === 'tunnel') for (const e of HwyTunnel.plan(q).exits) for (const bi of [0, 1]) HwyTunnel.gap(e, bi).forEach(cut); }      // 비상구 자리의 벽을 뚫는다
      for (const e of near) for (const l of e.on ? [e.s - e.maxT, e.s, e.s - (e.paveT || 0)] : [e.s, e.s + e.maxT, e.s + (e.paveT || 0)]) cut(e.corr.dir > 0 ? l : e.corr.L - l);
      st.sort((a, b) => a - b);
      const S = []; for (let i = 0; i < st.length; i++) if (!i || st[i] - st[i - 1] > 0.01) S.push(Scene.section(st[i]));
      for (let i = 0; i + 1 < S.length; i++) Scene.strip(Render.ctx, S[i], S[i + 1], D, sc);
      HwyTunnel.fixtures(rd, s0, s1, D); Render.rec.dim = HwyTunnel.dimmer(rd, s0, s1);
      if (near.length) { Render.grain = true; for (let i = 0; i + 1 < S.length; i++) Scene.rampSurf(Render.ctx, S[i], S[i + 1], D, sc); Render.grain = false; }
      Scene.activeRamps = sv;
    });
  },
  LV: [[4, 30], [8, 160], [32, 500], [64, 1200]],          // [단면 간격 m, 표현 거리]
  see(c, r) {
    const R = Render, dx = c[0] - R.cx, dy = c[1] - R.cy, dz = c[2] - R.cz, z = dx * R.fx + dy * R.fy + dz * R.fz;
    if (z < -r || z > R.drawDist + r) return false;
    const x = dx * R.rx + dy * R.ry + dz * R.rz, y = dx * R.ux + dy * R.uy + dz * R.uz, kx = R.W / 2 / R.focal, ky = R.H / 2 / R.focal;
    return Math.abs(x) < Math.max(0, z) * kx + r * Math.hypot(1, kx) && Math.abs(y) < Math.max(0, z) * ky + r * Math.hypot(1, ky);
  },
  /** 조각 얻기 — 없으면 굽는다. 예산을 넘기면 null (must 면 무조건) */
  get(key, make, must) {
    let m = this.mesh.get(key);
    if (!m) { if (!must && performance.now() > this.t1) return null; m = make(); this.mesh.set(key, m); }
    m.used = this.fr; return m;
  },
  /** 이번 장에 그릴 조각을 고른다 */
  pick(sc) {
    this.sync(sc); this.fr = (this.fr || 0) + 1;
    const R = Render, rd = this.road, L = this.list = [], q = Math.max(0.55, R.quality || 1);
    this.t1 = performance.now() + (this.fresh ? 400 : this.budget); this.fresh = false;
    const dOf = (s0, s1) => {         // 도막까지의 거리 — 세 점 가운데 가까운 것
      let b = 1e18; for (const s of [s0, (s0 + s1) / 2, s1]) { const i = rd.idxOf(s), d = (rd.X[i] - R.cx) ** 2 + (rd.Y[i] - R.cy) ** 2 + (rd.z[i] - R.cz) ** 2; if (d < b) b = d; } return Math.sqrt(b);
    };
    const vis = (s0, s1) => { const i = rd.idxOf((s0 + s1) / 2); return this.see([rd.X[i], rd.Y[i], rd.z[i]], (s1 - s0) / 2 + 130); };
    const add = (lv, s0, s1, must) => { const [st, D] = this.LV[lv], m = this.get('r' + lv + ':' + s0, () => this.road1(s0, s1, D, st), must); if (m && this.see(m.c, m.r)) L.push(m); return m; };
    const E = rd.len - 0.01;
    for (let a = 0; a < E; a += 512) {
      const e = Math.min(E, a + 512), d = dOf(a, e); if (d > R.drawDist + 260 || !vis(a, e)) continue;
      if (d > 1250 * q) { add(3, a, e, true); continue; }
      for (let b = a; b < e; b += 256) {
        const f = Math.min(E, b + 256); if (!vis(b, f)) continue;
        if (dOf(b, f) - 128 > 330 * q) { add(2, b, f, true); continue; }
        for (let c = b; c < f; c += 128) { const g = Math.min(E, c + 128); if (!vis(c, g)) continue; const d2 = dOf(c, g) - 64; if (d2 < 60 * q ) add(0, c, g, true); else add(1, c, g, true); }
      }
    }
    for (const it of this.items) {
      const d = Math.max(0, Math.hypot(it.c[0] - R.cx, it.c[1] - R.cy, it.c[2] - R.cz) - it.r); if (d > Math.min(R.drawDist, it.far || 1e9) || !this.see(it.c, it.r)) continue;
      let k = 0; while (k < it.lod.length - 1 && d > it.lod[k][0] * q) k++;
      const m = this.get(it.key + '#' + k, () => this.record(it.o || it.c, it.lod[k][1], () => { HwyFx.recBegin(sc); it.build(it.lod[k][1]); }), true);
      if (this.see(m.c, m.r)) L.push(m);
    }
    for (const m of L) m.d = Math.max(0, Math.hypot(m.c[0] - R.cx, m.c[1] - R.cy, m.c[2] - R.cz) - m.r);
    L.sort((a, b) => a.d - b.d);
    // 화면을 따라 도는 것들
    const px = R.H / 720, lampOn = 1, eco = HwyTerra.eco;
    for (const m of L) {
      if (m.d < 300) for (const k of m.marks) if (R.depth(k[0], k[1], k[2]) < 300) R.mark(k[0], k[1], k[2], k[3] * px, k[4] * px, k[5]);
      // ★ 0 은 넷(등 · 조향 · 굴 · 지붕) — 여섯이던 때는 거리가 버려져 휴게소 차가 코앞에서도 늘 가장 거친 모양이었다
      for (const k of m.cars) { const z = R.depth(k[1], k[2], k[3]); if (z > -4 && z < 1500) CarGL.add(...k, 0, 0, 0, 0, Math.hypot(k[1] - R.cx, k[2] - R.cy, k[3] - R.cz)); }
      for (const k of m.lamps) { const z = R.depth(k[0], k[1], k[2]); if (z > 0.3 && z < 900) R.glow(k[0], k[1], k[2], clamp(k[3] / Math.max(z, 2), k[4], k[5]) * px, k[6], k[6] + '66', (k[7] || 0.9) * lampOn); }
      // 등 아래 떨어진 빛 — 멀어지면 서서히 없앤다. ★ 도막째 끄면 굴 앞쪽이 깜빡인다
      //    저사양에서는 등이 떨어진 구역의 가까운 빛만 — 촘촘한 구역은 구운 벽 색이 이미 밝다
      if (m.d < 110) for (const k of m.pools) { if (eco && k[6] < 2) continue; const z = R.depth(k[0][0], k[0][1], k[0][2]), f = 1 - smoothstep(eco ? (z - 22) / 22 : (z - 50) / 60); if (z > -12 && f > 0.02) R.pool(k[0], k[1], k[2], k[3], k[4], k[5] * f); }
    }
    const cap = R.lost ? 380 : 700;      // 한 번 문맥을 잃은 기기는 그림 기억이 모자란 것이다 — 덜 쌓아 둔다
    if (this.mesh.size > cap) for (const [k, m] of this.mesh) if (m.used < this.fr - 300) { this.free(m); this.mesh.delete(k); if (this.mesh.size < cap * 0.8) break; }
  },
  draw(gl, n, F) {
    const L = this.list; if (!L || !L.length) return;
    const R = Render, W = gl.canvas.width, H = gl.canvas.height, E = HwyTerra.E, P = this.prog();
    const U0 = (P) => { const U = (k) => R._uni(P, k); HwyTerra.uniEnv(P); gl.uniform2f(U('f'), R.focal / (W / 2), R.focal / (H / 2)); gl.uniform2f(U('d'), (F + n) / (F - n), -2 * F * n / (F - n));
      gl.uniform3f(U('cR'), R.rx, R.ry, R.rz); gl.uniform3f(U('cU'), R.ux, R.uy, R.uz); gl.uniform3f(U('cF'), R.fx, R.fy, R.fz); return U; };
    const tile = (k) => k.startsWith('tunW');
    // ★ 굴 벽 타일은 맨 먼저 — 벽을 다 덮으므로 뒤에 올 벽면이 깊이 검사에서 버려진다 (나중에 그리면 벽을 두 번 칠한다)
    this.pics(gl, L, U0, tile);
    gl.useProgram(P); const U = U0(P); const e = E.lamp; gl.uniform4f(U('lamp'), e[0] * 0.22, e[1], e[2], 0);
    if (U('N')) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, HwyTerra.noise); gl.uniform1i(U('N'), 0); }
    if (U('wet')) gl.uniform1f(U('wet'), E.wet);
    const at = (P, k) => gl.getAttribLocation(P, k), A = P._al || (P._al = [at(P, 'p'), at(P, 'c')]), o = U('o'), oW = U('oW');
    for (let a = 0; a < 6; a++) if (!A.includes(a)) gl.disableVertexAttribArray(a);
    for (const a of A) if (a >= 0) gl.enableVertexAttribArray(a);
    for (const m of L) {
      if (!m.b) continue;
      gl.uniform3f(o, m.org[0] - R.cx, m.org[1] - R.cy, m.org[2] - R.cz); if (oW) gl.uniform3f(oW, m.org[0], m.org[1], m.org[2]);
      gl.bindBuffer(gl.ARRAY_BUFFER, m.b); gl.vertexAttribPointer(A[0], 3, gl.FLOAT, false, 16, 0); gl.vertexAttribPointer(A[1], 4, gl.UNSIGNED_BYTE, true, 16, 12);
      gl.drawArrays(gl.TRIANGLES, 0, m.n);
    }
    this.pics(gl, L, U0, (k) => !tile(k));
  },
  /** 그림 붙은 판 — 앞면만. want: 이번에 그릴 열쇠 */
  pics(gl, L, U0, want) {
    const R = Render, T = this.pT; if (!L.some((m) => m.tb && m.tex.some((t) => want(t.key)))) return;
    gl.useProgram(T); const U = U0(T); gl.uniform1i(U('t'), 0); gl.uniform1f(U('k'), HwyFx.bright || 1); gl.activeTexture(gl.TEXTURE0);
    const B = T._al || (T._al = ['p', 'q'].map((k) => gl.getAttribLocation(T, k)));
    for (let a = 0; a < 6; a++) if (!B.includes(a)) gl.disableVertexAttribArray(a);
    for (const a of B) gl.enableVertexAttribArray(a);
    gl.enable(gl.CULL_FACE); gl.frontFace(gl.CCW); gl.cullFace(gl.BACK);
    for (const m of L) {
      if (!m.tb) continue;
      gl.uniform3f(U('o'), m.org[0] - R.cx, m.org[1] - R.cy, m.org[2] - R.cz);
      gl.bindBuffer(gl.ARRAY_BUFFER, m.tb); gl.vertexAttribPointer(B[0], 3, gl.FLOAT, false, 24, 0); gl.vertexAttribPointer(B[1], 3, gl.FLOAT, false, 24, 12);
      for (let i = 0, j; i < m.tex.length; i = j) {
        const t = m.tex[i]; for (j = i + 1; j < m.tex.length && m.tex[j].key === t.key;) j++;
        if (!want(t.key)) continue;
        const X = R.texGet(t.key, t.make); gl.bindTexture(gl.TEXTURE_2D, X.tex); const tn = t.key.startsWith('tun'); gl.uniform1f(U('k'), tn ? 1 : HwyFx.bright || 1); gl.uniform1f(U('pl'), !tn ? 0 : t.key[3] === 'W' ? 0.0012 : 0.0075);      // 굴 안 표지는 제 빛을 낸다 — 밤에도 어두워지지 않는다
        gl.drawArrays(gl.TRIANGLES, i * 6, (j - i) * 6);
      }
    }
    gl.disable(gl.CULL_FACE);
  },
};
