# Mobile regression suite

    python3 -m http.server 8099     # from the repo root
    node test/mobile.js

Needs `playwright` and `axe-core` (`npm i --no-save playwright axe-core`).
Point it elsewhere with `PSYCH_URL=…` and `PW_CHROME=…`.

While working on one thing, run only its sections: `ONLY=9,22 node
test/mobile.js`. Sections do not depend on each other, so several such runs
can go side by side. All of them run on every push, and only that counts.

Every check here exists because something broke on a real phone first, or
was found broken in an audit. It lives in the repo, rather than in a
scratch directory, because the point of it is to be re-run after a change,
and because most of these faults were invisible to the way the site was
being checked before:

| | Section | What it holds |
|---|---|---|
| 1 | Reflow | 7 widths × 3 text sizes × menu open and shut. The site was only right at the default text size |
| 2 | Opening | A device carrying flags from an older build, and a language change mid-scene, which used to freeze it |
| 3 | Crisis path | A `#resources` link is never interrupted |
| 4 | Contrast | Light, dark and high contrast. The crisis strip was 2.90:1 in dark mode |
| 5 | Screeners | All five run to the end, the PHQ-9 raises the safety step, results reach the history |
| 6 | Degradation | A translation file that never arrives is asked for again; failing that, the page explains itself and the numbers can still be called |
| 7 | Offline | The project's stated promise |
| 8 | Layout stability | The menu used to render 229px tall, then collapse to 64; on a slow phone and line Ooh's bubble pushed the whole home screen down after it had been painted, and the helpline strip changed language a second after it appeared |
| 9 | Every page | All seven carry the whole crisis strip, finger-sized, and tell no other site where the reader came from |
| 9b, 11b | Hindi, and missing strings | These screens in Hindi; and, with strings taken away, readable English rather than blanks |
| 10 | The questions | All six languages at 320px and 135% text |
| 11 | The features nobody tapped | The read-aloud button, the doctor's note, the two share buttons, the crisis panel |
| 13, 14, 15 | Settings, menu and tour | Tablet and desktop widths; the tour's install step; nothing shows through the settings panel |
| 16, 17 | Clinical safety, reduced motion | The self-harm item interrupts in every language; no result reads as a diagnosis; less motion means less |
| 18 | Ooh and the music | They step aside for the questions and the safety step |
| 19 | axe-core | WCAG 2.2 AA on every screen that matters, both themes, two Indic scripts |
| 20 | Readable text | Nothing under 12px on the home screen, and reading pages follow the text-size setting |
| 21 | The valley, your stars, the motion layer | Decoration stays decoration, and still means still |
| 22 | Every step opens where it starts | Questions and the safety step opened with their own words off the screen; an answer was lost on the way to the helplines; Back left the app |
| 23 | Words, pages and sources | Six languages word for word; nested not-found addresses; a one-page poster; every citation leads somewhere |
| 24 | Every shape of screen | The crisis numbers could not be tapped on a laptop, a tablet or a phone held sideways once the page moved, nor under the opening, the tour or the settings; four of the five check-in cards never showed Start on a short screen; corner buttons lay on a helpline; Back put home somewhere else |
| 25 | Every screen holds its words | In Android's own Tamil the answers lost their endings; in large text the opening questions opened past the question, the check-in drawings vanished and the call buttons were off the screen; the tour's card hid some of its words on nearly every phone; nothing on the first screen started a check-in |
| 26 | Every question | Every check-in after the first opened question 1 with its last, severest answers off the screen; how far back to think was shown once, above question 1, and never read aloud; the WHO-5's answers ran the other way from the WHO's own form |
| 12 | Uncaught exceptions | Always last, always on |

The text is set in whatever font the machine has, and those differ in width
by a tenth or more, so a layout can hold here and break on a phone.
`bash test/phone-fonts.sh` runs the sections about layout in the fonts an
Android phone uses, with nothing installed; CI runs it beside the suite.

Browsers differ too, and an old phone keeps its last one for good: Android 5
stops at Chrome 95, Android 6 at 106, Android 7 at 119. `CHROME=106 bash
test/phone-fonts.sh` runs the same sections in it. CI does that as well,
because the drawings on the check-in cards were missing in every browser up
to 2024 while the suite, run in a newer one, said nothing.

A green run says nothing about whether a fix has actually reached a
phone. `sw.js` serves assets stale-while-revalidate for that reason; see
the note at the top of it.
