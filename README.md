# Ronak — Check in early. Act early.

![Ronak](brand/ronak-logo-on-light.svg)

**A free, private, multilingual mental-wellbeing check-in — built for India, usable
worldwide** — plus the manifesto, evidence register and ethics charter behind it.

**Live site:** https://aryanmanhas12.github.io/Psych/
**Built by:** [Aryan Manhas](https://github.com/aryanmanhas12) · MIT licensed

> If you or someone you know is struggling right now:
> **Anywhere:** [findahelpline.com](https://findahelpline.com) — a directory of helplines in 175+ countries
> **India:** Tele-MANAS **14416** · Vandrevala Foundation **9999-666-555** (call or WhatsApp) · Emergency **112** (all free, 24×7)

---

## Why this exists

Mental disorders reach their **peak age of onset at 14.5 years**, and **48% have already
begun before 18** (Solmi et al., *Molecular Psychiatry* 2021 — 192 studies, 708,561
people). About **half of all people** will develop one by age 75 (McGrath et al., *Lancet
Psychiatry* 2023). Yet minimally adequate treatment for depression reaches an estimated
**23% of people in high-income countries and 3% in low- and lower-middle-income ones**
(Moitra et al., *PLoS Medicine* 2022).

The burden lands earliest on the young and hardest where care is scarcest. India — with
roughly **0.75 psychiatrists per 100,000 people** against a WHO recommendation of 3+ — is
where this project started and where it is most specific, but the arithmetic is global.

This attacks the two ends of the problem a website can actually reach: **finding people
earlier**, and **giving them the follow-up record the system doesn't**.

## What's here

| File | What it is |
|---|---|
| `index.html` + `app.js` + `app.css` | **The app** — instruments, guided conversation, guidance, history, reminders. The page, its script and its styles are separate files, so a repeat visit only re-fetches what changed |
| `site.css` + `nav.js` + `prefs.js` | **Shared design system** — one source of truth for tokens, dark mode and components; the sky and the menu; and the reader's theme and text size, on every page |
| `i18n.<lang>.js` | **Translation layer** — every UI string and instrument item, one file per language, and a phone loads only the one it needs |
| `HELP` at the top of `app.js` | **Crisis lines worldwide** — India first, then the international directories, then numbers by region, with a review date |
| `ethics.html` | **Ethics & Privacy Charter** — every claim written to be independently verifiable |
| `evidence.html` | **The Evidence Register** — peer-reviewed citations behind every design decision |
| `manifesto.html` | **The Waiting Room is Full** — a citizen's manifesto on the treatment gap |
| `poster.html` + `qr-site.svg` | **Printable A4 clinic poster** in six languages, with a decode-tested QR code |
| `sw.js` + `manifest.webmanifest` | **Offline support** — installable app, works with no connection |
| `404.html` | **Not found** — styled, with the crisis strip, at whatever address was mistyped |
| `companion.js` + `ooh.mjs` + `music.js` + `sounds/` | **Ooh (shared with Arun), the music, the sounds and the haptics** — see below |
| `motion.js` + `valley.js` + `vendor/` | **The movement** — loaded only where it is wanted: not on weak phones, on Data Saver, under reduced motion or with "Less motion" on |
| `tools/valley/` | Generates the valley drawing on the home page |
| `test/` | **The regression suite** — a real browser, on every push; see [`test/README.md`](test/README.md) |
| `DESIGN.md` | The design language: read it before changing how anything looks |
| `fonts/` | **Baloo 2** family (Ek Type, OFL) — self-hosted, one file per script, so the site makes zero third-party requests |
| `brand/` | **The logo** — the bloom-sun mark, the RONAK lockup for light and dark grounds, a 1024px icon master |
| `icon.svg`, `icon-*.png`, `og-image.jpg` | App icons, favicon and the social card, all drawn from the same mark |
| `LICENSE` | MIT, plus a not-a-medical-device notice and the questionnaires' own terms |

Plain HTML/CSS/JS. **No build step, no framework, no backend, no tracking.** Open any
file in a browser or host the folder anywhere static.

## The look: night, then dawn

**Ronak** means radiance — the glow a place takes on when it comes alive. The whole design
is built on that one word.

- **The logo is a bloom-sun.** Six petals, pink and violet, turn around one gold light,
  with gold rays reaching past them. Read it as a sunrise or as a flower opening; both are
  the same idea, something growing towards light. The O of the RONAK wordmark *is* the
  mark. Files in [`brand/`](brand/).
- **The page opens at night and warms as you scroll.** The first screen is a sky before
  dawn with the bloom-sun under the horizon; scrolling lifts it and opens it, and three
  soft glows behind every page breathe at five or six breaths a minute. The brights are used
  as *light*, glowing out of the dark, never as flat paint on a white page. That is a design
  choice, not a research finding: loud, cheerful colour can feel like the wrong room when
  your own mood is grey. Meet them in the dark, then show them the light.
- **Every check-in has its own place.** The five questionnaires are full-screen scenes
  stacked like a deck, each in its own colour with a small wordless picture of the turn it
  hopes for: a spark lighting, the sun clearing the hills, a tangle loosening into a wave,
  a bud opening, a drop landing in still water. None of them illustrates the problem.
- **Nothing is hijacked.** The scroll moves at your speed (sticky positioning and CSS
  scroll timelines, not scroll-jacking); every animation stops for
  `prefers-reduced-motion`; high contrast turns every glow off; scenes only animate while
  they are on screen, to spare older phones' batteries.
- **The working papers stay quiet.** Evidence, Global, Ethics, Manifesto and Poster are one
  tap away on every page, but smaller and dimmer, after the four things a person came to do.

## Ooh, the music, and the feel

- **Ooh is the guide in both apps.** Ronak and its sister app
  [Arun](https://aryanmanhas12.github.io/Well-beings/) share one character: a round,
  sunrise-gold creature with the bloom-sun's petals growing from its head. `ooh.mjs` here is
  Arun's `lib/ooh.mjs` copied byte for byte, so the two can never drift apart; change it in
  Arun and copy it across.
- **Ooh speaks in the page, never over it** (a lesson Arun learned when a floating bubble
  covered the button a struggling person most needed). A few lines the first time on a page,
  one line on every visit after, typed out like a story game with soft blips; it stays until
  tapped away, then tucks into the corner, where a tap brings a line back. Lines in all six
  languages follow Arun's rules: phone-sized, no em dashes, nothing implying anyone is
  watching or coming, and only gentle faces on a heavy result, where Ooh also starts tucked
  away so the helplines stay first on screen. Ooh is gone at the self-harm safety step and
  never sits beside the questions.
- **The music** (`music.js`) is generated on the phone, no files. Where Arun's music is a
  steady D major place to rest, Ronak's is about a turn: D minor to F major, the relative
  pair that shares every note, moving in step with the opening scene (the door opens at
  3.3s, the head lifts at 5.9s, the bloom-sun opens at 6.9s) and then settling into a slow
  cycle whose little figures only ever climb. Each page has its own chord, so moving through
  the app is heard as a progression. Rendered offline and measured: peak -13.9 dBFS, settled
  around -28 dBFS RMS, no gaps, no clipping.
- **Every visit opens on the sunrise.** Browsers refuse sound before a tap, so a new visit
  opens on the night scene with *Begin* (or *Begin in silence*); that tap starts the music
  and the scene in the same instant. Never on a deep link or for reduced-motion readers, and
  the crisis strip stays on top throughout.
- **The music steps back** for the questions (music is a known mood-induction method and
  must not colour anyone's answers), the self-harm safety step, the breathing exercise and
  a hidden tab, fading rather than cutting.
- **Sounds** are the CC0 "soft" pack of [uisfx](https://uisfx.com) (`sounds/LICENSE.txt`),
  fetched on the first tap. **Haptics**: a short vibration on Android, the system tick on
  iPhone (Safari 18+), and visual feedback everywhere: a ring where your finger lands, a line
  of light across the top showing how far down the page you are, a glow traced round each
  card as it arrives, and a sweep of light between pages. Calling a helpline is silent.
- **All of it is yours to switch off**: Settings → Sound and feel has Music, Sounds, Haptics
  and Ooh, and the music button beside Ooh in the corner is one tap.

## Features

**A wordless opening** — Chaplin's principle, that expression crosses every language
border, applied literally: a ten-second film carries the whole argument **without needing
a word of it read**. A person curled on the floor of a room at night; the world passing
the window without stopping; a door opening onto light; someone coming in to sit beside
them — beside, not over; the head lifting, the room warming, and the warmth opening into
the bloom-sun, the logo, over the two of them. It reads identically to a Tamil speaker, a
Bengali speaker, or someone who cannot read at all — which matters, because low literacy
and untreated mental illness overlap in exactly the populations this serves. It plays once
per visit, never for `prefers-reduced-motion` users, never on a deep link (someone
arriving at `#resources` wants a phone number, not a film), can be skipped at any moment,
and keeps the crisis strip live above it.

**A printable poster for the wall** — `poster.html` renders a single A4 sheet in any of the
six languages, with a QR code to the site. It is the bridge between "this exists" and
"someone actually opens it": print it, pin it in a waiting room, a college corridor, a PHC.
The QR was generated with a reference encoder and **decode-tested straight out of the
printed PDF** at 150 dpi, and the test suite checks that every language fits one page. It
opens in the language chosen in the app.

**Five validated instruments** — PHQ-4 (quick triage), PHQ-9 (depression), GAD-7
(anxiety), WHO-5 (wellbeing) and AUDIT-C (alcohol use), scored with published cut-offs and
free to use here. How well each one works, and for whom it was tested, is set out in the
[evidence register](evidence.html), the weaker figures included.

**Six languages** — English, हिन्दी, मराठी, বাংলা, தமிழ், తెలుగు (roughly 70% of India by
first language). The choice persists between visits.

**A safety net** — any non-zero answer on the PHQ-9 self-harm item immediately surfaces a
crisis panel before the score is even discussed. The answers are already saved by then, so
going straight to a helpline costs nothing, and Back returns to the same step. Crisis lines
are pinned to the top of every page.

**A safety plan** — four short prompts a person fills in for themselves on a better day,
kept only on their phone. It lives under the numbers on the Get Help page, and a phone
number written in it becomes a button that calls.

**Guidance, not just a number** — severity-matched next steps written for Indian care
pathways (PHC, District Mental Health Programme, Tele-MANAS), plus a "get care, not just
a refill" checklist of questions to ask the doctor.

**Follow-up built in** — scores saved privately on-device, charted over time against the
clinical cutoff, exportable/importable as JSON, printable as a doctor summary, and a
downloadable `.ics` reminder for the next re-screen (1–4 weeks by severity). Plus a daily
one-tap mood check-in. Every check-in and every day's mood lights a star in the home page's
sky, and a missed day simply stays dark: there are no streaks, points or badges.

**Honest about where it is kept** — Safari, and every browser on an iPhone, may erase what a
website has saved after about a week without a visit. Ronak says so beside the history and
the safety plan, and suggests an exported copy or adding the app to the home screen.

**Accessible by design** — text-size and high-contrast controls, full keyboard operation
(number keys and arrow keys answer questions), ARIA radiogroups and live regions, focus
management on view changes, a skip link, 44px+ touch targets, `prefers-reduced-motion`
support, and semantic tables. The phone's own Back button steps back through a check-in one
question at a time instead of leaving the app.

**A guided conversation, not a chatbot** — "Talk it through" walks someone from *"I don't
know where to start"* to the right screener, the right helpline, or concrete advice on
supporting someone else. It runs a fixed script rather than a language model: it cannot
improvise clinical advice or miss a crisis signal in free text, and a permanent "I need
help now" button means escalation never depends on parsing what someone typed.

**Crisis lines worldwide** — India's own lines come first, each one a button that calls it.
Then the maintained international directories (Find A Helpline, IASP, Befrienders), which
stay current without this project, then emergency numbers and region-by-region numbers with
their opening hours, and a visible review date.

**Works offline, installs like an app** — a service worker caches the whole site, so it
keeps working with no connection at all: screeners, guidance and every helpline number
stay available on a patchy network. On Android and desktop the browser offers an
**Install** button; it then runs full-screen from the home screen. The cache holds only
the site's own static files, never your answers.

**Dark mode and theme control** — auto (follows your device), light, or dark. People in
distress use their phones at 2am; a wall of white light is a usability problem, not a
preference. The test suite checks contrast in light, dark and high contrast against WCAG AA.

**A grounding exercise** — paced breathing at five and a half breaths a minute (5.5s in,
5.5s out), or two slower patterns with a hold. Offered as a pause, not as a treatment: in
12 trials, breathing exercises lowered self-reported stress by a small to medium amount
(Fincham et al., *Scientific Reports* 2023). On the crisis path it comes *after* the
helplines and never instead of them, with the numbers still on screen throughout. It
degrades to text cues under `prefers-reduced-motion`.

**Private by architecture** — everything runs in the browser. There is no server, no
account, and no analytics; answers are stored only in `localStorage` on the user's own
device, and the user can export or delete all of it at any time. Fonts are self-hosted, so
the site makes **zero third-party requests** — the privacy claim is literally true and
checkable in DevTools. The one party that sees a visit is the host: GitHub Pages logs
visitors' IP addresses for security, as [`ethics.html`](ethics.html) says.

### What it is not

A **screening and education tool, not a diagnostic instrument**. A high score means "talk
to a professional," never "you have X." It does not replace clinical assessment.

## Editing it

Everything is plain text — edit on GitHub in the browser (open a file → pencil icon →
commit) or clone and edit locally. Changes to `main` go live on GitHub Pages in ~1 minute.

| To change… | Edit |
|---|---|
| Wording, questions, guidance, resources | `i18n.<lang>.js` — the same string in all six files; they move together, and the suite fails if one is left behind |
| Add a language | Copy `i18n.en.js` to `i18n.<code>.js`, translate the values, keep the keys. Then add the code to `LANGS` in `app.js`, the file to `sw.js`, a font for its script to `fonts/` and `site.css`, and the language to `poster.html` |
| Add an instrument | Add scoring to `META` in `app.js` and its sources to `PROV` and `evidence.html`, then add its text to every language in `i18n.*.js` |
| Ship a release | Bump `REL` in `sw.js` **and** the `?v=` on every page's `site.css`, `nav.js`, `app.css`, `app.js` links |
| Colours, spacing, layout | `site.css` — change a token, every page follows |
| The logo | `brand/` — then re-render `icon-*.png` and `og-image.jpg` from it |
| Citations | `evidence.html`, and `PROV` in `app.js` (the doctor's sheet): change the two together |
| Helpline numbers | `HELP` at the top of `app.js` — read the safety note above it first |
| Ethics or privacy claims | `ethics.html` — only claim what the code actually does |

Run it locally with any static server, e.g. `python3 -m http.server`, then open
`http://localhost:8000`. Before a change goes to `main`, run the suite in
[`test/`](test/README.md); it also runs by itself on every push.

## Roadmap

- Professionally validated translations for the instruments (published Hindi/Malayalam
  validations exist and should replace the working translations)
- More instruments: perceived stress (PSS-4), postpartum (EPDS), adolescent screeners
- Caregiver mode for ASHA / community health workers doing assisted screening
- Field feedback from a DMHP clinic or college counselling centre
- A custom domain, and a Play Store listing via Bubblewrap once a clinician has reviewed it

## Credits & licences

Code © 2026 Aryan Manhas, MIT licensed. PHQ-4, PHQ-9 and GAD-7 were developed by Drs.
Kroenke, Spitzer, Williams and colleagues and are free to use without permission; AUDIT-C
derives from the WHO AUDIT. The WHO-5 is © World Health Organization 2024, used under
[CC BY-NC-SA 3.0 IGO](https://creativecommons.org/licenses/by-nc-sa/3.0/igo/): with credit,
not for profit, changes shared alike. Its translations here were not made by WHO. Statistics cited come from the National Mental Health Survey
of India 2015–16 and the published literature indexed in `evidence.html`. Indian-language
instrument items here are working translations for accessibility, not the officially
validated language versions.

Interface sounds: the "soft" pack of uisfx 0.4.0 by Yuki Capital, dedicated to the public
domain under CC0 1.0 (`sounds/LICENSE.txt`). Ooh is shared with Arun (`ooh.mjs`). The music is generated in code, with no recordings.
