# VOS Connect

## What this project is
A call/text tracking and routing platform: homeowner campaign mail shows a
platform-owned tracking number instead of the client's real number. The
tracking number captures the first contact for attribution, then hands the
call straight to the client's real destination number -- the client ends up
talking to the homeowner's real number, not staying routed through us. Lead
and campaign data gets tracked for KPI reporting (response rate, interested
rate, conversion rate per campaign/list).

Built directly on Twilio (voice + messaging). CallRail was evaluated early on
and ruled out -- this is now a from-scratch build, not an integration with a
third-party call-tracking vendor.

## Scraping / research tooling

Scrapling (MCP), ScrapeGraphAI, and Agent Reach were originally installed
project-scoped here on 2026-08-25, then **moved to global/user scope the same
day** so they're available in every project, not just this one. Full details
now live in the global `~/.claude/CLAUDE.md` under "Global tools" — including
the Agent Reach accepted-risk note. This project also has its own
`requirements.txt` listing `scrapling[ai]` + `scrapegraphai` for use directly
in this project's own `.venv`/scripts.

## Stack
Inherits Mohamed's house stack (see global CLAUDE.md): Python 3.10+ (this
project's venv is 3.12), FastAPI, async/await, Pydantic, PostgreSQL/asyncpg,
Groq (Llama 3.3 70B) for LLM scoring, AssemblyAI for transcription, Docker +
Railway for deploy.

## UI: the VOS design system

The frontend is a port of the design system in `~/Desktop/projects/vos-tool/webapp`
(Vercel/Geist: achromatic ink accent, warm stone canvas in light, near-black in
dark, shadow-as-border, Geist type scale).

- `src/styles/tokens.css` is copied verbatim from vos-tool. Treat it as vendored:
  change it there first, then re-copy, so the two apps do not drift.
- `src/index.css` bridges those tokens into Tailwind v4 via `@theme inline`.
  `inline` is required — without it Tailwind snapshots the light values at build
  time and dark mode silently stops working.
- Global element styles MUST stay inside `@layer base`. Unlayered CSS outranks
  every layered rule, so an unlayered `h1 { color }` beats Tailwind's own
  `.text-white` utility.
- Theme is `[data-theme]` on `<html>`, persisted to localStorage under `vos-ui`
  in the shape `{state:{theme,sidebarCollapsed}}`. A pre-paint script in
  `index.html` reads that same key to avoid a flash; the shape is a contract
  between the two.

### Pinned versions (do not bump blindly)
This project is React 18; vos-tool is React 19.
- `framer-motion@^11` — v12/v13 expect React 19 and throw "invalid hook call".
- `animejs@4.4.1` — matches vos-tool exactly.

### Login page
Background is an HLS video streamed from **vos-tool's own Mux account**
(`stream.mux.com/tLkHO1qZ...`). It is a shared external asset: it costs that
account bandwidth and will break if the asset is deleted. Swap it for an owned
asset before this goes in front of customers.

The entrance is an anime.js timeline and every element starts at `opacity: 0`,
so a `reveal()` failsafe force-shows the card after 3s and on
`prefers-reduced-motion`. Without it, any animation failure leaves a blank page.

### Pop-ups and page transitions
`AppShell` animates every page inside a `motion.div`. Any `filter`, `transform`,
`perspective` or `backdrop-filter` left on an ancestor turns it into the containing
block for `position: fixed`, so a modal gets cropped to the page height. Never put
`filter` in the page transition, and render every modal/overlay with
`createPortal(..., document.body)` (see `AddNumberWizard`, `ConfirmDialog`).
