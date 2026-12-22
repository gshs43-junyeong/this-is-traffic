/* =============================================================================
   shell.js — 세 화면이 같이 쓰는 껍데기: 아이콘 · 화면 고르기 · 설정 서랍 접기 · 미끄럼 막대 · 밤 색
   화면마다의 동작(ui.js · cmain.js · pmain.js)보다 먼저 읽혀 HTML 을 다듬어 둔다.
   ========================================================================== */
'use strict';

const Shell = {
  /* 24 × 24 선 그림 — <i data-i="이름"></i> 자리에 들어간다 */
  ICON: {
    play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>', pause: '<path d="M8 5v14M16 5v14" stroke-width="3.4"/>',
    gear: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.3"/><circle cx="9" cy="17" r="2.3"/>',
    wheel: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2"/><path d="M3.7 10.8 10 11.6M20.3 10.8 14 11.6M12 14v6.4"/>',
    rear: '<path d="M4 17v-4.6l2-5.2h12l2 5.2V17zM4 12.4h16M6 17v2.2M18 17v2.2"/><path d="M7 14.7h1.6M15.4 14.7H17"/>',
    top: '<rect x="8" y="3.5" width="8" height="17" rx="3"/><path d="M8.6 8.6h6.8M8.6 15.6h6.8"/>',
    eye: '<path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.7"/>',
    orbit: '<path d="M12 3v18M3 12h18M12 3l-2.4 2.6M12 3l2.4 2.6M12 21l-2.4-2.6M12 21l2.4-2.6M3 12l2.6-2.4M3 12l2.6 2.4M21 12l-2.6-2.4M21 12l-2.6 2.4"/>',
    auto: '<path d="M8 21 10.4 3M16 21 13.6 3"/><path d="M12 5v2.4M12 11v2.6M12 17.4V20"/>',
    crash: '<path d="M12 3.4 21.6 20H2.4z"/><path d="M12 9.6v4.6M12 17.2v.1"/>',
    jam: '<rect x="3" y="9.5" width="5" height="6" rx="1.4"/><rect x="9.5" y="9.5" width="5" height="6" rx="1.4"/><rect x="16" y="9.5" width="5" height="6" rx="1.4"/><path d="M3 19h18"/>',
    night: '<path d="M19.5 14.4A8 8 0 0 1 9.6 4.5a8 8 0 1 0 9.9 9.9z"/>', flow: '<path d="M4 18V9M9.3 18V5M14.6 18v-7M20 18v-4" stroke-width="3"/>',
    signal: '<rect x="8" y="2.5" width="8" height="19" rx="2.5"/><circle cx="12" cy="7" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="12" cy="17" r="1.5"/>',
    wave: '<path d="M2.5 15c2.4 0 2.4-6 4.8-6s2.4 6 4.8 6 2.4-6 4.8-6 2.4 6 4.6 6"/>',
    pen: '<path d="M4 20l1-4.4L16.6 4l3.4 3.4L8.4 19z M14 6.6 17.4 10"/>', x: '<path d="M5.5 5.5l13 13M18.5 5.5l-13 13"/>', down: '<path d="M5.5 9l6.5 6.5L18.5 9"/>', up: '<path d="M5.5 15.5 12 9l6.5 6.5"/>',
    left: '<path d="M15 5l-7 7 7 7"/>', right: '<path d="M9 5l7 7-7 7"/>', plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', turn: '<path d="M6 20V9.5a5.5 5.5 0 0 1 11 0V17M13 13.5l4 4 4-4"/>', tilt: '<path d="M4 19h16M6 15 18 5M18 5h-5M18 5v5"/>',
    undo: '<path d="M8 5 4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3"/>', redo: '<path d="M16 5l4 4-4 4M20 9H10a6 6 0 0 0 0 12h3"/>', point: '<path d="M6 3l12 9.4-5.4.8L16 20l-2.6 1.2-3.2-6.6L6 18z"/>', road: '<path d="M8 21 10 3M16 21 14 3M12 5v3M12 11v3M12 17v3"/>', bld: '<path d="M5 21V6l8-3v18M13 9h6v12M3 21h18M8 9h2M8 13h2M8 17h2M16 13v.1M16 17v.1"/>', erase: '<path d="M9 20h11M4.5 14.5 13 6l5.5 5.5L11 19H8z"/>',
    heat: '<path d="M12 3c1 4 5 5.6 5 10.4A5 5 0 0 1 12 19a5 5 0 0 1-5-5.2c0-2.6 1.6-3.7 2.2-5.6 1.6.8 2 1.9 2.2 3C12.700 9 12.700 6 12 3z"/>', tour: '<rect x="3" y="7" width="12" height="10" rx="2"/><path d="M15 11l6-3v8l-6-3z"/>', enter: '<path d="M13 4h6v16h-6M4 12h10M10 8l4 4-4 4"/>', exit: '<path d="M11 4H5v16h6M9 12h11M16 8l4 4-4 4"/>', wrench: '<path d="M14.500 6.500a4 4 0 0 1 5-3l-2.600 2.600 1 2 2 1 2.600-2.600a4 4 0 0 1-5.400 4.400L8.500 19.500a2.100 2.100 0 0 1-3-3l8.600-8.600z"/>',
    sound: '<path d="M4 9.500v5h3.500L12 18.500v-13L7.500 9.500zM15.500 9a4 4 0 0 1 0 6M18 6.500a7.600 7.600 0 0 1 0 11"/>', help: '<path d="M8.500 9a3.500 3.500 0 1 1 5 3.200c-1 .5-1.500 1.100-1.500 2.300M12 18.200v.1"/>', list: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  },
  svg(n) { return `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${this.ICON[n] || ''}</svg>`; },
  icons(root) { for (const e of (root || document).querySelectorAll('i[data-i]')) e.outerHTML = this.svg(e.dataset.i); },
  /** 아이콘은 두고 글자만 바꾼다 */
  label(el, text) { if (!el) return; const t = el.querySelector('.t'); if (!t) el.textContent = text; else if (t.textContent !== text) t.textContent = text; },
  swap(el, icon) { const s = el && el.querySelector('svg.i'); if (s && el.dataset.ic !== icon) { s.outerHTML = this.svg(icon); el.dataset.ic = icon; } },
  /** 판 색 변수 — 캔버스 도표가 같은 색을 쓴다 */
  col(k) { const c = this._c || (this._c = {}); return c[k] || (c[k] = getComputedStyle(document.body).getPropertyValue('--' + k).trim()); },
  phone() { return innerWidth <= 760; },
  /** 캔버스를 화면 크기 · 화소 밀도에 맞춘다. 그리는 쪽은 css px 로 쓴다 */
  fit(cv, h) {
    const d = Math.min(devicePixelRatio || 1, 2), W = cv.clientWidth || 300, H = h || cv.clientHeight || 62, w = Math.round(W * d), hh = Math.round(H * d);
    if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; }
    const ctx = cv.getContext('2d'); ctx.setTransform(d, 0, 0, d, 0, 0); ctx.clearRect(0, 0, W, H);
    return { ctx, W, H };
  },
  /** 작은 꺾은선 — L: [값 함수, 색 이름, 꼭대기 값] */
  lines(cv, a, L) {
    if (!cv.clientWidth) return;
    const { ctx, W, H } = this.fit(cv);
    ctx.strokeStyle = this.col('hair'); ctx.lineWidth = 1; ctx.beginPath(); for (const y of [0.5, H / 2, H - 0.5]) { ctx.moveTo(0, y); ctx.lineTo(W, y); } ctx.stroke();
    if (a.length < 2) return;
    for (const [f, c, top] of L) { ctx.strokeStyle = this.col(c); ctx.lineWidth = 1.8; ctx.lineJoin = 'round'; ctx.beginPath(); a.forEach((p, i) => { const x = i / (a.length - 1) * W, y = H - 2 - Math.max(0, Math.min(1, f(p) / top)) * (H - 5); if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.stroke(); }
  },
  /** 고른 것 상자의 머리 — 상자 속은 자주 다시 짜이므로 닫기는 상자에 한 번만 건다 */
  head(t) { return `<h3 class="hd">${t}<button class="xs" aria-label="닫기">${this.svg('x')}</button></h3>`; },
  onX(box, fn) { box.addEventListener('pointerdown', (e) => { if (e.target.closest('.xs')) { e.preventDefault(); fn(); } }); },
  /** 캔버스 크기가 바뀌면 다시 그린다 (서랍이 열리며 넓어지는 동안 그린 그림이 늘어나 보였다) */
  redraw(ids, fn) { if (!window.ResizeObserver) return; const o = new ResizeObserver(() => fn()); for (const i of ids) o.observe(document.getElementById(i)); },
  /** ★ 닫을 때 초점을 거둔다 — 숨은 막대에 초점이 남으면 글쇠를 그 막대가 먹어 운전이 안 된다 */
  drawer(on) {
    const P = document.getElementById('panel'); if (!on && P.contains(document.activeElement)) document.activeElement.blur();
    P.classList.toggle('on', on); document.body.classList.toggle('drawer', on);
  },

  init() {
    const page = document.body.classList.contains('city') ? 'city' : document.body.classList.contains('park') ? 'park' : 'hwy';
    for (const n of document.querySelectorAll('.switch')) n.innerHTML = [['hwy', 'index.html', '고속도로'], ['city', 'city.html', '도시'], ['park', 'parking.html', '주차장']].map(([k, u, t]) => `<a href="${u}"${k === page ? ' class="on" aria-current="page"' : ''}>${t}</a>`).join('');
    // 설정의 제목(.sect) 아래 묶음을 접을 수 있게 — 첫 묶음만 펴 둔다
    for (const box of document.querySelectorAll('[data-folds]')) {
      let first = true;
      for (const h of [...box.querySelectorAll(':scope > .sect')]) {
        const d = document.createElement('details'), s = document.createElement('summary'), inn = document.createElement('div');
        d.className = 'fold'; inn.className = 'in'; d.open = first || h.hasAttribute('data-open'); first = false; s.innerHTML = h.innerHTML + this.svg('down');
        let n = h.nextElementSibling; while (n && !n.classList.contains('sect')) { const q = n.nextElementSibling; inn.appendChild(n); n = q; }
        d.append(s, inn); h.replaceWith(d);
        for (const b of s.querySelectorAll('button')) inn.prepend(b);
      }
    }
    // 넉넉한 화면에서는 자세한 수치까지 펴 둔다
    if (innerWidth > 1100 && innerHeight > 700) for (const d of document.querySelectorAll('.more')) d.open = true;
    // 설명은 물음표를 눌렀을 때만 — 다 펴 두면 막대 몇 개를 찾으려고 한참 내려가야 했다
    for (const h of document.querySelectorAll('.fld .hint')) {
      const f = h.closest('.fld'), l = f.querySelector('label'), q = document.createElement('button');
      q.type = 'button'; q.className = 'q'; q.textContent = '?'; q.setAttribute('aria-label', '설명'); q.setAttribute('aria-expanded', 'false');
      l.insertBefore(q, l.querySelector('.val')); h.hidden = true;
      q.addEventListener('click', (e) => { e.preventDefault(); h.hidden = !h.hidden; q.setAttribute('aria-expanded', String(!h.hidden)); });
    }
    this.icons(); if (/[?&]perf/.test(location.search)) document.body.classList.add('perf');
    const fill = (e) => { const lo = +e.min || 0, hi = +e.max || 100; e.style.setProperty('--p', (e.value - lo) / (hi - lo) * 100 + '%'); };
    // 값을 코드로 넣어도 막대가 따라오게 value 를 감싼다
    const V = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    for (const e of document.querySelectorAll('input[type=range]')) { Object.defineProperty(e, 'value', { configurable: true, get() { return V.get.call(this); }, set(v) { V.set.call(this, v); fill(this); } }); e.addEventListener('input', () => fill(e)); fill(e); }
    for (const b of document.querySelectorAll('[data-key]')) { b.title = (b.title || b.textContent.trim()) + ` (${b.dataset.key})`; }
    // 눌러 쓴 단추에 초점이 남으면 Space(급제동 · 일시정지)가 그 단추를 다시 누른다
    document.addEventListener('click', (e) => { const b = e.detail && e.target.closest('button, .tab, summary'); if (b) b.blur(); });
    // 아래 붙은 판의 높이 — 그 위에 얹히는 것들이 이 값으로 자리를 잡는다
    for (const [id, v] of [['dash', '--dh'], ['dock', '--ck'], ['bar', '--bh'], ['editBar', '--eh']]) { const e = document.getElementById(id); if (e && window.ResizeObserver) new ResizeObserver(() => document.body.style.setProperty(v, Math.round(e.offsetHeight) + 'px')).observe(e); }
    { const h = document.getElementById('hud'); if (h && window.ResizeObserver) new ResizeObserver(() => this.fitBar()).observe(h); if (document.fonts) document.fonts.ready.then(() => this.fitBar()); }
    // 탭
    for (const t of document.querySelectorAll('.tab')) t.addEventListener('click', () => this.tab(t.dataset.tab));
    // 서랍 밖을 누르면 닫지 않는다 — 화면을 보며 조절하려고 둔 서랍이다. 휴대폰에서는 머리를 끌어내려 닫는다
    const P = document.getElementById('panel'), H = P && P.querySelector('.phead'); let y0 = null;
    if (H) { H.addEventListener('touchstart', (e) => { y0 = e.touches[0].clientY; }, { passive: true }); H.addEventListener('touchend', (e) => { if (y0 != null && e.changedTouches[0].clientY - y0 > 70 && innerWidth <= 760) { const x = P.querySelector('.x'); if (x) x.click(); } y0 = null; }); }
  },
  /** 아래 단추 줄이 화면보다 길면 글자 · 가운데 배속 · 고르기를 차례로 뺀다 */
  fitBar() {
    const b = document.getElementById('bar'); if (!b) return;
    b.classList.remove('d1', 'd2', 'd3', 'd4', 'd5'); if (this.phone()) return;
    for (const c of ['d1', 'd2', 'd3', 'd4', 'd5']) { if (b.scrollWidth <= b.clientWidth + 1) return; b.classList.add(c); }
  },
  tab(k) {
    for (const x of document.querySelectorAll('.tab')) x.classList.toggle('on', x.dataset.tab === k);
    for (const x of document.querySelectorAll('.tabpage')) x.classList.toggle('on', x.dataset.page === k);
    const P = document.getElementById('panel'); P.classList.toggle('wide', k === 'ana'); const f = P.querySelector('.pfoot'); if (f) f.hidden = k !== 'set'; const b = P.querySelector('.pbody'); if (b) b.scrollTop = 0;
    if (this.onTab) this.onTab(k);
  },
};
Shell.init();
