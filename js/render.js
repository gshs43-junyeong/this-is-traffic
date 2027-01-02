/* =============================================================================
   render.js — 원근 투영 기반 도로 렌더러

   도로 중심선은 실제 3차원 좌표(X, Y, 계획고 Z)로 만들어져 있으므로,
   흔한 의사 3D(가짜 곡률 누적) 대신 진짜 카메라 변환으로 그린다.
   덕분에 평면곡선·종단곡선·편경사가 화면에서 서로 어긋나지 않는다.

   그리는 순서는 화가 알고리즘 — 먼 스트립부터 그리고, 각 스트립에 속한
   차량을 그 자리에서 함께 그린다. 그래야 언덕 너머의 차가 언덕에 가려진다.
   ========================================================================== */
'use strict';

const SKY = {
  day: { top: '#5b93cc', bot: '#c9dced', haze: '#b7cbdc', amb: 1.00, sun: 0.95, road: '#4a4a4d', conc: '#8d8b84', edge: '#3c3c3e', grass: '#5f7a44', rock: '#7d766a', water: '#3f6b86' },
  dusk: { top: '#22345f', bot: '#e0895a', haze: '#8d7b78', amb: 0.66, sun: 0.55, road: '#3a3a3f', conc: '#686660', edge: '#2f2f33', grass: '#4a5c39', rock: '#645d55', water: '#385668' },
  night: { top: '#050912', bot: '#101a2c', haze: '#141d31', amb: 0.30, sun: 0.10, road: '#26262b', conc: '#47474a', edge: '#1d1d21', grass: '#26301f', rock: '#33302c', water: '#1b2a38' },
};

// 본선 형상과 램프의 실제 접속 범위만 그린다.
const RAMP_VISUAL_EXTENSION = 0;

const Render = {
  ctx: null, W: 0, H: 0,
  fov: 58 * Math.PI / 180,
  drawDist: 1100,
  quality: 1,

  /* ---------- 카메라 ---------- */
  setup(ctx, W, H, cam) {
    this.ctx = ctx; this.W = W; this.H = H;
    this.cx = cam.x; this.cy = cam.y; this.cz = cam.z;
    const yaw = cam.yaw, pit = cam.pitch, rol = cam.roll || 0;
    const cyw = Math.cos(yaw), syw = Math.sin(yaw), cp = Math.cos(pit), sp = Math.sin(pit);
    this.fx = cyw * cp; this.fy = syw * cp; this.fz = sp;          // 시선
    let rx = syw, ry = -cyw, rz = 0;                                // 오른쪽
    let ux = -cyw * sp, uy = -syw * sp, uz = cp;                    // 위
    if (rol) {                                                       // 편경사에 따른 롤
      const cr = Math.cos(rol), sr = Math.sin(rol);
      const nrx = rx * cr + ux * sr, nry = ry * cr + uy * sr, nrz = rz * cr + uz * sr;
      ux = ux * cr - rx * sr; uy = uy * cr - ry * sr; uz = uz * cr - rz * sr;
      rx = nrx; ry = nry; rz = nrz;
    }
    this.rx = rx; this.ry = ry; this.rz = rz;
    this.ux = ux; this.uy = uy; this.uz = uz;
    this.focal = (H / 2) / Math.tan(this.fov / 2);
    this.horizon = H / 2 + this.focal * Math.tan(pit);
    // 폴리곤 작업용 스크래치
    if (!this._ax) {
      this._ax = new Float64Array(64); this._ay = new Float64Array(64); this._az = new Float64Array(64);
      this._bx = new Float64Array(72); this._by = new Float64Array(72); this._bz = new Float64Array(72);
    }
    this._n = 0;
  },

  /* ---------- 폴리곤 ---------- */
  begin() { this._n = 0; },
  /** 월드 좌표 한 점을 카메라 좌표로 바꿔 쌓는다 */
  add(x, y, z) {
    const dx = x - this.cx, dy = y - this.cy, dz = z - this.cz;
    const n = this._n;
    if (n >= 64) return;
    this._ax[n] = dx * this.rx + dy * this.ry + dz * this.rz;
    this._ay[n] = dx * this.ux + dy * this.uy + dz * this.uz;
    this._az[n] = dx * this.fx + dy * this.fy + dz * this.fz;
    this._n = n + 1;
  },
  /** 근평면 클리핑 후 화면 경로를 만든다. 그릴 것이 없으면 false */
  path() {
    const NEAR = 0.12, n = this._n;
    if (n < 3) return false;
    const ax = this._ax, ay = this._ay, az = this._az;
    const bx = this._bx, by = this._by, bz = this._bz;
    let m = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const zi = az[i], zj = az[j];
      const ini = zi >= NEAR, inj = zj >= NEAR;
      if (ini) { bx[m] = ax[i]; by[m] = ay[i]; bz[m] = zi; m++; }
      if (ini !== inj) {
        const t = (NEAR - zi) / (zj - zi);
        bx[m] = ax[i] + (ax[j] - ax[i]) * t;
        by[m] = ay[i] + (ay[j] - ay[i]) * t;
        bz[m] = NEAR; m++;
      }
      if (m >= 70) break;
    }
    if (m < 3) return false;
    const ctx = this.ctx, W2 = this.W / 2, H2 = this.H / 2, f = this.focal;
    ctx.beginPath();
    for (let i = 0; i < m; i++) {
      const iz = f / bz[i];
      const px = W2 + bx[i] * iz, py = H2 - by[i] * iz;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    return true;
  },
  fill(style) {
    if (this.gl) { this.glPoly(style); this._n = 0; return; }
    if (this.path()) { this.ctx.fillStyle = style; this.ctx.fill(); }
    this._n = 0;
  },

  /* =====================================================================
     WebGL 백엔드 — 깊이 버퍼로 가림을 픽셀 단위로 판정한다.
     ★ 캔버스 2D 의 화가 알고리즘(먼 것부터 덧칠)은 면 순서가 조금만 어긋나도 앞차가
     깨지고, 근거리 면을 직접 잘라야 했다. 장면 코드는 그대로 두고 칠하는 곳만 바꾼다:
     fill() 이 다각형을 삼각형 버퍼에 쌓고, flush() 가 한 번에 GPU 로 그린다.
     WebGL 이 없거나 문맥을 잃으면 예전 캔버스 2D 경로로 그대로 돈다.
     ===================================================================== */
  layer: 0,            // 노면 위 표시(차선·그림자 등) 층 — 같은 면 위에서 깜빡이지 않게 카메라 쪽으로 당긴다
  /** GPU 없이 도는 브라우저인가 — 계단 제거(4 배 표본)는 만들 때만 정할 수 있어 미리 알아본다 */
  probe() {
    try {
      const g = document.createElement('canvas').getContext('webgl'), x = g && g.getExtension('WEBGL_debug_renderer_info'), r = x ? String(g.getParameter(x.UNMASKED_RENDERER_WEBGL)) : '';
      const l = g && g.getExtension('WEBGL_lose_context'); if (l) l.loseContext();
      return /swiftshader|llvmpipe|software|basic render/i.test(r);
    } catch (e) { return false; }
  },
  initGL(canvas) {
    let gl = null;
    if (this.sw === undefined) this.sw = this.probe();
    try { gl = canvas.getContext('webgl', { alpha: true, antialias: !this.sw, premultipliedAlpha: true, depth: true }); } catch (e) { gl = null; }
    if (!gl) return false;
    const sh = (type, src) => {
      const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o);
      if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o));
      return o;
    };
    const prog = (vs, fs) => {
      const p = gl.createProgram();
      gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      return p;
    };
    try {
      // 정점은 이미 카메라 좌표(오른쪽 x · 위 y · 앞 z)라 투영만 한다
      const VS = 'attribute vec3 p;attribute vec4 c;attribute vec2 q;uniform vec2 f;uniform vec2 d;varying vec4 v;varying vec2 w;' +
        'void main(){v=c;w=q;gl_Position=vec4(p.x*f.x,p.y*f.y,d.x*p.z+d.y,p.z);}';
      this.pSolid = prog(VS, 'precision mediump float;varying vec4 v;void main(){gl_FragColor=vec4(v.rgb*v.a,v.a);}');
      // 빛 번짐 — 사각형 안에서 가운데가 밝고 가장자리로 사라진다 (더하기 합성)
      this.pGlow = prog(VS, 'precision mediump float;varying vec4 v;varying vec2 w;void main(){float r=length(w);float k=clamp(1.0-r,0.0,1.0);k=k*k*(0.35+0.65*k);gl_FragColor=vec4(v.rgb*v.a*k,v.a*k);}');
      // 그림 붙인 사각형 (도로 표지판 글씨) — 밝기 k 는 낮 · 밤에 맞춘다
      this.pTex = prog('attribute vec3 p;attribute vec2 q;uniform vec2 f;uniform vec2 d;varying vec2 w;void main(){w=q;gl_Position=vec4(p.x*f.x,p.y*f.y,d.x*p.z+d.y,p.z);}',
        'precision mediump float;varying vec2 w;uniform sampler2D t;uniform float k;void main(){vec4 c=texture2D(t,w);gl_FragColor=vec4(c.rgb*k,1.0);}');
    } catch (e) { console.warn('WebGL 셰이더 실패 — 캔버스 2D 로 그린다', e); return false; }
    this.gl = gl;
    this._prog = prog;
    this.vb = { p: gl.createBuffer(), c: gl.createBuffer(), q: gl.createBuffer() };
    const mk = () => ({ p: new Float32Array(3 * 65536), c: new Uint8Array(4 * 65536), q: null, n: 0 });
    this.bOp = mk(); this.bTr = mk(); this.bMk = mk();
    this.bGl = mk(); this.bGl.q = new Float32Array(2 * 65536);
    this.colCache = new Map();
    this.texCache = new Map(); this.texQ = new Map();
    this.glCv = canvas;
    if (!canvas._wired) {
      canvas._wired = true;
      canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (canvas !== this.glCv) return; this.gl = null; this.lost = (this.lost || 0) + 1; if (this.onLost) this.onLost(); this.waitBack(1500); });
      canvas.addEventListener('webglcontextrestored', () => { if (canvas === this.glCv && !this.gl) this.revive(canvas); });
    }
    return true;
  },
  /** ★ 문맥을 잃으면(기억 부족 · 절전 · 드라이버 재시작) 되살린다. 브라우저가 돌려주지 않으면 판을 새로 갈아 끼운다 —
      예전에는 잃은 채로 두어 3D 가 사라지고 하늘만 남았다 */
  waitBack(ms) {
    clearTimeout(this._wt);
    this._wt = setTimeout(() => {
      if (this.gl) return;
      if (document.hidden) return this.waitBack(1000);      // 뒤에 가려진 동안은 받아도 곧 다시 잃는다
      const old = this.glCv, cv = old.cloneNode(false); old.replaceWith(cv);
      if (!this.revive(cv)) this.waitBack(Math.min(ms * 2, 30000));
    }, ms);
  },
  revive(canvas) {
    this.pHwy = this.pTexF = null; this._fxOk = this._an = undefined; this.fxT = null;
    let ok = false; safe('되살리기', () => { ok = this.initGL(canvas); }); if (!ok) { this.gl = null; this.glCv = canvas; return false; }
    for (const m of [typeof HwyTerra !== 'undefined' && HwyTerra, typeof HwStatic !== 'undefined' && HwStatic, typeof HwyCity !== 'undefined' && HwyCity, CarGL]) if (m && m.forget) m.forget();
    clearTimeout(this._wt); if (this.onBack) this.onBack(canvas); return true;
  },
  /** '#rgb' · '#rrggbb' · '#rrggbbaa' · 'rgb()' · 'rgba()' -> [r,g,b,a] (0~255). 같은 문자열은 다시 풀지 않는다 */
  color(str) {
    if (!this.colCache) this.colCache = new Map();    // WebGL 없이도 색 풀이는 쓴다 (주차장 고정 메쉬 등)
    let c = this.colCache.get(str);
    if (c) return c;
    if (str[0] === '#') {
      let h = str.slice(1);
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      c = [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), h.length >= 8 ? parseInt(h.slice(6, 8), 16) : 255];
    } else {
      const m = str.match(/[\d.]+/g) || [0, 0, 0];
      c = [+m[0], +m[1], +m[2], m.length > 3 ? Math.round(+m[3] * 255) : 255];
    }
    if (this.colCache.size > 30000) this.colCache.clear();
    this.colCache.set(str, c);
    return c;
  },
  _grow(b, need) {
    if (b.n + need <= b.p.length / 3) return;
    let cap = b.p.length / 3; while (cap < b.n + need) cap *= 2;
    const p = new Float32Array(cap * 3); p.set(b.p); b.p = p;
    const c = new Uint8Array(cap * 4); c.set(b.c); b.c = c;
    if (b.q) { const q = new Float32Array(cap * 2); q.set(b.q); b.q = q; }
  },
  _vert(b, x, y, z, col, a) {
    const i = b.n++;
    b.p[i * 3] = x; b.p[i * 3 + 1] = y; b.p[i * 3 + 2] = z;
    b.c[i * 4] = col[0]; b.c[i * 4 + 1] = col[1]; b.c[i * 4 + 2] = col[2]; b.c[i * 4 + 3] = a;
  },
  glPoly(style) {
    const n = this._n;
    if (n < 3) return;
    const ax = this._ax, ay = this._ay, az = this._az;
    const rec = this.rec;
    let front = !!rec;
    if (!rec) for (let i = 0; i < n; i++) if (az[i] > 0.25) { front = true; break; }
    if (!front) return;                              // 통째로 카메라 뒤 — GPU 까지 보낼 필요 없다
    let col = this.color(style); const dk = this.dimK;
    if (dk && !rec) col = [col[0] * dk, col[1] * dk, col[2] * dk, col[3]];                // 굴 안의 차
    let a = Math.round(col[3] * this.ctx.globalAlpha);
    if (a <= 0) return;
    if (this.grain && a > 252) a = 252;              // 노면 표시 — 셰이더가 이 값에만 아스팔트 잔결 · 물기를 입힌다 (차 지붕에 얼룩이 지지 않게)
    const b = a < 250 ? this.bTr : this.bOp;
    this._grow(b, (n - 2) * 3);
    if (rec && a >= 250) a = 200 + this.layer * 8 + (this.grain ? 4 : 0);      // 기록 중 — 층은 셰이더가 푼다 (hwstatic.js)
    const k = rec ? 1 : 1 - this.layer * 0.0025;              // 층마다 시선 방향으로 0.25 % 당긴다 (화면 위치는 그대로)
    for (let i = 1; i < n - 1; i++) {
      this._vert(b, ax[0] * k, ay[0] * k, az[0] * k, col, a);
      this._vert(b, ax[i] * k, ay[i] * k, az[i] * k, col, a);
      this._vert(b, ax[i + 1] * k, ay[i + 1] * k, az[i + 1] * k, col, a);
    }
  },
  /** 고속도로 장면의 다각형 — 안개 · 전조등을 땅(terrain.js)과 같은 식으로 픽셀마다. 위를 보는 면(노면)에는 잔결 */
  hwyProgs() {
    if (this.pHwy) return this.pHwy;
    const dv = this.gl.getExtension('OES_standard_derivatives');
    const VS = 'attribute vec3 p;attribute vec4 c;uniform vec2 f;uniform vec2 d;uniform vec3 cR;uniform vec3 cU;uniform vec3 cF;uniform vec3 oW;varying vec4 v;varying vec3 c0;varying vec3 w;void main(){v=c;c0=p;w=oW+cR*p.x+cU*p.y+cF*p.z;gl_Position=vec4(p.x*f.x,p.y*f.y,d.x*p.z+d.y,p.z);}';
    this.pHwy = this._prog(HwyTerra.lite ? HwyTerra.fogVS(VS, 'c0') : VS, this.hwyFS());
    this.pTexF = this._prog('attribute vec3 p;attribute vec2 q;uniform vec2 f;uniform vec2 d;varying vec2 w;varying vec3 c0;void main(){w=q;c0=p;gl_Position=vec4(p.x*f.x,p.y*f.y,d.x*p.z+d.y,p.z);}',
      HW_GLSL.head + 'varying vec2 w;varying vec3 c0;uniform sampler2D t;uniform float k;' + HW_GLSL.sky + 'void main(){vec4 c=texture2D(t,w);gl_FragColor=vec4(fogged(c.rgb*k,c0),1.0);}');
    return this.pHwy;
  },
  /** 도로 다각형의 조각 셰이더 — 매 프레임 올리는 것(차)과 구워 둔 것(hwstatic.js)이 같이 쓴다 */
  hwyFS() {
    if (HwyTerra.eco) return HW_GLSL.head + 'varying vec4 v;varying vec4 fgV;void main(){gl_FragColor=vec4(mix(v.rgb,fgV.rgb,fgV.a)*v.a,v.a);}';
    const dv = this.gl.getExtension('OES_standard_derivatives');
    return (dv ? '#extension GL_OES_standard_derivatives : enable\n' : '') + (HwyTerra.lite ? '#define LITE\n#define LITEF\n' : '') + HW_GLSL.head + 'varying vec4 v;varying vec3 c0;varying vec3 w;uniform sampler2D N;uniform float wet;uniform vec4 cs;' + HW_GLSL.sky + HW_GLSL.cloud +
      'void main(){vec3 col=v.rgb*(1.0-0.32*(1.0-cloudS(w.xy)));float D=length(c0);' +
      (dv ? 'if(D<' + (HwyTerra.lite ? '60' : '220') + '.0){vec3 nn=normalize(cross(dFdx(w),dFdy(w)));float up=smoothstep(0.96,0.995,abs(nn.z))*step(v.a,0.995)*step(0.985,v.a);float g=(texture2D(N,w.xy/1.7).x-0.5)*0.30*clamp(1.0-D/45.0,0.0,1.0)+(texture2D(N,w.xy/9.0).y-0.5)*0.20*clamp(1.0-D/220.0,0.0,1.0)+(texture2D(N,w.xy/47.0).z-0.5)*0.10;g*=1.0-0.55*smoothstep(0.35,0.5,v.r)*(1.0-smoothstep(0.75,0.9,v.r));col*=1.0+g*up;' +      // 콘크리트는 골재 얼룩이 아스팔트보다 옅다
        'if(wet>0.0){float pud=smoothstep(0.52,0.70,texture2D(N,w.xy/11.0).w)*up;vec3 e=c0/D;float ce=clamp(-dot(e,cUp),0.0,1.0);col=mix(col*(1.0-0.25*up),skyCol(e+cUp*2.0*ce),up*(0.06+0.55*pow(1.0-ce,5.0))*(0.35+0.65*pud));}}' : '') +
      'gl_FragColor=vec4(fogged(lit2(col,c0),c0)*v.a,v.a);}';
  },
  /** 카메라 좌표의 점 하나 */
  camPt(x, y, z) {
    const dx = x - this.cx, dy = y - this.cy, dz = z - this.cz;
    return [dx * this.rx + dy * this.ry + dz * this.rz, dx * this.ux + dy * this.uy + dz * this.uz, dx * this.fx + dy * this.fy + dz * this.fz];
  },
  /** 화면 크기가 고정된 표시(시선유도표 반사지·먼 미등·방향지시등). GL 에서는 깊이 판정을 받는다 */
  mark(x, y, z, wPx, hPx, style) {
    if (this.rec) { const k = 720 / this.H; this.rec.marks.push([x, y, z, wPx * k, hPx * k, style]); return; }
    if (!this.gl) {
      const q = this.point(x, y, z); if (!q) return;
      this.ctx.fillStyle = style; this.ctx.fillRect(q.x - wPx / 2, q.y - hPx / 2, wPx, hPx);
      return;
    }
    const c = this.camPt(x, y, z);
    if (c[2] < 0.3) return;
    const k = 0.985, z0 = c[2] * k, sx = wPx / 2 * z0 / this.focal, sy = hPx / 2 * z0 / this.focal;
    const X = c[0] * k, Y = c[1] * k, col = this.color(style), b = this.bMk;
    this._grow(b, 6);
    this._vert(b, X - sx, Y - sy, z0, col, col[3]); this._vert(b, X + sx, Y - sy, z0, col, col[3]); this._vert(b, X + sx, Y + sy, z0, col, col[3]);
    this._vert(b, X - sx, Y - sy, z0, col, col[3]); this._vert(b, X + sx, Y + sy, z0, col, col[3]); this._vert(b, X - sx, Y + sy, z0, col, col[3]);
  },
  /** 빛 번짐 (반지름 rPx). GL 에서는 가려진 등불의 번짐이 앞차를 뚫고 보이지 않는다 */
  /** 바닥에 떨어진 빛 — 세계 좌표 네 점(안쪽 두 점 · 바깥 두 점)을 더하기로 칠한다. 가운데가 밝고 가장자리로 사라진다 */
  pool(a, b, c, d, color, alpha) {
    if (!this.gl) return;
    const B = this.bGl, P = [a, b, c, d].map((p) => this.camPt(p[0], p[1], p[2])); if (P.every((p) => p[2] < 0.3)) return;
    const col = this.color(color), A = Math.round(255 * alpha), Q = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    this._grow(B, 6);
    for (const i of [0, 1, 2, 0, 2, 3]) { const n = B.n; this._vert(B, P[i][0] * 0.985, P[i][1] * 0.985, P[i][2] * 0.985, col, A); B.q[n * 2] = Q[i][0]; B.q[n * 2 + 1] = Q[i][1]; }
  },
  glow(x, y, z, rPx, inner, mid, alpha) {
    if (!this.gl) {
      const q = this.point(x, y, z); if (!q) return;
      const ctx = this.ctx, g = ctx.createRadialGradient(q.x, q.y, 0, q.x, q.y, rPx);
      g.addColorStop(0, inner); g.addColorStop(0.35, mid); g.addColorStop(1, inner.slice(0, 7) + '00');
      ctx.fillStyle = g; ctx.fillRect(q.x - rPx, q.y - rPx, rPx * 2, rPx * 2);
      return;
    }
    const c = this.camPt(x, y, z);
    if (c[2] < 0.3) return;
    const k = 0.97, z0 = c[2] * k, r = rPx * z0 / this.focal, X = c[0] * k, Y = c[1] * k;
    const col = this.color(inner.slice(0, 7)), a = Math.round(255 * (alpha == null ? 1 : alpha)), b = this.bGl;
    this._grow(b, 6);
    const V = (dx, dy) => { const i = b.n; this._vert(b, X + dx * r, Y + dy * r, z0, col, a); b.q[i * 2] = dx; b.q[i * 2 + 1] = dy; };
    V(-1, -1); V(1, -1); V(1, 1); V(-1, -1); V(1, 1); V(-1, 1);
  },
  glBegin() { this.bOp.n = this.bTr.n = this.bMk.n = this.bGl.n = 0; if (this.texQ) for (const q of this.texQ.values()) q.n = 0; },
  /**
   * 그림 붙인 사각형 — 네 꼭짓점(세계 좌표, 그림의 왼아래 · 오른아래 · 오른위 · 왼위)에 make() 가 그린 캔버스를 붙인다.
   * 같은 key 의 그림은 한 번만 만들어 올린다. GL 이면 깊이 판정을 받고, 아니면 2D 로 비스듬히 그린다(가림 없음).
   */
  texQuad(key, make, P, bright, uv) {
    if (this.rec) { this.rec.tex.push({ key, make, P, uv }); return; }
    /* ★ 뒤에서는 그리지 않는다 — 뒷판이 글씨 바로 뒤에 있어 먼 거리에서는 깊이가 겹쳐 글씨가 비쳤다.
       앞면 법선 = (왼아래→오른아래) × (왼아래→왼위) — 판을 마주 보는 쪽을 가리킨다 */
    const ax = P[1][0] - P[0][0], ay = P[1][1] - P[0][1], az = P[1][2] - P[0][2];
    const bx = P[3][0] - P[0][0], by = P[3][1] - P[0][1], bz = P[3][2] - P[0][2];
    if ((ay * bz - az * by) * (this.cx - P[0][0]) + (az * bx - ax * bz) * (this.cy - P[0][1]) + (ax * by - ay * bx) * (this.cz - P[0][2]) <= 0) return;
    if (!this.gl) return this.texQuad2D(key, make, P);
    this.texGet(key, make);
    const C = P.map((q) => this.camPt(q[0], q[1], q[2]));
    if (C.some((c) => c[2] < 0.3)) return;
    let Q = this.texQ.get(key);
    if (!Q) { Q = { p: new Float32Array(18 * 8), q: new Float32Array(12 * 8), n: 0 }; this.texQ.set(key, Q); }
    if ((Q.n + 6) * 3 > Q.p.length) { const p2 = new Float32Array(Q.p.length * 2); p2.set(Q.p); Q.p = p2; const q2 = new Float32Array(Q.q.length * 2); q2.set(Q.q); Q.q = q2; }
    const UV = uv || [[0, 1], [1, 1], [1, 0], [0, 0]];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const c = C[i], j = Q.n++;
      Q.p[j * 3] = c[0]; Q.p[j * 3 + 1] = c[1]; Q.p[j * 3 + 2] = c[2];
      Q.q[j * 2] = UV[i][0]; Q.q[j * 2 + 1] = UV[i][1];
    }
    Q.k = bright == null ? 1 : bright;
  },
  /** 그림 붙인 사각형의 그림을 모두 버린다 — 글꼴이 늦게 읽히면 다시 그리게 */
  texDrop() {
    if (this.gl && this.texCache) for (const o of this.texCache.values()) if (o.tex) this.gl.deleteTexture(o.tex);
    if (this.texCache) this.texCache.clear(); if (this.texQ) this.texQ.clear();
  },
  /** 2D 캔버스로 — 세 꼭짓점으로 맞춘 아핀 변환 (원근은 근사) */
  /** 그림 한 장 — 없으면 make() 로 그려 올린다 */
  texGet(key, make) {
    const gl = this.gl;
    let T = this.texCache.get(key);
    if (!T) {
      let cv = make();
      // ★ WebGL 1 은 2 의 거듭제곱이 아닌 그림에 밉맵을 못 만든다(검게 나온다) — 크기를 맞춰 옮겨 그린다
      const pw = (v) => 2 ** Math.ceil(Math.log2(v));
      if (pw(cv.width) !== cv.width || pw(cv.height) !== cv.height) {
        const c2 = document.createElement('canvas'); c2.width = pw(cv.width); c2.height = pw(cv.height);
        c2.getContext('2d').drawImage(cv, 0, 0, c2.width, c2.height); cv = c2;
      }
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, HwyTerra.eco && key.startsWith('tunW') ? gl.LINEAR_MIPMAP_NEAREST : gl.LINEAR_MIPMAP_LINEAR);      // 굴 벽은 화면을 넓게 덮어 저사양에서는 한 단계만 읽는다
      // 굴 벽은 늘 비스듬히 보여 그냥 두면 먼 곳의 띠가 회색으로 뭉갠다
      const an = !HwyTerra.eco && key.startsWith('tunW') && (this._an === undefined ? (this._an = gl.getExtension('EXT_texture_filter_anisotropic')) : this._an); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, HwyTerra.lite ? 4 : 8);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      T = { tex, cv };
      if (this.texCache.size > 120) { for (const [k, o] of this.texCache) { gl.deleteTexture(o.tex); this.texCache.delete(k); this.texQ.delete(k); break; } }
      this.texCache.set(key, T);
    }
    return T;
  },
  texQuad2D(key, make, P) {
    if (!this.texCache) this.texCache = new Map();
    let T = this.texCache.get(key);
    if (!T) { T = { cv: make() }; this.texCache.set(key, T); }
    const a = this.point(...P[3]), b = this.point(...P[2]), c = this.point(...P[0]);
    if (!a || !b || !c) return;
    const w = T.cv.width, h = T.cv.height, ctx = this.ctx;
    ctx.save();
    ctx.setTransform((b.x - a.x) / w, (b.y - a.y) / w, (c.x - a.x) / h, (c.y - a.y) / h, a.x, a.y);
    ctx.drawImage(T.cv, 0, 0);
    ctx.restore();
  },

  /* =====================================================================
     그래픽 향상 (셰이더) — 설정에서 켠다. 켜면:
       1) 불투명 면에 세계 좌표에 고정된 잔결(노면 골재·풀밭 얼룩)을 픽셀 단위로 입힌다.
          멀수록 옅게 해서 먼 곳이 지글거리지 않는다.
       2) 장면을 화면 밖 텍스처에 그린 뒤 후처리 한 번으로 하늘과 합성하고
          FXAA(가장자리 계단 제거) · 블룸(등화·햇빛 번짐) · 색 보정 · 비네트 · 디더를 얹는다.
     ★ 하늘·원경은 2D 캔버스에 따로 그리므로, 그 캔버스를 매 프레임 텍스처로 올려 같이 합성한다.
       GL 층만 보정하면 하늘과 땅의 색감이 따로 놀았다.
     어느 단계든 실패하면 fx 를 끄고 기존 경로로 그린다.
     ===================================================================== */
  enhance: false, skyCanvas: null,
  initFx() {
    if (this._fxOk !== undefined) return this._fxOk;
    const gl = this.gl, prog = this._prog;
    try {
      const VSW = 'attribute vec3 p;attribute vec4 c;uniform vec2 f;uniform vec2 d;uniform vec3 cR;uniform vec3 cU;uniform vec3 cF;uniform vec3 cM;' +
        'varying vec4 v;varying vec3 wp;varying float dz;' +
        'void main(){v=c;wp=cM+cR*p.x+cU*p.y+cF*p.z;dz=p.z;gl_Position=vec4(p.x*f.x,p.y*f.y,d.x*p.z+d.y,p.z);}';
      const FSW = '#ifdef GL_FRAGMENT_PRECISION_HIGH\nprecision highp float;\n#else\nprecision mediump float;\n#endif\n' +
        'varying vec4 v;varying vec3 wp;varying float dz;' +
        // 삼각함수 없는 해시 (Hoskins) — sin 해시는 큰 인자에서 GPU 마다 정밀도가 무너져 줄무늬가 졌다
        'float h(vec3 i,float P){vec3 q=fract(mod(i,P)*0.1031);q+=dot(q,q.zyx+31.32);return fract((q.x+q.y)*q.z);}' +
        'float n3(vec3 x,float P){vec3 i=floor(x),t=fract(x);t=t*t*(3.0-2.0*t);' +
        'return mix(mix(mix(h(i,P),h(i+vec3(1,0,0),P),t.x),mix(h(i+vec3(0,1,0),P),h(i+vec3(1,1,0),P),t.x),t.y),' +
        'mix(mix(h(i+vec3(0,0,1),P),h(i+vec3(1,0,1),P),t.x),mix(h(i+vec3(0,1,1),P),h(i+vec3(1,1,1),P),t.x),t.y),t.z);}' +
        'void main(){vec3 col=v.rgb;' +
        'float big=n3(wp*0.25,64.0)-0.5;' +                       // 4 m 얼룩
        'float mid=n3(wp*1.0,256.0)-0.5;' +                       // 1 m 결
        'float g=big*0.12*clamp(1.0-dz/900.0,0.0,1.0)+mid*0.08*clamp(1.0-dz/180.0,0.0,1.0);' +
        'if(dz<70.0)g+=(n3(wp*4.0,1024.0)-0.5)*0.07*(1.0-dz/70.0);' +   // 25 cm 잔결 — 가까이에서만 계산

        'col*=1.0+g;gl_FragColor=vec4(col*v.a,v.a);}';
      this.pSolidFx = prog(VSW, FSW);
      const VQ = 'attribute vec2 a;varying vec2 u;void main(){u=a*0.5+0.5;gl_Position=vec4(a,0.0,1.0);}';
      const HEAD = 'precision mediump float;varying vec2 u;uniform sampler2D S;uniform sampler2D K;uniform vec2 px;' +
        'vec3 C(vec2 t){vec4 s=texture2D(S,t);return s.rgb+texture2D(K,vec2(t.x,1.0-t.y)).rgb*(1.0-s.a);}';
      // 밝은 부분만 걸러 반 해상도로 줄인다 (4 탭 평균)
      this.pBright = prog(VQ, HEAD + 'uniform float th;void main(){vec3 c=0.25*(C(u+px*vec2(-.5,-.5))+C(u+px*vec2(.5,-.5))+C(u+px*vec2(-.5,.5))+C(u+px*vec2(.5,.5)));' +
        'float l=max(c.r,max(c.g,c.b));gl_FragColor=vec4(c*smoothstep(th,th+0.12,l),1.0);}');
      // 분리형 가우시안 (선형 보간을 이용한 5 탭 = 9 탭 상당)
      this.pBlur = prog(VQ, 'precision mediump float;varying vec2 u;uniform sampler2D S;uniform vec2 dir;void main(){' +
        'vec3 c=texture2D(S,u).rgb*0.2270270;' +
        'c+=(texture2D(S,u+dir*1.3846154).rgb+texture2D(S,u-dir*1.3846154).rgb)*0.3162162;' +
        'c+=(texture2D(S,u+dir*3.2307692).rgb+texture2D(S,u-dir*3.2307692).rgb)*0.0702703;gl_FragColor=vec4(c,1.0);}');
      // 최종 — FXAA + 블룸 + 색 보정 + 비네트 + 디더
      this.pFinal = prog(VQ, HEAD + 'uniform sampler2D B;uniform float bs;uniform float sat;uniform float con;' +
        'vec3 fxaa(){vec3 L=vec3(0.299,0.587,0.114);vec3 nw=C(u+px*vec2(-1,-1)),ne=C(u+px*vec2(1,-1)),sw=C(u+px*vec2(-1,1)),se=C(u+px*vec2(1,1)),m=C(u);' +
        'float a=dot(nw,L),b=dot(ne,L),c=dot(sw,L),d=dot(se,L),e=dot(m,L);float lo=min(e,min(min(a,b),min(c,d))),hi=max(e,max(max(a,b),max(c,d)));' +
        'vec2 r=vec2(-((a+b)-(c+d)),(a+c)-(b+d));float rd=max((a+b+c+d)*0.03125,1.0/128.0);float rc=1.0/(min(abs(r.x),abs(r.y))+rd);' +
        'r=clamp(r*rc,-8.0,8.0)*px;vec3 A=0.5*(C(u+r*(1.0/3.0-0.5))+C(u+r*(2.0/3.0-0.5)));vec3 Bc=A*0.5+0.25*(C(u-r*0.5)+C(u+r*0.5));' +
        'float lb=dot(Bc,L);return (lb<lo||lb>hi)?A:Bc;}' +
        'void main(){vec3 c=fxaa();c+=texture2D(B,u).rgb*bs;' +
        'float l=dot(c,vec3(0.299,0.587,0.114));c=mix(vec3(l),c,sat);' +       // 채도
        'c=clamp(c,0.0,1.0);c=mix(c,c*c*(3.0-2.0*c),con);' +                   // 대비 S 곡선
        'vec2 q=u-0.5;c*=1.0-0.30*pow(clamp(length(q)*1.3,0.0,1.0),2.4);' +     // 비네트
        'c+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-0.5)/255.0;' +  // 띠 무늬를 깨는 디더
        'gl_FragColor=vec4(c,1.0);}');
      this.quadBuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      this.skyTex = this._tex();
      this._fxOk = true;
    } catch (e) {
      console.warn('그래픽 향상 셰이더를 쓸 수 없다 — 기본 렌더로 그린다', e);
      this._fxOk = false;
    }
    return this._fxOk;
  },
  _tex() {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  },
  /** 화면 크기에 맞춘 렌더 타깃 — 장면(깊이 포함) 하나, 블룸용 반 해상도 둘 */
  _targets(W, H) {
    const gl = this.gl, T = this.fxT;
    if (T && T.W === W && T.H === H) return T;
    if (T) {
      for (const o of [T.scene, T.a, T.b]) { gl.deleteTexture(o.tex); gl.deleteFramebuffer(o.fb); }
      gl.deleteRenderbuffer(T.depth);
    }
    const mk = (w, h, depth) => {
      const tex = this._tex();
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      if (depth) gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, depth);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('framebuffer incomplete');
      return { tex, fb, w, h };
    };
    const depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_STENCIL, W, H);      // WebGL1 에서 24 비트 깊이를 얻는 길 — 16 비트면 30 m 밖 차의 등 · 유리가 깜빡인다
    const hw = Math.max(1, W >> 1), hh = Math.max(1, H >> 1);
    this.fxT = { W, H, depth, scene: mk(W, H, depth), a: mk(hw, hh), b: mk(hw, hh) };
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return this.fxT;
  },
  _quad(prog) {
    const gl = this.gl;
    gl.useProgram(prog);
    const la = prog._la !== undefined ? prog._la : (prog._la = gl.getAttribLocation(prog, 'a'));
    for (let i = 0; i < 4; i++) gl.disableVertexAttribArray(i);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.enableVertexAttribArray(la); gl.vertexAttribPointer(la, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disableVertexAttribArray(la);
  },
  _uni(prog, name) { const c = prog._u || (prog._u = {}); return c[name] !== undefined ? c[name] : (c[name] = this.gl.getUniformLocation(prog, name)); },
  _bind(unit, tex) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); },
  /** 장면 텍스처 + 하늘 캔버스 -> 화면 */
  postProcess(T) {
    const gl = this.gl, W = T.W, H = T.H;
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthMask(false);
    // 하늘 캔버스를 텍스처로
    this._bind(1, this.skyTex);
    if (this.skyCanvas && !this.gpuFog) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.skyCanvas);
    const night = this.pal && this.pal.amb < 0.5, dusk = this.pal && this.pal.amb < 0.9;
    // 1) 밝은 부분 -> a (반 해상도)
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.a.fb); gl.viewport(0, 0, T.a.w, T.a.h);
    this._bind(0, T.scene.tex); this._bind(1, this.skyTex);
    let P = this.pBright; gl.useProgram(P);
    gl.uniform1i(this._uni(P, 'S'), 0); gl.uniform1i(this._uni(P, 'K'), 1);
    gl.uniform2f(this._uni(P, 'px'), 1 / W, 1 / H);
    gl.uniform1f(this._uni(P, 'th'), night ? 0.74 : dusk ? 0.82 : 0.92);   // 낮에는 하늘이 밝아 문턱을 높인다
    this._quad(P);
    // 2) 가로 흐림 a -> b, 세로 흐림 b -> a
    P = this.pBlur; gl.useProgram(P); gl.uniform1i(this._uni(P, 'S'), 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.b.fb); this._bind(0, T.a.tex);
    gl.uniform2f(this._uni(P, 'dir'), 1.6 / T.a.w, 0); this._quad(P);
    gl.bindFramebuffer(gl.FRAMEBUFFER, T.a.fb); this._bind(0, T.b.tex);
    gl.uniform2f(this._uni(P, 'dir'), 0, 1.6 / T.a.h); this._quad(P);
    // 3) 최종 합성 -> 화면
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
    P = this.pFinal; gl.useProgram(P);
    this._bind(0, T.scene.tex); this._bind(1, this.skyTex); this._bind(2, T.a.tex);
    gl.uniform1i(this._uni(P, 'S'), 0); gl.uniform1i(this._uni(P, 'K'), 1); gl.uniform1i(this._uni(P, 'B'), 2);
    gl.uniform2f(this._uni(P, 'px'), 1 / W, 1 / H);
    gl.uniform1f(this._uni(P, 'bs'), night ? 1.0 : dusk ? 0.55 : 0.22);
    gl.uniform1f(this._uni(P, 'sat'), night ? 1.05 : 1.14);
    gl.uniform1f(this._uni(P, 'con'), 0.22);
    this._quad(P);
    gl.activeTexture(gl.TEXTURE0);
    gl.depthMask(true);
  },
  glFlush() {
    const gl = this.gl; if (!gl) return;
    const W = gl.canvas.width, H = gl.canvas.height;
    let T = null;
    if (this.enhance && this.initFx()) {
      try { T = this._targets(W, H); } catch (e) { console.warn('그래픽 향상 끔 —', e); this._fxOk = false; T = null; }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, T ? T.scene.fb : null);
    gl.viewport(0, 0, W, H);
    gl.clearColor(0, 0, 0, 0); gl.clearDepth(1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.CULL_FACE);
    const n = this.zNear || 0.25, F = this.gpuFog ? 14000 : 9000;      // zNear — 도시가 높이 떠서 볼 때 밀어낸다 (CityScene.nearZ)
    if (this.preFlush && !this.gpuFog) this.preFlush(gl, n, F);      // 고정 메쉬(주차장 구조물 등)를 먼저 — 같은 깊이 버퍼를 쓴다
    const draw = (prog, b, withQ) => {
      if (!b.n) return;
      gl.useProgram(prog);
      if (prog === this.pHwy) {
        const U = (k) => this._uni(prog, k); HwyTerra.uniEnv(prog);
        { const e = HwyTerra.E.lamp; gl.uniform4f(U('lamp'), e[0] * 0.22, e[1], e[2], 0); }      // 차 · 구조물 색은 이미 밤 밝기라 땅만큼 올리면 하얗게 탄다
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, HwyTerra.noise); gl.uniform1i(U('N'), 0);
        gl.uniform3f(U('cR'), this.rx, this.ry, this.rz); gl.uniform3f(U('cU'), this.ux, this.uy, this.uz); gl.uniform3f(U('cF'), this.fx, this.fy, this.fz);
        gl.uniform3f(U('oW'), this.cx, this.cy, this.cz); if (U('wet')) gl.uniform1f(U('wet'), HwyTerra.E.wet);
      }
      if (prog === this.pSolidFx) {
        // 카메라 축과, 256 m 로 접은 카메라 위치 — 잡결은 세계에 붙고 float 정밀도도 지킨다
        const U = (k) => this._uni(prog, k);
        gl.uniform3f(U('cR'), this.rx, this.ry, this.rz);
        gl.uniform3f(U('cU'), this.ux, this.uy, this.uz);
        gl.uniform3f(U('cF'), this.fx, this.fy, this.fz);
        const m = (x) => x - Math.floor(x / 256) * 256;
        gl.uniform3f(U('cM'), m(this.cx), m(this.cy), m(this.cz));
      }
      const L = prog._loc || (prog._loc = {          // 위치는 프로그램마다 한 번만 찾는다
        f: gl.getUniformLocation(prog, 'f'), d: gl.getUniformLocation(prog, 'd'),
        p: gl.getAttribLocation(prog, 'p'), c: gl.getAttribLocation(prog, 'c'), q: gl.getAttribLocation(prog, 'q'),
      });
      gl.uniform2f(L.f, this.focal / (W / 2), this.focal / (H / 2));
      gl.uniform2f(L.d, (F + n) / (F - n), -2 * F * n / (F - n));
      const lp = L.p, lc = L.c, lq = L.q;
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vb.p); gl.bufferData(gl.ARRAY_BUFFER, b.p.subarray(0, b.n * 3), gl.STREAM_DRAW);
      gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 3, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vb.c); gl.bufferData(gl.ARRAY_BUFFER, b.c.subarray(0, b.n * 4), gl.STREAM_DRAW);
      gl.enableVertexAttribArray(lc); gl.vertexAttribPointer(lc, 4, gl.UNSIGNED_BYTE, true, 0, 0);
      if (lq >= 0) {
        if (withQ) {
          gl.bindBuffer(gl.ARRAY_BUFFER, this.vb.q); gl.bufferData(gl.ARRAY_BUFFER, b.q.subarray(0, b.n * 2), gl.STREAM_DRAW);
          gl.enableVertexAttribArray(lq); gl.vertexAttribPointer(lq, 2, gl.FLOAT, false, 0, 0);
        } else { gl.disableVertexAttribArray(lq); gl.vertexAttrib2f(lq, 0, 0); }
      }
      gl.drawArrays(gl.TRIANGLES, 0, b.n);
    };
    gl.disable(gl.BLEND);
    draw(this.gpuFog ? this.hwyProgs() : T ? this.pSolidFx : this.pSolid, this.bOp, false);
    draw(this.gpuFog ? this.hwyProgs() : this.pSolid, this.bMk, false);
    if (this.carEnv) CarGL.draw(gl, n, F, this.carEnv);      // 자동차 (carmodel.js)
    // ★ 고속도로 — 차 · 도로를 먼저, 땅을 가까운 것부터, 하늘을 맨 뒤에. 가려질 픽셀을 셈하지 않아 느린 GPU 에서 크게 빨라진다
    if (this.gpuFog) { HwStatic.draw(gl, n, F); HwyCity.draw(gl, n, F, Scene.sc); if (this.preFlush) this.preFlush(gl, n, F); }
    // 표지판 글씨 — 불투명, 깊이 판정
    if (this.texQ && this.texQ.size) {
      const P = this.gpuFog ? this.pTexF : this.pTex;
      gl.useProgram(P);
      if (this.gpuFog) HwyTerra.uniEnv(P);
      const L = P._loc || (P._loc = { f: gl.getUniformLocation(P, 'f'), d: gl.getUniformLocation(P, 'd'), t: gl.getUniformLocation(P, 't'), k: gl.getUniformLocation(P, 'k'), p: gl.getAttribLocation(P, 'p'), q: gl.getAttribLocation(P, 'q') });
      gl.uniform2f(L.f, this.focal / (W / 2), this.focal / (H / 2));
      gl.uniform2f(L.d, (F + n) / (F - n), -2 * F * n / (F - n));
      gl.uniform1i(L.t, 0); gl.activeTexture(gl.TEXTURE0);
      // 다른 프로그램이 켜 둔 색 속성은 끈다 (이 프로그램에는 없다)
      for (let a = 0; a < 4; a++) if (a !== L.p && a !== L.q) gl.disableVertexAttribArray(a);
      for (const [key, Q] of this.texQ) {
        if (!Q.n) continue;
        const tx = this.texCache.get(key); if (!tx) continue;
        gl.bindTexture(gl.TEXTURE_2D, tx.tex);
        gl.uniform1f(L.k, Q.k);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.vb.p); gl.bufferData(gl.ARRAY_BUFFER, Q.p.subarray(0, Q.n * 3), gl.STREAM_DRAW);
        gl.enableVertexAttribArray(L.p); gl.vertexAttribPointer(L.p, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.vb.q); gl.bufferData(gl.ARRAY_BUFFER, Q.q.subarray(0, Q.n * 2), gl.STREAM_DRAW);
        gl.enableVertexAttribArray(L.q); gl.vertexAttribPointer(L.q, 2, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.TRIANGLES, 0, Q.n);
      }
      gl.disableVertexAttribArray(L.q);
    }
    // 반투명(그림자) — 불투명 위에 순서대로, 깊이는 쓰지 않는다
    gl.enable(gl.BLEND); gl.depthMask(false);
    gl.blendFuncSeparate(gl.ONE, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (this.carEnv) CarGL.shadows(gl, n, F, this.carEnv.sh || 0.5);
    draw(this.pSolid, this.bTr, false);
    // 빛 번짐 — 더하기
    gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ONE);
    draw(this.pGlow, this.bGl, true);
    gl.depthMask(true); gl.disable(gl.BLEND);
    if (T) this.postProcess(T);
  },
  /** 한 점의 화면 좌표 (뒤쪽이면 null) */
  /** 카메라에서 점까지의 거리 (기록 중이면 그 조각을 보는 거리) */
  distTo(p) { return this.rec ? this.rec.D : Math.hypot(p[0] - this.cx, p[1] - this.cy, p[2] - this.cz); },
  point(x, y, z) {
    const dx = x - this.cx, dy = y - this.cy, dz = z - this.cz;
    const cz = dx * this.fx + dy * this.fy + dz * this.fz;
    if (cz < 0.12) return null;
    const cxx = dx * this.rx + dy * this.ry + dz * this.rz;
    const cyy = dx * this.ux + dy * this.uy + dz * this.uz;
    const iz = this.focal / cz;
    return { x: this.W / 2 + cxx * iz, y: this.H / 2 - cyy * iz, z: cz, s: iz };
  },
  depth(x, y, z) {
    if (this.rec) return this.rec.D;
    return (x - this.cx) * this.fx + (y - this.cy) * this.fy + (z - this.cz) * this.fz;
  },

  /* ---------- 안개(거리 감쇠) ---------- */
  haze(color, d) {
    if (this.gpuFog) return color;           // 안개는 셰이더가 픽셀마다 입힌다
    const t = clamp((d - 120) / (this.drawDist * 0.95), 0, 0.88);
    return t < 0.02 ? color : mixHex(color, this.pal.haze, t);
  },
};

/* =============================================================================
   장면
   ========================================================================== */
const Scene = {
  /**
   * @param sc {road, corrA, corrB, cam, sCam, timeOfDay, weather, headlights}
   */
  draw(ctx, W, H, sc) {
    const pal = SKY[sc.timeOfDay] || SKY.day;
    Render.pal = pal;
    const G = this.G = !!(Render.gl && typeof HwyTerra !== 'undefined' && HwyTerra.initGL());      // 높이맵 지형 · 셰이더 하늘
    Render.gpuFog = G;
    Render.drawDist = G ? (sc.inTunnel ? 900 : (sc.weather === 'rain' ? 1100 : 2200) * Render.quality) : sc.inTunnel ? 420 : (sc.weather === 'rain' ? 780 : 1100) * Render.quality;
    Render.setup(ctx, W, H, sc.cam);
    this.sc = sc;
    this.pal = pal;
    this.road = sc.road;
    // 해 방향 단위벡터 — sky() 의 태양과 같은 방위·고도라 그림자 쪽이 하늘과 맞는다
    const sx = Math.cos(sc.sunAz) * 9000, sy = Math.sin(sc.sunAz) * 9000, sz = G ? 9000 * HwyTerra.env[sc.timeOfDay in HwyTerra.env ? sc.timeOfDay : 'day'].el : 2600;
    const sl = Math.hypot(sx, sy, sz);
    this.L = [sx / sl, sy / sl, sz / sl];

    // GL 이면 하늘·원경은 맨 아래 2D 캔버스에, 3D 는 GL 에, 효과는 맨 위 2D 캔버스에 그린다
    const skyCtx = Render.gl && sc.skyCtx ? sc.skyCtx : ctx;
    if (Render.gl) { ctx.clearRect(0, 0, W, H); Render.glBegin(); CarGL.begin(); }
    if (!G) { this.sky(skyCtx, W, H, pal, sc); if (!sc.inTunnel) this.hills(skyCtx, W, H, pal, sc); }
    if (typeof HwyFx !== 'undefined' && sc.road.ics) HwyFx.sync(sc);
    if (G) { HwyTerra.attach(sc.road, sc.corrA, sc.corrB); HwyBridge.plan(sc.road); HwyTerra.setEnv(sc); HwyCity.sync(sc.road, sc.timeOfDay + sc.weather); Render.preFlush = (gl, n, F) => HwyTerra.draw(gl, n, F); }
    else Render.preFlush = null;
    // ★ 한 가지가 터져도 나머지는 그린다 — 마지막에 GPU 로 내보내야 화면이 바뀐다
    if (G) { safe('조각', () => HwStatic.pick(sc)); this.traffic(ctx, sc); } else safe('길', () => this.corridor(ctx, sc));
    if (typeof HwyFx !== 'undefined' && sc.road.ics && !sc.inTunnel) safe('시설', () => HwyFx.draw(ctx, sc));     // 표지판 · 휴게소 · 영업소 · 분기점 연결로
    if (typeof HwyIts !== 'undefined') safe('표지', () => HwyIts.draw(sc));      // 전광판 글씨 · 터널 차로신호
    if (Render.gl) { Render.carEnv = this.carEnv(sc); Render.glFlush(); }
    this.overlay(ctx, W, H, sc);
  },

  /* ---------- 빛 ----------
     면의 밝기 = 하늘빛(위를 볼수록 밝다) + 햇빛(해를 볼수록 밝다).
     고정 계수로 칠하던 때는 모든 차·비탈이 해와 무관하게 같은 쪽이 밝았다.
     색 계산만 바뀌므로 칠하는 다각형 수는 늘지 않는다. */
  lit(nx, ny, nz) {
    const L = this.L, d = nx * L[0] + ny * L[1] + nz * L[2];
    if (this.G) return 0.60 + 0.24 * (nz > 0 ? nz : 0) + 0.42 * (d > 0 ? d : 0);      // 하늘빛이 그늘도 채운다 (땅 셰이더와 같은 정도)
    return 0.50 + 0.30 * (nz > 0 ? nz : 0) + 0.45 * (d > 0 ? d : 0);
  },
  /** 세 점이 만드는 면의 위쪽 법선으로 밝기 계수를 낸다 (지면·비탈용) */
  litPts(a, b, c) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1;
    if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
    return this.lit(nx / l, ny / l, nz / l);
  },
  /** 지면 사각형 — 면 방향으로 음영을 넣고, 띠마다 아주 조금 색을 흔들어 단조로움을 깬다 */
  groundQuad(a, b, c, d, base, dist, seed) {
    const f = this.litPts(a, b, d) / 0.88;           // 평지(위를 보는 면)가 원래 색이 되게
    const j = seed != null ? 0.96 + ihash(seed) * 0.08 : 1;
    this.quad(a, b, c, d, this.haze(shade(base, f * j * this.pal.amb + (1 - this.pal.amb) * 0.5), dist));
  },
  /** 도로에서 먼 지형 띠 (u0 부터 바깥으로 300 m). ★ 예전에는 90 m 에서 지형이 끝나 그 너머가
      안개색 빈 땅으로 보였고, 원경 산 실루엣과 사이가 뚝 끊겨 보였다. 가까운 곳만 두 칸으로 나눈다. */
  farBand(a, b, u0a, u0b, side, dist, seed) {
    const G = this.pal.grass;
    const cuts = dist < 400 ? [0, 110, 300] : [0, 300];
    for (let k = 0; k < cuts.length - 1; k++) {
      const p0 = cuts[k] * side, p1 = cuts[k + 1] * side;
      this.groundQuad(this.ptZ(a, u0a + p0, this.terrAt(a, u0a + p0)), this.ptZ(b, u0b + p0, this.terrAt(b, u0b + p0)),
        this.ptZ(b, u0b + p1, this.terrAt(b, u0b + p1)), this.ptZ(a, u0a + p1, this.terrAt(a, u0a + p1)), G, dist, seed + k * 3);
    }
  },
  /** 본선과 램프가 같은 아스팔트 색을 쓰게 한다 (3 m 칸마다 아주 조금 다른 명도) */
  roadTone(sRoad, dist) {
    const mot = dist < 260 ? 0.94 + ihash(Math.floor(sRoad / 3)) * 0.12 : 1;
    return this.haze(shade(this.pal.road, mot), dist);
  },

  /* ---------- 하늘 ---------- */
  sky(ctx, W, H, pal, sc) {
    const hy = clamp(Render.horizon, -H, H * 2);
    const g = ctx.createLinearGradient(0, Math.min(0, hy - H), 0, hy);
    g.addColorStop(0, pal.top); g.addColorStop(1, pal.bot);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, Math.max(0, hy));
    ctx.fillStyle = pal.haze; ctx.fillRect(0, Math.max(0, hy), W, H);
    if (sc.timeOfDay === 'night') {                       // 별
      const rng = new RNG(7);
      ctx.fillStyle = '#ffffff';
      for (let i = 0; i < 110; i++) {
        const a = rng.next() * TAU, e = rng.next();
        const sx = ((a - sc.cam.yaw + 9 * Math.PI) % TAU) / TAU * W * 2.2 - W * 0.6;
        const sy = hy - e * hy * 0.95;
        if (sx < 0 || sx > W || sy < 0) continue;
        ctx.globalAlpha = 0.25 + rng.next() * 0.6;
        ctx.fillRect(sx, sy, 1.4, 1.4);
      }
      ctx.globalAlpha = 1;
    } else {
      this.clouds(ctx, H, pal, sc);
      // 태양
      const sun = Render.point(sc.cam.x + Math.cos(sc.sunAz) * 9000, sc.cam.y + Math.sin(sc.sunAz) * 9000, sc.cam.z + 2600);
      if (sun) {
        const gr = ctx.createRadialGradient(sun.x, sun.y, 0, sun.x, sun.y, H * 0.22);
        gr.addColorStop(0, sc.timeOfDay === 'dusk' ? '#ffd9a0' : '#ffffff');
        gr.addColorStop(0.25, sc.timeOfDay === 'dusk' ? '#ffb06a55' : '#ffffff55');
        gr.addColorStop(1, '#ffffff00');
        ctx.fillStyle = gr; ctx.fillRect(sun.x - H * 0.25, sun.y - H * 0.25, H * 0.5, H * 0.5);
      }
    }
  },

  /** 구름 — 아주 먼 하늘의 고정된 점을 실제 카메라로 투영해 그린다. 고개·롤에 따라 하늘과
      함께 움직이고, 구름 하나가 타원 몇 개라 프레임 비용은 무시할 만하다. */
  clouds(ctx, H, pal, sc) {
    const cam = sc.cam, rng = new RNG(11);
    const col = sc.timeOfDay === 'dusk' ? '255,214,180' : '255,255,255';
    for (let i = 0; i < 9; i++) {
      const az = rng.next() * TAU, el = 0.10 + rng.next() * 0.22, D = 30000;
      const big = 0.6 + rng.next() * 0.9, puffs = 3 + (rng.next() * 3 | 0);
      const q = Render.point(cam.x + Math.cos(az) * D, cam.y + Math.sin(az) * D, cam.z + Math.tan(el) * D);
      const r0 = rng.next(), r1 = rng.next();
      if (!q) continue;
      const w = H * 0.16 * big;
      if (q.x < -w * 2 || q.x > Render.W + w * 2 || q.y < -w || q.y > Render.horizon) continue;
      ctx.fillStyle = `rgba(${col},${(0.38 + r0 * 0.22).toFixed(2)})`;
      ctx.beginPath();
      for (let k = 0; k < puffs; k++) {
        const ox = (k - (puffs - 1) / 2) * w * 0.42, oy = -Math.sin((k + 0.5) / puffs * Math.PI) * w * 0.10 * (0.6 + r1);
        ctx.ellipse(q.x + ox, q.y + oy, w * (0.30 + 0.12 * Math.sin(k * 2.3 + r1 * 5)), w * 0.10, 0, 0, TAU);
      }
      ctx.fill();
    }
  },

  /* ---------- 원경 산 ---------- */
  hills(ctx, W, H, pal, sc) {
    const T = this.road.terrain, cam = sc.cam;
    const layers = [[5200, 0.80], [2900, 0.62], [1500, 0.44]];
    const half = Render.fov * 0.72;
    const N = 34;
    for (let li = 0; li < layers.length; li++) {
      const D = layers[li][0], mix = layers[li][1];
      Render.begin();
      let any = false;
      const pts = [];
      for (let i = 0; i <= N; i++) {
        const a = cam.yaw - half + (2 * half) * (i / N);
        const x = cam.x + Math.cos(a) * D, y = cam.y + Math.sin(a) * D;
        const z = Math.max(T(x, y), this.road.waterZ);
        const p = Render.point(x, y, z);
        if (p) { pts.push(p); any = true; }
      }
      if (!any || pts.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, H + 10);
      for (const p of pts) ctx.lineTo(p.x, p.y);
      ctx.lineTo(pts[pts.length - 1].x, H + 10);
      ctx.closePath();
      ctx.fillStyle = mixHex(mixHex(pal.rock, pal.grass, li === 2 ? 0.55 : li === 1 ? 0.30 : 0.10), pal.haze, mix);
      ctx.fill();
    }
  },

  /* ---------- 단면 ---------- */
  /** 도로 station 에서의 횡단면 좌표 (중심선 기준 u, 오른쪽 +) */
  section(sRoad) {
    const rd = this.road, sc = this.sc;
    const g = rd.at(sRoad);
    const st = g.struct;
    /* ★ 바깥 갓길은 교량 · 터널 앞뒤 60 m 에 걸쳐 서서히 좁힌다. 구조물 경계 한 단면에서 3.0 → 1.25 m 로
       끊으면 갱구 테두리가 갓길을 칼로 자른 듯 보였다. */
    let nar = 0;
    if (rd.structs) for (const x of rd.structs) { if (!narrows(x)) continue; const d = Math.max(0, x.s0 - sRoad, sRoad - x.s1); if (d < 60) nar = Math.max(nar, 1 - smoothstep(d / 60)); }
    const shW = lerp(RoadStd.shR, RoadStd.shRnarrow, nar);
    const A = sc.corrA, B = sc.corrB;
    const auxA = A ? A.auxWidth(A.dir > 0 ? sRoad : rd.len - sRoad) : 0;
    const auxB = B ? B.auxWidth(B.dir > 0 ? sRoad : rd.len - sRoad) : 0;
    const nA = A ? A.nLane : 3, nB = B ? B.nLane : 3;
    const m = g.med, sl = RoadStd.shL, lw = RoadStd.laneW;   // m 은 구간마다 달라진다(쌍굴 이격)
    const s = {
      g, st, sRoad,
      med: m,
      aIn: m, aLane0: m + sl,
      aOut: m + sl + lw * nA,
      aAux: m + sl + lw * (nA + auxA),
      aSh: m + sl + lw * (nA + auxA) + shW,
      bIn: -m, bLane0: -(m + sl),
      bOut: -(m + sl + lw * nB),
      bAux: -(m + sl + lw * (nB + auxB)),
      bSh: -(m + sl + lw * (nB + auxB) + shW),
      nA, nB, auxA, auxB,
    };
    const i = rd.idxOf(sRoad);
    s.dayR = Math.max(rd.dayR[i], s.aSh + 2); s.dayRz = rd.dayRz[i];
    s.dayL = -Math.max(rd.dayL[i], -s.bSh + 2); s.dayLz = rd.dayLz[i];
    s.hw = Math.max(s.aSh, -s.bSh) + 1.2;      // 산체·갱구 계산용 반폭
    // 이 단면에 램프가 걸쳐 있으면 그 경계를 적어 둔다.
    // 본선 비탈면을 여기서 끊지 않으면 비탈면이 램프를 덮어 버린다.
    s.rampR = null; s.rampL = null; s.nearIC = false;
    const AR = this.activeRamps;
    if (AR) {
      for (let i = 0; i < AR.length; i++) {
        const e = AR[i], corr = e.corr;
        const sl = corr.dir > 0 ? sRoad : corr.L - sRoad;
        const t = e.on ? (e.s - sl) : (sl - e.s);
        if (t < 0 || t > e.maxT) continue;
        s.nearIC = true;
        // 램프가 실제로 놓인 구간에서만 비탈면을 잘라 노면을 보존한다.
        const tc = clamp(t, 0, corr.rampLen + RAMP_VISUAL_EXTENSION);
        const inU = corr.rampLat(tc) - corr.rampHalf(tc);
        const outU = corr.rampLat(tc) + corr.rampHalf(tc) + RAMP_SH;
        // 지면 띠는 본선 갓길 바깥에서 시작해 램프 안쪽 경계에서 끝난다.
        // 노즈 부근에서는 램프가 본선에 붙으므로 그 사이가 0 이 되고, 지면은 안 그려진다.
        const side = corr.dir > 0 ? 1 : -1;
        const edge = side * (m + outU);
        const [foot, footZ] = this.rampFoot(s, edge, g.z + rd.crossZ(g, edge) + corr.rampDz(tc), side);
        /* 사이 땅의 바깥 끝 = 램프 안쪽 길어깨 끝. 높이도 램프 노면과 똑같이 잰다.
           ★ 본선 높이로 평평하게 깔면 본선보다 낮아지는 램프를 덮어(WebGL 깊이 판정)
           램프가 군데군데 땅에 묻혀 끊겨 보였다. */
        const inPos = corr.dir > 0 ? Math.max(m + inU - RAMP_SH_IN, s.aSh + 0.8) : Math.min(-(m + inU - RAMP_SH_IN), s.bSh - 0.8);
        const inZ = g.z + rd.crossZ(g, inPos) + corr.rampDz(tc);
        const grass = e.paveT != null && t > e.paveT;     // 분기점 — 고리로 갈라진 뒤 (노면 없음)
        if (corr.dir > 0) s.rampR = { in: inPos, inZ, out: edge, foot, footZ, grass };
        else s.rampL = { in: inPos, inZ, out: edge, foot, footZ, grass };
      }
    }
    return s;
  },
  /** 단면상의 월드 좌표 */
  pt(s, u, dz) {
    const g = s.g;
    const nx = Math.sin(g.hdg), ny = -Math.cos(g.hdg);
    return [g.x + nx * u, g.y + ny * u, g.z + this.road.crossZ(g, u) + (dz || 0)];
  },
  /** 노면 밖 지면 점 (고도 지정) */
  ptZ(s, u, z) {
    const g = s.g;
    const nx = Math.sin(g.hdg), ny = -Math.cos(g.hdg);
    return [g.x + nx * u, g.y + ny * u, z];
  },
  terrAt(s, u) {
    const g = s.g;
    const nx = Math.sin(g.hdg), ny = -Math.cos(g.hdg);
    return Math.max(this.road.terrain(g.x + nx * u, g.y + ny * u), this.road.waterZ);
  },

  /** 램프 갓길 끝(u, z)에서 본선과 같은 경사(성토 1:1.8 · 절토 1:1.2)로 내려·올라가
      지형과 만나는 비탈 끝. ★ 14 m 고정 폭으로 그리면 높은 성토 옆에서 48 m 짜리
      벽이 서고, 그 벽이 늦은 램프 패스에서 가까운 갓길·가드레일을 덮었다. */
  rampFoot(sec, u, z, side) {
    const t0 = this.terrAt(sec, u);
    const fill = z >= t0, k = fill ? -1 / 1.8 : 1 / 1.2;
    let w = 0, zz = z;
    for (let i = 0; i < 40; i++) {
      const nw = w + 3, zs = z + k * nw, zt = this.terrAt(sec, u + side * nw);
      if (fill ? zs <= zt : zs >= zt) { w = nw; zz = zt; break; }
      w = nw; zz = zs;
    }
    return [u + side * Math.max(w, 2), zz];
  },

  quad(a, b, c, d, style) {
    Render.begin();
    Render.add(a[0], a[1], a[2]); Render.add(b[0], b[1], b[2]);
    Render.add(c[0], c[1], c[2]); Render.add(d[0], d[1], d[2]);
    Render.fill(style);
  },

  /* ---------- 본체 ---------- */
  corridor(ctx, sc) {
    const rd = this.road, pal = this.pal;
    /* 관전 모드에서는 카메라가 어느 쪽이든 볼 수 있으므로 초점 앞뒤를 고르게 그린다. */
    const s0 = sc.spectate ? Math.max(0, sc.sCam - sc.specR) : sc.sCam - 55;
    const s1 = Math.min(rd.len, sc.sCam + (sc.spectate ? sc.specR : Render.drawDist));
    // 스트립 station 목록 (가까울수록 촘촘)
    const stations = [];
    /* ★ 단면은 세계 좌표 격자(4·8·16·32·64 m 의 배수)에 고정한다. 카메라 위치에서 세면
       매 프레임 단면이 미끄러져 같은 산이 조금씩 다른 모양으로 다시 샘플링되고, 지형이
       꿈틀거리며 불연속적으로 움직였다. 굵은 격자점은 고운 격자점의 부분집합이라
       거리 띠가 바뀌어도 이미 있던 꼭짓점만 빠진다. */
    let s = Math.floor(Math.max(0, s0) / 4) * 4;
    while (s < s1) {
      stations.push(s);
      const d = Math.abs(s - sc.sCam);
      let step = d < 60 ? 4 : d < 170 ? 8 : d < 380 ? 16 : d < 700 ? 32 : d < 1500 ? 64 : 128;
      if (rd.struct[rd.idxOf(s)] === 2) step = Math.min(step, d < 500 || !this.G ? 8 : 32);
      s = (Math.floor(s / step + 1e-6) + 1) * step;
    }
    stations.push(Math.min(s1, rd.len - 0.01));
    // 터널·교량 경계는 스트립 간격과 무관하게 정확한 지점에서 끊어 포털 틈을 막는다.
    for (const st of rd.structs) {
      if (st.s0 > s0 && st.s0 < s1) stations.push(st.s0);
      if (st.s1 > s0 && st.s1 < s1) stations.push(st.s1);
    }
    // 이 프레임에 보일 램프만 미리 추린다 (스트립마다 전수 검사하면 프레임을 깎아먹는다)
    const near = [];
    for (const corr of [sc.corrA, sc.corrB]) {
      if (!corr) continue;
      const sCamL = corr.dir > 0 ? sc.sCam : corr.L - sc.sCam;
      let lo = sCamL - 420, hi = sCamL + Render.drawDist + 420;
      if (sc.spectate) {   // 그리는 구간 [s0, s1] 을 이 차도의 국소 좌표로
        lo = (corr.dir > 0 ? s0 : corr.L - s1) - 420; hi = (corr.dir > 0 ? s1 : corr.L - s0) + 420;
      }
      const rampDrawLen = corr.rampLen + RAMP_VISUAL_EXTENSION;
      for (const r of corr.onRamps) if (r.s > lo && r.s - rampDrawLen < hi) near.push({ corr, s: r.s, on: 1, maxT: rampDrawLen, paveT: r.paveT });
      for (const o of corr.offRamps) if (o.s + rampDrawLen > lo && o.s < hi) near.push({ corr, s: o.s, on: 0, maxT: rampDrawLen, paveT: o.paveT });
    }
    this.activeRamps = near;
    // 램프의 실제 시작·끝을 단면 경계와 맞춰 지형 절단과 접속부 틈을 막는다.
    for (const e of near) {
      const len = e.maxT;
      const ends = e.on ? [e.s - len, e.s] : [e.s, e.s + len];
      if (e.paveT && e.paveT < len) ends.push(e.on ? e.s - e.paveT : e.s + e.paveT);
      for (const localS of ends) {
        const roadS = e.corr.dir > 0 ? localS : e.corr.L - localS;
        if (roadS > s0 && roadS < s1) stations.push(roadS);
      }
    }
    stations.sort((a, b) => a - b);
    for (let i = stations.length - 1; i > 0; i--) {
      if (stations[i] - stations[i - 1] < 0.01) stations.splice(i, 1);
    }

    // 차량을 스트립 구간별로 담는다. 램프와 카메라 가까이 있는 차는 지면에
    // 다시 덮이지 않도록 월드 표면을 다 그린 뒤 마지막에 그린다.
    const buckets = new Array(stations.length);
    this.lateVeh = [];
    const addVeh = (corr) => {
      if (!corr) return;
      for (let li = 0; li < corr.lanes.length; li++) {
        const arr = corr.lanes[li];
        for (let j = 0; j < arr.length; j++) this.bucket(buckets, stations, corr, arr[j], sc);
      }
      for (const r of corr.onRamps) for (const v of r.queue) this.bucket(buckets, stations, corr, v, sc);
      for (const o of corr.offRamps) for (const v of o.out) this.bucket(buckets, stations, corr, v, sc);
      for (const inc of corr.incidents) if (inc.veh && inc.lane < 0) this.bucket(buckets, stations, corr, inc.veh, sc);
    };
    addVeh(sc.corrA); addVeh(sc.corrB);

    // 단면 미리 계산
    const secs = new Array(stations.length);
    for (let i = 0; i < stations.length; i++) secs[i] = this.section(stations[i]);

    // 먼 곳부터. 관전 시점은 초점 앞뒤 양쪽을 보므로 초점에서 먼 스트립부터 차례로 그린다.
    const order = [];
    for (let i = stations.length - 2; i >= 0; i--) order.push(i);
    if (sc.spectate) {
      const dOf = (i) => Math.abs(0.5 * (stations[i] + stations[i + 1]) - sc.sCam);
      order.sort((p, q) => dOf(q) - dOf(p));
    }
    for (const i of order) {
      const a = secs[i], b = secs[i + 1];
      const d = Math.abs(stations[i] - sc.sCam);
      this.strip(ctx, a, b, d, sc);
      const bk = buckets[i];
      if (bk) {
        bk.sort((p, q) => q.d - p.d);
        for (const e of bk) this.vehicle(ctx, e.v, e.corr, sc);
      }
    }

    /* 램프는 본선을 다 그린 뒤에 따로 얹는다.
       본선 비탈면은 폭이 150 m 나 되는 평면이라 깊이가 24~150 m 에 걸친다.
       화가 알고리즘으로는 그 한 장과 저 앞의 램프 사이 순서를 맞출 수 없어서,
       가까운 비탈면이 앞쪽 램프를 통째로 덮어 버린다.
       인터체인지는 평탄하고 구조물이 없는 자리에만 놓이므로, 나중에 얹어도
       지형에 가려야 할 것을 잘못 덮을 일이 없다. */
    if (this.activeRamps && this.activeRamps.length) {
      for (const i of order) {
        const d = Math.abs(stations[i] - sc.sCam);
        this.rampSurf(ctx, secs[i], secs[i + 1], d, sc);
      }
    }
    if (this.lateVeh.length) {
      this.lateVeh.sort((p, q) => q.d - p.d);
      for (const e of this.lateVeh) this.vehicle(ctx, e.v, e.corr, sc);
    }
  },

  /** 차만 — 도로는 구워 둔 조각이 그리고, 앞뒤는 깊이 버퍼가 가린다 */
  traffic(ctx, sc) {
    const s0 = sc.spectate ? sc.sCam - sc.specR : sc.sCam - 90, s1 = sc.sCam + (sc.spectate ? sc.specR : Render.drawDist);
    const one = (corr, v) => {
      if (!(v.rampT > 0)) { const s = corr.roadS(v.s); if (s < s0 || s > s1) return; }
      try { this.vehicle(ctx, v, corr, sc); } catch (e) { oops('차', e); Render.layer = Render.dimK = 0; }
    };
    for (const corr of [sc.corrA, sc.corrB]) {
      if (!corr) continue;
      for (const arr of corr.lanes) for (const v of arr) one(corr, v);
      for (const r of corr.onRamps) for (const v of r.queue) one(corr, v);
      for (const o of corr.offRamps) for (const v of o.out) one(corr, v);
      for (const inc of corr.incidents) if (inc.veh && inc.lane < 0) one(corr, inc.veh);
    }
  },

  /* ★ 차는 '카메라 쪽 끝'이 속한 스트립 뒤에 그린다. 앞범퍼 기준으로 묶으면 뒤에서 본
     차의 뒷부분이 더 가까운 스트립에 걸쳐, 그 스트립의 노면이 나중에 칠해지며 차 아랫부분을
     잘라 먹었다. 또 앞범퍼가 카메라 뒤로 넘어간 차(옆을 스치는 차)는 뒷부분이 보이는데도
     통째로 사라졌다 — 양 끝 중 하나라도 앞에 있으면 그린다. */
  bucket(buckets, stations, corr, v, sc) {
    const rd = this.road;
    // 분기점 연결로 위의 차 — 자리는 hwyfx 가 준다
    if (v.rampT > 0 && typeof HwyFx !== 'undefined') {
      const pose = HwyFx.rampPose(v, corr);
      if (pose) {
        if (pose.hide) return;
        const d = Render.depth(pose.x, pose.y, pose.z + 1);
        if (d > 0.12) this.lateVeh.push({ v, corr, d });
        return;
      }
    }
    const sF = corr.roadS(v.s), sR = corr.roadS(v.s - v.len);
    const dAt = (sr) => {
      const g = rd.at(sr);
      const u = corr.dir > 0 ? (g.med + v.u) : -(g.med + v.u);
      return Render.depth(g.x + Math.sin(g.hdg) * u, g.y - Math.cos(g.hdg) * u, g.z + 1 + (v.dz || 0));
    };
    const dF = dAt(sF), dR = dAt(sR);
    if (dF < 0.12 && dR < 0.12) return;
    const d = 0.5 * (dF + dR);
    if (v.onRamp || v.lane === -1 || Math.min(dF, dR) < 24) { this.lateVeh.push({ v, corr, d }); return; }
    const sNear = Math.abs(sF - sc.sCam) < Math.abs(sR - sc.sCam) ? sF : sR;
    if (sNear < stations[0] || sNear > stations[stations.length - 1]) return;
    let lo = 0, hi = stations.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (stations[m] <= sNear) lo = m; else hi = m - 1; }
    (buckets[lo] || (buckets[lo] = [])).push({ v, corr, d });
  },

  /* ---------- 한 스트립 ---------- */
  strip(ctx, a, b, dist, sc) {
    Render.grain = !!this.G;
    try { this.stripIn(ctx, a, b, dist, sc); } finally { Render.grain = false; }
  },
  stripIn(ctx, a, b, dist, sc) {
    const pal = this.pal, rd = this.road;
    const lod = dist < 260 ? 2 : dist < (this.G ? 1100 : 620) ? 1 : 0;
    const tun = a.st === 2 && b.st === 2;
    const brg = a.st === 1 || b.st === 1;

    if (this.G) { /* 땅은 높이맵(terrain.js)이 그린다 */ } else if (tun) {
      // ---- 산체 — 터널은 이 산을 뚫고 지나간다 ----
      this.mountain(ctx, a, b, dist);
    }
    if (!tun && !this.G) {
      // ---- 지면 ----
      const G = pal.grass, sd = Math.floor(a.sRoad / 37) * 8;   // 띠마다 색을 조금씩 흔드는 씨앗
      if (brg) {
        // 교량: 노면과 지면을 잇지 않고 골짜기 바닥을 그린다
        const aI = this.ptZ(a, a.aSh, this.terrAt(a, a.aSh)), bI = this.ptZ(b, b.aSh, this.terrAt(b, b.aSh));
        const aO = this.ptZ(a, a.aSh + 120, this.terrAt(a, a.aSh + 120)), bO = this.ptZ(b, b.aSh + 120, this.terrAt(b, b.aSh + 120));
        this.groundQuad(aI, bI, bO, aO, G, dist, sd + 1);
        const aI2 = this.ptZ(a, a.bSh, this.terrAt(a, a.bSh)), bI2 = this.ptZ(b, b.bSh, this.terrAt(b, b.bSh));
        const aO2 = this.ptZ(a, a.bSh - 120, this.terrAt(a, a.bSh - 120)), bO2 = this.ptZ(b, b.bSh - 120, this.terrAt(b, b.bSh - 120));
        this.groundQuad(aI2, bI2, bO2, aO2, G, dist, sd + 2);
        this.farBand(a, b, a.aSh + 120, b.aSh + 120, 1, dist, sd + 7);
        this.farBand(a, b, a.bSh - 120, b.bSh - 120, -1, dist, sd + 8);
      } else {
        // 비탈면 + 그 바깥 지형
        // 비탈면은 6 m 넘게 깎아낸 자리만 암반색으로 두고, 나머지는 초지로 덮는다
        const slopeCol = (dz) => dz > 6 ? mixHex(pal.grass, pal.rock, clamp((dz - 6) / 12, 0, 0.85)) : pal.grass;
        // 오른쪽 — 램프가 있으면 램프 안쪽 경계에서 멈춘다
        const rInA = a.rampR ? a.rampR.in : null, rInB = b.rampR ? b.rampR.in : null;
        // 램프가 있으면 본선 갓길에서 램프 안쪽 길어깨까지 한 면으로 잇는다 (IC 사이 정지면).
        // 비탈 끝이 램프보다 가까우면 그 사이가 비어 하늘이 비쳤다.
        const dRa = rInA != null ? rInA : a.dayR, dRb = rInB != null ? rInB : b.dayR;
        const zRa = rInA != null ? a.rampR.inZ : a.dayRz, zRb = rInB != null ? b.rampR.inZ : b.dayRz;
        if (dRa > a.aSh + 0.2 || dRb > b.aSh + 0.2) {
          this.groundQuad(this.pt(a, a.aSh, 0), this.pt(b, b.aSh, 0),
            this.ptZ(b, dRb, zRb), this.ptZ(a, dRa, zRa), slopeCol(a.dayRz - a.g.z), dist, sd + 3);
        }
        if (rInA == null && rInB == null) {
          this.groundQuad(this.ptZ(a, a.dayR, a.dayRz), this.ptZ(b, b.dayR, b.dayRz),
            this.ptZ(b, b.dayR + 90, this.terrAt(b, b.dayR + 90)),
            this.ptZ(a, a.dayR + 90, this.terrAt(a, a.dayR + 90)), G, dist, sd + 5);
          this.farBand(a, b, a.dayR + 90, b.dayR + 90, 1, dist, sd + 7);
        } else {
          // 경계가 없는 쪽은 본선 비탈끝을 써서 램프 시작·끝의 지형을 삼각형으로 잇는다.
          const oA = a.rampR ? a.rampR.foot : a.dayR, oB = b.rampR ? b.rampR.foot : b.dayR;
          this.farBand(a, b, oA + 150, oB + 150, 1, dist, sd + 7);
          for (const [w0, w1] of [[0, 40], [40, 150]]) {
            this.groundQuad(this.ptZ(a, oA + w0, this.terrAt(a, oA + w0)), this.ptZ(b, oB + w0, this.terrAt(b, oB + w0)),
              this.ptZ(b, oB + w1, this.terrAt(b, oB + w1)), this.ptZ(a, oA + w1, this.terrAt(a, oA + w1)), G, dist, sd + 5 + w0);
          }
        }

        // 왼쪽 — 반대편 차도의 램프도 같은 방식으로
        const lInA = a.rampL ? a.rampL.in : null, lInB = b.rampL ? b.rampL.in : null;
        const dLa = lInA != null ? lInA : a.dayL, dLb = lInB != null ? lInB : b.dayL;
        const zLa = lInA != null ? a.rampL.inZ : a.dayLz, zLb = lInB != null ? b.rampL.inZ : b.dayLz;
        if (dLa < a.bSh - 0.2 || dLb < b.bSh - 0.2) {
          this.groundQuad(this.pt(a, a.bSh, 0), this.pt(b, b.bSh, 0),
            this.ptZ(b, dLb, zLb), this.ptZ(a, dLa, zLa), slopeCol(a.dayLz - a.g.z), dist, sd + 4);
        }
        if (lInA == null && lInB == null) {
          this.groundQuad(this.ptZ(a, a.dayL, a.dayLz), this.ptZ(b, b.dayL, b.dayLz),
            this.ptZ(b, b.dayL - 90, this.terrAt(b, b.dayL - 90)),
            this.ptZ(a, a.dayL - 90, this.terrAt(a, a.dayL - 90)), G, dist, sd + 6);
          this.farBand(a, b, a.dayL - 90, b.dayL - 90, -1, dist, sd + 8);
        } else {
          const oA = a.rampL ? a.rampL.foot : a.dayL, oB = b.rampL ? b.rampL.foot : b.dayL;
          this.farBand(a, b, oA - 150, oB - 150, -1, dist, sd + 8);
          for (const [w0, w1] of [[0, 40], [40, 150]]) {
            this.groundQuad(this.ptZ(a, oA - w0, this.terrAt(a, oA - w0)), this.ptZ(b, oB - w0, this.terrAt(b, oB - w0)),
              this.ptZ(b, oB - w1, this.terrAt(b, oB - w1)), this.ptZ(a, oA - w1, this.terrAt(a, oA - w1)), G, dist, sd + 6 + w0);
          }
        }
        // 램프 바깥 비탈면은 지면이므로 본선 지면과 같은 원근 순서로 그린다
        if (a.nearIC || b.nearIC) this.rampSurf(ctx, a, b, dist, sc, true);
      }
    }

    // ---- 포장 ----
    /* 스테이션 3 m 마다 아스팔트 명도를 아주 조금 흔든다. 폴리곤을 더 쓰지 않고도
       노면이 흘러가 보여, 속도가 눈에 읽힌다 — 주행감에 가장 크게 기여하는 부분이다. */
    // 다리 · 터널은 콘크리트 포장 — 도막의 가운데로 판정한다(도막은 구조물 끝에서 잘려 있다)
    const pv = HwyTunnel.pave(rd, pal, (a.sRoad + b.sRoad) / 2, dist), { road, shoulder, median } = pv;
    if (this.G && (a.med > 2.6 || b.med > 2.6)) {     // 쌍굴로 벌어지는 곳 — 가운데는 풀밭으로 두고 안쪽 길어깨만 포장
      const e = 0.5;
      this.quad(this.pt(a, a.bIn, 0), this.pt(b, b.bIn, 0), this.pt(b, b.bIn + e, 0), this.pt(a, a.bIn + e, 0), median);
      this.quad(this.pt(a, a.aIn - e, 0), this.pt(b, b.aIn - e, 0), this.pt(b, b.aIn, 0), this.pt(a, a.aIn, 0), median);
    } else this.quad(this.pt(a, a.bIn, 0), this.pt(b, b.bIn, 0), this.pt(b, b.aIn, 0), this.pt(a, a.aIn, 0), median);
    // A 방향
    this.quad(this.pt(a, a.aIn, 0), this.pt(b, b.aIn, 0), this.pt(b, b.aAux, 0), this.pt(a, a.aAux, 0), road);
    this.quad(this.pt(a, a.aAux, 0), this.pt(b, b.aAux, 0), this.pt(b, b.aSh, 0), this.pt(a, a.aSh, 0), shoulder);
    // B 방향
    this.quad(this.pt(a, a.bIn, 0), this.pt(b, b.bIn, 0), this.pt(b, b.bAux, 0), this.pt(a, a.bAux, 0), road);
    this.quad(this.pt(a, a.bAux, 0), this.pt(b, b.bAux, 0), this.pt(b, b.bSh, 0), this.pt(a, a.bSh, 0), shoulder);
    /* 차로 가운데의 기름때 띠 — 실제 고속도로에서 차로가 가장 또렷이 읽히는 무늬다.
       가까운 곳만 (차로당 사각형 하나) 그려 비용이 작다. */
    if (dist < 170) {
      const oil = pv.oil, lw = RoadStd.laneW, dzo = 0.004;
      Render.layer = 1;
      for (let i = 0; i < a.nA; i++) {
        const ua = a.aLane0 + lw * (i + 0.5), ub = b.aLane0 + lw * (i + 0.5);
        this.quad(this.pt(a, ua - 0.55, dzo), this.pt(b, ub - 0.55, dzo), this.pt(b, ub + 0.55, dzo), this.pt(a, ua + 0.55, dzo), oil);
      }
      for (let i = 0; i < a.nB; i++) {
        const ua = a.bLane0 - lw * (i + 0.5), ub = b.bLane0 - lw * (i + 0.5);
        this.quad(this.pt(a, ua - 0.55, dzo), this.pt(b, ub - 0.55, dzo), this.pt(b, ub + 0.55, dzo), this.pt(a, ua + 0.55, dzo), oil);
      }
      Render.layer = 0;
    }

    if (lod >= 1) this.markings(ctx, a, b, dist, sc, pv);
    this.barriers(ctx, a, b, dist, lod, brg && !(pv.st && pv.st.type === 'tunnel'), this.G ? !!(pv.st && pv.st.type === 'tunnel') : tun, sc);
    if (brg) this.bridge(ctx, a, b, dist);
    if (this.G) {
      const T = pv.st;
      if (T && T.type === 'tunnel') {
        HwyTunnel.lining(sc, a, b, dist, T);
        if (Math.abs(a.sRoad - T.s0) < 0.02) this.portalG(a, dist);
        if (Math.abs(b.sRoad - T.s1) < 0.02) this.portalG(b, dist);
      }
    } else if (tun || a.st === 2 || b.st === 2) this.tunnel(ctx, a, b, dist, sc);
  },

  /* ---------- 램프 노면 ----------
     본선에서 갈라져 나가는 진입·진출로를 실제로 그린다.
     이게 없으면 차가 허공에서 나타나 합류하는 것처럼 보인다. */
  rampSurf(ctx, a, b, dist, sc, slope) {
    const list = this.activeRamps;
    if (!list || !list.length) return;
    for (let i = 0; i < list.length; i++) {
      const e = list[i], corr = e.corr, L = corr.L;
      const sa = corr.dir > 0 ? a.sRoad : L - a.sRoad;
      const sb = corr.dir > 0 ? b.sRoad : L - b.sRoad;
      if (e.on) this.rampSeg(ctx, a, b, dist, corr, e.s - sa, e.s - sb, sc, slope, e.maxT, e.paveT);
      else this.rampSeg(ctx, a, b, dist, corr, sa - e.s, sb - e.s, sc, slope, e.maxT, e.paveT);
      if (!slope && dist < 340) this.goreHatch(corr, e, e.on ? e.s - Math.max(sa, sb) : Math.min(sa, sb) - e.s, Math.abs(sb - sa), sc, dist);
    }
  },
  /** 노즈 안전지대 — 본선 가장자리선과 램프 안쪽 선이 V 자로 벌어지는 사이의 흰 빗금. 노면이 있는 4 m 폭까지만 긋는다 */
  goreHatch(corr, e, t0, len, sc, dist) {
    if (t0 + len < 0 || t0 > 150) return;
    const rd = this.road, uM = corr.laneU(corr.nLane - 1) + RoadStd.laneW / 2, inn = (t) => corr.rampLat(t) - corr.rampHalf(t);
    const white = this.haze(sc.timeOfDay === 'night' ? '#eceade' : '#f2f2ec', dist);
    const P = (t, u) => { const s = corr.roadS(e.on ? e.s - t : e.s + t), g = rd.at(s), v = corr.dir > 0 ? g.med + u : -(g.med + u); return [g.x + Math.sin(g.hdg) * v, g.y - Math.cos(g.hdg) * v, g.z + rd.crossZ(g, v) + corr.rampDz(t) + 0.014]; };
    Render.layer = 2;
    for (let k = Math.ceil(t0 / 6); k * 6 < t0 + len; k++) {
      const t = k * 6, g = inn(t) - uM; if (t < 1 || g < 0.8 || g > 4) continue;
      const t2 = t + g * 0.9;
      this.quadPts(P(t, uM + 0.3), P(t2, inn(t2) + 0.05), P(t2 + 0.7, inn(t2 + 0.7) + 0.05), P(t + 0.7, uM + 0.3), white);
    }
    Render.layer = 0;
  },
  /** 노즈로부터의 거리 ta, tb 사이의 램프 한 토막.
      노즈 쪽에서는 램프가 차로 하나 폭으로 좁아져 가감속차로와 그대로 이어진다.
      예전처럼 안쪽 경계를 갓길 바깥선에 고정하면, 노즈 앞 60 m 가 실 한 가닥으로
      줄었다 사라져 도로가 끊긴 것처럼 보였다. */
  rampSeg(ctx, a, b, dist, corr, ta, tb, sc, slope, maxT, paveT) {
    const LEN = maxT;
    if ((ta < 0 && tb < 0) || (ta > LEN && tb > LEN)) return;
    const t0 = clamp(ta, 0, LEN), t1 = clamp(tb, 0, LEN);
    if (Math.abs(t0 - t1) < 0.01) return;
    const h0 = corr.rampHalf(t0), h1 = corr.rampHalf(t1);
    if (h0 <= 0.05 && h1 <= 0.05) return;
    const outA = corr.rampLat(t0) + h0, outB = corr.rampLat(t1) + h1;
    /* ★ 램프 안쪽 가장자리는 본선 바깥 차선(가장자리 실선 포함) 밖으로만 둔다.
       노즈 뒤 100 m 남짓은 폭이 옆으로 빠지는 속도보다 빨리 벌어져, 그대로 두면 램프
       노면이 본선 끝 차로를 1 m 넘게 덮어 차선과 가장자리선이 끊겨 보였다. */
    const edgeOf = (sec) => (corr.dir > 0 ? sec.aAux - sec.g.med : -sec.bAux - sec.g.med) + 0.12;
    const eA = edgeOf(a), eB = edgeOf(b);
    const rawInA = corr.rampLat(t0) - h0, rawInB = corr.rampLat(t1) - h1;
    const inA = Math.max(rawInA, eA), inB = Math.max(rawInB, eB);
    const sh = RAMP_SH;
    const pal = this.pal;
    // 본선과 같은 포장 색 — 접속부에서 색이 갈라지지 않게
    const pv = HwyTunnel.pave(this.road, pal, (a.sRoad + b.sRoad) / 2, dist), { road, shoulder } = pv;
    const white = this.haze(sc.timeOfDay === 'night' ? '#eceade' : '#f2f2ec', dist);
    const P = (sec, u, t) => {
      const uw = corr.dir > 0 ? (sec.g.med + u) : -(sec.g.med + u);
      const g = sec.g, nx = Math.sin(g.hdg), ny = -Math.cos(g.hdg);
      return [g.x + nx * uw, g.y + ny * uw, g.z + this.road.crossZ(g, uw) + corr.rampDz(t)];
    };
    if (slope) {
      // 램프 바깥 비탈면 — 본선과 같은 경사로 주변 지형까지 내리거나 올린다
      const side = corr.dir > 0 ? 1 : -1;
      const ea = P(a, outA + sh, t0), eb = P(b, outB + sh, t1);
      const fa = this.rampFoot(a, side * (a.g.med + outA + sh), ea[2], side);
      const fb = this.rampFoot(b, side * (b.g.med + outB + sh), eb[2], side);
      this.groundQuad(ea, eb, this.ptZ(b, fb[0], fb[1]), this.ptZ(a, fa[0], fa[1]), pal.grass, dist, 91 + Math.floor(a.sRoad / 37));
      return;
    }
    /* 분기점 — 고리로 갈라진 뒤의 기본 진출로 자리는 풀밭으로 덮는다(지면 띠는 램프가 있는 것처럼 그대로 둔다 —
       ★ 지면 띠의 모양을 바꾸면 램프 있는 단면 · 없는 단면 사이에 하늘이 비치는 틈이 생겼다) */
    if (paveT != null && Math.min(t0, t1) >= paveT - 0.01) {
      if (this.G) return;
      const siA = Math.max(inA - RAMP_SH_IN, eA), siB = Math.max(inB - RAMP_SH_IN, eB);
      this.groundQuad(P(a, siA, t0), P(b, siB, t1), P(b, outB + sh, t1), P(a, outA + sh, t0), pal.grass, dist, 77 + Math.floor(a.sRoad / 29));
      return;
    }
    // 포장 + 바깥 갓길
    Render.layer = 1;                                  // 본선 갓길과 겹치는 노면
    if (outA - inA > 0.05 || outB - inB > 0.05) {
      this.quad(P(a, Math.min(inA, outA), t0), P(b, Math.min(inB, outB), t1), P(b, outB, t1), P(a, outA, t0), road);
    }
    this.quad(P(a, outA, t0), P(b, outB, t1), P(b, outB + sh, t1), P(a, outA + sh, t0), shoulder);
    // 안쪽 길어깨 — 본선 가장자리 밖에서만
    const siA = Math.max(inA - RAMP_SH_IN, eA), siB = Math.max(inB - RAMP_SH_IN, eB);
    if (inA - siA > 0.05 || inB - siB > 0.05) {
      this.quad(P(a, siA, t0), P(b, siB, t1), P(b, Math.max(inB, siB), t1), P(a, Math.max(inA, siA), t0), shoulder);
    }
    Render.layer = 2;
    if (dist < 520) {
      if (pv.conc && dist < 400) {      // 콘크리트 위 흰 선의 어두운 테두리
        const ed = HwyTunnel.edge(pal, dist); Render.layer = 1;
        this.quad(P(a, outA - 0.39, t0), P(b, outB - 0.39, t1), P(b, outB - 0.05, t1), P(a, outA - 0.05, t0), ed);
        if (outA - inA > 0.9 && outB - inB > 0.9) this.quad(P(a, inA + 0.05, t0), P(b, inB + 0.05, t1), P(b, inB + 0.39, t1), P(a, inA + 0.39, t0), ed);
        Render.layer = 2;
      }
      // 바깥 가장자리선
      this.quad(P(a, outA - 0.31, t0), P(b, outB - 0.31, t1), P(b, outB - 0.13, t1), P(a, outA - 0.13, t0), white);
      /* 안쪽(왼쪽) 가장자리선 — 램프 노면이 있는 구간 전체에 긋는다. 노즈 부근에서는 본선
         가장자리선과 V 자로 모여 실제 분류·합류부(gore) 모양이 된다.
         ★ '본선에서 떨어진 뒤부터'만 그으면 나가고 들어오는 구간의 왼쪽 선이 비었다. */
      if (outA - inA > 0.9 && outB - inB > 0.9) {
        this.quad(P(a, inA + 0.13, t0), P(b, inB + 0.13, t1), P(b, inB + 0.31, t1), P(a, inA + 0.31, t0), white);
      }
    }
    Render.layer = 0;
  },

  /* ---------- 노면표시 ----------
     점선을 스트립 경계가 아니라 '실제 스테이션'에서 끊는다. 예전처럼 스트립 하나를
     통째로 칠하면 멀리서는 긴 흰 띠가 되어 속도가 전혀 읽히지 않았다. */
  /** 차선·노면 표시 — 노면과 같은 면이라 GL 에서는 한 층 위로 당겨 그린다 */
  markings(ctx, a, b, dist, sc, pv) {
    Render.layer = 2;
    try { this.markingsBody(ctx, a, b, dist, sc, pv); } finally { Render.layer = 0; }
  },
  markingsBody(ctx, a, b, dist, sc, pv) {
    const lw = RoadStd.laneW;
    /* 콘크리트는 밝아서 흰 선이 묻힌다 — 선마다 8 cm 씩 넓은 어두운 바탕을 한 층 아래에 먼저 깐다 */
    const ed = pv.conc && dist < 400 ? HwyTunnel.edge(this.pal, dist) : null, EG = 0.08;
    const night = sc.timeOfDay === 'night';
    const white = this.haze(night ? '#eceade' : '#f2f2ec', dist);
    const dz = 0.012;
    const span = b.sRoad - a.sRoad;
    const L3 = (A, B, t) => [lerp(A[0], B[0], t), lerp(A[1], B[1], t), lerp(A[2], B[2], t)];

    /** 실선 */
    const solid = (uA, uB, w) => {
      if (ed) { const v = w / 2 + EG; Render.layer = 1; this.quad(this.pt(a, uA - v, dz), this.pt(b, uB - v, dz), this.pt(b, uB + v, dz), this.pt(a, uA + v, dz), ed); Render.layer = 2; }
      this.quad(this.pt(a, uA - w / 2, dz), this.pt(b, uB - w / 2, dz),
        this.pt(b, uB + w / 2, dz), this.pt(a, uA + w / 2, dz), white);
    };
    /** 점선 — 칠 PAINT m + 빈 (PERIOD-PAINT) m 를 스테이션 기준으로 끊어 그린다 */
    const dash = (uA, uB, w, PERIOD, PAINT) => {
      PERIOD = PERIOD || 20; PAINT = PAINT || 10;
      if (span <= 0) return;
      const iL = this.pt(a, uA - w / 2, dz), iR = this.pt(a, uA + w / 2, dz);
      const jL = this.pt(b, uB - w / 2, dz), jR = this.pt(b, uB + w / 2, dz);
      let k = Math.floor(a.sRoad / PERIOD);
      while (k * PERIOD < b.sRoad) {
        const p0 = Math.max(a.sRoad, k * PERIOD), p1 = Math.min(b.sRoad, k * PERIOD + PAINT);
        k++;
        if (p1 <= p0) continue;
        const t0 = (p0 - a.sRoad) / span, t1 = (p1 - a.sRoad) / span;
        if (ed) {
          const v = w / 2 + EG, q = p0 > a.sRoad ? EG / span : 0, r = p1 < b.sRoad ? EG / span : 0, AL = this.pt(a, uA - v, dz), AR = this.pt(a, uA + v, dz), BL = this.pt(b, uB - v, dz), BR = this.pt(b, uB + v, dz);
          Render.layer = 1; this.quad(L3(AL, BL, t0 - q), L3(AL, BL, t1 + r), L3(AR, BR, t1 + r), L3(AR, BR, t0 - q), ed); Render.layer = 2;
        }
        Render.begin();
        const q0 = L3(iL, jL, t0), q1 = L3(iL, jL, t1), q2 = L3(iR, jR, t1), q3 = L3(iR, jR, t0);
        Render.add(q0[0], q0[1], q0[2]); Render.add(q1[0], q1[1], q1[2]);
        Render.add(q2[0], q2[1], q2[2]); Render.add(q3[0], q3[1], q3[2]);
        Render.fill(white);
      }
    };

    // 차도 외측선(갓길 경계)과 중앙분리대 쪽 외측선 — 실선
    /* ★ 노즈에서는 부가차로 폭이 한 칸에 0 이 된다. 두 끝을 그대로 이으면 가장자리선이 진출로(진입로)를 비스듬히 가로막는다 —
       그 칸은 본선 가장자리만 긋고, 바깥은 램프의 선이 잇는다 */
    const cut = (x, y) => Math.abs(x - y) > 0.5;
    if (cut(a.auxA, b.auxA)) solid(a.aOut, b.aOut, 0.20); else solid(a.aAux, b.aAux, 0.20);
    if (cut(a.auxB, b.auxB)) solid(a.bOut, b.bOut, 0.20); else solid(a.bAux, b.bAux, 0.20);
    solid(a.aIn + RoadStd.shL, b.aIn + RoadStd.shL, 0.18);
    solid(a.bIn - RoadStd.shL, b.bIn - RoadStd.shL, 0.18);

    // 차로 경계 — 점선. 부가차로(가감속차로) 경계는 촘촘한 점선으로 따로 구분한다
    for (let i = 1; i < a.nA + (a.auxA > 0.5 ? 1 : 0); i++) {
      const ua = a.aLane0 + lw * i, ub = b.aLane0 + lw * i;
      if (ua > a.aAux - 0.4) continue;
      if (i === a.nA) dash(ua, ub, 0.20, 6, 3);      // 부가차로 경계
      else dash(ua, ub, 0.15);
    }
    for (let i = 1; i < a.nB + (a.auxB > 0.5 ? 1 : 0); i++) {
      const ua = a.bLane0 - lw * i, ub = b.bLane0 - lw * i;
      if (ua < a.bAux + 0.4) continue;
      if (i === a.nB) dash(ua, ub, 0.20, 6, 3);
      else dash(ua, ub, 0.15);
    }

    // ---- 감속차로 유도 화살표 ----
    // 어느 차로가 빠지는 차로인지 한눈에 보이게 한다
    if (dist < 340 && span > 0) {
      for (const corr of [sc.corrA, sc.corrB]) {
        if (!corr) continue;
        const sl0 = corr.dir > 0 ? a.sRoad : corr.L - a.sRoad;
        const sl1 = corr.dir > 0 ? b.sRoad : corr.L - b.sRoad;
        const lo = Math.min(sl0, sl1), hi = Math.max(sl0, sl1);
        const ax = corr.auxAt((lo + hi) / 2);
        if (!ax || ax.type !== 'decel' || !corr.icLocal.some((c) => c.rest && Math.abs(c.s - ax.s1) < 5)) continue;      // 나들목 · 분기점은 분홍 유도선(hwytoll.js)이 대신한다
        let k = Math.floor(lo / 70);
        while (k * 70 < hi) {
          const ss = k * 70; k++;
          if (ss < ax.s0 + 40 || ss > ax.s1 - 30 || ss < lo) continue;
          this.exitArrow(corr, ss, white);
        }
      }
    }

    // 다리 양 끝의 신축이음 — 강재 틀 사이 고무
    if (pv.conc && pv.st.type === 'bridge' && dist < 400) for (const [q, e, dr] of [[a, pv.st.s0, 1], [b, pv.st.s1, -1]]) {
      if (Math.abs(q.sRoad - e) > 0.02 || span < 1) continue;
      Render.layer = 3;
      for (const [x0, x1, c] of [[0.1, 0.62, shade(pv.base, 0.72)], [0.24, 0.48, '#26272a']]) {
        const o = q === a ? b : a, t0 = x0 / span, t1 = x1 / span;
        for (const [u, v, u2, v2] of [[q.aIn, q.aSh, o.aIn, o.aSh], [q.bIn, q.bSh, o.bIn, o.bSh]]) {
          const A = this.pt(q, u, dz), B = this.pt(q, v, dz), C = this.pt(o, u2, dz), D = this.pt(o, v2, dz);
          this.quad(L3(A, C, t0), L3(A, C, t1), L3(B, D, t1), L3(B, D, t0), this.haze(c, dist));
        }
      }
      Render.layer = 2; void dr;
    }
    if (dist > 80) return;

    // ---- 가까운 곳만: 노면 이음매 · 캣츠아이 · 갓길 요철 ----
    const seamZ = 0.006;
    /* 포장 이음매 — 12 m 마다 옅은 가로줄. 값싼 광학 흐름이다.
       ★ 진하고 두꺼우면(0.86 · 0.36 m) 위에서 볼 때 차 없이 떠 있는 검은 막대로 보였다. */
    const seamC = this.haze(shade(pv.base, pv.conc ? 0.74 : 0.95), dist), JT = pv.conc ? 6 : 12;      // 콘크리트 슬래브는 가로줄눈이 6 m 마다 또렷하다
    Render.layer = pv.conc ? 1 : 2;
    let k = Math.floor(a.sRoad / JT);
    while (k * JT < b.sRoad) {
      const ss = k * JT; k++;
      if (ss < a.sRoad || span <= 0) continue;
      const t = (ss - a.sRoad) / span;
      const t2 = Math.min(1, t + (pv.conc ? 0.05 : 0.18) / Math.max(span, 0.5));
      for (const [u0, u1, v0, v1] of pv.conc ? [[a.aIn, a.aSh, b.aIn, b.aSh], [a.bIn, a.bSh, b.bIn, b.bSh]] : [[a.aIn, a.aSh, b.aIn, b.aSh]]) {
        const wA = this.pt(a, u0, seamZ), wB = this.pt(b, v0, seamZ), eA = this.pt(a, u1, seamZ), eB = this.pt(b, v1, seamZ);
        this.quad(L3(wA, wB, t), L3(eA, eB, t), L3(eA, eB, t2), L3(wA, wB, t2), seamC);
      }
    }
    Render.layer = 2;
    // 표지병(캣츠아이) — 점선의 빈 칸 가운데, 20 m 간격 · 12 cm. ★ 칠한 줄 위에 겹치면 차선이 계단처럼 어긋나 보인다
    const eye = night ? '#ffe9a8' : '#dfe0d8';
    if (!night && dist > 55) return;
    let e = Math.floor(a.sRoad / 20) - 1;
    while (e * 20 + 15 < b.sRoad) {
      const ss = e * 20 + 15; e++;
      if (ss < a.sRoad || span <= 0) continue;
      const t = (ss - a.sRoad) / span;
      for (let i = 1; i < a.nA; i++) {
        const u = a.aLane0 + lw * i;
        if (u > a.aAux - 0.4) continue;
        const A = this.pt(a, u - 0.06, 0.03), B = this.pt(b, u - 0.06, 0.03);
        const C = this.pt(a, u + 0.06, 0.03), D = this.pt(b, u + 0.06, 0.03);
        const t2 = Math.min(1, t + 0.14 / Math.max(span, 0.5));
        this.quad(L3(A, B, t), L3(C, D, t), L3(C, D, t2), L3(A, B, t2), eye);
      }
    }
    // 갓길 요철 포장 — 차로를 벗어나면 이 줄무늬가 빠르게 스친다
    if (dist < 46) {
      const rum = this.haze(shade(pv.base, 0.84), dist);   // 진하면(0.72) 위에서 끊긴 막대로 보였다
      let r = Math.floor(a.sRoad / 2.4);
      while (r * 2.4 < b.sRoad) {
        const ss = r * 2.4; r++;
        if (ss < a.sRoad || span <= 0) continue;
        const t = (ss - a.sRoad) / span, t2 = Math.min(1, t + 0.4 / Math.max(span, 0.5));
        for (const [uA, uB] of [[a.aAux + 0.35, b.aAux + 0.35]]) {
          const A = this.pt(a, uA - 0.3, 0.008), B = this.pt(b, uB - 0.3, 0.008);
          const C = this.pt(a, uA + 0.3, 0.008), D = this.pt(b, uB + 0.3, 0.008);
          this.quad(L3(A, B, t), L3(C, D, t), L3(C, D, t2), L3(A, B, t2), rum);
        }
      }
    }
  },

  /** 감속차로 위의 유도 화살표 — 앞으로 뻗다가 오른쪽으로 꺾인다 */
  exitArrow(corr, s0, white) {
    const rd = this.road;
    const uc = corr.laneU(corr.nLane);
    const P = (ds, du) => {
      const sr = corr.dir > 0 ? s0 + ds : corr.L - (s0 + ds);
      const g = rd.at(sr);
      const u = corr.dir > 0 ? (g.med + uc + du) : -(g.med + uc + du);
      const nx = Math.sin(g.hdg), ny = -Math.cos(g.hdg);
      return [g.x + nx * u, g.y + ny * u, g.z + rd.crossZ(g, u) + 0.014];
    };
    // 몸통
    this.quadPts(P(0, -0.22), P(4.6, -0.22), P(4.6, 0.22), P(0, 0.22), white);
    // 오른쪽으로 꺾이는 목
    this.quadPts(P(4.6, -0.22), P(7.4, 0.62), P(7.4, 1.06), P(4.6, 0.22), white);
    // 촉
    this.tri(P(7.0, 0.10), P(9.6, 1.30), P(6.6, 1.60), white);
  },

  /* ---------- 방호벽·가드레일 ---------- */
  barriers(ctx, a, b, dist, lod, brg, tun, sc) {
    const pal = this.pal;
    const top = this.haze('#c9c6bd', dist), dark = this.haze('#8b8880', dist);
    // 중앙분리대 — 차도가 벌어지면 방호벽도 둘로 갈라져 각 차도 안쪽 끝을 따라간다
    const offM = (m) => this.G ? Math.max(0, Math.min((m - RoadStd.medHalf) * 2.1, m - 0.5)) : 0, oa = offM(a.med), ob = offM(b.med);
    if (!(this.G && tun)) for (const sg of oa > 0.1 || ob > 0.1 ? [-1, 1] : [0]) this.medWall(a, b, oa * sg, ob * sg, sg, dist);      // 굴 안은 굴 벽이 있다

    // 바깥쪽 가드레일 — 성토가 높거나 구조물일 때
    const inside = this.G && tun;                // 굴 안 — 땅이 낮은 얕은 굴에서 공동구 위에 가드레일이 섰다
    const needR = !inside && (brg || a.g.z - a.dayRz > 3.0);
    const needL = !inside && (brg || a.g.z - a.dayLz > 3.0);
    const beam = this.haze('#b9b9b4', dist);
    const rail = (u) => {
      // 레일 두 줄
      this.quad(this.pt(a, u, 0.50), this.pt(b, u, 0.50), this.pt(b, u, 0.62), this.pt(a, u, 0.62), beam);
      this.quad(this.pt(a, u, 0.68), this.pt(b, u, 0.68), this.pt(b, u, 0.80), this.pt(a, u, 0.80), top);
      // 지주 — 가까운 곳에서만 4 m 간격. 스치는 기둥이 속도를 읽게 한다
      if (dist < 70 && Math.floor(a.sRoad / 4) !== Math.floor(b.sRoad / 4)) {
        const w = 0.07;
        this.quad(this.pt(a, u - w, 0), this.pt(a, u + w, 0), this.pt(a, u + w, 0.80), this.pt(a, u - w, 0.80), dark);
      }
    };
    /* ★ 램프가 본선에 붙어 있는 구간(사이가 6 m 안 — 노즈 앞뒤)에는 본선 바깥 가드레일 · 시선유도표를 두지 않는다.
       본선 갓길 끝에 그대로 세우면 합류 · 분류하는 램프 노면을 가로막았다. 대신 램프 바깥 끝에 가드레일을 둔다. */
    const gap = (sec, R) => { const r = R ? sec.rampR : sec.rampL; return r && !r.grass ? (R ? r.in - sec.aSh : sec.bSh - r.in) : Infinity; };
    const nearR = Math.min(gap(a, 1), gap(b, 1)) < 6, nearL = Math.min(gap(a, 0), gap(b, 0)) < 6;
    const railZ = (ua, za, ub, zb) => {
      this.quad(this.ptZ(a, ua, za + 0.50), this.ptZ(b, ub, zb + 0.50), this.ptZ(b, ub, zb + 0.62), this.ptZ(a, ua, za + 0.62), beam);
      this.quad(this.ptZ(a, ua, za + 0.68), this.ptZ(b, ub, zb + 0.68), this.ptZ(b, ub, zb + 0.80), this.ptZ(a, ua, za + 0.80), top);
    };
    if (needR && !nearR) rail(a.aSh + 0.5);
    if (needL && !nearL) rail(a.bSh - 0.5);
    if (needR && a.rampR && b.rampR && !a.rampR.grass && !b.rampR.grass) railZ(a.rampR.out + 0.3, a.rampR.inZ, b.rampR.out + 0.3, b.rampR.inZ);
    if (needL && a.rampL && b.rampL && !a.rampL.grass && !b.rampL.grass) railZ(a.rampL.out - 0.3, a.rampL.inZ, b.rampL.out - 0.3, b.rampL.inZ);
    // 시선유도표 (야간에 특히 눈에 띈다)
    if (lod >= 2 && dist < 220 && (Math.floor(a.sRoad / 44) !== Math.floor(b.sRoad / 44))) {
      const col = sc.timeOfDay === 'night' ? '#ffe680' : '#e8e2c8';
      const post = (u) => {
        this.quad(this.pt(a, u, 0.55), this.pt(a, u, 0.55), this.pt(a, u, 1.0), this.pt(a, u, 1.0), col);
      };
      const sz = Render.H / 720;
      const q1 = this.pt(a, a.aSh + 0.35, 0.95), q2 = this.pt(a, a.bSh - 0.35, 0.95);
      if (!nearR && Render.depth(q1[0], q1[1], q1[2]) < 300) Render.mark(q1[0], q1[1], q1[2], 2.1 * sz, 3.8 * sz, col);
      if (!nearL && Render.depth(q2[0], q2[1], q2[2]) < 300) Render.mark(q2[0], q2[1], q2[2], 2.1 * sz, 3.8 * sz, col);
    }
  },

  /* ---------- 중앙분리대 ----------
     콘크리트 방호벽(밑동이 벌어진 꼴)과 그 도색. 도색은 한국도로공사 표준을 따른다 —
       곧은 길(R 1,000 m 이상)  남북 노선은 녹색, 동서 노선은 청색 한 줄(폭 20 cm)을 200 m 마다 6 m 빗살로 끊는다
       굽은 길(R 1,000 m 미만)  노랑 바탕 검정 갈매기(높이 60 cm) 6 m 를 6 m 걸러 하나. 갈매기는 그쪽 차가 가는 방향을 가리킨다
     본선에만 칠한다 — 연결로 · 요금소의 분리대(hwyic.js)는 민 콘크리트다 */
  MED: { h: 1.05, near: [[0.34, 0], [0.34, 0.09], [0.24, 0.3], [0.17, 1.05]], mid: [[0.34, 0.02], [0.24, 0.3], [0.17, 1.05]], far: [[0.27, 0], [0.17, 1.05]], line: [0.69, 0.89], chev: [0.35, 0.95] },
  medWall(a, b, A, B, sg, dist) {
    const M = this.MED, F = dist < 100 ? M.near : dist < 300 ? M.mid : M.far, w = M.near[3][0], tod = this.sc.timeOfDay, nt = tod === 'night' ? 0.46 : tod === 'dusk' ? 0.8 : 1;      // 밤 — 흰 콘크리트가 혼자 빛나 보이지 않게
    for (const e of [-1, 1]) {      // e: 1 은 상행 차도 쪽 면, −1 은 하행 쪽
      const P = sg && e !== sg ? M.far : F, n = P.length - 1;
      for (let i = 0; i < n; i++) { const [u, z] = P[i], [v, y] = P[i + 1], k = i === n - 1 ? 1 : i ? 1.08 : 0.9; this.quad(this.pt(a, A + e * u, z), this.pt(b, B + e * u, z), this.pt(b, B + e * v, y), this.pt(a, A + e * v, y), this.haze(shade(e < 0 ? '#bbb8b0' : '#aeaba3', k * nt), dist)); }
      if (dist < 700 && this.G && !(sg && e !== sg)) this.medPaint(a, b, A, B, e, dist);
    }
    this.quad(this.pt(a, A - w, M.h), this.pt(b, B - w, M.h), this.pt(b, B + w, M.h), this.pt(a, A + w, M.h), this.haze(shade('#d2cfc7', nt), dist));
  },
  /** 굽은 길 구간 [s0, s1] — 60 m 안쪽의 틈은 잇고, 40 m 가 안 되는 토막은 버린다 */
  medBends(rd) {
    if (rd.bends) return rd.bends; const L = []; for (let i = 0; i < rd.n; i++) if (Math.abs(rd.K[i]) > 1e-3) { const s = i * rd.ds, q = L[L.length - 1]; if (q && s - q[1] < 60) q[1] = s; else L.push([s, s]); }
    return (rd.bends = L.filter((q) => q[1] - q[0] > 40));
  },
  medPaint(a, b, A, B, e, dist) {
    const M = this.MED, tod = this.sc.timeOfDay, s0 = a.sRoad, s1 = b.sRoad, ds = s1 - s0; if (ds < 0.01) return; const near = dist < 300, [[w0, h0], [w1, h1]] = near ? [M.near[2], M.near[3]] : M.far;
    const V = (s, z) => { const f = (s - s0) / ds, u = e * (w0 + (w1 - w0) * (z - h0) / (h1 - h0) + 0.008), p = this.pt(a, A + u, z), q = this.pt(b, B + u, z); return [lerp(p[0], q[0], f), lerp(p[1], q[1], f), lerp(p[2], q[2], f)]; };
    /** [s, z] 다각형을 이 도막 안에서만 그린다 — 넘치는 쪽은 옆 도막이 잇는다 */
    const fill = (P, col) => {
      for (const [lim, k] of [[s0, 1], [s1, -1]]) { const o = []; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length], dp = (p[0] - lim) * k, dq = (q[0] - lim) * k; if (dp >= 0) o.push(p); if (dp * dq < 0) { const f = dp / (dp - dq); o.push([lim, lerp(p[1], q[1], f)]); } } P = o; if (P.length < 3) return; }
      const Q = P.map((p) => V(p[0], p[1])), c = this.haze(shade(col, tod === 'night' ? 0.62 : tod === 'dusk' ? 0.85 : 1), dist); for (let i = 1; i + 1 < Q.length; i += 2) this.quad(Q[0], Q[i], Q[i + 1], Q[Math.min(i + 2, Q.length - 1)], c);
    };
    const bend = (s) => this.medBends(this.road).find((q) => s >= q[0] && s <= q[1]), C = bend((s0 + s1) / 2), lay = Render.layer; Render.layer = 1;
    if (C) {
      const [z0, z1] = M.chev, zm = (z0 + z1) / 2, t = 0.34 * e;      // t: 갈매기 촉이 앞서는 길이 — 그쪽 차의 앞으로
      const arrow = (x, l, col) => { fill([[x, z0], [x + l, z0], [x + l + t, zm], [x + t, zm]], col); fill([[x + t, zm], [x + l + t, zm], [x + l, z1], [x, z1]], col); };
      for (let k = Math.floor((s0 - C[0] - 7) / 12); k * 12 + C[0] < s1 + 1; k++) { const x = C[0] + k * 12; if (k < 0 || x + 6 > C[1]) continue; if (!near) { fill([[x, z0], [x + 6, z0], [x + 6, z1], [x, z1]], '#8f7414'); continue; } arrow(x, 6, '#f0b40c'); Render.layer = 2; for (let i = 0; i < 5; i++) arrow(x + i * 1.2 + (e > 0 ? 0 : 0.6), 0.6, '#1d1e1f'); Render.layer = 1; }
    } else {
      const [z0, z1] = M.line, P = 206, t = 0.3 * e, col = (typeof HwyFx === 'undefined' ? 0 : HwyFx.mainRoute) % 2 ? '#2f8a55' : '#3f8fd0', bar = (x, l, c) => fill([[x, z0], [x + l, z0], [x + l + t, z1], [x + t, z1]], c);
      if (!near) fill([[s0, z0], [s1, z0], [s1, z1], [s0, z1]], col);
      else for (let k = Math.floor((s0 - 7) / P); k * P < s1 + 1; k++) { const x = k * P; bar(x + 6, P - 6, col); if (x + 7 < s0 || x - 1 > s1) continue; bar(x, 6, '#34383a'); Render.layer = 2; for (let i = 0; i < 6; i++) bar(x + i + 0.25, 0.5, '#f1f1ec'); Render.layer = 1; }
    }
    Render.layer = lay;
  },

  /* ---------- 교량 ---------- */
  bridge(ctx, a, b, dist) {
    const fascia = this.haze('#b0aca4', dist), pier = this.haze('#9a968e', dist);
    if (this.G) {      // 상행 · 하행 다리 — 차도가 벌어진 곳은 두 다리가 따로 선다. 상자 거더 · 코핑 · 교각은 땅까지
      const dk = this.haze('#77746d', dist), web = this.haze('#96928a', dist), wide = a.med > 2.6 || b.med > 2.6, cross = Math.floor(a.sRoad / 40) !== Math.floor(b.sRoad / 40);
      const sec = cross ? this.section((Math.floor(a.sRoad / 40) + 1) * 40) : null;
      const brk = typeof HwyBridge !== 'undefined' ? HwyBridge.structAt(this.road, (a.sRoad + b.sRoad) / 2) : null;
      for (const sg of [1, -1]) {
        const O = (q) => sg > 0 ? q.aSh + 0.6 : q.bSh - 0.6, I = (q) => wide ? sg * (q.med - 0.62) : 0;
        const o0 = O(a), o1 = O(b), i0 = I(a), i1 = I(b), wo0 = o0 - sg * 2.6, wo1 = o1 - sg * 2.6, wi0 = wide ? i0 + sg * 2.2 : 0, wi1 = wide ? i1 + sg * 2.2 : 0;
        this.quad(this.pt(a, o0, 0), this.pt(b, o1, 0), this.pt(b, o1, -1.1), this.pt(a, o0, -1.1), fascia);
        this.quad(this.pt(a, o0, -1.1), this.pt(b, o1, -1.1), this.pt(b, wo1, -1.2), this.pt(a, wo0, -1.2), dk);
        this.quad(this.pt(a, wo0, -1.2), this.pt(b, wo1, -1.2), this.pt(b, wo1 - sg, -2.9), this.pt(a, wo0 - sg, -2.9), web);
        this.quad(this.pt(a, wi0 + (wide ? sg : 0), -2.9), this.pt(b, wi1 + (wide ? sg : 0), -2.9), this.pt(b, wo1 - sg, -2.9), this.pt(a, wo0 - sg, -2.9), dk);
        if (wide) {
          this.quad(this.pt(a, i0, 0), this.pt(b, i1, 0), this.pt(b, i1, -1.1), this.pt(a, i0, -1.1), fascia);
          this.quad(this.pt(a, i0, -1.1), this.pt(b, i1, -1.1), this.pt(b, wi1, -1.2), this.pt(a, wi0, -1.2), dk);
          this.quad(this.pt(a, wi0, -1.2), this.pt(b, wi1, -1.2), this.pt(b, wi1 + sg, -2.9), this.pt(a, wi0 + sg, -2.9), web);
        }
        if (!sec || (brk && HwyBridge.inMain(brk, sec.sRoad, 6))) continue;          // 주경간 안에는 교각이 없다
        const oS = O(sec), iS = wide ? I(sec) : sg * 1.2, w0 = Math.min(oS, iS), w1 = Math.max(oS, iS), wd = w1 - w0;
        HwyFx.pierSet((w) => this.pt(sec, w, 0), [w0 + wd * 0.27, w0 + wd * 0.73], this.pt(sec, (w0 + w1) / 2, 0)[2] - 2.9, sec.g.hdg, 2.2, 'main', dist, '#a9a59d');
      }
      return;
    }
    // 상부 슬래브 측면
    this.quad(this.pt(a, a.aSh + 0.6, 0), this.pt(b, b.aSh + 0.6, 0), this.pt(b, b.aSh + 0.6, -2.2), this.pt(a, a.aSh + 0.6, -2.2), fascia);
    this.quad(this.pt(a, a.bSh - 0.6, 0), this.pt(b, b.bSh - 0.6, 0), this.pt(b, b.bSh - 0.6, -2.2), this.pt(a, a.bSh - 0.6, -2.2), fascia);
    // 교각 — 40 m 간격
    if (Math.floor(a.sRoad / 40) !== Math.floor(b.sRoad / 40)) {
      const gz = this.terrAt(a, 0);
      const half = 1.9;
      for (const u of [-3.2, 3.2]) {
        const p0 = this.pt(a, u - half, -2.2), p1 = this.pt(a, u + half, -2.2);
        const q0 = this.ptZ(a, u - half, gz), q1 = this.ptZ(a, u + half, gz);
        this.quad(p0, p1, q1, q0, pier);
      }
    }
  },

  /* ---------- 터널 ----------
     방향별로 떨어져 있는 두 차도를 각각 독립된 굴로 뚫는다(쌍굴).
     사이에 남는 암반이 중앙 필러다. 굴 위로는 실제 지형면을 덮어
     "산을 뚫고 지나간다"는 것이 화면에서 그대로 보이게 한다. */
  bores(sec) {
    return [[sec.aIn - 1.1, sec.aSh + 1.1], [sec.bSh - 1.1, sec.bIn + 1.1]];
  },

  /** 굴 단면의 타원 제원.
      u0~u1 은 노면 높이에서 확보해야 하는 폭. 타원은 그보다 조금 넓게 잡아
      노면 위 tunnelCz 높이에서 가장 넓어지고 정점으로 좁아지게 한다.
      갱구의 구멍도 같은 타원을 쓰므로 입구와 굴 단면이 정확히 맞물린다. */
  boreGeom(u0, u1) {
    const c = (u0 + u1) / 2, wNeed = (u1 - u0) / 2;
    const zc = RoadStd.tunnelCz, B = RoadStd.tunnelH - zc;
    const k = Math.sqrt(Math.max(1e-6, 1 - (zc / B) * (zc / B)));
    return { c, A: wNeed / k, B, zc, t0: -Math.asin(zc / B) };
  },
  /** 타원 윤곽 위의 점 (t: t0 ~ pi-t0) */
  borePt(g, t) { return [g.c - g.A * Math.cos(t), g.zc + g.B * Math.sin(t)]; },
  /** 가로 위치 u 에서 굴이 뚫려 있는 높이 구간 [아래, 위]. 굴 밖이면 null */
  boreSpan(g, u) {
    const dx = (u - g.c) / g.A;
    if (dx <= -1 || dx >= 1) return null;
    const h = g.B * Math.sqrt(1 - dx * dx);
    return [Math.max(0, g.zc - h), g.zc + h];
  },

  /** 터널 구간 위를 덮는 산 — 지형면 + 양쪽 옆구리 */
  mountain(ctx, a, b, dist) {
    const pal = this.pal;
    const hw = a.hw + 0.6, ext = 190, N = 19;
    const boresA = this.bores(a).map(([u0, u1]) => this.boreGeom(u0, u1));
    const boresB = this.bores(b).map(([u0, u1]) => this.boreGeom(u0, u1));
    const coveredTerrain = (sec, geos, u) => {
      let z = this.terrAt(sec, u);
      // 절토면이 굴 안쪽 아치보다 낮아지는 횡단 골을 메워 지형이 통행 공간에 솟지 않게 한다.
      for (const g of geos) {
        const span = this.boreSpan(g, u);
        if (span) z = Math.max(z, sec.g.z + this.road.crossZ(sec.g, u) + span[1] + 0.8);
      }
      return z;
    };
    /* ★ 굴 위는 촘촘히 나눈다. 22 m 폭 사각형의 꼭짓점에서만 굴 높이를 지키면
       꼭짓점 사이 면이 산이 얇은 갱구 쪽에서 굴 천장을 뚫고 내려왔다. */
    const uL = -(hw + ext), uR = hw + ext;
    const us = [];
    for (let i = 0; i <= N; i++) us.push(lerp(uL, uR, i / N));
    for (const g of boresA.concat(boresB)) {
      for (let k = 0; k <= 12; k++) us.push(g.c - g.A - 1 + (2 * g.A + 2) * k / 12);
    }
    us.sort((p, q) => p - q);
    // 산등성이 표면
    for (let i = 0; i < us.length - 1; i++) {
      const u0 = us[i], u1 = us[i + 1];
      if (u1 - u0 < 0.05) continue;
      const za0 = coveredTerrain(a, boresA, u0), za1 = coveredTerrain(a, boresA, u1);
      const zb0 = coveredTerrain(b, boresB, u0), zb1 = coveredTerrain(b, boresB, u1);
      const rise = ((za0 + za1) / 2) - a.g.z;
      const base = rise > 24 ? mixHex(pal.grass, pal.rock, clamp((rise - 24) / 40, 0, 0.7)) : pal.grass;
      this.groundQuad(this.ptZ(a, u0, za0), this.ptZ(b, u0, zb0), this.ptZ(b, u1, zb1), this.ptZ(a, u1, za1), base, dist, i * 13 + Math.floor(a.sRoad / 37));
    }
    /* 옆구리 — 노면 높이에서 산등성이까지 세운 면. 굴 바깥을 막아 준다.
       ★ 타원 굴은 노면 위 tunnelCz 에서 가장 넓어 hw 보다 바깥으로 나간다.
       옆구리를 hw 에 세우면 그 면이 굴 안에 서서 벽에 톱니 조각이 보였다. */
    const flank = this.haze(mixHex(pal.rock, pal.grass, 0.35), dist);
    const ext2 = (geos, side) => geos.reduce((m, g) => side > 0 ? Math.max(m, g.c + g.A) : Math.min(m, g.c - g.A), 0) + side * 0.6;
    for (const side of [-1, 1]) {
      const ua = side * Math.max(hw, Math.abs(ext2(boresA, side))), ub = side * Math.max(hw, Math.abs(ext2(boresB, side)));
      const za = Math.max(this.terrAt(a, ua), a.g.z + RoadStd.tunnelH + 1), zb = Math.max(this.terrAt(b, ub), b.g.z + RoadStd.tunnelH + 1);
      this.quad(this.ptZ(a, ua, a.g.z - 14), this.ptZ(b, ub, b.g.z - 14),
        this.ptZ(b, ub, zb), this.ptZ(a, ua, za), flank);
    }
  },

  /** 2D 캔버스로 그릴 때의 굴 — 타일벽 · 콘크리트 아치 · 등만. GL 은 tunnel.js 가 그린다 */
  tunnel(ctx, a, b, dist, sc) {
    const T = this.road.structs.find((q) => q.type === 'tunnel' && a.sRoad >= q.s0 - 9 && a.sRoad <= q.s1 + 9);
    const bs = this.bores(a), bsB = this.bores(b), N = 11;
    for (let bi = 0; bi < bs.length; bi++) {
      const lx = T ? HwyTunnel.lux(T, bi, a.sRoad, this.pal.amb) : 0.6, C = (c) => this.haze(shade(c, lx), dist * 0.3), tile = C('#c9c7be'), wall = C('#8d8a81'), ceil = C('#74726a');
      const ga = this.boreGeom(bs[bi][0], bs[bi][1]);
      const gb = this.boreGeom(bsB[bi][0], bsB[bi][1]);
      const ta1 = Math.PI - ga.t0, tb1 = Math.PI - gb.t0;
      let pa = this.borePt(ga, ga.t0), pb = this.borePt(gb, gb.t0);
      for (let k = 1; k <= N; k++) {
        const na = this.borePt(ga, lerp(ga.t0, ta1, k / N));
        const nb = this.borePt(gb, lerp(gb.t0, tb1, k / N));
        this.quad(this.pt(a, pa[0], pa[1]), this.pt(b, pb[0], pb[1]),
          this.pt(b, nb[0], nb[1]), this.pt(a, na[0], na[1]), Math.abs(k / N - 0.5) < 0.20 ? ceil : Math.min(pa[1], na[1]) < 2.4 ? tile : wall);
        pa = na; pb = nb;
      }
      if (Math.floor(a.sRoad / 25) !== Math.floor(b.sRoad / 25)) for (const sd of [-1, 1]) {
        const lp = this.pt(a, ga.c + sd * ga.A * 0.55, 6.7), dz = Render.depth(lp[0], lp[1], lp[2]);
        if (dz > 0.3) Render.glow(lp[0], lp[1], lp[2], clamp(150 / Math.max(dz, 2), 2, 26) * Render.H / 720, '#fffbe8', '#fff3c866', 0.7);
      }
    }
    if (a.st !== 2 && b.st === 2) this.portal(ctx, b, dist);
    if (a.st === 2 && b.st !== 2) this.portal(ctx, a, dist);
  },

  /** 돌출형 갱문 — 굴 타원의 콘크리트 겉껍질이 사면 밖으로 나온다. 사면은 높이맵이 만들고 굴 자리는 도려내 둔다 */
  portalG(sec, dist) {
    const st = this.road.structs.find((q) => q.type === 'tunnel' && (Math.abs(q.s0 - sec.sRoad) < 3 || Math.abs(q.s1 - sec.sRoad) < 3)); if (!st) return;
    const inw = Math.abs(st.s0 - sec.sRoad) < 3 ? 1 : -1, N = 22, up = 1.1;
    const S = [sec, this.section(sec.sRoad + inw * 5), this.section(sec.sRoad + inw * 11)];
    const G = S.map((q) => this.bores(q).map((b) => this.boreGeom(b[0], b[1])));
    for (let bi = 0; bi < 2; bi++) {
      const E = G.map((g) => Object.assign({}, g[bi], { A: g[bi].A + up, B: g[bi].B + up })), g0 = G[0][bi], tA = E[0].t0 - 0.12, tB = Math.PI - tA;
      for (let k = 0; k < N; k++) {
        const t0 = lerp(tA, tB, k / N), t1 = lerp(tA, tB, (k + 1) / N), h = sec.g.hdg, nu = -Math.cos((t0 + t1) / 2), nz = Math.sin((t0 + t1) / 2);
        const f = this.lit(Math.sin(h) * nu, -Math.cos(h) * nu, nz) * this.pal.amb;
        for (let q = 0; q < 2; q++) { const a0 = this.borePt(E[q], t0), a1 = this.borePt(E[q], t1), b0 = this.borePt(E[q + 1], t0), b1 = this.borePt(E[q + 1], t1); this.quad(this.pt(S[q], a0[0], a0[1]), this.pt(S[q + 1], b0[0], b0[1]), this.pt(S[q + 1], b1[0], b1[1]), this.pt(S[q], a1[0], a1[1]), shade('#b9b4a8', f)); }
        const i0 = this.borePt(g0, Math.max(g0.t0, Math.min(Math.PI - g0.t0, t0))), i1 = this.borePt(g0, Math.max(g0.t0, Math.min(Math.PI - g0.t0, t1))), o0 = this.borePt(E[0], t0), o1 = this.borePt(E[0], t1);
        this.quad(this.pt(sec, i0[0], i0[1]), this.pt(sec, i1[0], i1[1]), this.pt(sec, o1[0], o1[1]), this.pt(sec, o0[0], o0[1]), shade('#cdc8bc', (0.72 + 0.12 * Math.sin(t0)) * this.pal.amb));
      }
    }
  },

  /** 갱구 벽면: 산 사면을 세우고 굴과 똑같은 타원 두 개만 뚫어 둔다 */
  portal(ctx, sec, dist) {
    if (this.G) return this.portalG(sec, dist);
    const geos = this.bores(sec).map(b => this.boreGeom(b[0], b[1]));
    const ext = 150, base = sec.g.z - 30;
    const uL = sec.bSh - 1.1 - ext, uR = sec.aSh + 1.1 + ext;
    const N = 56;
    const face = this.haze(mixHex(this.pal.rock, this.pal.grass, 0.40), dist);
    const rim = this.haze('#b8b2a6', dist);
    for (let i = 0; i < N; i++) {
      const u0 = lerp(uL, uR, i / N), u1 = lerp(uL, uR, (i + 1) / N);
      const um = (u0 + u1) / 2;
      const t0 = Math.max(this.terrAt(sec, u0), sec.g.z + 4);
      const t1 = Math.max(this.terrAt(sec, u1), sec.g.z + 4);
      let span = null;
      for (const g of geos) { const sp = this.boreSpan(g, um); if (sp) { span = sp; break; } }
      if (!span) {
        this.quad(this.ptZ(sec, u0, base), this.ptZ(sec, u1, base),
          this.ptZ(sec, u1, t1), this.ptZ(sec, u0, t0), face);
        continue;
      }
      const lo = sec.g.z + span[0], hi = sec.g.z + span[1];
      if (span[0] > 0.02) {
        this.quad(this.ptZ(sec, u0, base), this.ptZ(sec, u1, base),
          this.ptZ(sec, u1, lo), this.ptZ(sec, u0, lo), face);
      }
      if (t0 > hi || t1 > hi) {
        this.quad(this.ptZ(sec, u0, hi), this.ptZ(sec, u1, hi),
          this.ptZ(sec, u1, Math.max(t1, hi)), this.ptZ(sec, u0, Math.max(t0, hi)), face);
      }
    }
    // 갱문 테두리 — 굴과 같은 타원을 조금 키워 두른다
    for (const g of geos) {
      const N2 = 14, t1 = Math.PI - g.t0;
      const gOut = { c: g.c, A: g.A + 1.15, B: g.B + 1.0, zc: g.zc, t0: g.t0 };
      let pa = this.borePt(g, g.t0), pb = this.borePt(gOut, g.t0);
      for (let k = 1; k <= N2; k++) {
        const t = lerp(g.t0, t1, k / N2);
        const na = this.borePt(g, t), nb = this.borePt(gOut, t);
        this.quad(this.pt(sec, pa[0], pa[1]), this.pt(sec, na[0], na[1]),
          this.pt(sec, nb[0], nb[1]), this.pt(sec, pb[0], pb[1]), rim);
        pa = na; pb = nb;
      }
    }
  },

  /* ---------- 차량 ----------
     상자 하나로는 차처럼 보이지 않는다. 길이 방향으로 몇 개의 단면을 두고
     그 사이를 이어 붙여, 보닛이 낮아지고 앞유리가 눕고 지붕이 좁아지는
     실루엣을 만든다. 거리가 멀면 단면 수를 줄인다. */

  /** 차종별 종단 실루엣 — [길이방향 x, 반폭, 바닥높이, 지붕높이] */
  /** 차종별 종단 실루엣 — 차종마다 한 번만 만들어 둔다 (매 프레임 차마다 배열을 새로 만들지 않게) */
  profileOf(cls, p) {
    if (p._prof !== undefined) return p._prof;
    return (p._prof = this.makeProfile(cls, p));
  },
  makeProfile(cls, p) {
    const L = p.len / 2, W = p.wid / 2;
    if (cls === 'car') {
      return [
        [-L, W * 0.80, 0.46, 0.88],
        [-L * 0.82, W * 0.96, 0.42, 1.08],
        [-L * 0.52, W * 1.00, 0.40, 1.45],
        [L * 0.02, W * 1.00, 0.40, 1.48],
        [L * 0.34, W * 0.99, 0.40, 1.26],
        [L * 0.72, W * 0.94, 0.42, 1.00],
        [L, W * 0.82, 0.48, 0.92],
      ];
    }
    if (cls === 'bus') {
      return [
        [-L, W * 0.90, 0.68, 3.24],
        [-L * 0.94, W * 1.00, 0.64, 3.38],
        [L * 0.90, W * 1.00, 0.64, 3.38],
        [L * 0.98, W * 0.94, 0.66, 3.14],
        [L, W * 0.86, 0.70, 2.84],
      ];
    }
    return null;   // 화물차는 트랙터 + 트레일러로 따로 만든다
  },

  /** 종단 실루엣을 이어 붙여 차체를 그린다.
      볼록한 형상이므로 면을 정렬할 필요 없이 "먼 쪽부터" 순서만 지키면 된다:
      길이방향은 카메라 반대쪽 끝에서부터, 좌우는 먼 쪽 옆면 -> 지붕 -> 가까운 쪽 옆면. */
  hull(ctx, cx, cy, cz, hdg, prof, color, dist, glassBand) {
    /* ★ 바깥에서 본 볼록한 차체에서는 바닥면, 먼 쪽 옆면·유리, 먼 쪽 마구리가 절대 보이지
       않는다. 예전에는 이것까지 모두 칠해 차 한 대가 40면을 넘었다(프레임 칠하기의 절반).
       보이는 면 — 지붕, 가까운 옆면, 카메라 쪽 마구리 — 만 그린다. 카메라가 차 안에 있는
       운전석 시점의 내 차는 vehicle() 에서 아예 건너뛴다. */
    const ch = Math.cos(hdg), sh = Math.sin(hdg);
    const amb = this.pal.amb;
    const P = (x, y, z) => [cx + ch * x - sh * y, cy + sh * x + ch * y, cz + z];
    const tone = (f) => this.haze(shade(color, f * amb + (1 - amb) * 0.42), dist);
    const dx = Render.cx - cx, dy = Render.cy - cy;
    const camAhead = ch * dx + sh * dy > 0;          // 카메라가 차 앞쪽에 있는가
    const camLeft = -sh * dx + ch * dy > 0;          // 카메라가 차 왼쪽에 있는가
    const nearSign = camLeft ? 1 : -1;               // 가까운 옆면의 부호
    const gc = glassBand ? this.haze(shade('#262b34', 0.75 * amb + 0.25), dist) : null;
    // 면 밝기 — 해 방향 (옆면 법선은 차체 좌우축, 마구리는 진행축)
    const fSide = this.lit(-sh * nearSign, ch * nearSign, 0) * 0.92;
    const fFront = this.lit(ch, sh, 0) * 0.95, fRear = this.lit(-ch, -sh, 0) * 0.95;
    const sideCol = tone(fSide);

    const n = prof.length - 1;
    for (let k = 0; k < n; k++) {
      const i = camAhead ? k : (n - 1 - k);          // 먼 쪽 끝에서부터
      const A = prof[i], B = prof[i + 1];
      // 지붕 — 기울기(앞유리·뒷유리 쪽)에 따라 법선이 앞뒤로 눕는다
      const s = (B[3] - A[3]) / Math.max(0.05, B[0] - A[0]);
      const nl = 1 / Math.sqrt(1 + s * s);
      const roof = tone(this.lit(-s * nl * ch, -s * nl * sh, nl));
      this.quadPts(P(A[0], -A[1], A[3]), P(B[0], -B[1], B[3]), P(B[0], B[1], B[3]), P(A[0], A[1], A[3]), roof);
      const sg = nearSign;
      this.quadPts(P(A[0], A[1] * sg, A[2]), P(B[0], B[1] * sg, B[2]),
        P(B[0], B[1] * sg, B[3]), P(A[0], A[1] * sg, A[3]), sideCol);
      if (gc && A[3] - A[2] >= glassBand.min && B[3] - B[2] >= glassBand.min) {
        const ha = A[3] - glassBand.h, hb = B[3] - glassBand.h, top = glassBand.top || 0;
        // 캐빈(지붕이 높은 구간)에만 유리를 두른다 — 트렁크·보닛까지 덮으면 속 빈 상자처럼 보인다
        if (ha > A[2] + 0.06 && hb > B[2] + 0.06 && A[3] >= top && B[3] >= top) {
          const ea = (A[1] + 0.012) * sg, eb = (B[1] + 0.012) * sg;
          Render.layer = 1;
          this.quadPts(P(A[0], ea, ha), P(B[0], eb, hb), P(B[0], eb, B[3] - 0.07), P(A[0], ea, A[3] - 0.07), gc);
          Render.layer = 0;
        }
      }
    }

    // 카메라 쪽 마구리
    const F = prof[n], Rr = prof[0];
    const cap = (S, f) => this.quadPts(P(S[0], -S[1], S[2]), P(S[0], S[1], S[2]),
      P(S[0], S[1], S[3]), P(S[0], -S[1], S[3]), tone(f));
    if (camAhead) cap(F, fFront); else cap(Rr, fRear);

    // 앞유리와 뒷유리 — 지붕선이 가장 가파르게 오르내리는 구간이 곧 유리면이다
    if (gc) {
      let iBack = -1, dBack = 0.06, iWind = -1, dWind = 0.06;
      for (let i = 0; i < n; i++) {
        const d = prof[i + 1][3] - prof[i][3];
        if (d > dBack) { dBack = d; iBack = i; }
        if (-d > dWind) { dWind = -d; iWind = i; }
      }
      const pane = (i) => {
        if (i < 0) return;
        const A = prof[i], B = prof[i + 1];
        this.quadPts(P(A[0], -A[1] * 0.84, A[3] + 0.012), P(B[0], -B[1] * 0.84, B[3] + 0.012),
          P(B[0], B[1] * 0.84, B[3] + 0.012), P(A[0], A[1] * 0.84, A[3] + 0.012), gc);
      };
      // 카메라 쪽 유리만 — 반대쪽 유리는 지붕 너머라 보이지 않는다
      Render.layer = 1;
      pane(camAhead ? iWind : iBack);
      Render.layer = 0;
    }
  },
  /** 거리별 단순화 — 멀수록 단면을 덜어 낸다 (실루엣은 화면에서 몇 픽셀이라 차이가 안 보인다) */
  lodProf(prof, dist) {
    if (dist < 200 || prof.length <= 3) return prof;
    if (dist < 480) return prof._l1 || (prof._l1 = prof.filter((_, i) => i === 0 || i === prof.length - 1 || i % 2 === 0));
    return prof._l2 || (prof._l2 = [prof[0], prof[prof.length >> 1], prof[prof.length - 1]]);
  },

  tri(a, b, c, style) {
    Render.begin();
    Render.add(a[0], a[1], a[2]); Render.add(b[0], b[1], b[2]); Render.add(c[0], c[1], c[2]);
    Render.fill(style);
  },

  quadPts(a, b, c, d, style) {
    Render.begin();
    Render.add(a[0], a[1], a[2]); Render.add(b[0], b[1], b[2]);
    Render.add(c[0], c[1], c[2]); Render.add(d[0], d[1], d[2]);
    Render.fill(style);
  },

  vehicle(ctx, v, corr, sc) {
    if (v.isPlayer && sc.hidePlayer) return;   // 운전석 시점 — 카메라가 차 안에 있다
    const rd = this.road;
    const pose = v.pose || (v.rampT > 0 && typeof HwyFx !== 'undefined' ? HwyFx.rampPose(v, corr) : null);
    if (pose && pose.hide) return;
    const sRoad = corr.roadS(clamp(v.s, 0, corr.L));     // 분기점 연결로 위의 차는 s 가 노선 밖일 수 있다
    const g = rd.at(sRoad);
    const u = corr.dir > 0 ? (g.med + v.u) : -(g.med + v.u);
    /* 차도가 벌어지는 구간(쌍굴 이격)과 램프에서는 진행방향이 중심선과 어긋난다.
       차도 국소 좌표에서의 횡거 변화율 하나로 두 경우가 모두 정리된다:
       진행각 보정 = -atan(du_local/ds_local).  (양방향 모두 같은 식) */
    let gLocal = (corr.dir > 0 ? (g.medGrad || 0) : -(g.medGrad || 0));
    if (v.rampT > 0) {
      const dl = (corr.rampLat(v.rampT + 2) - corr.rampLat(v.rampT - 2)) / 4;
      gLocal += v.onRamp ? -dl : dl;      // 진입로는 t 가 줄고, 진출로는 t 가 는다
    }
    let hdg = g.hdg + (corr.dir > 0 ? 0 : Math.PI) + v.yawRel * corr.dir - Math.atan(gLocal);
    const nx = Math.sin(g.hdg), ny = -Math.cos(g.hdg);
    let bx = g.x + nx * u, by = g.y + ny * u, bz = g.z + rd.crossZ(g, u) + (v.dz || 0);
    if (pose) { bx = pose.x; by = pose.y; bz = pose.z; hdg = pose.hdg; }
    // ★ 노선 양 끝 · 연결로 끝에서는 옅어지며 드나든다 — 그대로 두면 달리던 차가 길 위에서 생기고 사라진다
    const al = (v.al == null ? 1 : v.al) * (pose ? (pose.al == null ? 1 : pose.al) : v.isPlayer || v.rampT > 0 ? 1 : clamp(Math.min(v.s, corr.L - 5 - v.s) / 60, 0, 1));
    const dist = Render.depth(bx, by, bz);
    if (dist < (Render.gl ? -v.len : 0.08) || dist > Render.drawDist + 60) return;
    const tn = !(v.rampT > 0) && this.G && rd.struct[rd.idxOf(sRoad)] === 2 ? HwyTunnel.structAt(rd, sRoad) : null;
    Render.dimK = tn ? Math.min(1, HwyTunnel.lux(tn, corr.dir > 0 ? 0 : 1, sRoad, this.pal.amb) * 1.12) : 0;

    if (Render.gl) { const dim = Render.dimK; Render.dimK = 0; return this.vehicleGL(ctx, v, corr, sc, { pose, sRoad, u, gLocal, al, bx, by, bz, hdg, dim, dist: Math.max(0.5, Math.hypot(bx - Render.cx, by - Render.cy, bz - Render.cz)) }); }
    // 아래는 WebGL 이 없을 때 — 면을 하나씩 칠한다
    const p = v.p;
    const ch = Math.cos(hdg), sh = Math.sin(hdg);
    // 차체 중심은 앞범퍼에서 뒤로 len/2
    const cxx = bx - ch * p.len * 0.5, cyy = by - sh * p.len * 0.5;

    // 그림자
    if (dist < 260) {
      const hl = p.len * 0.47, hw = p.wid * 0.45;
      ctx.globalAlpha = 0.42;
      Render.layer = 3;
      Render.begin();
      for (const [ix, iy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        Render.add(cxx + ch * hl * ix - sh * hw * iy, cyy + sh * hl * ix + ch * hw * iy, bz + 0.015);
      }
      Render.fill('#000000');
      Render.layer = 0;
      ctx.globalAlpha = 1;
    }

    const near = dist < 190;
    const wheelCol = '#141619';
    /* ★ 바퀴는 차체보다 '먼저' 그린다. 나중에 그리면 뒤·위에서 볼 때 앞바퀴가 차체를
       뚫고 뒷유리 자리에 검은 판으로 떠 보였다. 먼저 그리면 차체가 윗부분을 가리고
       문턱 아래만 남아 바퀴집처럼 보인다(옆면은 바닥 0.4 m 에서 시작한다). */
    /* 앞바퀴는 조향각만큼 돌려 그린다. 바퀴가 안 돌면 조향이 숫자만 바뀌는 느낌이 난다.
       pairs 의 첫 항목을 앞축으로 본다. */
    const steerAng = v.isPlayer ? -(v.steer || 0) * 0.42 : clamp((v.yawRel || 0) * 1.8, -0.35, 0.35);
    const putWheels = (ox, halfW, r, pairs) => {
      if (!near) return;
      // 먼 바퀴부터 — 카메라에서 먼 축, 먼 쪽 바퀴를 먼저 칠한다
      const camF = ch * (Render.cx - ox.x) + sh * (Render.cy - ox.y);
      const order = pairs.map((_, i) => i).sort((i, j) => camF > 0 ? pairs[i] - pairs[j] : pairs[j] - pairs[i]);
      const sides = -sh * (Render.cx - ox.x) + ch * (Render.cy - ox.y) > 0 ? [-1, 1] : [1, -1];
      for (const pi of order) {
        const px = pairs[pi];
        const wh = hdg + (pi === 0 ? steerAng : 0);
        for (const side of sides) {
          const wx = ox.x + ch * px - sh * halfW * side, wy = ox.y + sh * px + ch * halfW * side;
          this.box(ctx, wx, wy, bz, hdg, r * 2.05, 0.24, r * 2, 0, wheelCol, 1, dist, false, wh);
        }
      }
    };

    if (v.cls === 'truck') {
      // 트랙터 + 트레일러 — 캡오버 형태
      const cabL = 5.8, gap = 1.0, trlL = p.len - cabL - gap;
      const c1 = { x: bx - ch * (cabL * 0.5), y: by - sh * (cabL * 0.5) };
      const c2 = { x: bx - ch * (cabL + gap + trlL * 0.5), y: by - sh * (cabL + gap + trlL * 0.5) };
      const boxCol = mixHex(v.color, '#eef1f4', 0.45);
      const drawTrailer = () => {
        this.box(ctx, c2.x, c2.y, bz, hdg, trlL, p.wid, 3.05, 1.12, boxCol, 1, dist);
        if (near) this.box(ctx, c2.x, c2.y, bz, hdg, trlL * 0.98, p.wid * 0.92, 0.55, 0.55, shade(boxCol, 0.55), 1, dist);
      };
      const cabProf = p._cab || (p._cab = [
        [-cabL / 2, p.wid * 0.44, 0.95, 2.60],
        [cabL * 0.28, p.wid * 0.50, 0.90, 3.30],
        [cabL * 0.44, p.wid * 0.50, 0.88, 3.18],
        [cabL * 0.50, p.wid * 0.43, 0.92, 2.60],
      ]);
      const drawCab = () => this.hull(ctx, c1.x, c1.y, bz, hdg, this.lodProf(cabProf, dist), v.color, dist, near ? { h: 1.00, min: 1.4, top: 2.9 } : null);
      // 먼 쪽부터 그린다 — 순서를 뒤집으면 뒤에 있어야 할 캡이 적재함을 덮어 버린다
      const camAheadT = ch * (Render.cx - bx) + sh * (Render.cy - by) > 0;
      putWheels(c2, p.wid * 0.47, 0.53, [-trlL * 0.34, -trlL * 0.34 + 1.4]);
      putWheels(c1, p.wid * 0.47, 0.53, [cabL * 0.31, -cabL * 0.26]);
      if (camAheadT) { drawTrailer(); drawCab(); } else { drawCab(); drawTrailer(); }
    } else if (v.cls === 'bus') {
      putWheels({ x: cxx, y: cyy }, p.wid * 0.47, 0.53, [p.len * 0.34, -p.len * 0.29]);
      this.hull(ctx, cxx, cyy, bz, hdg, this.lodProf(this.profileOf('bus', p), dist), v.color, dist, near ? { h: 1.30, min: 1.6, top: 3.0 } : null);
    } else {
      putWheels({ x: cxx, y: cyy }, p.wid * 0.415, 0.33, [p.len * 0.31, -p.len * 0.30]);
      this.hull(ctx, cxx, cyy, bz, hdg, this.lodProf(this.profileOf('car', p), dist), v.color, dist, near ? { h: 0.34, min: 0.55, top: 1.18 } : null);
    }

    if (dist < 340) this.lights(ctx, v, corr, bx, by, bz, hdg, dist, sc);
    Render.dimK = 0;
  },

  /** 겉모양 — 차마다 정해진다. 화물차는 트랙터 뒤에 끄는 트레일러의 갈래 */
  look(v) {
    if (v._look) return v._look;
    const h = (k) => ihash(v.id * 7 + k), a = h(1), b = h(2), pick = (L, f) => L[Math.min(L.length - 1, Math.floor(f * L.length))];
    if (v.cls === 'bus') return (v._look = { type: 'bus', col: v.color });
    if (v.cls === 'truck') { const t = a < 0.52 ? 'wing' : a < 0.86 ? 'cont' : 'tank'; return (v._look = { type: 'tractor', col: v.color, tr: t, trCol: t === 'wing' ? pick(['#e4e6e8', '#dfe3e6', '#cfd8e2', '#e6e2d6'], b) : t === 'cont' ? pick(['#a8402f', '#2f5a86', '#4b7350', '#b9752e', '#80868c', '#6f2f3a'], b) : pick(['#d3d7da', '#e4e6e8'], b) }); }
    if (v.isPlayer) return (v._look = { type: 'sedan', col: v.color });
    const t = a < 0.46 ? 'sedan' : a < 0.79 ? 'suv' : a < 0.86 ? 'mini' : a < 0.92 ? 'van' : a < 0.96 ? 'porter' : 'porterV';
    return (v._look = { type: t, col: t.startsWith('porter') ? pick(['#e3e5e7', '#e3e5e7', '#2f5688'], b) : v.color });
  },
  /** 본선 위 차의 기울기 — 앞 범퍼에서 [a, b] m 뒤 사이의 몸. 가운데 높이 · 앞이 들린 각 · 왼쪽이 들린 각.
      카메라(main.js)도 이 값을 그대로 써서 차와 똑같이 기운다 */
  tilt(v, corr, a, b) {
    const rd = corr.road, D = corr.dir, at = (d) => { const g = rd.at(corr.roadS(v.s - d)), u = D > 0 ? g.med + v.u : -(g.med + v.u); let z = v.dz || 0; if (v.rampT > 0) z = corr.rampDz(v.rampT + (v.onRamp ? d : -d)); return { g, u, z: g.z + rd.crossZ(g, u) + z }; };
    const f = at(a + (b - a) * 0.15), r = at(b - (b - a) * 0.15);
    return { z: (f.z + r.z) / 2, pitch: Math.atan2(f.z - r.z, (b - a) * 0.7), roll: -D * Math.atan(rd.crossK(f.g.e, f.u)) };
  },
  /** 차를 GPU 모형으로 — 노면의 종단경사 · 편경사만큼 차체째 기운다 (carmodel.js).
      앞 · 뒤 바퀴가 놓인 두 점의 높이차로 기울기를 정해, 고갯마루나 다리 어귀에서도 바퀴가 노면에 붙는다 */
  vehicleGL(ctx, v, corr, sc, e) {
    const rd = this.road, K = this.look(v), L = CarGL.LAMP, tun = e.dim > 0, night = sc.timeOfDay !== 'day' || tun, bk = Math.floor((sc.time + v.blinkPhase) * 1.6) & 1;
    // v.blink > 0 은 차로 번호가 커지는 쪽 = 진행방향 오른쪽
    let lamp = (night ? L.tail | L.head : 0) | (v.brake ? L.brake : 0) | (v.rev ? L.rev : 0); if (bk && v.hazard) lamp |= L.bl | L.br; else if (bk && v.blink) lamp |= v.blink > 0 ? L.br : L.bl;
    const steer = v.isPlayer ? -(v.steer || 0) * 0.42 : clamp((v.yawRel || 0) * 1.8, -0.35, 0.35);
    // 앞에서 뒤로 [a, b] m 사이에 놓이는 몸 하나의 자리
    const place = (a, b, first) => {
      const pp = e.pose; if (pp) { const q = first || !pp.tr ? pp : pp.tr, h = q.hdg, l = (a + b) / 2 - (q === pp ? 0 : q.off), pt = q.pitch || 0; return { x: q.x - Math.cos(h) * l, y: q.y - Math.sin(h) * l, z: q.z - Math.tan(pt) * l, hdg: h, pitch: pt, roll: 0 }; }
      const t = this.tilt(v, corr, a, b), m = (a + b) / 2, h = first ? e.hdg : e.hdg + wrapPi(rd.at(corr.roadS(v.s - m)).hdg - rd.at(e.sRoad).hdg);
      const c = first ? { x: e.bx, y: e.by } : K.pin, l = first ? m : m - K.pd;
      return { x: c.x - Math.cos(h) * l, y: c.y - Math.sin(h) * l, z: t.z, hdg: h, pitch: t.pitch, roll: t.roll };
    };
    const put = (type, q, col, st) => { const S = type === K.tr ? K.w2 || (K.w2 = {}) : K; q.type = type; CarGL.add(type, q.x, q.y, q.z, q.hdg, q.pitch, q.roll, col, lamp, st, e.dim, 0, e.dist, 1, e.al, e.dist < 140 ? CarGL.spin(S, type, q.x, q.y, q.hdg, v.v || 0) : 0); return q; };
    let F, R;
    if (v.cls === 'truck') {
      F = put('tractor', place(0, 6, true), K.col, steer); const ch = Math.cos(F.hdg), sh = Math.sin(F.hdg); K.pd = 4.7; K.pin = { x: F.x - ch * 1.7, y: F.y - sh * 1.7 };
      R = put(K.tr, place(2.95, 16.65, false), K.trCol, 0);
    } else F = R = put(K.type, place(0, v.p.len, true), K.col, steer);
    if (e.dist < 900 && e.al > 0.5) this.lampsGL(v, F, R, e.dist, sc, lamp, night, tun);
  },
  /** 등 번짐 — 켜진 등은 셰이더가 칠하고, 여기서는 빛 번짐과 멀리서도 보이는 점만 얹는다 */
  lampsGL(v, F, R, dist, sc, lamp, night, tun) {
    const L = CarGL.LAMP, px = Render.H / 720, size = clamp(70 / dist, 0.8, 9) * px, A = CAR_LAMPS[F.type], B = CAR_LAMPS[R.type];
    const pt = (q, x, y, z) => { const c = Math.cos(q.hdg), s = Math.sin(q.hdg), t = Math.sin(q.pitch); return [q.x + c * x - s * y - c * t * z, q.y + s * x + c * y - s * t * z, q.z + t * x + Math.sin(q.roll) * y + z]; };
    const facing = Math.cos(F.hdg) * (Render.cx - F.x) + Math.sin(F.hdg) * (Render.cy - F.y), k = sc.timeOfDay === 'night' && !tun ? 1 : 0.5, sd = [-1, 1];
    Render.layer = 1;
    if (facing < 0) for (const e of sd) {
      const q = pt(R, B[3] - 0.06, B[4] * e, B[5]);
      if (dist > 90 && (night || v.brake)) Render.mark(...q, size * 1.1, size * 0.64, v.brake ? '#ff2a1e' : '#d1241c');
      if (v.brake) { if (dist < 180) Render.glow(...q, Math.max(size, 3 * px) * 2.8, '#ff4a30', '#ff4a3055', 0.62); } else if (this.G && night && dist < 700) Render.glow(...q, Math.max(size * 1.9, 1.6 * px), '#ff3a26', '#ff3a2655', 0.42 * k);
    }
    if (lamp & (L.bl | L.br)) for (const e of sd) if (lamp & (e > 0 ? L.bl : L.br)) {
      const fr = facing > 0, q = fr ? pt(F, A[0] + 0.06, A[1] * e * 1.05, A[2]) : pt(R, B[3] - 0.06, B[4] * e, B[5]), hz = v.hazard;
      if (dist > 110 || hz) Render.mark(...q, Math.max(size, hz ? 2.4 * px : 0) * 0.95, Math.max(size, hz ? 2.4 * px : 0) * 0.6, '#ffb020');
      // 번짐 — 가까이에서만. 비상등은 멀리서도 알아보게
      const g = hz ? 1 : clamp(1 - (dist - 40) / 120, 0, 1); if (g > 0.02) Render.glow(...q, hz ? Math.max(size, 4 * px) * (night ? 4.5 : 3.2) : size * 2.2, '#ffc040', '#ffa82566', (hz ? 0.8 : 0.7) * g);
    }
    if (night) {
      if (this.G) { const P = (x, y) => pt(F, x, y, 0.12), x0 = A[0] + 0.5; Render.pool(P(x0, 2.6), P(x0, -2.6), P(x0 + 34, -5.2), P(x0 + 34, 5.2), '#ffe9b8', 0.40 * k); }      // 노면에 떨어진 전조등 빛 — 차와 같은 기울기로
      if (facing > 0) for (const e of sd) Render.glow(...pt(F, A[0] + 0.05, A[1] * e, A[2]), clamp(200 / dist, 1.5, 26) * px, '#fffbe8', '#ffeeb055', 1);
    }
    Render.layer = 0;
  },
  /** 차에 비치는 빛 — 하늘 · 땅 색과 해. 밤에도 옛 밝기 셈(amb)을 따른다 */
  carEnv(sc) {
    const a = this.pal.amb, b = (1 - a) * (sc.timeOfDay === 'night' && !sc.inTunnel ? 0.32 : 0.42), E = this.G ? HwyTerra.E : null, h = (c) => hexRgb(c).map((v) => v / 255), rain = sc.weather === 'rain', S = this.L;
    return { S, fog: [...h(this.pal.haze), Render.drawDist * 0.95], top: E ? E.top : h(this.pal.top), bot: E ? E.bot : h(this.pal.bot), gnd: [0.23, 0.235, 0.22].map((v) => v * (a * 0.9 + 0.1)), k: [0.60 * a + b, 0.24 * a, (rain ? 0.12 : 0.42) * a, rain || sc.inTunnel || sc.timeOfDay === 'night' ? 0 : 0.55 * a] };
  },

  /** 직육면체 — 뒷면을 제거하고 깊이순으로 칠한다. 바퀴·적재함처럼 각진 부분에 쓴다 */
  box(ctx, cx, cy, cz, hdg, len, wid, hei, zBase, color, alpha, dist, skipTop, ownHdg) {
    if (ownHdg != null) hdg = ownHdg;
    const ch = Math.cos(hdg), sh = Math.sin(hdg);
    const hl = len / 2, hw = wid / 2;
    const c = [];
    for (let iz = 0; iz < 2; iz++) {
      const z = cz + zBase + (iz ? hei : 0);
      for (let ix = -1; ix <= 1; ix += 2) {
        for (let iy = -1; iy <= 1; iy += 2) {
          c.push([cx + ch * hl * ix - sh * hw * iy, cy + sh * hl * ix + ch * hw * iy, z]);
        }
      }
    }
    // 인덱스: 0(-x,-y) 1(-x,+y) 2(+x,-y) 3(+x,+y) 하단, +4 상단
    const faces = [
      { idx: [4, 5, 7, 6], n: [0, 0, 1], sh: 1.00 },              // 윗면
      { idx: [2, 3, 7, 6], n: [ch, sh, 0], sh: 0.86 },            // 앞면
      { idx: [0, 1, 5, 4], n: [-ch, -sh, 0], sh: 0.62 },          // 뒷면
      { idx: [0, 2, 6, 4], n: [sh, -ch, 0], sh: 0.74 },           // 우측면
      { idx: [1, 3, 7, 5], n: [-sh, ch, 0], sh: 0.74 },           // 좌측면
      { idx: [0, 1, 3, 2], n: [0, 0, -1], sh: 0.30 },             // 바닥면
    ];
    const amb = this.pal.amb;
    ctx.globalAlpha = alpha;
    const vis = [];
    for (const f of faces) {
      if (skipTop && f.n[2] === 1) continue;
      const q = c[f.idx[0]];
      const dx = q[0] - Render.cx, dy = q[1] - Render.cy, dz = q[2] - Render.cz;
      if (!Render.rec && dx * f.n[0] + dy * f.n[1] + dz * f.n[2] > 0) continue;   // 뒷면
      const cen = f.idx.reduce((t, i) => t + Render.depth(c[i][0], c[i][1], c[i][2]), 0) / 4;
      vis.push({ f, cen });
    }
    vis.sort((p, q) => q.cen - p.cen);
    for (const { f } of vis) {
      const fl = f.n[2] < 0 ? 0.30 : this.lit(f.n[0], f.n[1], f.n[2]) * (f.n[2] > 0 ? 1 : 0.92);
      const col = this.haze(shade(color, fl * amb + (1 - amb) * 0.42), dist);
      Render.begin();
      for (const i of f.idx) Render.add(c[i][0], c[i][1], c[i][2]);
      Render.fill(col);
    }
    ctx.globalAlpha = 1;
    return c;
  },

  /** 전조등·제동등 */
  lights(ctx, v, corr, bx, by, bz, hdg, dist, sc) {
    const p = v.p, ch = Math.cos(hdg), sh = Math.sin(hdg), tun = Render.dimK > 0; Render.dimK = 0;
    const night = sc.timeOfDay !== 'day' || tun;      // 굴 안에서는 낮에도 등을 켠다
    // 카메라가 차의 앞쪽에 있으면 전조등이, 뒤쪽에 있으면 미등이 보인다
    const facing = ch * (Render.cx - bx) + sh * (Render.cy - by);
    const rearX = bx - ch * p.len, rearY = by - sh * p.len;
    const hw = p.wid * (v.cls === 'car' ? 0.34 : 0.40), zT = v.cls === 'car' ? 0.78 : 1.15;      // 승용차 뒤는 좁아진다 — 0.40 이면 등이 차체 밖으로 삐져나왔다
    const tail = v.brake ? '#ff2a1e' : (night ? '#d1241c' : '#8e1a15');
    const px = Render.H / 720;                         // 화면 해상도와 무관한 크기
    const size = clamp(70 / dist, 0.8, 9) * px;
    Render.layer = 1;
    for (const side of (facing < 0 ? [-1, 1] : [])) {
      const lx = rearX - sh * hw * side, ly = rearY + ch * hw * side;
      if (dist < 90) {
        // 가까이에서는 실제 면적을 가진 등화로 그린다 — 점으로 찍으면 제동이 안 읽힌다
        const hwl = 0.17, hh = 0.072;
        const nx = -sh, ny = ch;
        const P = (dy, dz) => [lx + nx * dy - ch * 0.02, ly + ny * dy - sh * 0.02, bz + zT + dz];
        this.quadPts(P(-hwl, -hh), P(hwl, -hh), P(hwl, hh), P(-hwl, hh), tail);
      } else {
        Render.mark(lx - ch * 0.03, ly - sh * 0.03, bz + zT, size * 1.1, size * 0.64, tail);
      }
      if (v.brake && dist < 180) Render.glow(lx - ch * 0.05, ly - sh * 0.05, bz + zT, Math.max(size, 3 * px) * 2.8, '#ff4a30', '#ff4a3055', 0.66);
    }
    /* 방향지시등. v.blink > 0 은 차로 번호가 커지는 쪽 = 중앙분리대에서 멀어지는 쪽 = 진행방향 오른쪽.
       hdg 에 이미 차도 방향이 들어 있으므로 차의 좌우는 hdg 만으로 정해진다. (-sh, ch) 가 차의 왼쪽이다.
       ★ 예전에는 여기에 차도 방향(corr.dir)을 한 번 더 곱해 내 진행방향 차들의 깜빡이가 좌우 반대로 켜졌다. */
    // 비상등 — 사고차 · 고장차. 네 귀퉁이가 함께 깜빡이고 멀리서도 알아보게 번진다
    if (v.hazard && (Math.floor((sc.time + v.blinkPhase) * 1.6) & 1)) {
      const front = facing > 0, ex = front ? bx : rearX, ey = front ? by : rearY, zB = bz + zT + (front ? -0.08 : 0.14);
      for (const side of [-1, 1]) {
        const lx = ex - sh * p.wid * 0.4 * side, ly = ey + ch * p.wid * 0.4 * side;
        Render.mark(lx, ly, zB, Math.max(size, 2.4 * px) * 1.3, Math.max(size, 2.4 * px) * 0.9, '#ffb020');
        Render.glow(lx, ly, zB, Math.max(size, 4 * px) * (night ? 4.5 : 3.2), '#ffb020', '#ffb02055', 0.8);
      }
    } else if (v.blink && (Math.floor((sc.time + v.blinkPhase) * 1.6) & 1)) {
      const amber = '#ffb020';
      const ox = sh * v.blink, oy = -ch * v.blink;          // 깜빡이는 쪽으로 향하는 단위 벡터
      const front = facing > 0;                              // 앞에서 보면 앞쪽 지시등, 뒤에서 보면 뒤쪽
      const ex = front ? bx : rearX, ey = front ? by : rearY, along = front ? 0.04 : -0.04;
      const zB = front ? bz + zT * 0.9 : bz + zT + 0.14;    // 뒤쪽은 미등 바로 위에 얹어 겹치지 않게
      const lat = p.wid * 0.40;
      const lx = ex + ox * lat + ch * along, ly = ey + oy * lat + sh * along;
      if (dist < 110) {
        const hwl = 0.14, hh = 0.06;          // 미등(0.34 × 0.14 m)보다 살짝 작게
        const P = (dy, dz) => [lx + ox * dy, ly + oy * dy, zB + dz];
        this.quadPts(P(-hwl, -hh), P(hwl, -hh), P(hwl, hh), P(-hwl, hh), amber);
      } else {
        // 멀리서는 미등과 같은 비율로 — 화면 최소 크기를 두면 먼 차들까지 크게 번쩍여 시선을 빼앗았다
        Render.mark(lx, ly, zB, size * 0.95, size * 0.55, amber);
      }
      // 번짐 — 가까이에서만. 40 m 부터 옅어져 160 m 너머에서는 없다
      const gA = clamp(1 - (dist - 40) / 120, 0, 1);
      if (gA > 0.02) Render.glow(lx, ly, zB, size * 2.2, '#ffc040', '#ffa82566', 0.7 * gA);
    }
    if (this.G && night) {
      const k = sc.timeOfDay === 'night' && !tun ? 1 : 0.5;
      if (facing < 0 && !v.brake && dist < 700) for (const side of [-1, 1]) Render.glow(rearX - sh * hw * side, rearY + ch * hw * side, bz + zT, Math.max(size * 1.9, 1.6 * px), '#ff3a26', '#ff3a2655', 0.42 * k);
      // 전조등이 노면에 떨어진 빛
      if (dist < 900) {
        const F = (l, w) => [bx + ch * l - sh * w, by + sh * l + ch * w, bz + 0.12];
        Render.pool(F(0.5, 2.6), F(0.5, -2.6), F(34, -5.2), F(34, 5.2), '#ffe9b8', 0.40 * k);
      }
    }
    // 전조등 — 우리를 향한 차만
    if (night && facing > 0) {
      for (const side of [-1, 1]) {
        const lx = bx - sh * hw * side + ch * 0.05, ly = by + ch * hw * side + sh * 0.05;
        Render.glow(lx, ly, bz + zT * 0.9, clamp(200 / dist, 1.5, 26) * px, '#fffbe8', '#ffeeb055', 1);
      }
    }
    Render.layer = 0;
  },

  /* ---------- 화면 위 효과 ---------- */
  overlay(ctx, W, H, sc) {
    if (sc.weather === 'rain' && !sc.inTunnel) {   // 굴 안에는 비가 들이치지 않는다
      const rng = new RNG(Math.floor(sc.time * 30));
      ctx.strokeStyle = '#cfe3f288'; ctx.lineWidth = 1.1;
      ctx.beginPath();
      for (let i = 0; i < 70; i++) {
        const x = rng.next() * W, y = rng.next() * H, l = 12 + rng.next() * 26;
        ctx.moveTo(x, y); ctx.lineTo(x + 3, y + l);
      }
      ctx.stroke();
    }
    if (sc.inTunnel) {                       // 바깥 낮보다 조금 어둡다 (LED 등이라 많이 어둡지는 않다)
      ctx.fillStyle = 'rgba(4,6,10,0.10)'; ctx.fillRect(0, 0, W, H);
    }
    // 비네트
    const vg = ctx.createRadialGradient(W / 2, H * 0.52, H * 0.45, W / 2, H * 0.52, H * 1.05);
    vg.addColorStop(0, '#00000000'); vg.addColorStop(1, '#00000033');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);
  },

  haze(c, d) { return Render.haze(c, d); },
};
