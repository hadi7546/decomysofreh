// End-to-end encryption of guest messages, WebCrypto only (browser and Node).
// Owner password -> PBKDF2-SHA256 -> HKDF -> authKey (sent to the server) and wrapKey (never leaves the browser).
// The sofreh has an ECDH P-256 keypair; the private key is stored on the server wrapped with wrapKey.
// A message is sealed to the public key: ephemeral ECDH + HKDF-SHA256 + AES-256-GCM.

export const KDF_ITERATIONS = 600_000
const te = new TextEncoder()
const td = new TextDecoder()
const subtle = () => globalThis.crypto.subtle

export function b64u(bytes: ArrayBuffer | Uint8Array<ArrayBuffer>) {
  const a = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let s = ""
  for (const b of a) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

export function unb64u(s: string) {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export const newSalt = () => b64u(globalThis.crypto.getRandomValues(new Uint8Array(16)))

export type Wrapped = { iv: string; ct: string }
export type Sealed = { epk: string; iv: string; ct: string }

export async function deriveKeys(password: string, salt: string, iterations = KDF_ITERATIONS) {
  const pw = await subtle().importKey("raw", te.encode(password.normalize("NFC")), "PBKDF2", false, ["deriveBits"])
  const master = await subtle().deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: unb64u(salt), iterations }, pw, 256)
  const hk = await subtle().importKey("raw", master, "HKDF", false, ["deriveBits", "deriveKey"])
  const hkdf = (info: string) => ({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: te.encode(info) })
  const authKey = b64u(await subtle().deriveBits(hkdf("sofreh auth v1"), hk, 256))
  const wrapKey = await subtle().deriveKey(hkdf("sofreh wrap v1"), hk, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"])
  return { authKey, wrapKey }
}

export async function newKeypair(wrapKey: CryptoKey) {
  const kp = (await subtle().generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair
  const pub = await subtle().exportKey("jwk", kp.publicKey)
  const pkcs8 = await subtle().exportKey("pkcs8", kp.privateKey)
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12))
  const ct = await subtle().encrypt({ name: "AES-GCM", iv }, wrapKey, pkcs8)
  const wrapped: Wrapped = { iv: b64u(iv), ct: b64u(ct) }
  return { pubKey: JSON.stringify({ kty: pub.kty, crv: pub.crv, x: pub.x, y: pub.y }), wrappedKey: JSON.stringify(wrapped) }
}

export async function unwrapPrivate(wrapKey: CryptoKey, wrappedKey: string) {
  const w = JSON.parse(wrappedKey) as Wrapped
  const pkcs8 = await subtle().decrypt({ name: "AES-GCM", iv: unb64u(w.iv) }, wrapKey, unb64u(w.ct))
  return subtle().importKey("pkcs8", pkcs8, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"])
}

export const importPublic = (pubKey: string) =>
  subtle().importKey("jwk", { ...JSON.parse(pubKey), ext: true }, { name: "ECDH", namedCurve: "P-256" }, true, [])

async function deriveAesKey(secret: ArrayBuffer, epkRaw: Uint8Array<ArrayBuffer>, info: string, usage: KeyUsage) {
  const hk = await subtle().importKey("raw", secret, "HKDF", false, ["deriveKey"])
  return subtle().deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: epkRaw, info: te.encode(info) },
    hk,
    { name: "AES-GCM", length: 256 },
    false,
    [usage],
  )
}

async function messageKey(secret: ArrayBuffer, epkRaw: Uint8Array<ArrayBuffer>, usage: KeyUsage) {
  return deriveAesKey(secret, epkRaw, "sofreh message v1", usage)
}

async function audioKey(secret: ArrayBuffer, epkRaw: Uint8Array<ArrayBuffer>, usage: KeyUsage) {
  return deriveAesKey(secret, epkRaw, "sofreh audio v1", usage)
}

export async function seal(pubKey: string, text: string): Promise<Sealed> {
  const recipient = await importPublic(pubKey)
  const eph = (await subtle().generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair
  const epkRaw = new Uint8Array(await subtle().exportKey("raw", eph.publicKey))
  const secret = await subtle().deriveBits({ name: "ECDH", public: recipient }, eph.privateKey, 256)
  const key = await messageKey(secret, epkRaw, "encrypt")
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12))
  const ct = await subtle().encrypt({ name: "AES-GCM", iv }, key, te.encode(text))
  return { epk: b64u(epkRaw), iv: b64u(iv), ct: b64u(ct) }
}

export async function open(priv: CryptoKey, s: Sealed) {
  const epkRaw = unb64u(s.epk)
  const epk = await subtle().importKey("raw", epkRaw, { name: "ECDH", namedCurve: "P-256" }, false, [])
  const secret = await subtle().deriveBits({ name: "ECDH", public: epk }, priv, 256)
  const key = await messageKey(secret, epkRaw, "decrypt")
  return td.decode(await subtle().decrypt({ name: "AES-GCM", iv: unb64u(s.iv) }, key, unb64u(s.ct)))
}

// Voice notes: same construction as messages, but raw bytes and a separate
// HKDF info string, so a sealed audio can never be mistaken for a sealed message.
export type SealedBytes = { epk: string; iv: string; ct: Uint8Array<ArrayBuffer> }
export type AudioEnc = { epk: string; iv: string; mime: string }

export async function sealBytes(pubKey: string, bytes: Uint8Array<ArrayBuffer>): Promise<SealedBytes> {
  const recipient = await importPublic(pubKey)
  const eph = (await subtle().generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair
  const epkRaw = new Uint8Array(await subtle().exportKey("raw", eph.publicKey))
  const secret = await subtle().deriveBits({ name: "ECDH", public: recipient }, eph.privateKey, 256)
  const key = await audioKey(secret, epkRaw, "encrypt")
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12))
  const ct = await subtle().encrypt({ name: "AES-GCM", iv }, key, bytes)
  return { epk: b64u(epkRaw), iv: b64u(iv), ct: new Uint8Array(ct) }
}

export async function openBytes(priv: CryptoKey, meta: AudioEnc, ctBytes: Uint8Array<ArrayBuffer>) {
  const epkRaw = unb64u(meta.epk)
  const epk = await subtle().importKey("raw", epkRaw, { name: "ECDH", namedCurve: "P-256" }, false, [])
  const secret = await subtle().deriveBits({ name: "ECDH", public: epk }, priv, 256)
  const key = await audioKey(secret, epkRaw, "decrypt")
  return new Uint8Array(await subtle().decrypt({ name: "AES-GCM", iv: unb64u(meta.iv) }, key, ctBytes))
}

// Shape checks for what the server accepts
const isB64u = (v: unknown, min: number, max: number): v is string => typeof v === "string" && v.length >= min && v.length <= max && /^[A-Za-z0-9_-]+$/.test(v)

export function isSealed(v: unknown): v is Sealed {
  const s = v as Sealed
  return !!s && typeof s === "object" && isB64u(s.epk, 87, 87) && isB64u(s.iv, 16, 16) && isB64u(s.ct, 22, 110000)
}

// Metadata stored next to a sealed voice note: the ephemeral key, the IV, and the recorded mime type
export function isAudioEnc(v: unknown): v is AudioEnc {
  const s = v as AudioEnc
  return !!s && typeof s === "object" && isB64u(s.epk, 87, 87) && isB64u(s.iv, 16, 16) && typeof s.mime === "string" && s.mime.startsWith("audio/") && s.mime.length <= 100
}

export function isWrapped(v: unknown) {
  if (typeof v !== "string" || v.length > 600) return false
  try {
    const w = JSON.parse(v) as Wrapped
    return isB64u(w.iv, 16, 16) && isB64u(w.ct, 100, 400)
  } catch {
    return false
  }
}

export async function isPublicKey(v: unknown) {
  if (typeof v !== "string" || v.length > 300) return false
  return importPublic(v).then(() => true, () => false)
}

export const isAuthKey = (v: unknown): v is string => isB64u(v, 43, 43)
export const isSalt = (v: unknown): v is string => isB64u(v, 22, 22)
