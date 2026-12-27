# Longitude design rules

One set of rules for the app and the website. Apple's Human Interface
Guidelines are the base; the numbers come from Fluent 2, Atlassian, Carbon,
Ant Design and Material 3 where Apple leaves them open. Where two systems
disagree, one was picked and the other dropped, so nothing here is a blend of
two scales. `tests/design-tokens.test.js` fails the build when a stylesheet
steps outside the numbers below.

The look stays Longitude's own: graphite, one acid-lime accent, floating
islands, Syne headings. These rules decide spacing, size and order, not taste.

## Numbers

| What | Allowed values | From |
| --- | --- | --- |
| Space (padding, margin, gap) | 0 1 2 4 6 8 12 16 20 24 32 40 48 64 80, then multiples of 8 | Atlassian's scale on Fluent's 4 px base |
| Text size | 11 12 13 14 16 20 28 40 56 | Apple's 13 px desktop default and Fluent's ramp. Nothing under 11 |
| Text weight | 500 (text), 600 (labels), 700 (headings, primary buttons) | Ant: as few weights as possible |
| Corner radius | 4 8 12 16, full, 50% | Atlassian: small part, control, card, panel |
| Control height | 28 (dense), 32 (default), 40 (large), 48 (hero) | Apple: 28 minimum with a pointer |
| Motion | 120 ms (hover, press), 200 ms (open, close), 320 ms (large panels) | Carbon's productive motion |
| Window classes | under 600, 600, 840, 1200, 1600 | Material 3 |
| Contrast | 4.5:1 for text, 3:1 for icons and large text | Apple and WCAG AA |

A corner inside a padded box is concentric: a 16 px panel with 8 px of padding
holds 8 px controls. A hairline (1 px) is the only odd number.

## Rules

1. **One primary action per view.** Lime fill marks it. Everything else is
   quieter. A choice between equal options never uses size to rank them.
2. **Say it in words.** A tool in the rail shows its name. An icon alone is only
   for actions everybody knows (undo, close, delete), and it has a tooltip.
3. **Nearer means related.** 8 px inside a group, 16 px between groups, 24 px
   and up between sections. Space separates before a line does.
4. **Each control lives in one place.** If a switch is in the bottom bar, it is
   not also in the panel.
5. **Show the common, tuck the rest.** Sections nobody needs yet are closed. The
   panel only shows what applies to what is selected.
6. **Let people start from something.** Layouts and text styles come before
   settings. A blank canvas is a choice, not the default experience.
7. **Never cover the work.** Messages do not sit on top of buttons or the
   design, and nothing asks for attention before the person has done something.
8. **Teach in place.** Hints appear where the action is, once.
9. **Keyboard and pointer are equals.** Focus is always visible. Escape always
   steps back one level.
10. **Motion explains, then stops.** Nothing loops, and reduced motion is obeyed.
11. **Fit the window.** Every view works from 1024 x 640. Narrow windows drop
    labels before controls, and controls before content.
12. **Stay light.** What is not needed to draw the first screen loads when it is
    first used.

## Size budget

- App, first visit: no more JavaScript and CSS at startup than 0.1.1 shipped.
- Website front page: under 400 KB with images.
