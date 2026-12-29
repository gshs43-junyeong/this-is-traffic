/* =============================================================================
   tunwall.js — 터널 벽을 따라 이어지는 그림 (고르는 곳은 tunnel.js look · 붙이는 곳은 tiles, mouth)

   길 12 m · 높이 2.3 m 한 장이 끝과 끝이 맞물려 되풀이된다. 좌표는 cm, 위가 0 이다.
   ★ 가로로 도는 모양은 wrap 으로 양옆에도 한 번씩 그리고, 능선은 주기 함수(ridge)로만 만든다. 안 그러면 12 m 마다 잘린 자국이 난다.
   ★ 운전석에서는 벽을 비스듬히 봐 가로가 눌려 보인다 — 모양을 가로로 1.5 배쯤 늘려 그린다.
   앞을 봐야 하는 자리라 바탕은 벽 색 그대로 두고 빛깔은 몇 가지만 쓴다. 눈길을 끄는 그림은 2 km 마다 천장에 있다.
   ========================================================================== */
const TunWall = {
  W: 1200, H: 230, Z: [0.62, 1.77, 2.92], BG: '#e1e2db',
  /** 그림마다 판 위쪽 테두리의 색 — 그림이 안 보이는 먼 곳에서도 이어진다 */
  KINDS: { hill: '#3d9455', wave: '#2f7fae', pine: '#4a7a5c', bird: '#5f86a6', flower: '#c07a9c', reed: '#b58a45', roof: '#59626b', ribbon: '#3a9a8c', fish: '#3f93a8', field: '#7fa445', city: '#5d7fb0' },
  /** 띠와 타일의 높이 · 되풀이 길이(m) */
  band(k) { return k === 'hill' ? [[2.66, 2.94, '#3d9455'], [2.52, 2.58, '#93c48a']] : [[2.93, 3.05, this.KINDS[k]]]; },
  zone(k) { return k === 'hill' ? [0.7, 1.5, 2.5] : k === 'brick' ? [0.7, 1.85, 2.98] : this.Z; },
  per(k) { return k === 'hill' || k === 'brick' ? 6 : 12; },

  pic(kind) {
    const { W, H } = this, q = HwyTerra.eco ? 1 : 2, { cv, g } = HwyTunnel.cv(1024 * q, 256 * q, W, H, this.BG);
    let n = 7 + Object.keys(this.KINDS).indexOf(kind) * 3000; const R = () => ihash(n++ * 89 + 5), A = (a, b) => a + (b - a) * R(), pick = (L) => L[Math.floor(R() * L.length) % L.length];
    const wrap = (x, y, f) => { for (const d of [-W, 0, W]) { g.save(); g.translate(x + d, y); f(); g.restore(); } };
    const oval = (x, y, a, b, t, c) => { g.fillStyle = c; g.beginPath(); g.ellipse(x, y, a, b, t, 0, TAU); g.fill(); };
    const line = (P, c, w) => { g.beginPath(); P.forEach((p, i) => i ? (p.length === 4 ? g.quadraticCurveTo(...p) : g.lineTo(...p)) : g.moveTo(...p)); g.strokeStyle = c; g.lineWidth = w; g.stroke(); };
    const shape = (P, c) => { g.beginPath(); P.forEach((p, i) => i ? (p.length === 4 ? g.quadraticCurveTo(...p) : g.lineTo(...p)) : g.moveTo(...p)); g.closePath(); g.fillStyle = c; g.fill(); };
    /** 되풀이되는 능선 — [높이, [한 장에 몇 번, 크기, 어긋남] …] */
    const ridge = (y, L) => (x) => L.reduce((v, [m, a, p]) => v + a * Math.sin(x / W * TAU * m + p), y);
    const under = (f, c, f2) => { g.beginPath(); for (let x = 0; x <= W; x += 6) g.lineTo(x, f(x)); for (let x = W; x >= 0; x -= 6) g.lineTo(x, f2 ? f2(x) : H); g.closePath(); g.fillStyle = c; g.fill(); };
    const along = (f, c, w) => { g.beginPath(); for (let x = -6; x <= W + 6; x += 6) g.lineTo(x, f(x)); g.strokeStyle = c; g.lineWidth = w; g.stroke(); };
    g.lineCap = 'round'; g.lineJoin = 'round';

    const D = {
      wave() {
        const C = ['#a9d3e2', '#74b5d2', '#4893bd', '#2c719f'];
        C.forEach((c, i) => { const f = ridge(96 + i * 34, [[2 + i, 11, i * 1.7], [5 + i, 4, i * 2.3]]); under(f, c); along((x) => f(x) + 3, '#f3f8f7', 4 - i * 0.5); });
        for (let i = 0; i < 7; i++) { const s = A(0.8, 1.5); wrap(i * 171 + A(0, 90), A(28, 66), () => { g.scale(s * 1.4, s); line([[-19, 3], [-9, -13, 0, 2], [9, -13, 19, 3]], '#4d6d80', 3.4); }); }
      },
      pine() {
        under(ridge(120, [[2, 20, 0], [3, 12, 2]]), '#cbd8d0'); under(ridge(160, [[1, 14, 1], [4, 9, 0]]), '#adc4b5');
        for (let i = 0; i < 9; i++) {
          const x = i * 133 + A(0, 50), h = A(120, 178), t = A(-34, 34), s = A(0.85, 1.15);
          wrap(x, H, () => {
            line([[0, 6], [t * 0.1, -h * 0.5, t, -h]], '#8a5a44', 9 * s); line([[t * 0.45, -h * 0.58], [t * 0.4 + 34 * Math.sign(t || 1), -h * 0.76]], '#8a5a44', 4.5 * s);
            for (const [a, b, r, c] of [[t + 6, -h + 8, 62, '#3f6f55'], [t - 14, -h - 10, 46, '#568a68'], [t * 0.4 + 44 * Math.sign(t || 1), -h * 0.76, 38, '#4a7c5e']]) { oval(a, b, r * s, 14 * s, 0, c); oval(a + 12, b - 9, r * 0.6 * s, 10 * s, 0, c); oval(a - 16, b - 7, r * 0.5 * s, 9 * s, 0, c); }
          });
        }
        under(ridge(218, [[3, 4, 0], [7, 2, 1]]), '#6f9a78');
      },
      bird() {
        under(ridge(168, [[2, 13, 0.4], [5, 5, 1]]), '#c3d3dc'); under(ridge(196, [[3, 9, 2], [4, 5, 0]]), '#9db8c8'); under(ridge(216, [[2, 5, 1], [7, 3, 0]]), '#7a9cb2');
        // 기러기 — 앞선 한 마리 뒤로 두 줄
        for (const [x0, y0, m] of [[190, 74, 4], [780, 92, 5]]) for (let k = -m; k <= m; k++) {
          const a = Math.abs(k), u = a % 2 ? 1 : -1;
          wrap(x0 + a * 62, y0 + k * 13, () => { oval(0, 0, 21, 4.6, 0, '#4b5f70'); line([[-18, 0], [-33, -3]], '#4b5f70', 3.4); shape([[-6, 0], [2, -19 * u, 22, -25 * u], [14, -8 * u, 9, 0]], '#4b5f70'); shape([[-2, 0], [10, 11 * u, 24, 12 * u], [14, 4 * u, 8, 0]], '#73899a'); });
        }
      },
      flower() {
        for (let i = 0; i < 150; i++) { const h = A(30, 92), t = A(-22, 22); wrap(R() * W, H + 4, () => line([[0, 0], [t * 0.2, -h * 0.6, t, -h]], pick(['#8fb67c', '#6fa068', '#a9c78c']), A(2.4, 4.5))); }
        const P = [['#e58fb0', '#d0708f'], ['#f6f1f3', '#d9c3cd'], ['#b98ac4', '#9a6aa8'], ['#f0b2c8', '#d98aa8']];
        for (let i = 0; i < 27; i++) {
          const h = A(84, 184), t = A(-26, 26), r = A(14, 21), [c, e] = pick(P);
          wrap(i * 44.4 + A(-12, 12), H, () => { line([[0, 0], [t * 0.1, -h * 0.6, t, -h]], '#6fa068', 3); g.translate(t, -h); g.scale(1.35, 0.9 + (i % 3) * 0.05); for (let k = 0; k < 8; k++) { const a = k / 8 * TAU + i; g.save(); g.rotate(a); oval(r * 0.62, 0, r * 0.52, r * 0.27, 0, k % 2 ? c : mixHex(c, e, 0.35)); g.restore(); } oval(0, 0, r * 0.24, r * 0.24, 0, '#e8b53c'); });
        }
      },
      reed() {
        under(ridge(150, [[2, 12, 0], [3, 7, 1]]), '#e0d4b6'); under(ridge(186, [[1, 10, 2], [5, 5, 0]]), '#d0bd90');
        for (let i = 0; i < 84; i++) {
          const h = A(78, 190), b = h * A(0.28, 0.48), c = pick(['#b8914d', '#cba663', '#a27c40']);
          wrap(i * 14.3 + A(-7, 7), H + 4, () => { line([[0, 0], [b * 0.12, -h * 0.72, b, -h]], c, 2.6); if (i % 2) for (let k = 0; k < 16; k++) { const f = k / 16, x = b * (0.42 + f * 0.58), y = -h * (0.76 + f * 0.24), l = 24 * (1 - f * 0.6) * A(0.7, 1.1); line([[x, y], [x + l * 0.5, y - 9 * (1 - f), x + l, y + A(0, 7)]], pick(['#f6efdf', '#e6d6b2', '#d6bf90']), 1.9); } });
        }
      },
      // 기와지붕과 돌담
      roof() {
        under(ridge(92, [[2, 18, 0], [3, 10, 1.4]]), '#d2d6d2');
        for (const [x, w, y] of [[150, 170, 96], [560, 215, 78], [960, 180, 92]]) wrap(x, y, () => {
          g.fillStyle = '#efe9da'; g.fillRect(-w * 0.72, 34, w * 1.44, 90); g.fillStyle = '#8a5f48'; for (let k = -3; k <= 3; k++) g.fillRect(k * w * 0.225 - 4, 34, 8, 90); g.fillRect(-w * 0.72, 40, w * 1.44, 7);
          shape([[-w, 38], [-w * 0.72, 22, -w * 0.6, -12], [0, -4, w * 0.6, -12], [w * 0.72, 22, w, 38], [w * 0.5, 47, 0, 47], [-w * 0.5, 47, -w, 38]], '#59626b');
          for (let k = -9; k <= 9; k++) line([[k * w * 0.063, -6], [k * w * 0.085, 16, k * w * 0.098, 42]], '#7d868e', 3); line([[-w * 0.61, -13], [0, -4, w * 0.61, -13]], '#3f474f', 8);
        });
        g.fillStyle = '#cfc6b4'; g.fillRect(0, 164, W, 66);
        for (let r = 0; r < 3; r++) for (let i = 0; i < 24; i++) wrap(i * 50 + (r % 2) * 25 + A(-3, 3), 181 + r * 20, () => oval(0, 0, A(18, 22), A(7, 8.6), 0, pick(['#a39c8f', '#b5ad9e', '#928c82', '#bdb09a'])));
        g.fillStyle = '#59626b'; g.fillRect(0, 155, W, 13); for (let i = 0; i < 60; i++) oval(i * 20 + 10, 168, 7, 5, 0, '#7d868e');
      },
      ribbon() {
        const L = [['#2f8f86', 26], ['#6cb8a4', 17], ['#e2b354', 9], ['#4f8fc0', 20], ['#9cc7dc', 11]];
        L.forEach(([c, w], i) => { const y = 72 + i * 27, f = ridge(y, [[1, 30, i * 0.55], [2, 13, i * 0.9 + 1]]), h = ridge(w * 0.62, [[2, w * 0.34, i]]); under((x) => f(x) - h(x), c, (x) => f(x) + h(x)); });
      },
      fish() {
        for (let i = 0; i < 6; i++) { const f = ridge(30 + i * 36, [[2, 8, i * 1.1], [3, 4, i * 2]]); along(f, i % 2 ? '#b9dbe0' : '#cfe5e6', 7); }
        under(ridge(204, [[3, 7, 0], [5, 4, 1]]), '#9cc3bf');
        for (let i = 0; i < 22; i++) {
          const s = A(0.75, 1.35), big = i % 7 === 3, c = big ? '#d9764a' : pick(['#3f93a8', '#5caabb', '#2f7488']);
          wrap(i * 54.5 + A(-16, 16), 44 + (i * 67 % 146) + A(-8, 8), () => { g.scale(s * (big ? 2 : 1.45), s * (big ? 1.5 : 1.1)); g.rotate(A(-0.02, 0.02)); shape([[-24, 0], [-6, -13, 22, 0], [-6, 13, -24, 0]], c); shape([[17, 0], [30, -9], [26, 0], [30, 9]], c); line([[-10, -4], [-6, 0, -10, 4]], '#eef4f2', 1.4); oval(-17, -1.4, 1.5, 1.5, 0, '#f6f8f6'); });
        }
      },
      // 구불구불한 다랑논
      field() {
        under(ridge(62, [[2, 14, 1], [3, 9, 0]]), '#c6d6cf');
        ['#b9cf83', '#9dbf62', '#dcc56a', '#84ad55', '#c3d37f', '#6c9a4b'].forEach((c, i) => { const f = ridge(88 + i * 25, [[1 + i % 2, 12, i * 1.3], [3, 6, i * 2.1]]); under(f, c); along(f, '#f1efdc', 3.5); });
        for (let i = 0; i < 6; i++) { const s = A(0.8, 1.2); wrap(i * 200 + A(0, 120), A(82, 118), () => { g.scale(s * 1.4, s); line([[0, 4], [0, -10]], '#7a5a48', 4); oval(0, -21, 15, 14, 0, '#4f8a4f'); oval(-8, -15, 10, 9, 0, '#639c5c'); }); }
      },
      city() {
        for (let x = 0, i = 0; x < W; i++) { const w = Math.min(A(44, 80), W - x), h = A(60, 128); g.fillStyle = '#c4d0dd'; g.fillRect(x, 190 - h, w + 1, h); x += w; }
        for (let x = 16; x < W - 60;) { const w = A(38, 66), h = A(44, 150); if (x > 560 && x < 960) { x += 40; continue; } g.fillStyle = pick(['#7f9cc0', '#93aecb', '#6a88b0']); g.fillRect(x, 192 - h, w, h); g.fillStyle = '#e9eef0'; for (let y = 200 - h; y < 182; y += 15) for (let u = 7; u < w - 9; u += 13) if (R() < 0.8) g.fillRect(x + u, y, 6, 7); x += w + A(8, 26); }
        g.fillStyle = '#a9c6d8'; g.fillRect(0, 190, W, 40); for (let i = 0; i < 16; i++) wrap(R() * W, A(204, 226), () => line([[-28, 0], [28, 0]], '#cfe0e8', 3));
        // 사장교
        for (const x of [680, 850]) { for (let k = 1; k <= 7; k++) for (const e of [-1, 1]) line([[x, 56 + k * 5], [x + e * k * 13, 178]], '#8a99a8', 1.8); line([[x, 48], [x, 204]], '#59697c', 8); }
        line([[566, 180], [964, 180]], '#59697c', 8);
      },
    };
    D[kind]();
    // 판 이음 — 3 m 마다 세로, 가운데 가로 한 줄
    g.fillStyle = 'rgba(120,122,114,.42)'; for (let x = 0; x < W; x += 300) g.fillRect(x, 0, 2, H); g.fillRect(0, 114, W, 1.6);
    return cv;
  },
};
