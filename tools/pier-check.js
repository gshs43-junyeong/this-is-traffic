// 교각 · 주탑이 밑으로 지나는 길에 닿는지 — 배치 코드(clearAt)와 따로, 길마다 표본을 찍어 잰다.  node tools/pier-check.js [씨앗 ...]   (정적 서버 8765)
const { chromium } = require('playwright');
(async () => {
  const seeds = process.argv.slice(2).map(Number); if (!seeds.length) seeds.push(1, 2, 3, 4, 5, 6, 7, 8);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  let bad = 0;
  const one = async (seed) => {
    const p = await b.newPage({ viewport: { width: 300, height: 200 } });
    p.on('pageerror', (e) => { console.log('ERR', e.message); bad++; });
    await p.goto((process.env.URL || 'http://localhost:8765') + '/index.html'); await p.waitForTimeout(1000);
    const r = await p.evaluate(async (seed) => {
      App.cfg.seed = seed; App.rebuild(); await new Promise((r) => setTimeout(r, 900)); App.loop = () => {};
      const rd = App.road, hg = rd.hg, S = HwStatic, sc = S.sc, Q = [];
      // 길의 표본 — [x, y, z, 반폭]
      for (let i = 0; i < rd.n; i += 3) if (hg.dT[i] < 0) { const H = rd.H[i]; for (const [k, sg] of [[0, 1], [1, -1]]) { const a = hg.med[i], e = hg.edge[k][i], m = sg * (a + e) / 2; Q.push([rd.X[i] + Math.sin(H) * m, rd.Y[i] - Math.cos(H) * m, rd.z[i], (e - a) / 2, 0]); if (hg.rOut[k][i] > 0) { const c = sg * (hg.rIn[k][i] + hg.rOut[k][i]) / 2; Q.push([rd.X[i] + Math.sin(H) * c, rd.Y[i] - Math.cos(H) * c, rd.z[i] + hg.rDz[k][i], (hg.rOut[k][i] - hg.rIn[k][i]) / 2, 0]); } } }
      (HwyFx.jx || []).forEach((G, g) => {
        for (let t = G.t0; t <= G.t1; t += 5) for (const w of [-6.5, 6.5]) { const q = HwyFx.W(G, t, w); Q.push([q[0], q[1], HwyFx.zX(G, t), 5.5, 'x' + g]); }
        G.dirs.forEach((D, d) => { for (const [k, P] of [['l', D.loop.pts.slice(0, D.loopEnd)], ['o', D.onP.pts.slice(D.onStart)]]) for (let i = 0; i + 1 < P.length; i++) for (let f = 0; f < 1; f += 0.25) Q.push([lerp(P[i].x, P[i + 1].x, f), lerp(P[i].y, P[i + 1].y, f), lerp(P[i].z, P[i + 1].z, f), P[i].h + 1.2, k + g + d]); });
      });
      for (const site of HwyFx.sites) if (site.inf.type !== 'jct' && site.inf.type !== 'rest') { const o = HwyFx.outer(site.corr, site.s), z = HwyFx.P(site.corr, o.s, o.u, o.dz)[2]; for (let a = -520; a <= 520; a += 5) { const q = HwyFx.P(site.corr, o.s + a, o.u + HwyFx.TOLL.vRoad, 0); Q.push([q[0], q[1], z, 7.5, 'n']); } }
      const M = new Map(); for (const q of Q) { const k = Math.floor(q[0] / 20) + ',' + Math.floor(q[1] / 20); if (!M.has(k)) M.set(k, []); M.get(k).push(q); }
      const L = HwyFx.pierLog = []; S.sc = sc;
      for (let s = 0; s < rd.len - 1; s += 256) S.free(S.road1(s, Math.min(rd.len - 0.01, s + 256), 160, 8));
      for (const it of S.items) if (/^(jx|jr|br)/.test(it.key)) S.free(S.record(it.o || it.c, it.lod[0][1], () => { HwyFx.recBegin(sc); it.build(it.lod[0][1]); }));
      HwyFx.pierLog = null; const hit = [];
      for (const [x, y, r, top, own] of L) { let w = null; for (let a = -1; a < 2; a++) for (let c = -1; c < 2; c++) for (const q of M.get((Math.floor(x / 20) + a) + ',' + (Math.floor(y / 20) + c)) || []) { if (own === 'main' ? q[4] === 0 : q[4] === own) continue; if (q[2] > top - 1) continue; const d = Math.hypot(q[0] - x, q[1] - y) - q[3] - r; if (d < 0 && (!w || d < w[0])) w = [+d.toFixed(1), own, q[4], Math.round(x), Math.round(y)]; } if (w) hit.push(w); }
      const K = {}; for (const st of rd.structs) if (st.type === 'bridge') K[st.kind] = (K[st.kind] || 0) + 1;
      return { n: L.length, hit: hit.length, ex: hit.slice(0, 5), K };
    }, seed);
    console.log(r.hit ? 'NG' : 'OK', 'seed', seed, '기둥', r.n, '길에 닿음', r.hit, JSON.stringify(r.ex), JSON.stringify(r.K)); if (r.hit) bad++;
    await p.close();
  };
  for (let i = 0; i < seeds.length; i += 4) await Promise.all(seeds.slice(i, i + 4).map(one));
  await b.close(); process.exit(bad ? 1 : 0);
})();
