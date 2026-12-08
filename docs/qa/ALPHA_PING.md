# You've Got Alpha — Dial-Up Sign-On QA Report

Verified on a keyless production build (port `3481`) and Privy-configured check (port `3482`) at `1440×900` and `390×844` across Chrome and WebKit.

- **Default-on & user-gesture gate:** Alpha Ping defaults to `true`; Chrome & WebKit cold loads emit `0` console errors/warnings and create `0` `AudioContext` instances before a real user gesture (`Tab`/`Escape` ignored).
- **Persistence, mute & cleanup:** Toggling off persists across reload (`"0"`), silences all four Web Audio synths (chime, 56k dial-up, door-open, welcome), and cancels active nodes/timers on dialog `Escape`, overlay dismiss, or mode switch.
- **Accessibility & copy:** `prefers-reduced-motion: reduce` keeps `.aol-ping-toast` visible; mobile controls are `≥40×40` px; `axe-core` reports `0` serious/critical violations; copy avoids fake network claims and third-party marks.
- **First-screen delta:** At `1440×900`, only the sidebar default-on switch, `56k Sign-On Sound` button, and `Alpha ping on` footer badge change; `390×844` first screen is unchanged.
- **Automated gates:** `bun --no-env-file test` (`1,233` pass / `10` Postgres skip), `bun run typecheck`, `bun run lint`, keyless `bun run build`, `bun run smoke`, `bun run qa` (9 browser scripts + grounding `0` findings), WebKit `mobile-path`, and `bun run qa:docs` pass.

## Screenshots (`1440×900` and `390×844`)
- First screen & sidebar toggle: [1440 first](./alpha-ping/first-screen-1440.png) · [390 first](./alpha-ping/first-screen-390.png) · [1440 toggle off](./alpha-ping/sidebar-toggle-1440.png) · [390 rooms](./alpha-ping/sidebar-toggle-390.png)
- Shell 56k sign-on overlay: [1440 overlay](./alpha-ping/dialup-overlay-1440.png) · [390 overlay](./alpha-ping/dialup-overlay-390.png)
- Onboarding stages (1440 px): [stage 0](./alpha-ping/onboard-stage0-1440.png) · [stage 1](./alpha-ping/onboard-stage1-1440.png) · [stage 2](./alpha-ping/onboard-stage2-1440.png) · [stage 3](./alpha-ping/onboard-stage3-1440.png)
- Onboarding stages (390 px): [stage 0](./alpha-ping/onboard-stage0-390.png) · [stage 1](./alpha-ping/onboard-stage1-390.png) · [stage 2](./alpha-ping/onboard-stage2-390.png) · [stage 3](./alpha-ping/onboard-stage3-390.png)
