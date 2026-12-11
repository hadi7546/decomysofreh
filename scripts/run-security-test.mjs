// Runner for scripts/security-test.ts: jiti with the @/ alias.
import { createJiti } from "../node_modules/jiti/lib/jiti.mjs"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const root = dirname(fileURLToPath(new URL("../package.json", import.meta.url)))
const jiti = createJiti(join(root, "package.json"), { alias: { "@": join(root, "src") } })
await jiti.import(join(root, "scripts/security-test.ts"))
