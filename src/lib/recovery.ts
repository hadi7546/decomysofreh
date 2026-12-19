// Email recovery code: 128 random bits as 26 Crockford Base32 chars.
// The code wraps a second copy of the owner private key; the server
// stores only that wrapped copy and a SHA-256 hash of the code, and
// emails the code itself to the owner once.
import { b64u, decryptWrappedPkcs8, wrapPrivatePkcs8 } from "@/lib/e2e"

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
const te = new TextEncoder()

export function newRecoveryCode() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16))
  let bits = 0
  let value = 0
  let out = ""
  for (const byte of bytes) {
    value = (value << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31]
  return out // 26 chars
}

export function formatRecoveryCode(code: string) {
  const n = normalizeRecoveryCode(code)
  return [n.slice(0, 5), n.slice(5, 10), n.slice(10, 15), n.slice(15, 20), n.slice(20, 26)].join("-")
}

export function normalizeRecoveryCode(s: string) {
  return s
    .replace(/[۰-۹]/g, (d) => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)))
    .toUpperCase()
    .replace(/O/g, "0")
    .replace(/[IL]/g, "1")
    .replace(/U/g, "V")
    .replace(/[^0-9A-Z]/g, "")
}

export const isRecoveryCode = (s: string) => /^[0-9A-HJKMNP-TV-Z]{26}$/.test(normalizeRecoveryCode(s))

export async function recoveryCodeHash(code: string) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", te.encode("sofreh recovery v1:" + normalizeRecoveryCode(code)))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

async function recoveryWrapKey(code: string) {
  const hk = await globalThis.crypto.subtle.importKey("raw", te.encode(normalizeRecoveryCode(code)), "HKDF", false, ["deriveKey"])
  return globalThis.crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: te.encode("sofreh recovery wrap v1") },
    hk,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  )
}

// Enrollment payload for creation/settings/reset: wrapped second copy,
// code hash, and the code itself (only so the server can email it).
export async function recoveryEnrollment(privatePkcs8: string) {
  const code = newRecoveryCode()
  const recoveryWrappedKey = await wrapPrivatePkcs8(await recoveryWrapKey(code), privatePkcs8)
  return { code, recoveryWrappedKey, recoveryCodeHash: await recoveryCodeHash(code) }
}

export async function unwrapWithRecoveryCode(code: string, recoveryWrappedKey: string) {
  return decryptWrappedPkcs8(await recoveryWrapKey(code), recoveryWrappedKey)
}

export { b64u }
