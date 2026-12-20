# decomysofreh-backend

Go backend for the Yalda app (decomysofreh). The Next.js frontend is
separate; this service owns the API and the SQLite database.

## What it is

- Go 1.26.0 (installed at `~/golang/go`, official tarball), stdlib `net/http`
  only (no web framework).
- Single binary `decomysofreh-backend` (~11.7 MB, mostly the pure-Go SQLite).
- Modules: `modernc.org/sqlite` (pure Go, no CGO), `golang.org/x/crypto`
  (scrypt, HKDF), `golang.org/x/text` (NFC), `golang.org/x/image/draw`
  (resize), `github.com/HugoSmits86/nativewebp` (pure-Go WebP encode/decode).
- Listens on 127.0.0.1:$PORT (default 3001). Config via env: `DATA_DIR`
  (default `./data`), `UNLOCK_AT` (default 2026-12-21T18:00:00+03:30),
  `PORT`, `HIDDEN_SOFREHS`, `ADMIN_PATH`, `ADMIN_PASSWORD_HASH`.
- Layout: `cmd/server` (entrypoint), `internal/app/` with `main.go` (config + routing), `db.go` (schema + all queries),
  `guard.go` (rate limits, cleanText, login lock), `e2e.go` (b64u, sealed
  validation, ECDH/AES-GCM seal for legacy migration), `hafez.go` (Ganjoor
  client), `image.go` (upload pipeline), `handlers.go` (sofreh/items/owner/
  image/file), `admin.go` (admin + contact + fal), `helpers.go` (JSON, cookies).

## Routes implemented (all of src/app/api, mirroring Node)

- `POST /api/sofreh` — create (multipart, honeypot fake id, image upload)
- `GET /api/sofreh/:id` — guest view data (sofreh + pages + public items +
  total). Node renders this server-side; this endpoint exposes the same data.
- `POST /api/sofreh/:id/items` — JSON + multipart (file attach), all Node
  validations: kind/x/y/guest, sealed-enc shape, fal rule, duplicate 409,
  page spill at MAX_ITEMS=35, honeypot, rate limit
- `GET /api/sofreh/:id/owner` — owner view, unlock gating on UNLOCK_AT
- `GET/POST /api/sofreh/:id/owner/login` — E2E authKey path + legacy
  password path with full migration (seal plaintexts, switch keys/hash)
- `POST /api/sofreh/:id/owner/logout`
- `GET /api/sofreh/:id/image` — serve sofreh photo
- `GET /api/item/:id/file` — owner-only download (401/404 rules as Node)
- `POST /api/admin/login|logout|read|file-upload` — admin, plain 404 when
  not signed in
- `GET /api/admin/data` — admin dashboard data (stats/activity/recent/top/
  items/contacts/fileUploadEnabled). Node renders this server-side; this
  endpoint exposes the same data.
- `POST /api/contact` — rate limit 5/hour, honeypot, length limits
- `GET /api/fal` — random or by id, validated against the live Ganjoor corpus

## Test results (local, temp DATA_DIRs)

Test script: `test-local.mjs` (Node, real WebCrypto keys + real sealing).

**68/68 checks pass**, including:
- Create E2E sofreh; **Go scrypt hash == Node scrypt** (byte-identical).
- Sealed item decrypts to "سلام یلدا"; duplicate 409; bad kind/x/enc/guest 400.
- Owner login wrong 401 / correct 200; owner view 401 without session.
- Page spill: 36th item opens a continuation page; owner view 2 pages /
  36 items; spilled item decrypts with the same key.
- Legacy migration: plaintext sealed, plaintext wiped, hash switched to
  scrypt(new authKey), keys set, migrated message decrypts "نامه قدیمی".
- Picture attach on any sofreh: 200, exact-bytes download with session
  (image/png), 401 without, non-picture 400, oversize 413; admin toggle
  OFF -> 400, ON -> works; toggle/login 404/401 rules as Node.
- Admin data 200 with stats; fal valid 200 + couplets, invalid 404,
  random 200; divan falId valid 200 / invalid 400 / non-divan 400.
- Contact valid 200, honeypot adds no row, too-long 400.
- Photo upload: stored as 32-hex .webp, served as image/webp, output is
  900x1200 (verified with PIL).
- Item rate limit: 21st placement from one IP is 429.
- Locked owner view (real UNLOCK_AT): unlocked=false, no enc/message.
- **Cross-compat Node -> Go:** Node-created sofreh + sealed item opened by
  Go on the same DATA_DIR; message decrypts "نامه از نود".
- **Cross-compat Go -> Node:** Go-created sofreh + sealed item opened by
  Node; message decrypts "نامه از گو"; Node guest page renders it.
- Timing (rough, localhost): 50 sequential placements in 164 ms, avg
  ~3.28 ms/item **including the browser-side seal** in the test script.

## Deviations from Node (honest list)

- **Image pipeline (biggest gap):** Node uses sharp (lossy WebP q80).
  nativewebp encodes VP8L *lossless* only — no quality setting. Output is
  a valid WebP at the right size (900x1200) with EXIF dropped, but for
  photographic content it is ~8.5x larger: photo-like test image Go
  1,256,082 bytes vs sharp q80 146,954 bytes. (For a flat-color test image
  Go was smaller: 1,132 vs 2,030 bytes.) Also: Go decodes jpeg/png/gif/webp
  only — Node/sharp also accepts avif/heif, which Go rejects here.
  A lossy WebP encoder would need CGO + libwebp (headers not available on
  this VM) or a different pure-Go encoder.
- **EXIF orientation:** implemented for JPEG (orientation tag parsed,
  image rotated/flipped like sharp's .rotate()). EXIF in PNG/WebP is not
  parsed (rare in practice).
- **Two extra endpoints:** `GET /api/sofreh/:id` and `GET /api/admin/data`
  do not exist in Node (Node renders those server-side). They expose the
  same data and are additive only.
- **Rate-limit IP source:** same as Node (x-real-ip / x-forwarded-for /
  "local"). In-memory, per process, like Node.
- **DB concurrency:** `sql.DB` with `MaxOpenConns(1)` (serialized, like
  Node's DatabaseSync). Fine for this workload, not for a scaled-out setup.
- No TLS, no CSP/headers, no logging, no metrics, no graceful shutdown,
  no Docker/CI packaging. The frontend (Next.js pages, carpet UI, owner/
  admin dashboards) is untouched — this binary is API-only; the pages
  would need to proxy to it or be served alongside it.

## Build

```
export PATH=$HOME/golang/go/bin:$PATH
go build -trimpath -ldflags='-s -w' -o decomysofreh-backend ./cmd/server
```

## Honest judgment

The complete rewrite is feasible in Go and this build proves it: every
route works, scrypt/E2E/page-spill/file/admin/fal/contact all behave like
Node, and cross-compat works in both directions. Go was noticeably faster
to write than the Rust prototype (stdlib covers HTTP, crypto, JSON; no
borrow-checker fights; build is quick once deps are cached).

Worth replacing Node before Yalda: no — same as the Rust verdict. The live
site works, Yalda night is 11 days away, and a swap would still need: a
lossy WebP image pipeline (or accepting ~8x larger photos), the frontend
wiring (Next.js pages proxying to the Go binary), a new Docker image + CI +
attestation + manifest + verify-script pipeline, and a full E2E
re-verification on the real deployment. The sensible shape after Yalda, if
a rewrite is ever wanted: keep the Next.js pages/UI, put this Go binary
behind it as the API server (same routes, same DB file), and re-run the
E2E test suite against it.

## Daramet Plus API (our side)

Muse reads [panel sales](https://panel.daramet.com/services/retail/sells)
in the owner's signed-in browser and submits rows to the import route.
All sales routes require an admin session.

- `POST /api/admin/plus-sales/sync` manually fetches all periods and products
  from the panel (up to 100 pages). A poller also syncs every
  5 minutes when panel credentials are configured.
  Returns `{ok, fetched, imported, matched, claimsApproved, skipped}`.
  Sync counts only new references as imported. Rows without a reference,
  email or positive amount count as skipped.
- Set `DARAMET_PANEL_COOKIE` to the full panel `Cookie` header (preferred;
  `acct` alone returned an empty sales list), or `DARAMET_PANEL_ACCT` to the
  raw `acct` cookie value, only in the
  server's private `.env`. Never commit or log it. Missing credentials
  return 503. Panel errors return 502, including expired sessions.
- `DARAMET_PANEL_BASE_URL` defaults to `https://panel.daramet.com`.
  Override only for trusted tests with dummy credentials.

Send the 11-digit tracking code as a string in `ref`, the integer Toman
amount in `amount`, and a Unix millisecond timestamp in `purchasedAt`.
An empty `kind` uses the stored item configuration's `plusProductId` mapping
when available and stays empty otherwise. Import is idempotent by tracking
code. A retry can update an unmatched sale. Matched sales remain unchanged
and cannot approve another claim or order.

- `POST /api/admin/plus-sales/import` (admin session)
  - JSON: `{"sales":[{"ref":"01234567890","email":"sara@example.com","amount":50000,"kind":"","productId":"EJK-827","purchasedAt":1797800000000}]}`
  - or CSV: `{"csv":"ref,email,amount,kind,productId\n01234567890,sara@example.com,50000,chocolate,EJK-827"}`
  - Returns `{ok, imported, matched, claimsApproved}`.
- `GET /api/admin/plus-sales` (admin session) — imported sales.
- `POST /api/payment-claims {"email":"..."}` — buyer return page,
  email only; auto-approves when an unmatched imported sale matches.
- `GET/POST /api/admin/payment-claims` — list, approve, reject.
