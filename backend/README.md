# decomysofreh-backend

Go backend for the Yalda app (decomysofreh). The Next.js frontend is
separate; this service owns the API and the SQLite database.

## Development

Use the Go version in `go.mod`. Run these commands from `backend/`.

```sh
go test ./...
go test -race ./...
go vet ./...
go build -trimpath -ldflags='-s -w' -o decomysofreh-backend ./cmd/server
```

Local integration tests need loopback sockets. To start the API with an
isolated SQLite database and local media, run the following command.

```sh
DATA_DIR="$(mktemp -d)" HOST=127.0.0.1 PORT=3001 ./decomysofreh-backend
```

Set `BACKEND_URL=http://127.0.0.1:3001` when building **and** running
Next.js. Its rewrites capture the URL at build time. For a timed test,
set `UNLOCK_AT` before starting the API.

## Code layout

- `cmd/server` starts the service. See `internal/app/main.go` for the
  current route table and configuration.
- `db.go` opens SQLite and defines the schema. The other `db_*.go`
  files group queries by domain. Keep related writes on the same
  transaction and invalidate the board cache after a successful commit.
- `boardcache.go` checks visibility on every read. A read that spans an
  invalidation cannot publish its old result into the cache.
- `guard.go` contains rate limits and login protection. `e2e.go` validates
  sealed payloads. `item_media.go` tracks uploads until a write succeeds.
- `test-local.mjs` is a historical comparison with the former Node
  backend. It requires that old checkout. Use the Go tests above and
  the browser workflow in [verification](../VERIFICATION.md) for this tree.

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
