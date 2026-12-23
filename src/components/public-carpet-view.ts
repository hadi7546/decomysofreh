import { aspect, createOverview, createPainter, type Tile } from "./public-carpet-art"

type Point = { x: number; y: number }

function gesture(points: Map<number, Point>) {
  const [a, b = a] = points.values()
  return { x: (a.x+b.x)/2, y: (a.y+b.y)/2, distance: Math.hypot(a.x-b.x,a.y-b.y) }
}

export function mountCarpet(canvas: HTMLCanvasElement, tooltip: HTMLDivElement, tiles: Tile[],
  demo: boolean, onSelect: (index: number) => void, dismiss: () => void) {
  const c = canvas.getContext("2d")!
  const font = getComputedStyle(canvas).fontFamily
  const events = new AbortController()
  const { signal } = events
  const reduced = matchMedia("(prefers-reduced-motion: reduce)")
  const pointers = new Map<number, Point>()
  const paint = createPainter(c, refresh)
  // Keep the whole carpet rectangle portrait (3:4), like a sofreh, on every screen.
  const cols = Math.min(tiles.length, Math.max(1, Math.round(Math.sqrt(tiles.length * aspect * 3 / 4))))
  const rows = Math.ceil(tiles.length / cols)
  const bitmap = createOverview(tiles, cols, rows)
  const view = { x: 0, y: 0, w: 0 }
  const target = { ...view }
  let width = 0, height = 0, fit = 0
  let frame = 0, lastFrame = 0, vx = 0, vy = 0
  let selected = -1, hovered = -1
  let start: Point | undefined
  let lastMove = 0, tapTimer = 0
  let previousTap: Point | undefined

  function refresh() {
    if (!signal.aborted && !document.hidden && !frame && view.w) frame = requestAnimationFrame(draw)
  }
  function bound(camera: typeof view) {
    // Leave enough travel to center even a corner tile.
    camera.x = Math.max(width / 2 - (cols - .5) * camera.w, Math.min((width - camera.w) / 2, camera.x))
    camera.y = Math.max(height / 2 - (rows - .5) * camera.w * aspect, Math.min((height - camera.w * aspect) / 2, camera.y))
  }
  function draw(now: number) {
    frame = 0
    const dt = Math.min(40, now - lastFrame || 16)
    lastFrame = now
    if (reduced.matches) vx = vy = 0
    if (!pointers.size && (vx || vy)) {
      const decay = Math.exp(-dt / 225)
      target.x += vx * 225 * (1 - decay)
      target.y += vy * 225 * (1 - decay)
      bound(target)
      vx *= decay
      vy *= decay
      if (Math.hypot(vx, vy) < .025) vx = vy = 0
    }
    const moving = !pointers.size && (vx !== 0 || vy !== 0)
    const ease = reduced.matches || pointers.size || moving ? 1 : 1 - Math.exp(-dt / 70)
    view.x += (target.x - view.x) * ease
    view.y += (target.y - view.y) * ease
    view.w += (target.w - view.w) * ease
    if (moving || Math.abs(target.x - view.x) + Math.abs(target.y - view.y) + cols * Math.abs(target.w - view.w) > .2) refresh()
    else Object.assign(view, target)

    const { x, y, w } = view
    const h = w * aspect
    c.clearRect(0, 0, width, canvas.clientHeight)
    if (w < 16) {
      c.imageSmoothingEnabled = false
      c.drawImage(bitmap, x, y, cols * w, rows * h)
      c.imageSmoothingEnabled = true
    } else {
      drawTiles(x, y, w, h)
    }
    highlight(selected, "#ffd17c")
    highlight(hovered, "#fff3cd")
  }
  function drawTiles(x: number, y: number, w: number, h: number) {
    const left = Math.max(0, Math.floor(-x / w))
    const right = Math.min(cols, Math.ceil((width - x) / w))
    const bottom = Math.min(rows, Math.ceil((canvas.clientHeight - y) / h))
    if (w >= 96) c.font = "bold " + Math.min(17, Math.floor(w * .08)) + "px " + font
    for (let r = Math.max(0, Math.floor(-y / h)); r < bottom; r++) {
      for (let col = left; col < right; col++) {
        const i = r * cols + col
        const tile = tiles[i]
        if (!tile) break
        const tx = x + col * w, ty = y + r * h
        paint(tile, tx, ty, w)
        if (w >= 96 && selected !== i) {
          const bar = Math.min(36, w * .16)
          c.fillStyle = "#22131bea"
          c.beginPath()
          c.roundRect(tx + w * .06, ty + h - bar - 10, w * .88, bar, bar / 2)
          c.fill()
          c.fillStyle = "#fff2cf"
          c.fillText(tiles[i].name, tx + w / 2, ty + h - bar / 2 - 10, w * .8)
        }
      }
    }
  }
  function highlight(i: number, color: string) {
    if (i < 0) return
    const { x, y, w } = view
    const line = Math.min(3, w / 5)
    c.strokeStyle = color
    c.lineWidth = line
    c.strokeRect(x + i % cols * w + line/2, y + Math.floor(i / cols) * w * aspect + line/2, w - line, w * aspect - line)
  }
  function hit(p: Point) {
    const col = Math.floor((p.x - view.x) / view.w)
    const row = Math.floor((p.y - view.y) / (view.w * aspect))
    const i = row * cols + col
    return col >= 0 && col < cols && tiles[i] ? i : -1
  }
  function clearHover() {
    if (hovered < 0) return
    hovered = -1
    tooltip.hidden = true
    canvas.style.cursor = ""
    refresh()
  }
  function select(i: number) {
    selected = i
    onSelect(i)
    refresh()
  }
  function cancelTap() {
    clearTimeout(tapTimer)
    previousTap = undefined
  }
  function stop() {
    cancelTap()
    clearHover()
    vx = vy = 0
    Object.assign(target, view)
  }
  function reset() {
    stop()
    select(-1)
    target.w = fit
    target.x = (width - cols * fit) / 2
    target.y = (height - rows * fit * aspect) / 2
    refresh()
  }
  function focus(i: number) {
    stop()
    select(i)
    target.w = Math.max(fit, Math.min(340, width * .72, (height - 60) / aspect))
    target.x = width / 2 - (i % cols + .5) * target.w
    target.y = height / 2 - (Math.floor(i / cols) + .5) * target.w * aspect
    refresh()
  }
  function zoomControl(factor: number) {
    if (factor < 1 && target.w * factor <= fit) return reset()
    if (factor > 1 && selected >= 0 && target.w < 96) return focus(selected)
    zoom(factor)
  }
  function zoom(factor: number, from = { x: width / 2, y: height / 2 }, to = from) {
    cancelTap()
    clearHover()
    if (!pointers.size) vx = vy = 0
    if (!target.w) return
    const next = Math.max(fit, Math.min(540, target.w * factor))
    target.x = to.x + (target.x - from.x) * next / target.w
    target.y = to.y + (target.y - from.y) * next / target.w
    target.w = next
    bound(target)
    refresh()
  }

  const observer = new ResizeObserver(() => {
    const dpr = Math.min(devicePixelRatio, matchMedia("(pointer: coarse)").matches ? 1.5 : 2)
    const oldWidth = width, oldHeight = height
    width = canvas.clientWidth
    height = Math.max(1, canvas.clientHeight - 76)
    if (!width) return
    const overview = !view.w || view.w <= fit + .1
    fit = Math.min(540, width / cols, height / rows / aspect)
    if (overview) reset()
    else {
      target.x += (width - oldWidth) / 2
      target.y += (height - oldHeight) / 2
      zoom(Math.max(1, fit / target.w))
    }
    Object.assign(view, target)
    canvas.width = Math.ceil(width * dpr)
    canvas.height = Math.ceil(canvas.clientHeight * dpr)
    c.setTransform(dpr, 0, 0, dpr, 0, 0)
    c.textAlign = "center"
    c.textBaseline = "middle"
    refresh()
  })
  observer.observe(canvas)
  document.fonts?.ready.then(refresh)

  const point = (e: MouseEvent) => ({ x: e.offsetX, y: e.offsetY })
  canvas.addEventListener("wheel", e => {
    e.preventDefault()
    dismiss()
    if (!pointers.size) zoom(Math.exp(-e.deltaY * (e.deltaMode ? .06 : .0025)), point(e))
  }, { passive: false, signal })
  canvas.addEventListener("pointerdown", e => {
    if (e.button !== 0) return
    canvas.setPointerCapture(e.pointerId)
    clearTimeout(tapTimer)
    clearHover()
    vx = vy = 0
    Object.assign(target, view)
    start = pointers.size ? undefined : point(e)
    if (!start) stop()
    lastMove = e.timeStamp
    pointers.set(e.pointerId, point(e))
  }, { signal })
  canvas.addEventListener("pointermove", e => {
    const p = point(e)
    if (!pointers.has(e.pointerId)) {
      if (pointers.size || e.pointerType !== "mouse" || vx || vy || view.w !== target.w) return
      const i = hit(p)
      if (i < 0) return clearHover()
      if (hovered !== i) {
        hovered = i
        canvas.style.cursor = view.w >= 96 ? "pointer" : "zoom-in"
        tooltip.textContent = tiles[i].name
        tooltip.hidden = false
        refresh()
      }
      tooltip.style.left = Math.max(8, Math.min(width - tooltip.offsetWidth - 8, p.x + 12)) + "px"
      tooltip.style.top = (p.y > 56 ? p.y - 48 : p.y + 16) + "px"
      return
    }
    if (start && Math.hypot(p.x - start.x, p.y - start.y) <= 6) return
    start = undefined
    const before = gesture(pointers)
    pointers.set(e.pointerId, p)
    const after = gesture(pointers)
    zoom(before.distance && after.distance ? after.distance / before.distance : 1, before, after)
    Object.assign(view, target)
    if (pointers.size === 1) {
      const dt = Math.max(8, e.timeStamp - lastMove)
      const weight = Math.min(1, dt / 30)
      vx += ((after.x - before.x) / dt - vx) * weight
      vy += ((after.y - before.y) / dt - vy) * weight
    }
    lastMove = e.timeStamp
  }, { signal })
  canvas.addEventListener("pointerleave", clearHover, { signal })
  canvas.addEventListener("lostpointercapture", e => {
    if (pointers.delete(e.pointerId)) {
      cancelTap()
      start = undefined
      vx = vy = 0
    }
  }, { signal })
  canvas.addEventListener("pointerup", e => {
    if (!pointers.delete(e.pointerId) || pointers.size) return
    if (!start || Math.hypot(e.offsetX - start.x, e.offsetY - start.y) > 6) {
      start = undefined
      cancelTap()
      if (e.timeStamp - lastMove > 80) vx = vy = 0
      refresh()
      return
    }
    start = undefined
    const p = point(e)
    const i = hit(p)
    if (previousTap && Math.hypot(previousTap.x - p.x, previousTap.y - p.y) < 28) {
      stop()
      if (view.w >= 96) reset()
      else if (i >= 0) focus(i)
      else zoom(2, p)
      return
    }
    clearTimeout(tapTimer)
    previousTap = p
    const enter = i >= 0 && !demo && (selected === i || view.w >= 96)
    select(i)
    tapTimer = window.setTimeout(() => {
      previousTap = undefined
      if (enter) location.assign("/s/" + encodeURIComponent(tiles[i].id))
    }, 280)
  }, { signal })

  canvas.addEventListener("keydown", e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return
    switch (e.key) {
      case "+": case "=": zoomControl(1.7); break
      case "-": zoomControl(1 / 1.7); break
      case "0": case "Escape": reset(); break
      case "ArrowLeft": case "ArrowRight": case "ArrowUp": case "ArrowDown": {
        const i = selected >= 0 ? selected : hit({ x: width / 2, y: height / 2 })
        const step = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" ? -cols : cols
        focus(Math.min(tiles.length - 1, Math.max(0, i + step)))
        break
      }
      case "Enter":
        if (selected >= 0 && !demo) location.assign("/s/" + encodeURIComponent(tiles[selected].id))
        break
      default: return
    }
    dismiss()
    e.preventDefault()
  }, { signal })
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      cancelTap()
      cancelAnimationFrame(frame)
      frame = vx = vy = 0
    } else refresh()
  }, { signal })

  return {
    zoom: zoomControl, reset, focus,
    close() {
      cancelTap()
      select(-1)
    },
    destroy() {
      events.abort()
      observer.disconnect()
      cancelAnimationFrame(frame)
      clearTimeout(tapTimer)
    },
  }
}
