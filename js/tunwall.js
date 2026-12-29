/* =============================================================================
   tunwall.js — 터널 벽을 따라 이어지는 선 (고르는 곳은 tunnel.js look · 붙이는 곳은 tiles, mouth)

   길 12 m(기마 행렬만 24 m) · 높이 2.3 m 한 장이 끝과 끝이 맞물려 되풀이된다. 좌표는 가로 1200 · 세로 cm, 위가 0 이다.
   ★ 줄은 모두 곧고 빛깔이 바뀌지 않는다. 물결 · 능선 · 도시 윤곽처럼 오르내리는 선은 달리면 울렁거려 걷었다(사용자 결정).
     100 km/h 에서 12 m 보다 촘촘히 되풀이되는 모양은 1 초에 2.5 번 넘게 깜박여 운전에 거슬린다(터널 조명이 피하는 구간) —
     산줄기 모자이크(6 m)가 그래서 없고, 기마 행렬은 12 m 에 하나로 띄웠다.
   ★ 선은 5 cm 보다 굵게(가늘면 멀리서 사라진다).
   ========================================================================== */
const TunWall = {
  W: 1200, H: 230, Z: [0.62, 1.77, 2.92], BG: '#e1e2db',
  /** 무늬마다 판 위쪽 테두리의 색 — 무늬가 안 보이는 먼 곳에서도 이어진다 */
  KINDS: { stripe: '#b8695a', duo: '#3f7f9c', tone: '#6d8fa3', grad: '#5f9184', thin: '#8a9196' },
  /** 국내 터널 사진에서 옮긴 벽 — 초록 띠를 두른 흰 타일 · 푸른 두 줄 위를 달리는 기마 행렬 · 남색 띠를 두른 가로 골 판 */
  REAL: { tile: '#7c8076', rider: '#7f8890', panel: '#8d9296' },
  /** 곧은 줄 [위에서 cm, 굵기, 색] — 벽마다 셋을 넘지 않는다 */
  ROW: {
    stripe: [[92, 24, '#c9705f'], [118, 8, '#e0b184'], [134, 8, '#8f9a9c']],
    duo: [[84, 26, '#3f86a8'], [112, 8, '#7fb39a']],
    tone: [[118, 8, '#54788d']],
    grad: [[74, 10, '#5b9484']],
    thin: [[80, 10, '#4f7fa0'], [98, 6, '#a4abad']],
  },
  /** 그림 속 띠와 같은 자리의 띠 — 그림을 안 붙이는 먼 도막에서도 줄이 끊기지 않게 */
  LINE: { tile: [[1.62, 1.88, '#66883b']], rider: [[1.345, 1.475, '#7fb4d6'], [1.165, 1.255, '#2c5f9c']], panel: [[2.045, 2.295, '#3b4274']] },
  /** 띠와 타일의 높이 · 되풀이 길이(m) */
  band(k) { return [[2.93, 3.05, this.KINDS[k] || this.REAL[k]]].concat(this.LINE[k] || (this.ROW[k] || []).filter((r) => r[1] > 9).map(([y, w, c]) => [2.92 - (y + w / 2) / 100, 2.92 - (y - w / 2) / 100, c])); },
  zone() { return this.Z; },
  per(k) { return k === 'rider' ? 24 : 12; },

  pic(kind) {
    const { W, H } = this, q = HwyTerra.eco ? 1 : 2, { cv, g } = HwyTunnel.cv(1024 * q, 256 * q, W, H, this.BG);
    const flat = (y, c, w) => { g.fillStyle = c; g.fillRect(0, y - w / 2, W, w); };
    g.lineCap = 'round'; g.lineJoin = 'round';
    /** 흰 타일 벽 — 가로 25 · 세로 11.5 cm, 한 줄 걸러 반 장씩 어긋난다 */
    const bricks = () => {
      const n = this.per(kind) * 4, w = W / n, M = 20, h = H / M; g.fillStyle = '#a7a9a4'; g.fillRect(0, 0, W, H);
      for (let y = 0; y < M; y++) for (let x = -1; x < n; x++) { const v = ihash(((x + n) % n) * 57 + y * 131 + 3); g.fillStyle = shade('#e6e7e2', 0.95 + v * 0.07); g.fillRect((x + (y % 2) / 2) * w + w * 0.03, y * h + h * 0.06, w * 0.94, h * 0.88); }
    };
    /** 달리는 말과 활 쏘는 사람의 그림자. (x, y): 발밑, p: 걸음 자세, back: 몸을 돌려 뒤로 쏜다 */
    const rider = (x, y, p, back, c) => {
      g.save(); g.translate(x, y); g.scale(1.22, 1); g.strokeStyle = g.fillStyle = c;
      const L = (w, ...P) => { g.lineWidth = w; g.beginPath(); P.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.stroke(); }, C = (w, a, b, d) => { g.lineWidth = w; g.beginPath(); g.moveTo(...a); g.quadraticCurveTo(...b, ...d); g.stroke(); };
      g.beginPath(); g.ellipse(0, -39, 25, 9.5, -0.04, 0, TAU); g.fill(); g.beginPath(); g.ellipse(-17, -41, 11, 10.5, 0, 0, TAU); g.fill(); g.beginPath(); g.ellipse(17, -41, 10, 11, 0, 0, TAU); g.fill();      // 몸통 · 엉덩이 · 가슴
      C(12, [19, -44], [27, -54], [32, -66]); L(8.5, [32, -67], [44, -59]); L(3, [31, -70], [32, -76]); C(5, [15, -53], [22, -62], [27, -71]);      // 목 · 머리 · 귀 · 갈기
      C(6, [-26, -45], [-38, -50], [-46, -40 + p * 3]);                                                                                             // 꼬리
      const G = [[[20, -36], [34, -28], [46, -31]], [[16, -34], [27, -22], [36, -14]], [[-20, -36], [-30, -22], [-43, -19]], [[-16, -34], [-20, -18], [-32, -6]]], T = [[[20, -36], [30, -24], [25, -12]], [[15, -34], [18, -18], [7, -12]], [[-20, -36], [-15, -20], [-24, -8]], [[-16, -34], [-6, -20], [-9, -8]]], F = [[[20, -36], [33, -30], [38, -18]], [[16, -34], [22, -18], [30, -5]], [[-20, -36], [-28, -20], [-27, -6]], [[-16, -34], [-12, -18], [-22, -10]]];
      for (const q of [G, T, F][p % 3]) { L(6.5, q[0], q[1]); L(4.2, q[1], q[2]); }
      const b = back ? -1 : 1; L(6.5, [3, -47], [9, -34], [5, -25]);                                       // 다리
      L(11, [0, -50], [b * 2, -68]); g.beginPath(); g.arc(b * 3, -79, 5.6, 0, TAU); g.fill(); L(2.6, [b * 1, -84], [-b * 5, -91]);      // 윗몸 · 머리 · 깃
      L(4, [b * 2, -68], [b * 24, -71]); L(4, [b * 2, -67], [-b * 9, -70], [b * 3, -72]); C(2.8, [b * 19, -91], [b * 32, -71], [b * 19, -52]); L(1.2, [b * 19, -91], [b * 2, -71], [b * 19, -52]);      // 팔 · 활 · 시위
      g.restore();
    };

    const D = {
      tile() { bricks(); flat(103, '#4d5636', 8); flat(116, '#74a63f', 18); flat(116, '#8fbe52', 5); flat(130, '#3f472f', 10); },
      rider() {
        bricks(); flat(151, '#7fb4d6', 13); flat(164, '#e6e7e2', 5); flat(171, '#2c5f9c', 9);
        g.scale(0.5, 1); for (let i = 0; i < 2; i++) rider(600 + i * 1200, 141, i, i === 1, '#2a5f9e'); g.scale(2, 1);      // 24 m 한 장이라 가로를 반으로 줄여 그린다
      },
      panel() {
        const n = 23, h = H / n; for (let y = 0; y < n; y++) { const q = g.createLinearGradient(0, y * h, 0, (y + 1) * h); q.addColorStop(0, '#f0f1ef'); q.addColorStop(0.62, '#dfe1e0'); q.addColorStop(0.86, '#c4c7c8'); q.addColorStop(0.9, '#8f9497'); q.addColorStop(1, '#a9adaf'); g.fillStyle = q; g.fillRect(0, y * h, W, h + 0.5); }
        flat(75, '#3b4274', 25); flat(60.5, '#c9ccd6', 4); flat(89.5, '#c9ccd6', 4);
      },
      // 아래는 옅은 청회색, 위는 흰 판
      tone() { g.fillStyle = '#b9c8cf'; g.fillRect(0, 118, W, H - 118); },
      // 아래에서 위로 옅어지는 한 빛깔
      grad() { const q = g.createLinearGradient(0, 74, 0, H); q.addColorStop(0, '#dfe3dc'); q.addColorStop(1, '#a9c4ba'); g.fillStyle = q; g.fillRect(0, 74, W, H - 74); },
    };
    if (D[kind]) D[kind](); for (const [y, w, c] of this.ROW[kind] || []) flat(y, c, w);
    // 판 이음 — 3 m 마다 세로, 가운데 가로 한 줄
    const js = 3600 / this.per(kind), re = !!this.REAL[kind];
    g.fillStyle = re ? 'rgba(90,94,92,.55)' : 'rgba(120,122,114,.42)'; for (let x = 0; x < W; x += js) g.fillRect(x, 0, js / 150, H); if (!re) g.fillRect(0, 114, W, 1.6);
    if (re) { const q = g.createLinearGradient(0, H * 0.55, 0, H); q.addColorStop(0, 'rgba(70,66,56,0)'); q.addColorStop(1, 'rgba(70,66,56,.30)'); g.fillStyle = q; g.fillRect(0, 0, W, H); }      // 아래쪽은 매연과 흙탕물로 누렇다
    return cv;
  },
  /** 천장 — 라이닝 콘크리트 두 칸(길 24 m)을 편 그림. 가로가 길 방향, 세로가 한쪽 벽 위에서 반대쪽 벽 위까지(약 17 m).
      12 m 마다 둥근 시공이음, 이음을 따라 스민 물 자국, 구름 같은 얼룩, 꼭대기의 그을음 */
  vault(col) {
    const W = 240, H = 170, N = HwyTerra.eco ? 512 : 1024, { cv, g } = HwyTunnel.cv(N, N, W, H, col), R = (k) => ihash(k * 7919 + 17), K = '40,36,30', L = '214,210,198';
    /** 부드러운 얼룩 — 왼쪽 · 오른쪽 끝이 맞물리게 세 번 */
    const blot = (x, y, a, b, r, c, al) => { for (const d of [-W, 0, W]) { if (x + d < -a * 1.5 || x + d > W + a * 1.5) continue; g.save(); g.translate(x + d, y); g.rotate(r); g.scale(a, b); const q = g.createRadialGradient(0, 0, 0, 0, 0, 1); q.addColorStop(0, `rgba(${c},${al})`); q.addColorStop(0.55, `rgba(${c},${al * 0.62})`); q.addColorStop(1, `rgba(${c},0)`); g.fillStyle = q; g.fillRect(-1, -1, 2, 2); g.restore(); } };
    for (const x of [0, 120]) { g.fillStyle = `rgba(${x ? K : L},.05)`; g.fillRect(x, 0, 120, H); }
    for (let i = 0; i < 46; i++) blot(R(i) * W, R(i + 60) * H, 14 + R(i + 120) * 26, 8 + R(i + 180) * 16, (R(i + 240) - 0.5) * 1.6, i % 3 ? K : L, i % 3 ? 0.10 + R(i + 300) * 0.16 : 0.10 + R(i + 300) * 0.10);
    for (let i = 0; i < 90; i++) blot(R(i + 400) * W, R(i + 500) * H, 3 + R(i + 600) * 8, 2 + R(i + 700) * 5, R(i + 800) * 3, i % 2 ? K : L, 0.08 + R(i + 900) * 0.12);
    const q = g.createLinearGradient(0, 0, 0, H); q.addColorStop(0, `rgba(${K},0)`); q.addColorStop(0.5, `rgba(${K},.20)`); q.addColorStop(1, `rgba(${K},0)`); g.fillStyle = q; g.fillRect(0, 0, W, H);
    // 백화 — 물이 마른 테두리가 물결처럼 남는다
    g.lineCap = 'round'; for (let i = 0; i < 22; i++) { const x = R(i + 1000) * W, y = R(i + 1040) * H, a = 5 + R(i + 1080) * 13, b = a * (0.35 + R(i + 1120) * 0.5), r = R(i + 1160) * 3, e = 1.5 + R(i + 1200) * 3; for (const d of [-W, 0, W]) for (const [w, al] of [[1.6, 0.07], [0.5, 0.13]]) { g.strokeStyle = `rgba(${i % 2 ? K : L},${al})`; g.lineWidth = w; g.beginPath(); g.ellipse(x + d, y, a, b, r, 0, e); g.stroke(); } }
    // 흘러내린 자국 — 이음 곁에 몰린다. 꼭대기에서 양쪽 벽으로
    for (let i = 0; i < 44; i++) { const side = i % 2, near = i % 3, x = near ? (i % 4 < 2 ? 0 : 120) + (R(i + 1300) - 0.5) * 22 : R(i + 1300) * W, y0 = side ? H * (0.56 + R(i + 1350) * 0.22) : H * (0.44 - R(i + 1350) * 0.22), y1 = side ? Math.min(H, y0 + 18 + R(i + 1400) * 46) : Math.max(0, y0 - 18 - R(i + 1400) * 46), w = 0.5 + R(i + 1450) * 1.8; for (const d of [-W, 0, W]) { const t = g.createLinearGradient(0, y0, 0, y1); t.addColorStop(0, `rgba(${i % 5 ? K : L},${0.16 + R(i + 1500) * 0.16})`); t.addColorStop(1, `rgba(${i % 5 ? K : L},0)`); g.fillStyle = t; g.fillRect(x + d, Math.min(y0, y1), w, Math.abs(y1 - y0)); } }
    // 시공이음 — 넓게 번진 어둠 가운데 또렷한 골
    for (const x of [0, 120, 240]) { for (const [w, al] of [[11, 0.26], [4.5, 0.34]]) { const t = g.createLinearGradient(x - w, 0, x + w, 0); t.addColorStop(0, `rgba(${K},0)`); t.addColorStop(0.5, `rgba(${K},${al})`); t.addColorStop(1, `rgba(${K},0)`); g.fillStyle = t; g.fillRect(x - w, 0, w * 2, H); } g.fillStyle = `rgba(${K},.55)`; g.fillRect(x - 0.45, 0, 0.9, H); g.fillStyle = `rgba(${L},.22)`; g.fillRect(x + 0.6, 0, 0.5, H); }
    return cv;
  },
};
