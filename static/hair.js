import * as T from './vendor/three.module.min.js'

// Guide curves in head coordinates. The first point sits inside the existing
// hair cap. Each group tapers towards the fringe, temple or nape.
const palettes = [0x17100e, 0x191515, 0x392116, 0x301c16, 0x2e1a13, 0x191516]
const V = T.Vector3
function locks(role) {
  let seed = 1937 + role
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const jitter = () => random() - 0.5
  const positions = [],
    normals = [],
    colors = [],
    indices = [],
    weights = []
  const base = new T.Color(palettes[role])
  function tuft(path, width, count, bend = 0.12) {
    const points = path.map((p) => new V(...p))
    const steps = 9
    for (let j = 0; j < count; j++) {
      const strand = j > 1
      const offset = j === 0 ? 0 : jitter() * width * 2
      const radius = strand ? 0.005 + random() * 0.011 : width * (j ? 0.42 : 0.83)
      const curve = new T.CatmullRomCurve3(
        points.map((p, i) => {
          const t = i / (points.length - 1)
          const q = p.clone()
          q.x += offset * (1 - t * 0.42) + jitter() * 0.072 * t
          q.y += jitter() * 0.036 + (0.045 * random() - 0.035) * t
          q.z += jitter() * 0.045 + (strand ? 0.013 : 0)
          return q
        }),
      )
      const first = positions.length / 3
      const tint = base.clone().multiplyScalar(strand ? 0.75 + random() * 1.19 : 0.72 + random() * 0.42)
      const end = 0.89 + random() * 0.11
      for (let k = 0; k <= steps; k++) {
        const t = k / steps,
          center = curve.getPoint(t * end),
          tangent = curve.getTangent(t * end)
        const normal = new V(center.x * 0.9, Math.max(-0.2, center.y - 0.62), center.z + 0.12).normalize()
        const across = new V().crossVectors(tangent, normal).normalize()
        const size = radius * (0.38 + 0.62 * Math.sin(Math.PI * Math.pow(t, 0.65))) * (1 - t * t)
        for (const sign of [-1, 1]) {
          const v = center.clone().addScaledVector(across, size * sign)
          const n = normal
            .clone()
            .addScaledVector(across, sign * 0.24)
            .normalize()
          positions.push(v.x, v.y, v.z)
          normals.push(n.x, n.y, n.z)
          const value = 0.6 + 0.4 * Math.sin(Math.PI * t)
          colors.push(tint.r * value, tint.g * value, tint.b * value)
          weights.push(t * t * bend)
        }
        const a = first + 2 * k
        if (k < steps) indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
      }
    }
  }
  const top = [1.4, 1.61, 1.63, 1.37, 1.39, 1.66][role]
  const w = [0.91, 0.81, 0.86, 0.69, 0.88, 0.76][role]
  const part = [0.32, -0.32, -0.08, 0.14, -0.16, -0.26][role]
  const short = [1, 2, 5].includes(role)
  for (let i = 0; i < 19; i++) {
    const f = (i / 18) * 2 - 1,
      x = f * w,
      s = x < part ? -1 : 1,
      a = Math.abs(f)
    const h = top - 0.52 * a * a
    const z0 = [0.98, 0.8, 1.05, 0.82, 0.85, 0.86][role] - 0.34 * a * a
    const wave = 0.065 * Math.sin(i * 2.2)
    if (role === 0) {
      const k = (f + 1) * 0.5
      const side = k > 0.73 ? 1 : -1
      if (side < 0) {
        tuft(
          [
            [0.25, 1.16, 0.42],
            [0.15 - 0.27 * k, 1.27 - 0.37 * k, 0.63 + 0.38 * k],
            [-0.24 - 0.45 * k, 1.04 - 0.53 * k, 0.907 + 0.04 * k],
            [-0.55 - 0.27 * k, 0.79 - 0.68 * k, 0.87 - 0.36 * k],
            [-0.83 - 0.04 * k, 0.38 - 0.74 * k, 0.67 - 0.37 * k],
          ],
          0.069,
          8,
          0.16,
        )
      } else {
        tuft(
          [
            [0.26, 1.17, 0.23],
            [0.39, 1.21, 0.55],
            [0.62, 0.92, 0.55],
            [0.77, 0.56, 0.45],
            [0.83, 0.15, 0.41],
          ],
          0.051,
          8,
          0.16,
        )
      }
    } else if (role === 3 || role === 4) {
      const xx = Math.abs(x - part)
      const y = role === 3 ? 1.01 : 0.94
      const half = role === 3 ? 0.79 : 0.86
      tuft(
        [
          [part, 0.98, 0.44],
          [part + s * 0.22, 1.26 - 0.15 * xx, 0.57],
          [part * 0.68 + s * (0.23 + 0.26 * xx), 1.06 - 0.15 * xx, half - 0.11 * xx],
          [s * (0.44 + 0.2 * xx), 0.88 - 0.33 * xx, half - 0.19 * xx],
          [s * (0.61 + 0.14 * xx), y - 0.53 - 0.56 * xx, 0.54 - 0.16 * xx],
        ],
        0.054,
        7,
        0.15,
      )
    } else if (role === 2) {
      tuft(
        [
          [x * 0.75, h - 0.2, 0.03],
          [x - 0.06, h - 0.018, 0.4],
          [x + 0.045, h - 0.25, z0 * 0.91],
          [x - 0.065, 0.94 - a * 0.16, z0 + 0.045],
          [x + 0.055, 0.665 + wave - 0.24 * a, 0.97 - 0.46 * a * a],
        ],
        0.091,
        9,
        0.15,
      )
    } else if (short) {
      const end = role === 1 ? 1.01 : 1.09
      tuft(
        [
          [x * 0.74, h - 0.08, -0.18],
          [x * 0.9 - 0.08, h - 0.012, 0.24],
          [x * 0.98 - 0.04, h - 0.12, z0 * 0.86],
          [x, h - 0.33, z0 + 0.04],
          [x + s * 0.09, end - 0.4 * a * a + wave, z0 - 0.07],
        ],
        0.082,
        8,
        0.105,
      )
    }
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 10; i++) {
      const z = 0.48 - i * 0.115
      const x = w * (0.99 - 0.45 * z * z)
      const length = short
        ? 0.29 + 0.19 * random()
        : role === 3
          ? 0.09 - jitter() * 0.56
          : -0.12 - random() * 0.41
      tuft(
        [
          [0.19 * s, top - 0.25, z * 0.65],
          [x * s * 0.69, top - 0.31 - 0.31 * z * z, z + 0.03],
          [x * s * 0.96, 0.67, z + 0.035],
          [x * s * 0.97, 0.39, z - 0.034],
          [x * s * 0.89, length, z - 0.22],
        ],
        0.049,
        5,
        short ? 0.05 : 0.22,
      )
    }
    if (!short) {
      for (let i = 0; i < 4; i++) {
        const x = 0.59 + 0.041 * i
        tuft(
          [
            [s * x * 0.75, 0.97, 0.51],
            [s * x, 0.8, 0.61],
            [s * (x + 0.018), 0.44, 0.6],
            [s * (x - 0.027), 0.13, 0.58],
            [s * (x + 0.029), -0.16 - i * 0.086, 0.39],
          ],
          0.021,
          6,
          0.29,
        )
      }
    }
  }
  if (role === 3) {
    for (let j = 0; j < 12; j++) {
      const x = 0.234 * Math.sin(j * 2.4)
      tuft(
        [
          [0, 0.77, -0.81],
          [x, 0.55, -1.36],
          [x * 1.25, 0.14, -1.49],
          [x * 1.1, -0.96, -1.31],
          [x * 1.43, -2.07 + jitter() * 0.38, -1.26],
        ],
        0.033,
        5,
        0.26,
      )
    }
  }
  const g = new T.BufferGeometry()
  g.setIndex(indices)
  for (const [name, values] of Object.entries({ position: positions, normal: normals, color: colors }))
    g.setAttribute(name, new T.Float32BufferAttribute(values, 3))
  const m = new T.MeshStandardMaterial({ side: T.DoubleSide, vertexColors: true, roughness: 0.76 })
  const mesh = new T.Mesh(g, m)
  mesh.name = 'locks'
  flex(mesh, new V(), role, weights)
  return mesh
}

// Bind two displacement fields once per template. Each clone has independent
// morph influences. No per-frame CPU vertex updates or shared shader uniforms.
function flex(mesh, origin, role, weights) {
  const g = mesh.geometry,
    p = g.attributes.position
  const dx = new Float32Array(p.count * 3),
    dz = new Float32Array(p.count * 3)
  for (let i = 0; i < p.count; i++) {
    const h = p.getY(i) - origin.y,
      z = p.getZ(i) - origin.z
    const tail = Math.max(0, 0.13 - h)
    const length = [0.19, 0.024, 0.033, 0.35, 0.21, 0.028][role]
    const f = weights ? weights[i] : Math.min(1, tail * 0.6) * length * tail
    dx[i * 3] = f
    dz[i * 3 + 2] = f * (z < -0.35 ? 1 : 0.47)
    dz[i * 3 + 1] = f * 0.15
  }
  g.morphTargetsRelative = true
  g.morphAttributes.position = [new T.BufferAttribute(dx, 3), new T.BufferAttribute(dz, 3)]
  mesh.updateMorphTargets()
}

export function groom(scene, role) {
  const head = scene.getObjectByName('head'),
    hair = scene.getObjectByName('hair')
  flex(hair, head.getWorldPosition(new V()), role)
  head.add(locks(role))
}

export function hairMotion(nodes, role) {
  const offset = new T.Vector2(),
    speed = new T.Vector2(),
    prior = new T.Vector2(),
    turn = new T.Vector2()
  const long = [0, 3, 4].includes(role)
  let started = false
  return (dt) => {
    turn.set(
      nodes.head.rotation.y + nodes.neck01.rotation.y + nodes.spine03.rotation.y,
      nodes.head.rotation.x + nodes.neck01.rotation.x + nodes.spine03.rotation.x,
    )
    if (!started || dt > 250) {
      prior.copy(turn)
      offset.set(0, 0)
      speed.set(0, 0)
      started = true
    }
    const rate = long ? 13 : 23
    speed.x += rate * (turn.x - prior.x) * 1.35
    speed.y -= rate * (turn.y - prior.y) * 1.2
    prior.copy(turn)
    const steps = Math.max(1, Math.ceil(Math.min(dt, 250) / 10)),
      h = Math.max(0, Math.min(dt, 250)) / steps / 1000
    for (let k = 0; k < steps; k++) {
      speed.addScaledVector(offset, -rate * rate * h).multiplyScalar(Math.exp(-rate * h * 1.04))
      offset.addScaledVector(speed, h).clampScalar(-0.7, 0.7)
    }
    for (const mesh of [nodes.hair, nodes.locks]) {
      mesh.morphTargetInfluences[0] = offset.x
      mesh.morphTargetInfluences[1] = offset.y
    }
  }
}
