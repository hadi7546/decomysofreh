import { createHash, createHmac } from "node:crypto"

// Reads of sofreh photos, attached files and sealed voice notes can come from
// the S3 bucket instead of local disk. Writes still go to local disk exactly
// as before, and the mirror cron copies them to S3; S3 is the read source and
// local disk is the fallback when S3 fails or has not mirrored the file yet.
// Disabled unless all four env vars are set, in which case reads behave
// exactly as today (local disk only).
//
// Parspack quirks, verified against its docs: the endpoint is path-style
// (https://<account>.parspack.net/<bucket>/...) and no bucket-existence check
// is made; the region is only used for request signing (rclone leaves it
// empty and signs with us-east-1, which is the default here too).
const ENDPOINT = (process.env.S3_ENDPOINT ?? "").replace(/\/+$/, "")
const BUCKET = process.env.S3_BUCKET ?? ""
const ACCESS_KEY = process.env.S3_ACCESS_KEY ?? ""
const SECRET_KEY = process.env.S3_SECRET_KEY ?? ""
const PREFIX = (process.env.S3_PREFIX ?? "yalda-uploads").replace(/^\/+|\/+$/g, "")
const REGION = process.env.S3_REGION ?? "us-east-1"
const TIMEOUT_MS = 5000

export function s3Enabled() {
  return (ENDPOINT.startsWith("http://") || ENDPOINT.startsWith("https://")) && !!BUCKET && !!ACCESS_KEY && !!SECRET_KEY
}

function sha256Hex(data: string | Buffer) {
  return createHash("sha256").update(data).digest("hex")
}

function hmac(key: Buffer | string, data: string) {
  return createHmac("sha256", key).update(data).digest()
}

// SigV4-signed GET for one object key (e.g. "uploads/<32hex>.webp").
// Returns the bytes, or null on any failure (disabled, missing, S3 error,
// timeout) so the caller can fall back to local disk. Never throws, and never
// puts credentials in a log line or an error message.
export async function getS3Object(key: string): Promise<Buffer<ArrayBuffer> | null> {
  if (!s3Enabled()) return null
  const host = new URL(ENDPOINT).host
  const path = "/" + [BUCKET, PREFIX, ...key.split("/")].map((s) => encodeURIComponent(s)).join("/")
  const now = new Date()
  const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")
  const dateStamp = amzDate.slice(0, 8)
  const payloadHash = sha256Hex("")
  const scope = dateStamp + "/" + REGION + "/s3/aws4_request"
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date"
  const canonicalRequest = ["GET", path, "", "host:" + host, "x-amz-content-sha256:" + payloadHash, "x-amz-date:" + amzDate, "", signedHeaders, payloadHash].join("\n")
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonicalRequest)].join("\n")
  const kDate = hmac("AWS4" + SECRET_KEY, dateStamp)
  const kRegion = hmac(kDate, REGION)
  const kService = hmac(kRegion, "s3")
  const kSigning = hmac(kService, "aws4_request")
  const signature = hmac(kSigning, stringToSign).toString("hex")
  const url = ENDPOINT + path
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Authorization: "AWS4-HMAC-SHA256 Credential=" + ACCESS_KEY + "/" + scope + ", SignedHeaders=" + signedHeaders + ", Signature=" + signature,
        "x-amz-content-sha256": payloadHash,
        "x-amz-date": amzDate,
      },
    })
    if (!res.ok) return null
    return Buffer.from(await res.arrayBuffer())
  } catch {
    console.warn("[s3] read failed, falling back to local disk")
    return null
  } finally {
    clearTimeout(timer)
  }
}
