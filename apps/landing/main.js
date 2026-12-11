// Yuklab olish havolalari — faqat shu yerni o‘zgartiring.
// GitHub Releases ishlatsangiz, URL'larni to‘liq manzilga almashtiring.
// Internetda (Vercel) fayllar GitHub Releases'dan olinadi; lokal serverda downloads/ papkasidan.
const RELEASE_BASE = 'https://github.com/asadbek17-devuz/gooma-releases/releases/download/v0.1.0/';
const FILE_BASE = /^(localhost|127\.0\.0\.1|192\.168\.|10\.)/.test(location.hostname) || false ? 'downloads/' : RELEASE_BASE;
const DOWNLOADS = {
  version: '0.1.0',
  linuxAppImage: FILE_BASE + 'gooma-0.1.0-x86_64.AppImage',
  linuxTar: FILE_BASE + 'gooma-0.1.0-x64.tar.gz',
  linuxDeb: FILE_BASE + 'gooma-0.1.0-amd64.deb',
  linuxRpm: FILE_BASE + 'gooma-0.1.0-x86_64.rpm',
  windowsExe: FILE_BASE + 'gooma-setup-0.1.0.exe',
  windowsZip: FILE_BASE + 'gooma-0.1.0-win-x64.zip',
  android: FILE_BASE + 'gooma-0.1.0-android.apk',
  // Qaysi fayllar tayyor ekanini belgilang (false = "Tez orada")
  available: { linuxAppImage: true, linuxTar: true, linuxDeb: true, linuxRpm: false, windowsExe: true, windowsZip: true, android: true },
  // Ixtiyoriy SHA-256 (kalit = yuqoridagi nom). Bo‘sh bo‘lsa ko‘rsatilmaydi.
  sha256: { /* linuxDeb: '...' */ },
  // Hajmlar (MB)
  sizes: { linuxAppImage: 118, linuxTar: 112, linuxDeb: 93, linuxRpm: null, windowsExe: 106, windowsZip: 137, android: 26 },
};

(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const D = DOWNLOADS;

  // Versiya
  $$('[data-version]').forEach(e => (e.textContent = D.version));
  $('#hero-meta').textContent = 'Bepul · lokal ishlaydi';
  $('#dl-sub').textContent = `gooma v${D.version} — o‘zingizga mosini tanlang.`;

  // ===== Yuklab olish: OS tablari =====
  const fname = k => D[k].split('/').pop();
  const dlOk = k => D.available[k] && D[k];
  const rpmOk = !!dlOk('linuxRpm');
  const NPM = 'npm i -g @anthropic-ai/claude-code';
  const claudeReq = [
    { t: 'Node.js (LTS) o‘rnating — faqat claude CLI uchun kerak. Keyin CLI ni o‘rnating:', code: NPM },
    { t: 'Terminalda kirish:', code: 'claude' },
  ];
  const fileOf = (key, label, note) => ({ key, label, note });
  const linuxRun = k => ({ t: 'Ishga tushiring:', code: `chmod +x ${fname(k)} && ./${fname(k)}` });
  const PANELS = {
    fedora: {
      tab: 'Fedora', title: 'Fedora', sub: 'Fedora va RPM asosidagi tizimlar (x86_64)',
      blocks: [{
        files: rpmOk ? [fileOf('linuxRpm', '.rpm yuklab olish'), fileOf('linuxAppImage', 'AppImage')] : [fileOf('linuxAppImage', 'AppImage yuklab olish', '.rpm tez orada')],
        steps: rpmOk
          ? [{ t: 'Paketni yuklab oling va papkasida terminal oching.' }, { t: 'O‘rnating:', code: `sudo dnf install ./${fname('linuxRpm')}` }, { t: 'Ilovalar menyusidan gooma ni oching.' }]
          : [{ t: 'AppImage faylini yuklab oling va papkasida terminal oching.' }, linuxRun('linuxAppImage'), { t: 'Keyingi safar shu fayl ustiga ikki marta bosish kifoya.' }],
      }],
      reqs: [
        { t: 'PostgreSQL 14+ o‘rnating va ishga tushiring:', code: 'sudo dnf install postgresql-server && sudo postgresql-setup --initdb && sudo systemctl enable --now postgresql' },
        ...claudeReq,
      ],
    },
    ubuntu: {
      tab: 'Ubuntu / Debian', title: 'Ubuntu / Debian', sub: 'Ubuntu, Debian, Linux Mint va hosilalari (amd64)',
      blocks: [{
        files: [fileOf('linuxDeb', '.deb yuklab olish'), fileOf('linuxAppImage', 'AppImage')],
        steps: [{ t: '.deb faylini yuklab oling va papkasida terminal oching.' }, { t: 'O‘rnating:', code: `sudo apt install ./${fname('linuxDeb')}` }, { t: 'Ilovalar menyusidan gooma ni oching.' }],
      }],
      reqs: [{ t: 'PostgreSQL 14+ o‘rnating:', code: 'sudo apt install postgresql' }, ...claudeReq],
    },
    linux: {
      tab: 'Boshqa Linux', title: 'Boshqa Linux', sub: 'Arch, openSUSE va boshqa distributivlar (x86_64)',
      blocks: [{
        files: [fileOf('linuxAppImage', 'AppImage yuklab olish'), fileOf('linuxTar', '.tar.gz arxiv')],
        steps: [{ t: 'AppImage ni yuklab oling va ishga tushiring:', code: `chmod +x ${fname('linuxAppImage')} && ./${fname('linuxAppImage')}` },
          { t: 'Yoki arxivni oching va ichidagi gooma faylini ishga tushiring:', code: `tar -xzf ${fname('linuxTar')}` }],
      }],
      reqs: [{ t: 'PostgreSQL 14+ ni distributivingiz paket menejeri orqali o‘rnating va xizmatni yoqing (masalan, Arch: pacman -S postgresql).' }, ...claudeReq],
    },
    windows: {
      tab: 'Windows', title: 'Windows', sub: 'Windows 10 va yangiroq, 64-bit',
      blocks: [{
        files: [fileOf('windowsExe', 'O‘rnatuvchini yuklab olish (.exe)'), fileOf('windowsZip', 'Portativ .zip', 'o‘rnatmasdan ishlaydi')],
        steps: [{ t: 'gooma-setup-0.1.0.exe ni ishga tushiring.' }, { t: 'Agar “Windows protected your PC” chiqsa: “More info” → “Run anyway” ni bosing.' }, { t: 'Next → Install ni bosing, so‘ng gooma ni oching.' }],
      }],
      reqs: [
        { t: 'PostgreSQL 14+ o‘rnatuvchisi:', link: ['postgresql.org/download/windows', 'https://www.postgresql.org/download/windows/'] },
        { t: 'Node.js LTS (claude CLI uchun):', link: ['nodejs.org', 'https://nodejs.org'] },
        { t: 'PowerShell da claude CLI ni o‘rnating:', code: NPM },
        { t: 'PowerShell da kiring:', code: 'claude' },
      ],
    },
    phone: {
      tab: 'Telefon', title: 'Telefon', sub: 'Android va iPhone — kompyuterdagi gooma bilan juftlanadi',
      blocks: [
        { h: 'Android', files: [fileOf('android', 'APK yuklab olish')], steps: [
          { t: 'APK ni telefonga yuklab oling va oching; so‘ralsa “Noma’lum manbalardan o‘rnatish” ga ruxsat bering.' },
          { t: 'Kompyuterda gooma ni oching: Sozlamalar → Telefon.' },
          { t: 'Telefon ilovasida QR kodni skanerlang. Ikkala qurilma bir xil Wi-Fi tarmog‘ida bo‘lsin.' }] },
        { h: 'iPhone', steps: [
          { t: 'Kompyuterda Sozlamalar → Telefon bo‘limidagi juftlash havolasini Safari da oching.' },
          { t: 'Ulashish tugmasi → “Bosh ekranga qo‘shish” ni bosing.' }] },
      ],
      reqs: [{ t: 'Telefon uchun alohida server kerak emas; kompyuterda gooma ishlab turishi kerak.' }],
    },
  };
  const ORDER = ['fedora', 'ubuntu', 'linux', 'windows', 'phone'];

  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const icon = id => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true'); const u = document.createElementNS('http://www.w3.org/2000/svg', 'use'); u.setAttribute('href', '#' + id); s.appendChild(u); return s; };

  const copyText = async text => {
    try { await navigator.clipboard.writeText(text); return true; } catch (_) { /* fallback */ }
    const ta = el('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
    document.body.appendChild(ta); ta.select(); let ok = false;
    try { ok = document.execCommand('copy'); } catch (_) { ok = false; }
    ta.remove(); return ok;
  };
  const codeLine = text => {
    const w = el('div', 'cline'), pre = el('pre'), c = el('code', null, text); pre.appendChild(c);
    const b = el('button', 'cbtn', 'Nusxalash'); b.type = 'button'; b.setAttribute('aria-label', 'Buyruqni nusxalash');
    let t;
    b.addEventListener('click', async () => {
      const ok = await copyText(text); b.textContent = ok ? 'Nusxalandi' : 'Nusxalab bo‘lmadi'; b.classList.toggle('ok', ok);
      clearTimeout(t); t = setTimeout(() => { b.textContent = 'Nusxalash'; b.classList.remove('ok'); }, 1800);
    });
    w.append(pre, b); return w;
  };
  const stepList = steps => {
    const ol = el('ol', 'steps');
    steps.forEach(s => { const li = el('li'); li.appendChild(el('span', null, s.t)); if (s.code) li.appendChild(codeLine(s.code)); if (s.link) { li.append(' '); const a = el('a', null, s.link[0]); a.href = s.link[1]; a.target = '_blank'; a.rel = 'noopener noreferrer'; li.appendChild(a); } ol.appendChild(li); });
    return ol;
  };
  const fileBlock = (files) => {
    const pbox = el('div', 'files');
    files.forEach((f, i) => {
      const ok = dlOk(f.key), size = D.sizes && D.sizes[f.key];
      const a = el('a', i === 0 ? 'btn primary lg' : 'btn ghost');
      if (ok) { a.href = D[f.key]; a.setAttribute('download', ''); } else { a.setAttribute('aria-disabled', 'true'); a.tabIndex = -1; a.classList.add('off'); }
      a.append(icon('i-down'), document.createTextNode(f.label + (size ? ` · ${size} MB` : '')));
      const row = el('div', 'frow'); row.appendChild(a);
      if (f.note) row.appendChild(el('span', 'fnote', f.note));
      const sha = D.sha256 && D.sha256[f.key];
      if (sha) { const s = el('div', 'sha'); s.appendChild(el('span', null, 'SHA-256: ')); s.appendChild(el('code', null, sha)); const b = el('button', 'cbtn', 'Nusxalash'); b.type = 'button'; b.addEventListener('click', async () => { const r = await copyText(sha); b.textContent = r ? 'Nusxalandi' : 'Nusxalab bo‘lmadi'; setTimeout(() => (b.textContent = 'Nusxalash'), 1800); }); s.appendChild(b); row.appendChild(s); }
      pbox.appendChild(row);
    });
    return pbox;
  };

  const tabsEl = $('#ostabs'), ind = $('#ostab-ind'), pbox = $('#ospanel-box');
  const tabBtns = {};
  ORDER.forEach(k => {
    const b = el('button', 'ostab', PANELS[k].tab); b.type = 'button'; b.id = 'tab-' + k; b.setAttribute('role', 'tab'); b.setAttribute('aria-controls', 'panel-' + k); b.setAttribute('aria-selected', 'false'); b.tabIndex = -1;
    tabsEl.appendChild(b); tabBtns[k] = b;
  });
  const panels = {};
  ORDER.forEach(k => {
    const P = PANELS[k], p = el('div', 'ospanel'); p.id = 'panel-' + k; p.setAttribute('role', 'tabpanel'); p.setAttribute('aria-labelledby', 'tab-' + k); p.hidden = true;
    const card = el('div', 'card dl-card');
    card.append(el('h3', null, P.title), el('p', 'sub', P.sub));
    P.blocks.forEach(bl => {
      const sec = el('div', 'dl-block');
      if (bl.h) sec.appendChild(el('h4', null, bl.h));
      if (bl.files) sec.appendChild(fileBlock(bl.files));
      sec.appendChild(stepList(bl.steps)); card.appendChild(sec);
    });
    const rq = el('div', 'dl-block dl-req'); rq.appendChild(el('h4', null, k === 'phone' ? 'Eslatma' : 'Talablar (bir martalik)')); rq.appendChild(stepList(P.reqs)); card.appendChild(rq);
    p.appendChild(card); pbox.appendChild(p); panels[k] = p;
  });

  let curOs = null;
  const moveInd = (animate = true) => {
    const b = tabBtns[curOs]; if (!b) return;
    if (!animate) ind.style.transition = 'none';
    ind.style.width = b.offsetWidth + 'px'; ind.style.transform = `translateX(${b.offsetLeft}px)`;
    if (!animate) { ind.offsetWidth; ind.style.transition = ''; }
  };
  const selectTab = (k, focus, scroll = true) => {
    if (!PANELS[k]) return;
    curOs = k;
    ORDER.forEach(x => { const on = x === k; tabBtns[x].setAttribute('aria-selected', on); tabBtns[x].tabIndex = on ? 0 : -1; panels[x].hidden = !on; });
    if (focus) tabBtns[k].focus();
    moveInd(!!ind.style.width);
    if (scroll) { const w = tabsEl.parentNode, b = tabBtns[k]; w.scrollTo({ left: b.offsetLeft - (w.clientWidth - b.offsetWidth) / 2, behavior: reducedMotion() ? 'auto' : 'smooth' }); }
  };
  function reducedMotion() { return matchMedia('(prefers-reduced-motion: reduce)').matches; }
  ORDER.forEach(k => tabBtns[k].addEventListener('click', () => selectTab(k)));
  tabsEl.addEventListener('keydown', e => {
    const i = ORDER.indexOf(curOs); let n = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') n = (i + 1) % ORDER.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') n = (i - 1 + ORDER.length) % ORDER.length;
    else if (e.key === 'Home') n = 0; else if (e.key === 'End') n = ORDER.length - 1;
    if (n >= 0) { e.preventDefault(); selectTab(ORDER[n], true); }
  });
  addEventListener('resize', () => moveInd(false));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => moveInd(false));

  // OS aniqlash
  const ua = navigator.userAgent || '';
  const plat = (navigator.userAgentData?.platform || navigator.platform || '');
  let os = null;
  if (/Android/i.test(ua) || /iPhone|iPad|iPod/i.test(ua)) os = 'phone';
  else if (/Windows/i.test(ua + ' ' + plat)) os = 'windows';
  else if (/Fedora/i.test(ua)) os = 'fedora';
  else if (/Ubuntu|Debian|Mint/i.test(ua)) os = 'ubuntu';
  else if (/Linux|X11/i.test(ua + ' ' + plat)) os = 'linux';
  const isAndroid = /Android/i.test(ua);

  selectTab(os || 'ubuntu', false, false);
  moveInd(false);

  // Hero tugmalari
  const heroDl = $('#hero-dl'), heroOther = $('#hero-other');
  const heroMap = {
    fedora: ['Fedora uchun yuklab olish', rpmOk ? 'linuxRpm' : 'linuxAppImage'],
    ubuntu: ['Ubuntu uchun yuklab olish', 'linuxDeb'],
    linux: ['Linux uchun yuklab olish', 'linuxAppImage'],
    windows: ['Windows uchun yuklab olish', 'windowsExe'],
    phone: [isAndroid ? 'Android uchun yuklab olish' : 'iPhone uchun ko‘rsatma', isAndroid ? 'android' : null],
  };
  if (os && heroMap[os]) {
    const [label, key] = heroMap[os];
    $('span', heroDl).textContent = label; heroDl.classList.add('is-os');
    if (key && dlOk(key)) { heroDl.href = D[key]; heroDl.setAttribute('download', ''); }
    else heroDl.addEventListener('click', () => selectTab(os, false, true));
  }
  heroDl.addEventListener('click', () => { if (!heroDl.hasAttribute('download')) selectTab(os || curOs); });
  heroOther.addEventListener('click', () => { if (os) selectTab(os, false, true); });

  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Menyu
  const burger = $('#burger'), menu = $('#menu');
  const setMenu = o => {
    menu.classList.toggle('open', o);
    burger.setAttribute('aria-expanded', o);
    burger.setAttribute('aria-label', o ? 'Menyuni yopish' : 'Menyuni ochish');
  };
  burger.addEventListener('click', () => setMenu(!menu.classList.contains('open')));
  $$('a', menu).forEach(a => a.addEventListener('click', () => setMenu(false)));
  addEventListener('keydown', e => { if (e.key === 'Escape' && menu.classList.contains('open')) { setMenu(false); burger.focus(); } });

  // Skrinshot tablari
  const tabs = $$('.tabs [role=tab]'), shots = $$('.shot'), title = $('#win-title'), panel = $('#shotpanel');
  let cur = 0, timer;
  const show = i => {
    shots.forEach((s, k) => s.classList.toggle('active', k === i));
    tabs.forEach((t, k) => { t.setAttribute('aria-selected', k === i); t.tabIndex = k === i ? 0 : -1; });
    panel.setAttribute('aria-labelledby', 'tab' + i);
    title.textContent = shots[i].dataset.title; cur = i;
    const cp = $('#shotcap'); if (cp) cp.textContent = shots[i].dataset.cap || '';
  };
  tabs.forEach((t, i) => {
    t.addEventListener('click', () => { show(i); clearInterval(timer); });
    t.addEventListener('keydown', e => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (d) { const n = (i + d + tabs.length) % tabs.length; show(n); tabs[n].focus(); clearInterval(timer); }
    });
  });
  show(0);
  if (!reduce) timer = setInterval(() => show((cur + 1) % shots.length), 5000);

  // Hero video
  const vid = $('#demo'), vt = $('#vtoggle'), big = $('#bigplay'), frame = $('#hero-frame');
  let userPaused = reduce;
  const sync = () => {
    const paused = vid.paused;
    vt.setAttribute('aria-pressed', paused);
    vt.setAttribute('aria-label', paused ? 'Videoni ijro etish' : 'Videoni to‘xtatish');
    big.hidden = !(paused && userPaused);
  };
  const play = () => { const p = vid.play(); if (p && p.catch) p.catch(() => { userPaused = true; sync(); }); };
  if (reduce) { vid.removeAttribute('autoplay'); vid.pause(); }
  vt.addEventListener('click', () => { if (vid.paused) { userPaused = false; play(); } else { userPaused = true; vid.pause(); } sync(); });
  big.addEventListener('click', () => { userPaused = false; play(); });
  vid.addEventListener('play', sync); vid.addEventListener('pause', sync);
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(es => es.forEach(e => {
      if (!e.isIntersecting && !vid.paused) vid.pause();
      else if (e.isIntersecting && vid.paused && !userPaused) play();
    }), { threshold: .25 }).observe(frame);
  }
  sync();

  // Perspektiva tiltni scrollda tekislash
  const stage = $('#stage');
  if (!reduce) {
    let raf = 0;
    const upd = () => { raf = 0; const t = Math.max(0, 1 - scrollY / (innerHeight * .55)); stage.style.setProperty('--tilt', t.toFixed(3)); };
    addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(upd); }, { passive: true });
    upd();
  } else stage.style.setProperty('--tilt', 0);

  // Jamoa skrolleri
  const team = $('#team'), tp = $('#tprev'), tn = $('#tnext');
  const upArr = () => { tp.disabled = team.scrollLeft < 8; tn.disabled = team.scrollLeft + team.clientWidth >= team.scrollWidth - 8; };
  const step = () => (team.querySelector('.role').offsetWidth + 18) * 2;
  tp.addEventListener('click', () => team.scrollBy({ left: -step(), behavior: reduce ? 'auto' : 'smooth' }));
  tn.addEventListener('click', () => team.scrollBy({ left: step(), behavior: reduce ? 'auto' : 'smooth' }));
  team.addEventListener('scroll', upArr, { passive: true }); addEventListener('resize', upArr); upArr();

  // FAQ — silliq ochilish/yopilish (bir vaqtda bittasi ochiq)
  const faqs = $$('.faq');
  const dur = reduce ? 0 : 380, ease = 'cubic-bezier(.22,.8,.3,1)';
  const anim = (d, open) => {
    const body = $('.faq-b', d);
    if (d._a) d._a.cancel();
    if (open) {
      d.open = true; d.classList.add('is-open');
      const h = body.scrollHeight;
      d._a = body.animate([{ height: '0px', opacity: 0 }, { height: h + 'px', opacity: 1 }], { duration: dur, easing: ease });
      d._a.onfinish = () => { d._a = null; };
    } else {
      d.classList.remove('is-open');
      const h = body.offsetHeight;
      d._a = body.animate([{ height: h + 'px', opacity: 1 }, { height: '0px', opacity: 0 }], { duration: dur, easing: ease });
      d._a.onfinish = () => { d.open = false; d._a = null; };
    }
  };
  faqs.forEach(d => {
    d.classList.toggle('is-open', d.open);
    $('summary', d).addEventListener('click', e => {
      e.preventDefault();
      const willOpen = !d.classList.contains('is-open');
      if (willOpen) faqs.forEach(o => { if (o !== d && o.classList.contains('is-open')) anim(o, false); });
      anim(d, willOpen);
    });
  });

  // Sarlavha so‘zlarini ajratish (kirish animatsiyasi uchun)
  (() => {
    const h = $('h1'); let i = 0;
    const split = node => {
      [...node.childNodes].forEach(n => {
        if (n.nodeType === 3) {
          const frag = document.createDocumentFragment();
          n.textContent.split(/(\s+)/).forEach(t => {
            if (!t) return;
            if (/^\s+$/.test(t)) frag.append(' ');
            else { const w = document.createElement('span'); w.className = 'w'; w.style.setProperty('--i', i++); w.textContent = t; frag.append(w); }
          });
          n.replaceWith(frag);
        } else if (n.nodeType === 1) split(n);
      });
    };
    split(h);
  })();

  // Robotlarga faza
  $$('.role .robot').forEach((r, i) => r.style.setProperty('--r', i));

  // Paydo bo‘lish animatsiyasi (stagger --i)
  $$('main h2, main .sub-h').forEach(e => e.classList.add('reveal'));
  $$('.bento, .tl, .secl, .dls, .dl-stack, .req, .faqs, .team').forEach(g => {
    [...g.children].forEach((c, i) => { c.classList.add('reveal'); c.style.setProperty('--i', i); });
  });
  $$('.stage, .tabs, .req-h, .shield-card').forEach(e => e.classList.add('reveal'));
  const els = $$('.reveal');
  const markDone = e => setTimeout(() => e.classList.add('done'), 1300 + (parseFloat(e.style.getPropertyValue('--i')) || 0) * 90);
  if ('IntersectionObserver' in window && !reduce) {
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); markDone(e.target); io.unobserve(e.target); } }), { threshold: .12 });
    els.forEach(e => io.observe(e));
  } else els.forEach(e => e.classList.add('in', 'done'));

  // Raqamlar sanash
  const counters = $$('[data-count]');
  const runCount = el => {
    const to = +el.dataset.count, t0 = performance.now(), d = 1500;
    const f = t => { const k = Math.min(1, (t - t0) / d), e = 1 - Math.pow(1 - k, 4); el.textContent = Math.round(to * e); if (k < 1) requestAnimationFrame(f); };
    requestAnimationFrame(f);
  };
  if (!reduce && 'IntersectionObserver' in window) {
    counters.forEach(c => (c.textContent = '0'));
    const co = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { runCount(e.target); co.unobserve(e.target); } }), { threshold: .6 });
    counters.forEach(c => co.observe(c));
  }

  // Sarlavha (header) holati
  const nav = $('#nav');
  const navUpd = () => nav.classList.toggle('scrolled', scrollY > 12);
  addEventListener('scroll', navUpd, { passive: true }); navUpd();

  // Scroll-spy
  const links = $$('.menu a[href^="#"]:not(.btn)');
  const secs = links.map(a => $(a.getAttribute('href'))).filter(Boolean);
  const spy = () => {
    const y = scrollY + innerHeight * .35; let cur = null;
    [...secs, $('#yuklab-olish')].forEach(s => { if (s.offsetTop <= y) cur = s.id; });
    links.forEach(a => { const on = a.getAttribute('href') === '#' + cur; a.classList.toggle('active', on); on ? a.setAttribute('aria-current', 'true') : a.removeAttribute('aria-current'); });
  };
  addEventListener('scroll', spy, { passive: true }); addEventListener('resize', spy); spy();

  // Timeline chizig‘i scrollga bog‘liq
  const tl = $('.tl'), items = $$('.tl li');
  const tlUpd = () => {
    const r = tl.getBoundingClientRect(), mid = innerHeight * .6;
    tl.style.setProperty('--p', Math.max(0, Math.min(1, (mid - r.top) / r.height)).toFixed(4));
    items.forEach(li => { const n = $('.num', li).getBoundingClientRect(); if (n.top + n.height / 2 < mid) li.classList.add('reached'); else li.classList.remove('reached'); });
  };
  if (reduce) items.forEach(li => li.classList.add('reached'));
  else { addEventListener('scroll', tlUpd, { passive: true }); addEventListener('resize', tlUpd); tlUpd(); }

  // Bento: kursor nuri + 3D tilt
  if (!reduce && matchMedia('(hover:hover) and (pointer:fine)').matches) {
    $$('.bento .b').forEach(c => {
      c.classList.add('tilt');
      c.addEventListener('pointermove', e => {
        const r = c.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
        c.style.setProperty('--mx', x + 'px'); c.style.setProperty('--my', y + 'px');
        c.style.setProperty('--ry', ((x / r.width - .5) * 7).toFixed(2) + 'deg');
        c.style.setProperty('--rx', ((.5 - y / r.height) * 7).toFixed(2) + 'deg');
      });
      c.addEventListener('pointerleave', () => { c.style.setProperty('--rx', '0deg'); c.style.setProperty('--ry', '0deg'); });
    });
  }

  // Jamoa skrolleri o‘zi sekin suriladi (foydalanuvchi tegsa to‘xtaydi)
  if (!reduce) {
    let drift = true, vis = false, pos = 0, dir = 1;
    const stop = () => { if (!drift) return; drift = false; team.classList.remove('drifting'); };
    ['pointerenter', 'touchstart', 'wheel', 'focusin', 'pointerdown'].forEach(ev => team.addEventListener(ev, stop, { passive: true }));
    [tp, tn].forEach(b => b.addEventListener('click', stop));
    new IntersectionObserver(es => es.forEach(e => (vis = e.isIntersecting)), { threshold: .3 }).observe(team);
    team.classList.add('drifting');
    const loop = () => {
      if (!drift) return;
      if (vis && !document.hidden) {
        const max = team.scrollWidth - team.clientWidth;
        if (max > 0) { pos = Math.max(0, Math.min(max, pos + dir * .45)); if (pos >= max || pos <= 0) dir = -dir; team.scrollLeft = pos; }
      } else pos = team.scrollLeft;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  // Hero zarrachalari (ekrandan chiqsa to‘xtaydi)
  const cv = $('#fx');
  if (!reduce && cv.getContext) {
    const g = cv.getContext('2d'), hero = $('#top'); let W = 0, H = 0, run = false, ps = [];
    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    const size = () => { W = hero.clientWidth; H = hero.clientHeight; cv.width = W * dpr; cv.height = H * dpr; g.setTransform(dpr, 0, 0, dpr, 0, 0);
      const n = Math.round(Math.min(46, W / 28)); ps = Array.from({ length: n }, () => ({ x: Math.random() * W, y: Math.random() * H, r: .8 + Math.random() * 1.8, v: .12 + Math.random() * .3, a: .15 + Math.random() * .45, o: Math.random() * 6.28, c: Math.random() < .7 ? '255,90,31' : '244,239,230' })); };
    const frame = t => {
      if (!run) return;
      g.clearRect(0, 0, W, H);
      ps.forEach(p => { p.y -= p.v; if (p.y < -4) { p.y = H + 4; p.x = Math.random() * W; }
        const x = p.x + Math.sin(t / 1800 + p.o) * 14; g.fillStyle = `rgba(${p.c},${(p.a * (.6 + .4 * Math.sin(t / 900 + p.o))).toFixed(3)})`; g.beginPath(); g.arc(x, p.y, p.r, 0, 6.283); g.fill(); });
      requestAnimationFrame(frame);
    };
    size(); addEventListener('resize', size);
    new IntersectionObserver(es => es.forEach(e => { const on = e.isIntersecting && !document.hidden; if (on && !run) { run = true; requestAnimationFrame(frame); } else if (!on) run = false; })).observe(hero);
  }

  // ===== Premium qatlam =====
  const visObs = (el, cb, th = .15) => { if (!('IntersectionObserver' in window)) { cb(true); return; } new IntersectionObserver(es => es.forEach(e => cb(e.isIntersecting)), { threshold: th }).observe(el); };
  const sleepMs = ms => new Promise(r => setTimeout(r, ms));
  const mkGate = el => { let vis = false, ws = []; visObs(el, v => { vis = v; if (v) { ws.forEach(f => f()); ws = []; } }, .25); return async () => { while (!(vis && !document.hidden)) await new Promise(r => { ws.push(r); setTimeout(r, 600); }); }; };

  // Marquee
  (() => {
    const t = $('#trust'), box = t.parentNode;
    t.insertAdjacentHTML('beforeend', t.innerHTML); [...t.children].slice(t.children.length / 2).forEach(c => c.setAttribute('aria-hidden', 'true'));
    visObs(box, v => box.classList.toggle('on', v && !reduce), .01);
  })();

  // Suzuvchi chiplar parallaksi
  (() => {
    if (reduce || !matchMedia('(hover:hover) and (pointer:fine)').matches) return;
    const hero = $('#top'); let raf = 0, nx = 0, ny = 0, on = true;
    visObs(hero, v => (on = v), .01);
    hero.addEventListener('pointermove', e => {
      if (!on || raf) return; nx = e.clientX / innerWidth - .5; ny = e.clientY / innerHeight - .5;
      raf = requestAnimationFrame(() => { raf = 0; stage.style.setProperty('--mx', nx.toFixed(3)); stage.style.setProperty('--my', ny.toFixed(3)); });
    });
  })();

  // Terminal
  (() => {
    const box = $('#termb'), root = $('#term');
    const gate = mkGate(root);
    const sl = async ms => { await gate(); await sleepMs(ms); await gate(); };
    const add = (cls, html) => { const d = document.createElement('div'); d.className = 'tl-line ' + cls; d.innerHTML = html; box.appendChild(d); while (box.children.length > 40) box.firstChild.remove(); return d; };
    const todos = ['Sahifa maketi', 'Tugmalar va amallar', 'Dizayn va rang', 'Testlar'];
    const full = () => {
      box.innerHTML = '';
      add('t-u', '<b>&gt;</b>oddiy kalkulyator sahifa qil');
      add('t-pm', '<span class="tag">PM</span>Qaysi turdagi kalkulyator kerak?');
      add('t-opt sel', '1. Oddiy (+ − × ÷)  (tavsiya)'); add('t-opt', '2. Ilmiy'); add('t-opt', '3. Tarix bilan');
      add('t-u', '<b>&gt;</b>1');
      add('t-hd', 'Vazifalar (4/4)');
      todos.forEach(t => add('t-todo ok', '<i></i>' + t));
      add('t-tool', '<b>●</b> <span class="tag fe">FE-1</span><em>Write</em><span>(index.html)</span>');
      add('t-tool', '<b>●</b> <span class="tag qa">QA-1</span><em>Bash</em><span>(npm test)</span>');
      add('t-done', 'Tayyor! Kalkulyator sahifasi 3 fayl, 12 test o‘tdi.');
    };
    if (reduce) { full(); return; }
    const type = async (el, txt, d = 38) => { for (const ch of txt) { el.firstChild.nextSibling ? 0 : 0; el.querySelector('.tx').textContent += ch; await sl(d); } };
    const run = async () => {
      for (;;) {
        box.innerHTML = '';
        const u = add('t-u', '<b>&gt;</b><span class="tx"></span><i class="t-cur"></i>');
        await sl(500); await type(u, 'oddiy kalkulyator sahifa qil'); u.querySelector('.t-cur').remove(); await sl(700);
        add('t-pm', '<span class="tag">PM</span>Qaysi turdagi kalkulyator kerak?'); await sl(450);
        const o = [add('t-opt', '1. Oddiy (+ − × ÷)  (tavsiya)'), add('t-opt', '2. Ilmiy'), add('t-opt', '3. Tarix bilan')]; await sl(900);
        o[0].classList.add('sel'); await sl(700);
        const u2 = add('t-u', '<b>&gt;</b><span class="tx"></span><i class="t-cur"></i>'); await type(u2, '1', 120); u2.querySelector('.t-cur').remove(); await sl(700);
        add('t-hd', 'Vazifalar'); const td = todos.map(t => add('t-todo', '<i></i>' + t)); await sl(700);
        add('t-tool', '<b>●</b> <span class="tag fe">FE-1</span><em>Write</em><span>(index.html)</span>'); await sl(500); td[0].classList.add('ok'); await sl(500);
        add('t-tool', '<b>●</b> <span class="tag fe">FE-1</span><em>Write</em><span>(app.js)</span>'); await sl(500); td[1].classList.add('ok'); await sl(500);
        add('t-tool', '<b>●</b> <span class="tag fe">FE-1</span><em>Write</em><span>(style.css)</span>'); await sl(500); td[2].classList.add('ok'); await sl(500);
        add('t-tool', '<b>●</b> <span class="tag qa">QA-1</span><em>Bash</em><span>(npm test)</span>'); await sl(900); td[3].classList.add('ok'); await sl(600);
        add('t-done', 'Tayyor! Kalkulyator sahifasi: 3 fayl, 12 test o‘tdi.'); await sl(4200);
      }
    };
    run();
  })();

  // Agentlar bilan suhbat
  (() => {
    const A = [
      { n: 'PM', c: '#FF5A1F', q: 'Ro‘yxatga kirish ham kerakmi?', a: 'Ha, taklif: login va parol. Boshlaymi? Arxitektorga reja beraman.' },
      { n: 'FE-1', c: '#7C9CFF', q: 'tugmani kattaroq va to‘q sariq qil', a: 'Tayyor. Write(src/Button.tsx) — o‘lcham 48px, rang #FF5A1F.' },
      { n: 'BE-1', c: '#FFB020', q: 'katalog API qayerda qoldi?', a: 'Katalog API va sxema tayyor, to‘lov integratsiyasiga o‘tdim.' },
      { n: 'QA-1', c: '#3DD6B0', q: 'savat testlari o‘tdimi?', a: '12 tadan 12 test o‘tdi. Xato topilmadi.' },
    ];
    const pills = $('#mpills'), cb = $('#mchatb'), fld = $('#mfield'), root = $('#mchat');
    const gate = mkGate(root); let id = 0, cur = 0;
    A.forEach((a, i) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'mp'; b.setAttribute('role', 'tab'); b.style.setProperty('--c', a.c); b.innerHTML = '<i></i>@' + a.n; b.addEventListener('click', () => go(i)); pills.appendChild(b); });
    const bub = (cls, h) => { const d = document.createElement('div'); d.className = 'bub ' + cls; d.innerHTML = h; cb.appendChild(d); return d; };
    const sel = i => { [...pills.children].forEach((b, k) => b.setAttribute('aria-selected', k === i)); fld.textContent = '@' + A[i].n; fld.style.color = A[i].c; fld.style.background = A[i].c + '24'; };
    const show = i => { sel(i); cb.innerHTML = ''; bub('me', '<span class="mn">@' + A[i].n + '</span>' + A[i].q); bub('ag', '<span class="who" style="color:' + A[i].c + '">' + A[i].n + '</span>' + A[i].a); };
    const go = async i => {
      const my = ++id; cur = i; sel(i); cb.innerHTML = '';
      if (reduce) { show(i); return; }
      const w = async ms => { await gate(); await sleepMs(ms); return my === id; };
      if (!await w(300)) return; bub('me', '<span class="mn">@' + A[i].n + '</span>' + A[i].q);
      if (!await w(900)) return; const t = bub('ag', '<span class="who" style="color:' + A[i].c + '">' + A[i].n + '</span>...');
      if (!await w(1000)) return; t.innerHTML = '<span class="who" style="color:' + A[i].c + '">' + A[i].n + '</span>' + A[i].a;
      if (!await w(4200)) return; go((i + 1) % A.length);
    };
    go(0);
  })();

  // Limit o‘lchagich
  (() => {
    const c = $('.b9'), n = $('#gnum'); if (!c) return;
    if (reduce) return;
    n.textContent = '0';
    visObs(c, v => { if (!v || c.dataset.ran) return; c.dataset.ran = 1; const t0 = performance.now(); const f = t => { const k = Math.min(1, (t - t0 - 200) / 1800); n.textContent = Math.round(45 * (1 - Math.pow(1 - Math.max(0, k), 3))); if (k < 1) requestAnimationFrame(f); }; requestAnimationFrame(f); }, .4);
  })();
})();
