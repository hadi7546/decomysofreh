# سفره‌مو بچین

A Yalda take on Decor My Tree. An owner picks a carpet (or uploads a photo) and shares a link; guests put a Yalda item on the sofreh with a message and an optional Hafez fal. Messages open for the owner on Yalda night.

- Next.js 16 (App Router), PersianLabs/ui (shadcn registry on Base UI + Tailwind v4), Vazirmatn
- SQLite via `node:sqlite`, uploads re-encoded with sharp
- Fal from the Ganjoor API (Hafez ghazals)

```sh
npm ci
npm run dev
```

Config (env): `SITE_URL`, `UNLOCK_AT`, `DATA_DIR`, `HIDDEN_SOFREHS`. Deploy: see DEPLOY.md.
