import { getSofreh } from "@/lib/db"

// One manifest per sofreh: installing from the owner view puts THIS sofreh
// on the home screen, so start_url opens it directly.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const sofreh = getSofreh((await params).id)
  if (!sofreh) return new Response("not found", { status: 404 })
  return Response.json(
    {
      name: "سفرهٔ " + sofreh.name,
      short_name: sofreh.name,
      description: "سفرهٔ یلدای " + sofreh.name + " رو ببین.",
      start_url: "/s/" + sofreh.id,
      scope: "/s/" + sofreh.id + "/",
      display: "standalone",
      background_color: "#0d0a08",
      theme_color: "#0d0a08",
      lang: "fa",
      dir: "rtl",
      icons: [
        { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
        { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
        { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
      ],
    },
    { headers: { "Content-Type": "application/manifest+json" } },
  )
}
