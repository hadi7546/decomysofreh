# سفره‌مو بچین

Sofreh-mo Bechin is a Persian web app for Yalda night. The owner of a sofreh picks a carpet or uploads their own photo and shares the sofreh link with friends. Each guest places one Yalda item on the sofreh, with a message and, if they want, a Hafez fal. Messages stay sealed until Yalda night, when they open for the owner.

## How messages are encrypted

A guest message is only for the owner of the sofreh. Even the server operator cannot read the message text. It works like this:

- The owner's password never leaves their browser. In the browser, PBKDF2-SHA256 with 600,000 iterations and a random per-sofreh salt derives two separate keys. The first key (authKey) is sent to the server, and the server only stores its scrypt hash. The second key (wrapKey) never leaves the browser.
- When a sofreh is created, the browser generates an ECDH keypair on the P-256 curve. The public key is stored on the server, and the private key is locked with wrapKey using AES-GCM and stored in that form.
- A guest message is locked in the guest's own browser: an ephemeral ECDH key, then HKDF and AES-256-GCM. The server only sees the ciphertext, the ephemeral public key and the IV.
- To read the messages, the owner signs in. The browser derives wrapKey again, unwraps the private key and decrypts the messages right there in the browser. The unwrapped private key only stays in that browser's IndexedDB and cannot be extracted.

The limits are worth knowing:

- The guest name and the item they placed are not encrypted, because they are visible on the carpet. The time of placing and other metadata are public too.
- If you forget the password, the messages are lost. There is no way to recover them.
- The admin panel never shows sealed guest message text. Support conversations are separate and visible to authorized staff.
- Older sofrehs whose messages were stored in plaintext migrate on the owner's first login: the keys are built from the same old password, the messages are sealed and the plaintext is deleted.
- This encryption keeps the message content away from the server operator, but it does not help if the owner's browser or device is compromised. In theory the server operator could serve different code to the browser; that is what the next section is for.

## Verifying the running version

The "About" page shows the commit the site is running, with a link to that commit on GitHub and a link to the release of that version, which holds its manifest. The manifest has the SHA-256 hash of every file under `.next/static` that reaches the browser, plus the image digest and the commit.

To check for yourself that the browser code of the site matches GitHub:

```sh
node scripts/verify
```

This script fetches the live site's HTML, collects every `/_next/static` file it references, hashes them and compares them with the manifest of the release for that commit. It prints `PASS` or `FAIL` for each file. If the repo is private, you need a token to fetch the manifest from GitHub (`GITHUB_TOKEN`). To test with a local manifest: `node scripts/verify https://decomysofreh.ir --manifest manifest.json`.

You can also check where the image came from with:

```sh
gh attestation verify ghcr.io/hadi7546/decomysofreh.ir@sha256:<digest> --owner hadi7546
```

Take the digest from the same manifest.

An honest note: this check proves the code your browser receives matches GitHub. It does not prove what the server runs internally. For message privacy that is enough, because with end-to-end encryption the server does not have the message text to read in the first place.

## Running it on your own machine

```sh
npm ci
npm run dev
```

The site comes up at `http://localhost:3000`.

Environment variables:

| Variable | Description |
| --- | --- |
| `SITE_URL` | Public address of the site, e.g. `https://decomysofreh.ir` |
| `UNLOCK_AT` | When messages open, e.g. `2026-12-21T18:00:00+03:30` |
| `DATA_DIR` | Location of the database file and uploads |
| `HIDDEN_SOFREHS` | IDs of hidden sofrehs, comma separated |
| `ADMIN_PATH` | Private admin path segment of at least 16 characters |
| `ADMIN_PASSWORD_HASH` | Admin panel password hash in the form `scrypt$<salt>$<hash>` |
| `CF_BEACON_TOKEN` | Cloudflare Web Analytics token; empty means disabled |

For deploying to a server, see `DEPLOY.md`.

## Admin access

Sign in with the configured admin password and an empty username for owner access.
Only the owner can manage staff accounts, revoke sessions and read the audit log.
Changes to accounts and sessions require the owner's password again. Changing a
role ends that account's sessions.

Existing named accounts default to manager. Managers have operational access
except for owner-only controls. Support can handle messages and orders. Finance
can handle orders, payments, gifts and donations. Analysts see aggregate
dashboard and traffic statistics. The server checks permissions on each request.

The backend creates the role, audit, ticket workflow and internal note tables
on startup. No manual data conversion is needed. Deploy the backend and frontend
together. Staff account writes now require `confirmPassword`, and creation also
requires a `role`. Internal ticket notes stay in the admin panel.

## License

PolyForm Noncommercial 1.0.0. The full text is in the `LICENSE` file.
