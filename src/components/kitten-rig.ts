// Orthographic puppet. Model units are pixels in a 512 × 342 atlas cell.
// X and Y are screen axes. Depth offsets project onto Y at a shallow angle.
type Point = { x: number; y: number }
type Texture = HTMLCanvasElement
const { sin, cos, PI, hypot } = Math
const floor = 313
const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const clamp = (v: number, max = 1) => Math.max(0, Math.min(v, max))
export function ease(t: number) {
  const x = clamp(t)
  return x * x * (3 - 2 * x)
}

function between(a: Point, b: Point, t: number): Point {
  return { x: mix(a.x, b.x, t), y: mix(a.y, b.y, t) }
}

// Each joint carries its own patch of coat. Feather the borders once,
// leaving the whiskers, ear tips and toes on the original alpha channel.
function patch(source: HTMLImageElement, x: number, y: number, w: number, h: number, edge = .8, shade = 0) {
  const tile = document.createElement("canvas")
  tile.width = w
  tile.height = h
  const ctx = tile.getContext("2d")!
  ctx.drawImage(source, x - w / 2, y - h / 2, w, h, 0, 0, w, h)
  if (shade) {
    ctx.globalCompositeOperation = "source-atop"
    ctx.fillStyle = `rgba(46,27,23,${shade})`
    ctx.fillRect(0, 0, w, h)
  }
  ctx.globalCompositeOperation = "destination-in"
  ctx.scale(w / 2, h / 2)
  const mask = ctx.createRadialGradient(1, 1, edge, 1, 1, 1)
  mask.addColorStop(0, "black")
  mask.addColorStop(1, "transparent")
  ctx.fillStyle = mask
  ctx.fillRect(0, 0, 2, 2)
  return tile
}

function coat(walk: HTMLImageElement, rest: HTMLImageElement) {
  const legs = (shade: number) => ({
    thigh: patch(walk, 337, 196, 128, 148, .65, shade),
    shoulder: patch(walk, 222, 209, 94, 139, .62, shade),
    shin: patch(walk, 228, 258, 57, 78, .74, shade),
    foot: patch(walk, 226, 300, 66, 45, .87, shade),
  })
  return {
    face: patch(walk, 152, 136, 188, 165, .86),
    glance: patch(rest, 149, 135, 186, 168, .86),
    front: patch(rest, 1248, 131, 185, 163, .86),
    sleepy: patch(rest, 636, 879, 184, 164, .86),
    asleep: patch(rest, 1161, 891, 188, 170, .86),
    back: patch(walk, 292, 176, 220, 179, .81),
    chest: patch(walk, 184, 210, 140, 136, .72),
    flank: patch(walk, 329, 183, 166, 173, .76),
    near: legs(0), far: legs(.19),
    tail: [patch(walk, 411, 100, 54, 51, .62), patch(walk, 421, 76, 48, 47, .64)],
  }
}

type Paw = Point & { fore: boolean; side: number; offset: number; start: Point; swing: number; lift: number }

export type Motion = {
  x: number; y: number; size: number
  yaw: number; gaze: number; crouch: number; stroke: number
  time: number; dt: number; still: boolean
}

export function kittenRig(canvas: HTMLCanvasElement, walk: HTMLImageElement, rest: HTMLImageElement) {
  const ctx = canvas.getContext("2d")!
  const skin = coat(walk, rest)
  const feet: Paw[] = [0, .5, .8, .3].map((offset, i) => ({
    fore: i >= 2, side: i % 2 ? 1 : -1, offset, x: 0, y: 0,
    start: { x: 0, y: 0 }, swing: 0, lift: 0,
  }))
  const shade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1)
  shade.addColorStop(0, "rgba(25,10,5,.44)")
  shade.addColorStop(1, "rgba(25,10,5,0)")
  let prev: Motion | undefined
  let phase = 0, weight = 0
  let vx = 0, vy = 0, turn = 0

  function draw(tex: Texture, pos: Point, angle = 0, flip = false, scale = 1) {
    ctx.save()
    ctx.translate(pos.x, pos.y)
    ctx.rotate(angle)
    ctx.scale(flip ? -scale : scale, scale)
    ctx.drawImage(tex, -tex.width / 2, -tex.height / 2)
    ctx.restore()
  }

  function shadow(x: number, y: number, width: number, height: number, alpha: number) {
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(width, height)
    ctx.globalAlpha = alpha
    ctx.fillStyle = shade
    ctx.fillRect(-1, -1, 2, 2)
    ctx.restore()
  }

  return function render(m: Motion) {
    const { x, y, size, yaw, time, dt, crouch, stroke } = m
    const unit = size / 512
    const forward = sin(yaw), depth = cos(yaw)
    const reset = !prev || prev.size !== size || m.still || prev.still
    // Filter the landing prediction so an abrupt stop doesn't pull an
    // airborne paw backwards in a single frame.
    if (!prev || reset) {
      vx = vy = turn = 0
    } else {
      const blend = 1 - Math.exp(-dt * 22)
      vx = mix(vx, (x - prev.x) / unit / dt, blend)
      vy = mix(vy, (y - prev.y) / unit / dt, blend)
      turn = mix(turn, (yaw - prev.yaw) / dt, blend)
    }
    prev = m
    const speed = hypot(vx, vy, turn * 75)
    const rate = Math.min(2.75, 1.24 + speed / 370)
    phase = (phase + dt * rate) % 1
    weight = m.still ? 0 : mix(weight, clamp(speed / 170), 1 - Math.exp(-dt * 14))
    const bob = cos(phase * PI * 4) * weight
    const sway = sin(phase * PI * 2) * weight
    const breath = m.still ? 0 : sin(time * 3.2) * 2.2
    const shoulderY = 180 + crouch * 59 + bob * 4 - breath - stroke * 5
    const hipY = 179 + ease(crouch * 1.35) * 55 - bob * 3
    const project = (along: number, across: number, h: number): Point => ({
      x: 256 + along * forward - across * depth,
      y: h + (along * depth + across * forward) * .19,
    })
    ctx.clearRect(0, 0, 512, 342)
    shadow(256, floor, 155 + crouch * 44, 21 + depth * 14, .52 + crouch * .4)

    // Keep contact points in viewport coordinates throughout stance. Only
    // swing feet advance, aiming ahead by roughly half the next stance.
    for (const f of feet) {
      const along = f.fore ? 72 + crouch * 50 : -69 + crouch * 9
      const across = f.side * 39
      const p = project(along, across, floor)
      const home = { x: x + p.x * unit, y: y + p.y * unit }
      const error = hypot(f.x - home.x, f.y - home.y) / unit
      const t = (phase + f.offset) % 1
      if (reset) {
        Object.assign(f, home, { swing: 0, lift: 0 })
      } else {
        // The opposite paw must bear weight before this paw can lift,
        // even at the first step or during a sudden reversal.
        const supported = !feet.some(other => other.fore === f.fore && other.swing > 0)
        if (supported && ((t < dt * rate && (speed > 8 || error > 12)) || error > 94)) {
          f.start = { x: f.x, y: f.y }
          f.swing = .001
        }
        if (f.swing) {
          const u = Math.min(1, f.swing + dt * rate / .41)
          const lead = .265 / rate
          const next = Math.max(-PI / 2, Math.min(PI / 2, yaw + turn * lead))
          const reach = {
            x: x + unit * (256 + along * sin(next) - across * cos(next) + vx * lead),
            y: y + unit * (floor + (along * cos(next) + across * sin(next)) * .19 + vy * lead),
          }
          Object.assign(f, between(f.start, reach, ease(u)))
          f.swing = u < 1 ? u : 0
          f.lift = sin(PI * u) * (8 + 24 * weight) * (1 - crouch)
        }
      }
      shadow((f.x - x) / unit, (f.y - y) / unit, 42, 10, .95 - f.lift / 40)
    }

    function leg(f: Paw, near: boolean) {
      const fur = near ? skin.near : skin.far
      const root = project(f.fore ? 65 : -67, f.side * 34, f.fore ? shoulderY : hipY)
      const toe = { x: (f.x - x) / unit, y: (f.y - y) / unit - 17 - f.lift }
      const ankle = { x: toe.x - forward * (f.fore ? 7 : 20), y: toe.y - (f.fore ? 18 : 34) }
      // Two-link inverse kinematics. Elbows point back, knees forward.
      const dx = ankle.x - root.x, dy = ankle.y - root.y
      const d = Math.max(1, hypot(dx, dy))
      const bend = Math.sqrt(Math.max(0, (f.fore ? 58 : 57) ** 2 - d * d / 4)) * (f.fore ? -1 : 1)
      const joint = {
        x: (root.x + ankle.x) / 2 + forward * bend * dy / d,
        y: (root.y + ankle.y) / 2 - forward * bend * dx / d,
      }
      draw(fur.shin, between(ankle, toe, .52), Math.atan2(ankle.x - toe.x, toe.y - ankle.y))
      draw(fur.shin, between(joint, ankle, .5), Math.atan2(joint.x - ankle.x, ankle.y - joint.y), false, 1.12)
      if (d > 116) draw(fur.shin, between(joint, ankle, .26), Math.atan2(joint.x - ankle.x, ankle.y - joint.y))
      draw(fur.foot, toe, forward * f.lift * .011, forward > 0)
      draw(f.fore ? fur.shoulder : fur.thigh, between(root, joint, .43),
        Math.atan2(root.x - joint.x, joint.y - root.y), forward > 0)
    }

    // Follow-through travels down the tail with a delay at each joint.
    const tip = project(-105, 0, hipY - 5)
    const curl = ease(crouch * 1.6)
    for (let i = 0; i < 17; i++) {
      const t = i / 16
      const wag = m.still ? 0 : sin(time * 2.7 - 3 * t) * .28 + sway * .07
      const angle = 1.04 - t * 1.95 + wag
      const low = 1.65 + t * 2.9 + wag * .32
      // Curl around the haunch as the hips sink. The tail sweeps away
      // from the camera midway, keeping its tip clear of the ground.
      tip.x -= (forward * mix(sin(angle), sin(low), curl) + depth * .62) * 9.7
      tip.y -= mix(cos(angle) * (8.9 - depth), cos(low) * 7.1, curl)
      draw(skin.tail[(i >> 1) % 2], tip, -mix(angle, low, curl) * forward, false, 1.04 - .25 * t)
    }
    const nearSide = forward < 0 ? -1 : 1
    for (const f of feet) if (f.side !== nearSide) leg(f, false)
    draw(skin.flank, project(-67, 0, hipY), 0, forward > 0)
    draw(skin.back, project(-5, 0, (hipY + shoulderY) / 2 - 4), 0, forward > 0)
    draw(skin.chest, project(65, 0, shoulderY + 14))
    for (const f of feet) if (f.side === nearSide) leg(f, true)
    const chin = ease((crouch - .32) / .68)
    const face = chin > .93 ? skin.asleep : chin > .68 ? skin.sleepy :
      Math.abs(m.gaze) < .31 ? skin.front : Math.abs(m.gaze) < .76 ? skin.glance : skin.face
    const head = project(99 + chin * 12, sway * 5, shoulderY - 53 + chin * 31 - bob * 2)
    head.x += 12 * (m.gaze - forward)
    head.y -= stroke * 10
    draw(face, head, forward * (.035 * sway + .16 * chin - .14 * stroke) + breath * .012, m.gaze > 0 && face !== skin.front)
  }
}
