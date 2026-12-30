// 고속도로 땅 검사 — 그려지는 격자(4 · 8 · 16 m) 높이가 노면을 덮는 자리를 센다.  node tools/ground-check.js [씨앗 ...]   (정적 서버 8765 · CITY=100 으로 도시 비율 지정)
const { chromium } = require('playwright');
(async () => {
  const seeds = process.argv.slice(2).map(Number); if (!seeds.length) seeds.push(1, 2, 3, 4, 5, 6);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  let bad = 0;
  await Promise.all(seeds.map(async (seed) => {
    const p = await b.newPage({ viewport: { width: 300, height: 200 } });
    p.on('pageerror', (e) => { console.log('ERR', e.message); bad++; });
    p.on('console', (m) => { if (m.type() === 'error' && m.text().startsWith('[')) { console.log('ERR', m.text().slice(0, 200)); bad++; } });      // safe() 가 삼킨 그리기 오류
    await p.goto((process.env.URL || 'http://localhost:8765') + '/index.html'); await p.waitForTimeout(1200);
    const r = await p.evaluate(async ([seed, city]) => {
      App.cfg.seed = seed; if (city) App.cfg.cityShare = +city; App.rebuild(); await new Promise((r) => setTimeout(r, 1200));
      const rd = App.road, hg = rd.hg, out = {};
      for (const h of [4, 8, 16]) {
        const berm = Math.max(3, h * 0.95), M = new Map(), g = (i, j) => { const k = i + ',' + j; let v = M.get(k); if (v === undefined) M.set(k, v = hg.zr(i * h, j * h, berm)); return v; };
        const mesh = (x, y) => { const fx = x / h, fy = y / h, i = Math.floor(fx), j = Math.floor(fy), u = fx - i, v = fy - j; const a = g(i, j), b = g(i + 1, j), c = g(i, j + 1), d = g(i + 1, j + 1);
          return ((i + j) & 1) ? (u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v)) : (u > v ? a + (b - a) * u + (d - b) * v : a + (d - c) * u + (c - a) * v); };
        const N = {}, W = {}, chk = (k, x, y, z) => { const e = mesh(x, y) - z; const q = N[k] || (N[k] = [0, 0]); q[0]++; if (e > 0) { q[1]++; if (!W[k] || e > W[k][0]) W[k] = [+e.toFixed(1), Math.round(x), Math.round(y)]; } };
        for (let i = 0; i < rd.n; i += 5) { if (hg.dT[i] > -3) continue; const H = rd.H[i]; for (const u of [-hg.edge[1][i], -hg.edge[1][i] / 2, hg.edge[0][i] / 2, hg.edge[0][i]]) if (Math.abs(u) > hg.med[i]) { const q = { e: rd.e[i], med: hg.med[i] }; chk('main', rd.X[i] + Math.sin(H) * u, rd.Y[i] - Math.cos(H) * u, rd.z[i] + rd.crossZ(q, u)); } }
        for (const site of HwyFx.sites) {
          const t = site.inf.type; if (t !== 'rest' && !site.toll) continue;
          const F = site.fx, K = HwyFx.frame(site), at = (k, a, v) => { const p = K.P(a, v, 0); chk(k, p[0], p[1], p[2]); }, strip = (k, P) => { for (const p of P) for (const w of [-3, 0, 3]) chk(k, p.x + p.dy * w, p.y - p.dx * w, p.z); };
          if (t === 'rest') { for (let a = -122; a <= 122; a += 6) for (const v of [12, 30, 55, Math.abs(a) > 110 ? 62 : 77]) at('rest', a, v); strip('entry', F.ent.pts); strip('entry', F.ext.pts); }
          else { const T = HwyFx.TOLL, G = HwyFx.tollGeom(); for (let v = HwyFx.TV; v < T.vRoad - 8; v += 5) for (const f of [-0.95, -0.5, 0, 0.5, 0.95]) at('toll', f * G.half(v, f), v); const nat = site.G.nat; for (let a = nat.a0; a <= nat.a1; a += 7) for (const v of [T.vRoad - 7, T.vRoad, T.vRoad + 7]) { const p = K.P(a, v, nat.z(a)); chk('road', p[0], p[1], p[2]); } }
        }
        for (const G of HwyFx.jx || []) {
          for (let t = G.t0; t <= G.t1; t += 7) for (const f of [-0.95, -0.4, 0.4, 0.95]) { const w = f * HwyFx.xW(G, t, Math.sign(f)); const p = HwyFx.W(G, t, w); chk('cross', p[0], p[1], HwyFx.zX(G, t)); }
          for (const { pts: P } of G.strips) for (let i = 0; i + 1 < P.length; i++) { const p = P[i], q = P[i + 1]; for (let f = 0; f < 1; f += 0.125) for (const w of [-3, 0, 3.6]) chk(G.form, lerp(p.x + p.dy * w, q.x + q.dy * w, f), lerp(p.y - p.dx * w, q.y - q.dx * w, f), lerp(p.z, q.z, f)); }
        }
        out[h] = Object.entries(N).map(([k, v]) => k + ' ' + v[1] + '/' + v[0] + (W[k] ? ' max+' + W[k].join('@') : '')).join('  ');
      }
      return out;
    }, [seed, process.env.CITY]);
    for (const h of [4, 8, 16]) { console.log('seed', seed, 'h' + h, r[h]); if (h === 4) for (const m of r[h].matchAll(/ (\d+)\/(\d+)/g)) if (m[1] / m[2] > 0.005) bad++; }
    await p.close();
  }));
  await b.close(); process.exit(bad ? 1 : 0);
})();
