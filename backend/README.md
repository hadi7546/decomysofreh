# Sofreh Go backend

The Go service owns SQLite, API routes and stored media. Next.js serves the interface. Use the same `BACKEND_URL` when building and running Next.js so browser rewrites and server requests reach the same API.

## Local development

Run these commands from `backend/` with the Go toolchain specified in `go.mod`. Use a disposable directory for manual checks.

```sh
DATA_DIR="$(mktemp -d)" HOST=127.0.0.1 PORT=3001 go run ./cmd/server
```

From the project root, run `BACKEND_URL=http://127.0.0.1:3001 npm run dev`. For deployment, see [DEPLOY.md](../DEPLOY.md).

## Code map

- `cmd/server` starts the service. `internal/app/main.go` defines configuration and the complete route list.
- `db.go` opens SQLite and initializes the schema. One connection serializes writes. A separate read-only pool serves concurrent reads. The other `db_*.go` files group operations by domain, including sessions, items, contacts, settings and administrative queries.
- `handlers.go` and `handlers_public.go` handle guest and owner actions. `item_media.go` tracks new media until a successful write transfers ownership to the item.
- `boardcache.go` caches public page chains for two seconds. Each request checks visibility before using a cached body. Invalidation removes affected chains and advances a process-wide generation. An overlapping read may finish but cannot refill the cache with its old result. A concurrent change to an unrelated board may suppress one fill.
- `GET /api/sofreh/{id}/items` supports conditional requests via ETag. Guest-specific data comes from `/mine` and remains separate from the public cache. Owner data requires an authorized session.
- `image.go` checks JPEG, PNG and WebP dimensions before decoding, applies JPEG orientation, center-crops and scales to 900 × 1200, then encodes lossless WebP. This pipeline is for board backgrounds. Sealed guest attachments stay encrypted.

## Verification

```sh
go test ./...
go test -race ./...
go vet ./...
go test ./internal/app -run '^$' -bench 'BoardHTTP|CoverResizeWide' -benchmem
```

The Go tests use temporary databases and some open loopback HTTP listeners. The historical `test-local.mjs` assumes an older Node service, fixed temporary paths and external services. Its original totals do not describe the current suite.

## Daramet Plus API (our side)

Daramet has no official Plus sales API and its terms forbid scraping
the panel, so sales enter through this documented internal API and
auto-match payment claims / gift orders by email, item and amount.
One sale verifies exactly one claim/order, atomically.

- `POST /api/admin/plus-sales/import` (admin session)
  - JSON: `{"sales":[{"ref":"SALE1","email":"sara@example.com","amount":50000,"kind":"chocolate","productId":"EJK-827","purchasedAt":0}]}`
  - or CSV: `{"csv":"ref,email,amount,kind,productId\nSALE1,sara@example.com,50000,chocolate,EJK-827"}`
  - Returns `{ok, imported, matched, claimsApproved}`.
- `GET /api/admin/plus-sales` (admin session) — imported sales.
- `POST /api/payment-claims {"email":"..."}` — buyer return page,
  email only; auto-approves when an unmatched imported sale matches.
- `GET/POST /api/admin/payment-claims` — list, approve, reject.
