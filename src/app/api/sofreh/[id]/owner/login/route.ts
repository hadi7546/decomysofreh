import { cookie, OWNER_COOKIE, OWNER_MAX_AGE } from "@/lib/cookies"
import { checkPassword, getSofreh, migrateSofreh, newSession, ownerKeys } from "@/lib/db"
import { isAuthKey, isPublicKey, isSalt, isWrapped, KDF_ITERATIONS, seal } from "@/lib/e2e"
import { bad, loginLocked, noteLoginFail } from "@/lib/guard"

const WRONG = "رمز درست نیست."
const noStore = { "Cache-Control": "no-store" }

// Salt for the browser's key derivation; legacy sofrehs have none yet
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const keys = ownerKeys((await params).id)
  if (!keys) return bad("این سفره پیدا نشد.", 404)
  return Response.json({ kdfSalt: keys.kdfSalt, iterations: KDF_ITERATIONS }, { headers: noStore })
}

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (loginLocked(req, id)) return bad("چند بار رمز اشتباه زدی. ۱۵ دقیقه دیگه دوباره امتحان کن.", 429)
  const b = await req.json().catch(() => null)
  const sofreh = getSofreh(id)
  const keys = ownerKeys(id)
  if (!b || !sofreh || !keys) return bad(WRONG, 401)

  if (keys.kdfSalt) {
    // E2E sofreh: only authKey is accepted
    if (!isAuthKey(b.authKey) || !checkPassword(id, b.authKey)) {
      noteLoginFail(req, id)
      return bad(WRONG, 401)
    }
  } else {
    // Legacy sofreh: raw password once, then switch to keys and seal old messages
    const password = b.password
    if (typeof password !== "string" || password.length > 200 || !checkPassword(id, password)) {
      noteLoginFail(req, id)
      return bad(WRONG, 401)
    }
    const k = b.setup ?? {}
    if (!isSalt(k.kdfSalt) || !isAuthKey(k.authKey) || !isWrapped(k.wrappedKey) || !(await isPublicKey(k.pubKey))) return bad("درخواست نامعتبره.")
    await migrateSofreh(id, k, async (text) => JSON.stringify(await seal(k.pubKey, text)))
  }

  const res = Response.json({ ok: true, wrappedKey: ownerKeys(id)!.wrappedKey }, { headers: noStore })
  res.headers.append("Set-Cookie", cookie(OWNER_COOKIE, newSession(id), OWNER_MAX_AGE))
  return res
}
