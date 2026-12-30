/* ══════════════════════════════════════════════════════════════
   Ronak — mobile regression suite
   ──────────────────────────────────────────────────────────────
   Every check here exists because something broke in the real
   world first, on a real phone, and was reported. It lives in the
   repo rather than in a scratch directory because the whole point
   is that it can be re-run after any change.

     node test/mobile.js            (serve the repo on :8099 first)

   Requires playwright. Chromium path is overridable with
   PW_CHROME=/path/to/chrome.
   ══════════════════════════════════════════════════════════════ */
const { chromium } = require('playwright');
const URL = process.env.PSYCH_URL || 'http://127.0.0.1:8099/index.html';
const BASE = URL.replace(/index\.html$/, '');
/* The pinned path is the browser that ships in the dev container. On CI —
   and on anyone else's machine — it does not exist, and Playwright's own
   resolution is right. Explicit PW_CHROME still wins over both. */
const LOCAL_CHROME = '/opt/pw-browsers/chromium-1194/chrome-linux/chrome';
const EXE = process.env.PW_CHROME
  || (require('fs').existsSync(LOCAL_CHROME) ? LOCAL_CHROME : null);

let FAILS = [];
const fail = m => { FAILS.push(m); console.log('   \x1b[31m✗\x1b[0m ' + m); };
const ok   = m => console.log('   \x1b[32m✓\x1b[0m ' + m);
const head = m => console.log('\n\x1b[1m' + m + '\x1b[0m');
/* The sections do not depend on each other, so they can be run a few at a
   time, side by side: ONLY=4,16 node test/mobile.js. Without ONLY every one
   of them runs, which is what CI does and what counts. 12, the list of
   uncaught exceptions, always runs. */
const ONLY = (process.env.ONLY || '').split(',').map(x=>x.trim()).filter(Boolean);
const section = title => {
  if (ONLY.length && !ONLY.includes(title.split('.')[0])) return false;
  head(title);
  return true;
};
/* the opening now plays once per visit (a tab session), so "seen" also
   has to mark this visit as opened */
const seen = ()=>{ ['psych-seen-overture','psych-seen-tour','psych-seen-intro']
                     .forEach(k=>localStorage.setItem(k,'2'));
                   sessionStorage.setItem('ronak-visit-opened','1'); };

/* The primer sits between tapping a screener and question one, once per
   instrument. Tests that walk questions have to get past it — and must
   assert it appeared, because a silently-missing primer would otherwise
   let a question loop "pass" by finding no questions at all. */
async function pastPrimer(p, label){
  const shown = await p.evaluate(()=> {
    const el = document.getElementById('primer');
    return !!el && !el.hidden;
  });
  if (shown) { await p.evaluate(()=>document.getElementById('primerStart').click());
               await p.waitForTimeout(250); }
  else if (label) fail(`${label}: primer did not appear before question one`);
  return shown;
}

/* Endorsing the self-harm item interrupts the questionnaire before the next
   question and before any score — that is the point of it. Anything walking
   a PHQ-9 with non-zero answers has to step through it, and should assert it
   appeared, because a safety step that silently stops appearing is exactly
   the regression worth failing on. */
async function pastSafeNow(p, label){
  const shown = await p.evaluate(()=>{
    const el = document.getElementById('safeNow');
    return !!el && !el.hidden;
  });
  if(shown){
    await p.evaluate(()=>document.getElementById('safeNowGo').click());
    await p.waitForTimeout(260);
  } else if(label) fail(`${label}: the self-harm item did not interrupt`);
  return shown;
}

/* WCAG contrast of an element against whatever is actually painted behind it.
   Two things this gets right that the first version did not, and both of them
   let a real bug through:

   1. color-mix() and other modern values come back from getComputedStyle as
      `color(srgb 0.98 0.97 0.96 / 0.86)` — components 0-1, not 0-255. Parsing
      those as bytes made #FAF8F5 read as very nearly black, so a nav bar whose
      text and background were the SAME COLOUR scored 16.25:1 and passed.
   2. A background with alpha does not hide what is behind it. Stopping at the
      first non-transparent layer ignores the blend, which is exactly what a
      frosted bar is. Composite down until opaque instead. */
const CR = `(sel)=>{
  const parse=s=>{
    const m=(s||'').match(/-?\\d*\\.?\\d+(e-?\\d+)?/gi);
    if(!m) return null;
    const n=m.map(Number);
    const scaled=/^color\\(/i.test(s.trim());        /* color(srgb ...) is 0-1 */
    const a=n.length>3?n[3]:1;
    return {r:scaled?n[0]*255:n[0], g:scaled?n[1]*255:n[1], b:scaled?n[2]*255:n[2], a};
  };
  const over=(f,b)=>({r:f.r*f.a+b.r*(1-f.a), g:f.g*f.a+b.g*(1-f.a),
                      b:f.b*f.a+b.b*(1-f.a), a:1});
  const lin=c=>{c/=255;return c<=0.03928?c/12.92:Math.pow((c+0.055)/1.055,2.4);};
  const lum=c=>0.2126*lin(c.r)+0.7152*lin(c.g)+0.0722*lin(c.b);
  const bgOf=el=>{
    const layers=[];
    for(let n=el;n;n=n.parentElement){
      const c=parse(getComputedStyle(n).backgroundColor);
      if(c&&c.a>0) layers.push(c);
      if(c&&c.a>=1) break;
    }
    let out={r:255,g:255,b:255,a:1};
    for(let i=layers.length-1;i>=0;i--) out=over(layers[i],out);
    return out;
  };
  const el=document.querySelector(sel); if(!el)return null;
  let fg=parse(getComputedStyle(el).color); if(!fg)return null;
  if(fg.a<1) fg=over(fg,bgOf(el));
  const a=lum(fg), b=lum(bgOf(el));
  const hi=Math.max(a,b),lo=Math.min(a,b);
  return Math.round(((hi+0.05)/(lo+0.05))*100)/100;}`;

/* Anything that pushes the document wider than the screen. Elements inside a
   deliberate horizontal scroller, and the off-screen skip link, are exempt.

   So is decoration that is BOTH hidden from assistive technology AND clipped
   by an ancestor — the rising sun, the shooting star, the check-in scenes.
   They are drawn larger than their frames on purpose (a sun half under the
   horizon, a scene cropped to the card like a photograph), so their boxes
   run past the screen edge while nothing of them can be seen there or
   scrolled to. The exemption is deliberately that narrow: anything a person
   can read, or a screen reader can reach, is still checked wherever it is,
   and scrollW below still fails the page outright if the document itself
   gets one pixel wider than the screen. */
const OVERFLOW = `(()=>{
  const vw=document.documentElement.clientWidth,out=[];
  for(const el of document.querySelectorAll('body *')){
    const cs=getComputedStyle(el);
    if(cs.display==='none'||cs.visibility==='hidden')continue;
    const r=el.getBoundingClientRect();
    if(!r.width&&!r.height)continue;
    if(el.classList.contains('skip')||r.right<0)continue;
    if(r.right<=vw+1&&r.left>=-1)continue;
    let sc=el.parentElement,inScroll=false;
    while(sc&&sc!==document.body){const o=getComputedStyle(sc).overflowX;
      if(o==='auto'||o==='scroll'){inScroll=true;break;}sc=sc.parentElement;}
    if(inScroll)continue;
    if(el.closest('[aria-hidden="true"]')){
      let cl=el.parentElement,clipped=false;
      while(cl&&cl!==document.body){const o=getComputedStyle(cl).overflowX;
        if(o==='hidden'||o==='clip'){clipped=true;break;}cl=cl.parentElement;}
      if(clipped)continue;
    }
    out.push((el.id?'#'+el.id:el.tagName)+' '+Math.round(r.width)+'w');
  }
  return {scrollW:document.documentElement.scrollWidth,vw,over:out.slice(0,4)};})()`;

(async () => {
  const b = await chromium.launch(EXE ? { executablePath: EXE } : {});
  const phone = extra => ({ viewport:{width:390,height:844}, isMobile:true, hasTouch:true, ...extra });
  /* Wait until something is true in the page, polling through evaluate.
     Not page.waitForFunction: Playwright 1.47 (the version CI pins) rebuilds
     its predicate inside the page with eval, once per animation frame, and
     the pages' content security policy (v40) rightly refuses that, so every
     poll became an uncaught page error. evaluate runs the function itself. */
  const waitIn = async (p, fn, arg, timeout = 3000) => {
    const end = Date.now() + timeout;
    while(Date.now() < end){
      if(await p.evaluate(fn, arg).catch(()=>false)) return true;
      await p.waitForTimeout(50);
    }
    return false;
  };

  /* ── the guard that was missing ──
     The speaker button on every question threw a ReferenceError on every
     tap, in every language, for as long as it existed — `currentLang` was
     never declared. Nothing here caught it, because nothing here was
     listening for an uncaught exception outside the two places that
     deliberately break the page. So every page this suite opens now
     reports its own exceptions, and any of them fails the run. This one
     listener is worth more than all the feature checks below it. */
  const PAGE_ERRORS = [];
  const _newContext = b.newContext.bind(b);
  b.newContext = async (...a) => {
    const ctx = await _newContext(...a);
    const _newPage = ctx.newPage.bind(ctx);
    ctx.newPage = async (...q) => {
      const pg = await _newPage(...q);
      pg.on('pageerror', e => PAGE_ERRORS.push(e.message));
      return pg;
    };
    return ctx;
  };

  /* A string one language does not have yet. All six are complete (23 holds
     that), so the fallback is tested by taking strings away as the file
     arrives. */
  const without = (p, lang, keys) => p.route(`**/i18n.${lang}.js*`, async r => {
    const res = await r.fetch();
    await r.fulfill({ response:res, body:(await res.text()) +
      `\n;Object.keys(window.I18N.${lang}.ui).forEach(k=>{ if(${keys}.test(k)) delete window.I18N.${lang}.ui[k]; });` });
  });

  /* 1 ── reflow: no sideways scrolling at any width or text size.
         Reported with a recording: menu links cut off, "Start →" sliced,
         "History" clipped to "Histo". WCAG 1.4.10. */
  if (section('1. REFLOW — 7 widths × 3 text sizes × menu open/closed'))
  {
    let bad = 0, n = 0;
    for (const open of [false,true])
    for (const scale of [1,1.15,1.35])
    for (const w of [320,360,375,390,412,414,430]) {
      const ctx = await b.newContext({ viewport:{width:w,height:844}, isMobile:true, hasTouch:true });
      const p = await ctx.newPage();
      await p.goto(URL);
      await p.evaluate(s=>{['psych-seen-overture','psych-seen-tour','psych-seen-intro'].forEach(k=>localStorage.setItem(k,'2'));
                           localStorage.setItem('psych-prefs',JSON.stringify({scale:s}));},scale);
      await p.goto(URL,{waitUntil:'networkidle'});
      await p.waitForTimeout(400);
      if (open) { await p.evaluate(()=>{const t=document.querySelector('nav.site .navtoggle');if(t)t.click();}); await p.waitForTimeout(300); }
      const m = await p.evaluate(OVERFLOW);
      n++;
      if (m.scrollW > m.vw+1 || m.over.length) { bad++;
        fail(`${w}px @${scale} menu-${open?'open':'shut'}: ${m.scrollW}>${m.vw} ${m.over.join(', ')}`); }
      await ctx.close();
    }
    if (!bad) ok(`all ${n} combinations reflow cleanly`);
  }

  /* 2 ── the opening sequence, including the states that broke it */
  if (section('2. OPENING SEQUENCE'))
  {
    const ctx = await b.newContext(phone()); const p = await ctx.newPage();
    const errs=[]; p.on('pageerror',e=>errs.push(e.message));

    // a device carrying flags from an older build must still be shown the new opening
    await p.goto(URL);
    await p.evaluate(()=>['psych-seen-overture','psych-seen-tour','psych-seen-intro'].forEach(k=>localStorage.setItem(k,'1')));
    await p.goto(URL,{waitUntil:'networkidle'});
    await p.waitForTimeout(700);
    let s = await p.evaluate(()=>!document.getElementById('overture').hidden);
    s?ok('a phone with old flags is shown the rebuilt opening'):fail('old flags still suppress the opening');

    // changing language mid-scene must replay it, not freeze it
    await p.waitForTimeout(2500);
    await p.evaluate(()=>{const bs=[...document.querySelectorAll('.ot-langs button')];
                          (bs.find(x=>x.textContent.trim()==='हिन्दी')||bs[1]).click();});
    await p.waitForTimeout(500);
    let r = await p.evaluate(()=>({lang:document.documentElement.lang,
                                   running:document.getElementById('otBar').classList.contains('run'),
                                   up:!document.getElementById('overture').hidden}));
    r.lang==='hi'?ok('language switches mid-scene'):fail('language did not switch');
    (r.running&&r.up)?ok('scene replays instead of freezing'):fail('scene froze on language change');
    await p.waitForTimeout(8000);
    r = await p.evaluate(()=>document.getElementById('otFigA').getAttribute('class'));
    /warmed/.test(r)?ok('plays through to the final beat'):fail('never reached the last beat: '+r);

    // hands off to the walkthrough, then the questions
    await p.waitForTimeout(2500);
    r = await p.evaluate(()=>!document.getElementById('tour').hidden);
    r?ok('walkthrough follows the scene'):fail('walkthrough did not open');
    for(let i=0;i<5;i++){ const n=await p.$('#tourNext'); if(n){await n.click(); await p.waitForTimeout(500);} }
    await p.waitForTimeout(600);
    r = await p.evaluate(()=>!document.getElementById('intro').hidden);
    r?ok('the three questions follow the walkthrough'):fail('questions never appeared');
    for(let i=0;i<3;i++){ const y=await p.$('#introYes'); if(y&&await y.isVisible()){await y.click(); await p.waitForTimeout(400);} }

    // and the reader is put back at the top, not left where the tour scrolled to
    await p.waitForTimeout(700);
    const land = await p.evaluate(()=>({y:Math.round(scrollY),
      card:Math.round(document.querySelector('#cardGrid .card').getBoundingClientRect().top)}));
    land.y<50?ok(`lands at the top (scrollY ${land.y}, first screener at y=${land.card})`)
             :fail(`lands mid-page at scrollY ${land.y} — headline and PHQ-4 off screen`);
    errs.length?fail('JS: '+[...new Set(errs)].join('; ')):ok('no JS errors through the whole sequence');
    await ctx.close();
  }

  /* 3 ── the opening must never block someone who came for a number */
  if (section('3. CRISIS PATH IS NEVER INTERRUPTED'))
  {
    const ctx = await b.newContext(phone()); const p = await ctx.newPage();
    await p.goto(BASE+'index.html#resources',{waitUntil:'networkidle'});
    await p.waitForTimeout(1500);
    const s = await p.evaluate(()=>['overture','tour','intro'].some(i=>!document.getElementById(i).hidden));
    !s?ok('a #resources deep link opens straight to the numbers'):fail('onboarding interrupted a deep link');
    await ctx.close();
  }

  /* 4 ── contrast, both themes and high contrast. The crisis strip was
         2.90:1 in dark mode; the No button was 1:1 in high contrast. */
  if (section('4. CONTRAST'))
  for (const [scheme,hc] of [['light',false],['dark',false],['light',true]]) {
    const ctx = await b.newContext(phone({colorScheme:scheme})); const p = await ctx.newPage();
    await p.goto(URL); await p.evaluate(seen);
    await p.goto(URL,{waitUntil:'networkidle'});
    if (hc) await p.evaluate(()=>document.documentElement.setAttribute('data-contrast','high'));
    await p.evaluate(()=>{ if(typeof introStart==='function') introStart(); });
    await p.waitForTimeout(500);
    const label = scheme + (hc?'+highcontrast':'');
    /* The nav's own controls were never in this list, which is how a
       settings button at 1.07:1 in dark mode survived. It holds the
       language switch — the control a reader who cannot read the page
       needs first — so it was invisible to exactly the person it is for. */
    for (const [sel,name] of [['.topstrip','crisis strip'],['.topstrip a.dial','helpline number'],
                              ['nav.site .brand','brand'],['nav.site .navtoggle','menu button'],
                              ['#setBtn','settings button'],
                              ['.intro-no','No button'],['.intro-yes','Yes button'],['.intro-card p','statement']]) {
      const v = await p.evaluate(`(${CR})(${JSON.stringify(sel)})`);
      if (v===null) continue;
      v>=4.5 ? ok(`${label}: ${name} ${v}:1`) : fail(`${label}: ${name} ${v}:1 (needs 4.5)`);
    }
    /* Pressed states are their own pairing: --marigold is a light gold in
       the normal themes and a dark gold under high contrast, so no single
       flipping token works on it. Measured open as well as shut. */
    await p.evaluate(()=>document.getElementById('setBtn').click());
    await p.waitForTimeout(300);
    const openC = await p.evaluate(`(${CR})('#setBtn')`);
    if (openC !== null) openC>=4.5 ? ok(`${label}: settings button while open ${openC}:1`)
                                   : fail(`${label}: settings button while open ${openC}:1 (needs 4.5)`);
    /* The language code sits INSIDE that button and carries its own colour,
       so the button passing says nothing about it. It was marigold on a
       marigold fill — 1:1, invisible — in both themes, on the control a
       reader who cannot read this page has to find first. */
    const openL = await p.evaluate(`(${CR})('#setLangCode')`);
    if (openL !== null) openL>=4.5 ? ok(`${label}: language code while open ${openL}:1`)
                                   : fail(`${label}: language code while open ${openL}:1 (needs 4.5)`);
    await ctx.close();
  }

  /* 5 ── a screener, end to end, plus the self-harm safety box */
  if (section('5. SCREENERS'))
  {
    const ctx = await b.newContext(phone()); const p = await ctx.newPage();
    const errs=[]; p.on('pageerror',e=>errs.push(e.message));
    await p.goto(URL); await p.evaluate(seen);
    await p.goto(URL,{waitUntil:'networkidle'}); await p.waitForTimeout(600);
    for (const id of ['phq4','phq9','gad7','who5','auditc']) {
      await p.evaluate(i=>startTest(i), id); await p.waitForTimeout(400);
      await pastPrimer(p, id);
      let n=0;
      for(let k=0;k<30;k++){
        if(await p.evaluate(()=>document.getElementById('view-results').classList.contains('active'))) break;
        const before=await p.evaluate(()=>current?current.idx:-1);
        const hit=await p.evaluate(()=>{const bs=[...document.querySelectorAll('#qcard .bigopts button')];
          if(!bs.length)return false; bs[bs.length-1].click(); return true;});
        if(!hit) break; n++;
        await p.waitForTimeout(280);
        /* worst answers endorse the self-harm item, which is meant to stop
           the questionnaire right there */
        if(id === 'phq9') await pastSafeNow(p, null);
        await waitIn(p, x=>document.getElementById('view-results').classList.contains('active')||
          (current&&current.idx!==x), before);
      }
      const r = await p.evaluate(()=>({done:document.getElementById('view-results').classList.contains('active'),
        safety:getComputedStyle(document.getElementById('safetyBox')).display!=='none'}));
      r.done?ok(`${id}: completes in ${n} taps${r.safety?'  [safety box shown]':''}`):fail(`${id}: never reached results`);
      if(id==='phq9'&&!r.safety) fail('PHQ-9 at worst answers did not raise the safety box');
      await p.evaluate(()=>{const a=[...document.querySelectorAll('.tabbar a')].find(x=>x.getAttribute('href')==='#home');if(a)a.click();});
      await p.waitForTimeout(300);
    }
    const hist=await p.evaluate(()=>JSON.parse(localStorage.getItem('psych-screener-history')||'[]').length);
    hist>=5?ok(`all ${hist} runs saved to history`):fail(`only ${hist} runs saved`);
    errs.length?fail('JS: '+[...new Set(errs)].join('; ')):ok('no JS errors');
    await ctx.close();
  }

  /* 6 ── the app must degrade, not die, when a file does not arrive.
         A blocked translation file used to throw and leave a blank page.
         It is i18n.en.js now rather than one 283KB i18n.js, and the retry
         moved into loadLang in the head — so this blocks every i18n.*.js
         to prove the split did not quietly drop the recovery with it. */
  if (section('6. DEGRADATION'))
  {
    const ctx = await b.newContext(phone()); const p = await ctx.newPage();
    const errs=[]; p.on('pageerror',e=>errs.push(e.message));
    let n=0;
    /* `*` after .js: the language files are requested as i18n.xx.js?v=N */
    await p.route('**/i18n.*.js*', r=>(++n===1)?r.abort():r.continue());
    await p.goto(URL,{waitUntil:'domcontentloaded'}); await p.waitForTimeout(2500);
    let s=await p.evaluate(()=>({cards:document.querySelectorAll('#cardGrid .card').length,
                                 panel:!!document.querySelector('.loadfail')}));
    (s.cards>0&&!s.panel)?ok('a dropped translation file recovers on retry'):fail('did not recover on retry');
    errs.length?fail('threw: '+errs.join('; ')):ok('no uncaught exception');
    await ctx.close();

    const ctx2 = await b.newContext(phone()); const p2 = await ctx2.newPage();
    const errs2=[]; p2.on('pageerror',e=>errs2.push(e.message));
    await p2.route('**/i18n.*.js*', r=>r.abort());
    await p2.goto(URL,{waitUntil:'domcontentloaded'}); await p2.waitForTimeout(2500);
    s=await p2.evaluate(()=>({panel:!!document.querySelector('.loadfail'),
                              tels:document.querySelectorAll('.topstrip a[href^="tel:"]').length}));
    s.panel?ok('a permanent failure explains itself instead of showing a blank page'):fail('blank page, no explanation');
    s.tels>=3?ok('helpline still callable when the strings never arrive'):fail('helpline lost');
    errs2.length?fail('threw: '+errs2.join('; ')):ok('no uncaught exception');
    await ctx2.close();
  }

  /* 7 ── offline is the project's stated promise */
  if (section('7. OFFLINE'))
  {
    const ctx = await b.newContext(phone({serviceWorkers:'allow'})); const p = await ctx.newPage();
    await p.goto(URL,{waitUntil:'networkidle'});
    await p.evaluate(()=>navigator.serviceWorker.ready.catch(()=>null));
    await p.waitForTimeout(2500);
    await ctx.setOffline(true);
    let reached=true;
    try { await p.goto(URL,{waitUntil:'domcontentloaded',timeout:15000}); } catch(e){ reached=false; }
    if(!reached) fail('OFFLINE: page did not load');
    else {
      await p.waitForTimeout(1200);
      const s=await p.evaluate(()=>({tel:!!document.querySelector('.topstrip a[href^="tel:"]'),
                                     cards:document.querySelectorAll('#cardGrid .card').length}));
      (s.tel&&s.cards>0)?ok(`offline: helpline dialable, ${s.cards} screeners available`)
                        :fail('offline: strip or screeners missing');

      /* The languages are six files now, fetched one at a time. That saves
         52KB on the critical path and introduces exactly one new way to
         break: if the service worker stops precaching all six, an installed
         copy silently loses the ability to change language with no signal —
         for the reader least able to work around it. So switch language
         with the network off and check the page actually came out in it. */
      await p.evaluate(()=>setLang('ta'));
      await p.waitForTimeout(1200);
      const sw = await p.evaluate(()=>({lang:document.documentElement.lang,
                                        h1:(document.querySelector('h1')||{}).textContent||''}));
      (sw.lang==='ta' && /[\u0B80-\u0BFF]/.test(sw.h1))
        ? ok('offline: language switches, page renders in Tamil')
        : fail(`offline: language switch failed (lang=${sw.lang}) — are all six in the SW ASSETS?`);
    }
    await ctx.close();
  }

  /* 8 ── layout shift. The nav used to render 229px then collapse to 64. */
  if (section('8. LAYOUT STABILITY'))
  {
    const ctx = await b.newContext(phone()); const p = await ctx.newPage();
    await p.goto(URL); await p.evaluate(seen);
    await p.goto(URL,{waitUntil:'networkidle'}); await p.waitForTimeout(2500);
    const cls = await p.evaluate(()=>new Promise(res=>{
      let t=0; new PerformanceObserver(l=>{for(const e of l.getEntries()) if(!e.hadRecentInput) t+=e.value;})
        .observe({type:'layout-shift',buffered:true});
      setTimeout(()=>res(Math.round(t*1000)/1000),300);}));
    cls<0.1?ok(`cumulative layout shift on load ${cls}`):fail(`layout shift ${cls} (good is under 0.1)`);
    await ctx.close();

    /* The same on a slow phone and a slow line, where the page is painted long
       before its scripts have run. It was only ever measured on a fast one:
       live, the words came in and Ooh's bubble then pushed them, and the whole
       valley, down the screen (0.25 in English, 0.75 in Tamil), and the
       helpline strip changed from English about a second after it appeared,
       its numbers moving to other lines (v42). */
    const slow = async (lang, scale, w, h) => {
      const ctx = await b.newContext(phone({ viewport:{ width:w, height:h }, serviceWorkers:'block' })), p = await ctx.newPage(), cdp = await ctx.newCDPSession(p);
      await p.addInitScript(([lang, scale]) => {
        ['psych-seen-overture','psych-seen-tour','psych-seen-intro'].forEach(k => localStorage.setItem(k, '2'));
        sessionStorage.setItem('ronak-visit-opened', '1'); localStorage.setItem('psych-prefs', JSON.stringify({ lang, scale }));
        const t = window.__t = { shift:0, frames:[] };
        new PerformanceObserver(l => l.getEntries().forEach(e => { if (!e.hadRecentInput) t.shift += e.value; })).observe({ type:'layout-shift', buffered:true });
        const f = () => {
          const strip = document.querySelector('.topstrip [data-i18n-tel], .topstrip [data-i18n="crisis"]'), h1 = document.getElementById('homeH1'), ooh = document.querySelector('.ooh-slot[data-ooh="home"]');
          if (strip && h1 && ooh) t.frames.push([/[\u0900-\u0D7F]/.test(strip.textContent), strip.querySelectorAll('a[href^="tel:"]').length, getComputedStyle(h1).visibility === 'visible' && !!h1.textContent.trim(), ooh.offsetHeight > 0]);
          if (t.frames.length < 2000) requestAnimationFrame(f);
        };
        f();
      }, [lang, scale]);
      await cdp.send('Network.enable'); await cdp.send('Network.emulateNetworkConditions', { offline:false, latency:150, downloadThroughput:2e5, uploadThroughput:9e4 });
      await cdp.send('Emulation.setCPUThrottlingRate', { rate:4 });
      await p.goto(URL, { waitUntil:'load', timeout:60000 }); await p.waitForTimeout(1500);
      const t = await p.evaluate(() => window.__t), wait = t.frames.findIndex(f => f[2]);
      const own = lang === 'en' ? 0 : t.frames.findIndex(f => f[0]);
      t.shift < 0.1 && wait >= 0 && t.frames.every(f => f[2] === f[3]) ? ok(`${lang} on a slow phone and line: the words and Ooh arrive in the same frame, and nothing moves (${t.shift.toFixed(3)})`)
        : fail(`${lang} on a slow phone and line: layout shift ${t.shift.toFixed(3)} (good is under 0.1); words without Ooh for ${t.frames.filter(f => f[2] !== f[3]).length} frame(s)`);
      own >= 0 && own < wait && t.frames.every(f => f[1] === 3) ? ok(`${lang}: the helplines are in that language before the page is, and can be called throughout`)
        : fail(`${lang}: the strip turned to the reader's language at frame ${own}, the page at frame ${wait}; fewest numbers to call ${Math.min(...t.frames.map(f => f[1]))}`);
      await ctx.close();
    };
    /* Home waits for its words under the night sky, but not for ever: the app
       may never come. With reduced motion, because there every animation is
       switched off and the first way out was one. */
    const never = async () => {
      const ctx = await b.newContext(phone({ serviceWorkers:'block', reducedMotion:'reduce' })), p = await ctx.newPage();
      await p.route('**/app.js*', r => r.abort()); await p.goto(URL, { waitUntil:'load' });
      const shown = () => p.evaluate(() => ['#heroSky .hs-copy', '#heroSky .kv', '#view-home > .wrap'].filter(q => getComputedStyle(document.querySelector(q)).visibility === 'visible').length);
      const early = await shown(); await p.waitForTimeout(8300); const late = await shown();
      early === 0 && late === 3 ? ok('if the app never arrives, home is shown all the same after eight seconds') : fail(`without app.js, ${early} of 3 parts of home are shown at once and ${late} after eight seconds`);
      await ctx.close();
    };
    await Promise.all([slow('en', 1, 390, 844), slow('hi', 1, 390, 844), slow('ta', 1.35, 360, 640), never()]);

    /* Ooh waits behind the opening, and is back the moment he is switched on */
    {
      const ctx = await b.newContext(phone({ serviceWorkers:'block' })), p = await ctx.newPage();
      await p.goto(URL, { waitUntil:'networkidle' }); await p.waitForTimeout(900);
      const w = await p.evaluate(() => { const o = document.querySelector('.ooh-slot[data-ooh="home"]'); return { over:!document.getElementById('overture').hidden, there:o.offsetHeight > 0, said:(o.querySelector('.ooh-typed') || {}).textContent }; });
      w.over && w.there && w.said === '' ? ok('behind the opening Ooh waits with his first word') : fail(`behind the opening: ${JSON.stringify(w)}`);
      await p.evaluate(seen); await p.evaluate(() => localStorage.setItem('ronak-ooh', JSON.stringify({ on:false, seen:{} })));
      await p.goto(URL, { waitUntil:'networkidle' }); await p.waitForTimeout(500);
      const place = () => p.evaluate(() => document.querySelector('.ooh-slot[data-ooh="home"]').offsetHeight);
      const off = await place(); await p.evaluate(() => document.getElementById('oohBtn').click()); await p.waitForTimeout(300);
      const on = await place();
      off === 0 && on > 60 ? ok('switched on again in the settings, Ooh is there at once') : fail(`Ooh's place is ${off}px when switched off and ${on}px when switched on again`);
      await ctx.close();
    }
  }

  /* 9 ── every page carries the same reachable crisis strip */
  if (section('9. EVERY PAGE'))
  {
    const ctx = await b.newContext(phone()); const p = await ctx.newPage();
    for (const f of ['index.html','evidence.html','ethics.html','manifesto.html','global.html','poster.html','404.html']) {
      await p.goto(BASE+f,{waitUntil:'networkidle'}); await p.waitForTimeout(400);
      const m = await p.evaluate(OVERFLOW);
      const s = await p.evaluate(()=>{
        /* tel: links specifically. The check used to measure every link in
           the strip and pass at 24px, which quietly certified 28px crisis
           numbers as fine for three releases. A number somebody dials mid
           panic attack gets the full 44. */
        const tel=[...document.querySelectorAll('.topstrip a[href^="tel:"]')];
        const ref=document.querySelector('meta[name="referrer"]');
        return {dials:tel.map(a=>a.getAttribute('href').replace('tel:','')).join(' '), top:Math.round(document.querySelector('.topstrip')?.getBoundingClientRect().top ?? -1),
                quiet:!!ref&&ref.content==='no-referrer',
                minH:tel.length?Math.min(...tel.map(a=>Math.round(a.getBoundingClientRect().height))):null};});
      const issues=[];
      if(m.scrollW>m.vw+1) issues.push(`sideways scroll ${m.scrollW}>${m.vw}`);
      /* all three, on every page: four pages had two of them, and the poster
         and the not-found page had none (v42) */
      if(s.dials!=='14416 +919999666555 112'||s.top!==0) issues.push(`the crisis strip dials "${s.dials}" at ${s.top}px from the top`);
      if(!s.quiet) issues.push('links tell the sites they lead to where the reader came from');
      if(s.minH!==null&&s.minH<44) issues.push(`crisis number target ${s.minH}px < 44`);
      issues.length?fail(`${f}: ${issues.join('; ')}`):ok(`${f}: clean, all three helplines, targets ${s.minH}px`);
    }
    await ctx.close();

    /* The wordmark is allowed to shorten — it is the only thing in that row
       that can, and the language switch beside it must never be the thing
       that goes. It is not allowed to be sliced. It was: text-overflow sat
       on the anchor, which is inline-flex under a coarse pointer, and a
       flex container does not apply text-overflow to its items. Ten of
       twelve width-and-size combinations cut mid-letter. So: check the
       ellipsis is live on the box that actually overflows, and that at
       default text size the name fits outright on every phone width. */
    const c2 = await b.newContext(phone()); const p2 = await c2.newPage();
    for (const w of [360,390,412,430]) {
      await p2.setViewportSize({width:w,height:844});
      await p2.goto(URL,{waitUntil:'networkidle'}); await p2.waitForTimeout(250);
      const n = await p2.evaluate(()=>{const e=document.querySelector('nav.site .brand > .name');
        return e?{cw:e.clientWidth,sw:e.scrollWidth,to:getComputedStyle(e).textOverflow}:null;});
      if(!n){ fail(`brand: no .name box at ${w}px — ellipsis cannot apply`); continue; }
      if(n.to!=='ellipsis') fail(`brand @${w}px: text-overflow is ${n.to}, so it slices instead of trailing off`);
      else if(n.sw>n.cw+1) fail(`brand @${w}px: truncated at default text size (${n.cw} of ${n.sw}px)`);
      else ok(`brand @${w}px: fits at default text size (${n.sw}px), ellipsis live`);
    }
    await c2.close();
  }

  /* 9b ── the site offers six languages; a whole section of the home page
          was English in the markup, so a Hindi reader got through the
          screeners and hit a block of text they could not read. The five
          documents it links to are still English — that is a deliberate,
          stated limit — but the section introducing them is not, and it
          has to say so. Also checks that a language without these strings
          falls back to the English in the markup rather than rendering
          empty, which is the failure mode data-i18n has when a key is
          missing. */
  if (section('9b. THE HOME PAGE IN HINDI'))
  {
    const ctx = await b.newContext(phone()); const p = await ctx.newPage();
    const DEV = /[\u0900-\u097F]/;
    await p.goto(URL);
    await p.evaluate(l=>{['psych-seen-overture','psych-seen-tour','psych-seen-intro']
      .forEach(k=>localStorage.setItem(k,'2')); sessionStorage.setItem('ronak-visit-opened','1');
      localStorage.setItem('psych-prefs',JSON.stringify({lang:l}));}, 'hi');
    await p.goto(URL,{waitUntil:'networkidle'}); await p.waitForTimeout(700);
    const r = await p.evaluate(()=>{
      const pick = s=> [...document.querySelectorAll(s)].map(e=>e.textContent.trim());
      return { title:(document.querySelector('[data-i18n="behindTitle"]')||{}).textContent||'',
               sub:(document.querySelector('[data-i18n="behindSub"]')||{}).textContent||'',
               note:(document.querySelector('[data-i18n="behindEnglish"]')||{}).textContent||'',
               titles:pick('.behind .bcard h3'), descs:pick('.behind .bcard p'),
               gos:pick('.behind .bcard .go') };
    });
    const latin = [];
    if(!DEV.test(r.title)) latin.push('section heading');
    if(!DEV.test(r.sub)) latin.push('section sub');
    r.titles.forEach((s,i)=>{ if(!DEV.test(s)) latin.push('card '+(i+1)+' title'); });
    r.descs.forEach((s,i)=>{ if(!DEV.test(s)) latin.push('card '+(i+1)+' description'); });
    r.gos.forEach((s,i)=>{ if(!DEV.test(s)) latin.push('card '+(i+1)+' link'); });
    latin.length ? fail(`hi: still English — ${latin.join(', ')}`)
                 : ok(`hi: "what's behind this" translated (${r.titles.length} cards, heading, sub and links)`);
    DEV.test(r.note) ? ok('hi: says the linked documents are in English')
                     : fail('hi: no note that the linked documents are English');
    await ctx.close();

    /* without its behind* strings a language must show the English left in
       the markup, not an empty card */
    const c2 = await b.newContext(phone({ serviceWorkers:'block' })); const p2 = await c2.newPage();
    await without(p2, 'mr', /^behind/);
    await p2.goto(URL);
    await p2.evaluate(l=>{['psych-seen-overture','psych-seen-tour','psych-seen-intro']
      .forEach(k=>localStorage.setItem(k,'2')); sessionStorage.setItem('ronak-visit-opened','1');
      localStorage.setItem('psych-prefs',JSON.stringify({lang:l}));}, 'mr');
    await p2.goto(URL,{waitUntil:'networkidle'}); await p2.waitForTimeout(700);
    const e2 = await p2.evaluate(()=>{ const t=[...document.querySelectorAll('.behind .bcard h3, .behind .bcard p, .behind .bcard .go')].map(el=>el.textContent.trim());
      return { blank:t.filter(x=>!x).length, english:t.filter(x=>/^[^\u0900-\u097F]*[A-Za-z]{3}/.test(x)).length, n:t.length }; });
    e2.blank || e2.english !== e2.n
      ? fail(`mr without these strings: ${e2.blank} blank, ${e2.english} of ${e2.n} in English`)
      : ok(`mr without these strings: all ${e2.n} read in the English of the markup, nothing blank`);
    await c2.close();
  }

  /* 10 ── the screen a patient actually spends their time on, in every
          language. Telugu at 320px/135% caught a horizontal scrollbar
          flickering on each question: the card slides in from 14px right,
          which extended the document for the length of the animation. */
  if (section('10. QUESTION SCREEN — all six languages'))
  {
    for (const lang of ['en','hi','mr','bn','ta','te']) {
      const ctx = await b.newContext({ viewport:{width:320,height:800}, isMobile:true, hasTouch:true });
      const p = await ctx.newPage();
      await p.goto(URL);
      await p.evaluate(l=>{['psych-seen-overture','psych-seen-tour','psych-seen-intro'].forEach(k=>localStorage.setItem(k,'2')); sessionStorage.setItem('ronak-visit-opened','1');
        localStorage.setItem('psych-prefs',JSON.stringify({lang:l,scale:1.35}));},lang);
      await p.goto(URL,{waitUntil:'networkidle'}); await p.waitForTimeout(400);
      await p.evaluate(()=>startTest('phq9')); await p.waitForTimeout(400);
      await pastPrimer(p, lang);
      let worst=0, small=0;
      for(let q=0;q<9;q++){
        const m=await p.evaluate(OVERFLOW);
        if(m.scrollW>worst) worst=m.scrollW;
        small += await p.evaluate(()=>[...document.querySelectorAll('#qcard .bigopts button')]
          .filter(x=>x.getBoundingClientRect().height<44).length);
        const before=await p.evaluate(()=>current?current.idx:-1);
        await p.evaluate(()=>{const bs=[...document.querySelectorAll('#qcard .bigopts button')];if(bs.length)bs[0].click();});
        await waitIn(p, x=>document.getElementById('view-results').classList.contains('active')||
          (current&&current.idx!==x), before);
      }
      const bad=[];
      if(worst>321) bad.push(`sideways scroll ${worst}>320`);
      if(small) bad.push(`${small} answer button(s) under 44px`);
      bad.length?fail(`${lang} @320px/135%: ${bad.join('; ')}`):ok(`${lang} @320px/135%: 9 questions, no overflow`);
      await ctx.close();
    }
  }

  /* 11 ── the five features that were merged without ever being run.
           Every check below is one tap that nobody took. */
  if (section('11. THE FEATURES NOBODY TAPPED'))
  {
    const ctx = await b.newContext(phone());
    try { await ctx.grantPermissions(['clipboard-read','clipboard-write'],{origin:BASE.replace(/\/$/,'')}); }
    catch(e){ /* older builds: the writeText stub below still exercises the note */ }
    const p = await ctx.newPage();
    await p.addInitScript(()=>{
      /* headless Chromium has no share sheet, and the button is behind a
         `if(navigator.share)` guard, so nothing would be tested at all */
      window.__shared = [];
      Object.defineProperty(navigator,'share',{configurable:true,
        value: payload => { window.__shared.push(payload); return Promise.resolve(); }});
      window.__copied = [];
      window.__origWrite = null;
    });
    await p.goto(URL); await p.evaluate(seen);
    await p.goto(URL,{waitUntil:'networkidle'});
    await p.waitForSelector('#cardGrid .card',{timeout:15000});
    await p.waitForTimeout(400);

    /* ── the speaker. This is the check that was missing. ── */
    const before = PAGE_ERRORS.length;
    await p.evaluate(()=>document.querySelectorAll('#cardGrid .card')[1].click());
    await p.waitForTimeout(350);
    await pastPrimer(p,'features');
    const spk = await p.$('#qSpeakBtn');
    if(!spk) fail('no speaker button on the question');
    else {
      await spk.click(); await p.waitForTimeout(400);
      (PAGE_ERRORS.length === before)
        ? ok('speaker: tapping it throws nothing')
        : fail('speaker threw: ' + PAGE_ERRORS.slice(before).join('; '));
      const box = await spk.boundingBox();
      (box && box.width >= 44 && box.height >= 44)
        ? ok(`speaker: ${Math.round(box.width)}×${Math.round(box.height)} tap target`)
        : fail(`speaker tap target too small: ${box && Math.round(box.width)}×${box && Math.round(box.height)}`);
      const inLabel = await p.evaluate(()=>!!document.querySelector('#qLabel #qSpeakBtn'));
      inLabel ? fail('speaker is inside #qLabel — it is read out as part of the radiogroup name')
              : ok('speaker sits outside the radiogroup label');
    }

    /* ── walk PHQ-9 to the end, endorsing item 9, so the crisis panel and
           the safety flag are both exercised ── */
    for(let i=0;i<9;i++){
      await p.evaluate(k=>{
        const bs=[...document.querySelectorAll('#qcard .bigopts button')];
        (bs[k===8?1:1]||bs[0]).click();
      }, i);
      await p.waitForTimeout(320);
      if(i === 8) await pastSafeNow(p, 'features');
    }
    await p.waitForTimeout(600);
    const onResults = await p.evaluate(()=>document.getElementById('view-results').classList.contains('active'));
    onResults ? ok('PHQ-9 completes and lands on results') : fail('PHQ-9 did not reach results');

    /* ── the note handed to a doctor ── */
    await p.evaluate(()=>{
      window.__copied = [];
      const w = navigator.clipboard && navigator.clipboard.writeText;
      if(w) navigator.clipboard.writeText = t => { window.__copied.push(t); return w.call(navigator.clipboard,t); };
    });
    await p.evaluate(()=>document.getElementById('sbarBtn').click());
    await p.waitForTimeout(500);
    let note = await p.evaluate(()=> window.__copied[0] || '');
    if(!note){ try{ note = await p.evaluate(()=>navigator.clipboard.readText()); }catch(e){} }
    if(!note) fail('doctor note: nothing was produced');
    else {
      /undefined/.test(note)
        ? fail('doctor note contains "undefined": ' + note.split('\n').find(l=>/undefined/.test(l)))
        : ok('doctor note: no undefined fields');
      /\[S\][\s\S]*\n\n[\s\S]*\[B\][\s\S]*\n\n[\s\S]*\[A\][\s\S]*\n\n[\s\S]*\[R\]/.test(note)
        ? ok('doctor note: the four sections are separated')
        : fail('doctor note: sections run together — did filter(Boolean) eat the blank lines?');
      /ICD|DSM|6A70|296\.2/.test(note)
        ? fail('doctor note still prints a diagnosis code off a screening score')
        : ok('doctor note: no diagnosis code');
      /CRITICAL SAFETY ALERT/.test(note)
        ? ok('doctor note: the safety flag is carried')
        : fail('doctor note: item-9 endorsement not carried into the note');
    }

    /* ── sharing: the tool, and the score, are two different acts ── */
    const score = await p.evaluate(()=>lastResult.score);
    await p.evaluate(()=>{ window.__shared = []; document.getElementById('shareToolBtn').click(); });
    await p.waitForTimeout(250);
    const tool = await p.evaluate(()=> window.__shared[0] || null);
    if(!tool) fail('share-this-tool produced no payload');
    else {
      const blob = (tool.title||'') + ' ' + (tool.text||'') + ' ' + (tool.url||'');
      new RegExp('\\b' + score + '\\s*/').test(blob) || /\/27\b/.test(blob)
        ? fail('share-this-tool leaks the score: ' + blob)
        : ok('share-this-tool carries no score');
    }
    await p.evaluate(()=>{ window.__shared = []; document.getElementById('shareResultBtn').click(); });
    await p.waitForTimeout(250);
    const res = await p.evaluate(()=> window.__shared[0] || null);
    (res && new RegExp(score + '/27').test(res.text || ''))
      ? ok('share-my-result carries the score, on its own button')
      : fail('share-my-result did not include the score');

    /* ── the safety plan sits inside the crisis panel ── */
    const sp = await p.evaluate(()=>{
      const box = document.getElementById('safetyBox');
      return { shown: box && box.style.display !== 'none',
               title: (document.querySelector('.safetyplan-acc summary')||{}).textContent||'',
               ph: [...document.querySelectorAll('.safetyplan-acc textarea')].map(i=>i.placeholder) };
    });
    sp.shown ? ok('crisis panel is shown after an item-9 endorsement')
             : fail('crisis panel did not appear');
    await ctx.close();
  }

  /* 11b ── the same screens in Hindi, and in a language with these strings
            taken away */
  if (section('11b. THESE SCREENS IN HINDI, AND WITHOUT THEIR STRINGS'))
  {
    const DEV = /[\u0900-\u097F]/;
    for (const lang of ['mr','hi']) {
      const ctx = await b.newContext(phone({ serviceWorkers:'block' })); const p = await ctx.newPage();
      if(lang==='mr') await without(p, 'mr', /^(primer|proto|sp[A-Z0-9])/);
      await p.goto(URL);
      await p.evaluate(l=>{['psych-seen-overture','psych-seen-tour','psych-seen-intro']
          .forEach(k=>localStorage.setItem(k,'2')); sessionStorage.setItem('ronak-visit-opened','1');
        localStorage.removeItem('psych-seen-primer');
        localStorage.setItem('psych-prefs',JSON.stringify({lang:l}));}, lang);
      await p.goto(URL,{waitUntil:'networkidle'});
      await p.waitForSelector('#cardGrid .card',{timeout:15000});
      await p.waitForTimeout(400);

      await p.evaluate(()=>document.querySelectorAll('#cardGrid .card')[1].click());
      await p.waitForTimeout(500);
      const pr = await p.evaluate(()=>['primerPrivate','primerGet','primerNot'].map(id=>{
        const el=document.getElementById(id);
        return { t:(el.textContent||'').trim(), h:el.hidden, box:el.getBoundingClientRect().height };
      }));
      const blank = pr.filter(r=> !r.t && !r.h && r.box > 0);
      blank.length
        ? fail(`${lang}: ${blank.length} empty primer bullet(s) still taking space — the orphan dots are back`)
        : ok(`${lang}: primer has ${pr.filter(r=>r.t).length} readable bullets, no empty rows`);
      if(lang==='hi'){
        pr.every(r=>DEV.test(r.t)) ? ok('hi: the primer is in Hindi')
                                   : fail('hi: primer bullets are not Devanagari');
      }

      /* the crisis panel's safety plan, and the breathing protocols */
      const txt = await p.evaluate(()=>({
        sp: (document.querySelector('.safetyplan-acc summary')||{}).textContent||'',
        ph: ([...document.querySelectorAll('.safetyplan-acc textarea')][0]||{}).placeholder||'',
        proto: [...document.querySelectorAll('.breathe-proto')].map(b=>b.textContent.trim())
      }));
      if(lang==='hi'){
        DEV.test(txt.sp) ? ok('hi: the safety plan is in Hindi')
                         : fail('hi: safety plan still English — "'+txt.sp.slice(0,40)+'"');
        DEV.test(txt.ph) ? ok('hi: its input placeholders are in Hindi too')
                         : fail('hi: placeholders still English — "'+txt.ph.slice(0,40)+'"');
        txt.proto.some(t=>DEV.test(t)) ? ok('hi: breathing protocols are in Hindi')
                                       : fail('hi: protocols still English — '+txt.proto.join(' / '));
      } else {
        const all = [...pr.map(r=>r.t), txt.sp, txt.ph, ...txt.proto];
        all.every(s=>/[A-Za-z]{3}/.test(s) && !DEV.test(s)) && !/HRV/.test(txt.proto.join(' '))
          ? ok('mr without these strings: readable English instead, no clinician jargon')
          : fail('mr without these strings: '+all.map(s=>s.slice(0,24)||'(blank)').join(' / '));
      }
      await ctx.close();
    }
  }

  /* 13 ── tablets and desktops. Every check in this suite was written at
           phone widths, so nothing here ever looked above 720px — where the
           nav had been TWO ROWS at every width, on desktop as well as
           tablet, with Settings marooned at the left of the second row and
           its popover opening 44px off the left edge of an iPad. */
  if (section('13. TABLET AND DESKTOP — the nav row and the settings popover'))
  {
    const SIZES = [
      [768,1024,'iPad portrait'], [820,1180,'iPad 10.9 portrait'],
      [1024,768,'iPad 9.7 landscape'], [1080,810,'iPad 10.9 landscape'],
      [1112,834,'iPad Pro 10.5 landscape'], [1194,834,'iPad Pro 11 landscape'],
      [1366,1024,'iPad Pro 12.9 landscape'], [1440,900,'laptop']
    ];
    let rows = 0, off = 0, wide = 0;
    for (const [w,h,label] of SIZES) {
      const ctx = await b.newContext({viewport:{width:w,height:h}, hasTouch:true, deviceScaleFactor:2});
      const p = await ctx.newPage();
      await p.goto(URL); await p.evaluate(seen);
      await p.goto(URL,{waitUntil:'networkidle'});
      await p.waitForSelector('#cardGrid .card',{timeout:15000});
      await p.waitForTimeout(350);

      /* the nav is one row: the settings control shares the brand's line */
      const oneRow = await p.evaluate(()=>{
        const brand = document.querySelector('nav.site .brand');
        const set   = document.querySelector('.setwrap');
        return Math.round(brand.getBoundingClientRect().top)
             === Math.round(set.getBoundingClientRect().top);
      });
      if(!oneRow){ rows++; fail(`${label} ${w}px: the nav wrapped to two rows`); }

      /* the popover holding the language switch opens fully on screen */
      await p.evaluate(()=>document.getElementById('setBtn').click());
      await p.waitForTimeout(400);
      const pan = await p.evaluate(()=>{
        const r = document.getElementById('setPanel').getBoundingClientRect();
        return {l:Math.round(r.left), r:Math.round(r.right),
                vw:document.documentElement.clientWidth};
      });
      if(pan.l < 0 || pan.r > pan.vw){
        off++; fail(`${label} ${w}px: settings panel at ${pan.l}..${pan.r} of ${pan.vw} — off screen`);
      }
      const m = await p.evaluate(OVERFLOW);
      if(m.scrollW > m.vw+1 || m.over.length){ wide++; fail(`${label} ${w}px: ${m.over.join(', ')}`); }
      await ctx.close();
    }
    if(!rows) ok(`the nav is one row at all ${SIZES.length} tablet and desktop sizes`);
    if(!off)  ok('the settings popover opens fully on screen at every one of them');
    if(!wide) ok('no sideways scrolling at any of them');
  }

  /* 14 ── the tour's install step. It points at a button inside the
           settings popover, and it only exists when the browser has
           actually offered an install — two conditions nothing else in
           this suite covers. */
  if (section('14. THE TOUR REACHES THE INSTALL STEP'))
  {
    for (const lang of ['en','hi','mr']) {
      const ctx = await b.newContext(phone()); const p = await ctx.newPage();
      await p.goto(URL);
      await p.evaluate(l=>{
        ['psych-seen-overture','psych-seen-intro'].forEach(k=>localStorage.setItem(k,'2')); sessionStorage.setItem('ronak-visit-opened','1');
        localStorage.removeItem('psych-seen-tour');
        localStorage.setItem('psych-prefs',JSON.stringify({lang:l}));
      }, lang);
      await p.goto(URL,{waitUntil:'networkidle'});
      await p.waitForSelector('#cardGrid .card',{timeout:15000});
      await p.waitForTimeout(500);

      /* headless Chromium never fires beforeinstallprompt, so stand in for
         it exactly as the real handler does */
      await p.evaluate(()=>{
        document.getElementById('installBtn').style.display = 'block';
        if(typeof tourAddInstallStep === 'function') tourAddInstallStep();
      });
      await p.evaluate(()=>{ if(typeof tourStart === 'function') tourStart(); });
      await p.waitForTimeout(500);

      const total = await p.evaluate(()=> TOUR_STEPS.length);
      const has   = await p.evaluate(()=> TOUR_STEPS.some(s=> s.key==='tourInstall'));
      if(!has){ fail(`${lang}: the tour has no install step`); await ctx.close(); continue; }

      /* walk to it and check the popover opened and the ring is on the button */
      let reached = false, ringOK = false, panelOpen = false, title = '';
      for(let i=0;i<10;i++){
        const at = await p.evaluate(()=> TOUR_STEPS[tourIdx].key);
        if(at === 'tourInstall'){
          reached = true;
          /* tourPlace repaints at 560ms once the ring and bubble have
             finished animating. Measuring before that settle passed while
             the ring was still drifting — it ended up on a screener card,
             and the screenshot showed it even though the check was green. */
          await p.waitForTimeout(900);
          const m = await p.evaluate(()=>{
            const btn = document.getElementById('installBtn');
            const ring = document.getElementById('tourRing');
            const card = document.getElementById('tourCard');
            const br = btn.getBoundingClientRect(), rr = ring.getBoundingClientRect();
            const cr = card.getBoundingClientRect();
            const onScreen = br.top >= 0 && br.bottom <= innerHeight + 1
                          && br.left >= 0 && br.right <= innerWidth + 1;
            /* Paint order, not mere presence in the stack. The first check
               here used .includes(), which passes for an element buried
               under a screener card — which is exactly what was happening:
               a marigold ring around a blank box, because nav.site is
               position:static above the phone breakpoint and z-index does
               nothing to a static element. */
            const stack = document.elementsFromPoint(
              br.left + br.width/2, br.top + br.height/2)
              .filter(e => e.id !== 'tourBlock' && e.id !== 'tour'
                        && e.id !== 'tourRing' && e.id !== 'tourArrow');
            const painted = stack[0] === btn;
            /* the ring cannot be drawn over the lifted popover, so the
               target has to carry the highlight itself — without this the
               step points at nothing anyone can see */
            const marked = btn.classList.contains('tour-target')
                        && getComputedStyle(btn).outlineStyle !== 'none';
            /* the bubble is a bottom sheet on a phone, and it was sitting
               directly on top of the button it was describing */
            const covered = !(br.bottom <= cr.top || br.top >= cr.bottom
                           || br.right <= cr.left || br.left >= cr.right);
            return {open: document.getElementById('setPanel').classList.contains('open'),
                    vis: br.width>0 && br.height>0 && onScreen,
                    painted, marked, topmost: stack[0] ? (stack[0].id||stack[0].className) : null,
                    covered,
                    near: Math.abs(rr.left-br.left)<24 && Math.abs(rr.top-br.top)<24,
                    title: document.getElementById('tourTitle').textContent.trim()};
          });
          if(m.covered) fail(`${lang}: the tour bubble covers the install button it points at`);
          else ok(`${lang}: the bubble does not cover the button`);
          m.painted ? ok(`${lang}: the button is the topmost thing under the spotlight`)
                    : fail(`${lang}: "${m.topmost}" paints over the install button`);
          m.marked ? ok(`${lang}: the button is visibly highlighted`)
                   : fail(`${lang}: the step points at the button with no visible marker`);
          panelOpen = m.open && m.vis; ringOK = m.near; title = m.title;
          break;
        }
        await p.evaluate(()=> document.getElementById('tourNext').click());
        await p.waitForTimeout(420);
      }
      if(!reached){ fail(`${lang}: never reached the install step in ${total} steps`); await ctx.close(); continue; }
      panelOpen ? ok(`${lang}: install step opens the settings panel, button visible`)
                : fail(`${lang}: install step did not open the settings panel`);
      ringOK ? ok(`${lang}: the spotlight is on the install button`)
             : fail(`${lang}: the spotlight is not on the install button`);
      if(lang==='hi'){
        /[ऀ-ॿ]/.test(title) ? ok('hi: the install step is in Hindi')
                                      : fail(`hi: install step not translated — "${title}"`);
      }
      if(lang==='mr'){
        /[\u0900-\u097F]/.test(title||'') ? ok('mr: the install step is in Marathi')
              : fail(`mr: the install step reads "${title||''}"`);
      }
      /* and it must close the panel again on the way out */
      await p.evaluate(()=> document.getElementById('tourSkip').click());
      await p.waitForTimeout(300);
      const left = await p.evaluate(()=> document.getElementById('setPanel').classList.contains('open'));
      left ? fail(`${lang}: the settings panel was left open after the tour`)
           : ok(`${lang}: the panel closes when the tour ends`);
      await ctx.close();
    }

    /* and when the browser cannot install, the step is simply not there */
    const ctx = await b.newContext(phone()); const p = await ctx.newPage();
    await p.goto(URL);
    await p.evaluate(()=>{['psych-seen-overture','psych-seen-intro'].forEach(k=>localStorage.setItem(k,'2')); sessionStorage.setItem('ronak-visit-opened','1');
                          localStorage.removeItem('psych-seen-tour');});
    await p.goto(URL,{waitUntil:'networkidle'});
    await p.waitForSelector('#cardGrid .card',{timeout:15000}); await p.waitForTimeout(500);
    await p.evaluate(()=>{ if(typeof tourStart === 'function') tourStart(); });
    await p.waitForTimeout(400);
    const m = await p.evaluate(()=>({
      has: TOUR_STEPS.some(s=>s.key==='tourInstall'),
      total: TOUR_STEPS.length,
      shown: document.getElementById('tourCount').textContent
    }));
    m.has ? fail('the install step is offered on a browser that cannot install')
          : ok(`no install offer, no install step (${m.total} steps, "${m.shown}")`);
    await ctx.close();
  }

  /* 15 ── the settings popover is an OVERLAY, not part of the page.
           It looked transparent for a whole release: nav.site carries a
           backdrop-filter, which creates a stacking context even on a
           static element, so the popover's z-index:40 was trapped inside a
           nav that painted below every .view (each of which carries
           transform:translateZ(0)). The page rendered straight through it.
           Nothing here had ever opened the panel and asked what was on
           top of it. */
  if (section('15. THE SETTINGS PANEL SITS OVER THE PAGE'))
  {
    for (const [view, scheme] of [['home','light'], ['resources','dark'], ['history','dark']]) {
      const ctx = await b.newContext(phone({colorScheme:scheme}));
      const p = await ctx.newPage();
      await p.goto(URL); await p.evaluate(seen);
      await p.goto(URL,{waitUntil:'networkidle'});
      await p.waitForSelector('#cardGrid .card',{timeout:15000});
      await p.waitForTimeout(350);
      await p.evaluate(v=>showView(v), view);
      await p.waitForTimeout(250);
      await p.evaluate(()=>document.getElementById('setBtn').click());
      await p.waitForTimeout(500);

      const m = await p.evaluate(()=>{
        const sp = document.getElementById('setPanel');
        const r = sp.getBoundingClientRect();
        /* sample the panel's own area in several places, not just the
           middle — a partial overlap is still a broken overlay */
        const pts = [[.5,.25],[.5,.5],[.5,.75],[.25,.5],[.75,.5]];
        const covered = pts.filter(([fx,fy])=>{
          const el = document.elementFromPoint(r.left + r.width*fx, r.top + r.height*fy);
          return !(el === sp || sp.contains(el));
        }).length;
        const tab = document.querySelector('.tabbar');
        const tr = tab && getComputedStyle(tab).display !== 'none'
                 ? tab.getBoundingClientRect() : null;
        return {covered, pts: pts.length,
                scrim: !!document.querySelector('.setscrim.on'),
                clearsTab: tr ? r.bottom <= tr.top + 1 : true,
                onScreen: r.top >= 0 && r.left >= 0
                       && r.right <= document.documentElement.clientWidth + 1};
      });

      const tag = `${view}/${scheme}`;
      m.covered === 0 ? ok(`${tag}: nothing paints over the panel`)
                      : fail(`${tag}: the page paints over the panel at ${m.covered}/${m.pts} points`);
      m.scrim ? ok(`${tag}: the page behind it is dimmed`)
              : fail(`${tag}: no scrim — the panel blends into the page`);
      m.clearsTab ? ok(`${tag}: the panel stops above the tab bar`)
                  : fail(`${tag}: the panel runs under the tab bar, so its last row cannot be tapped`);
      if(!m.onScreen) fail(`${tag}: the panel is not fully on screen`);
      await ctx.close();
    }
  }

  /* 16 ── clinical safety: the two things a screening tool must not get
           wrong — what it does when someone discloses self-harm, and
           whether its output reads as a diagnosis. */
  if (section('16. CLINICAL SAFETY'))
  {
    /* (a) the self-harm item interrupts immediately, in every language */
    for (const lang of ['en','hi','ta']) {
      const ctx = await b.newContext(phone()); const p = await ctx.newPage();
      await p.goto(URL);
      await p.evaluate(l=>{seenKeys(); localStorage.setItem('psych-prefs',JSON.stringify({lang:l}));
        function seenKeys(){['psych-seen-overture','psych-seen-tour','psych-seen-intro']
          .forEach(k=>localStorage.setItem(k,'2')); sessionStorage.setItem('ronak-visit-opened','1');}}, lang);
      await p.goto(URL,{waitUntil:'networkidle'});
      await p.waitForSelector('#cardGrid .card',{timeout:15000}); await p.waitForTimeout(400);
      await p.evaluate(()=>startTest('phq9')); await p.waitForTimeout(350);
      await pastPrimer(p, null);

      /* answer 0 on items 1-8 so ONLY item 9 is endorsed — this proves the
         interrupt is driven by the item, not by a high total */
      for(let i=0;i<8;i++){
        await p.evaluate(()=>document.querySelectorAll('#qcard .bigopts button')[0].click());
        await p.waitForTimeout(300);
      }
      const atNine = await p.evaluate(()=> current && current.idx === 8);
      if(!atNine){ fail(`${lang}: did not reach PHQ-9 item 9`); await ctx.close(); continue; }
      await p.evaluate(()=>document.querySelectorAll('#qcard .bigopts button')[1].click());
      await p.waitForTimeout(450);

      const m = await p.evaluate(()=>{
        const box = document.getElementById('safeNow');
        const shown = box && !box.hidden;
        return {shown,
          scored: document.getElementById('view-results').classList.contains('active'),
          tels: box ? box.querySelectorAll('a[href^="tel:"]').length : 0,
          smallTarget: box ? [...box.querySelectorAll('a[href^="tel:"]')]
                              .filter(a=>a.getBoundingClientRect().height < 44).length : 0,
          role: box ? box.getAttribute('role') : null,
          answerKept: current ? current.answers[8] : null,
          focused: document.activeElement ? document.activeElement.id : null};
      });
      m.shown ? ok(`${lang}: endorsing the self-harm item stops the questionnaire`)
              : fail(`${lang}: the self-harm item did NOT interrupt`);
      !m.scored ? ok(`${lang}: no score is shown before the safety step`)
                : fail(`${lang}: it scored and showed results anyway`);
      m.tels >= 3 ? ok(`${lang}: ${m.tels} crisis numbers offered, all dialable`)
                  : fail(`${lang}: only ${m.tels} crisis numbers on the safety step`);
      m.smallTarget === 0 ? ok(`${lang}: every crisis number is a 44px+ target`)
                          : fail(`${lang}: ${m.smallTarget} crisis number(s) under 44px`);
      m.answerKept === 1 ? ok(`${lang}: the disclosed answer is kept, not discarded`)
                         : fail(`${lang}: the answer was lost (got ${m.answerKept})`);
      /* the message first, then the numbers: focus on the button below them
         scrolled a phone past both (see 22) */
      m.focused === 'safeNowTitle' ? ok(`${lang}: focus moves to the first words of the safety step`)
                                   : fail(`${lang}: focus went to "${m.focused}"`);

      /* continuing must still work and must still score */
      await p.evaluate(()=>document.getElementById('safeNowGo').click());
      await p.waitForTimeout(700);
      const done = await p.evaluate(()=>
        document.getElementById('view-results').classList.contains('active'));
      done ? ok(`${lang}: continuing finishes the screening normally`)
           : fail(`${lang}: continuing did not reach results`);
      await ctx.close();
    }

    /* (b) the result must not read as a diagnosis */
    const ctx = await b.newContext(phone()); const p = await ctx.newPage();
    await p.goto(URL); await p.evaluate(seen);
    await p.goto(URL,{waitUntil:'networkidle'});
    await p.waitForSelector('#cardGrid .card',{timeout:15000}); await p.waitForTimeout(400);
    await p.evaluate(()=>startTest('phq9')); await p.waitForTimeout(350);
    await pastPrimer(p, null);
    for(let i=0;i<9;i++){
      await p.evaluate(()=>document.querySelectorAll('#qcard .bigopts button')[1].click());
      await p.waitForTimeout(300);
      if(i===8) await pastSafeNow(p, null);
    }
    await p.waitForTimeout(600);
    const res = await p.evaluate(()=>({
      lead: (document.getElementById('resBandLead')||{}).textContent || '',
      band: (document.getElementById('resBand')||{}).textContent || '',
      notice: document.body.innerText
    }));
    res.lead.trim().length > 0
      ? ok(`the severity band is framed: "${res.lead.trim()}"`)
      : fail('the severity band is presented bare, with nothing framing it as a range');
    /* the band label itself must still be the instrument's own wording */
    /depression/i.test(res.band)
      ? ok(`the instrument's own band name is preserved ("${res.band}")`)
      : fail(`the PHQ-9 band name was altered: "${res.band}"`);
    /* The first version of this matched "if you are in immediate danger" and
       the disclaimer's own "does not provide ... diagnosis", which are the
       two sentences you most want to keep. What actually matters is a
       CONDITION attached to the reader. */
    const DIAGNOSTIC = [
      /\byou (?:have|'ve got|suffer from|are suffering from)\s+(?:a |an |mild |moderate |severe |minimal )*(?:depression|anxiety|mental illness|a disorder|bipolar|ptsd)\b/i,
      /\byou are\s+(?:clinically\s+)?(?:depressed|anxious|mentally ill|bipolar|suicidal)\b/i,
      /\b(?:you have been|you've been|we have|we've) diagnosed\b/i,
      /\bdiagnosed with\b/i,
      /\byour diagnosis\b/i
    ];
    const bad = DIAGNOSTIC.filter(re=> re.test(res.notice));
    bad.length
      ? fail(`the results screen attaches a condition to the reader: ${res.notice.match(bad[0])[0]}`)
      : ok('the results screen never attaches a condition to the reader');
    await ctx.close();
  }

  /* 17 ── the promises that are easy to defeat by accident.
           prefers-reduced-motion was silently broken for a release:
           scroll-behavior:smooth was re-declared on html 350 lines after
           the override that turns it off, at equal specificity, so the
           later one won and vestibular readers kept getting smooth
           scrolling. Nothing noticed, because nothing asked. */
  if (section('17. REDUCED MOTION AND THE CRISIS STEP IN EVERY LANGUAGE'))
  {
    const ctx = await b.newContext(phone({reducedMotion:'reduce'}));
    const p = await ctx.newPage();
    await p.goto(URL); await p.evaluate(seen);
    await p.goto(URL,{waitUntil:'networkidle'});
    await p.waitForSelector('#cardGrid .card',{timeout:15000}); await p.waitForTimeout(400);
    const rm = await p.evaluate(()=>({
      scroll: getComputedStyle(document.documentElement).scrollBehavior,
      asked: matchMedia('(prefers-reduced-motion: reduce)').matches,
      cardTransition: getComputedStyle(document.querySelector('#cardGrid .card')).transitionDuration
    }));
    rm.asked ? ok('the browser is asking for reduced motion') : fail('reduced-motion context did not apply');
    /* `hidden` is a UA display:none and loses to any class-level display.
       Adding .actionrow{display:flex} un-hid the Back/Cancel row behind the
       primer and the safety step while el.hidden stayed true. */
    const hid = await p.evaluate(()=>{
      const probe = document.createElement('div');
      probe.className = 'actionrow'; probe.hidden = true;
      document.body.appendChild(probe);
      const d = getComputedStyle(probe).display;
      probe.remove();
      return d;
    });
    hid === 'none' ? ok('the hidden attribute beats class-level display')
                   : fail(`[hidden] is overridden by class display: "${hid}"`);
    rm.scroll === 'auto' ? ok('reduced motion turns smooth scrolling off')
      : fail(`reduced motion is ignored: scroll-behavior is "${rm.scroll}"`);
    /^0s(,\s*0s)*$/.test(rm.cardTransition) ? ok('reduced motion turns transitions off')
      : fail(`transitions still run under reduced motion: ${rm.cardTransition}`);
    await ctx.close();

    /* the crisis step must be in the reader's own language, not English,
       in all six — this is the screen someone sees at their worst moment */
    const SCRIPT = {en:/[A-Za-z]/, hi:/[ऀ-ॿ]/, mr:/[ऀ-ॿ]/,
                    bn:/[ঀ-৿]/, ta:/[஀-௿]/, te:/[ఀ-౿]/};
    for(const lang of ['hi','mr','bn','ta','te']){
      const c2 = await b.newContext(phone()); const q = await c2.newPage();
      await q.goto(URL);
      await q.evaluate(l=>{['psych-seen-overture','psych-seen-tour','psych-seen-intro']
        .forEach(k=>localStorage.setItem(k,'2')); sessionStorage.setItem('ronak-visit-opened','1');
        localStorage.setItem('psych-prefs',JSON.stringify({lang:l}));}, lang);
      await q.goto(URL,{waitUntil:'networkidle'});
      await q.waitForSelector('#cardGrid .card',{timeout:15000}); await q.waitForTimeout(400);
      await q.evaluate(()=>startTest('phq9')); await q.waitForTimeout(350);
      await pastPrimer(q, null);
      for(let i=0;i<8;i++){
        await q.evaluate(()=>document.querySelectorAll('#qcard .bigopts button')[0].click());
        await q.waitForTimeout(290);
      }
      await q.evaluate(()=>document.querySelectorAll('#qcard .bigopts button')[1].click());
      await q.waitForTimeout(500);
      const t = await q.evaluate(()=>{
        const box = document.getElementById('safeNow');
        if(!box || box.hidden) return null;
        return {title:(document.getElementById('safeNowTitle')||{}).textContent||'',
                body:(document.getElementById('safeNowBody')||{}).textContent||''};
      });
      if(!t){ fail(`${lang}: the safety step did not appear`); await c2.close(); continue; }
      const re = SCRIPT[lang];
      (re.test(t.title) && re.test(t.body))
        ? ok(`${lang}: the crisis step is in the reader's own script`)
        : fail(`${lang}: the crisis step fell back to English — "${t.title.slice(0,40)}"`);
      await c2.close();
    }
  }

  /* 18 ── Ooh, the guide shared with Arun, and the music. Where the app
           is serious they have to get out of the way: no music under the
           questions (music is a mood-induction method; it must not colour
           a PHQ-9), no Ooh in the corner beside them, and neither Ooh nor
           music at the self-harm safety step, which gets the whole screen. */
  if (section('18. OOH AND THE MUSIC STEP ASIDE WHERE IT MATTERS'))
  {
    /* a new visit opens on Begin, and Begin starts music and sunrise together */
    {
      const ctx = await b.newContext(phone()); const p = await ctx.newPage();
      p.on('pageerror', e=>PAGE_ERRORS.push(e.message));
      await p.goto(URL);
      await p.evaluate(()=>['psych-seen-overture','psych-seen-tour','psych-seen-intro'].forEach(k=>localStorage.setItem(k,'2')));
      await p.goto(URL,{waitUntil:'networkidle'}); await p.waitForTimeout(900);
      const gate = await p.evaluate(()=>{ const g = document.getElementById('otGate'); return !!g && !g.hidden; });
      gate ? ok('a new visit opens on the night scene with Begin')
           : fail('a new visit did not open on Begin');
      if(gate){
        await p.click('#otBegin'); await p.waitForTimeout(1500);
        const m = await p.evaluate(()=>({ music: !!(window.RonakMusic && RonakMusic.running),
          playing: !document.getElementById('overture').hidden && !!document.querySelector('#otCam.push, #otRoom.on') }));
        m.music && m.playing ? ok('Begin starts the music and the sunrise in the same tap')
                             : fail(`Begin: music ${m.music}, scene ${m.playing}`);
        /* the opening on an upright phone is a full-bleed vertical story:
           the picture fills the screen under the helpline strip, the two
           people are drawn large, Skip sits at the top, and the art (the
           name and Ooh) always ends above the caption and languages */
        await p.waitForTimeout(7300);
        const o = await p.evaluate(()=>{
          const ov = document.getElementById('overture'), sc = ov.querySelector('.ot-scene').getBoundingClientRect();
          const strip = document.querySelector('.topstrip').getBoundingClientRect();
          const mark = document.getElementById('otMark').getBoundingClientRect();
          const cap = ov.querySelector('.ot-cap').getBoundingClientRect();
          const head = document.querySelector('#otSit .hd').getBoundingClientRect();
          const skip = document.getElementById('skipIntro').getBoundingClientRect();
          return { portrait: ov.classList.contains('ot-portrait'),
                   bleed: sc.left <= 0.5 && sc.right >= innerWidth - 0.5 && Math.abs(sc.top - strip.bottom) <= 2 && sc.bottom >= innerHeight - 1,
                   head: head.width, skipTop: skip.top - sc.top < sc.height * 0.2,
                   clear: mark.bottom <= cap.top, ooh: document.getElementById('otOohSvg').childElementCount > 0 &&
                   document.getElementById('otOoh').classList.contains('on'),
                   gateOoh: !!document.querySelector('.ot-gate-ooh svg, .ot-gate-ooh [data-mood]') };
        });
        o.portrait && o.bleed ? ok('the opening fills the upright phone edge to edge, under the helpline strip')
                              : fail(`opening not full-bleed on an upright phone (portrait ${o.portrait}, bleed ${o.bleed})`);
        o.head >= 44 ? ok(`the two people are drawn large on a phone (a head is ${Math.round(o.head)}px across)`)
                     : fail(`the people are too small on a phone (head ${Math.round(o.head)}px, want 44+)`);
        o.skipTop ? ok('Skip sits at the top of the story, where a thumb expects it') : fail('Skip is not at the top of the opening');
        o.clear ? ok('the name ends above the caption and language buttons') : fail('the name sits under the language buttons');
        o.ooh ? ok('Ooh arrives with the name at the end of the opening') : fail('Ooh did not arrive in the opening');
        o.gateOoh ? ok('Ooh greets on the Begin screen') : fail('no Ooh on the Begin screen');
      }
      await ctx.close();
    }
    /* a phone on its side: the picture beside the controls, the name whole */
    {
      const ctx = await b.newContext({ viewport:{width:844,height:390}, isMobile:true, hasTouch:true }); const p = await ctx.newPage();
      p.on('pageerror', e=>PAGE_ERRORS.push(e.message));
      await p.goto(URL);
      await p.evaluate(()=>['psych-seen-overture','psych-seen-tour','psych-seen-intro'].forEach(k=>localStorage.setItem(k,'2')));
      await p.goto(URL,{waitUntil:'networkidle'}); await p.waitForTimeout(900);
      await p.click('#otBegin'); await p.waitForTimeout(9000);
      const l = await p.evaluate(()=>{
        const m = document.getElementById('otMark').getBoundingClientRect(), f = document.querySelector('.ot-frame').getBoundingClientRect();
        const sk = document.getElementById('skipIntro').getBoundingClientRect();
        return { whole: m.top >= f.top - 1 && m.bottom <= f.bottom + 1, skip: sk.bottom <= innerHeight && sk.height > 0,
                 wide: document.documentElement.scrollWidth <= innerWidth };
      });
      l.whole && l.skip && l.wide ? ok('on a phone turned sideways the whole picture shows, name included, and Skip is reachable')
                                  : fail(`sideways opening: name whole ${l.whole}, skip ${l.skip}, no sideways scroll ${l.wide}`);
      await ctx.close();
    }
    const ctx = await b.newContext(phone()); const p = await ctx.newPage();
    p.on('pageerror', e=>PAGE_ERRORS.push(e.message));
    await p.goto(URL); await p.evaluate(seen);
    await p.goto(URL,{waitUntil:'networkidle'}); await p.waitForTimeout(2600);
    const home = await p.evaluate(()=>{
      const st = document.querySelector('.ooh-slot[data-ooh="home"] .ooh-strip');
      return { strip: !!st, fig: !!(st && st.querySelector('svg.ooh-svg')),
               named: !!(st && /Ooh/.test(st.querySelector('.ooh-name').textContent)) };
    });
    home.strip && home.fig && home.named ? ok('Ooh greets the home page in the page, not over it')
      : fail(`Ooh did not greet the home page (${JSON.stringify(home)})`);
    /* a tap anywhere lets the music start */
    await p.mouse.click(8, 400); await p.waitForTimeout(700);
    await p.evaluate(()=>startTest('phq9')); await p.waitForTimeout(300);
    await pastPrimer(p, 'ooh');
    await p.waitForTimeout(3200);
    const q = await p.evaluate(()=>({
      corner: !!document.querySelector('.ooh-me:not([hidden])'),
      music: !!(window.RonakMusic && RonakMusic.running) }));
    !q.corner ? ok('no Ooh in the corner beside the questions') : fail('Ooh sits in the corner beside the questions');
    !q.music ? ok('the music is silent while the questions are answered') : fail('music plays under the questions');
    for(let i=0;i<8;i++){ await p.click('#qcard .bigopts button >> nth=0'); await p.waitForTimeout(350); }
    await p.click('#qcard .bigopts button >> nth=1'); await p.waitForTimeout(600);
    const safe = await p.evaluate(()=>{
      const vis = el => !!el && !el.hidden && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 0;
      return { safe: !document.getElementById('safeNow').hidden,
               ooh: vis(document.querySelector('.ooh-me')) || vis(document.querySelector('.ooh-guide .ooh-bubble')),
               music: !!(window.RonakMusic && RonakMusic.running) };
    });
    if(!safe.safe) fail('the safety step did not appear for the Ooh check');
    else {
      !safe.ooh ? ok('Ooh is gone at the self-harm safety step') : fail('Ooh is visible at the self-harm safety step');
      !safe.music ? ok('no music under the self-harm safety step') : fail('music plays under the safety step');
    }
    await ctx.close();
  }

  /* 20 ── readable text. The reading pages sized their paragraphs in px
         (15px on a phone, and deaf to the text-size setting), the crisis
         numbers were 11px, and the primer's Start button was focused into
         the space behind the floating tab bar. Each is held here. */
  if (section('20. READABLE TEXT ON A PHONE'))
  {
    const ctx = await b.newContext(phone({ serviceWorkers:'block', reducedMotion:'reduce' })); const p = await ctx.newPage();
    p.on('pageerror', e=>PAGE_ERRORS.push(e.message));
    await p.addInitScript(()=>{ ['psych-seen-overture','psych-seen-tour','psych-seen-intro'].forEach(k=>localStorage.setItem(k,'2'));
                                sessionStorage.setItem('ronak-visit-opened','1'); });
    const BASE = URL.replace(/[^/]*$/, '');
    for(const [pg, sel] of [['evidence','.claim .body p'],['ethics','.rule p'],['global','.fw p:not(.tag):not(.q)'],['manifesto','.sol p']]){
      await p.goto(BASE+pg+'.html',{waitUntil:'networkidle'}); await p.waitForTimeout(300);
      const fs = await p.evaluate(sel=>{ const e = document.querySelector(sel); return e ? parseFloat(getComputedStyle(e).fontSize) : 0; }, sel);
      fs >= 17 ? ok(`${pg}: reading text is ${fs.toFixed(1)}px on a phone`) : fail(`${pg}: reading text ${fs.toFixed(1)}px (want 17+)`);
    }
    /* the reading pages follow the text-size setting (rem, not px) */
    await p.evaluate(()=>localStorage.setItem('psych-prefs', JSON.stringify({scale:1.35})));
    await p.goto(BASE+'evidence.html',{waitUntil:'networkidle'}); await p.waitForTimeout(300);
    const big = await p.evaluate(()=>parseFloat(getComputedStyle(document.querySelector('.claim .body p')).fontSize));
    big >= 23 ? ok(`the Evidence page grows with the text-size setting (${big.toFixed(1)}px at the largest size)`)
              : fail(`the Evidence page ignores the text-size setting (${big.toFixed(1)}px at 1.35)`);
    await p.evaluate(()=>localStorage.removeItem('psych-prefs'));
    await p.goto(URL,{waitUntil:'networkidle'}); await p.waitForTimeout(1200);
    const home = await p.evaluate(()=>{
      const dial = parseFloat(getComputedStyle(document.querySelector('.topstrip a.dial')).fontSize);
      let min = 99, where = '';
      const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); let n;
      while((n = tw.nextNode())){
        if(n.textContent.trim().length < 2) continue;
        /* the strip's words stay compact so its numbers can be large; the
           numbers have their own check above */
        const el = n.parentElement; if(!el || el.closest('[hidden],[aria-hidden="true"],.visually-hidden,.topstrip,#overture,#tour,#intro')) continue;
        const r = el.getBoundingClientRect(); if(!r.width || !r.height || r.bottom < 0 || r.top > innerHeight) continue;
        const f = parseFloat(getComputedStyle(el).fontSize); if(f < min){ min = f; where = el.className || el.tagName; }
      }
      return { dial, min, where };
    });
    home.dial >= 14 ? ok(`the helpline numbers are ${home.dial.toFixed(1)}px, a step above the strip's words`)
                    : fail(`helpline numbers only ${home.dial.toFixed(1)}px`);
    home.min >= 12 ? ok(`no visible text on the home screen is under 12px (smallest ${home.min.toFixed(1)}px)`)
                   : fail(`text at ${home.min.toFixed(1)}px on the home screen (${home.where})`);
    await p.evaluate(()=>startTest('phq9')); await p.waitForTimeout(700);
    const st = await p.evaluate(()=>{ const s = document.getElementById('primerStart').getBoundingClientRect(),
                                         bar = document.querySelector('.tabbar'), t = bar.getBoundingClientRect(),
                                         foot = getComputedStyle(bar).display === 'none' ? innerHeight : t.top;
                                      return { visible: s.bottom <= Math.min(innerHeight, foot) + 1 && s.top >= 0 }; });
    st.visible ? ok('the primer’s Start button is on screen, with nothing over it') : fail('the primer’s Start button is off the screen or behind the tab bar');
    await ctx.close();
  }

  /* 21 ── the valley, your stars and the motion layer (v36). The picture is
         decoration and must stay out of the way: aria-hidden, nothing
         focusable, no star behind the words. Your stars come only from this
         device's own history. Still means still: under reduced motion and
         "Less motion" no flock, nothing waiting hidden, no glide. The
         laptop's glide stops at the door of a check-in. And on the reading
         pages, everything that waits to rise has risen by the end. */
  if (section('21. THE VALLEY, YOUR STARS AND THE MOTION LAYER'))
  {
    const BASE = URL.replace(/[^/]*$/, '');
    const seed = ()=>{
      ['psych-seen-overture','psych-seen-tour','psych-seen-intro'].forEach(k=>localStorage.setItem(k,'2'));
      sessionStorage.setItem('ronak-visit-opened','1');
      const d = new Date(), key = x=> x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0'), m = {};
      for(let i=1;i<=10;i++){ const x = new Date(d); x.setDate(d.getDate()-i); m[key(x)] = 1 + i % 5; }
      localStorage.setItem('psych-mood', JSON.stringify(m));
      localStorage.setItem('psych-screener-history', JSON.stringify([3,17,31,45].map(n=>{ const x = new Date(d); x.setDate(d.getDate()-n);
        return { inst:'phq9', score:6, sev:'mild', bandIdx:1, safetyFlag:false, date:x.toISOString(), ans:[] }; })));
    };
    const starsClear = ()=>{
      const words = [...document.querySelectorAll('.hs-copy > *')].map(e=>e.getBoundingClientRect()).filter(r=>r.width);
      return [...document.querySelectorAll('#hsMyStars i')].filter(s=>{ const r = s.getBoundingClientRect(), x = r.left + r.width/2, y = r.top + r.height/2;
        return words.some(w=> x > w.left && x < w.right && y > w.top && y < w.bottom); }).length;
    };

    /* a phone, motion allowed */
    let ctx = await b.newContext(phone({ serviceWorkers:'block' })); let p = await ctx.newPage();
    p.on('pageerror', e=>PAGE_ERRORS.push(e.message));
    await p.addInitScript(seed);
    await p.goto(URL,{waitUntil:'networkidle'}); await p.waitForTimeout(2500);
    /* the star check is passed as the function itself (no eval: the page's
       content security policy refuses code built from strings) */
    const v = { ...(await p.evaluate(()=>({
      hidden: document.getElementById('kv').getAttribute('aria-hidden') === 'true',
      focusable: document.querySelectorAll('#kv a,#kv button,#kv input,#kv [tabindex]:not([tabindex="-1"])').length,
      stars: document.querySelectorAll('#hsMyStars i').length, ck: document.querySelectorAll('#hsMyStars i.ck').length,
      motion: !!(window.gsap && window.Motion),
      lenis: !!(window.Motion && Motion.lenis()) || document.documentElement.classList.contains('lenis')
    }))), over: await p.evaluate(starsClear) };
    v.hidden && !v.focusable ? ok('the valley is decoration: aria-hidden, nothing in it can take focus') : fail(`valley aria-hidden=${v.hidden}, focusable inside: ${v.focusable}`);
    v.stars === 14 && v.ck === 4 ? ok('your stars: 4 check-ins and 10 days of mood make 14 stars, 4 of them bright') : fail(`your stars: ${v.stars} stars, ${v.ck} bright (want 14 and 4)`);
    v.over === 0 ? ok('no star is drawn behind the words') : fail(`${v.over} star(s) behind the words`);
    v.motion ? ok('the motion layer loaded (GSAP and motion.js, self-hosted)') : fail('the motion layer did not load');
    !v.lenis ? ok('a phone keeps native touch scrolling (no Lenis)') : fail('Lenis started on a phone');
    /* open water: the lake, on the side of the screen away from the shikara
       (a tap on the boat lights its lantern instead) */
    const kvBox = await p.evaluate(()=>{ const k = document.getElementById('kv'); k.scrollIntoView({block:'center', behavior:'instant'}); const r = k.getBoundingClientRect(),
      s = document.getElementById('kvShikara').getBoundingClientRect(), left = (s.left + s.right) / 2 < r.width / 2;
      return { x: r.left + r.width * (left ? .85 : .3), y: r.top + r.height * .9 }; });
    await p.waitForTimeout(400); await p.touchscreen.tap(kvBox.x, kvBox.y); await p.waitForTimeout(250);
    (await p.evaluate(()=>document.querySelectorAll('.kv-ripple').length)) > 0 ? ok('a tap on the lake ripples it') : fail('a tap on the lake did nothing');
    await p.evaluate(()=>document.getElementById('moodBtns').scrollIntoView({block:'center'})); await p.waitForTimeout(300);
    await p.click('#moodBtns button:nth-child(3)'); await p.waitForTimeout(300);
    const sp = await p.evaluate(()=>({ spark: document.querySelectorAll('.my-spark').length, fresh: document.querySelectorAll('#hsMyStars i.new').length,
                                       stars: document.querySelectorAll('#hsMyStars i').length }));
    sp.spark === 1 && sp.fresh === 1 && sp.stars === 15 ? ok('the day’s first mood lights a new star, and a spark rises from the tap')
      : fail(`first mood of the day: spark ${sp.spark}, new star ${sp.fresh}, stars ${sp.stars} (want 1, 1, 15)`);
    await p.waitForTimeout(2200);
    (await p.evaluate(()=>document.querySelectorAll('.my-spark').length)) === 0 ? ok('the spark is gone once it has risen') : fail('the spark stayed on the page');
    await p.evaluate(()=>showView('history')); await p.waitForTimeout(400);
    const sky = await p.evaluate(()=>{ const s = document.querySelector('#histContent .skypanel'); if(!s) return null;
      return { ck: s.querySelectorAll('.skyart > i.ck').length, aria: s.querySelector('.skyart').getAttribute('aria-hidden'),
               sum: s.querySelector('.skysum').textContent }; });
    sky && sky.ck === 4 && sky.aria === 'true' && /4/.test(sky.sum) && /11/.test(sky.sum)
      ? ok('History shows "Your sky": 4 bright stars, with the counts in words beside the picture')
      : fail('History sky wrong: ' + JSON.stringify(sky));
    await ctx.close();

    /* still: reduced motion, then "Less motion" */
    for(const [name, opts, extra] of [['reduced motion', { reducedMotion:'reduce' }, null], ['Less motion', {}, '{"still":true}']]){
      ctx = await b.newContext(phone({ serviceWorkers:'block', ...opts })); p = await ctx.newPage();
      p.on('pageerror', e=>PAGE_ERRORS.push(e.message));
      await p.addInitScript(seed);
      if(extra) await p.addInitScript(f=>localStorage.setItem('ronak-feel', f), extra);
      await p.goto(URL,{waitUntil:'networkidle'}); await p.waitForTimeout(2500);
      const s = await p.evaluate(()=>({ canvas: document.querySelectorAll('#kvBirds canvas').length, pre: document.querySelectorAll('.rk-pre').length,
                                        stars: document.querySelectorAll('#hsMyStars i').length }));
      await p.evaluate(()=>showView('history')); await p.waitForTimeout(300);
      const play = await p.evaluate(()=>document.querySelectorAll('.skyart.play').length);
      !s.canvas && !s.pre && s.stars === 14 && !play ? ok(`${name}: the same sky, standing still (no flock, nothing waiting hidden, no drawing in)`)
        : fail(`${name}: canvas ${s.canvas}, hidden ${s.pre}, stars ${s.stars}, sky drawing ${play}`);
      await ctx.close();
    }

    /* a laptop: the wheel glides on the home screen and never inside a check-in */
    ctx = await b.newContext({ viewport:{width:1280,height:800}, serviceWorkers:'block' }); p = await ctx.newPage();
    p.on('pageerror', e=>PAGE_ERRORS.push(e.message));
    await p.addInitScript(seed);
    await p.goto(URL,{waitUntil:'networkidle'}); await p.waitForTimeout(2500);
    const home = await p.evaluate(()=>!!(window.Motion && Motion.lenis()) && Motion.glides());
    await p.evaluate(()=>startTest('phq9')); await p.waitForTimeout(500);
    const inside = await p.evaluate(()=>window.Motion && Motion.glides());
    home && !inside ? ok('a laptop’s wheel glides on the home screen and scrolls natively inside a check-in')
      : fail(`Lenis: home ${home}, inside a check-in ${inside} (want true, false)`);
    await ctx.close();

    /* opening a check-in (v37): the card grows into it and leaves nothing
       behind; every card is named by its own words, so what a screen
       reader announces and what voice control answers to is what is on
       the card (WCAG 2.5.3) */
    ctx = await b.newContext(phone({ serviceWorkers:'block' })); p = await ctx.newPage();
    p.on('pageerror', e=>PAGE_ERRORS.push(e.message));
    await p.addInitScript(seed);
    await p.goto(URL,{waitUntil:'networkidle'}); await p.waitForTimeout(800);
    await p.evaluate(()=>document.querySelectorAll('#cardGrid .card')[1].click()); await p.waitForTimeout(900);
    const op = await p.evaluate(()=>({ test: document.getElementById('view-test').classList.contains('active'),
      left: document.querySelectorAll('[style*="view-transition-name"]').length, vt: document.documentElement.classList.contains('vt'),
      named: [...document.querySelectorAll('#cardGrid .card')].every(c=> !c.hasAttribute('aria-label') && !!c.querySelector('.sc-num[aria-hidden="true"]')) }));
    op.test && !op.left && !op.vt ? ok('a check-in card grows into its check-in and leaves nothing behind')
      : fail('opening a check-in from its card: ' + JSON.stringify(op));
    op.named ? ok('every check-in card is named by its own words (WCAG 2.5.3)') : fail('a check-in card still carries a summary label');
    await ctx.close();

    /* v38: the opening runs on one clock (its beats and its bar), pauses
       with the page and resumes from the same frame; a result's marker
       travels to the score as the number counts, once, and stops */
    ctx = await b.newContext(phone({ serviceWorkers:'block' })); p = await ctx.newPage();
    p.on('pageerror', e=>PAGE_ERRORS.push(e.message));
    await p.addInitScript(()=>{ ['psych-seen-overture','psych-seen-tour','psych-seen-intro'].forEach(k=>localStorage.setItem(k,'2'));
                                localStorage.setItem('ronak-feel', JSON.stringify({ sfx:false })); });
    await p.goto(URL,{waitUntil:'networkidle'}); await p.waitForTimeout(500);
    if(await p.evaluate(()=>!document.getElementById('otGate').hidden)) await p.click('#otQuiet');
    await p.waitForTimeout(2500);
    const clk = await p.evaluate(()=>{ const m = /scaleX\(([\d.]+)\)/.exec(document.getElementById('otBar').style.transform);
      return { t: otTL.t, bar: m ? +m[1] : -1 }; });
    clk.t > 1500 && clk.t < 4000 && Math.abs(clk.bar - clk.t / 9600) < .03
      ? ok(`the opening runs on one clock: ${Math.round(clk.t)}ms in, its bar at ${Math.round(clk.bar * 100)}%`)
      : fail('the opening clock and its bar disagree: ' + JSON.stringify(clk));
    const hold = await p.evaluate(()=>{
      Object.defineProperty(document, 'hidden', { configurable:true, get:()=>true }); document.dispatchEvent(new Event('visibilitychange'));
      const paused = ot.getAnimations({ subtree:true }).filter(a=> a.playState === 'paused').length;
      Object.defineProperty(document, 'hidden', { configurable:true, get:()=>false }); document.dispatchEvent(new Event('visibilitychange'));
      return { paused, after: ot.getAnimations({ subtree:true }).filter(a=> a.playState === 'paused').length };
    });
    hold.paused > 0 && hold.after === 0 ? ok('the opening holds still while the page is hidden and carries on when it is back')
      : fail('the opening did not pause with the page: ' + JSON.stringify(hold));
    await p.waitForTimeout(8000);
    const done = await p.evaluate(()=>({ up: !document.getElementById('overture').hidden, raf: otTL.raf }));
    !done.up && !done.raf ? ok('the opening ends on its own clock and leaves nothing running') : fail('the opening is still running: ' + JSON.stringify(done));
    await p.evaluate(()=>{ ['tour','intro'].forEach(i=>{ const e = document.getElementById(i); if(e) e.hidden = true; });
                           localStorage.setItem('psych-seen-primer', JSON.stringify({ phq4:1 })); startTest('phq4'); });
    await p.waitForTimeout(400);
    for(let i=0;i<8;i++){
      const s = await p.evaluate(()=>{ const st = document.getElementById('primerStart');
        if(st && !document.getElementById('primer').hidden){ st.click(); return 'primer'; }
        const bs = [...document.querySelectorAll('#qcard .bigopts button')]; if(!bs.length) return 'none'; bs[1].click(); return 'a'; });
      if(s === 'none') break; await p.waitForTimeout(450);
    }
    const sweep = await p.evaluate(()=>{ const m = document.querySelector('#sevScale .sevmarker');
      return { results: document.getElementById('view-results').classList.contains('active'), moving: m ? m.getAnimations().length : -1 }; });
    await p.waitForTimeout(900);
    const still = await p.evaluate(()=>{ const m = document.querySelector('#sevScale .sevmarker'); return m ? m.getAnimations().length : -1; });
    sweep.results && still === 0 ? ok('a result’s marker travels to its score with the count, then rests') : fail('result marker: ' + JSON.stringify({ sweep, still }));
    await ctx.close();

    /* v40: "nothing you answer leaves your phone", enforced by the browser:
       every page refuses a request to another server, and nothing in
       normal use trips the policy. And a still device (reduced motion, or
       Less motion) is never sent the motion layer at all. */
    ctx = await b.newContext(phone({ serviceWorkers:'block' })); p = await ctx.newPage();
    p.on('pageerror', e=>PAGE_ERRORS.push(e.message));
    await p.addInitScript(()=>{ window.__csp = [];
      document.addEventListener('securitypolicyviolation', e=> window.__csp.push(e.violatedDirective + ' ' + e.blockedURI)); });
    await p.addInitScript(seed);
    const cspBad = [];
    for(const pg of ['index','evidence','global','ethics','manifesto','poster','404']){
      await p.goto(BASE + pg + '.html', {waitUntil:'networkidle'}); await p.waitForTimeout(500);
      const r = await p.evaluate(async()=>{
        let sent = false; try{ await fetch('https://example.com/ronak-csp-probe'); sent = true; }catch(e){}
        await new Promise(res=> setTimeout(res, 100));
        return { sent, refused: window.__csp.some(x=> /^connect-src https:\/\/example\.com/.test(x)),
                 other: window.__csp.filter(x=> !/example\.com/.test(x)) }; });
      if(r.sent || !r.refused || r.other.length) cspBad.push(pg + ' ' + JSON.stringify(r));
    }
    !cspBad.length ? ok('every page refuses a request to another server, and nothing in normal use trips the policy')
      : fail('content security policy: ' + cspBad.join(' | '));
    await ctx.close();
    for(const [name, opts, feel] of [['reduced motion', { reducedMotion:'reduce' }, null], ['Less motion', {}, '{"still":true}']]){
      ctx = await b.newContext(phone({ serviceWorkers:'block', ...opts })); p = await ctx.newPage();
      p.on('pageerror', e=>PAGE_ERRORS.push(e.message));
      const asked = []; p.on('request', q=>{ if(/vendor\/(gsap|CustomEase|SplitText)|\/motion\.js/.test(q.url())) asked.push(q.url()); });
      await p.addInitScript(seed);
      if(feel) await p.addInitScript(f=> localStorage.setItem('ronak-feel', f), feel);
      await p.goto(URL, {waitUntil:'networkidle'}); await p.goto(BASE + 'evidence.html', {waitUntil:'networkidle'}); await p.waitForTimeout(300);
      !asked.length ? ok(`${name}: the motion layer is not downloaded at all`) : fail(`${name}: ${asked.length} motion files downloaded`);
      await ctx.close();
    }

    /* v41: the reminder the home page promises. A check-in is "Due again"
       once its last result's own interval has passed (PHQ-9 mild: 14
       days), not before (GAD-7 minimal: 28); History gives the next date;
       taking the due one clears it. */
    ctx = await b.newContext(phone({ serviceWorkers:'block' })); p = await ctx.newPage();
    p.on('pageerror', e=>PAGE_ERRORS.push(e.message));
    await p.addInitScript(()=>{
      ['psych-seen-overture','psych-seen-tour','psych-seen-intro'].forEach(k=>localStorage.setItem(k,'2'));
      sessionStorage.setItem('ronak-visit-opened','1');
      localStorage.setItem('psych-seen-primer', JSON.stringify({ phq9:1, gad7:1, phq4:1 }));
      if(!sessionStorage.getItem('due-seeded')){
        sessionStorage.setItem('due-seeded', '1');
        const ago = n=>{ const d = new Date(); d.setDate(d.getDate() - n); return d.toISOString(); };
        localStorage.setItem('psych-screener-history', JSON.stringify([
          { inst:'phq9', score:7, sev:1, bandIdx:1, safetyFlag:false, date:ago(20), ans:[1,1,1,1,1,1,1,0,0] },
          { inst:'gad7', score:2, sev:0, bandIdx:0, safetyFlag:false, date:ago(3), ans:[0,0,1,0,1,0,0] } ]));
      }
    });
    await p.goto(URL,{waitUntil:'networkidle'}); await p.waitForTimeout(600);
    const dueCards = await p.evaluate(()=>{ const c = [...document.querySelectorAll('#cardGrid .card')];
      const of = s=> c.find(x=> x.classList.contains('sc-' + s));
      return { phq9: !!of('phq9').querySelector('.sc-due'), gad7: !!of('gad7').querySelector('.sc-due'),
               phq4: !!of('phq4').querySelector('.sc-badge:not(.sc-due)'), text: (of('phq9').querySelector('.sc-due') || {}).textContent }; });
    dueCards.phq9 && !dueCards.gad7 && dueCards.phq4
      ? ok(`a check-in whose interval has passed says "${dueCards.text}"; one that is not due, and one never taken, do not`)
      : fail('due again on the cards: ' + JSON.stringify(dueCards));
    await p.evaluate(()=>showView('history')); await p.waitForTimeout(300);
    const dueHist = await p.evaluate(()=>[...document.querySelectorAll('#histContent .histblock')].map(b=>({
      h: b.querySelector('h3').textContent, due: !!b.querySelector('.histnext .due-chip'), next: (b.querySelector('.histnext') || {}).textContent || '' })));
    const hPhq9 = dueHist.find(x=> /PHQ-9/.test(x.h)), hGad7 = dueHist.find(x=> /GAD-7/.test(x.h));
    hPhq9 && hPhq9.due && hGad7 && !hGad7.due && /\d/.test(hGad7.next)
      ? ok('History shows "due again" for one, and the date of the next for the other')
      : fail('due again in History: ' + JSON.stringify(dueHist));
    await p.evaluate(()=>startTest('phq9')); await p.waitForTimeout(400);
    for(let i=0;i<12;i++){
      const before = await p.evaluate(()=> current ? current.idx : -1);
      const s = await p.evaluate(()=>{ const bs = [...document.querySelectorAll('#qcard .bigopts button')]; if(!bs.length) return 0; bs[0].click(); return 1; });
      if(!s) break;
      await waitIn(p, x=> document.getElementById('view-results').classList.contains('active') || (current && current.idx !== x), before);
    }
    await p.evaluate(()=>showView('home')); await p.waitForTimeout(300);
    const after = await p.evaluate(()=> !!document.querySelector('#cardGrid .card.sc-phq9 .sc-due'));
    !after ? ok('taking the due check-in clears its reminder') : fail('the PHQ-9 card still says due after taking it');
    await ctx.close();

    /* the reading pages: everything that waited to rise has risen, every
       split line is put back as it was */
    ctx = await b.newContext(phone({ serviceWorkers:'block' })); p = await ctx.newPage();
    p.on('pageerror', e=>PAGE_ERRORS.push(e.message));
    for(const pg of ['evidence','global','ethics','manifesto']){
      await p.goto(BASE+pg+'.html',{waitUntil:'networkidle'}); await p.waitForTimeout(400);
      const H = await p.evaluate(()=>document.documentElement.scrollHeight);
      for(let y=0; y<H; y+=350){ await p.evaluate(v=>scrollTo(0,v), y); await p.waitForTimeout(90); }
      await p.waitForTimeout(1600);
      const r = await p.evaluate(()=>({ pre: document.querySelectorAll('.rk-pre').length, lines: document.querySelectorAll('.rk-line').length }));
      !r.pre && !r.lines ? ok(`${pg}: every heading and figure has risen and been put back as written`)
        : fail(`${pg}: ${r.pre} still hidden, ${r.lines} split lines left after a full scroll`);
    }
    await ctx.close();
  }

  /* ── shared by 22 and 23 ── */
  const fs = require('fs'), path = require('path'), vm = require('vm');
  const ROOT = path.join(__dirname, '..');
  const ago = n => new Date(Date.now() - n * 864e5).toISOString();
  const entry = (inst, n, score, ans) => ({ inst, date:ago(n), score, ans, bandIdx:0, sev:0, safetyFlag:false });
  const HISTORY = [entry('phq9', 42, 21, [3,3,3,2,2,2,2,2,2]), entry('phq9', 28, 14, [2,2,2,2,2,1,1,1,1]), entry('phq9', 14, 9, [1,1,1,1,1,1,1,1,1]),
                   entry('who5', 15, 6, [2,1,1,1,1]), entry('who5', 1, 25, [5,5,5,5,5])];
  /* a returning visitor, unless told otherwise; `before` runs in the page
     ahead of its own scripts */
  const visit = async (o = {}) => {
    const ctx = await b.newContext(phone({ serviceWorkers:'block', viewport:{ width:o.w || 390, height:o.h || 844 }, ...(o.ctx || {}) }));
    ctx.setDefaultTimeout(8000);
    const p = await ctx.newPage();
    if (o.before) await p.addInitScript(o.before);
    await p.addInitScript(o => {
      if (sessionStorage.getItem('t22')) return;      /* the first page of this tab only */
      sessionStorage.setItem('t22', '1');
      if (!o.fresh) { ['psych-seen-overture','psych-seen-tour','psych-seen-intro'].forEach(k => localStorage.setItem(k, '2'));
                      sessionStorage.setItem('ronak-visit-opened', '1'); }
      localStorage.setItem('psych-prefs', JSON.stringify({ lang:o.lang || 'en', scale:o.scale || 1, theme:'light' }));
      Object.keys(o.store || {}).forEach(k => localStorage.setItem(k, JSON.stringify(o.store[k])));
    }, { lang:o.lang, scale:o.scale, store:o.store, fresh:o.fresh });
    await p.goto(BASE + (o.page || 'index.html') + (o.hash || ''), { waitUntil:'networkidle' });
    if (!o.page) await p.waitForSelector('#cardGrid .card', { timeout:15000, state:'attached' });
    await p.waitForTimeout(400);
    return p;
  };
  const shut = p => p.context().close();
  /* A tap on a page that stands still. The site glides when a script scrolls
     it, and Playwright, which brings a button into view by script, tapped in
     mid-glide on a busy machine: beside the button, so that the safety plan
     was never saved. */
  const tap = async l => {
    await l.evaluate(e => {
      const r = e.getBoundingClientRect(), y = scrollY;
      document.documentElement.style.scrollBehavior = 'auto';
      if (r.top < 0 || r.bottom > innerHeight) e.scrollIntoView({ block:'center' });
      else { scrollTo(0, y + 1); scrollTo(0, y); }      /* ends a glide already under way */
    });
    await l.tap();
    await l.page().evaluate(() => { document.documentElement.style.scrollBehavior = ''; });
  };
  const say = (good, yes, no) => good ? ok(yes) : fail(no);
  /* how much of something can be read: between the bars that stay at the top
     and whatever covers the bottom */
  const part = (p, sel) => p.evaluate(sel => {
    const e = document.querySelector(sel); if (!e || !e.getClientRects().length) return 0;
    const on = s => { const x = document.querySelector(s); return x && x.getClientRects().length ? x.getBoundingClientRect() : null; };
    const top = Math.max(0, ...['.topstrip', '.tokenbar'].map(on).filter(Boolean).map(r => r.bottom));
    const tab = on('.tabbar'), low = tab ? Math.min(innerHeight, tab.top) : innerHeight, r = e.getBoundingClientRect();
    return Math.round(100 * Math.max(0, Math.min(r.bottom, low) - Math.max(r.top, top)) / r.height);
  }, sel);
  const stored = (p, k) => p.evaluate(k => JSON.parse(localStorage.getItem(k)), k);

  /* 22 ── reading the whole app again (v42). Every one of these was live.
           The self-harm step opened part-way down, with its first words and
           Tele-MANAS above the fold; questions opened with their own text
           scrolled away; the tab bar sat on "Nearly every day"; the answer
           was lost if someone went to the helplines; a phone's Back button
           left the app; "Delete all my data" left three kinds of it behind;
           and a record on a small phone was cut off at the edge. */
  if (section('22. EVERY STEP OPENS WHERE IT STARTS, AND NOTHING IS LOST'))
  {
    /* ── a check-in by thumb on a small phone, opened from half-way down home ── */
    for (const lang of ['en','ta']) {
      const p = await visit({ lang, w:360, h:640 });
      await p.evaluate(() => window.scrollTo({ top:1400, behavior:'instant' }));
      await p.evaluate(() => startTest('phq9')); await p.waitForTimeout(700);
      const first = await part(p, '#primerHead');
      await tap(p.locator('#primerStart')); await p.waitForTimeout(600);
      const read = [];
      for (let i = 0; i < 9; i++) {
        read.push(await part(p, '#qLabel'));
        await tap(p.locator('#qcard .bigopts button').nth(i % 4 === 3 ? 3 : 1)); await p.waitForTimeout(520);
      }
      say(first === 100 && read.every(x => x === 100), `${lang} 360×640: the four facts and all nine questions open with their words in view`,
        `${lang} 360×640: facts ${first}% in view, questions ${read.join(' ')}% (want 100)`);
      const s = { title: await part(p, '#safeNowTitle'), tele: await part(p, '#safeNowLines a[href="tel:14416"]'), ...(await p.evaluate(() => {
        const shown = q => [...document.querySelectorAll(q)].some(e => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden');
        return { step:document.body.dataset.step, ooh:shown('.ooh-slot > *') || shown('.ooh-guide .ooh-svg'), tabs:shown('.tabbar') };
      })) };
      say(s.step === 'safe' && s.title === 100 && s.tele === 100, `${lang} 360×640: the safety step opens at its first words, with Tele-MANAS in view`,
        `${lang} 360×640: safety step "${s.step}", first words ${s.title}%, Tele-MANAS ${s.tele}% in view`);
      say(!s.ooh && !s.tabs, `${lang}: nothing playful and no tab bar on the safety step`, `${lang}: on the safety step Ooh=${s.ooh}, tab bar=${s.tabs}`);
      const kept = await stored(p, 'psych-screener-history');
      say(kept && kept.length === 1 && kept[0].safetyFlag === true, `${lang}: the answers are saved before the safety step asks for anything`,
        `${lang}: before the safety step was answered, storage held ${JSON.stringify(kept)}`);
      if (lang === 'en') {
        await tap(p.locator('#safeNowHelp')); await p.waitForTimeout(700);
        const help = await p.evaluate(() => document.body.dataset.view);
        await p.goBack(); await p.waitForTimeout(700);
        const back = await p.evaluate(() => document.body.dataset.view + ' ' + document.body.dataset.step);
        say(help === 'resources' && back === 'test safe', 'Back from the helplines returns to the safety step', `helplines opened "${help}", Back led to "${back}"`);
        await tap(p.locator('#safeNowGo')); await p.waitForTimeout(900);
        const n = (await stored(p, 'psych-screener-history')).length;
        say(n === 1, 'finishing afterwards keeps one entry, not two', `finishing after the safety step left ${n} entries`);
        const [file] = await Promise.all([p.waitForEvent('download'), tap(p.locator('#icsBtn'))]);
        const ics = fs.readFileSync(await file.path(), 'utf8'), day = await p.evaluate(() => dkey(dueDate(lastResult)).replace(/-/g, ''));
        say(ics.includes(`\r\nDTSTART:${day}T090000\r\n`) && !/PHQ|depress|score/i.test(ics), 'the reminder is nine in the morning on the due day, and says nothing about health',
          `the reminder file is wrong: ${(ics.match(/DTSTART.*/) || ['no DTSTART'])[0]} (want ${day}T090000)`);
      }
      await shut(p);
    }

    /* ── the helplines from the safety step, then home: nothing half-open is left behind ── */
    {
      const p = await visit({ store:{ 'psych-seen-primer':['phq9'] } });
      await p.evaluate(() => { startTest('phq9'); current.answers = [0,0,0,0,0,0,0,0,null]; current.idx = 8; renderQ(); }); await p.waitForTimeout(400);
      await tap(p.locator('#qcard .bigopts button').nth(1)); await p.waitForTimeout(500);
      await tap(p.locator('#safeNowHelp')); await p.waitForTimeout(500);
      await tap(p.locator('.tabbar a[data-view="home"]')); await p.waitForTimeout(900);
      await p.evaluate(() => startTest('phq9')); await p.waitForTimeout(500);
      const m = await p.evaluate(() => ({ step:document.body.dataset.step, q:current.idx, blank:current.answers.every(v => v === null), safe:!document.getElementById('safeNow').hidden }));
      const n = (await stored(p, 'psych-screener-history')).length;
      say(m.step === 'question' && m.q === 0 && m.blank && !m.safe && n === 1, 'after the helplines and home, the next check-in is a new one from question one', `after the helplines and home: ${JSON.stringify(m)}, saved ${n}`);
      await shut(p);
    }

    /* ── the phone's own Back button ── */
    {
      const p = await visit(); const trail = [];
      const at = () => p.evaluate(() => { const v = document.body.dataset.view || viewNow(); return v === 'test' ? (document.body.dataset.step === 'question' ? 'q' + (current.idx + 1) : document.body.dataset.step) : v; });
      await p.evaluate(() => startTest('gad7')); await p.waitForTimeout(600);
      await tap(p.locator('#primerStart')); await p.waitForTimeout(500);
      await tap(p.locator('#qcard .bigopts button').nth(1)); await p.waitForTimeout(500);
      trail.push(await at());
      for (let i = 0; i < 3 && trail[trail.length - 1] !== 'home'; i++) { await p.goBack(); await p.waitForTimeout(700); trail.push(await at()); }
      say(/^q2 q1 (primer )?home$/.test(trail.join(' ')) && p.url().startsWith(BASE), `Back retraces a check-in: ${trail.join(' → ')}`, `Back went ${trail.join(' → ')} (${p.url()})`);
      await shut(p);
    }

    /* ── a record, on the smallest screen with the largest text ── */
    for (const lang of ['en','ta','te']) {
      const p = await visit({ lang, w:320, scale:1.35, hash:'#history', store:{ 'psych-screener-history':HISTORY } });
      const m = await p.evaluate(() => {
        const cut = [], small = [], gone = [];
        document.querySelectorAll('.histblock').forEach(h => {
          const box = h.getBoundingClientRect();
          h.querySelectorAll('h3, p, td, button').forEach(e => { const r = e.getBoundingClientRect(); if (r.width && (r.right > box.right + 1 || r.left < box.left - 1)) cut.push(e.tagName + ' ' + e.textContent.trim().slice(0, 18)); });
          h.querySelectorAll('.chartwrap').forEach(w => {
            const wr = w.getBoundingClientRect(), dots = [...w.querySelectorAll('svg circle')], last = dots[dots.length - 1].getBoundingClientRect();
            if (last.right > Math.min(wr.right, innerWidth) + 1) gone.push(w.dataset.inst);
            w.querySelectorAll('svg text').forEach(t => { const px = parseFloat(getComputedStyle(t).fontSize) * (w.querySelector('svg').getBoundingClientRect().width / w.querySelector('svg').viewBox.baseVal.width || 1); if (px < 11) small.push(t.textContent + ' ' + px.toFixed(1)); });
          });
        });
        return { blocks:document.querySelectorAll('.histblock').length, charts:document.querySelectorAll('.chartwrap svg').length, cut, small, gone, sw:document.documentElement.scrollWidth };
      });
      say(m.blocks === 2 && m.charts === 2 && !m.cut.length && !m.small.length && !m.gone.length && m.sw <= 320, `${lang} 320px at 135%: the record, its results and both charts fit, labels 11px or more`,
        `${lang} 320px at 135%: ${JSON.stringify(m)}`);
      await shut(p);
    }

    /* ── Help: a number on the first screen, and no number broken in two ── */
    for (const [lang, w, h, scale] of [['en', 360, 640, 1], ['ta', 320, 568, 1], ['te', 320, 844, 1.35], ['ta', 360, 740, 1.35]]) {
      const p = await visit({ lang, w, h, scale, hash:'#resources' });
      const top = await part(p, '#resIndia a[href="tel:14416"]');
      const split = await p.evaluate(() => [...document.querySelectorAll('.num')].filter(e => e.getClientRects().length > 1).map(e => e.textContent));
      say(top === 100 && !split.length, `${lang} ${w}×${h} at ${scale * 100}%: Tele-MANAS is on Help's first screen and no number is split over two lines`,
        `${lang} ${w}×${h} at ${scale * 100}%: Tele-MANAS ${top}% in view on opening, split numbers: ${split.join(', ') || 'none'}`);
      await shut(p);
    }

    /* ── the safety plan, the backup, and what "delete all" means ── */
    {
      const p = await visit({ hash:'#resources', store:{ 'psych-screener-history':HISTORY, 'psych-intro-answers':[true,false,true] } });
      await p.evaluate(() => { document.getElementById('spPlan').open = true; });
      await p.fill('#spWarning', 'not sleeping'); await p.fill('#spTrusted', 'Meera, ९८२०० १२३४५');
      await tap(p.locator('#spSaveBtn')); await p.waitForTimeout(200);
      const call = await p.evaluate(() => { const a = document.querySelector('#spCalls a'); return a ? a.getAttribute('href') : null; });
      say(call === 'tel:9820012345', 'a number written in the plan becomes a button that calls it', `the plan's number became ${call}`);
      await p.evaluate(() => { setMood(4); localStorage.setItem('pledge-total', '1'); showView('history'); }); await p.waitForTimeout(500);
      const [file] = await Promise.all([p.waitForEvent('download'), tap(p.locator('#exportBtn'))]);
      const raw = fs.readFileSync(await file.path()), out = JSON.parse(raw);
      say(out.history.length === 5 && out.plan && out.plan.warning === 'not sleeping' && Object.keys(out.mood).length === 1 && out.intro.length === 3,
        'the backup holds the check-ins, the moods, the safety plan and the opening answers', `the backup holds ${out.history.length} check-ins, plan ${JSON.stringify(out.plan)}, moods ${JSON.stringify(out.mood)}, opening answers ${JSON.stringify(out.intro)}`);
      p.on('dialog', d => d.accept());
      await tap(p.locator('#clearBtn')); await p.waitForTimeout(400);
      const left = await p.evaluate(() => ({ keys:Object.keys(localStorage).filter(k => /history|mood|plan|intro-answers|primer|pledge/.test(k)), typed:document.getElementById('spWarning').value, blocks:document.querySelectorAll('.histblock').length }));
      say(!left.keys.length && !left.typed && !left.blocks, '"Delete all my data" leaves none of it, in storage or on the screen', `after deleting, still there: ${JSON.stringify(left)}`);
      await p.setInputFiles('#importFile', { name:'ronak-data.json', mimeType:'application/json', buffer:raw });
      const again = await waitIn(p, () => document.querySelectorAll('.histblock').length === 2 && document.getElementById('spWarning').value === 'not sleeping' && Object.keys(loadMood()).length === 1);
      say(again, 'and the backup brings all of it back', 'the backup did not restore everything');
      await shut(p);
    }

    /* ── browsers that forget (Safari, any browser on an iPhone) say so ── */
    for (const forgets of [true, false]) {
      const p = await visit({ hash:'#history', before:forgets ? () => { window.GestureEvent = function(){}; } : null, store:{ 'psych-screener-history':HISTORY } });
      const t = await p.evaluate(() => { const n = document.getElementById('keepNote'); return n.hidden ? '' : n.innerText; });
      say(forgets ? /about a week/.test(t) : t === '', forgets ? 'where the browser can erase the record after a week, History says so' : 'where it does not, there is no such note', `forgetful browser=${forgets}, note "${t.slice(0, 60)}"`);
      await shut(p);
    }

    /* ── Talk opens at its heading; labels in joined scripts are not spaced ── */
    {
      const p = await visit({ lang:'hi', w:360, h:640 });
      await p.evaluate(() => { window.scrollTo({ top:1600, behavior:'instant' }); showView('guide'); }); await p.waitForTimeout(800);
      const head = await part(p, '#guideH1');
      say(head === 100, 'Talk opens at its heading', `Talk opened with ${head}% of its heading in view`);
      const spaced = await p.evaluate(() => [...document.querySelectorAll('body *')].filter(e => parseFloat(getComputedStyle(e).letterSpacing) > 0 && [...e.childNodes].some(n => n.nodeType === 3 && /[\u0900-\u0D7F]/.test(n.data))).length);
      say(!spaced, 'no Hindi word is pulled apart by letter spacing', `${spaced} Hindi label(s) have their letters spaced out`);
      await shut(p);
    }
  }

  /* 23 ── words, pages and sources (v42). 45 strings were English in four
           languages; the not-found page lost its styles at most addresses;
           the evidence page and the doctor's sheet claimed more than the
           studies they named. */
  if (section('23. WORDS, PAGES AND SOURCES'))
  {
    /* ── six languages, word for word ── */
    const I18N = {};
    for (const l of ['en','hi','mr','bn','ta','te']) {
      const box = { window:{} }; vm.createContext(box);
      vm.runInContext(fs.readFileSync(path.join(ROOT, `i18n.${l}.js`), 'utf8').replace(/^\uFEFF/, ''), box);
      I18N[l] = box.window.I18N[l];
    }
    const flat = (o, at = '', out = {}) => {
      if (o && typeof o === 'object') Object.keys(o).forEach(k => flat(o[k], at ? at + '.' + k : k, out)); else out[at] = o;
      return out;
    };
    const EN = flat(I18N.en), KEYS = Object.keys(EN);
    const marks = s => (String(s).match(/\{\w+\}/g) || []).sort().join(' ');
    const numbers = s => (String(s).match(/14416|9999-?666-?555|\b112\b/g) || []).sort().join(' ');
    /* a name is the same in every language, and so is the face Ooh makes */
    const NAMES = /^(ui\.shareToolTitle|ooh\.name|inst\.\w+\.name)$/;
    const mood = k => /^ooh\..*\.0$/.test(k) && /^[a-z]+$/.test(EN[k]);
    for (const l of ['hi','mr','bn','ta','te']) {
      const M = flat(I18N[l]);
      const bad = [
        ...KEYS.filter(k => !(k in M)).map(k => 'missing ' + k),
        ...Object.keys(M).filter(k => !(k in EN)).map(k => 'only here ' + k),
        ...KEYS.filter(k => typeof EN[k] === 'string' && M[k] === EN[k] && /[A-Za-z]{4}/.test(EN[k]) && !NAMES.test(k) && !mood(k)).map(k => 'still English ' + k),
        ...KEYS.filter(k => mood(k) && k in M && M[k] !== EN[k]).map(k => 'another mood ' + k),
        ...KEYS.filter(k => k in M && marks(EN[k]) !== marks(M[k])).map(k => 'placeholders ' + k),
        ...KEYS.filter(k => k in M && numbers(EN[k]) !== numbers(M[k])).map(k => 'helpline digits ' + k)
      ];
      say(!bad.length, `${l}: all ${KEYS.length} strings are there, in ${l}, with the same placeholders and helpline numbers`,
        `${l}: ${bad.length} string(s) differ: ${bad.slice(0, 6).join(', ')}`);
    }

    /* ── the browser is asked once to keep the record; Firefox is not, because
          it answers with a question of its own ── */
    for (const fox of [false, true]) {
      const p = await visit({ ctx:fox ? { userAgent:'Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0' } : {},
        before:() => { window.__asked = 0; Object.defineProperty(navigator, 'storage', { configurable:true, value:{ persist:() => { window.__asked++; return Promise.resolve(true); } } }); } });
      const n = await p.evaluate(() => { const first = window.__asked; setMood(3); setMood(4); setMood(5); return [first, window.__asked]; });
      say(n[0] === 0 && n[1] === (fox ? 0 : 1), fox ? 'Firefox is not asked, so no one meets a permission box' : 'once something is saved, the browser is asked once to keep it', `storage was requested ${n[0]} time(s) before saving and ${n[1]} after (Firefox: ${fox})`);
      await shut(p);
    }

    /* ── the WHO-5 carries its credit, and only the WHO-5 ── */
    {
      const p = await visit(); const seenOn = [];
      for (const id of ['phq4','phq9','gad7','who5','auditc']) seenOn.push([id, await p.evaluate(id => { startTest(id); const e = document.getElementById('testCredit'); return !e.hidden && /World Health Organization/.test(e.textContent); }, id)]);
      const on = seenOn.filter(x => x[1]).map(x => x[0]).join(' ');
      say(on === 'who5', "the WHO-5 shows the credit its licence asks for, and nothing else does", `the WHO-5 credit shows on: ${on || 'none'}`);
      await shut(p);
    }

    /* ── nothing behind the opening can take the focus, the skip link included ── */
    {
      const p = await visit({ fresh:true });
      const up = await waitIn(p, () => document.querySelector('a.skip').inert, null, 6000);
      const covered = await p.evaluate(() => {
        const tel = [...document.querySelectorAll('.topstrip a[href^="tel:"]')];
        return tel.length === 3 && tel.every(a => { const r = a.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !a.closest('[inert]') && !!hit && a.contains(hit); });
      });
      say(up && covered, 'while the opening plays the skip link rests and the helplines stay reachable', `under the opening: skip link inert=${up}, helplines reachable=${covered}`);
      await shut(p);
    }

    /* ── the not-found page, at the addresses GitHub Pages answers with it ── */
    {
      const HOST = 'https://aryanmanhas12.github.io';
      const TYPE = { '.html':'text/html', '.js':'text/javascript', '.mjs':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.png':'image/png', '.woff2':'font/woff2', '.webmanifest':'application/manifest+json' };
      const ctx = await b.newContext(phone({ serviceWorkers:'block' }));
      for (const at of ['/Psych/nope', '/Psych/help/numbers', '/Psych/a/b/c.html']) {
        const p = await ctx.newPage(), missing = [];
        await p.route('**/*', r => {
          const u = r.request().url(); if (!u.startsWith(HOST)) return r.abort();
          const pn = decodeURIComponent(u.slice(HOST.length).replace(/[?#].*$/, '')), f = path.join(ROOT, pn.replace(/^\/Psych\//, '') || 'index.html');
          const real = pn.startsWith('/Psych/') && fs.existsSync(f) && fs.statSync(f).isFile();
          if (!real && r.request().resourceType() !== 'document') missing.push(pn);
          const g = real ? f : path.join(ROOT, '404.html');
          return r.fulfill({ status:real ? 200 : 404, body:fs.readFileSync(g), contentType:TYPE[path.extname(g)] || 'application/octet-stream' });
        });
        await p.goto(HOST + at); await p.waitForTimeout(700);
        const home = await p.evaluate(() => document.querySelector('a.brand').href);
        say(!missing.length && /\/Psych\/(index\.html)?(#.*)?$/.test(home), `not found at ${at}: styled, and its way home works`, `not found at ${at}: home is ${home}, missing ${missing.slice(0, 3).join(' ')}`);
        await p.close();
      }
      await ctx.close();
    }

    /* ── the poster follows the app's language and stays one sheet ── */
    {
      const p = await visit({ page:'poster.html', lang:'ta' });
      const first = await p.evaluate(() => ({ lang:document.getElementById('lang').value, sheet:document.getElementById('sheet').innerText }));
      say(first.lang === 'ta' && /[\u0B80-\u0BFF]/.test(first.sheet) && first.sheet.includes('14416') && first.sheet.includes('9999-666-555'), 'the poster opens in the language chosen in the app, with the numbers on it', `the poster opened in "${first.lang}"`);
      await p.emulateMedia({ media:'print' }); await p.setViewportSize({ width:1000, height:1200 });
      const tall = await p.evaluate(() => { const s = document.getElementById('lang'); return [...s.options].map(o => { s.value = o.value; s.dispatchEvent(new Event('change')); return [o.value, Math.round(document.getElementById('sheet').scrollHeight / 96 * 25.4)]; }).filter(x => x[1] > 298); });
      say(!tall.length, 'and prints on one A4 sheet in all six', `too tall for A4 (mm): ${JSON.stringify(tall)}`);
      await shut(p);
    }

    /* ── the pledge is a promise on this phone, and remembers it ── */
    {
      const p = await visit({ page:'manifesto.html' });
      await p.evaluate(() => document.getElementById('pledgeBtn').click());
      await p.reload({ waitUntil:'networkidle' }); await p.waitForTimeout(300);
      const t = await p.evaluate(() => ({ btn:document.getElementById('pledgeBtn').textContent, said:document.getElementById('pledgeCount').textContent }));
      say(/✓/.test(t.btn) && !/\d/.test(t.said), 'the pledge is remembered on this phone and counts nobody', `after a reload the pledge says "${t.btn}" and "${t.said}"`);
      await shut(p);
    }

    /* ── every claim leads to its source, on the page and on the doctor's sheet ── */
    {
      const p = await visit({ page:'evidence.html' });
      const e = await p.evaluate(() => {
        const list = document.querySelector('#references ol'), refs = [...list.children].map(li => ({ text:li.textContent, pubmed:!!li.querySelector('a[href^="https://pubmed.ncbi.nlm.nih.gov/"]') }));
        const body = [...document.querySelectorAll('main section')].filter(s => !s.contains(list)).map(s => s.textContent).join(' ');
        return { refs, cited:[...new Set((body.match(/\[\d+\]/g) || []).map(x => +x.slice(1, -1)))] };
      });
      await shut(p);
      const n = e.refs.length, un = e.refs.map((_, i) => i + 1).filter(i => !e.cited.includes(i)), over = e.cited.filter(i => i > n), dry = e.refs.filter(r => !r.pubmed).length;
      say(n > 30 && !un.length && !over.length && !dry, `all ${n} references are cited, numbered right and linked to PubMed`, `${n} references: never cited ${un.join(' ') || 'none'}, no such number ${over.join(' ') || 'none'}, without a PubMed link ${dry}`);
      const q = await visit();
      const prov = await q.evaluate(() => Object.keys(PROV).map(k => [k, PROV[k].ops]));
      await shut(q);
      const lost = [];
      prov.forEach(([k, ops]) => (ops.match(/\(([^()]*?\b(19|20)\d\d)\)/g) || []).forEach(c => {
        const who = c.replace(/^\((.*;\s*)?/, '').match(/^[^\s,&]+/)[0], year = c.match(/(\d{4})\)$/)[1];
        if (!e.refs.some(r => r.text.includes(who) && r.text.includes(year))) lost.push(`${k}: ${who} ${year}`);
      }));
      say(prov.length === 5 && !lost.length, "every study named on the doctor's sheet is in that list", `on the sheet but not on the evidence page: ${lost.join(', ')}`);
    }
  }

  /* 24 ── every shape of screen (v42). The app's tour says the crisis numbers
           are "pinned to the top of every page". Above phone width they
           scrolled away with it, and lay under the opening, the tour and the
           settings: on a laptop, a tablet or a phone held sideways nobody
           could tap them there. On short screens four of the five check-in
           cards never showed their last line, and Begin itself could be below
           the edge. */
  if (section('24. THE NUMBERS ARE ALWAYS IN REACH, AND SO IS EVERY CARD'))
  {
    const mouse = { isMobile:false, hasTouch:false };
    const SHAPES = [['laptop',1280,800,mouse], ['tablet',820,1180], ['phone sideways',844,390], ['phone',390,844]];
    /* how many of the strip's three numbers a finger would really reach */
    const dials = p => p.evaluate(() => [...document.querySelectorAll('.topstrip a[href^="tel:"]')].filter(a => {
      const r = a.getBoundingClientRect(), top = r.width ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
      return top && (a === top || a.contains(top));
    }).length);
    const jump = (p, y) => p.evaluate(y => window.scrollTo({ top:y, behavior:'instant' }), y);

    /* ── the three numbers, in everything the app can be showing ── */
    await Promise.all(SHAPES.map(async ([name, w, h, ctx]) => {
      const p = await visit({ w, h, ctx, fresh:true }), lost = []; let n = 0;
      const mark = async where => { n++; const d = await dials(p); if (d !== 3) lost.push(`${where} ${d}/3`); };
      const go = async (fn, ms) => { await p.evaluate(fn); await p.waitForTimeout(ms); };
      await p.waitForTimeout(500); await mark('Begin');
      await go(() => document.getElementById('otBegin').click(), 900); await mark('the opening');
      await go(() => { document.getElementById('overture').hidden = true; introStart(); }, 900); await mark('the three questions');
      await go(() => introFinish(false), 600);
      await go(() => { const t = document.getElementById('tour'); if (t.hidden) tourStart(); }, 700); await mark('the tour');
      await go(() => document.getElementById('tourSkip').click(), 400);
      await jump(p, 1500); await p.waitForTimeout(300); await mark('home, scrolled'); await jump(p, 0);
      await go(() => toggleSettings(true), 400); await mark('settings'); await go(() => toggleSettings(false), 200);
      await go(() => startTest('phq9'), 500); await mark('the four facts');
      await go(() => document.getElementById('primerStart').click(), 500); await mark('a question');
      for (let i = 0; i < 9; i++) await go(() => document.querySelectorAll('#qcard .bigopts button')[1].click(), 330);
      await p.waitForTimeout(300); await mark('the safety step');
      await go(() => document.getElementById('safeNowGo').click(), 800); await mark('a result');
      await jump(p, 1200); await p.waitForTimeout(300); await mark('a result, scrolled');
      say(!lost.length, `${name} ${w}×${h}: all three numbers can be tapped on all ${n} screens`, `${name} ${w}×${h}: numbers out of reach on ${lost.join(', ')}`);
      await shut(p);
    }));
    await Promise.all([['laptop',1280,800,mouse], ['phone sideways',844,390]].map(async ([name, w, h, ctx]) => {
      const lost = [], p = await visit({ w, h, ctx, page:'evidence.html' });
      for (const pg of ['evidence','manifesto','ethics','global','404']) {
        if (pg !== 'evidence') { await p.goto(BASE + pg + '.html', { waitUntil:'networkidle' }); await p.waitForTimeout(250); }
        await jump(p, 900); await p.waitForTimeout(250);
        const d = await dials(p); if (d !== 3) lost.push(`${pg} ${d}/3`);
      }
      say(!lost.length, `${name} ${w}×${h}: and on the reading pages, scrolled`, `${name} ${w}×${h}: numbers out of reach on ${lost.join(', ')}`);
      await shut(p);
    }));

    /* ── above phone width the strip stays one line, in the largest text ── */
    {
      const tall = [];
      await Promise.all(['en','hi','mr','bn','ta','te'].map(async lang => {
        const p = await visit({ lang, scale:1.35, w:641, h:900 });
        for (const w of [568, 641, 700, 844, 932, 1001, 1024, 1280]) {
          if (w === 568) await p.setViewportSize({ width:568, height:320 }); else await p.setViewportSize({ width:w, height:w === 844 || w === 932 ? 390 : 900 });
          await p.waitForTimeout(100);
          const o = await p.evaluate(() => { const s = document.querySelector('.topstrip'); return { h:Math.round(s.offsetHeight), rows:new Set([...s.querySelectorAll('a[href^="tel:"]')].map(a => Math.round(a.getBoundingClientRect().top))).size }; });
          if (w > 640 && o.rows > 1 || o.h > 62 && w > 640 || w === 568 && o.h > 100) tall.push(`${lang} ${w}px: ${o.rows} line(s), ${o.h}px`);
        }
        await shut(p);
      }));
      say(!tall.length, 'the strip is one line above phone width, in six languages and the largest text', `the strip wraps: ${tall.join('; ')}`);
    }

    /* ── every check-in card can be read to its foot: how long, and Start ── */
    await Promise.all([[640,360,'en',1], [844,390,'ta',1.35], [360,640,'te',1.35], [320,568,'en',1.35], [390,844,'en',1]].map(async ([w, h, lang, scale]) => {
      const p = await visit({ w, h, lang, scale, ctx:{ reducedMotion:'reduce' } });
      const foot = await p.evaluate(() => {
        const cards = [...document.querySelectorAll('#cardGrid .card')], best = cards.map(() => 0), grid = document.getElementById('cardGrid');
        const start = grid.getBoundingClientRect().top + scrollY, strip = document.querySelector('.topstrip');
        for (let y = start - innerHeight; y < start + grid.offsetHeight; y += 24) {
          window.scrollTo({ top:y, behavior:'instant' });
          const top = strip.getBoundingClientRect().bottom;
          cards.forEach((c, i) => {
            const r = c.querySelector('.sc-foot').getBoundingClientRect(), next = cards[i + 1] ? cards[i + 1].getBoundingClientRect().top : innerHeight;
            best[i] = Math.max(best[i], Math.round(100 * Math.max(0, Math.min(r.bottom, innerHeight, next) - Math.max(r.top, top)) / r.height));
          });
        }
        return best;
      });
      say(foot.length === 5 && foot.every(x => x >= 95), `${lang} ${w}×${h} at ${scale * 100}%: all five check-in cards show their last line, with Start`,
        `${lang} ${w}×${h} at ${scale * 100}%: the last line of the cards shows at best ${foot.join(' ')}%`);
      await shut(p);
    }));

    /* ── a short screen: Begin, and every step of the tour ── */
    await Promise.all([[640,360,'en',1], [844,390,'ta',1.35], [320,568,'te',1.35]].map(async ([w, h, lang, scale]) => {
      const p = await visit({ w, h, lang, scale, fresh:true }); await p.waitForTimeout(500);
      const begin = [];
      for (const id of ['otBegin','otQuiet']) begin.push(await p.evaluate(async id => {
        const e = document.getElementById(id); e.scrollIntoView({ block:'center', behavior:'instant' }); await new Promise(r => setTimeout(r, 60));
        const r = e.getBoundingClientRect(); return r.top >= document.querySelector('.topstrip').getBoundingClientRect().bottom - 1 && r.bottom <= innerHeight + 1 && r.left >= 0 && r.right <= innerWidth;
      }, id));
      say(begin.every(Boolean), `${lang} ${w}×${h} at ${scale * 100}%: Begin and Begin in silence can both be reached`, `${lang} ${w}×${h} at ${scale * 100}%: Begin ${begin[0]}, Begin in silence ${begin[1]}`);
      await p.evaluate(() => { document.getElementById('overture').hidden = true; document.getElementById('otGate').hidden = true; introStart(); introFinish(false); const t = document.getElementById('tour'); if (t.hidden) tourStart(); });
      const bad = [];
      for (let i = 0; i < 8; i++) {
        await p.waitForTimeout(720);
        const o = await p.evaluate(() => {
          if (document.getElementById('tour').hidden) return null;
          const c = document.getElementById('tourCard').getBoundingClientRect(), s = document.querySelector('.topstrip').getBoundingClientRect();
          const next = document.getElementById('tourNext'); next.scrollIntoView({ block:'nearest', behavior:'instant' }); const n = next.getBoundingClientRect();
          const ok = c.top >= s.bottom - 1 && c.bottom <= innerHeight + 1 && n.top >= s.bottom && n.bottom <= innerHeight + 1;
          const at = `${Math.round(c.top)}–${Math.round(c.bottom)} (strip ends at ${Math.round(s.bottom)})`; next.click(); return { ok, at };
        });
        if (!o) break; if (!o.ok) bad.push(`step ${i + 1} ${o.at}`);
      }
      say(!bad.length, `${lang} ${w}×${h} at ${scale * 100}%: every step of the tour stays between the strip and the foot of the screen`, `${lang} ${w}×${h} at ${scale * 100}%: the tour's card is out of bounds: ${bad.join(', ')}`);
      await shut(p);
    }));

    /* ── nothing floats over a helpline, and no music beside the red panel ── */
    const corner = p => p.evaluate(() => [...document.querySelectorAll('.ooh-guide:not([hidden]) button')].filter(b => !b.closest('[hidden]') && b.getClientRects().length).length);
    await Promise.all([['en',390,844], ['ta',320,640]].map(async ([lang, w, h]) => {
      const p = await visit({ lang, w, h, hash:'#resources' }), over = {};
      await p.evaluate(() => { const x = document.querySelector('.ooh-strip .ooh-x'); if (x) x.click(); }); await p.waitForTimeout(400); over.help = await corner(p);
      await p.evaluate(() => { RonakMusic.begin(); }); await p.waitForTimeout(300);
      await p.evaluate(() => startTest('phq9')); await p.waitForTimeout(400); await pastPrimer(p, lang);
      for (let i = 0; i < 9; i++) { await p.evaluate(() => document.querySelectorAll('#qcard .bigopts button')[1].click()); await p.waitForTimeout(330); }
      await p.waitForTimeout(300);
      await p.evaluate(() => document.getElementById('safeNowHelp').click()); await p.waitForTimeout(700); const quietHelp = await p.evaluate(() => !RonakMusic.running);
      await p.goBack(); await p.waitForTimeout(600);
      await p.evaluate(() => document.getElementById('safeNowGo').click()); await p.waitForTimeout(900); over.result = await corner(p);
      const quietResult = await p.evaluate(() => !RonakMusic.running);
      say(!over.help && !over.result, `${lang} ${w}px: the corner is empty while helplines are on the screen`, `${lang} ${w}px: corner buttons over the helplines (${JSON.stringify(over)})`);
      say(quietHelp && quietResult, `${lang}: no music on the helplines or the result after the safety step`, `${lang}: music plays, helplines quiet ${quietHelp}, result quiet ${quietResult}`);
      if (lang === 'en') {
        const gap = await p.evaluate(() => { const b = document.getElementById('safetyBox'); let e = b.previousElementSibling; while (e && !e.offsetHeight) e = e.previousElementSibling; return Math.round(b.getBoundingClientRect().top - e.getBoundingClientRect().bottom); });
        say(gap >= 14, `the red panel stands clear of the title above it (${gap}px)`, `the red panel is ${gap}px from the title above it`);
        const bar = await p.evaluate(() => { const c = getComputedStyle(document.querySelector('.tabbar'), '::before').backgroundColor, m = c.match(/[\d.]+/g) || []; return c.startsWith('rgba') ? +m[3] : c.startsWith('rgb') ? 1 : 0; });
        say(bar === 1, 'the tab bar is solid, so no words show through its labels', `the tab bar is ${Math.round(bar * 100)}% solid`);
      }
      await shut(p);
    }));

    /* ── Back to home lands on the line that was being read, motion and all ── */
    await Promise.all([[390,844,.12,'guide'], [390,844,.8,'resources'], [1280,800,.3,'resources',mouse], [1280,800,.95,'test',mouse]].map(async ([w, h, share, to, ctx]) => {
      const p = await visit({ w, h, ctx }); await p.waitForTimeout(400);
      await p.evaluate(s => window.scrollTo({ top:Math.round((document.documentElement.scrollHeight - innerHeight) * s), behavior:'instant' }), share); await p.waitForTimeout(700);
      const at = () => p.evaluate(() => {
        const top = e => { let y = 0; for (; e; e = e.offsetParent) y += e.offsetTop; return y; };
        window.__mark = window.__mark || [...document.querySelectorAll('#view-home .hs-copy > *:not(.ooh-slot), #view-home > .wrap > *')].filter(e => e.offsetHeight).sort((a, b) => Math.abs(top(a) - scrollY - innerHeight / 2) - Math.abs(top(b) - scrollY - innerHeight / 2))[0];
        return Math.round(top(window.__mark) - scrollY);
      });
      const before = await at();
      await p.evaluate(to => to === 'test' ? startTest('gad7') : showView(to), to); await p.waitForTimeout(700);
      await p.goBack(); await p.waitForTimeout(1300);
      const home = await p.evaluate(() => document.body.dataset.view === 'home'), after = home ? await at() : null;
      say(home && Math.abs(after - before) <= 2, `${w}px, ${Math.round(share * 100)}% down: Back from ${to} returns to the same line`, `${w}px, ${Math.round(share * 100)}% down: Back from ${to} ${home ? `is ${after - before}px off` : 'did not return home'}`);
      await shut(p);
    }));
  }

  /* 25 ── the words people have, in the fonts and sizes they have (v42).
           A site that uses each phone's own font is a different width on
           each: CI's machine, a laptop and an Android phone disagree by a
           tenth or more, and Tamil is the widest. In Android's own Tamil,
           answers ran past their buttons and lost their endings. In large
           text, and in Tamil on a small phone, the opening questions opened
           with the question scrolled away, the call buttons on a risk result
           were under the tab bar, and the check-in drawings vanished. The
           tour's card hid some of its words on nearly every phone. */
  if (section('25. EVERY SCREEN HOLDS ITS WORDS, IN EVERY LANGUAGE AND SIZE'))
  {
    const bad = {}, LANGS = ['en','hi','mr','bn','ta','te'], still = { reducedMotion:'reduce' };
    const note = (k, m) => (bad[k] = bad[k] || []).push(m);
    const told = (k, yes, no) => say(!bad[k], yes, `${no}: ${(bad[k] || []).join('; ')}`);
    const size = async (p, w, h, scale) => { await p.setViewportSize({ width:w, height:h }); await p.evaluate(s => applySize(s), scale); await p.waitForTimeout(140); };
    const shows = (p, view) => p.evaluate(v => { showView(v); window.scrollTo({ top:0, behavior:'instant' }); }, view);
    /* __split(selector): the words that were broken in the middle to fit, or ran
       past the edge */
    const TOOLS = () => { window.__split = sel => {
      const out = [], r = document.createRange();
      document.querySelectorAll(sel).forEach(e => {
        if (!e.getClientRects().length) return;
        const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), edge = e.getBoundingClientRect().right; let n;
        while ((n = walk.nextNode())) for (const m of n.data.matchAll(/[^\s\-–\/]+/g)) {
          r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
          const q = [...r.getClientRects()].filter(x => x.width > .5);
          if (q.length && (Math.max(...q.map(x => x.top)) - Math.min(...q.map(x => x.top)) > q[0].height * .6 || q.some(x => x.right > edge + 1))) out.push(m[0]);
        }
      });
      return out;
    }; };
    /* a call button's words against the button under a finger */
    const pressed = async (p, sel) => {
      const l = p.locator(sel).first(); await l.hover(); await p.waitForTimeout(60);
      return l.evaluate(e => {
        const num = c => (c.match(/[\d.]+/g) || []).map(Number), css = x => getComputedStyle(x);
        const over = (a, b) => { const k = a.length > 3 ? a[3] : 1; return [0, 1, 2].map(i => a[i] * k + b[i] * (1 - k)); };
        const lum = c => { const v = c.slice(0, 3).map(x => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2]; };
        const a = lum(num(css(e).color)), b = lum(over(num(css(e).backgroundColor), num(css(e.closest('.safety,.safenow')).backgroundColor)));
        return +((Math.max(a, b) + .05) / (Math.min(a, b) + .05)).toFixed(1);
      });
    };

    await Promise.all(LANGS.map(async lang => {
      const p = await visit({ lang, w:360, h:740, ctx:still }); await p.evaluate(TOOLS);

      /* the first screen of home: the button that starts a check-in */
      const left = await p.evaluate(() => { const a = document.getElementById('goCheckins'), t = document.querySelector('.tabbar'); return a ? Math.round(t.getBoundingClientRect().top - a.getBoundingClientRect().bottom) : null; });
      if (left === null || left < 4) note('start', `${lang} ${left === null ? 'has none' : `${left}px`}`);

      /* every drawing on the five check-in cards */
      for (const [w, h, scale] of [[320,568,1], [360,672,1.35], [360,672,1]]) {
        await size(p, w, h, scale);
        const gone = await p.evaluate(() => [...document.querySelectorAll('#cardGrid .card')].filter(c => { const r = c.querySelector('.sc-base').getBoundingClientRect(); return r.width < 80 || r.height < 80; }).length);
        if (gone) note('art', `${lang} ${w}×${h} at ${scale * 100}%, ${gone} of 5`);
        const cut = await p.evaluate(() => __split('.tabbar a')); if (cut.length) note('tabs', `${lang} ${w}px at ${scale * 100}%: ${cut.join(', ')}`);
      }

      /* the three opening questions open at the question */
      for (const scale of [1, 1.35]) {
        await size(p, 360, 740, scale); await shows(p, 'home');
        await p.evaluate(() => introStart()); await p.waitForTimeout(420);
        for (let i = 0; i < 3; i++) {
          const o = await p.evaluate(() => {
            const at = id => document.getElementById(id).getBoundingClientRect(), strip = document.querySelector('.topstrip').getBoundingClientRect().bottom, look = id => { const c = getComputedStyle(document.getElementById(id)); return [c.backgroundColor, c.backgroundImage, c.color].join(); };
            return { q:Math.round(at('introQ').top - strip), foot:Math.round(innerHeight - at('introYes').bottom), alike:look('introYes') === look('introNo'), on:document.activeElement.id };
          });
          if (o.q < 0 || (scale === 1 && o.foot < 0)) note('intro', `${lang} at ${scale * 100}%, question ${i + 1}: ${o.q < 0 ? `${-o.q}px of it under the strip` : 'the answers are below the screen'}`);
          if (!o.alike || (i === 0 && /introYes|introNo/.test(o.on))) note('fair', `${lang}${o.alike ? '' : ', one is brighter'}${i === 0 && /introYes|introNo/.test(o.on) ? ', one is picked beforehand' : ''}`);
          await p.evaluate(() => document.getElementById('introNo').click()); await p.waitForTimeout(60);
        }
        await p.evaluate(() => introFinish(false));
      }

      /* every step of the tour: all its words, "Next" in one piece, and
         something of what it points at */
      await size(p, 360, 740, 1); await shows(p, 'home');
      await p.evaluate(() => tourStart());
      for (let i = 0; i < 8; i++) {
        await p.waitForTimeout(i ? 160 : 420);
        const o = await p.evaluate(() => {
          if (document.getElementById('tour').hidden) return null;
          const c = document.getElementById('tourCard'), n = document.getElementById('tourNext'), r = document.createRange(); r.selectNodeContents(n);
          const s = TOUR_STEPS[tourIdx].sel, t = document.querySelector(s).getBoundingClientRect(), strip = document.querySelector('.topstrip').getBoundingClientRect().bottom;
          const o = { hid:c.scrollHeight - c.clientHeight, rows:new Set([...r.getClientRects()].map(q => Math.round(q.top))).size, seen:s === '.topstrip' ? 99 : Math.round(Math.min(t.bottom, c.getBoundingClientRect().top) - Math.max(t.top, strip)) };
          n.click(); return o;
        });
        if (!o) break;
        if (o.hid > 1 || o.rows > 1 || o.seen < 24) note('tour', `${lang} step ${i + 1}: ${[o.hid > 1 && `${o.hid}px of its words hidden`, o.rows > 1 && `"Next" on ${o.rows} lines`, o.seen < 24 && 'covers what it points at'].filter(Boolean).join(', ')}`);
      }
      await p.evaluate(() => { if (!document.getElementById('tour').hidden) tourEnd(); if (!document.getElementById('intro').hidden) introFinish(false); });

      /* settings on the smallest phone, and Talk */
      await size(p, 320, 568, 1); await shows(p, 'home'); await p.evaluate(() => toggleSettings(true)); await p.waitForTimeout(120);
      const past = await p.evaluate(() => [...document.querySelectorAll('#setPanel .btns button')].filter(x => x.offsetHeight && (x.getBoundingClientRect().right > x.parentElement.getBoundingClientRect().right + 1 || x.scrollWidth > x.clientWidth + 1)).map(x => x.textContent.trim()));
      if (past.length) note('settings', `${lang} ${past.join(', ')}`);
      await p.evaluate(() => toggleSettings(false)); await shows(p, 'guide'); await p.waitForTimeout(160);
      const gap = await p.evaluate(() => Math.round(document.querySelector('#view-guide .guidenote').getBoundingClientRect().top - document.getElementById('guideH1').getBoundingClientRect().bottom));
      if (gap < 8) note('talk', `${lang} ${gap}px`);

      /* every answer of every check-in, whole, inside its button */
      for (const w of [360, 320]) {
        await size(p, w, 740, 1.35);
        for (const id of ['phq4','phq9','gad7','who5','auditc']) {
          await p.evaluate(id => startTest(id), id); await p.waitForTimeout(60);
          await p.evaluate(() => { const s = document.getElementById('primerStart'); if (s && s.offsetHeight) s.click(); });
          const o = await p.evaluate(() => {
            const cut = [], split = []; let keys = 0, clock = 0;
            for (let i = 0; i < current.answers.length; i++) {
              current.idx = i; renderQ(); split.push(...__split('#qcard .qtext'));
              document.querySelectorAll('#qcard .bigopts button').forEach(b => {
                const r = document.createRange(), box = b.getBoundingClientRect(); r.selectNodeContents(b);
                if ([...r.getClientRects()].some(q => q.width > 1 && (q.right > box.right - 2 || q.left < box.left + 2))) cut.push(b.textContent.trim());
                b.querySelectorAll('.kbd').forEach(k => { if (k.offsetHeight) keys++; });
              });
              const mid = id => { const r = document.getElementById(id).getBoundingClientRect(); return (r.top + r.bottom) / 2; };
              if (Math.abs(mid('tkClock') - mid('tokenNo')) > 12) clock++;
            }
            return { cut:[...new Set(cut)], split:[...new Set(split)], keys, clock };
          });
          if (o.cut.length) note('answers', `${lang} ${id} ${w}px: ${o.cut.join(' / ')}`);
          if (o.split.length) note('words', `${lang} ${id} ${w}px: ${o.split.join(', ')}`);
          if (o.keys) note('keys', `${lang} ${id}`);
          if (o.clock) note('clock', `${lang} ${id} ${w}px`);
        }
      }

      /* the safety step, and the red panel on a result: a call button on the
         first screen, whatever the length of the message */
      for (const scale of [1, 1.35]) {
        await size(p, 360, 672, scale);
        await p.evaluate(() => startTest('phq9')); await p.waitForTimeout(60); await p.evaluate(() => { const s = document.getElementById('primerStart'); if (s && s.offsetHeight) s.click(); });
        await p.evaluate(() => { for (let i = 0; i < 8; i++) current.answers[i] = 1; current.idx = 8; renderQ(); document.querySelectorAll('#qcard .bigopts button')[1].click(); });
        await waitIn(p, () => !document.getElementById('safeNow').hidden, null, 3000); await p.waitForTimeout(200);
        const call = await part(p, '#safeNow a[href="tel:14416"]'); if (call !== 100) note('call', `${lang} at ${scale * 100}%, ${call}% of it`);
        if (lang === 'en' && scale === 1) { const c = await pressed(p, '#safeNow a[href="tel:14416"]'); if (c < 4.5) note('press', `the safety step ${c}:1`); }
        await p.evaluate(() => document.getElementById('safeNowGo').click()); await p.waitForTimeout(420);
        /* all of the first button; in the largest text, enough of it to press */
        const red = await part(p, '#safetyBox a[href="tel:14416"]'), px = Math.round(red / 100 * await p.evaluate(() => document.querySelector('#safetyBox a[href="tel:14416"]').offsetHeight));
        if (scale === 1 ? red !== 100 : px < 44) note('red', `${lang} at ${scale * 100}%, ${px}px of it`);
        if (scale === 1) {
          if (lang === 'en') { const c = await pressed(p, '#safetyBox a[href="tel:14416"]'); if (c < 4.5) note('press', `the red panel ${c}:1`); } }
      }
      await shut(p);
    }));

    /* ── the ways from the first screen to the check-ins, motion and all ── */
    for (const [name, sel] of [['the start button', '#goCheckins'], ['the Check-ins tab', '.tabbar a[data-view="home"]']]) {
      const p = await visit({ w:360, h:740 });
      const there = await p.$(sel); if (there) await p.tap(sel);
      await p.waitForTimeout(1500);
      const o = await p.evaluate(() => { const c = document.querySelector('#cardGrid .card').getBoundingClientRect(), s = document.querySelector('.topstrip').getBoundingClientRect().bottom; return { top:Math.round(c.top - s), on:document.activeElement.id, hash:location.hash }; });
      say(o.top > 0 && o.top < 240 && o.on === 'chooseH2', `${name} brings the first check-in up, and the keyboard with it`, `${name} leaves the first check-in ${o.top}px below the strip, focus on "${o.on}"`);
      await shut(p);
    }

    told('start', 'the button that starts a check-in is on the first screen of a common phone, in six languages', 'the start button is not on the first screen');
    told('art', 'every check-in card keeps its drawing on small phones and in large text', 'cards without their drawing');
    told('intro', 'the opening questions open at the question, and in normal text both answers are on the same screen', 'an opening question opens out of place');
    told('fair', 'Yes and No look the same, and neither is picked beforehand', 'the opening questions favour an answer');
    told('tour', 'every step of the tour shows all its words, and what it points at', 'the tour');
    told('settings', 'the choices in settings stay inside the panel on a 320px phone', 'choices past the edge of settings');
    told('talk', "Talk's note stands clear of its heading", "Talk's note touches its heading");
    told('answers', 'every answer of all five check-ins fits inside its button, in six languages and the largest text', 'answers cut off');
    /* this machine may draw Telugu in a stand-in bitmap font twice as wide as
       any phone's, so this one counts only where phone-fonts.sh runs it */
    if (process.env.PHONE_FONTS) told('words', 'no word of any question is broken in two or cut off, even in the largest text at 320px', 'question words broken or cut off');
    told('tabs', "the tab bar's labels stay in one piece", 'tab labels broken in two');
    told('keys', 'no keyboard numbers beside the answers on a touch screen', 'keyboard numbers shown on a touch screen');
    told('clock', 'the question bar stays on one line in the largest text', 'the clock drops to a second line');
    told('call', 'the safety step opens with a call button in view, in six languages and both text sizes', 'the safety step opens with Tele-MANAS out of view');
    told('red', 'so does the red panel on a result, in the largest text too', "the red panel's first number is out of view");
    told('press', 'a call button stays readable under a finger, 4.5:1 or more', 'a pressed call button is too faint');
  }

  /* 26. EVERY QUESTION, WHOLE ─────────────────────────────────────────
           What someone answers depends on what they can see and hear. The
           guidance on moving a questionnaire from paper to a screen asks for
           the recall period with every item; it stood above question 1 and was
           gone from the rest, and was never read aloud. An answer below the
           edge of the screen is picked less often than one above it; every
           check-in after the first opened with its last, severest answers
           there. And the WHO-5 was the other way up from the WHO's own form. */
  if (section('26. EVERY QUESTION SHOWS ITS ANSWERS, AND HOW FAR BACK TO THINK'))
  {
    const LANGS = ['en','hi','mr','bn','ta','te'], ALL = ['phq4','phq9','gad7','who5','auditc'], lost = [], when = [], named = [], spoken = [];
    const known = { 'psych-seen-primer':ALL };
    /* the voice is replaced by a notebook */
    const HEAR = () => { window.__said = []; window.SpeechSynthesisUtterance = function (t) { this.text = t; };
      Object.defineProperty(window, 'speechSynthesis', { value:{ speak:u => __said.push(u.text), cancel(){}, getVoices:() => [] } }); };
    /* on the screen as it opened: how much of the last answer is below the
       edge, and whether the first words are clear of the bar */
    const open = p => p.evaluate(() => {
      const box = document.querySelector('#qcard .qbox'), last = box.querySelector('.bigopts').lastElementChild.getBoundingClientRect(), bar = document.querySelector('.tokenbar').getBoundingClientRect().bottom;
      const w = document.getElementById('qWhen'), g = box.querySelector('[role="radiogroup"]'), t = T.inst[current.id];
      return { below:Math.round(last.bottom - innerHeight), of:last.height, first:Math.round((current.idx ? box : document.getElementById('testIntro')).getBoundingClientRect().top - bar),
        when:!!w && w.getClientRects().length > 0 && w.textContent === t.period,
        name:(g.getAttribute('aria-labelledby') || '').split(' ').map(i => (document.getElementById(i) || {}).textContent || '').join(' ') === t.period + ' ' + t.q[current.idx] };
    });
    await Promise.all(LANGS.map(async lang => {
      const p = await visit({ lang, w:360, h:672, store:known, before:HEAR, ctx:{ reducedMotion:'reduce' } });
      for (const [w, h] of [[360,672], [390,664], [1366,657]]) {
        await p.setViewportSize({ width:w, height:h }); await p.waitForTimeout(140);
        for (const id of ALL) {
          await p.evaluate(id => startTest(id), id); await p.waitForTimeout(60);
          const n = await p.evaluate(() => current.answers.length);
          for (let i = 0; i < n; i++) {
            if (i) { await p.evaluate(i => { current.idx = i; renderQ(); if (window.focusQ) focusQ(); }, i); await p.waitForTimeout(30); }
            const o = await open(p), at = `${lang} ${w}×${h} ${id} ${i + 1}`;
            /* The WHO-5 and AUDIT-C have a longer instruction and five or six
               answers. Under the instruction, on question 1, those may run
               over on a phone; after it the last one may be cut by the edge,
               in Tamil, but not be missing. */
            const most = o.of * (id !== 'who5' && id !== 'auditc' ? .25 : i ? .7 : 9);
            if (o.first < 0 || o.below > most) lost.push(`${at}: ${o.first < 0 ? `its first words ${-o.first}px under the bar` : `last answer ${o.below}px below the screen`}`);
            if (w === 360) { if (!o.when) when.push(at); if (!o.name) named.push(at);
              if (i < 2) {
                const say = await p.evaluate(() => { __said.length = 0; document.getElementById('qSpeakBtn').click(); const t = T.inst[current.id], o = [...document.querySelectorAll('#qcard .bigopts button')].map(b => b.textContent.replace(/^\d/, '').trim());
                  const said = __said[0] || '', order = [current.idx ? t.period : t.intro, t.q[current.idx], ...o].map(x => said.indexOf(x)); return order.every((x, k) => x > (k ? order[k - 1] : -1)); });
                if (!say) spoken.push(at); } }
          }
        }
      }
      await shut(p);
    }));
    say(!lost.length, 'every question opens at its first words with its last answer on the screen, on two phones and a laptop, in six languages (question 1 of the WHO-5 and AUDIT-C runs over)', `questions opening with answers out of sight: ${lost.slice(0, 6).join('; ')}${lost.length > 6 ? ` … ${lost.length} in all` : ''}`);
    say(!when.length, 'every question says how far back to think', `no recall period on ${when.length} questions: ${when.slice(0, 4).join('; ')}`);
    say(!named.length, 'a screen reader hears it too, with the question', `the group of answers is not named by both on ${named.length}: ${named.slice(0, 4).join('; ')}`);
    say(!spoken.length, 'read aloud: the instruction or the recall period, the question, then the answers as shown', `read aloud with something missing on ${spoken.length}: ${spoken.slice(0, 4).join('; ')}`);

    /* the WHO-5 as published, scored by what was chosen and not by where */
    {
      const p = await visit({ w:390, h:664, store:known });
      await p.evaluate(() => startTest('who5')); await p.waitForTimeout(500);
      const o = await p.evaluate(() => { const t = T.inst.who5.opts, b = [...document.querySelectorAll('#qcard .bigopts button')].map(x => x.textContent.replace(/^\d/, '').trim()); return { right:b.join() === [...t].reverse().join(), top:b[0] }; });
      for (let i = 0; i < 5; i++) { await tap(p.locator('#qcard .bigopts button').first()); await p.waitForTimeout(420); }
      const e = (await stored(p, 'psych-screener-history') || [])[0] || {};
      say(o.right && e.score === 25, 'the WHO-5 starts at "All of the time", as the WHO publishes it, and five of those make 25 out of 25', `the WHO-5 starts at "${o.top}", and five first answers make ${e.score}`);
      await shut(p);
    }

    /* the way most check-ins start: a tap on a card whose four facts have been
       read before, with everything moving */
    {
      const p = await visit({ w:390, h:664, store:known });
      await tap(p.locator('#cardGrid .card').nth(1)); await p.waitForTimeout(1200);
      const o = await open(p);
      say(o.first >= 0 && o.first < 40 && o.below <= 0, 'a second check-in opens at its instruction, with every answer in view', `a second check-in opens with its instruction ${o.first}px from the bar and its last answer ${o.below}px below the screen`);
      await shut(p);
    }
  }

  /* 19 ── axe-core, the accessibility engine, on every screen that matters:
         home, settings, the guide, history, resources, the primer, a
         question, the self-harm safety step, a risk result, the doctor's
         summary, the Begin gate, and every static page. English in both
         themes plus two Indic scripts. Any WCAG 2.2 AA or best-practice
         violation fails the run; the clean state was reached by fixing the
         page, never by disabling a rule. */
  if (section('19. ACCESSIBILITY ENGINE (axe-core, WCAG 2.2 AA)'))
  {
    let AXE = null;
    try { AXE = require('fs').readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'); }
    catch(e){ fail('axe-core is not installed (npm install --no-save axe-core)'); }
    if(AXE){
      const TAGS = ['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa','best-practice'];
      const BASE = URL.replace(/[^/]*$/, '');
      const found = {};
      const scan = async (p, where) => {
        await p.addScriptTag({ content: AXE });
        const r = await p.evaluate(async t => await axe.run(document,
          { runOnly:{ type:'tag', values:t }, resultTypes:['violations'] }), TAGS);
        for(const v of r.violations){
          const k = v.impact + ' ' + v.id;
          (found[k] = found[k] || []).push(where + ' ' + v.nodes[0].target.join(' '));
        }
      };
      let screens = 0;
      for(const [theme, lang] of [['light','en'],['dark','en'],['dark','hi'],['light','ta']]){
        /* bypassCSP: axe-core is test tooling injected into the page, and it
           builds functions from strings, which the pages' own policy (v40)
           rightly refuses; the policy itself is tested in section 21 */
        const ctx = await b.newContext(phone({ colorScheme:theme, reducedMotion:'reduce', serviceWorkers:'block', bypassCSP:true }));
        const p = await ctx.newPage();
        await p.addInitScript(l=>{
          ['psych-seen-overture','psych-seen-tour','psych-seen-intro'].forEach(k=>localStorage.setItem(k,'2'));
          sessionStorage.setItem('ronak-visit-opened','1');
          localStorage.setItem('psych-prefs', JSON.stringify({ lang:l }));
        }, lang);
        await p.goto(URL,{waitUntil:'networkidle'}); await p.waitForTimeout(1200);
        const at = theme + '/' + lang + '/';
        await scan(p, at+'home');
        await p.evaluate(()=>document.getElementById('setBtn').click()); await p.waitForTimeout(300);
        await scan(p, at+'settings');
        await p.evaluate(()=>document.getElementById('setBtn').click());
        for(const v of ['guide','history','resources']){
          await p.evaluate(v=>showView(v), v); await p.waitForTimeout(500); await scan(p, at+v);
        }
        await p.evaluate(()=>startTest('phq9')); await p.waitForTimeout(400);
        const pr = await p.$('#primerStart');
        if(pr && await pr.isVisible()){ await scan(p, at+'primer'); await pr.click(); await p.waitForTimeout(300); }
        await scan(p, at+'question');
        for(let i=0;i<8;i++){ await p.click('#qcard .bigopts button >> nth=0'); await p.waitForTimeout(150); }
        await p.click('#qcard .bigopts button >> nth=1'); await p.waitForTimeout(500);
        await scan(p, at+'safety-step');
        await p.click('#safeNowGo'); await p.waitForTimeout(700);
        await scan(p, at+'risk-result');
        await p.evaluate(()=>{ const s = document.getElementById('sheetBtn'); if(s) s.click(); }); await p.waitForTimeout(500);
        await scan(p, at+'summary');
        await p.evaluate(()=>sessionStorage.removeItem('ronak-visit-opened'));
        await p.reload(); await p.waitForTimeout(1000);
        await scan(p, at+'gate');
        screens += 12;
        await ctx.close();
      }
      for(const theme of ['light','dark']){
        /* bypassCSP: axe-core is test tooling injected into the page, and it
           builds functions from strings, which the pages' own policy (v40)
           rightly refuses; the policy itself is tested in section 21 */
        const ctx = await b.newContext(phone({ colorScheme:theme, reducedMotion:'reduce', serviceWorkers:'block', bypassCSP:true }));
        const p = await ctx.newPage();
        for(const pg of ['evidence','global','ethics','manifesto','poster','404']){
          await p.goto(BASE+pg+'.html',{waitUntil:'networkidle'}); await p.waitForTimeout(700);
          await scan(p, theme+'/'+pg); screens++;
        }
        await ctx.close();
      }
      const keys = Object.keys(found);
      keys.length ? keys.forEach(k=>fail(`axe ${k} x${found[k].length}: ${found[k].slice(0,3).join(' | ')}`))
                  : ok(`no axe violations on ${screens} screens (4 language/theme runs + static pages)`);
    }
  }

  /* 12 ── every uncaught exception, from every page this suite opened.
           Anything the sections above did not deliberately provoke lands
           here, and fails the run. */
  head('12. UNCAUGHT EXCEPTIONS, EVERY PAGE');
  {
    const noise = /Failed to fetch|net::ERR|ServiceWorker/i;
    const real = PAGE_ERRORS.filter(m=>!noise.test(m));
    real.length ? real.slice(0,6).forEach(m=>fail('uncaught: '+m))
                : ok(`no uncaught exceptions across ${PAGE_ERRORS.length ? PAGE_ERRORS.length + ' filtered' : 'any'} page`);
  }

  console.log('\n' + '─'.repeat(58));
  console.log(FAILS.length ? `\x1b[31m${FAILS.length} PROBLEM(S)\x1b[0m` : '\x1b[32mALL CHECKS PASS\x1b[0m');
  FAILS.forEach(f=>console.log('  • '+f));

  await b.close();
  process.exit(FAILS.length?1:0);
})();
