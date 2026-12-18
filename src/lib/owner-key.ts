// The owner's unwrapped private key, kept in this browser only, as a non-extractable CryptoKey in IndexedDB
import { deriveKeys, KDF_ITERATIONS, newKeypair, newSalt, unwrapPrivate } from "@/lib/e2e"

const DB = "sofreh-keys"
const STORE = "keys"

function idb() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open(DB, 1)
    r.onupgradeneeded = () => r.result.createObjectStore(STORE)
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>) {
  const d = await idb()
  return new Promise<T>((resolve, reject) => {
    const r = fn(d.transaction(STORE, mode).objectStore(STORE))
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

export const loadKey = (id: string) => tx<CryptoKey | undefined>("readonly", (s) => s.get(id)).catch(() => undefined)
export const saveKey = (id: string, key: CryptoKey) => tx("readwrite", (s) => s.put(key, id)).catch(() => {})
export const forgetKey = (id: string) => tx("readwrite", (s) => s.delete(id)).catch(() => {})

export type KdfParams = { kdfSalt: string | null; iterations: number }

export async function kdf(id: string) {
  const res = await fetch("/api/sofreh/" + id + "/owner/login", { cache: "no-store" })
  if (!res.ok) throw new Error("kdf")
  return (await res.json()) as KdfParams
}

// Logs in with keys derived from the password. Legacy sofrehs get their keypair here (server seals old messages).
export async function ownerLogin(id: string, password: string, params?: KdfParams) {
  const { kdfSalt, iterations } = params ?? await kdf(id)
  let body: object
  let wrapKey: CryptoKey
  if (kdfSalt) {
    const k = await deriveKeys(password, kdfSalt, iterations)
    wrapKey = k.wrapKey
    body = { authKey: k.authKey }
  } else {
    const salt = newSalt()
    const k = await deriveKeys(password, salt, KDF_ITERATIONS)
    wrapKey = k.wrapKey
    body = { password, setup: { kdfSalt: salt, authKey: k.authKey, ...(await newKeypair(k.wrapKey)) } }
  }
  // Yalda-night login surge: the server bounds concurrent scrypt work
  // and answers 429 {code:"busy"} when its queue is full. Retry the
  // already-derived body with the server delay plus jitter instead of
  // making the owner retype the password; busy attempts do not count
  // toward the wrong-password lock.
  let res: Response | null = null
  let data: { error?: string; code?: string; retryAfterMs?: number; wrappedKey?: string } | null = null
  for (let attempt = 0; attempt < 8; attempt++) {
    res = await fetch("/api/sofreh/" + id + "/owner/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null)
    data = await res?.json().catch(() => null)
    if (!res || res.status !== 429 || data?.code !== "busy" || attempt === 7) break
    const wait = (typeof data.retryAfterMs === "number" ? data.retryAfterMs : 3000) + Math.random() * 1500
    await new Promise((r) => setTimeout(r, wait))
  }
  if (!res?.ok) return { error: data?.error ?? "اینترنت قطع شد، دوباره امتحان کن." }
  await saveKey(id, await unwrapPrivate(wrapKey, data!.wrappedKey!))
  return { error: null }
}

// Already signed in on this device but the key is not here (other browser, cleared storage): ask for the password again
export async function unlockWithPassword(id: string, password: string, wrappedKey: string) {
  const { kdfSalt, iterations } = await kdf(id)
  if (!kdfSalt) return null
  const { wrapKey } = await deriveKeys(password, kdfSalt, iterations)
  const key = await unwrapPrivate(wrapKey, wrappedKey).catch(() => null)
  if (key) await saveKey(id, key)
  return key
}

// Re-derive the authKey for a destructive action (deleting the sofreh):
// the server wants the password again, not just the session cookie.
export async function ownerAuthKey(id: string, password: string) {
  const { kdfSalt, iterations } = await kdf(id)
  if (!kdfSalt) return null
  const { authKey } = await deriveKeys(password, kdfSalt, iterations)
  return authKey
}
