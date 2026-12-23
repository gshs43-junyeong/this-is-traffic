/* =============================================================================
   maneuver.js — 주차 · 출차 조작 궤적과 차체 겹침 판정

   국소좌표: X = 통로 진행방향, Y = 면에서 통로 쪽(통로 중심선 Y = 0, 면 입구 Y = -3, 면 끝 Y = -8).
   궤적은 뒤축 가운데가 그리는 [곡률, 길이, 방향(1 앞 · -1 뒤)] 구간의 줄이다 — 조향각이 일정한 원호와 직선뿐이라
   차가 옆으로 미끄러지지 않고, 어느 자세에서든 바퀴 각도를 그대로 그릴 수 있다.

   ★ 전면주차를 원호 하나로 하면 안 된다. 폭 2.5 m 면 · 6 m 통로에서 양옆이 찼을 때 원호 하나로는 앞범퍼가
     반드시 옆 차를 지난다(반경 4 m 로 돌리던 때 35~50 % 가 중앙 0.5 m 씩 뚫었다). 앞뒤로 몇 번 꺾는 TIGHT 궤적은
     tools/parking-plan.js 가 양옆에 가장 넓은 차가 서 있다고 보고 찾은 것이다 — 차 크기 · 면 폭을 바꾸면 다시 찾을 것.
   ========================================================================== */
'use strict';

const MV = {
  /** 뒤축 회전반경 = 1.25 × 축거 (조향각 약 39°) */
  rMin: (wb) => 1.25 * wb,
  /* 머리를 안쪽으로 넣은 차가 빠져나오는 궤적 — 곡률은 최대 조향에 대한 비. 뒤집으면 전면주차가 된다.
     tight: 머리가 쓸고 가는 쪽(하류) 옆 면이 찼을 때, easy: 비었을 때 */
  tight: {
    mini: [[0, 0.707, -1], [-0.5, 1.178, -1], [0, 1.767, -1], [-1, 3.77, -1], [-0.5, 1.885, -1], [0.5, 2.121, -1]],
    sedan: [[0, 4.042, -1], [-0.5, 1.554, -1], [1, 0.777, 1], [-1, 0.466, -1], [1, 2.176, 1], [-1, 1.088, -1], [-0.5, 1.71, -1], [0.5, 1.088, -1]],
    suv: [[0, 4.307, -1], [-0.5, 1.23, -1], [1, 0.769, 1], [-1, 0.615, -1], [1, 2.153, 1], [-1, 2.153, -1], [0.5, 1.538, -1]],
  },
  easy: {
    mini: [[-0.5, 4.948, -1], [-1, 1.767, -1]],
    sedan: [[-0.5, 0.155, -1], [-1, 1.865, -1], [-0.5, 0.777, -1], [-1, 3.264, -1]],
    suv: [[-0.5, 0.923, -1], [-1, 5.076, -1]],
  },
  /** 세워 둔 차의 뒤축 Y (nose: 'out' 머리가 통로 쪽 · 'in' 안쪽) */
  restY(v, nose) {
    if (nose === 'in') return -7.75 + v.len - v.ohR;
    return (v.len > 5 ? -7.95 : -7.75) + v.ohR;         // 승합은 뒤로 더 붙여 앞이 통로로 나오지 않게
  },
  /** 승합은 양옆이 차면 전면주차로 드나들 수 없다 — 늘 후면주차 */
  canNoseIn: (v) => !!MV.tight[v.cls.key],

  cache: new Map(),
  /**
   * 조작 하나의 궤적 — { segs, x0, y0, h0(시작 자세), x1(끝 뒤축 X), err(끝 어긋남), xMin, xMax(차체가 쓰는 범위) }
   * again: 넣은 뒤 한 번 고쳐 넣는다 (후면주차의 40 %)
   * kind: revIn 후진 주차 · fwdIn 전진 주차 · outFwd 앞으로 출차 · outRev 뒤로 출차
   */
  plan(v, kind, tight, again) {
    const key = v.cls.key + kind + (tight ? 1 : 0) + (again ? 'a' : '');
    let P = this.cache.get(key);
    if (P) return P;
    const inward = kind === 'revIn' || kind === 'fwdIn', nose = kind === 'revIn' || kind === 'outFwd' ? 'out' : 'in';
    const Y0 = this.restY(v, nose), R = this.rMin(v.wb);
    let out;                                           // 면에서 통로로 나오는 방향으로 먼저 만든다
    if (nose === 'out') {
      const r = Math.max(R, 3.7);
      out = [[0, -r - Y0, 1], [-1 / r, Math.PI / 2 * r, 1]];
    } else out = (tight ? this.tight : this.easy)[v.cls.key].map(([k, l, d]) => [k / R, l, d]);
    const st = { x: 0, y: Y0, h: nose === 'out' ? Math.PI / 2 : -Math.PI / 2 };
    const e = this.run(out, st), err = { y: -e.y, h: -wrapPi(e.h) };        // 통로 중심선 · 진행방향에서 어긋난 몫 (수 cm)
    if (inward) P = { segs: out.slice().reverse().map(([k, l, d]) => [k, l, -d]), x0: e.x, y0: 0, h0: 0, x1: 0, y1: Y0, err };
    else P = { segs: out, x0: 0, y0: Y0, h0: st.h, x1: e.x, y1: 0, err };
    if (again) P.segs.push([0, 1.3, 1], [0, 1.3, -1]);        // 한 번 앞으로 갔다 다시 넣는다
    P.kind = kind; P.len = P.segs.reduce((a, g) => a + g[1], 0);
    P.poses = this.sample(P, 0.45);
    let a = 1e9, b = -1e9;
    for (const q of P.poses) {
      const c = Math.cos(q[2]), s = Math.sin(q[2]), cx = q[0] + c * v.wb / 2, w = Math.abs(c) * v.len / 2 + Math.abs(s) * v.wid / 2;
      a = Math.min(a, cx - w); b = Math.max(b, cx + w);
    }
    P.xMin = a; P.xMax = b;
    this.cache.set(key, P);
    return P;
  },
  /** 자세 q 에서 곡률 k 로 d 만큼 (부호 있음) */
  adv(q, k, d) {
    if (Math.abs(k) < 1e-9) return { x: q.x + Math.cos(q.h) * d, y: q.y + Math.sin(q.h) * d, h: q.h };
    const h = q.h + k * d;
    return { x: q.x + (Math.sin(h) - Math.sin(q.h)) / k, y: q.y - (Math.cos(h) - Math.cos(q.h)) / k, h };
  },
  run(segs, q) { for (const [k, l, d] of segs) q = this.adv(q, k, l * d); return q; },
  /** 궤적 위 u m 지점의 뒤축 자세 — 끝 어긋남은 궤적 전체에 고르게 나눠 메운다(10 m 에 5 cm 라 눈에 띄지 않는다) */
  at(P, u) {
    let q = { x: P.x0, y: P.y0, h: P.h0 }, left = u, k = 0, d = 1, i = 0;
    for (; i < P.segs.length; i++) {
      const g = P.segs[i]; k = g[0]; d = g[2];
      if (left <= g[1] || i === P.segs.length - 1) { q = this.adv(q, k, Math.min(left, g[1]) * d); break; }
      q = this.adv(q, k, g[1] * d); left -= g[1];
    }
    const inward = P.kind === 'revIn' || P.kind === 'fwdIn', f = clamp(u / P.len, 0, 1), w = inward ? 1 - f : f;
    // 안으로 드는 궤적은 뒤집은 것이라 시작에서 어긋나 있다 — 시작을 통로 중심선에 맞추고 끝에서 0 이 되게
    if (inward) {
      const e = P.err;
      // 뒤집은 궤적의 참 시작 자세는 (y = -err.y, h = -err.h) — 거기서 다시 적분한다
      let r = { x: P.x0, y: -e.y, h: -e.h }, l2 = u;
      for (const g of P.segs) { if (l2 <= g[1]) { r = this.adv(r, g[0], l2 * g[2]); l2 = -1; break; } r = this.adv(r, g[0], g[1] * g[2]); l2 -= g[1]; }
      q = { x: r.x, y: r.y + e.y * w, h: r.h + e.h * w };
    } else q = { x: q.x, y: q.y + P.err.y * w, h: q.h + P.err.h * w };
    q.k = k; q.d = d; q.i = i;
    return q;
  },
  sample(P, step) {
    const n = Math.max(2, Math.ceil(P.len / step)), out = [];
    for (let i = 0; i <= n; i++) { const q = this.at(P, P.len * i / n); out.push([q.x, q.y, q.h]); }
    return out;
  },
};

/** 두 차체(회전한 직사각형)의 겹침 — 가운데 · 방향(cos, sin) · 반길이 · 반폭. 겹치지 않으면 0, 겹치면 파고든 깊이 */
function boxPen(ax, ay, ac, as, al, aw, bx, by, bc, bs, bl, bw) {
  const dx = bx - ax, dy = by - ay, cc = Math.abs(ac * bc + as * bs), ss = Math.abs(ac * bs - as * bc);
  let p = al + bl * cc + bw * ss - Math.abs(dx * ac + dy * as); if (p <= 0) return 0;
  let q = aw + bl * ss + bw * cc - Math.abs(-dx * as + dy * ac); if (q <= 0) return 0; if (q < p) p = q;
  q = bl + al * cc + aw * ss - Math.abs(dx * bc + dy * bs); if (q <= 0) return 0; if (q < p) p = q;
  q = bw + al * ss + aw * cc - Math.abs(-dx * bs + dy * bc); if (q <= 0) return 0;
  return q < p ? q : p;
}
