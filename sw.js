/* Offline-first service worker.
   The whole point: someone on a patchy connection in a district town
   should still be able to screen themselves and read the helpline
   numbers. Everything here is static, so we can cache all of it. */
/* Bump this on every release that changes a cached file. Pages (HTML) are
   fetched network-first below, so a stale CACHE name no longer hides a
   shipped edit from anyone with a signal — but it still controls how much
   gets re-downloaded on the first visit after a release, and it's what
   activate() uses to evict old caches. v3 shipped a fixed statistic that
   no returning visitor could see, because HTML was cache-first with no
   name bump: an installed copy kept serving the version it first saw,
   indefinitely. v4 fixes both the name and the strategy that let it happen
   again.

   v5: the opening was rebuilt and its caption lives in i18n.js, which is
   cache-first. Network-first HTML alone would have shipped a new
   index.html to an installed device while it kept reading the old
   i18n.js from cache — same URL, still valid, never re-fetched — and the
   caption would have come out blank in all six languages. The note above
   is right that a stale asset is never served to a page that did not
   change; it is the case where the page DID change that needs the name
   bumped, because that is what makes activate() evict and refetch.

   v6, and the reason the strategy below changed with it: five consecutive
   releases edited site.css, nav.js or prefs.js and none of them bumped
   this name. Cache-first means exactly what it says, so an installed
   device went on serving the stylesheet it first saw — for weeks. A
   navigation menu fix, a layout-shift fix, a contrast fix and two
   tap-target fixes were all pushed, all deployed, and none of them ever
   reached a phone that already had the site installed. The user reported
   the same broken menu after it had been fixed, which is the only way
   this class of bug ever surfaces.

   Bumping the name fixes today. It does not fix the next time, because it
   depends on remembering, and the note above proves that remembering is
   not reliable — it is the third instance of the same fault in this file.
   So assets are stale-while-revalidate now: the cached copy is served
   immediately, exactly as fast as before, and a fresh copy is fetched in
   the background and written over it. A stale asset can now be at most
   one page load behind instead of permanent, whether or not anyone
   remembers this constant. Offline is unaffected — the background fetch
   just fails and the cached copy stands.

   v7: the settings button — the control holding the language switch — was
   #EDEAE2 text on a #12161F nav in dark mode. 1.07:1, which is text the
   same colour as what is behind it, on the one control a reader who cannot
   read the page needs to find first. Fixed with an --on-marigold token, and
   the nav's own controls added to the contrast suite so the gap that hid it
   closes with it. site.css and index.html both changed.

   v9: i18n.js is gone, replaced by i18n.<lang>.js — all six are listed
   below, and all six must stay listed. The app fetches only the reader's
   own language on the critical path and the rest at idle, which is the
   whole saving; but an installed copy has to keep switching language with
   no network at all, and that only works if every one of them was
   precached here. Dropping five names from this array would look like a
   tidy-up and would silently break offline language switching for the
   people most likely to need it. There is a test that switches language
   with the network off, so it would not stay silent for long.

   v10: site.css and all six pages changed — the wordmark gained an inner
   span so it can ellipsise instead of being sliced.

   v11: index.html and both English and Hindi string files changed — the
   "what's behind this" section is translated now. */
/* v27: the redesign — night-to-dawn palette, the bloom-sun logo and icons,
   the check-in scenes, the rebuilt opening, and Baloo as the display face.
   site.css, nav.js, index.html, every page and all six string files
   changed. The Latin face is precached with the rest so the brand type
   survives going offline; the four Indic faces are cached the first time
   a reader in that script loads them, by the fetch handler below, rather
   than making every install download all five. anton.woff2 is gone. */
/* v29: Deepu, the guide (companion.js), and interface sounds. The
   sounds (sounds/*.mp3?v=1) are not precached: they are fetched on a
   reader's first tap and kept by the versioned cache-first rule below,
   so a first visit does not pay ~85KB for audio someone may switch off. */
/* v30: Ooh, the guide shared with Arun (ooh.mjs, byte for byte Arun's
   lib/ooh.mjs), replaces Deepu; the music (music.js, generated, no
   files) starts with the sunrise on every visit; visual haptics. */
/* v31: the wordmark is lowercase Karla 700, the same as Arun's. */
/* v32: the opening in 9:16 on upright phones (the room, a sky above it
   where the sun rises, Ooh and the name below), Ooh on the Begin screen,
   the "Less motion" switch, library effects ported to vanilla CSS/JS
   (spotlight, tilt, word reveal, moving border), guideline fixes. */
/* v33: an accessibility pass with axe-core (0 WCAG 2.2 AA violations on
   every screen, six languages, both themes): one h1 per screen, the
   helpline strip and main content as landmarks, labels, contrast on the
   manifesto; English UI copy without em dashes; every Evidence reference
   checked against PubMed and linked by PMID. */
/* v34: the opening as a full-bleed vertical story on upright phones (the
   picture fills the screen, the two people framed large, progress line
   and Skip at the top, languages on a fade at the foot), side by side on
   a phone turned sideways (the name was being cut off), and the lowercase
   "ronak" lockup with Ooh at the end. */
/* v35: a readability pass. Reading text is 18px on a phone (it was 15px),
   small labels no smaller than about 13.7px, the reading pages sized in rem
   so the text-size setting reaches them, helpline numbers 30% larger in a
   strip that keeps its height, wide tables stacked as cards on phones, the
   primer's Start kept clear of the tab bar, and a calm cross-fade between
   pages as well as between the app's own screens. */
/* v36: the home sky becomes the Kashmir valley at the end of the night
   (Harmukh, the lake, a shikara, a chinar), its dawn played by the scroll,
   with depth, small surprises on tap and a small flock on strong devices;
   your stars, one per check-in and per day's mood, in that sky and as
   "Your sky" in History; the streak becomes days lit; headlines and
   figures rise line by line on the outside pages; a laptop's wheel glides
   outside the check-ins. GSAP, Lenis, three and Vanta self-hosted in
   vendor/; the heavy parts load only where they are wanted. */
/* v37: a check-in card grows into the screen it opens (a view transition,
   under half a second; instant under reduced motion, lite and Less
   motion); every check-in card is named by its own words, not a summary
   that never matched what it shows (WCAG 2.5.3, which also dropped a
   doubled full stop); CI's axe-core goes to 4.14, which checks that. */
/* v38: the opening runs on one clock: its eight beats and its progress
   bar are cues on a frame-driven timeline that stops while the page is
   hidden and carries on from the same frame (it used to run on, or end,
   in a pocket); a result's marker travels to the score with the count. */
/* v39: an audit against the web interface guidelines and DESIGN.md: the
   houseboats read as houseboats (they had merged into the tree line and
   only their windows showed, as a dotted line); the dawn's rim light
   fades before the words on a laptop instead of crossing "Watch the
   intro"; no tap highlight painted over the sky; headings measured in
   one pass; the valley's generator is in tools/valley and CI checks it. */
/* v40: "nothing you answer leaves your phone" is enforced by the browser:
   a Content-Security-Policy on every page lets nothing load from, or go
   to, anywhere but this site; and a lite, Less-motion or reduced-motion
   phone is no longer sent the motion layer it would only switch off
   (about 39 KB compressed; no longer precached for everyone either). */
/* v41: the reminder the home page always promised. A check-in whose last
   result's interval has passed (28, 14 or 7 days by band, the same figure
   the result screen gives) says "Due again" on its card, and History
   shows the next date; taking it clears it. Local only, no streaks. */
/* v42: an audit of every screen on small phones and in every language. The
   self-harm step now opens at its own first words with nothing else on it
   (it opened part-way down, past the message and Tele-MANAS), and each
   question with all of its text and its answers (the tab bar lay over the
   last one). An answer is saved before the safety step, not after it. The
   phone's Back goes back. Help starts with the numbers. The clinician's
   sheet and the PHQ-4 say which half was high. Four languages had 45 lines
   still in English. A button on the first screen starts a check-in, and
   every screen holds its words in the fonts phones really have: in Android's
   Tamil the answers had lost their endings. Every question says how far back
   to think and opens with its last answer on the screen, the WHO-5 runs in
   the WHO's own order, and old phones, whose browser will never be updated,
   get the drawings, the button edges and the tour they were missing. */
/* ── the release number, in one place ──
   The page's own CSS and JS moved out of index.html into app.css and
   app.js, and every page now asks for its shared files by versioned URL
   (site.css?v=30, nav.js?v=30, app.js?v=30). The version in the URL is
   what makes that safe: a page is fetched fresh, and if it asked for a
   plain "app.js" a returning phone could pair the new page with the old
   script still in this cache for one load. A new version is a new URL,
   which this cache has never seen, so it is always fetched. When a release
   changes any of those files: bump REL here AND the ?v= in every page. */
const REL = "42";
const CACHE = "ronak-v" + REL;
const ASSETS = [
  "./", "./index.html", "./nav.js?v=" + REL,
  "./app.js?v=" + REL, "./app.css?v=" + REL, "./site.css?v=" + REL,
  "./companion.js?v=" + REL, "./ooh.mjs?v=" + REL, "./music.js?v=" + REL,
  /* the valley (your stars are drawn by it on every device). The motion
     layer (GSAP, its plugins, motion.js) is not precached: a lite or
     reduced-motion phone is never sent it, so it is cached on first use
     by the versioned rule below, like the flock and smooth scrolling */
  "./valley.js?v=" + REL,
  "./i18n.en.js?v=" + REL, "./i18n.hi.js?v=" + REL, "./i18n.mr.js?v=" + REL,
  "./i18n.bn.js?v=" + REL, "./i18n.ta.js?v=" + REL, "./i18n.te.js?v=" + REL,
  "./ethics.html", "./evidence.html", "./manifesto.html", "./404.html",
  "./global.html", "./poster.html", "./qr-site.svg",
  "./manifest.webmanifest",
  /* icon.svg is the favicon every page draws; the large PNGs are only ever
     asked for by the browser itself when someone installs the app, so they
     are not precached — that was ~110KB of a first visit on a data pack,
     spent on a picture most visitors never see */
  "./icon.svg", "./icon-192.png",
  "./fonts/baloo2-latin.woff2"
];

self.addEventListener("install", e=>{
  e.waitUntil(caches.open(CACHE).then(c=> c.addAll(ASSETS)).then(()=> self.skipWaiting()));
});

self.addEventListener("activate", e=>{
  e.waitUntil(caches.keys()
    .then(ks=> Promise.all(ks.filter(k=> k !== CACHE).map(k=> caches.delete(k))))
    .then(()=> self.clients.claim()));
});

/* Two strategies, split by what correctness requires.

   Pages (navigations, plus the .html files this site links between) go
   network-first: the whole point of a fast follow-up fix is that people
   see it, and cache-first on HTML is exactly the bug that shipped the
   3%/23% fix to nobody. Offline still works — the catch falls back to
   whatever was last cached, or index.html as a last resort.

   Everything else (css/js/fonts/images) stays cache-first: those are
   fetched by a versioned page that already changed, so a stale copy is
   never served silently, and cache-first keeps the app fast and usable
   with no network at all.

   Cross-origin requests are never touched: the helpline directories must
   always come from the live web so they are never served stale. */
self.addEventListener("fetch", e=>{
  const req = e.request;
  const url = new URL(req.url);
  if(req.method !== "GET" || url.origin !== location.origin) return;

  const isPage = req.mode === "navigate" || /\.html$/.test(url.pathname);

  if(isPage){
    e.respondWith(
      fetch(req).then(res=>{
        if(res.ok){
          const copy = res.clone();
          caches.open(CACHE).then(c=> c.put(req, copy));
        }
        return res;
      }).catch(()=> caches.match(req).then(hit=> hit || caches.match("./index.html")))
    );
    return;
  }

  /* A versioned file (?v=) never changes — a new release is a new URL —
     and neither does a font. So those are cache-first with no background
     refresh at all. The refresh below used to run for them too, on every
     visit: every script, stylesheet, font and all six language files
     re-downloaded behind the page each time it opened, ~200KB of somebody's
     prepaid data per visit to replace files with identical copies. */
  if(url.searchParams.has("v") || url.pathname.indexOf("/fonts/") !== -1){
    e.respondWith(
      caches.match(req).then(hit=> hit || fetch(req).then(res=>{
        if(res.ok){
          const copy = res.clone();
          caches.open(CACHE).then(c=> c.put(req, copy));
        }
        return res;
      }))
    );
    return;
  }

  /* stale-while-revalidate: answer from cache at once, and refresh the
     cache from the network in the background for next time. Same speed as
     cache-first on the hot path, but a shipped fix can no longer be
     invisible for ever just because the CACHE name above did not change. */
  e.respondWith(
    caches.match(req).then(hit=>{
      const fresh = fetch(req).then(res=>{
        if(res.ok){
          const copy = res.clone();
          caches.open(CACHE).then(c=> c.put(req, copy));
        }
        return res;
      }).catch(()=> hit || caches.match("./index.html"));
      return hit || fresh;
    })
  );
});
