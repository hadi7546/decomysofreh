# Sofreh verification against master 66990b1

## Repeating the checks

Use Node 22.18+ and the Go version in backend/go.mod. After installing
dependencies, run from the project root.

```sh
npm test
(cd backend && go test -race ./... && go vet ./... && go build ./...)
export BACKEND_URL=http://127.0.0.1:39751
npm run build
node_modules/.bin/tsc --noEmit
cp -a .next/static .next/standalone/.next/
cp -a public .next/standalone/
(cd .next/standalone && TEST_PORT=39762 node --input-type=module < ../../scripts/guest-cache-test.mjs)
```

For browser checks, make Playwright 1.62.1 and its browsers available
to Node, with OpenSSL on PATH. The drag simulation uses Playwright
internals. Set CHROME_BIN for a local Chrome executable if needed.
Run engines sequentially because Next rewrites use the build-time port.

```sh
export SOFREH_SERVER="$(mktemp -d)/server"
(cd backend && go build -o "$SOFREH_SERVER" ./cmd/server)
for engine in chromium firefox webkit; do
  BROWSER=$engine node scripts/guest-owner-browser.mjs || exit 1
  BROWSER=$engine node scripts/admin-browser.mjs || exit 1
done
```

The admin suite starts a disposable SQLite database and HTTPS proxy. It checks
keyboard lookup by username and order code, staff-only ticket notes, video
toggle persistence across navigation, owner confirmation, mobile support access,
direct URL and API permissions, session revocation, audit history and page width
at 390 and 1280 pixels. Go tests also exercise the role matrix, workflow conflicts,
reported boards and payment pagination.

The guest suite uses temporary data, local TLS and simulated microphone and touch
input. It checks an English mobile guest and a Persian desktop owner.
Firefox uses a touch-enabled small viewport. No physical devices or live
payment and storage providers were used.

## Results

Go tests, race detector, vet, build, TypeScript, Next production build,
standalone guest-cache and all six Node test files passed. A separate local API run passed 15 checks.

Chrome 156, Firefox 153 and WebKit 26.5 passed guest placement, touch drag,
voice permission denial and cancellation, draft retention, recording and
replacement, keyboard Escape, owner retry and login, pre-unlock privacy,
timed unlocking, message search, playback and byte-for-byte audio download.
Chrome also exported a PDF containing MP3 audio. WebKit passed again with
`MOBILE_OWNER=1`. Its desktop run reproduced a failure on the baseline
when checking a push subscription before consent. The fixed run displayed
the optional prompt and continued after dismissal. Actual push delivery
and a granted notification subscription were not exercised.

## Local measurements

| Workload | 66990b1 | Refactor |
| --- | ---: | ---: |
| 1200×40 RGBA to 240×320, bytes allocated per operation | 25.93 MB | 0.683 MB |
| Same cover resize, time per operation | 77.58 ms | 1.42 ms |
| Warm conditional board GET, handler time | 29.96 µs | 12.23 µs |
| Same GET, bytes allocated per operation | 3176 | 1584 |
| Board renders during five seconds of an active move timer, excluding initial mount | 5 | 0 |
| Downloads / decryptions for eight simultaneous playback requests | 8 / 8 | 1 / 1 |

Go figures use medians of three local runs of the same benchmarks copied
to each checkout. The HTTP measurement includes the SQLite visibility
check and excludes network latency.

```sh
(cd backend && go test ./internal/app -run '^$' -bench 'BoardHTTP|CoverResizeWide' -benchmem -benchtime=250ms -count=3)
```

Frontend numbers come from temporary counters in production React builds
in Chrome, with one item, a 100 ms simulated attachment response and
a counted decryption stub. The browser test separately verifies actual
decryption and compares the downloaded bytes with the guest recording.

## Regression coverage

The former Node API scripts have been retired. Their replacements check
the current service and browser behavior. They do not require a live site,
a production database, or an analytics account.

| Area | Coverage |
| --- | --- |
| Access and privacy | Real SQLite sessions, cross-board requests, concealed names, cached pages, admin replies, malformed encrypted records and legacy downloads |
| Capacity and creation | Concurrent callers competing for the last slot, continuation pages, username requirements, carpet previews, invalid and oversized images |
| Admin queries | Logical board counts, search with literal wildcards, referral edges and expired sessions |
| Analytics | Outbound header allowlist, anonymous access denial, token reuse, time buckets, stale cache fallback and upstream failures |
| Placement and design | Direct calls to disposable Go servers, simultaneous placements, collision handling, movement limits, ETags and WebP responses |
| Browser and guest shell | Referral links, no owner analytics requests, preview metadata and language-specific preview versions |

The default npm test command runs the Go suite and Node tests. The
placement and image tests build their own temporary Go binaries. The
standalone cache and browser checks require a production frontend build
and are separate commands. The tests cover the current contracts, so
retired Node-specific SQL benchmarks and exact historical UI strings
are no longer assertions.
