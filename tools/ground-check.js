// 고속도로 땅 검사 — 그려지는 격자(4 · 8 · 16 m) 높이가 노면을 덮는 자리를 센다.  node tools/ground-check.js [씨앗 ...]   (정적 서버 8765)
const { chromium } = require('playwright');
(async () => {
  const seeds = process.argv.slice(2).map(Number); if (!seeds.length) seeds.push(1, 2, 3, 4, 5, 6);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  let bad = 0;
  await Promise.all(seeds.map(async (seed) => {
    const p = await b.newPage({ viewport: { width: 300, height: 200 } });
    p.on('pageerror', (e) => { console.log('ERR', e.message); bad++; });
    await p.goto((process.env.URL || 'http://localhost:8765') + '/index.html'); await p.waitForTimeout(1200);
    const r = await p.evaluate(async (seed) => {
      App.cfg.seed = seed; App.rebuild(); await new Promise((r) => setTimeout(r, 1200));
      const rd = App.road, hg = rd.hg, out = {};
      for (const h of [4, 8, 16]) {
        const berm = Math.max(3, h * 0.95), M = new Map(), g = (i, j) => { const k = i + ',' + j; let v = M.get(k); if (v === undefined) M.set(k, v = hg.zr(i * h, j * h, berm)); return v; };
        const mesh = (x, y) => { const fx = x / h, fy = y / h, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j; const a = g(i, j), b = g(i + 1, j), c = g(i, j + 1), d = g(i + 1, j + 1);
          return ((i + j) & 1) ? (u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v)) : (u > v ? a + (b - a) * u + (d - b) * v : a + (d - c) * u + (c - a) * v); };
        const N = {}, W = {}, chk = (k, x, y, z) => { const e = mesh(x, y) - z; const q = N[k] || (N[k] = [0, 0]); q[0]++; if (e > 0) { q[1]++; if (!W[k] || e > W[k][0]) W[k] = [+e.toFixed(1), Math.round(x), Math.round(y)]; } };
        for (let i = 0; i < rd.n; i += 5) { if (hg.dT[i] > -3) continue; const H = rd.H[i]; for (const u of [-hg.edge[1][i], -hg.edge[1][i] / 2, hg.edge[0][i] / 2, hg.edge[0][i]]) if (Math.abs(u) > hg.med[i]) { const q = { e: rd.e[i], med: hg.med[i] }; chk('main', rd.X[i] + Math.sin(H) * u, rd.Y[i] - Math.cos(H) * u, rd.z[i] + rd.crossZ(q, u)); } }
        for (const site of HwyFx.sites) {
          const c = site.corr, o = HwyFx.outer(c, site.s), t = site.inf.type;
          if (t === 'rest') for (let a = -228; a <= 228; a += 6) for (const u of [o.u + 8, o.u + 30, o.u + 55, o.u + 77]) { const p = HwyFx.P(c, o.s + a, u, o.dz + 0.05); chk('rest', p[0], p[1], p[2]); }
          else if (t !== 'jct') { const z0 = HwyFx.P(c, o.s, o.u, o.dz)[2] + 0.03; for (let v = 8; v < HwyFx.TOLL.vRoad - 6; v += 5) for (const a of v > 110 && v < 150 ? [-16, -8, 0, 8, 12] : [-7, 0, 7]) { const p = HwyFx.P(c, o.s + a, o.u + v, 0); chk('toll', p[0], p[1], z0); } }
        }
        for (const G of HwyFx.jx || []) {
          for (let t = G.t0; t <= G.t1; t += 7) for (const w of [-13, -5, 5, 13]) { const p = HwyFx.W(G, t, w); chk('cross', p[0], p[1], HwyFx.zX(G, t)); }
          for (const D of G.dirs) for (const [k, P] of [['loop', D.loop.pts.slice(3, D.loopEnd)], ['outer', D.onP.pts.slice(D.onStart, -2)]]) for (let i = 0; i + 1 < P.length; i++) { const p = P[i], q = P[i + 1]; for (let f = 0; f < 1; f += 0.125) for (const w of [-4, 0, 4]) chk(k, lerp(p.x + p.dy * w, q.x + q.dy * w, f), lerp(p.y - p.dx * w, q.y - q.dx * w, f), lerp(p.z, q.z, f)); }
        }
        out[h] = Object.entries(N).map(([k, v]) => k + ' ' + v[1] + '/' + v[0] + (W[k] ? ' max+' + W[k].join('@') : '')).join('  ');
      }
      return out;
    }, seed);
    for (const h of [4, 8, 16]) { console.log('seed', seed, 'h' + h, r[h]); if (h === 4) for (const m of r[h].matchAll(/ (\d+)\/(\d+)/g)) if (m[1] / m[2] > 0.005) bad++; }
    await p.close();
  }));
  await b.close(); process.exit(bad ? 1 : 0);
})();
