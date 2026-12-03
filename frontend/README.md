# Codex frontend

Next.js 16 (App Router, `cacheComponents`), React 19, Tailwind v4. Read `AGENTS.md` first (this is not the Next.js
older docs describe; the real docs ship in `node_modules/next/dist/docs/`), then `README-ARCH.md` for the folder
conventions, data layer and design system. The product contract is `../docs/ARCHITECTURE.md`.

```powershell
npm install
npm run dev:mock     # UI on :3100 against the fixture backend, no Postgres needed
npm run dev:live     # UI on :3300 against a real backend on :8000 (see ../README.md)
npm run check        # typecheck + lint + unit tests
```
