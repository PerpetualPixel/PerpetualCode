# Accessibility checks

The site is built to WCAG 2.1 Level AA (docs/accessibility.html says so to its users). These scripts are how that is
checked; run them after a change to a page, the stylesheet or the app's markup. Each one opens the real pages from `docs/`
in a headless browser, with the worker's routes answered from `docs/data/tracking/`, so nothing touches production.

They need three packages that are not the repo's own dependencies:

    npm install --no-save playwright axe-core pngjs && npx playwright install chromium

Then, from the repo's root:

    node scripts/a11y/audit.mjs                 # axe-core on every page, tab and opened sheet; desktop and phone
    node scripts/a11y/audit.mjs narrow          # the same at 320px (reflow: the page must not scroll sideways)
    node scripts/a11y/contrast.mjs desktop      # text contrast measured from the pixels behind each run of text
    node scripts/a11y/contrast.mjs phone
    node scripts/a11y/keyboard.mjs desktop      # skip link, focus rings, cards and dialogs by keyboard, Escape, no trap
    node scripts/a11y/spacing.mjs phone         # WCAG text spacing: nothing cut off

Each exits non-zero when it finds something. `harness.mjs` holds the list of states they walk (`STATES`): add a new page,
tab or sheet there and all four cover it.

What the scripts cannot judge still needs a person: whether a label makes sense read aloud, whether the reading order
follows the page, and a pass with a real screen reader (VoiceOver, NVDA or TalkBack) on the main flows.
