/* =============================================================================
   tunwall.js — 터널 벽을 따라 이어지는 선 (고르는 곳은 tunnel.js look · 붙이는 곳은 tiles, mouth)

   길 24 m(도시 · 땋기는 12 m) · 높이 2.3 m 한 장이 끝과 끝이 맞물려 되풀이된다. 좌표는 가로 1200 · 세로 cm, 위가 0 이다.
   굽이치는 선을 12 m 로 되풀이하면 멀리서 잔물결로 떨린다.
   ★ 모든 무늬는 한 장의 왼쪽 끝에서 오른쪽 끝까지 끊기지 않는 선이다 — 달리면 줄이 계속 흐르는 것으로 보인다.
     물고기 · 꽃 · 집처럼 하나씩 떨어진 그림은 휙휙 지나가 어지러워 쓰지 않는다 (사용자가 고른 방향).
     기마 행렬(rider)만 예외다 — 이어지는 띠 위를 일정한 간격으로 달려 띠의 일부로 읽힌다 (국내 터널 사진).
   ★ 양 끝의 높이와 기울기가 같아야 한다 — 능선은 주기 함수(ridge), 한붓그리기(one)는 처음과 끝 높이를 맞춘다.
   ★ 운전석에서는 벽을 비스듬히 봐 가로가 눌려 보인다 — 모양을 가로로 1.5 배쯤 늘려 그린다. 선은 5 cm 보다 굵게(가늘면 멀리서 사라진다).
   ========================================================================== */
const TunWall = {
  W: 1200, H: 230, Z: [0.62, 1.77, 2.92], BG: '#e1e2db',
  /** 무늬마다 판 위쪽 테두리의 색 — 무늬가 안 보이는 먼 곳에서도 이어진다 */
  KINDS: { hill: '#3d9455', wave: '#2f7fae', ribbon: '#3a9a8c', ridge: '#4a7a5c', skyline: '#5d7fb0', arc: '#d0793c', stream: '#2f8f9e', braid: '#8a6a9c', contour: '#b58a45', stripe: '#c25b52' },
  /** 국내 터널 사진에서 옮긴 벽 — 초록 띠를 두른 흰 타일 · 푸른 두 줄 위를 달리는 기마 행렬 · 남색 띠를 두른 가로 골 판 */
  REAL: { tile: '#7c8076', rider: '#7f8890', panel: '#8d9296' },
  /** 그림 속 띠와 같은 자리의 띠 — 그림을 안 붙이는 먼 도막에서도 줄이 끊기지 않게 */
  LINE: { tile: [[1.62, 1.88, '#66883b']], rider: [[1.345, 1.475, '#7fb4d6'], [1.165, 1.255, '#2c5f9c']], panel: [[2.045, 2.295, '#3b4274']] },
  /** 띠와 타일의 높이 · 되풀이 길이(m) */
  band(k) { return k === 'hill' ? [[2.66, 2.94, '#3d9455'], [2.52, 2.58, '#93c48a']] : [[2.93, 3.05, this.KINDS[k] || this.REAL[k]]].concat(this.LINE[k] || []); },
  zone(k) { return k === 'hill' ? [0.7, 1.5, 2.5] : this.Z; },
  per(k) { return k === 'hill' ? 6 : k === 'skyline' || k === 'braid' || this.REAL[k] ? 12 : 24; },

  pic(kind) {
    const { W, H } = this, q = HwyTerra.eco ? 1 : 2, { cv, g } = HwyTunnel.cv(1024 * q, 256 * q, W, H, this.BG);
    /** 되풀이되는 능선 — [높이, [한 장에 몇 번, 크기, 어긋남] …] */
    const ridge = (y, L) => (x) => L.reduce((v, [m, a, p]) => v + a * Math.sin(x / W * TAU * m + p), y);
    const under = (f, c, f2) => { g.beginPath(); for (let x = 0; x <= W; x += 6) g.lineTo(x, f(x)); for (let x = W; x >= 0; x -= 6) g.lineTo(x, f2(x)); g.closePath(); g.fillStyle = c; g.fill(); };
    const along = (f, c, w) => { g.beginPath(); for (let x = -12; x <= W + 12; x += 6) g.lineTo(x, f(x)); g.strokeStyle = c; g.lineWidth = w; g.stroke(); };
    /** 한붓그리기 — 점 셋이면 곡선. 양옆에도 그려 끝이 맞물린다 */
    const one = (P, c, w) => { g.strokeStyle = c; g.lineWidth = w; for (const d of [-W, 0, W]) { g.beginPath(); P.forEach((p, i) => i ? (p.length === 4 ? g.quadraticCurveTo(p[0] + d, p[1], p[2] + d, p[3]) : g.lineTo(p[0] + d, p[1])) : g.moveTo(p[0] + d, p[1])); g.stroke(); } };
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
        for (let i = 0; i < 3; i++) rider(200 + i * 400, 141, i, i === 1, '#2a5f9e');
      },
      panel() {
        const n = 23, h = H / n; for (let y = 0; y < n; y++) { const q = g.createLinearGradient(0, y * h, 0, (y + 1) * h); q.addColorStop(0, '#f0f1ef'); q.addColorStop(0.62, '#dfe1e0'); q.addColorStop(0.86, '#c4c7c8'); q.addColorStop(0.9, '#8f9497'); q.addColorStop(1, '#a9adaf'); g.fillStyle = q; g.fillRect(0, y * h, W, h + 0.5); }
        flat(75, '#3b4274', 25); flat(60.5, '#c9ccd6', 4); flat(89.5, '#c9ccd6', 4);
      },
      // 겹겹이 미는 물결
      wave() {
        ['#9fd0e2', '#74b5d2', '#4f9cc6', '#357fb0', '#23669a'].forEach((c, i) => along(ridge(46 + i * 37, [[2, 15 - i, i * 0.9], [3, 7, i * 1.5]]), c, 9 + i * 3.4));
      },
      ribbon() {
        const L = [['#2f8f86', 26], ['#6cb8a4', 17], ['#e2b354', 9], ['#4f8fc0', 20], ['#9cc7dc', 11]];
        L.forEach(([c, w], i) => { const y = 72 + i * 27, f = ridge(y, [[1, 30, i * 0.55], [2, 13, i * 0.9 + 1]]), h = ridge(w * 0.62, [[2, w * 0.34, i]]); under((x) => f(x) - h(x), c, (x) => f(x) + h(x)); });
      },
      // 산줄기 세 겹을 저마다 한 줄로
      ridge() {
        one([[0, 92], [110, 88, 190, 52], [240, 30, 290, 56], [350, 88, 430, 74], [520, 58, 590, 34], [630, 20, 680, 44], [760, 92, 850, 78], [930, 64, 1000, 48], [1050, 38, 1090, 62], [1130, 90, 1200, 92]], '#b4cdbd', 9);
        one([[0, 150], [70, 150, 140, 112], [180, 88, 225, 112], [290, 152, 380, 140], [450, 130, 520, 92], [560, 72, 605, 98], [680, 150, 770, 144], [850, 138, 905, 104], [945, 82, 985, 108], [1070, 150, 1200, 150]], '#6f9f84', 13);
        one([[0, 196], [130, 198, 240, 166], [310, 146, 380, 168], [480, 200, 610, 196], [720, 192, 800, 162], [850, 146, 905, 166], [1010, 198, 1200, 196]], '#3a6b50', 17);
      },
      // 도시를 한 줄로 — 빌딩 · 다리 · 탑
      skyline() {
        const P = [[0, 176], [44, 176]]; let x = 44; const step = (y, w) => { P.push([x, y]); x += w; P.push([x, y]); };
        for (const [y, w] of [[112, 46], [138, 34], [70, 44], [104, 38], [146, 40], [92, 48], [176, 30]]) step(y, w);
        P.push([x + 40, 84]); P.push([x + 110, 214, x + 180, 84]); P.push([x + 220, 176]); x += 250; P.push([x, 176]);      // 현수교 — 줄이 탑에서 탑으로 늘어진다
        for (const [y, w] of [[126, 42], [88, 36], [118, 34]]) step(y, w);
        P.push([x, 60], [x + 12, 60], [x + 18, 22], [x + 24, 60], [x + 36, 60]); x += 36;
        for (const [y, w] of [[132, 44], [98, 48], [150, 36], [78, 42], [122, 46], [176, 24]]) step(y, w);
        P.push([W, 176]); one(P, '#4a6f9f', 7); flat(195, '#7f9cc0', 6); flat(210, '#a9c0d8', 6);
      },
      // 굽이치는 다섯 줄
      arc() {
        const e = (t) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(t, 0, 1)), y = (x) => 167 - 104 * (e((x - 90) / 330) - e((x - 690) / 330));
        ['#c8503c', '#e08a3c', '#ecc258', '#6fae9a', '#35708f'].forEach((c, i) => { const d = (i - 2) * 15; g.strokeStyle = c; g.lineWidth = 12; g.beginPath(); for (let x = -20; x <= W + 20; x += 6) { const m = (y(x + 1) - y(x - 1)) / 2, l = Math.hypot(1, m); g.lineTo(x - m / l * d, y(x) + d / l); } g.stroke(); });
      },
      // 모였다 퍼지는 가는 줄 다발
      stream() {
        const s = ridge(11, [[2, 6, 0.4], [1, 2, 2]]), m = ridge(112, [[1, 17, 1], [2, 8, 0]]);
        for (let i = 0; i < 11; i++) along((x) => m(x) + (i - 5) * s(x), mixHex(i < 5 ? '#2a6fa8' : '#36a08c', i < 5 ? '#36a08c' : '#d9bd55', i < 5 ? i / 5 : (i - 5) / 5), 5.4);
      },
      // 세 가닥 땋기 — 위로 지나는 가닥이 밑의 줄을 끊는다
      braid() {
        const C = ['#7d5a92', '#4f8f9f', '#d49a4e'], n = 200, y = (k, x) => 112 + 58 * Math.sin(x / W * TAU * 2 + k * TAU / 3), z = (k, x) => Math.sin(x / W * TAU * 4 + k * TAU * 2 / 3);
        g.lineCap = 'butt';
        for (let i = 0; i < n; i++) { const a = i * W / n, b = a + W / n; for (const k of [0, 1, 2].sort((p, q) => z(p, a) - z(q, a))) for (const [c, w, e] of [[TunWall.BG, 34, 0], [C[k], 22, 1.2]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); g.moveTo(a - e, y(k, a - e)); g.lineTo(b + e, y(k, b + e)); g.stroke(); } }
        flat(16, '#b9a9c4', 6); flat(212, '#b9a9c4', 6);
      },
      // 등고선 — 봉우리에서 좁아지고 골에서 벌어진다
      contour() {
        const b = ridge(0, [[2, 27, 0.6], [3, 12, 2]]);
        for (let i = 0; i < 9; i++) { const f = 1 - i / 9; along((x) => 52 + i * 19.5 + b(x) * f, i % 4 === 0 ? '#94692c' : mixHex('#c79a52', '#dcc391', i / 9), i % 4 === 0 ? 9 : 5.4); }
      },
      // 곧게 뻗은 줄 — 빛깔만 천천히 바뀐다
      stripe() {
        for (const [y, w, L] of [[46, 11, ['#c25b52', '#dd9a4e', '#c25b52']], [84, 26, ['#dd9a4e', '#c25b52', '#dd9a4e']], [122, 11, ['#e5c46c', '#d98a6a', '#e5c46c']], [156, 18, ['#54869c', '#7fb0b0', '#54869c']], [190, 9, ['#36607c', '#54869c', '#36607c']]]) {
          const q = g.createLinearGradient(0, 0, W, 0); L.forEach((c, i) => q.addColorStop(i / 2, c)); g.fillStyle = q; g.fillRect(0, y - w / 2, W, w);
        }
      },
    };
    D[kind]();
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
