/* =============================================================================
   tunart.js — 터널 2 km 마다 졸음을 깨우는 구간의 그림과 빛 (놓는 자리는 tunnel.js look · 그리는 곳은 show)

   그림(PICS)은 아치에 붙이는 512 × 1024 한 장이다. 가로는 아치를 가로지르고(양 끝이 벽, 가운데가 꼭대기),
   세로는 길 64 m 를 따른다 — 위쪽이 차에 가까운 쪽이라 달려오는 차에서 바로 서 보인다.
   ★ 길 쪽이 두 배쯤 성기고 멀리서 납작하게 보이므로 모양은 세로로 길게 그린다(put 의 1.8).
   빛(LIGHTS)은 벽 전체를 물들이는 조명이다.
   ========================================================================== */
const TunArt = {
  PICS: ['sky', 'stars', 'dusk', 'blossom', 'autumn', 'sea', 'aurora', 'snow', 'balloon', 'crane', 'fireworks', 'space', 'lantern', 'bamboo'],
  LIGHTS: ['rainbow', 'ocean', 'sunset', 'emerald'],
  /** 둘레의 벽 · 바닥에 번지는 빛깔 (가장 센 성분이 1) */
  GLOW: { sky: '#d8ecff', stars: '#c4d6ff', dusk: '#ffd3bd', blossom: '#ffdde8', autumn: '#ffd9b0', sea: '#b4ecff', aurora: '#b8ffe0', snow: '#e2f0ff', balloon: '#dcefff', crane: '#ffe6cc', fireworks: '#ddd0ff', space: '#d2c8ff', lantern: '#ffcfae', bamboo: '#e2ffc4', rainbow: '#ffffff', ocean: '#a8e8ff', sunset: '#ffc4b0', emerald: '#d2ffb8' },
  glow(k) { const c = this.GLOW[k]; return [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255); },
  isLight(k) { return this.LIGHTS.includes(k); },
  /** 섞은 차례를 하나씩 꺼내는 주머니 — 다 나오기 전에는 겹치지 않고, 새로 섞은 첫 장이 바로 앞과 같지도 않다.
      교통에 영향이 없는 꾸밈이라 씨앗을 쓰지 않는다. 같은 노선도 열 때마다 다르게 보인다 */
  bag() {
    let L = [], last = null;
    return () => {
      if (!L.length) { L = this.PICS.concat(this.LIGHTS); for (let i = L.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [L[i], L[j]] = [L[j], L[i]]; } if (L[L.length - 1] === last) L.unshift(L.pop()); }
      return last = L.pop();
    };
  },

  /** 조명 색 [색, 세기]. x: 길을 따라 0 ~ 1, u: 아치를 가로질러 0 ~ 1 */
  tint(kind, x, u) {
    const S = (a) => 0.5 + 0.5 * Math.sin(a * TAU), end = Math.min(1, Math.min(x, 1 - x) * 7), h = 1 - Math.abs(u - 0.5) * 2;
    if (kind === 'ocean') return [mixHex(mixHex('#0a3fae', '#12b7d8', S(x * 3 + u * 0.9)), '#d8fbff', 0.55 * S(x * 5 - u * 1.7) ** 6), end * (0.95 - 0.2 * h)];
    if (kind === 'sunset') { const C = ['#5b2a9d', '#d6327f', '#ff6a3c', '#ffc23e', '#ff6a3c', '#d6327f', '#5b2a9d'], f = clamp(x, 0, 0.999) * 6, i = f | 0; return [mixHex(C[i], C[i + 1], f - i), end * (0.95 - 0.3 * h)]; }
    return [mixHex('#0b7f4a', '#c8f04a', S(x * 4 + Math.sin(u * 9) * 0.22) ** 2), end * (0.92 - 0.25 * h)];      // emerald — 숲 사이로 드는 볕
  },

  pic(kind) {
    const W = 512, H = 1024, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d');
    let n = 1 + this.PICS.indexOf(kind) * 5000; const R = () => ihash(n++ * 97 + 13), A = (a, b) => a + (b - a) * R(), pick = (L) => L[Math.floor(R() * L.length) % L.length];
    const disc = (x, y, r, c) => { g.fillStyle = c; g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); };
    const oval = (x, y, a, b, t, c) => { g.fillStyle = c; g.beginPath(); g.ellipse(x, y, a, b, t, 0, TAU); g.fill(); };
    const blob = (x, y, r, c, a) => { const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, c + a); q.addColorStop(0.6, c + a); q.addColorStop(1, c + '00'); disc(x, y, r, q); };
    const halo = (x, y, r, c, a) => { const q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, c + a); q.addColorStop(1, c + '00'); disc(x, y, r, q); };
    const put = (x, y, s, f, t) => { g.save(); g.translate(x, y); g.scale(s, s * 1.8); if (t) g.rotate(t); f(); g.restore(); };
    const path = (P, c, w) => { g.beginPath(); P.forEach((p, i) => p.length === 2 ? (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])) : g.bezierCurveTo(...p)); if (w) { g.strokeStyle = c; g.lineWidth = w; g.stroke(); } else { g.fillStyle = c; g.fill(); } };
    /** 바탕 — 벽 쪽 · 중간 · 꼭대기 색 */
    const base = (a, b, c) => { const q = g.createLinearGradient(0, 0, W, 0); for (const [o, k] of [[0, a], [0.28, b], [0.5, c], [0.72, b], [1, a]]) q.addColorStop(o, k); g.fillStyle = q; g.fillRect(0, 0, W, H); };
    const clouds = (m, c, al) => { for (let i = 0; i < m; i++) { const x = A(120, 390), y = (i + 0.5) * H / m + A(-30, 30); for (let k = 0; k < 16; k++) blob(x + A(-30, 30), y + A(-60, 60), A(14, 40), c, al || '55'); } };
    const stars = (m, band) => { for (let i = 0; i < m; i++) { const y = R() * H, x = band && R() < 0.5 ? 256 + (R() + R() - 1) * 90 + 40 * Math.sin(y / 160) : R() * W; disc(x, y, 0.7 + R() ** 4 * 2.0, pick(['#ffffff', '#cfe2ff', '#ffeec2'])); } };
    /** 양쪽 벽에서 뻗어 드는 잎 */
    const leaves = (C, m, reach, big) => { for (const e of [0, 1]) for (let i = 0; i < m; i++) {
      const y = R() * H, r = reach * (0.62 + 0.38 * Math.sin(y / 70 + e * 2) + 0.22 * Math.sin(y / 23)), x = R() ** 0.7 * r, v = R();
      oval(e ? W - x : x, y, A(6, 15) * (big || 1), A(4, 11) * (big || 1), R() * 3, C[Math.floor(v * C.length * (0.55 + 0.45 * Math.min(1, x / 120))) % C.length]);
    } };
    /** 가지 — 벽에서 가운데로 휘어 나온다 */
    const branch = (e, y, len, w, c, tip) => { const X = (x) => e ? W - x : x; let x = -4, v = y, t = A(-0.35, 0.35); const step = len / 9; for (let i = 0; i < 9; i++) { const nx = x + step * Math.cos(t), ny = v + step * Math.sin(t) * 1.6; path([[X(x), v], [X(nx), ny]], c, w * (1 - i / 10)); x = nx; v = ny; t += A(-0.35, 0.35); if (i > 2) tip(X(x), v, i / 9); if (i === 4 || i === 6) { const ux = x + A(20, 44), uy = v + A(-70, 70); path([[X(x), v], [X(ux), uy]], c, w * 0.4); tip(X(ux), uy, 0.9); } } };

    const D = {
      sky() { base('#b9dcef', '#6db3e3', '#4a9ad8'); clouds(9, '#ffffff'); leaves(['#2f6b34', '#3f8440', '#5a9d4a', '#86bd5c'], 420, 100); },
      stars() { base('#a2c4f6', '#6f9cea', '#5684dc'); for (let i = 0; i < 26; i++) { const y = i * 42; halo(256 + 40 * Math.sin(y / 160) + A(-30, 30), y, A(70, 120), pick(['#cfe0ff', '#e6d2ff', '#a9d8ff']), '66'); } stars(620, true); leaves(['#1f5a5a', '#2a7068', '#3a8874', '#52a083'], 420, 100); },
      dusk() { base('#f2a65a', '#d9738a', '#6f5a9e'); clouds(9, '#ffd9b0'); leaves(['#3a2f3e', '#4a3a40', '#5e4640', '#7a5a48'], 420, 100); },
      // 벚꽃 가지와 흩날리는 꽃잎
      blossom() {
        base('#d6ecf7', '#9fd0ee', '#77b9e6'); clouds(5, '#ffffff', '3c');
        const P = ['#ffffff', '#ffe3ec', '#ffc7d9', '#fbaac6', '#f58fb3'], tip = (x, y) => { for (let k = 0; k < 26; k++) { const a = R() * TAU, r = Math.sqrt(R()) * 34; oval(x + Math.cos(a) * r, y + Math.sin(a) * r * 1.7, A(4, 8), A(6, 12), a, pick(P)); } };
        for (const e of [0, 1]) for (let i = 0; i < 7; i++) branch(e, 60 + i * 150 + A(-40, 40), A(120, 190), 9, '#5b4038', tip);
        for (let i = 0; i < 170; i++) oval(R() * W, R() * H, A(2, 4), A(4, 8), R() * 3, pick(P));
      },
      // 단풍 · 은행잎
      autumn() {
        base('#a9d3ee', '#4f9bd6', '#2b78c2');
        const C = ['#8f1f17', '#c5341d', '#e2571e', '#f08a24', '#f6b92f'], star5 = (x, y, s, c, t) => put(x, y, s, () => { const L = []; for (let k = 0; k < 14; k++) { const a = k / 14 * TAU, r = k % 2 ? 0.42 : (k === 0 ? 1.0 : 0.95 - 0.16 * Math.abs(Math.cos(a / 2))); L.push([Math.sin(a) * r, -Math.cos(a) * r]); } path(L, c); }, t);
        const tip = (x, y, f) => { for (let k = 0; k < 15; k++) { const a = R() * TAU, r = Math.sqrt(R()) * 36; star5(x + Math.cos(a) * r, y + Math.sin(a) * r * 1.7, A(8, 14), C[Math.min(4, Math.floor(R() * 3 + f * 2))], R() * TAU); } };
        for (const e of [0, 1]) for (let i = 0; i < 8; i++) branch(e, 50 + i * 130 + A(-35, 35), A(110, 180), 9, '#43302a', tip);
        for (let i = 0; i < 46; i++) star5(A(110, 400), R() * H, A(7, 12), pick(C), R() * TAU);
      },
      // 바닷속 — 물결 빛, 물고기 떼, 거북과 고래
      sea() {
        base('#1a78b8', '#22a3d8', '#8fe6f5');
        g.globalAlpha = 0.16; for (let i = 0; i < 13; i++) { const y = i * 84 + A(-20, 20); path([[256 + A(-60, 60), y], [A(-40, 90), y + A(60, 180)], [A(-40, 90), y + A(190, 260)]], '#dffaff'); path([[256 + A(-60, 60), y], [A(420, 550), y + A(60, 180)], [A(420, 550), y + A(190, 260)]], '#dffaff'); } g.globalAlpha = 1;
        const fish = (x, y, s, c, t) => put(x, y, s, () => { oval(0, 0, 0.42, 1, 0, c); path([[0, 0.8], [-0.45, 1.5], [0.45, 1.5]], c); oval(-0.12, -0.55, 0.07, 0.07, 0, '#0b2a3f'); }, t);
        for (const [cx, cy, c] of [[150, 200, '#ffd24a'], [350, 520, '#ff8f5a'], [160, 860, '#e8f7ff']]) for (let i = 0; i < 24; i++) fish(cx + (R() + R() - 1) * 80, cy + (R() + R() - 1) * 120, A(7, 11), c, A(-0.25, 0.25));
        put(330, 215, 62, () => { path([[0, -1.25], [0.62, -1.0, 0.55, 0.35, 0.1, 1.0], [0.18, 1.2, 0.6, 1.25, 0.72, 1.42], [0.3, 1.42, 0.12, 1.36, 0, 1.24], [-0.12, 1.36, -0.3, 1.42, -0.72, 1.42], [-0.6, 1.25, -0.18, 1.2, -0.1, 1.0], [-0.55, 0.35, -0.62, -1.0, 0, -1.25]], '#17456f'); path([[0.4, -0.35], [0.8, -0.2, 0.98, 0.1, 1.02, 0.4], [0.75, 0.25, 0.5, 0.2, 0.36, 0.1]], '#113a60'); path([[-0.4, -0.35], [-0.8, -0.2, -0.98, 0.1, -1.02, 0.4], [-0.75, 0.25, -0.5, 0.2, -0.36, 0.1]], '#113a60'); g.globalAlpha = 0.35; path([[0, -1.15], [0.16, -0.6, 0.12, 0.3, 0, 0.9], [-0.12, 0.3, -0.16, -0.6, 0, -1.15]], '#5f9cc4'); g.globalAlpha = 1; }, 0.12);
        put(185, 610, 34, () => { for (const [x, y, t] of [[-0.8, -0.55, 0.7], [0.8, -0.55, -0.7], [-0.65, 0.62, -0.7], [0.65, 0.62, 0.7]]) oval(x, y, 0.2, 0.52, -t, '#7fae5a'); oval(0, -1.02, 0.24, 0.3, 0, '#8fbb66'); oval(0, 0, 0.74, 0.9, 0, '#4d6b34'); for (const [x, y] of [[0, -0.45], [0, 0.05], [0, 0.52], [-0.4, -0.2], [0.4, -0.2], [-0.4, 0.3], [0.4, 0.3]]) oval(x, y, 0.17, 0.2, 0, '#7f9a4c'); }, -0.2);
        for (let i = 0; i < 90; i++) { g.strokeStyle = '#d9f6ff99'; g.lineWidth = 1.4; g.beginPath(); g.ellipse(R() * W, R() * H, A(2, 6), A(4, 11), 0, 0, TAU); g.stroke(); }
        leaves(['#0d4f55', '#14706a', '#c4506a', '#e08a4a', '#1f8f7a'], 300, 62);
      },
      // 오로라
      aurora() {
        base('#6cbcd4', '#4c9ad0', '#4080c6'); stars(260);
        g.globalCompositeOperation = 'lighter';
        for (const [c, x0, a, w, p] of [['#2bff9a', 190, 60, 110, 0], ['#36e0d0', 320, 70, 90, 2], ['#a45bff', 262, 95, 130, 4]]) for (let y = 0; y < H; y += 4) {
          const x = x0 + a * Math.sin(y / 150 + p) + 24 * Math.sin(y / 47 + p * 2), k = 0.30 + 0.28 * Math.sin(y / 31 + p) * Math.sin(y / 83), q = g.createLinearGradient(x - w * 0.25, 0, x + w, 0), h = (v) => Math.round(clamp(v, 0, 1) * 255).toString(16).padStart(2, '0');
          q.addColorStop(0, c + '00'); q.addColorStop(0.22, c + h(k + 0.18)); q.addColorStop(1, c + '00'); g.fillStyle = q; g.fillRect(x - w * 0.25, y, w * 1.25, 4);
        }
        g.globalCompositeOperation = 'source-over';
        for (const e of [0, 1]) for (let y = -20; y < H; y += 15) { const l = 40 + 24 * Math.sin(y / 60 + e) + R() * 22, X = (x) => e ? W - x : x; path([[X(-2), y], [X(l), y + 14], [X(-2), y + 28]], '#1c5a68'); }      // 전나무
      },
      // 눈꽃
      snow() {
        base('#dbe9f4', '#8fb7d8', '#4f86ba');
        const flake = (x, y, s, t) => put(x, y, s, () => { g.lineCap = 'round'; for (let k = 0; k < 6; k++) { g.save(); g.rotate(k * TAU / 6); path([[0, 0], [0, -1]], '#ffffff', 0.09); for (const [v, l] of [[0.38, 0.22], [0.62, 0.3], [0.84, 0.16]]) { path([[0, -v], [l, -v - l * 0.8]], '#ffffff', 0.075); path([[0, -v], [-l, -v - l * 0.8]], '#ffffff', 0.075); } g.restore(); } disc(0, 0, 0.13, '#ffffff'); }, t);
        for (let i = 0; i < 360; i++) { g.globalAlpha = A(0.4, 1); oval(R() * W, R() * H, A(1.2, 3.6), A(2, 6.5), 0, '#ffffff'); } g.globalAlpha = 1;
        for (let i = 0; i < 17; i++) flake(110 + ((i * 137) % 300) + A(-10, 10), (i + 0.5) * H / 17, A(20, 40), R());
        for (const e of [0, 1]) for (let i = 0; i < 90; i++) { const y = R() * H; oval(e ? W - R() * 34 : R() * 34, y, A(12, 26), A(18, 40), 0, pick(['#ffffff', '#eef5fb', '#dde9f3'])); }
      },
      // 열기구
      balloon() {
        base('#d2e9f6', '#86c2ea', '#5aa8e0'); clouds(6, '#ffffff', '4c');
        const C = [['#e8432e', '#ffd23d'], ['#2d6cdf', '#ffffff'], ['#f08a1d', '#8a2f9e'], ['#1f9e6b', '#ffe07a'], ['#d9367c', '#ffd9e6'], ['#5b3fc4', '#ff9f43']];
        [[170, 130, 46], [345, 260, 58], [150, 440, 54], [320, 590, 42], [190, 740, 60], [360, 880, 48]].forEach(([x, y, s], i) => put(x, y, s, () => {
          const env = () => { g.beginPath(); g.moveTo(0, -1); g.bezierCurveTo(0.95, -1, 1.05, 0, 0.24, 0.86); g.lineTo(-0.24, 0.86); g.bezierCurveTo(-1.05, 0, -0.95, -1, 0, -1); };
          g.save(); env(); g.clip(); const [a, b] = C[i]; for (let k = 0; k < 4; k++) { const w = [1.0, 0.72, 0.42, 0.14][k]; oval(0, -0.1, w, 1.3, 0, k % 2 ? b : a); }
          const q = g.createLinearGradient(-1, 0, 1, 0); q.addColorStop(0, '#ffffff33'); q.addColorStop(0.5, '#00000000'); q.addColorStop(1, '#00000044'); g.fillStyle = q; g.fillRect(-1.2, -1.2, 2.4, 2.4); g.restore();
          for (const v of [-0.2, 0.2]) path([[v, 0.86], [v * 0.7, 1.12]], '#5c4633', 0.03); g.fillStyle = '#7a5532'; g.fillRect(-0.17, 1.12, 0.34, 0.24); g.fillStyle = '#a77a48'; g.fillRect(-0.19, 1.1, 0.38, 0.06);
        }));
      },
      // 새벽하늘을 나는 두루미
      crane() {
        base('#f7d9b0', '#eeb7a0', '#9fb3d6'); halo(256, 130, 150, '#fff3cf', 'dd'); disc(256, 130, 0, '#fff'); oval(256, 130, 46, 74, 0, '#fff4d8'); clouds(7, '#fff1e2', '40');
        const bird = (x, y, s, t) => put(x, y, s, () => {
          for (const e of [-1, 1]) { path([[0, -0.1], [e * 0.4, -0.5, e * 0.95, -0.45, e * 1.5, -0.12], [e * 1.05, -0.12, e * 0.6, 0.12, 0, 0.3]], '#ffffff'); path([[e * 0.95, -0.38], [e * 1.2, -0.34, e * 1.4, -0.2, e * 1.5, -0.12], [e * 1.25, -0.12, e * 1.0, -0.04, e * 0.78, 0.04]], '#23262c'); }
          path([[0, 0.35], [-0.03, 0.95]], '#23262c', 0.05); path([[0.04, 0.35], [0.05, 0.95]], '#23262c', 0.05); oval(0, 0.12, 0.15, 0.42, 0, '#ffffff'); path([[0, -0.2], [0, -0.72]], '#23262c', 0.09); oval(0, -0.78, 0.075, 0.1, 0, '#ffffff'); oval(0, -0.84, 0.05, 0.05, 0, '#d8262c'); path([[-0.035, -0.86], [0, -1.12], [0.035, -0.86]], '#6d6a55');
        }, t);
        [[256, 330, 50], [160, 440, 44], [355, 450, 44], [250, 620, 40], [130, 720, 38], [380, 740, 40], [230, 880, 36]].forEach(([x, y, s]) => bird(x, y, s, A(-0.12, 0.12)));
        for (const e of [0, 1]) for (const [c, r, f] of [['#c08f98', 88, 90], ['#94707f', 58, 61], ['#6b5468', 32, 40]]) { const L = [[e ? W : 0, 0]]; for (let y = 0; y <= H; y += 12) { const x = r * (0.7 + 0.3 * Math.sin(y / f + e * 2 + r)) + 7 * Math.sin(y / 17); L.push([e ? W - x : x, y]); } L.push([e ? W : 0, H]); path(L, c); }      // 먼 산
      },
      // 불꽃놀이
      fireworks() {
        base('#b0a0f0', '#827cda', '#6468c8'); stars(120);
        const C = ['#ff5a4a', '#ffd34a', '#5affc0', '#5ab4ff', '#ff7ae0', '#ffffff'];
        [[180, 110, 92], [350, 250, 108], [170, 400, 104], [330, 560, 118], [190, 720, 96], [345, 860, 104]].forEach(([x, y, r], i) => {
          halo(x, y, r * 1.1, C[i], '40'); put(x, y, r, () => { g.lineCap = 'round'; for (const [m, l, w, c] of [[34, 1, 0.018, C[i]], [22, 0.62, 0.02, C[(i + 1) % 6]]]) for (let k = 0; k < m; k++) { const a = (k + A(-0.2, 0.2)) / m * TAU, e = l * A(0.86, 1.05), X = Math.cos(a) * e, Y = Math.sin(a) * e; const q = g.createLinearGradient(0, 0, X, Y); q.addColorStop(0, c + '00'); q.addColorStop(0.35, c + '88'); q.addColorStop(1, c); g.strokeStyle = q; g.lineWidth = w; g.beginPath(); g.moveTo(X * 0.15, Y * 0.15); g.quadraticCurveTo(X * 0.7, Y * 0.7 - 0.04, X, Y + 0.05); g.stroke(); disc(X, Y + 0.05, 0.028, '#fffbe6'); } disc(0, 0, 0.05, '#ffffff'); });
        });
        for (const e of [0, 1]) for (let y = 0; y < H;) { const h = A(18, 44), l = A(14, 52); g.fillStyle = '#2c2a6a'; g.fillRect(e ? W - l : 0, y, l, h); g.fillStyle = '#ffcf6e'; for (let a = 5; a < l - 4; a += 6) for (let b = 4; b < h - 5; b += 8) if (R() < 0.4) g.fillRect(e ? W - a - 2 : a, y + b, 2, 4); y += h; }      // 도시의 불빛
      },
      // 우주
      space() {
        base('#a592ee', '#7f7ae0', '#666cd4');
        for (let i = 0; i < 26; i++) halo(A(90, 420), R() * H, A(50, 130), pick(['#6a2fb5', '#2a4fd0', '#c23a8c', '#1f8fb0']), '30'); stars(420);
        const ball = (x, y, s, a, b, f) => put(x, y, s, () => { g.save(); g.beginPath(); g.arc(0, 0, 1, 0, TAU); g.clip(); g.fillStyle = a; g.fillRect(-1, -1, 2, 2); if (f) f(b); const q = g.createRadialGradient(-0.45, -0.45, 0.2, -0.2, -0.2, 1.35); q.addColorStop(0, '#ffffff30'); q.addColorStop(0.5, '#00000000'); q.addColorStop(1, '#000000cc'); g.fillStyle = q; g.fillRect(-1, -1, 2, 2); g.restore(); });
        const bands = (b) => { for (let k = 0; k < 7; k++) { g.fillStyle = b[k % b.length]; g.fillRect(-1, -0.9 + k * 0.27, 2, 0.13); } }, land = (b) => { for (let k = 0; k < 12; k++) oval(A(-0.9, 0.9), A(-0.9, 0.9), A(0.15, 0.4), A(0.1, 0.25), R() * 3, b[k % b.length]); };
        halo(180, 170, 84, '#6fc0ff', '66'); ball(180, 170, 48, '#1f6fc4', ['#3f9a52', '#5fb06a', '#ffffffcc'], land);
        ball(360, 330, 24, '#b9b6ae', ['#98958c', '#a7a49a'], land); ball(165, 500, 30, '#c4532f', ['#a03f22', '#d8764c'], land);
        g.save(); g.translate(330, 640); g.scale(1, 1.8); g.rotate(-0.35); const ring = (a, b) => { for (const [r, c, w] of [[104, '#e8d3a0', 9], [90, '#bfa06a', 7], [79, '#f2e4bf', 5]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.ellipse(0, 0, r, r * 0.26, 0, a, b); g.stroke(); } }; ring(Math.PI, TAU); g.restore(); ball(330, 640, 56, '#d9b36c', ['#c1954c', '#ecd09a', '#b98a48'], bands); g.save(); g.translate(330, 640); g.scale(1, 1.8); g.rotate(-0.35); ring(0, Math.PI); g.restore();
        ball(175, 870, 44, '#d29a72', ['#a8684a', '#f0cfae', '#b97a58'], bands);
        put(375, 830, 30, () => { path([[0, -1.3], [0.42, -0.8, 0.42, 0.2, 0.3, 0.7], [-0.3, 0.7], [-0.42, 0.2, -0.42, -0.8, 0, -1.3]], '#f1f3f6'); path([[0, -1.3], [0.2, -1.05, 0.3, -0.85, 0.33, -0.7], [-0.33, -0.7], [-0.3, -0.85, -0.2, -1.05, 0, -1.3]], '#e2402f'); disc(0, -0.25, 0.17, '#2f7fd0'); path([[0.3, 0.2], [0.68, 0.85], [0.28, 0.7]], '#e2402f'); path([[-0.3, 0.2], [-0.68, 0.85], [-0.28, 0.7]], '#e2402f'); path([[-0.2, 0.72], [0, 1.6], [0.2, 0.72]], '#ffb52e'); }, 0.25);
      },
      // 연등
      lantern() {
        base('#f0a070', '#c06a94', '#7a56ac'); stars(110);
        const C = [['#ff4f3a', '#ffb25c'], ['#ffb32e', '#fff0a8'], ['#ff6fa3', '#ffd7e4'], ['#3fbf7a', '#d6ffd0'], ['#3f8fe8', '#cfeaff'], ['#a766e8', '#efd8ff']];
        for (let r = 0; r < 9; r++) {
          const y0 = 34 + r * 113; path([[0, y0 - 40], [140, y0 - 8, 372, y0 - 8, W, y0 - 40]], '#0b0814', 2.2);
          for (let k = 0; k < 6; k++) { const x = 56 + k * 80, u = x / W, y = y0 - 40 + 24 * 4 * u * (1 - u) + 16, [a, b] = C[(k + r * 2) % 6]; halo(x, y + 26, 52, a, '66');
            put(x, y + 26, 21, () => { const q = g.createRadialGradient(0, 0.15, 0.1, 0, 0, 1); q.addColorStop(0, b); q.addColorStop(1, a); oval(0, 0, 1, 0.8, 0, q); g.globalAlpha = 0.35; for (const w of [0.35, 0.72]) { g.strokeStyle = '#5a1420'; g.lineWidth = 0.05; g.beginPath(); g.ellipse(0, 0, w, 0.8, 0, 0, TAU); g.stroke(); } g.globalAlpha = 1; g.fillStyle = '#2f6b3c'; g.fillRect(-0.34, -0.9, 0.68, 0.16); g.fillStyle = '#ffdf8a'; g.fillRect(-0.24, 0.76, 0.48, 0.12); for (const v of [-0.12, 0, 0.12]) path([[v, 0.88], [v, 1.35]], b, 0.05); }); }
        }
      },
      // 대숲 — 올려다본 하늘
      bamboo() {
        base('#7fae5c', '#cfe6a8', '#f4fbe0'); halo(256, 420, 210, '#ffffff', 'aa');
        for (const e of [0, 1]) for (let i = 0; i < 22; i++) { const X = (x) => e ? W - x : x, y = (i + 0.5) * H / 22 + A(-14, 14), l = A(95, 215), w = A(7, 14), dy = A(-26, 26), c = pick(['#3f7a35', '#4f9140', '#6aa84c', '#356b30']); path([[X(-4), y - w], [X(l), y + dy - 1.5], [X(l), y + dy + 1.5], [X(-4), y + w]], c); for (let k = 1; k < 6; k++) { const f = k / 6, x = l * f, h = w * (1 - f) + 2; path([[X(x), y + dy * f - h], [X(x), y + dy * f + h]], '#dcecb0', 2.4); }
          for (let k = 0; k < 15; k++) { const f = A(0.45, 1.1), x = l * f + A(-8, 14), v = y + dy * f + A(-34, 34); oval(X(x), v, A(9, 17), A(2.4, 4.2), A(-1.1, 1.1), pick(['#2f6b2c', '#4b8f3a', '#79b552', '#a3cf6a'])); } }
      },
    };
    D[kind]();
    const fade = (x0, y0, x1, y1) => { const q = g.createLinearGradient(x0, y0, x1, y1); q.addColorStop(0, '#99978f'); q.addColorStop(1, '#99978f00'); g.fillStyle = q; g.fillRect(0, 0, W, H); };
    fade(0, 0, 0, 80); fade(0, H, 0, H - 80); fade(0, 0, 22, 0); fade(W, 0, W - 22, 0);
    return cv;
  },
};
