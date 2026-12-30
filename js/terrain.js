/* =============================================================================
   terrain.js — 고속도로 둘레의 땅: 하나로 이어진 높이맵 + 숲 + 물 + 하늘 (WebGL)

   ★ 예전에는 도로를 따라 땅 띠를 붙였는데, 교량 · 토공 · 터널마다 띠의 모양이 달라 이음매가 벌어지고
     (하늘색 쐐기), 도로에서 390 m 밖은 땅이 없었다. 지금은 높이 함수 하나(HwyGround.z)가 원지형에
     땅깎기 · 흙쌓기 · 교대 · 갱구 사면을 새기고, 그것을 네모 조각(거리에 따라 4 ~ 64 m 격자)으로 구워
     GPU 에 올려 둔다. 어디서도 끊기지 않고, 땅에 관한 물음(카메라 · 교각 · 시설)도 모두 이 함수가 답한다.

   단면 — 노면보다 0.5 m 낮은 받침(길 밖 3 m 까지) → 깎기 1 : 1.1 / 쌓기 1 : 1.7 로 원지형과 만난다.
     받침이 노면보다 낮아 격자 삼각형이 길 위로 솟지 않는다. 길 끝에서 받침까지는 '갓길 띠'(verge)가 잇는다.
   터널 — 갱구에서 사면이 1 : 0.75 로 일어서고, 굴 자리는 픽셀에서 도려낸다(타원 안이면 버린다).
     사면이 굴 천장까지 오르는 몇 m 동안 콘크리트 겉껍질이 밖으로 나온다(돌출형 갱문).
   ========================================================================== */
'use strict';

class HwyGround {
  constructor(road, corrA, corrB) {
    this.rd = road; this.n = road.n; this.ds = road.ds; this.last = 0;
    const n = this.n, ds = this.ds, F = () => new Float32Array(n);
    this.edge = [F(), F()];                       // 길어깨 바깥 끝 (오른쪽 · 왼쪽)
    this.rIn = [F(), F()]; this.rOut = [F(), F()]; this.rDz = [F(), F()];   // 램프 안쪽 · 바깥 끝(0 이면 없음) · 높이차
    this.dT = F(); this.dB = F(); this.med = F();
    this.dT.fill(-999); this.dB.fill(-999);
    const dN = F(); dN.fill(-999);                // 길어깨가 좁아지는 다리까지의 거리
    for (const st of road.structs) {
      const D = st.type === 'tunnel' ? this.dT : this.dB, a = Math.max(0, Math.floor((st.s0 - 60) / ds)), b = Math.min(n - 1, Math.ceil((st.s1 + 60) / ds));
      for (let i = a; i <= b; i++) { const s = i * ds; const v = Math.min(s - st.s0, st.s1 - s); D[i] = Math.max(D[i], v); if (D === this.dB && narrows(st)) dN[i] = Math.max(dN[i], v); }
    }
    const shW = F(); shW.fill(RoadStd.shR);
    for (let i = 0; i < n; i++) {
      const d = Math.max(this.dT[i], dN[i]);
      if (d > -60) shW[i] = lerp(RoadStd.shR, RoadStd.shRnarrow, d >= 0 ? 1 : 1 - smoothstep(-d / 60));
      this.med[i] = RoadStd.medHalf + (road.sep ? road.sep[i] : 0);
    }
    [corrA, corrB].forEach((c, k) => {
      const nl = c ? c.nLane : corrA.nLane, L = c ? c.L : 0;
      for (let i = 0; i < n; i++) {
        const s = i * ds, aux = c ? c.auxWidth(c.dir > 0 ? s : L - s) : 0;
        this.edge[k][i] = this.med[i] + RoadStd.shL + RoadStd.laneW * (nl + aux) + shW[i];
      }
      if (!c) return;
      const put = (s0, on, end) => { for (let t = 0; t <= (end || c.rampLen); t += ds) {
        const s = c.roadS(on ? s0 - t : s0 + t), i = clamp(Math.round(s / ds), 0, n - 1), h = c.rampHalf(t), u = c.rampLat(t) + this.med[i];
        this.rIn[k][i] = u - h - RAMP_SH_IN; this.rOut[k][i] = u + h + RAMP_SH; this.rDz[k][i] = c.rampDz(t);
      } };
      for (const r of c.onRamps) put(r.s, true, r.paveT);
      for (const o of c.offRamps) put(o.s, false, o.paveT);          // 제 길로 갈라지는 자리까지만 — 없는 램프의 둑이 풀밭에 남았다
    });
    this.nF = makeNoise2D(new RNG((road.seed * 53 + 777) >>> 0)); this.nM = makeNoise2D(new RNG((road.seed * 97 + 31) >>> 0));
    this.mt = 90 + 2.6 * road.tcfg.relief;
    this.q = { i: 0, u: 0, au: 0, k: 0, Eo: 0, along: 0 };
  }
  /** 길까지 거리의 성긴 격자 (256 m) — 매듭마다 가장 가까운 노선 자리. ★ 이웃한 점이 서로 다른 출발점에서 투영을 시작하면
      거리가 튀어 조각 사이가 벌어지고 산이 절벽으로 끊긴다. 출발점과 먼 거리는 늘 여기서 얻는다 */
  node(a, b) {
    const k = a * 65536 + b, M = this._nd || (this._nd = new Map()); let v = M.get(k);
    if (v === undefined) {
      const rd = this.rd, x = a * 256, y = b * 256; let bd = 1e18, bi = 0;
      for (let j = 0; j < this.n; j += 32) { const d = (x - rd.X[j]) ** 2 + (y - rd.Y[j]) ** 2; if (d < bd) { bd = d; bi = j; } }
      for (let j = Math.max(0, bi - 32); j <= Math.min(this.n - 1, bi + 32); j += 4) { const d = (x - rd.X[j]) ** 2 + (y - rd.Y[j]) ** 2; if (d < bd) { bd = d; bi = j; } }
      M.set(k, v = [bi, Math.sqrt(bd)]);
    }
    return v;
  }
  dist(x, y) {
    const fx = x / 256, fy = y / 256, a = Math.floor(fx), b = Math.floor(fy), tx = fx - a, ty = fy - b;
    const A = this.node(a, b), B = this.node(a + 1, b), C = this.node(a, b + 1), D = this.node(a + 1, b + 1);
    const m = A[1] < B[1] ? A : B, o = C[1] < D[1] ? C : D; this.last = (m[1] < o[1] ? m : o)[0];
    return lerp(lerp(A[1], B[1], tx), lerp(C[1], D[1], tx), ty);
  }
  /** (x, y) 를 중심선에 내린다 — this.q 에 자리(i) · 옆거리(u) · 바깥 끝(Eo) */
  proj(x, y) {
    const rd = this.rd, n = this.n, ds = this.ds, q = this.q;
    const far = this.dist(x, y); q.far = far;
    let i = this.last, al = 0, u = 0;
    if (far > 620) { q.i = i; q.u = q.au = far; q.k = 0; q.along = 0; q.Eo = Math.max(this.edge[0][i], this.rOut[0][i]); return q; }
    const run = () => { for (let k = 0; k < 7; k++) {
      const h = rd.H[i], c = Math.cos(h), s = Math.sin(h), dx = x - rd.X[i], dy = y - rd.Y[i];
      al = dx * c + dy * s; u = dx * s - dy * c;
      const st = Math.round(al / ds);
      if (!st) return true;
      const j = clamp(i + st, 0, n - 1); if (j === i) return true; i = j;
    } return Math.abs(al) < 4; };
    run();
    this.last = i; q.i = i; q.u = u; q.k = u >= 0 ? 0 : 1; q.along = al;
    q.au = Math.abs(al) > 3 ? Math.hypot(u, Math.abs(al)) : Math.abs(u);       // 노선 끝 너머
    q.Eo = Math.max(this.edge[q.k][i], this.rOut[q.k][i]);
    return q;
  }
  /** 노면 높이 (받침의 기준) — 본선은 횡단경사, 램프 쪽은 그 높이차까지 */
  deckZ(q) {
    const rd = this.rd, i = q.i, k = q.k, sg = k ? -1 : 1, g = this._g || (this._g = { e: 0 });
    g.e = rd.e[i]; g.med = this.med[i];
    const E = this.edge[k][i], R = this.rOut[k][i], a = Math.min(q.au, q.Eo);
    // 본선 ↔ 램프 사이는 램프 높이로 매끄럽게
    const dz = R > E && a > E ? this.rDz[k][i] * clamp((a - E) / Math.max(1, this.rIn[k][i] - E), 0, 1) : 0;
    return rd.z[i] + rd.crossZ(g, sg * a) + dz;
  }
  /** 원경 산줄기 — 길에서 멀어질수록 능선이 솟는다. 노선 설계가 본 땅은 건드리지 않는다 */
  far(x, y, au) {
    if (au < 480) return 0;                      // 성긴 격자 거리라 오차(최대 130 m)만큼 넉넉히
    const k = smoothstep((au - 480) / 1700) * (this.rd.quiet ? this.rd.quiet(x, y) : 1); if (k <= 0) return 0;          // ★ 원지형 높이를 곱하지 말 것 — 좁은 골마다 산이 수백 m 절벽으로 끊긴다
    const N = this.nM, wx = x + 260 * N(x, y, 1 / 1500, 2, 0.5), wy = y + 260 * N(x + 7000, y, 1 / 1500, 2, 0.5);
    let f = 1 / 3100, a = 1, s = 0, w = 1;                    // 접은 잡음 — 마루가 날카롭고 골이 갈라진다
    for (let o = 0; o < 4; o++) { const v = 1 - Math.abs(N(wx + o * 911, wy - o * 577, f, 1, 0.5)) * 1.55, r = v > 0 ? v * v * w : 0; s += r * a; w = clamp(r * 1.6, 0, 1); f *= 2.15; a *= 0.46; }
    return k * this.mt * Math.max(0, s - 0.42) * smoothstep(N(x - 5000, y + 3000, 1 / 5200, 2, 0.5) * 1.4 + 0.62);
  }
  /** 땅 높이 — berm 은 길 밖 받침 폭 (성긴 격자일수록 넓게) */
  z(x, y, berm) { return Math.max(this.zr(x, y, berm), this.rd.waterZ); }
  /** 물 밑까지 이어지는 맨땅 — 수면은 따로 한 판으로 깔아 물가가 땅과 만나는 선 그대로 나온다 (격자에서 자르면 톱니가 졌다) */
  zr(x, y, berm) {
    const rd = this.rd, T = rd.terrain(x, y, berm), ah = rd.auxHi === undefined ? 1e9 : rd.auxHi, q = this.proj(x, y), au = q.au;
    if (au > 250) return Math.min(T + this.far(x, y, q.far), Math.max(T, ah));      // 먼 산줄기의 굴곡이 국도를 덮지 않게
    const i = q.i, zd = this.deckZ(q), zb = zd - 0.5, lat = Math.max(0, au - q.Eo - (berm || 3));
    let hi = zb + lat / 1.1, lo = zb - lat / 1.7;
    const dT = this.dT[i], dB = this.dB[i];
    if (dT > 0) {
      hi += dT / 0.75;
      const roof = zd + RoadStd.tunnelH + 1.6 - Math.max(0, au - q.Eo - 3) / 1.6;
      lo = Math.max(lo, lerp(zb - lat / 1.7, roof, smoothstep((dT - 3) / 6)));
    }
    if (dB > 0) { hi -= Math.min(dB / 1.4, 3.4); lo -= dB / 1.4; }
    let z = Math.min(Math.max(T, lo), Math.max(hi, lo));
    if (au > 175) z = lerp(z, T, smoothstep((au - 175) / 75));
    // 휴게소 바닥 — 본선을 따라 휘고 기우는 단 (네모 터로 고르면 휘는 구간에서 풀밭이 주차장을 덮는다)
    for (const b of rd.benches || []) {
      if (q.k !== b.k || au < q.Eo - 1) continue;
      const w = (1 - smoothstep((au - this.med[i] - b.u1 - (berm || 3)) / 32)) * (1 - smoothstep((Math.abs(i * this.ds - b.s) - b.ha - (berm || 3)) / 32)) * smoothstep((au - q.Eo - 1) / 9);      // 본선 가장자리에서는 본선 둑이 이어 받는다
      if (w > 0) return lerp(Math.min(z, ah), rd.z[i] + rd.crossZ(this._g, q.k ? -99 : 99) + b.dz(i * this.ds - b.s), w);
    }
    return au > q.Eo - 3 ? Math.min(z, ah) : z;            // 본선 성토가 연결로를 덮지 않게
  }
  /** 굴 위 산등인가 — 덮개가 두꺼우면 길가처럼 나무를 비우지 않는다(산에 스키장 같은 띠가 났다) */
  over(q, z) { return this.dT[q.i] < 20 ? 0 : smoothstep((z - this.rd.z[q.i] - 18) / 12); }
  /** 숲이 우거진 정도 0 ~ 1 — 산은 숲, 낮고 평평한 데는 들 */
  forest(x, y, T) {
    const f = this.nF(x, y, 1 / 620, 3, 0.55) * 1.3 + this.nF(x + 900, y - 300, 1 / 110, 2, 0.5) * 0.45 + Math.min(1.4, (T - this.rd.waterZ - 38) / 90);
    return smoothstep(f * 1.7 + 0.35);
  }
}

/* ---------- 셰이더 조각 ----------
   모두 카메라 좌표(오른쪽 x · 위 y · 앞 z)에서 계산한다 — 본선 다각형(render.js)과 안개 · 하늘빛이 똑같이 떨어진다 */
const HW_GLSL = {
  head: '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n',
  // 하늘빛 — 위로 갈수록 짙고, 해 쪽 지평선이 환하다. 안개는 같은 방향 지평선의 하늘빛으로 스며든다
  sky: 'uniform vec3 sTop;uniform vec3 sBot;uniform vec3 sGlow;uniform vec3 cSun;uniform vec3 cUp;uniform vec3 fogP;uniform vec4 lamp;' +
    '\n#ifdef LITE\nvec3 skyCol(vec3 d){float h=clamp(dot(d,cUp),0.0,1.0),s=max(dot(d,cSun),0.0);s*=s;return mix(sBot,sTop,sqrt(h))+sGlow*s*s*s*0.45*(1.0-h*0.6);}\n#else\n' +
    'vec3 skyCol(vec3 d){float h=clamp(dot(d,cUp),0.0,1.0),s=max(dot(d,cSun),0.0);vec3 c=mix(sBot,sTop,pow(h,0.52));return c+sGlow*(pow(s,6.0)*0.35+pow(s,64.0)*0.5)*(1.0-h*0.6);}\n#endif\n' +
    // 안개 — 빛깔(rgb) · 정도(a). 간이 등급은 꼭짓점에서 셈해 넘긴다(fgV)
    'vec4 fogv(vec3 p){float d=length(p);vec3 v=p/max(d,0.01);float hz=max(dot(v,cUp),0.0);float f=1.0-exp(-pow(d*fogP.x,fogP.y));f*=fogP.z*(1.0-hz*0.5);vec3 e=normalize(v-cUp*dot(v,cUp)+vec3(1e-4));return vec4(skyCol(e),clamp(f,0.0,1.0));}' +
    '\n#ifdef LITEF\nvarying vec4 fgV;vec3 fogged(vec3 c,vec3 p){return mix(c,fgV.rgb,fgV.a);}\n#else\nvec3 fogged(vec3 c,vec3 p){vec4 g=fogv(p);return mix(c,g.rgb,g.a);}\n#endif\n' +
    // 밤 — 내 전조등 (lamp: 세기 · 퍼짐)
    'vec3 lit2(vec3 c,vec3 p){if(lamp.x<0.01)return c;float d=length(p);float a=p.z/max(d,0.01);return c*(1.0+lamp.x*smoothstep(lamp.y,1.0,a)*exp(-d/lamp.z)*smoothstep(7.0,16.0,d));}',
  // 구름 그림자 — 땅 · 나무 · 노면이 같은 얼룩을 쓴다 (cs: 흐름 x · y · 세기)
  cloud: '\n#ifdef LITE\nfloat cloudS(vec2 p){return 1.0;}\n#else\nfloat cloudS(vec2 p){if(cs.z<0.01)return 1.0;vec4 a=texture2D(N,p/6100.0+cs.xy);return 1.0-cs.z*smoothstep(0.46,0.64,a.x*0.75+a.y*0.25);}\n#endif\n',
};

const HwyTerra = {
tier: 2,             // 2 높음 · 1 보통(간이 셰이더) · 0 가벼움(색 · 빛 · 안개를 꼭짓점에서) — setTier
  get lite() { return this.tier < 2; }, get eco() { return this.tier < 1; },
  budget: 5,           // 한 장에 새 조각을 굽는 시간(ms) — 조각 하나에 3 ~ 5 ms
  /* ---------- 준비 ---------- */
  attach(road, corrA, corrB) {
    if (road.hg) return;
    road.hg = new HwyGround(road, corrA, corrB);
    this.clear();
    this.rd = road; this.hg = road.hg;
    // 노선이 지나는 큰 칸 — 조각이 길에 닿는지 빨리 본다
    this.near = new Set(); this.tc = null;
    for (let i = 0; i < road.n; i += 16) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) this.near.add(Math.floor(road.X[i] / 64 + a * 0.75) + ',' + Math.floor(road.Y[i] / 64 + b * 0.75));
    const ax = road.auxPts || []; for (let i = 0; i < ax.length; i += 2) this.near.add(Math.floor(ax[i] / 64) + ',' + Math.floor(ax[i + 1] / 64));
    this.first = true;
    this.verges();
  },
  clear() {
    const gl = Render.gl;
    if (gl && this.ch) for (const c of this.ch.values()) this.drop(c);
    if (gl && this.vg) for (const v of this.vg) gl.deleteBuffer(v.b);
    this.ch = new Map(); this.vg = [];
  },
  forget() { this.ok = undefined; this.ibF = null; this.ch = new Map(); this.vg = []; this.vgTodo = this.first = true; },
  drop(c) { const gl = Render.gl; if (c.b) gl.deleteBuffer(c.b); if (c.tb) gl.deleteBuffer(c.tb); if (c.wb) gl.deleteBuffer(c.wb); },
  /** 그리기 등급 바꾸기 — 셰이더만 새로 만든다 (main.js adapt · 설정) */
  setTier(t) {
    if (this.tier === t || !Render.gl) return;
    if (this.rd && (t < 1) !== (this.tier < 1)) { this.clear(); this.vgTodo = true; this.first = true; }       // 가벼움은 정점 칸에 색을 담는다 — 다시 굽는다
    this.tier = t; this.ok = undefined; Render.pHwy = null;
  },
  /** 간이 등급의 꼭짓점 셰이더 — 카메라 좌표 at 의 안개를 varying 으로 넘긴다 */
  fogVS(v, at) { return v.includes('vec4(p,1.0,1.0)') ? v : HW_GLSL.head + '#define LITE\n' + v.replace('void main(){', HW_GLSL.sky + 'varying vec4 fgV;void main(){').replace(/\}$/, 'fgV=fogv(' + at + ');}'); },
  initGL() {
    if (this.ok !== undefined) return this.ok;
    if (this.sw === undefined) {      // GPU 없이 도는 브라우저는 처음부터 가볍게 (주소에 ?gfx=0 ~ 2 로 정할 수 있다)
      this.sw = !!Render.sw; const q = /[?&]gfx=([012])/.exec(location.search); this.tier = q ? +q[1] : this.sw ? 0 : this.tier;
    }
    const gl = Render.gl, df = this.lite ? '#define LITE\n#define LITEF\n' : '', P = (v, f) => Render._prog(this.lite ? this.fogVS(v, 'c') : v, df + f);
    try {
      const VS = 'attribute vec3 p;attribute vec4 nr;attribute vec4 m;attribute vec2 b;uniform vec3 o;uniform vec3 oW;uniform vec3 cR;uniform vec3 cU;uniform vec3 cF;uniform vec2 f;uniform vec2 d;' +
        'varying vec3 c;varying vec3 n;varying vec3 w;varying vec4 k;varying vec2 q;' +
        'void main(){vec3 r=p+o;c=vec3(dot(r,cR),dot(r,cU),dot(r,cF));n=nr.xyz;w=p+oW;k=m;q=b*8.0;gl_Position=vec4(c.x*f.x,c.y*f.y,d.x*c.z+d.y,c.z);}';
      const FS = HW_GLSL.head + 'varying vec3 c;varying vec3 n;varying vec3 w;varying vec4 k;varying vec2 q;uniform sampler2D N;uniform vec3 sun;uniform vec3 sunC;uniform vec3 ambC;uniform vec3 cUpS;uniform float wet;uniform float tm;uniform float wz;uniform vec4 ct;uniform vec4 cs;' + HW_GLSL.sky + HW_GLSL.cloud + 'vec3 tw;\n#ifdef LITE\nvec4 T3(float s){return texture2D(N,(tw.z>0.5?w.xy:tw.x>tw.y?w.yz:w.xz)/s);}\n#else\nvec4 T3(float s){vec4 r=texture2D(N,w.xy/s)*tw.z;if(tw.z<0.99)r+=texture2D(N,w.yz/s)*tw.x+texture2D(N,w.xz/s)*tw.y;return r;}\n#endif\n' +
        'void main(){if(dot(q,q)<1.0)discard;float D=length(c);' +
        'tw=abs(normalize(n));tw=pow(tw,vec3(5.0));tw/=tw.x+tw.y+tw.z;vec4 a=T3(7.3),b=T3(61.0),e=texture2D(N,w.xy/530.0+0.37);' +
        'vec3 nn=normalize(n);float nr=clamp(1.0-D/260.0,0.0,1.0);' +
        // 가까이는 잔굴곡, 숲은 나무 갓처럼 우툴두툴하게
        '\n#ifdef LITE\nvec4 t2=b.wzyx;\n#else\nvec4 t2=mix(T3(23.0),T3(59.0),0.45);\n#endif\nt2=clamp((t2-0.5)*1.35+0.5,0.0,1.0);float fo=k.z;nn=normalize(nn+vec3((a.xy-0.5)*0.55*nr*(1.0-k.w),0.0)+vec3((t2.zw-0.5)*1.5*fo,0.0));' +
        'float sl=1.0-n.z/max(length(n),0.01);' +
        // 풀밭 — 큰 얼룩(e) · 밭뙈기(b) · 포기(a)
        'vec3 g=mix(vec3(0.33,0.40,0.19),vec3(0.47,0.49,0.27),smoothstep(0.3,0.72,e.x*0.6+b.y*0.4));g=mix(g,vec3(0.27,0.38,0.15),smoothstep(0.45,0.7,b.x)*0.5);g*=0.86+0.30*a.z;' +
        // 논 · 밭 — 물가 낮고 평평한 들. 구획마다 빛깔이 다르고 둑이 지난다
        'float fm=smoothstep(0.012,0.004,1.0-n.z/max(length(n),0.01))*smoothstep(1.2,3.0,w.z-wz)*smoothstep(34.0,24.0,w.z-wz)*(1.0-k.x)*(1.0-smoothstep(0.02,0.2,k.z));if(fm>0.0){vec2 rg=floor(w.xy/704.0+0.35);float an=fract(sin(dot(rg,vec2(39.3,11.1)))*917.3)*1.5;mat2 rm=mat2(cos(an),sin(an),-sin(an),cos(an));vec2 pr=rm*w.xy/vec2(34.0,88.0);vec2 pc0=vec2(floor(pr.x/4.0)*4.0+2.0,floor(pr.y/2.0)*2.0+1.0)*vec2(34.0,88.0)*rm;fm*=step(0.47,texture2D(N,pc0/2300.0).w);vec2 ic=floor(pr),fc2=min(fract(pr),1.0-fract(pr))*vec2(34.0,88.0);float hh=fract(sin(dot(ic,vec2(12.99,78.23)))*4375.85);vec3 pc=hh<0.55?vec3(0.35,0.43,0.18):hh<0.8?vec3(0.43,0.46,0.22):hh<0.92?vec3(0.28,0.38,0.18):vec3(0.45,0.39,0.28);pc*=0.90+0.2*a.y;float dk=smoothstep(0.7,1.3+D*0.0035,min(fc2.x,fc2.y));g=mix(g,mix(vec3(0.44,0.43,0.28),pc,mix(dk,1.0,smoothstep(900.0,2500.0,D)*0.6)),fm);}' +
        'vec3 fc=mix(vec3(0.12,0.21,0.09),vec3(0.23,0.32,0.12),t2.x*0.65+e.y*0.35);fc=mix(fc,vec3(0.10,0.19,0.11),step(0.52,e.z)*0.6);fc*=0.70+0.65*t2.y;' +
        'vec3 al=mix(g,fc,smoothstep(0.25,0.62,fo+(b.z-0.5)*0.5));' +
        // 바위 — 가파른 곳과 깎은 비탈. 지층 결은 높이를 따라
        'float st=texture2D(N,vec2(w.z/9.0+b.x*0.35,dot(w.xy,vec2(0.6,0.8))/70.0)).x;vec3 ro=mix(vec3(0.43,0.39,0.33),vec3(0.60,0.56,0.49),st)*(0.80+0.4*a.w);' +
        'float rk=smoothstep(0.20,0.34,sl+(b.w-0.5)*0.16)*mix(0.45,1.0,k.x);al=mix(al,ro,rk);' +
        'al=mix(al,mix(vec3(0.44,0.42,0.30),g,0.55),k.x*(1.0-rk)*0.75);' +
        // 물가 — 젖은 모래 · 자갈 띠
        'float sh=smoothstep(2.6+b.x*1.6,0.5,w.z-wz);al=mix(al,mix(vec3(0.47,0.43,0.33),vec3(0.27,0.25,0.20),smoothstep(0.9,0.1,w.z-wz))*(0.85+0.3*a.y),sh*0.85*(1.0-k.w));' +
        // 시가지 — 구획 · 길 · 보도 (skyline.js 와 같은 격자). 넓은 길은 여덟 차로. 노란 중앙선 · 차선 · 건널목 · 정지선은 가까이서만
        'float lm=0.0,ub=k.y<0.34?clamp(k.y*3.36,0.0,1.0):0.0;if(ub>0.02){vec2 cq=mat2(ct.z,-ct.w,ct.w,ct.z)*(w.xy-ct.xy),bk=vec2(108.0,84.0),cf=fract(cq/bk)*bk,e0=min(cf,bk-cf),hw=6.6+8.0*(1.0-step(0.5,mod(floor(cq/bk+0.5),vec2(4.0,5.0)))),e2=e0-hw;float ed=min(e2.x,e2.y),aa=0.15+D*0.0016;vec3 lot=mix(vec3(0.47,0.46,0.43),vec3(0.33,0.42,0.24),step(0.62,fract(sin(dot(floor(cq/bk),vec2(12.99,78.23)))*4375.85))*0.85)*(0.88+0.24*a.y);' +
        'vec3 uc=mix(vec3(0.23,0.23,0.24)*(0.94+0.12*a.z),vec3(0.58,0.57,0.53),smoothstep(-aa,aa,ed));uc=mix(uc,lot,smoothstep(2.6-aa,2.6+aa,ed));lm=1.0-smoothstep(-1.0,4.0,ed);float nl=1.0-smoothstep(140.0,480.0,D);' +
        'if(nl>0.0&&ed<0.0&&max(e2.x,e2.y)>0.0){bool ew=e2.x>e2.y;float dc=ew?e0.y:e0.x,al2=ew?cq.x:cq.y,jn=max(e2.x,e2.y),wd=ew?hw.y:hw.x,la=0.09+aa*0.5;float ye=1.0-smoothstep(la,la+aa*0.5,abs(dc-(wd>9.0?0.22:0.0))),lx=abs(fract(dc/3.5+0.5)-0.5)*3.5,wh=(1.0-smoothstep(la,la+aa*0.5,lx))*step(2.0,dc)*step(dc,wd-1.0)*max(step(fract(al2/9.0),0.45),step(jn,24.0));' +
        'float cw=step(2.0,jn)*step(jn,6.0)*step(0.5,fract(dc/1.05)),sl=step(7.4,jn)*step(jn,8.0);uc=mix(uc,vec3(0.78,0.62,0.20),ye*step(7.0,jn)*nl);uc=mix(uc,vec3(0.80,0.80,0.77),max(max(wh*step(8.0,jn),cw),sl)*nl);}uc=mix(uc,vec3(0.42,0.42,0.39),smoothstep(1500.0,3200.0,D)*0.7);ub=smoothstep(0.25,0.55,ub);lm*=ub;al=mix(al,uc,ub);}' +
        // 멀리서 길 — 가까이는 실제 노면이 덮는다
        'al=mix(al,vec3(0.27,0.27,0.28),k.w*smoothstep(500.0,900.0,D));' +
        'float df=max(dot(nn,sun),0.0);float up=0.5+0.5*nn.z;vec3 L=ambC*(0.45+0.55*up)+sunC*cloudS(w.xy)*df*(1.0-0.28*fo*(1.0-t2.w));' +
        'vec3 col=al*L*(1.0-0.18*wet);col+=lm*(1.0-smoothstep(0.17,0.42,ambC.g))*al*vec3(1.15,0.86,0.52);' +      // 밤 — 가로등 켜진 거리
        // 물 — 하늘을 비추고 해 쪽에 윤슬
        'float wa=smoothstep(0.35,0.65,k.y);if(wa>0.0){vec2 r1=texture2D(N,w.xy/14.0+vec2(tm*0.011,tm*0.007)).xy+texture2D(N,w.xy/5.1-vec2(tm*0.017,tm*0.009)).zw-1.0;vec3 v=c/D;float cs=clamp(-dot(v,cUp),0.0,1.0);float fr=0.05+0.80*pow(1.0-cs,4.0);vec3 rf=v+cUp*(2.0*cs);rf=normalize(rf+vec3(r1.x,r1.y*0.4,r1.y)*0.10);' +
        'vec3 wc=mix(vec3(0.06,0.15,0.17)*(ambC+sunC*0.5),skyCol(rf),fr)+sunC*pow(max(dot(rf,cSun),0.0),180.0)*1.6;col=mix(col,wc,wa);}' +
        'gl_FragColor=vec4(fogged(lit2(col,c),c),1.0);}';
      if (this.eco) return this.initEco(gl);
      this.pG = P(VS, FS);
      this.pT = P(VS, HW_GLSL.head + 'varying vec3 c;varying vec3 n;varying vec3 w;varying vec4 k;varying vec2 q;uniform sampler2D N;uniform vec3 sun;uniform vec3 sunC;uniform vec3 ambC;uniform vec3 eye;uniform vec4 cs;' + HW_GLSL.sky + HW_GLSL.cloud +
        // ★ 무늬 배율에 거리를 넣지 말 것 — 좌표가 수만이라 조금만 달라져도 줄무늬로 번진다
        // 갓 가장자리는 잎 덩이처럼 뜯어낸다 — 몇 면 안 되는 도형인데 윤곽이 둥글고 거칠어 보인다
        'void main(){vec3 nn=normalize(n);float dc=length(c);if(dc<9.0||dc<13.0&&fract(sin(dot(floor(gl_FragCoord.xy),vec2(12.9898,78.233)))*4375.5)>(dc-9.0)/4.0)discard;vec3 tw=abs(nn);tw=pow(tw,vec3(4.0));tw/=tw.x+tw.y+tw.z;\n#ifdef LITE\nvec4 a=texture2D(N,(tw.z>0.5?w.xy:tw.x>tw.y?w.yz:w.xz)/9.0);\n#else\nvec4 a=mix(texture2D(N,w.xy/5.3)*tw.z+texture2D(N,w.yz/5.3)*tw.x+texture2D(N,w.xz/5.3)*tw.y,texture2D(N,w.xy/23.0)*tw.z+texture2D(N,w.yz/23.0)*tw.x+texture2D(N,w.xz/23.0)*tw.y,0.35+0.5*smoothstep(60.0,300.0,dc));\n#endif\na=clamp((a-0.5)*1.5+0.5,0.0,1.0);nn=normalize(nn+(vec3(a.z,a.w,a.x)-0.5)*0.9);if(k.a>0.02){float ed=-dot(nn,normalize(w-eye)),ne=clamp(1.0-length(c)/420.0,0.0,1.0);if(ed<0.10+(a.y-0.5)*(0.55+0.5*ne))discard;}float df=max(dot(nn,sun)*0.8+0.2,0.0);vec3 col=k.rgb*(0.74+0.52*a.x)*(ambC*(0.40+0.60*(0.5+0.5*nn.z))*(0.55+0.45*k.a)+sunC*cloudS(w.xy)*df*(0.45+0.55*k.a));gl_FragColor=vec4(fogged(lit2(col,c),c),1.0);}');
      // 하늘 — 화면 전체 한 장. 구름은 잡음 그림 두 겹을 하늘 판에 펴고, 해 쪽으로 어긋난 표본으로 밝은 가장자리를 낸다
      this.pS = Render._prog('attribute vec2 p;varying vec2 u;void main(){u=p;gl_Position=vec4(p,1.0,1.0);}', (this.lite ? '#define LITE\n' : '') + HW_GLSL.head + 'varying vec2 u;uniform vec2 iF;uniform vec3 rX;uniform vec3 rY;uniform vec3 rZ;uniform sampler2D N;uniform vec4 cl;uniform vec3 clC;uniform vec3 clD;uniform vec3 sunW;uniform float star;uniform vec2 cp;' + HW_GLSL.sky +
        'float cov(vec2 p){return texture2D(N,p).x*0.55+texture2D(N,p*2.7+0.3).y*0.28+texture2D(N,p*7.1+0.1).z*0.17;}' +
        'void main(){vec3 v=normalize(vec3(u*iF,1.0));vec3 col=skyCol(v);vec3 W=rX*v.x+rY*v.y+rZ*v.z;float s=max(dot(v,cSun),0.0);col+=cl.w*(smoothstep(0.99965,0.99985,s)*vec3(1.0,0.95,0.82)+pow(s,900.0)*0.6);' +
        'if(star>0.0&&W.z>0.0){vec2 g=vec2(atan(W.y,W.x)*90.0,asin(W.z)*90.0);vec2 ig=floor(g),fg=fract(g)-0.5;float h=fract(sin(dot(ig,vec2(12.9898,78.233)))*43758.5453);if(h>0.975)col+=star*(0.25+(h-0.975)*50.0)*smoothstep(0.20,0.0,length(fg))*sqrt(W.z);}' +
        'if(W.z>0.012){vec2 p=W.xy/(W.z+0.10)*0.085+cp+cl.xy;float a=cov(p),b=cov(p+sunW.xy*0.012);float m=smoothstep(cl.z,cl.z+0.17,a);float li=clamp(0.62+(a-b)*4.5,0.0,1.0);vec3 cc=mix(clD,clC,li)+sGlow*pow(s,8.0)*0.5;float fa=smoothstep(0.012,0.14,W.z);col=mix(col,cc,m*fa*0.88);}' +
        'gl_FragColor=vec4(col,1.0);}');
      this.common(gl);
      this.ok = true;
    } catch (e) { console.warn('지형 셰이더 실패 — 예전 띠 지형으로 그린다', e); this.ok = false; }
    return this.ok;
  },
  /** 가벼움 등급 — 땅 · 나무의 색 · 빛 · 안개를 꼭짓점에서 끝내고, 픽셀에서는 얼룩 한 번만 읽는다 */
  initEco(gl) {
    const H = HW_GLSL, head = H.head + '#define LITE\n', P = (v, f) => Render._prog(v, f);
    const vs = (body) => head + 'attribute vec3 p;attribute vec4 nr;attribute vec4 m;attribute vec2 b;uniform vec3 o;uniform vec3 oW;uniform vec3 cR;uniform vec3 cU;uniform vec3 cF;uniform vec2 f;uniform vec2 d;uniform vec3 sun;uniform vec3 sunC;uniform vec3 ambC;uniform float wz;varying vec3 v;' + H.sky +
      'void main(){vec3 r=p+o;vec3 c=vec3(dot(r,cR),dot(r,cU),dot(r,cF));vec3 w=p+oW;vec3 n=normalize(nr.xyz);vec3 col;' + body + 'v=fogged(lit2(col,c),c);gl_Position=vec4(c.x*f.x,c.y*f.y,d.x*c.z+d.y,c.z);}';
    const water = 'vec3 u=c/max(length(c),0.1);float cs=clamp(-dot(u,cUp),0.0,1.0);col=mix(vec3(0.06,0.15,0.17)*(ambC+sunC*0.5),skyCol(u+cUp*2.0*cs),0.05+0.8*pow(1.0-cs,4.0));';
    this.pW = P(vs(water), head + 'varying vec3 v;void main(){gl_FragColor=vec4(v,1.0);}');
    // 땅 — 색 · 빛은 구울 때 칠해 두었다(m.rgb · ecoCol). 꼭짓점에서는 자리와 안개(지평선 한 빛깔)만
    const gv = head + 'attribute vec3 p;attribute vec4 m;attribute vec2 b;uniform vec3 o;uniform vec3 oW;uniform vec3 cR;uniform vec3 cU;uniform vec3 cF;uniform vec2 f;uniform vec2 d;uniform vec3 sBot;uniform vec3 fogP;varying vec4 v;varying vec2 q;varying vec2 t;' +
      'void main(){vec3 r=p+o;vec3 c=vec3(dot(r,cR),dot(r,cU),dot(r,cF));float D=length(c),g=(1.0-exp(-D*fogP.x))*fogP.z;t=(p.xy+oW.xy)/41.0;q=b*8.0;v=vec4(mix(mix(m.rgb,vec3(0.27),m.a*step(900.0,D)),sBot,g),g);gl_Position=vec4(c.x*f.x,c.y*f.y,d.x*c.z+d.y,c.z);}';
    const fs = (cut) => head + 'varying vec4 v;varying vec2 q;varying vec2 t;uniform sampler2D N;void main(){' + (cut ? 'if(dot(q,q)<1.0)discard;' : '') + 'gl_FragColor=' + (this.sw ? 'vec4(v.rgb,1.0)' : 'vec4(v.rgb*(1.0+(texture2D(N,t).x-0.5)*0.40*(1.0-v.a)),1.0)') + ';}';
    this.pG = P(gv, fs(false)); this.pGc = P(gv, fs(true));
    // 도시 땅 — 길 · 보도를 땅 색에 곱해 긋는다. 이 조각들만 쓰는 셰이더라 들과 산은 그대로다
    this.pGs = P(gv.replace('varying vec2 t;', 'varying vec2 t;varying highp vec2 s;varying float fd;uniform vec4 ct;').replace('q=b*8.0;', 'q=b;vec2 e=p.xy+(oW.xy-ct.xy);s=vec2(ct.z*e.x+ct.w*e.y,ct.z*e.y-ct.w*e.x)/vec2(108.0,84.0);fd=clamp((2600.0-D)/1400.0,0.0,1.0);'),
      head + 'varying vec4 v;varying vec2 q;varying highp vec2 s;varying float fd;void main(){vec2 e=(0.5-abs(fract(s)-0.5))*vec2(108.0,84.0)-6.6-8.0*(1.0-step(0.5,mod(floor(s+0.5),vec2(4.0,5.0))));float d=min(e.x,e.y);gl_FragColor=vec4(v.rgb*(1.0+(d<0.0?-0.40:d<2.6?0.22:0.0)*clamp(q.x*2.5-0.6,0.0,1.0)*(1.0-v.a)*fd),1.0);}');
    this.pT = P(vs('col=m.rgb*(ambC*(0.62+0.30*n.z)*(0.55+0.45*m.a)+sunC*max(dot(n,sun)*0.8+0.2,0.0)*(0.45+0.55*m.a));'), head + 'varying vec3 v;void main(){gl_FragColor=vec4(v,1.0);}');
    // 하늘 — 화면을 24 × 16 칸으로 나눠 빛깔은 꼭짓점에서, 구름만 픽셀에서 한 번 읽는다
    this.pS = P(head + 'attribute vec2 p;uniform vec2 iF;uniform vec3 rX;uniform vec3 rY;uniform vec3 rZ;uniform vec4 cl;uniform vec2 cp;varying vec4 v;varying vec2 u;' + H.sky +
      'void main(){vec3 e=normalize(vec3(p*iF,1.0));vec3 W=rX*e.x+rY*e.y+rZ*e.z;float h=max(W.z,0.015);u=W.xy/(h+0.10)*0.12+cp+cl.xy;v=vec4(skyCol(e),smoothstep(0.03,0.16,W.z)*0.8);gl_Position=vec4(p,1.0,1.0);}',
      head + 'varying vec4 v;varying vec2 u;uniform sampler2D N;uniform vec4 cl;uniform vec3 clC;void main(){gl_FragColor=vec4(mix(v.rgb,clC,clamp((texture2D(N,u).x-cl.z-0.02)*4.5,0.0,1.0)*v.a),1.0);}');
    this.common(gl); return this.ok = true;
  },
  /** 등급이 바뀌어도 그대로 쓰는 것 */
  common(gl) {
    if (this.ibF) return;
    this.noise = this.noiseTex(gl);
    this.sq = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.sq); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const G = []; for (let j = 0; j < 16; j++) for (let i = 0; i < 24; i++) for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) G.push((i + a) / 12 - 1, (j + b) / 8 - 1);
    this.sg = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.sg); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(G), gl.STATIC_DRAW);
    this.ibF = this.indexBuf(gl, 32); this.ibE = this.indexBuf(gl, 16);
  },
  /** 가벼움 등급의 땅 색 0 ~ 255 — 셰이더가 하던 셈을 구울 때 한 번 (빛 값 E 가 바뀌면 다시 굽는다) */
  ecoCol(x, y, z, nx, ny, nz, cut, fo, ub) {
    const E = this.E, sm = (a, b, v) => smoothstep((v - a) / (b - a)), C = this._ec || (this._ec = [0, 0, 0]);
    const e = 0.5 + 0.25 * (Math.sin(x * 0.011 + Math.sin(y * 0.007) * 2) + Math.sin(y * 0.013 + x * 0.004)), f = sm(0.25, 0.62, fo), rk = sm(0.20, 0.34, 1 - nz) * lerp(0.45, 1, cut), sh = 0.8 * sm(3.2, 0.6, z - this.rd.waterZ), mo = this.sw ? 0.86 + 0.28 * ihash(Math.round(x / 8) * 7919 + Math.round(y / 8) * 104729) : 1;
    const G0 = [0.32, 0.39, 0.18], G1 = [0.45, 0.47, 0.26], FO = [0.17, 0.27, 0.11], RO = [0.48, 0.44, 0.38], VE = [0.39, 0.41, 0.25], SH = [0.36, 0.33, 0.26], df = Math.max(0, nx * E.W[0] + ny * E.W[1] + nz * E.W[2]);
    for (let k = 0; k < 3; k++) { let c = lerp(lerp(G0[k], G1[k], e), FO[k], f); c = lerp(c, RO[k], rk); c = lerp(c, VE[k], cut * (1 - rk) * 0.6); c = lerp(c, SH[k], sh); if (ub) c = lerp(c, 0.40, ub * 0.75); C[k] = clamp(c * mo * (E.amb[k] * (0.72 + 0.28 * nz) + E.sun[k] * df), 0, 1) * 255; }
    return C;
  },
  /** 이음매 없는 잡음 그림 256² × 네 갈래 */
  noiseTex(gl) {
    const S = 256, D = new Uint8Array(S * S * 4), rng = new RNG(4242);
    for (let ch = 0; ch < 4; ch++) {
      const A = new Float32Array(S * S);
      let amp = 1;
      for (let cells = 8; cells <= 128; cells *= 2, amp *= 0.62) {
        const G = new Float32Array(cells * cells); for (let i = 0; i < G.length; i++) G[i] = rng.next();
        for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
          const fx = x * cells / S, fy = y * cells / S, ix = fx | 0, iy = fy | 0, tx = smoothstep(fx - ix), ty = smoothstep(fy - iy), jx = (ix + 1) % cells, jy = (iy + 1) % cells;
          A[y * S + x] += amp * lerp(lerp(G[iy * cells + ix], G[iy * cells + jx], tx), lerp(G[jy * cells + ix], G[jy * cells + jx], tx), ty);
        }
      }
      let lo = 1e9, hi = -1e9; for (const v of A) { if (v < lo) lo = v; if (v > hi) hi = v; }
      for (let i = 0; i < A.length; i++) D[i * 4 + ch] = clamp((A[i] - lo) / (hi - lo) * 255, 0, 255);
    }
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, S, S, 0, gl.RGBA, gl.UNSIGNED_BYTE, D); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an && !this.lite) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return t;
  },
  /** 격자 N×N 칸 + 둘레 치맛단(이웃 조각과 격자가 달라 생기는 틈을 가린다) */
  indexBuf(gl, N) {
    const I = [], V = N + 1, at = (i, j) => j * V + i;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const a = at(i, j), b = a + 1, c = a + V, d = c + 1;
      if ((i + j) & 1) I.push(a, b, c, b, d, c); else I.push(a, b, d, a, d, c);
    }
    const rim = []; for (let i = 0; i < N; i++) rim.push(at(i, 0)); for (let j = 0; j < N; j++) rim.push(at(N, j)); for (let i = N; i > 0; i--) rim.push(at(i, N)); for (let j = N; j > 0; j--) rim.push(at(0, j));
    const R = V * V;
    for (let k = 0; k < rim.length; k++) { const q = (k + 1) % rim.length; I.push(rim[k], rim[q], R + k, rim[q], R + q, R + k); }
    const b = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, b); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(I), gl.STATIC_DRAW);
    return { b, n: I.length, rim };
  },

  /* ---------- 굽기 ---------- */
  packer(nv) { const ab = new ArrayBuffer(nv * 24); return { ab, f: new Float32Array(ab), b: new Int8Array(ab), u: new Uint8Array(ab), s: new Int16Array(ab), n: 0 }; },
  put(P, x, y, z, nx, ny, nz, a, b, c, d, qx, qy) {
    const i = P.n++, o = i * 24;
    P.f[i * 6] = x; P.f[i * 6 + 1] = y; P.f[i * 6 + 2] = z;
    P.b[o + 12] = nx * 127; P.b[o + 13] = ny * 127; P.b[o + 14] = nz * 127;
    P.u[o + 16] = a; P.u[o + 17] = b; P.u[o + 18] = c; P.u[o + 19] = d;
    P.s[o / 2 + 10] = clamp(qx, -1, 1) * 32767; P.s[o / 2 + 11] = clamp(qy, -1, 1) * 32767;
  },
  /** 조각이 길에 닿나 — 매 장 묻는 것이라 답을 기억해 둔다 (문자열 열쇠를 매번 만들면 그것만으로 한 장에 2 ms 가 넘었다) */
  touches(x0, y0, S) {
    const k = ((x0 / 128 + 32768) * 65536 + (y0 / 128 + 32768)) * 32 + S / 128, m = this.tc || (this.tc = new Map()); let v = m.get(k);
    if (v === undefined) m.set(k, v = this.touch1(x0, y0, S)); return v;
  },
  touch1(x0, y0, S) { for (let x = Math.floor(x0 / 64); x <= Math.floor((x0 + S) / 64); x++) for (let y = Math.floor(y0 / 64); y <= Math.floor((y0 + S) / 64); y++) if (this.near.has(x + ',' + y)) return true; return false; },
  bake(x0, y0, S, corr) {
    const gl = Render.gl, hg = this.hg, rd = this.rd, N = this.eco ? 16 : 32, V = N + 1, h = S / N, W = N + 3, Z = new Float64Array(W * W), T = new Float32Array(V * V);
    const berm = Math.max(3, h * 0.95);
    const eco = this.eco; let lo = 1e9, hi = -1e9, bore = false, town = false;
    for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) {
      const z = hg.zr(x0 + (i - 1) * h, y0 + (j - 1) * h, berm);
      Z[j * W + i] = z; if (z < lo) lo = z; if (z > hi) hi = z;
    }
    const P = this.packer(V * V + N * 4), oz = Math.round(lo), aB = (g, v) => clamp((v - g) / 1, -1, 1);
    for (let j = 0; j < V; j++) for (let i = 0; i < V; i++) {
      const c = (j + 1) * W + i + 1, z = Z[c], x = x0 + i * h, y = y0 + j * h;
      let nx = (Z[c - 1] - Z[c + 1]) / (2 * h), ny = (Z[c - W] - Z[c + W]) / (2 * h); const l = Math.hypot(nx, ny, 1);
      const q = hg.proj(x, y), au = q.au, Tn = rd.terrain(x, y);
      const nearR = au < 250, cut = nearR ? smoothstep((Math.abs(z - Tn) - 0.4) / 2) : 0;
      const occ = rd.occupied && rd.occupied(x, y);
      const fo = z < rd.waterZ + 0.3 || occ ? 0 : hg.forest(x, y, z) * (nearR ? Math.max(smoothstep((au - q.Eo - 9) / 14), hg.over(q, z)) : 1) * (1 - cut);
      const ub = rd.cities && z > rd.waterZ + 1 ? HwyCity.w(rd, x, y) * (1 - cut) * (au < q.Eo + 22 || rd.noStreet(x, y, z) ? 0 : 1) : 0;      // 길 · 시설 곁은 풀밭으로 비운다
      const rdw = nearR && au < q.Eo && au > hg.med[q.i] - 0.5 && hg.dT[q.i] < 0 || rd.onAux && rd.onAux(x, y) ? 1 : 0;
      // 굴 타원 좌표 — 갱구 둘레만 (그 밖은 멀리 던져 둔다)
      // ★ 기본값은 (0, −1) — 받침(qy < 0)과 이으면 원점을 지나지 않는다. (1, 1) 이면 보간 중간이 굴 안으로 들어가 땅에 가로 틈이 났다
      let qx = 0, qy = -1;
      if (nearR && hg.dT[q.i] > -40) { const m = hg.med[q.i], E = hg.edge[q.k][q.i], G = Scene.boreGeom(m - 1.1, E + 1.1); qx = (au - G.c) / (G.A + 0.45) / 8; qy = (z - hg.deckZ(q) - G.zc) / (G.B + 0.45) / 8; bore = true;
        // 갱문 앞 받침은 도려내지 않는다 — 길 옆 땅에 구멍이 났다. 타원 바로 아래로 내려 두면 갱구 벽부터 뚫린다
        if (hg.dT[q.i] <= 0.5 && Math.hypot(qx, qy) < 0.131) qy = -Math.sqrt(Math.max(0, 0.0172 - qx * qx)); }
      if (ub > 0.02) town = true; if (eco && ub) qx = ub;      // 가벼움 등급의 도시 땅 — 굴 좌표 칸을 시가지 정도로 쓴다
      if (eco) { const C = this.ecoCol(x, y, z, nx / l, ny / l, 1 / l, cut, fo, ub); this.put(P, i * h, j * h, z - oz, nx / l, ny / l, 1 / l, C[0], C[1], C[2], rdw * 255, qx, qy); }
      else this.put(P, i * h, j * h, z - oz, nx / l, ny / l, 1 / l, cut * 255, ub * 76, fo * 255, rdw * 255, qx, qy);
    }
    // 치맛단
    const drop = h * 1.2 + 1 + (S <= 1024 ? 40 : 0);      // ★ 건너뛴 직후 고운 조각을 굽는 동안 네 · 여덟 배 큰 조각과 맞닿는다 — 깎기 비탈에서 37 m 까지 어긋나 짧은 치마로는 하늘이 비쳤다
    const dq = drop / (RoadStd.tunnelH - RoadStd.tunnelCz + 0.45) / 8 * 32767;      // ★ 굴 좌표도 같이 내린다 — 안 내리면 치맛단이 굴 안에 풀색 장막으로 걸린다
    for (const r of (this.eco ? this.ibE : this.ibF).rim) { const o = r * 24, k = P.n++; P.u.copyWithin(k * 24, o, o + 24); P.f[k * 6 + 2] -= drop; P.s[k * 12 + 11] = Math.max(-32767, P.s[k * 12 + 11] - dq); }
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, P.ab, gl.STATIC_DRAW);
    const c = { b, x0, y0, oz, S, lo, hi, used: 0, bore, near: corr }; if (town) c.ct = rd.cities.reduce((a, q) => (HwyCity.dist(q, x0 + S / 2, y0 + S / 2) - q.R < HwyCity.dist(a, x0 + S / 2, y0 + S / 2) - a.R ? q : a));
    if (lo < rd.waterZ) {
      const g = S > 256 ? 8 : 2, e = S / g, Q = this.packer(6 * g * g), z = rd.waterZ - oz; c.wn = 6 * g * g;      // 꼭짓점 안개가 뭉개지지 않게 나눈다
      for (let a = 0; a < g; a++) for (let b = 0; b < g; b++) for (const [i, j] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) this.put(Q, (a + i) * e, (b + j) * e, z, 0, 0, 1, 0, 255, 0, 0, 1, 1);
      c.wb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, c.wb); gl.bufferData(gl.ARRAY_BUFFER, Q.ab, gl.STATIC_DRAW);
    }
    if (S <= 256) this.trees(c, S, (x, y) => {
      // ★ 나무는 '그려지는 면' 위에 심는다 — 격자가 성긴 등급(8~16 m)에서 정확한 지형 높이로 심으면 등성이 나무가 1 m 넘게 떴다
      const fx = clamp((x - x0) / h, 0, N - 1e-6), fy = clamp((y - y0) / h, 0, N - 1e-6), i = fx | 0, j = fy | 0, u = fx - i, v = fy - j, o = (j + 1) * W + i + 1;
      const a = Z[o], b = Z[o + 1], d = Z[o + W], e = Z[o + W + 1];      // indexBuf 와 같은 대각선으로 가른다
      if ((i + j) & 1) return u + v < 1 ? a + (b - a) * u + (d - a) * v : e + (d - e) * (1 - u) + (b - e) * (1 - v);
      return u > v ? a + (b - a) * u + (e - b) * v : a + (d - a) * v + (e - d) * u;
    });
    return c;
  },
  /** 나무 — 숲 정도에 따라 바둑판 자리마다. 가까운 조각은 두 단 원뿔 · 둥근 갓, 먼 조각은 네모뿔 하나 */
  trees(c, S, gz) {
    const hg = this.hg, rd = this.rd, near = S === 128 && !this.eco, st = near || S === 128 ? 7.5 : 12, V = [];
    const i0 = Math.ceil(c.x0 / st), i1 = Math.floor((c.x0 + S - 0.01) / st), j0 = Math.ceil(c.y0 / st), j1 = Math.floor((c.y0 + S - 0.01) / st);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const r = ihash(i * 7919 + j * 104729), r2 = ihash(i * 15731 - j * 789221), r3 = ihash(i * 3571 + j * 45413);
      const x = (i + r2 * 0.8 - 0.4) * st, y = (j + r3 * 0.8 - 0.4) * st;
      const Tn = rd.terrain(x, y), z = hg.z(x, y), f = hg.forest(x, y, z), q0 = hg.q.au;
      if (r > f * 1.05 && !(r > 0.993)) continue;                           // 숲이거나, 들판의 외딴 나무
      if (rd.occupied && rd.occupied(x, y, 6)) continue;
      const q = hg.proj(x, y); if (q.au < q.Eo + 11 && hg.over(q, z) < 0.5) continue;
      if (z < rd.waterZ + 0.6 || q0 < 250 && Math.abs(z - Tn) > 1.2) continue;
      const con = hg.nF(x, y, 1 / 260, 2, 0.5) + r2 * 0.5 > 0.18, H = (con ? 8.5 : 6.5) * (0.65 + r3 * 0.75) * (near ? 1 : 1.15), R = H * (con ? 0.24 : 0.42), v = 0.82 + r2 * 0.36;
      const col = con ? [46 * v, 74 * v, 38 * v] : [74 * v, 98 * v, 40 * v];
      V.push([x - c.x0, y - c.y0, Math.min(z, gz(x, y)) - c.oz - 0.3, H, R, con, col, r2 * 6.28]);
    }
    // 시설에 심은 나무 (hwysite.js siteTrees)
    for (const t of (typeof HwyFx !== 'undefined' && HwyFx.road === rd && HwyFx.trees) || []) {
      const x = t.x - c.x0, y = t.y - c.y0; if (x < 0 || y < 0 || x >= S || y >= S) continue;
      const r = ihash(Math.round(t.x * 13 + t.y * 7)), v = 0.86 + r * 0.3; V.push([x, y, (t.z == null ? Math.min(hg.z(t.x, t.y), gz(t.x, t.y)) : t.z) - c.oz - 0.2, t.H, t.H * 0.4, false, [72 * v, 98 * v, 42 * v], r * 6.28]);
    }
    if (!V.length) return;
    const per = near ? 90 : 45, P = this.packer(V.length * per), K = near ? 5 : 4;
    const cone = (x, y, z0, z1, R, col, a0, sq) => { for (let k = 0; k < K; k++) {
      const a = a0 + k * TAU / K, b = a0 + (k + 1) * TAU / K, m = (a + b) / 2, nz = 0.38;
      const p = (t, rr, z, o) => this.put(P, x + Math.cos(t) * rr, y + Math.sin(t) * rr, z, Math.cos(t) * 0.92, Math.sin(t) * 0.92, nz, col[0], col[1], col[2], o * 255, 0, 0);
      p(a, R, z0, sq ? 0 : 0.35); p(b, R, z0, sq ? 0 : 0.35); p(m, sq ? R * 0.6 : 0, z1, sq ? 0 : 1);
    } };
    const dome = (x, y, z0, z1, z2, R, col, dk, a0) => {
      const ring = near ? [[z0, R * 0.45, dk, 0.35], [z1, R, col, 0.75], [z1 + (z2 - z1) * 0.68, R * 0.66, col, 0.95]] : [[z0, R * 0.55, dk, 0.4], [z1 + (z2 - z1) * 0.25, R, col, 0.85]], n = K;
      for (let k = 0; k < n; k++) {
        const a = a0 + k * TAU / n, b = a0 + (k + 1) * TAU / n, v = (t, q, nz) => { const [z, r, c, o] = q, l = Math.sqrt(Math.max(0, 1 - nz * nz)); this.put(P, x + Math.cos(t) * r, y + Math.sin(t) * r, z, Math.cos(t) * l, Math.sin(t) * l, nz, c[0], c[1], c[2], o * 255, 0, 0); };
        for (let q = 0; q + 1 < ring.length; q++) { const A = ring[q], B = ring[q + 1], n0 = q ? 0.25 : -0.35, n1 = q ? 0.72 : 0.25; v(a, A, n0); v(b, A, n0); v(b, B, n1); v(a, A, n0); v(b, B, n1); v(a, B, n1); }
        const T = ring[ring.length - 1], n0 = near ? 0.72 : 0.35; v(a, T, n0); v(b, T, n0); v((a + b) / 2, [z2, 0, col, 1], 0.98);
      }
    };
    // 나무통 — 세모 기둥. 가벼움 등급 · 먼 조각에서 이걸 빼면 갓만 땅에 앉아 덤불처럼 보인다
    const stem = (x, y, z0, z1, r, col, a0) => { for (let k = 0; k < 3; k++) {
      const a = a0 + k * TAU / 3, b = a0 + (k + 1) * TAU / 3, p = (t, rr, z) => this.put(P, x + Math.cos(t) * rr, y + Math.sin(t) * rr, z, Math.cos(t) * 0.98, Math.sin(t) * 0.98, 0.2, col[0], col[1], col[2], 0, 0, 0);
      p(a, r, z0); p(b, r, z0); p((a + b) / 2, r * 0.8, z1);
    } };
    for (const [x, y, z, H, R, con, col, a] of V) {
      const TR = 1.18;                      // 가장자리를 뜯어낸 만큼 크게
      const dk = [col[0] * 0.72, col[1] * 0.72, col[2] * 0.72];
      if (con) {      // 침엽 — 단이 겹친 원뿔
        if (!near) { stem(x, y, z - 0.4, z + H * 0.34, Math.max(0.22, R * 0.17), [86, 68, 50], a); cone(x, y, z + H * 0.17, z + H * 0.75, R * TR, dk, a); cone(x, y, z + H * 0.40, z + H, R * 0.82, col, a + 0.6); continue; }
        cone(x, y, z + H * 0.10, z + H * 0.55, R * TR, dk, a); cone(x, y, z + H * 0.32, z + H * 0.78, R * 0.95, col, a + 0.6); cone(x, y, z + H * 0.56, z + H, R * 0.68, col, a + 1.2); cone(x, y, z + H * 0.14, z - 0.4, R * 0.16, [62, 50, 38], a, 1);
      } else {        // 활엽 — 허리가 굵고 정수리가 둥근 갓 (위 · 아래 두 단 + 어긋난 덩이)
        if (!near) { stem(x, y, z - 0.4, z + H * 0.46, Math.max(0.22, R * 0.13), [92, 74, 56], a); dome(x, y, z + H * 0.27, z + H * 0.55, z + H, R * TR, col, dk, a); continue; }
        dome(x, y, z + H * 0.18, z + H * 0.52, z + H, R * TR, col, dk, a); cone(x, y, z + H * 0.3, z - 0.4, R * 0.14, [70, 58, 44], a, 1);
      }
    }
    const gl = Render.gl; c.tb = gl.createBuffer(); c.tn = P.n; gl.bindBuffer(gl.ARRAY_BUFFER, c.tb); gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(P.ab, 0, P.n * 24), gl.STATIC_DRAW);
  },
  /** 갓길 띠 — 포장 끝(노면 높이)에서 받침(0.5 m 아래)까지. 노선 256 m 마다 한 덩이 */
  verges() {
    this.vgTodo = true;
  },
  bakeVerges() {
    const gl = Render.gl, rd = this.rd, hg = this.hg, st = 4, per = 128;       // st 칸(8 m) 마다
    this.vgTodo = false;
    for (let s = 0; s < rd.n - 1; s += per) {
      const e = Math.min(rd.n - 1, s + per), Q = [], ox = rd.X[s], oy = rd.Y[s], oz = Math.round(rd.z[s]), g = {};
      const at = (i, k, a, dz) => { const h = rd.H[i], sg = k ? -1 : 1, u = sg * a; g.e = rd.e[i]; g.med = hg.med[i]; return [rd.X[i] + Math.sin(h) * u - ox, rd.Y[i] - Math.cos(h) * u - oy, rd.z[i] + rd.crossZ(g, u) + dz - oz]; };
      const quad = (i, j, k, a0, a1, z0, z1, b0, b1, y0, y1) => { const p = [at(i, k, a0, z0), at(j, k, b0, y0), at(j, k, b1, y1), at(i, k, a1, z1)]; Q.push(p); };
      for (let i = s; i < e; i += st) {
        const j = Math.min(e, i + st), tun = hg.dT[i] > 0 && hg.dT[j] > 0, br = hg.dB[i] > 0 || hg.dB[j] > 0;
        if (tun || br) continue;
        for (let k = 0; k < 2; k++) {
          const E = hg.edge[k], A = hg.rIn[k], O = hg.rOut[k], D = hg.rDz[k], r = O[i] > 0 && O[j] > 0;
          const gap = r ? Math.min(A[i] - E[i], A[j] - E[j]) : 0;
          if (r && O[i] > E[i] - 0.5) {
            quad(i, j, k, O[i], O[i] + 2.4, D[i] - 0.02, D[i] - 0.62, O[j], O[j] + 2.4, D[j] - 0.02, D[j] - 0.62);
            if (gap < 5) quad(i, j, k, E[i] - 0.3, Math.max(E[i], A[i] + 0.3), -0.06, D[i] - 0.06, E[j] - 0.3, Math.max(E[j], A[j] + 0.3), -0.06, D[j] - 0.06);
            else {
              quad(i, j, k, E[i], E[i] + 2, -0.02, -0.56, E[j], E[j] + 2, -0.02, -0.56);
              quad(i, j, k, A[i], A[i] - 2, D[i] - 0.02, D[i] - 0.56, A[j], A[j] - 2, D[j] - 0.02, D[j] - 0.56);
            }
          } else quad(i, j, k, E[i], E[i] + 2.4, -0.02, -0.62, E[j], E[j] + 2.4, -0.02, -0.62);
          // 벌어진 중앙분리대 — 양쪽 포장 안쪽 끝에서 안으로
          const m0 = hg.med[i], m1 = hg.med[j];
          if (m0 > 2.6 || m1 > 2.6) { const w0 = Math.min(1.6, Math.max(0, m0 - 1)), w1 = Math.min(1.6, Math.max(0, m1 - 1)); quad(i, j, k, m0 - 0.5, m0 - 0.5 - w0, -0.02, -0.55, m1 - 0.5, m1 - 0.5 - w1, -0.02, -0.55); }
        }
      }
      if (!Q.length) continue;
      const P = this.packer(Q.length * 6);
      for (const p of Q) {
        const [a, b, , d] = p; let nx = (b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]), ny = (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]), nz = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
        const l = (nz < 0 ? -1 : 1) * (Math.hypot(nx, ny, nz) || 1); nx /= l; ny /= l; nz /= l;
        const eco = this.eco, C = eco && this.ecoCol(p[0][0] + ox, p[0][1] + oy, 1e4, 0, 0, 1, 0, 0);
        for (const w of [0, 1, 2, 0, 2, 3]) eco ? this.put(P, p[w][0], p[w][1], p[w][2], nx, ny, nz, C[0], C[1], C[2], 0, 1, 1) : this.put(P, p[w][0], p[w][1], p[w][2], nx, ny, nz, 110, 0, 0, 0, 1, 1);
      }
      const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, P.ab, gl.STATIC_DRAW);
      let r = 0; for (const p of Q) for (const v of p) if (Array.isArray(v)) r = Math.max(r, Math.hypot(v[0], v[1], v[2]));
      this.vg.push({ b, n: P.n, x: ox, y: oy, oz, r });
    }
  },

  /* ---------- 그리기 (render.js glFlush 의 맨 앞) ---------- */
  env: {
    day: { top: [0.20, 0.42, 0.74], bot: [0.72, 0.82, 0.90], glow: [0.55, 0.50, 0.38], sun: [1.12, 1.04, 0.88], amb: [0.50, 0.58, 0.68], cC: [1.0, 1.0, 1.0], cD: [0.70, 0.76, 0.84], cov: 0.53, star: 0, disc: 1.0, el: 0.95 },
    dusk: { top: [0.13, 0.19, 0.38], bot: [0.86, 0.56, 0.38], glow: [0.95, 0.45, 0.16], sun: [0.95, 0.50, 0.24], amb: [0.30, 0.29, 0.38], cC: [1.0, 0.70, 0.48], cD: [0.42, 0.34, 0.42], cov: 0.50, star: 0.12, disc: 1.0, el: 0.13 },
    night: { top: [0.016, 0.027, 0.065], bot: [0.070, 0.100, 0.165], glow: [0.03, 0.04, 0.06], sun: [0.13, 0.16, 0.23], amb: [0.115, 0.140, 0.205], cC: [0.10, 0.12, 0.17], cD: [0.03, 0.04, 0.07], cov: 0.56, star: 1.0, disc: 0, el: 0.8 },
  },
  /** 이 장면의 빛 · 안개 값 (본선 다각형 셰이더도 같은 것을 쓴다) */
  setEnv(sc) {
    const E = Object.assign({}, this.env[sc.timeOfDay] || this.env.day), rain = sc.weather === 'rain';
    if (rain) { const gy = (c, k) => { const m = (c[0] + c[1] + c[2]) / 3; return c.map((v) => lerp(v, m * k, 0.8)); }; E.top = gy(E.top, 1.15); E.bot = gy(E.bot, 0.82); E.sun = E.sun.map((v) => v * 0.25); E.glow = E.glow.map((v) => v * 0.15); E.amb = E.amb.map((v) => v * 0.95); E.cov = 0.24; E.cC = gy(E.cC, 0.72); E.cD = gy(E.cD, 0.70); E.disc = 0; E.star = 0; }
    const x = Math.cos(sc.sunAz), y = Math.sin(sc.sunAz), l = Math.hypot(1, E.el), W = [x / l, y / l, E.el / l], R = Render;
    E.W = W; E.C = [W[0] * R.rx + W[1] * R.ry + W[2] * R.rz, W[0] * R.ux + W[1] * R.uy + W[2] * R.uz, W[0] * R.fx + W[1] * R.fy + W[2] * R.fz];
    E.U = [R.rz, R.uz, R.fz];
    E.fog = sc.inTunnel ? [1 / 900, 1.2, 0.35] : rain ? [1 / 900, 1.15, 0.97] : sc.timeOfDay === 'night' ? [1 / 4200, 1.0, 0.96] : [1 / 4600, 1.12, 0.96];
    E.lamp = sc.timeOfDay === 'night' && !sc.spectate ? [2.6, 0.86, 55, 0] : sc.inTunnel && !sc.spectate ? [1.1, 0.86, 45, 0] : [0, 0, 1, 0];
    E.wet = rain && !sc.inTunnel ? 1 : 0; E.cs = sc.inTunnel ? 0 : E.disc * 0.55;      // 굴 안에는 물웅덩이 · 구름 그림자가 없다
     E.time = sc.time || 0;
    this.E = E;
    const ek = sc.timeOfDay + sc.weather; if (this.eco && this.ek !== ek && this.rd) { this.clear(); this.vgTodo = true; this.first = true; } this.ek = ek;
    return E;
  },
  uniEnv(P) {
    const gl = Render.gl, E = this.E, U = (k) => Render._uni(P, k), v3 = (k, v) => { const l = U(k); if (l) gl.uniform3f(l, v[0], v[1], v[2]); };
    v3('sTop', E.top); v3('sBot', E.bot); v3('sGlow', E.glow); v3('cSun', E.C); v3('cUp', E.U); v3('fogP', E.fog); v3('sun', E.W); v3('sunC', E.sun); v3('ambC', E.amb);
    gl.uniform4f(U('lamp'), E.lamp[0], E.lamp[1], E.lamp[2], 0);
    const c = U('cs'); if (c) gl.uniform4f(c, E.time * 0.0011 % 1, E.time * 0.0006 % 1, E.cs, 0);
  },
  /* 카메라가 굴 속이면 바깥은 두 갱구로만 보인다 — 산에 가려질 땅 · 나무를 GPU 에 보내지 않는다.
     ★ 갱구까지보다 가까운 조각만 버리면 안 되고(갱구를 품은 조각이 있다) 조각의 먼 끝으로 재야 갱구 둘레 땅이 비지 않는다 */
  holes() {
    const R = Render, rd = this.rd, hg = this.hg, l = hg.last, q = hg.proj(R.cx, R.cy), i = q.i, u = q.au; hg.last = l;
    const s = i * hg.ds, st = rd.structs.find((v) => v.type === 'tunnel' && s > v.s0 + 6 && s < v.s1 - 6); if (!st || Math.abs(q.along) > 6) return null;      // q.far 는 성긴 격자라 못 쓴다
    const h = R.cz - rd.z[i]; if (u > hg.edge[0][i] + 1.5 || u < hg.med[i] - 1.5 || h > 7 || h < -2) return null;
    return [st.s0, st.s1].map((e) => { const g = rd.at(e), k = q.u, x = g.x + Math.sin(g.hdg) * k - R.cx, y = g.y - Math.cos(g.hdg) * k - R.cy, z = g.z + 3 - R.cz, d = Math.hypot(x, y, z); return { x: x / d, y: y / d, z: z / d, d, a: Math.atan2(22, d) }; })
      .filter((h) => h.d < 1 || h.x * R.fx + h.y * R.fy + h.z * R.fz > -0.3);
  },
  through(h, x, y, z, r) {
    const R = Render, dx = x - R.cx, dy = y - R.cy, dz = z - R.cz, d = Math.hypot(dx, dy, dz);
    if (d + r < h.d - 4) return false; if (d <= r) return true;
    return Math.acos(clamp((dx * h.x + dy * h.y + dz * h.z) / d, -1, 1)) < Math.asin(r / d) + h.a;
  },
  draw(gl, n, F) {
    const R = Render, W = gl.canvas.width, H = gl.canvas.height, E = this.E;
    const off = (keep) => { for (let a = 0; a < 6; a++) if (!keep.includes(a)) gl.disableVertexAttribArray(a); };
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.noise);
    // 조각 고르기
    if (this.vgTodo) this.bakeVerges();
    this.fr = (this.fr || 0) + 1; this.list = []; 
    const jump = Math.hypot(R.cx - (this.px || 0), R.cy - (this.py || 0)) > 250; this.px = R.cx; this.py = R.cy;       // 화면이 멀리 옮겨 갔으면 이번 장에서 넉넉히 굽는다
    this.t1 = performance.now() + (this.first ? 900 : jump ? 350 : this.budget); this.first = false;
    const RS = 2048, cx = Math.floor(R.cx / RS), cy = Math.floor(R.cy / RS), rad = this.E.fog[0] > 1 / 1500 ? 2 : this.eco ? 3 : 4;
    for (let i = cx - rad; i <= cx + rad; i++) for (let j = cy - rad; j <= cy + rad; j++) this.pick(i * RS, j * RS, RS);
    const hole = this.holes(), vis = (x, y, z, r) => !hole || hole.some((h) => this.through(h, x, y, z, r));
    if (hole) this.list = this.list.filter((c) => vis(c.x0 + c.S / 2, c.y0 + c.S / 2, (c.lo + c.hi) / 2, Math.hypot(c.S * 0.7072, (c.hi - c.lo) / 2 + (c.tb ? 7 : 0))));
    this.list.sort((a, b) => a.d - b.d);
    // 땅
    const bind = (P, list, fn) => {
      gl.useProgram(P); const U = (k) => R._uni(P, k), A = P._al || (P._al = ['p', 'nr', 'm', 'b'].map((k) => gl.getAttribLocation(P, k)));
      this.uniEnv(P); gl.uniform1i(U('N'), 0); gl.uniform2f(U('f'), R.focal / (W / 2), R.focal / (H / 2)); gl.uniform2f(U('d'), (F + n) / (F - n), -2 * F * n / (F - n));
      gl.uniform3f(U('cR'), R.rx, R.ry, R.rz); gl.uniform3f(U('cU'), R.ux, R.uy, R.uz); gl.uniform3f(U('cF'), R.fx, R.fy, R.fz);
      if (U('wet')) gl.uniform1f(U('wet'), E.wet); if (U('tm')) gl.uniform1f(U('tm'), E.time % 4000); if (U('eye')) gl.uniform3f(U('eye'), R.cx, R.cy, R.cz); if (U('wz')) gl.uniform1f(U('wz'), this.rd.waterZ);
      off(A); const uo = U('o'), uw = U('oW'), ut = U('ct'); let city = null;
      for (const c of list) fn(c, (b, x, y, z) => {
        if (ut && c.ct && c.ct !== city) { city = c.ct; gl.uniform4f(ut, city.x, city.y, city.c, city.sn); }
        gl.uniform3f(uo, x - R.cx, y - R.cy, z - R.cz); if (uw) gl.uniform3f(uw, x, y, z);
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        const pt = (i, sz, ty, no, of) => { if (A[i] < 0) return; gl.enableVertexAttribArray(A[i]); gl.vertexAttribPointer(A[i], sz, ty, no, 24, of); };
        pt(0, 3, gl.FLOAT, false, 0); pt(1, 4, gl.BYTE, true, 12); pt(2, 4, gl.UNSIGNED_BYTE, true, 16); pt(3, 2, gl.SHORT, true, 20);
      });
    };
    const eco = this.eco, ib = eco ? this.ibE : this.ibF, mesh = (c, go) => { go(c.b, c.x0, c.y0, c.oz); gl.drawElements(gl.TRIANGLES, ib.n, gl.UNSIGNED_SHORT, 0); };
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib.b);
    if (eco) { bind(this.pG, this.list.filter((c) => !c.bore && !c.ct), mesh); const T = this.list.filter((c) => !c.bore && c.ct); if (T.length) bind(this.pGs, T, mesh); bind(this.pGc, this.list.filter((c) => c.bore), mesh); }
    else bind(this.pG, this.list, mesh);
    bind(eco ? this.pW : this.pG, this.list.filter((c) => c.wb), (c, go) => { go(c.wb, c.x0, c.y0, c.oz); gl.drawArrays(gl.TRIANGLES, 0, c.wn); });
    bind(this.pG, this.vg.filter((v) => Math.hypot(v.x - R.cx, v.y - R.cy) < R.drawDist + 300 && vis(v.x, v.y, v.oz, v.r)), (v, go) => { go(v.b, v.x, v.y, v.oz); gl.drawArrays(gl.TRIANGLES, 0, v.n); });
    bind(this.pT, this.list.filter((c) => c.tb && (!this.lite || c.d < (this.sw ? 220 : eco ? 300 : 520))), (c, go) => { go(c.tb, c.x0, c.y0, c.oz); gl.drawArrays(gl.TRIANGLES, 0, c.tn); });
    // 하늘
    const P = this.pS; gl.useProgram(P);
    const U = (k) => R._uni(P, k);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.noise);
    gl.uniform1i(U('N'), 0); this.uniEnv(P);
    gl.uniform2f(U('iF'), W / 2 / R.focal, H / 2 / R.focal);
    gl.uniform3f(U('rX'), R.rx, R.ry, R.rz); gl.uniform3f(U('rY'), R.ux, R.uy, R.uz); gl.uniform3f(U('rZ'), R.fx, R.fy, R.fz);
    gl.uniform4f(U('cl'), E.time * 0.00035, E.time * 0.0002, E.cov, E.disc); gl.uniform3f(U('clC'), ...E.cC); gl.uniform3f(U('clD'), ...E.cD); gl.uniform3f(U('sunW'), ...E.W); gl.uniform1f(U('star'), E.star);
    gl.uniform2f(U('cp'), (R.cx / 90000) % 1, (R.cy / 90000) % 1);
    const lp = gl.getAttribLocation(P, 'p');
    gl.disable(gl.BLEND); gl.depthMask(false); gl.bindBuffer(gl.ARRAY_BUFFER, eco ? this.sg : this.sq); gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 2, gl.FLOAT, false, 0, 0); off([lp]);
    gl.drawArrays(gl.TRIANGLES, 0, eco ? 2304 : 3); gl.depthMask(true);
    off([]);
    const cap = R.lost ? 700 : 1400; if (this.ch.size > cap) for (const [k, c] of this.ch) if (c.used < this.fr - 240) { this.drop(c); this.ch.delete(k); if (this.ch.size < cap * 0.8) break; }
  },
  get(x0, y0, S, must) {
    const k = S + ':' + x0 + ':' + y0; let c = this.ch.get(k);
    if (!c) { if (!must && performance.now() > this.t1) return null; c = this.bake(x0, y0, S); this.ch.set(k, c); }
    c.used = this.fr; return c;
  },
  /** 네 갈래 나무 — 가까울수록, 길에 닿을수록 잘게. 아직 못 구운 조각은 큰 조각으로 버틴다 */
  pick(x0, y0, S) {
    const R = Render, mx = x0 + S / 2, my = y0 + S / 2, d = Math.hypot(Math.max(0, Math.abs(R.cx - mx) - S / 2), Math.max(0, Math.abs(R.cy - my) - S / 2));
    // 시야 밖 — 넉넉한 공으로
    const r = S * 0.72 + 160, dx = mx - R.cx, dy = my - R.cy, fz = dx * R.fx + dy * R.fy + (0 - 0) * R.fz, rx = dx * R.rx + dy * R.ry;
    if (d > 0 && Math.abs(R.fz) < 0.75 && (fz < -r || Math.abs(rx) > (Math.max(0, fz) + r) * (R.W / 2 / R.focal) + r)) return;
    if (S > 128) {
      const T = this.touches(x0, y0, S), lim = T ? (S === 256 ? (this.eco ? 420 : 1100) : S === 512 ? (this.eco ? 1300 : 2400) : S * (this.eco ? 2 : 3.4)) : S * (this.eco ? 0.8 : S === 512 ? 2.1 : 1.35) * (R.quality || 1);
      if (d < lim) {
        const h = S / 2, need = [[x0, y0], [x0 + h, y0], [x0, y0 + h], [x0 + h, y0 + h]];
        if (S > 512 || need.every(([a, b]) => this.get(a, b, h))) { for (const [a, b] of need) this.pick(a, b, h); return; }
      }
    }
    const c = this.get(x0, y0, S, true); c.d = d;
    // 구운 조각은 실제 높이까지 아는 공으로 한 번 더 거른다
    const hz = (c.hi - c.lo) / 2 + (c.tb ? 7 : 0), rr = Math.hypot(S * 0.7072, hz), zz = (c.lo + c.hi) / 2 - R.cz, z = dx * R.fx + dy * R.fy + zz * R.fz, x = dx * R.rx + dy * R.ry + zz * R.rz, y = dx * R.ux + dy * R.uy + zz * R.uz, kx = R.W / 2 / R.focal, ky = R.H / 2 / R.focal;
    if (z < -rr || Math.abs(x) > Math.max(0, z) * kx + rr * Math.hypot(1, kx) || Math.abs(y) > Math.max(0, z) * ky + rr * Math.hypot(1, ky)) return;
    this.list.push(c);
  },
};
