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
// Listing feeds admin stats; keep it snappier than object reads so a slow
// bucket never stalls the page (the caller falls back to a local scan).
const LIST_TIMEOUT_MS = 2500
const LIST_MAX_PAGES = 20

export function s3Enabled() {
  return (ENDPOINT.startsWith("http://") || ENDPOINT.startsWith("https://")) && !!BUCKET && !!ACCESS_KEY && !!SECRET_KEY
}

function sha256Hex(data: string | Buffer) {
  return createHash("sha256").update(data).digest("hex")
}

function hmac(key: Buffer | string, data: string) {
  return createHmac("sha256", key).update(data).digest()
}

// SigV4 URI encoding (encodeURIComponent leaves !'()* unescaped; SigV4 wants
// them escaped too). Slashes in query values are encoded, in paths they are not.
function uriEncode(s: string) {
  return encodeURIComponent(s).replace(/[!*'()]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase())
}

// One SigV4-signed GET. `path` is already URI-encoded; `query` pairs are
// encoded and sorted here, and the exact same string goes on the wire.
// Returns the response, { status } on an HTTP error (a 404 S3-miss is a
// normal "not mirrored yet", not a failure), or null on network failure /
// timeout / disabled. Never throws, and never puts credentials in a log
// line or an error message.
async function signedGet(path: string, query: [string, string][], timeoutMs: number): Promise<Response | { status: number } | null> {
  if (!s3Enabled()) return null
  const host = new URL(ENDPOINT).host
  const canonicalQuery = query
    .map(([k, v]) => [uriEncode(k), uriEncode(v)] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => k + "=" + v)
    .join("&")
  const now = new Date()
  const amzDate = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "")
  const dateStamp = amzDate.slice(0, 8)
  const payloadHash = sha256Hex("")
  const scope = dateStamp + "/" + REGION + "/s3/aws4_request"
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date"
  const canonicalRequest = ["GET", path, canonicalQuery, "host:" + host, "x-amz-content-sha256:" + payloadHash, "x-amz-date:" + amzDate, "", signedHeaders, payloadHash].join("\n")
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(canonicalRequest)].join("\n")
  const kDate = hmac("AWS4" + SECRET_KEY, dateStamp)
  const kRegion = hmac(kDate, REGION)
  const kService = hmac(kRegion, "s3")
  const kSigning = hmac(kService, "aws4_request")
  const signature = hmac(kSigning, stringToSign).toString("hex")
  const url = ENDPOINT + path + (canonicalQuery ? "?" + canonicalQuery : "")
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Authorization: "AWS4-HMAC-SHA256 Credential=" + ACCESS_KEY + "/" + scope + ", SignedHeaders=" + signedHeaders + ", Signature=" + signature,
        "x-amz-content-sha256": payloadHash,
        "x-amz-date": amzDate,
      },
    })
    if (!res.ok) return { status: res.status }
    return res
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

// SigV4-signed GET for one object key (e.g. "uploads/<32hex>.webp").
// Returns the bytes, or null on any failure so the caller can fall back to
// local disk.
export async function getS3Object(key: string): Promise<Buffer<ArrayBuffer> | null> {
  const path = "/" + [BUCKET, PREFIX, ...key.split("/")].map((s) => encodeURIComponent(s)).join("/")
  const res = await signedGet(path, [], TIMEOUT_MS)
  if (!res || !(res instanceof Response)) {
    if (!res && s3Enabled()) console.warn("[s3] read failed, falling back to local disk")
    return null
  }
  try {
    return Buffer.from(await res.arrayBuffer())
  } catch {
    console.warn("[s3] read failed, falling back to local disk")
    return null
  }
}

export type S3PrefixStats = { count: number; bytes: number }

const xmlUnescape = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&")

// Count + total size of the objects under one prefix (e.g. "uploads/") via
// ListObjectsV2, following continuation tokens. Folder-marker keys (trailing
// slash) are not counted. Returns null on any failure so the caller can fall
// back to a local directory scan.
export async function listS3Prefix(prefix: string): Promise<S3PrefixStats | null> {
  if (!s3Enabled()) return null
  const fullPrefix = PREFIX + "/" + prefix.replace(/^\/+/, "")
  let count = 0
  let bytes = 0
  let token: string | undefined
  for (let page = 0; page < LIST_MAX_PAGES; page++) {
    const query: [string, string][] = [
      ["list-type", "2"],
      ["max-keys", "1000"],
      ["prefix", fullPrefix],
    ]
    if (token) query.push(["continuation-token", token])
    const res = await signedGet("/" + encodeURIComponent(BUCKET), query, LIST_TIMEOUT_MS)
    if (!res || !(res instanceof Response)) return null
    let xml: string
    try {
      xml = await res.text()
    } catch {
      return null
    }
    if (!xml.includes("<ListBucketResult")) return null
    for (const m of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      const key = /<Key>([\s\S]*?)<\/Key>/.exec(m[1])?.[1]
      const size = Number(/<Size>(\d+)<\/Size>/.exec(m[1])?.[1] ?? NaN)
      if (!key || key.endsWith("/") || !Number.isFinite(size)) continue
      count++
      bytes += size
    }
    if (!/<IsTruncated>true<\/IsTruncated>/.test(xml)) return { count, bytes }
    token = xmlUnescape(/<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(xml)?.[1] ?? "")
    if (!token) return null
  }
  // More pages than the cap: treat as failure rather than report a partial sum.
  return null
}
