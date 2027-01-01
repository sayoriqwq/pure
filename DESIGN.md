# Pure — Design System & Taste Rules

`pure` is a quiet, soft, content-first personal writing studio. Every rule below traces to a direct user decision; follow the exact tokens, measurements, and boundaries rather than improvising decoration or increasing visual contrast.

## Principle

- **Every visual element, typographic adjustment, and animation must trace to product semantics; apply refinements incrementally without altering locked contrast or mood.**
  Why: Unmotivated elements create Franken-collage AI slop, and sweeping multi-variable changes break hard-won soft visual atmosphere.

## Surfaces

- **Never wrap lists, `thoughts` entries, or `about` works in cards, tinted backdrop veils, or borders; never add a `1px` vertical or horizontal divider separating navigation from main content (including mobile `<= 720px`)—separate regions with whitespace only (`gap: 44px; padding-left: 44px` on desktop, `gap: 32px` on mobile).**
  Why: Preserves an unobstructed, quiet studio where spatial proximity establishes structure without visual containers or lines.

- **Never place avatars, `@handle`, personal monograms, or decorative badges (`*`, pinned icons) on the default pre-Water surface.**
  Why: Readers arriving on the home page meet the writing first. They can discover the more personal side of the site through `water it` or a shared link.

## Color

- **Always use the soft warm-neutral token palette and never harden contrast.**
  - Light canvas: `--canvas: #faf9f7`, `--ink: #2c2b29`, `--body-ink: #474542`, `--muted: #7c7872`, `--faint: #a8a49d`, `--whisper: #c2beb7`, `--hairline: rgba(44, 43, 41, 0.085)`, `--link-line: rgba(44, 43, 41, 0.24)`, `--code-bg: #f3f2ef`.
  - Dark canvas: `--canvas: #0e0e0d`, `--ink: #e6e4df`, `--body-ink: #bfbcb6`, `--muted: #827f79`, `--faint: #5e5b56`, `--whisper: #474540`, `--hairline: rgba(230, 228, 223, 0.085)`, `--link-line: rgba(230, 228, 223, 0.24)`, `--code-bg: #181716`.
  - Keep the plain night deeper than the blue Sunlit room. Darken the code surface with the canvas to preserve their gentle separation. Keep the warm daylight paper.
  - Never use pure `#ffffff`/`#000000`, never darken `--faint`, and never bump body or list-title font weight above `400` to raise contrast.
  Why: Soft, low-glare contrast creates a calm, comfortable reading space; tightening contrast makes the page feel cold and heavy.

- **Never use traditional link blue or heavy `1.5px+` solid bottom borders on links. Prose links inherit text color with a `1px` `--link-line` underline (`text-underline-offset: 4px; text-decoration-skip-ink: auto`).**
  Why: Traditional link blue clashes with the muted paper palette, and heavy bottom borders visually collide with CJK glyph bottoms.

## Typography

- **Keep the writing column fixed as a post opens.** Set list titles at `16px / 28px` and the article title at `24px / 32px`. Keep both at weight 400 with normal tracking. Cut directly between them. The first title starts at the same top left position on both pages, even when a scrollbar appears.

- **Always render Chinese text and all body prose in unified modern sans (`Inter`, `Noto Sans SC`, `PingFang SC`) at `15.5px / 29px`, `font-weight: 400`, `letter-spacing: 0.012em`. Never load or fall back to `LXGW WenKai` (霞鹜文楷), `Songti SC`, or `Noto Serif SC`.**
  Why: Design direction centers on clean modern sans; Chinese serif and handwritten fonts looked cheap or unnecessarily heavy on screen.

- **Reserve `Newsreader` italic serif strictly for lowercase English micro-voice (left rail navigation `writing / thoughts / about`, `Today` date group labels, and the `water it / dry it` prompt). Never use serif fonts or dot-numerals (`12.31`) for post dates.**
  Why: Lowercase English italic serif adds gentle editorial warmth to structural micro-voice without competing with Chinese sans prose, while serif dot-numerals clash awkwardly with modern sans Chinese titles.

- **Keep the outline visible in the typography.** Leave 28px after the article title. Use 18/28px for H2, 16/24px for H3, 15/24px for H4 and H5, and 14/24px for H6. Use weight 600 for section headings. H5 and H6 use the body ink. Keep each section heading closer to the text that follows it.

- **Keep the article and About columns within `min(620px, 40ic)`.** Use normal text autospace and space-first trimming. Balance headings, wrap paragraphs with `pretty` and leave 25px after each paragraph. Keep About work names at 15.5/26px with 3px below. Set inline code at 0.84em in JetBrains Mono or SF Mono.

## Spacing & layout

- **Use a classic two-column left-rail layout (`84px` sticky rail + `44px` grid gap + `44px` main left offset + `minmax(0, 620px)` content); never invent eccentric novelty layout skeletons. Right-align nav items at rail top, and anchor environment controls (unlocked Sunlit droplet + light/dark icon) horizontally side-by-side (`gap: 6px`) at the bottom of the sticky left rail (`52px` above viewport bottom, optically flush with rail right edge; horizontal top-right on `<= 720px`).**
  Why: A classic left-rail skeleton stays quietly behind the content; anchoring low-frequency environment icons horizontally at the bottom of the rail preserves the two-column axis without introducing a third corner and prevents geometric icons from clashing visually or semantically with the serif text nav.

- **On Home (`/`), never group posts by year, never right-align dates in a distant column, and never compress Home into a tight feed. Keep airy vertical spacing (`gap: 22px`, title `line-height: 28px`, inner `gap: 2px`) with harmonized sans date `Dec 31, 2026` (`Inter`, `12px`, `line-height: 20px`, `--faint`, `tabular-nums`) stacked directly under each title, keeping lossless `text-autospace: normal` and `text-wrap: balance`.**
  Why: Launching with curated mature essays makes year grouping collapse into a single group; far-right dates clash visually against ragged CN/EN title lengths; stacking `Dec 31, 2026` carries the year cleanly while airy spacing preserves visual comfort.

- **Article reading pages (`/<slug>`) render only the title and body prose (headings, paragraphs, blockquotes, code, inline links). Never render `← writing` back-links, publish dates under the title, reading time, tags, TOC clutter, or Tufte sidenotes.**
  Why: Protects undivided reading attention; the persistent left rail already provides navigation back to `writing`.

## Motion

- **Sunlit atmosphere always transitions across the whole canvas (`opacity 650ms ease-in-out` plus whole-sky sunset/sunrise keyframes). Never use origin-based `clip-path: circle(...)` reveals or localized button ripples for Sunlit.**
  Why: Sunlit expresses ambient daylight filling the entire room like opening curtains; radial `clip-path` expansions feel like flashy product UI gimmicks that disrupt the natural calm atmosphere.

- **Treat Sunlit as Pure's visual signature.** Keep the sense of a window, directional light, reflected warmth and leaves moving in a breeze. Sunrise opens up quickly. Sunset takes its time and leaves an afterglow. Preserve the motion and its continuity through navigation and performance work.
  *Why* — The room should reward a reader who stops to watch it and stay quiet for one who keeps reading.
  <!-- 2027-01-01 用户确认「它绝对是我们的视觉核心嘛」「动画的流畅度和原来的味道不能丢」 -->

- **Keep text the steadiest part of the scene.** Hold glyphs, line breaks and scroll position still. Keep prose, punctuation, code, comments and the code surface readable through the change. Never hide the article or flash a separate panel to mask a color change.
  *Why* — A flash in the margin or a jump in a code block breaks the flow of reading even when the rest of the page looks smooth.
  <!-- 2027-01-01 用户确认「文字可以作为怎么画面中最安定的部分」「那打断了阅读体验」 -->

- **Make each sunrise or sunset read as a single change in light.** Let ink and code surfaces change while the room is visibly changing. Never let the sky settle and then switch the text. Judge the whole scene and a line of text separately at normal speed.
  Sunset takes 1,400 ms. Ink crosses over in 120 ms centered at 45% (630 ms), while the shutters close and code reflects the amber light. Sunrise takes 1,000 ms with its own 320 ms midpoint. Links follow the ink. Keep the four-second shadow fade and the wind independent of the sky clock.
  *Why* — Early ink can feel good on its own while the room loses continuity. A second beat draws attention to the type.
  <!-- 2027-01-01 用户确认「好像是播放了两段动画，所以说字体的跳变会显得很明显」 -->

- **Keep light/dark and Sunlit independent.** The droplet fades the whole room in or out without moving the page or changing the theme. With Sunlit off, switch light and dark instantly. With it on, play the corresponding sunrise or sunset. Respect reduced motion.
  *Why* — The full day–night cycle belongs to the light in the room. The plain themes stay immediate.
  <!-- 2027-01-01 用户确认「我们这里确实是有四个状态嘛」「黑到白就不要过渡」 -->

## Interaction

- **Footnotes in articles open in place.** Keep the number only on the reference. Show the original note in a soft, borderless popover without a pointer, heading or visible dismissal controls. Activating the same reference, pressing Escape, or tapping elsewhere closes it without moving the text. Hide the list only when every reference supports a popover. Keep the original notes available for direct links, printing and reading without JavaScript.

- **Open a standalone article photo from its place on the page.** Keep it left aligned in the text. Expand and return in 180ms with the site's ease-out. Drag and pinch follow the fingers directly. Small wheel movements make small adjustments around the pointer. Closing restores the same reading position and focus.

- **Keep optional text in the reading flow.** Use a solid near-black mask on light paper for `||short phrases||`. Hover to peek and tap to pin or close without reflow. Longer notes use a native disclosure with a small plus or minus in the margin. Keep both readable without JavaScript.

- **Never hide metadata (such as post dates) at `opacity: 0` waiting for `:hover` reveal. Metadata is either honestly visible at rest or omitted completely.**
  Why: Hover-hidden metadata feels evasive, creates visual flicker during high-frequency scanning, and fails on touch devices.

- **On Home (`writing`), list rows rest at `opacity: 0.72` and rise to `1` on hover (`180ms cubic-bezier(0.23, 1, 0.32, 1)`); never dim sibling rows, add gliding edge cursors, or apply blur to the article list. Restrict `flow.rest`-style asymmetric micro-blur (`blur(1.2px); opacity: 0.44` settling over `1300ms ease` vs sharp in `180ms var(--ease-out)`, with `B` clear-all and touch/reduced-motion bypass) strictly to `thoughts`.**
  Why: High-frequency article scanning must stay gentle and unobstructed, whereas micro-blur in `thoughts` fits focusing calmly on one casual fragment at a time.

- **Clicking `water it` in `about` reveals the `thoughts` link and droplet, enables Sunlit, and saves those preferences in `localStorage`. The droplet toggles Sunlit alone. Clicking `dry it` hides both controls and turns off Sunlit. The public `/thoughts` page always renders on direct visits, reloads, and history navigation without changing these preferences.**
  Why: Readers can open a shared link immediately and still discover the surprise later. Returning visitors can switch back to a plain theme and keep the link in their navigation.
