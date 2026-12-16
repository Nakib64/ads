# CalcPulse Arena — Next.js Calculation Game + Adsterra Monetization

Mental-math calculation gaming platform built with **Next.js (App Router + TypeScript + Tailwind CSS)** featuring:

- **Core Calculation Game (`src/components/CalculationGame.tsx`)**: 3 game modes (`60s Sprint`, `Endless Streak`, `15-Q Blitz`), escalating arithmetic levels, keyboard + on-screen arcade numpad, speed & streak **bonus points**, and an explicit button to trigger a VAST video ad for **`+50 Bonus Points & 2× Multiplier`**.
- **Managed VAST Video Integration (`src/components/VastVideoModal.tsx`, `src/lib/vast-ima.ts`)**: Uses the **Google IMA HTML5 SDK** with automatic VAST macro replacement, active-tab `visibilitychange` pausing, `IntersectionObserver` IAB viewability checks, and genuine VAST quartile tracking (`Impression`, `Start`, `25%`, `50%`, `75%`, `Complete`, `Skip`, `Click`).
- **Post-VAST Popunder & Social Bar (`src/components/AdsterraPostAdManager.tsx`)**: Arms Adsterra's Popunder script and loads Social Bar cleanly **after** the VAST video ad completes/exits.
- **First-Party Watch-Time & Telemetry Dashboard (`/analytics`, `/api/telemetry`)**: Tracks completion funnel, average active watch time, viewability rate, calculation accuracy, and ad-block hits in `.data/telemetry.json`.

## Setup

1. Copy `.env.example` to `.env.local` and paste your live Adsterra URLs:
   - `NEXT_PUBLIC_ADSTERRA_VAST_TAG_URL` (managed VAST tag from Adsterra customer care)
   - `NEXT_PUBLIC_ADSTERRA_POPUNDER_SCRIPT_URL`
   - `NEXT_PUBLIC_ADSTERRA_SOCIAL_BAR_SCRIPT_URL`
2. Run development server:
   ```bash
   npm run dev
   ```
3. Without live keys, the platform runs cleanly in **Demo Mode** using `/api/demo-vast` + `/media/demo-vast-ad.webm` so you can verify IMA quartile pings and post-VAST sequencing locally before deploying to HTTPS.
