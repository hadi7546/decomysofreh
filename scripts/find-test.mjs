// Unit tests for /find link parsing (src/lib/find.ts), via jiti like
// run-security-test.mjs. Run with: node scripts/find-test.mjs
import assert from "node:assert/strict"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { createJiti } from "../node_modules/jiti/lib/jiti.mjs"

const root = dirname(fileURLToPath(new URL("../package.json", import.meta.url)))
const jiti = createJiti(join(root, "package.json"), { alias: { "@": join(root, "src") } })
const { parseSofrehId } = await jiti.import(join(root, "src/lib/find.ts"))

const ID = "b1cba9b62c00ad6a32661d6e"
let passed = 0
const check = (input, expected) => {
  assert.equal(parseSofrehId(input), expected, JSON.stringify(input))
  passed++
}

check("https://decomysofreh.ir/s/" + ID, ID) // full guest URL
check("http://decomysofreh.ir/s/" + ID, ID)
check("decomysofreh.ir/s/" + ID, ID) // no protocol
check("www.decomysofreh.ir/s/" + ID, ID)
check("https://decomysofreh.ir/s/" + ID + "/", ID) // trailing slash
check("https://decomysofreh.ir/s/" + ID + "?from=abc#top", ID) // query + hash
check("https://decomysofreh.ir/s/" + ID + "/owner", ID) // already owner, no double-append
check("https://decomysofreh.ir/s/" + ID + "/owner/", ID)
check(ID, ID) // bare id
check("  https://decomysofreh.ir/s/" + ID + "  ", ID) // pasted with spaces
check("", null)
check("سلام", null) // junk
check("hello world", null)
check("https://example.com/about", null)
check("decomysofreh.ir", null)
check("https://decomysofreh.ir/s/", null)

console.log("find-test: " + passed + "/" + passed + " passed")
