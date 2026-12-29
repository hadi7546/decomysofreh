# Sofreh verification against master 66990b1

## Repeating the checks

Use Node 22.18+ and the Go version in backend/go.mod. After installing
dependencies, run from the project root.

```sh
(cd backend && go test ./... && go test -race ./... && go vet ./... && go build ./...)
node --test scripts/guest-board-sync-test.mjs scripts/voice-pcm-test.mjs scripts/owner-resources-test.mjs
node scripts/find-test.mjs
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
done
```

The test uses temporary data, local TLS and simulated microphone and touch
input. It checks an English mobile guest and a Persian desktop owner.
Firefox uses a touch-enabled small viewport. No physical devices or live
payment and storage providers were used.

## Results

Go tests, race detector, vet, build, TypeScript, Next production build,
standalone guest-cache, the three regression suites and all 16 link parsing
cases passed. A separate local API run passed 15 checks.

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

## Historical scripts

The old standalone HTTP scripts assume a previous app version. A comparison
with disposable Go servers sharing each script's temporary data directory
gave identical first failures on both trees. The design-image and overlap
tests passed. The following scripts stopped at the same assertions on both
trees, so assertions after those points remain unverified.

- admin-summary, contact-reply, countdown-og, hide-names, new-designs
- pre-yalda-fixes, quick-wins, referral, security-http, sofreh-cap, umami-admin

Several creation fixtures omit the now-required username. The separate
admin-query script passed its SQL comparisons before attempting to import
the removed Node module src/lib/db.ts in both trees. The active CI tests
use Go and the standalone guest-cache test.
