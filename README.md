# Museum of Broken Physics

A puzzle museum built for **expandable rooms**: each gallery breaks **one** law of physics. Ship with a few exhibits and add more as updates.

**Room 1 — Salon I (Wrong Way Down):** loose masses **accelerate upward**. Push the crate into the **green ceiling vault**, then return to the lobby with **Esc**.

**Hub:** five wings — only Salon I is playable in v0.1; the others are sealed until future releases.

Stack: **Vite**, **TypeScript**, **Three.js** (WebGL 2).

**Repository:** [github.com/FitsumMehari/game-museum-of-broken-physics](https://github.com/FitsumMehari/game-museum-of-broken-physics)

**Live:** `https://fitsummehari.github.io/game-museum-of-broken-physics/` (after Actions deploy)

## Run locally

```bash
cd museum-of-broken-physics
npm install
npm run dev
```

## Build

```bash
npm run build
```

## GitHub Pages

Enable **Settings → Pages → Source: GitHub Actions**. Pushes to `main` build with `VITE_BASE=/<repo-name>/` and deploy `dist/`.

## Roadmap (rooms)

| Wing | Broken law | Status |
|------|------------|--------|
| I | Objects fall upward | playable |
| II | Shadows are solid | planned |
| III | Time only when you move | planned |
| IV | Mirrors spawn clones | planned |
| V | Unobserved mass changes | planned |

---

MIT-adjacent solo project — narrative shell + one vertical slice.
