import { actor } from './actors.js'
import * as T from './vendor/three.module.min.js'
import { roles } from './data.js'
import { callEnvelope } from './audio.js'
const canvas = (w, h, paint) => {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  paint(c.getContext('2d'))
  const t = new T.CanvasTexture(c)
  t.colorSpace = T.SRGBColorSpace
  return t
}
const vec = (...a) => new T.Vector3(...a)
const version = new URL(import.meta.url).search
// Keep the same UVs while the full panorama is in flight.
function evening(c) {
  const sky = c.createLinearGradient(0, 0, 0, 128)
  sky.addColorStop(0, '#071322')
  sky.addColorStop(0.58, '#375780')
  sky.addColorStop(1, '#ed935a')
  c.fillStyle = sky
  c.fillRect(0, 0, 256, 128)
  for (let x = 0; x < 256; x++) {
    c.fillStyle = '#132232'
    c.fillRect(x, 79 + 8 * Math.sin(x * 0.054) + 3 * Math.sin(x * 0.13), 1, 128)
    c.fillStyle = '#10191d'
    c.fillRect(x, 89 + 5 * Math.sin(x * 0.08), 1, 128)
  }
  c.fillStyle = '#301b14'
  for (let x = 0; x < 256; x += 64) c.fillRect(x, 0, 6, 128)
  c.fillRect(0, 96, 256, 6)
  c.shadowColor = '#ff922e'
  c.shadowBlur = 7
  c.fillStyle = '#ffdf98'
  for (let x = 3; x < 256; x += 8) c.fillRect(x, 38 + 9 * Math.abs(Math.sin((x * Math.PI) / 64)), 2, 3)
}
// Tall deck windows and warm bulbs reflected on curved glass, including low-power devices.
function glassSurface(color, opacity) {
  const m = new T.MeshPhysicalMaterial({
    color,
    roughness: 0.12,
    transparent: true,
    opacity,
    clearcoat: 0.75,
    clearcoatRoughness: 0.09,
    side: T.DoubleSide,
  })
  m.forceSinglePass = true
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `
      vec3 ray = reflect(-normalize(vViewPosition),normal);
      float side = 1.-abs(dot(normal,normalize(vViewPosition)));
      float strip = 1.-smoothstep(.015,.105,abs(ray.x+.82));
      float softBox = 1.-smoothstep(.04,.25,abs(ray.x-.94));
      float level = 1.-smoothstep(.12,.95,abs(ray.y-.23));
      vec3 lamps = vec3(1.,.78,.48)*strip + vec3(.38,.65,.95)*softBox;
      outgoingLight += level * lamps * .43 + vec3(.34,.39,.43)*pow(max(0.,side),3.);
      diffuseColor.a = min(1., diffuseColor.a+side*.45+strip*level*.21);
      #include <opaque_fragment>
    `,
    )
  }
  return m
}
function spoken(s, p, id, now) {
  const reply = s.g.answers?.[p.id]
  if (p.id === id || p.left || s.phase === 'end' || !reply || typeof reply.text !== 'string') return null
  const age = now - reply.at
  return age >= 0 && age < (s.game === 0 ? Math.min(410, reply.beat * 0.76) : 1550) ? reply : null
}

export function makeScene(root) {
  const scene = new T.Scene(),
    cam = new T.PerspectiveCamera(38, 1, 0.1, 60)
  let render
  try {
    render = new T.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'high-performance' })
  } catch {
    return fallback(root)
  }
  const retries = new Map()
  const loader = new T.ImageLoader()
  function texture(path, color = true, ready) {
    const map =
      path === 'art/deck.webp'
        ? canvas(256, 128, evening)
        : canvas(1, 1, (c) => {
            c.fillStyle = path.includes('nor_gl') ? '#8080ff' : color ? '#a47051' : '#ccc'
            c.fillRect(0, 0, 1, 1)
          })
    if (!color) map.colorSpace = T.NoColorSpace
    map.anisotropy = 4
    const url = '/static/' + path + (path === 'art/deck.webp' || ready ? '' : version)
    let attempts = 0
    const load = () =>
      loader.load(
        url,
        (image) => {
          // Release immutable GPU storage before replacing a smaller placeholder.
          map.dispose()
          map.image = image
          map.needsUpdate = true
          ready?.()
        },
        undefined,
        () => {
          if (++attempts <= 2) retries.set(load, performance.now() + 1500 * attempts)
        },
      )
    load()
    return map
  }
  const gl = render.getContext(),
    info = gl.getExtension('WEBGL_debug_renderer_info')
  const soft = info && /SwiftShader|llvmpipe/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))
  render.setPixelRatio(soft ? (innerWidth < 760 ? 1.15 : 0.84) : Math.min(devicePixelRatio, 2))
  render.outputColorSpace = T.SRGBColorSpace
  root.append(render.domElement)
  const base = new T.Group()
  scene.add(base)
  const add = (parent, o, x = 0, y = 0, z = 0) => {
    parent.add(o)
    o.position.set(x, y, z)
    return o
  }
  const group = (p, ...xyz) => add(p, new T.Group(), ...xyz)
  const materials = new Map(),
    geo = new Map()
  function material(c, opt = {}) {
    if (c?.isMaterial) return c
    const key = JSON.stringify([c, opt])
    if (!materials.has(key))
      materials.set(key, new T.MeshStandardMaterial({ color: c, roughness: 0.48, ...opt }))
    return materials.get(key)
  }
  function geometry(k, create) {
    if (!geo.has(k)) geo.set(k, create())
    return geo.get(k)
  }
  function mesh(p, g, c, ...pos) {
    return add(p, new T.Mesh(g, material(c)), ...pos)
  }
  function round(p, c, x, y, z, a, b = a, d = a) {
    const o = mesh(
      p,
      geometry('sphere', () => new T.SphereGeometry(1, 16, 12)),
      c,
      x,
      y,
      z,
    )
    o.scale.set(a, b, d)
    return o
  }
  function cyl(p, c, x, y, z, r, h, bot = r) {
    return mesh(
      p,
      geometry([r, h, bot].join('/'), () => new T.CylinderGeometry(r, bot, h, 40)),
      c,
      x,
      y,
      z,
    )
  }
  const gold = material('#ffd775', { metalness: 0.46, roughness: 0.23 })
  const shine = glassSurface('#d9f3ff', 0.21)
  render.toneMapping = T.ACESFilmicToneMapping
  render.toneMappingExposure = 1.08
  render.shadowMap.enabled = !soft
  render.shadowMap.type = T.PCFSoftShadowMap
  scene.add(new T.HemisphereLight(0xfff3e8, 0x90614c, soft ? 0.89 : 0.62))
  const keyLight = add(scene, new T.DirectionalLight(0xffe3cb, 2.18), 5.5, 5.2, 3.3)
  keyLight.castShadow = true
  keyLight.shadow.mapSize.setScalar(soft ? 512 : 1024)
  Object.assign(keyLight.shadow.camera, { left: -6, right: 6, bottom: -6, top: 6, near: 0.1, far: 21 })
  keyLight.shadow.camera.updateProjectionMatrix()
  keyLight.shadow.normalBias = 0.022
  keyLight.shadow.bias = -0.00055
  add(scene, new T.DirectionalLight(0xa4caff, 2.24), -2, 2.5, -6)
  add(scene, new T.PointLight(0xffac62, 15), -2, 3.5, 0)
  const bounce = add(scene, new T.PointLight(0xffce98, 1.25, 5), 0, 0.86, -1.22)
  const spot = add(scene, new T.PointLight(0xffdaa6, 0, 4), 0, 3, 0)
  // Reflections of the deck lights and cool sky, without external HDR downloads.
  const env = canvas(512, 256, (c) => {
    const sky = c.createLinearGradient(0, 0, 0, 256)
    for (const [v, col] of [
      [0, '#345784'],
      [0.46, '#8298aa'],
      [0.55, '#5b3425'],
      [1, '#1b1010'],
    ])
      sky.addColorStop(v, col)
    c.fillStyle = sky
    c.fillRect(0, 0, 512, 256)
    c.fillStyle = '#fff3cc'
    for (let i = 0; i < 13; i++) c.fillRect(8 + i * 40, 45 + Math.sin(i) * 12, 8, 19)
    c.fillStyle = '#ffdfac'
    c.fillRect(155, 72, 17, 67)
    c.fillRect(356, 56, 28, 64)
  })
  env.mapping = T.EquirectangularReflectionMapping
  if (!soft) scene.environment = env
  scene.environmentIntensity = 0.58
  const shade = new T.MeshBasicMaterial({
    transparent: true,
    depthWrite: false,
    map: canvas(128, 128, (c) => {
      const gradient = c.createRadialGradient(64, 64, 0, 64, 64, 64)
      gradient.addColorStop(0, '#160904e0')
      gradient.addColorStop(0.54, '#1609049e')
      gradient.addColorStop(1, '#16090400')
      c.fillStyle = gradient
      c.fillRect(0, 0, 128, 128)
    }),
  })
  function floorShadow(parent, r, z) {
    const patch = mesh(
      parent,
      geometry('floorShadow', () => new T.PlaneGeometry(2, 2)),
      shade,
      0,
      -2.43,
      z,
    )
    patch.rotation.x = -Math.PI / 2
    patch.scale.setScalar(r)
  }
  // The veranda, floor and chairs share world coordinates and a single camera.
  const veranda = texture('art/deck.webp')
  veranda.wrapS = T.MirroredRepeatWrapping
  veranda.wrapT = T.MirroredRepeatWrapping
  veranda.repeat.set(-2.36, 1.35)
  veranda.offset.set(1.68, 0.29)
  mesh(
    scene,
    new T.CylinderGeometry(10.9, 10.9, 15, 112, 1, true),
    new T.MeshBasicMaterial({ map: veranda, side: T.BackSide }),
    0,
    5.05,
    2.9,
  )
  const boards = texture('art/wood-diff.jpg')
  boards.wrapS = boards.wrapT = T.RepeatWrapping
  boards.repeat.set(6, 10)
  const floor = mesh(
    scene,
    new T.PlaneGeometry(34, 34),
    new T.MeshStandardMaterial({ map: boards, color: 0x97674c, roughness: 0.68 }),
    0,
    -2.45,
    0,
  )
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  scene.background = new T.Color(0x211508)
  floorShadow(base, 4.2, 0)
  function contact(parent, x, z, rx, rz) {
    const patch = mesh(
      parent,
      geometry('contact', () => new T.PlaneGeometry(2, 2)),
      shade,
      x,
      0.009,
      z,
    )
    patch.rotation.x = -Math.PI / 2
    patch.scale.set(rx, rz, 1)
    return patch
  }
  const surface = texture('art/wood-diff.jpg')
  const grain = texture('art/wood-nor_gl.jpg', false)
  const roughness = texture('art/wood-rough.jpg', false)
  cyl(base, '#412012', 0, -0.18, 0, 3.55, 0.31)
  cyl(base, gold, 0, -0.086, 0, 3.56, 0.032)
  // Turned timber pedestal and brass foot rail, down to the chair contact plane.
  const timber = new T.MeshStandardMaterial({ map: surface, color: 0xd4ad8c, roughness: 0.58 })
  const profile = [
    [0, -2.42],
    [1.55, -2.42],
    [1.63, -2.36],
    [1.56, -2.24],
    [1.32, -2.21],
    [1.18, -2.12],
    [0.92, -2.08],
    [0.61, -1.92],
    [0.5, -1.76],
    [0.5, -1.04],
    [0.66, -0.86],
    [1.1, -0.67],
    [2.78, -0.56],
    [2.85, -0.32],
  ]
  mesh(
    base,
    new T.LatheGeometry(
      profile.map(([r, y]) => new T.Vector2(r, y)),
      64,
    ),
    timber,
  )
  cyl(base, gold, 0, -2.28, 0, 1.608, 0.032)
  cyl(base, gold, 0, -1.87, 0, 0.587, 0.052)
  const top = cyl(
    base,
    new T.MeshStandardMaterial({
      color: 0xffe0c6,
      map: surface,
      normalMap: grain,
      normalScale: new T.Vector2(0.5, 0.5),
      roughnessMap: roughness,
      roughness: 1.05,
      emissiveMap: surface,
      emissive: 0x776657,
    }),
    0,
    -0.03,
    0,
    3.55,
    0.06,
  )
  top.receiveShadow = true
  top.rotation.y = 1.31
  // Shape, foil and paper are shared by the three standing bottles and spinner.
  const drinks = [
    {
      name: '맥주',
      type: 'AMBER LAGER',
      ink: '#f8cc70',
      paper: '#35241b',
      glass: '#79350b',
      cap: '#e6aa40',
      opacity: 0.94,
      r: 0.21,
      h: 1.47,
      body: 0.79,
      neck: 0.081,
    },
    {
      name: '소주',
      type: 'S A N D E U L',
      ink: '#077149',
      paper: '#f1f7e6',
      glass: '#00733d',
      cap: '#41ae69',
      opacity: 0.88,
      r: 0.19,
      h: 1.27,
      body: 0.72,
      neck: 0.087,
    },
    {
      name: '보드카',
      type: 'FROST  /  VODKA',
      ink: '#d9f5ff',
      paper: '#173555',
      glass: '#acdafa',
      cap: '#9ab9d9',
      opacity: 0.52,
      r: 0.18,
      h: 1.63,
      body: 1.08,
      neck: 0.073,
    },
  ]
  const spinner = group(base, 0, 0.225, 1.62)
  const bottles = drinks.map(({ name, type, ink, paper, glass, cap, opacity, r, h, body, neck }, i) => {
    const label = canvas(384, 320, (c) => {
      c.fillStyle = paper
      c.fillRect(0, 0, 384, 320)
      c.strokeStyle = c.fillStyle = ink
      c.lineWidth = 5
      c.strokeRect(10, 10, 364, 300)
      c.textAlign = 'center'
      c.font = 'bold 35px serif'
      c.fillText(['✦', '山', '❄'][i], 192, 74)
      c.font = 'bold 90px sans-serif'
      c.fillText(name, 192, 179)
      c.font = 'bold 24px serif'
      c.fillText(type, 192, 234)
      c.fillRect(134, 268, 116, 3)
    })
    const shape = [
      [0, 0],
      [r * 0.91, 0.008],
      [r, 0.05],
      [r, body],
      [r * 0.94, body + 0.075],
      [neck + 0.015, body + (i === 0 ? 0.27 : 0.16)],
      [neck, h - 0.08],
      [neck + 0.017, h - 0.06],
      [neck + 0.017, h],
    ]
    const prototype = new T.Group()
    const shell = mesh(
      prototype,
      new T.LatheGeometry(
        shape.map((v) => new T.Vector2(...v)),
        48,
      ),
      glassSurface(glass, opacity),
    )
    shell.castShadow = true
    cyl(
      prototype,
      material(cap, { metalness: 0.4, roughness: 0.25 }),
      0,
      h,
      0,
      neck + 0.024,
      i === 0 ? 0.06 : 0.14,
    )
    cyl(prototype, gold, 0, h - 0.065, 0, neck + 0.025, 0.01)
    cyl(prototype, material(ink, { metalness: 0.3 }), 0, h - 0.165, 0, neck + 0.014, 0.07)
    const height = [0.48, 0.43, 0.61][i]
    mesh(
      prototype,
      new T.CylinderGeometry(r + 0.003, r + 0.003, height, 40, 1, true, -1.65, 3.3),
      new T.MeshStandardMaterial({ map: label, roughness: 0.54 }),
      0,
      body * 0.56,
      0,
    )
    round(prototype, shine, -r * 0.62, body * 0.53, r * 0.78, 0.009, body * 0.46, 0.008)
    if (i === 2) cyl(prototype, shine, 0, 0.05, 0, r, 0.066)
    const table = group(base)
    for (const [x, z, yaw] of [
      [-2.12, 0.08, 0.3],
      [-2.36, 0.61, -0.3],
      [2.14, 0.36, -0.15],
    ]) {
      const copy = add(table, prototype.clone(), x, 0, z)
      copy.rotation.y = yaw
      contact(table, x, z, 0.37, 0.36)
      contact(table, x - 0.22, z - 0.15, 0.55, 0.31)
    }
    const pointer = group(spinner)
    add(pointer, prototype, -h / 2, r - 0.207, 0)
    prototype.rotation.z = -Math.PI / 2
    contact(pointer, 0, 0, h * 0.79, r * 1.85).position.y = -0.21
    return { table, pointer, name }
  })
  let spin = 0,
    dest = 0,
    lastFocus = null
  const path = new T.QuadraticBezierCurve3(vec(), vec(), vec())
  const ray = new T.Line(
    new T.BufferGeometry().setFromPoints(Array.from({ length: 25 }, () => vec())),
    new T.LineBasicMaterial({ color: 0xffdf73 }),
  )
  scene.add(ray)
  ray.frustumCulled = false
  const bead = round(scene, new T.MeshBasicMaterial({ color: '#fff7b0' }), 0, 0, 0, 0.085)
  const up = vec(0, 1, 0)
  let pan = 0
  let fromSeat = null

  function shot(p, x, z) {
    const g = group(p, x, 0.02, z)
    mesh(
      g,
      geometry(
        'tumbler',
        () =>
          new T.LatheGeometry(
            [
              [0, 0.004],
              [0.095, 0.004],
              [0.106, 0.02],
              [0.148, 0.314],
              [0.146, 0.32],
              [0.136, 0.32],
              [0.099, 0.069],
              [0, 0.064],
            ].map(([r, y]) => new T.Vector2(r, y)),
            32,
          ),
      ),
      shine,
    )
    cyl(g, shine, 0, 0.052, 0, 0.11, 0.075)
    cyl(
      g,
      material('#cef4ff', { roughness: 0.1, transparent: true, opacity: 0.58 }),
      0,
      0.194,
      0,
      0.124,
      0.009,
    )
    cyl(g, material('#d9fffd', { transparent: true, opacity: 0.49 }), 0, 0.12, 0, 0.121, 0.081)
    const rim = mesh(
      g,
      geometry('rim', () => new T.TorusGeometry(0.146, 0.009, 8, 32)),
      material('#fff5e2', { roughness: 0.16, transparent: true, opacity: 0.78 }),
      0,
      0.322,
      0,
    )
    rim.rotation.x = Math.PI / 2
    return g
  }
  const plates = []
  const meal = texture('art/food.webp', true, () => {
    for (const top of plates) {
      top.material.map.needsUpdate = true
      top.visible = true
    }
  })
  function dish(x, z, r, food) {
    const p = group(base, x, 0, z)
    contact(p, -0.045, -0.02, r * 1.38, r * 1.28)
    mesh(
      p,
      geometry('glaze' + r, () => new T.TorusGeometry(r * 0.95, 0.028, 8, 56)),
      food ? '#f8ecd9' : '#433933',
      0,
      0.139,
      0,
    ).rotation.x = Math.PI / 2
    cyl(p, food ? '#ded1bb' : '#2c211d', 0, 0.083, 0, r * 0.96, 0.115, r * 0.79)
    const map = meal.clone()
    map.offset.x = food ? 0 : 0.5
    map.repeat.x = 0.5
    const dome = new T.PlaneGeometry(2 * r, 2 * r, 28, 28),
      pos = dome.attributes.position
    for (let i = 0; i < pos.count; i++)
      pos.setZ(i, 0.23 * Math.max(0, 1 - (pos.getX(i) ** 2 + pos.getY(i) ** 2) / (r * r)))
    dome.computeVertexNormals()
    const foodTop = mesh(
      p,
      dome,
      new T.MeshStandardMaterial({
        map,
        alphaTest: 0.4,
        bumpMap: map,
        bumpScale: 0.032,
        roughness: 0.46,
        emissiveMap: map,
        emissive: 0x777777,
      }),
      0,
      0.14,
      0,
    )
    plates.push(foodTop)
    foodTop.visible = false
    foodTop.receiveShadow = true
    foodTop.rotation.x = -Math.PI / 2
  }
  dish(-1.19, 0.04, 0.68, true)
  dish(1.16, -0.14, 0.66, false)
  const porcelain = material('#e8ebdc', { roughness: 0.2 })
  const steel = material('#cdd6e0', { metalness: 0.65, roughness: 0.23 })
  // Shared side dishes leave the spinning bottle's sweep clear.
  function bowl(x, z, fill) {
    const b = group(base, x, 0, z)
    contact(b, -0.025, 0, 0.48, 0.44)
    mesh(
      b,
      geometry(
        'bowl',
        () =>
          new T.LatheGeometry(
            [
              [0, 0],
              [0.205, 0],
              [0.215, 0.034],
              [0.311, 0.112],
              [0.343, 0.201],
              [0.329, 0.206],
              [0.297, 0.149],
              [0.27, 0.122],
              [0, 0.102],
            ].map(([r, y]) => new T.Vector2(r, y)),
            32,
          ),
      ),
      porcelain,
    )
    cyl(b, material(fill, { roughness: 0.19 }), 0, 0.142, 0, 0.295, 0.036, 0.266)
    return b
  }
  const sauce = bowl(1.28, 1.15, '#501c0a')
  const scallion = geometry('scallion', () => new T.TorusGeometry(0.035, 0.012, 5, 12))
  for (let i = 0; i < 7; i++) {
    const garnish = mesh(
      sauce,
      scallion,
      i % 2 ? '#669729' : '#c2cf6c',
      0.135 * Math.cos(i * 2.4),
      0.165 + i * 0.001,
      0.16 * Math.sin(i * 1.2),
    )
    garnish.rotation.x = 1.37 + 0.25 * Math.sin(i)
  }
  const cubes = bowl(-1.36, 1.38, '#cdb378')
  const radish = geometry('radish', () => new T.BoxGeometry(0.124, 0.125, 0.137))
  for (let i = 0; i < 8; i++) {
    const piece = mesh(
      cubes,
      radish,
      i % 2 ? '#ffedb7' : '#f4edcf',
      i === 7 ? 0 : 0.18 * Math.cos(i * 0.9),
      0.2 + 0.018 * Math.sin(i * 4),
      i === 7 ? 0 : 0.18 * Math.sin(i * 0.9),
    )
    piece.rotation.set(Math.sin(i) * 0.18, i * 0.49, 0.16 * Math.cos(i))
  }
  const place = group(base, 1.79, 0, 1.69)
  place.rotation.y = -0.63
  contact(place, 0, 0.02, 0.44, 0.91)
  const napkin = mesh(place, new T.BoxGeometry(0.48, 0.022, 1.15), '#e1cfb3', 0, 0.023, 0)
  napkin.receiveShadow = true
  for (const x of [-0.148, -0.083])
    cyl(place, steel, x, 0.054, 0, 0.019, 1.38, 0.011).rotation.x = Math.PI / 2
  cyl(place, steel, 0.092, 0.059, 0.088, 0.023, 1.19, 0.016).rotation.x = Math.PI / 2
  round(place, steel, 0.092, 0.057, -0.592, 0.117, 0.026, 0.175)
  // A pair of empty glasses and a coaster at the near edge.
  for (const [x, z] of [
    [-1.94, 1.64],
    [-1.66, 1.93],
  ]) {
    contact(base, x, z, 0.31, 0.26)
    cyl(base, '#b58959', x, 0.015, z, 0.196, 0.025)
    shot(base, x, z)
  }
  const sparks = Array.from({ length: 18 }, (_, i) =>
    round(scene, new T.MeshBasicMaterial({ color: i % 2 ? 0xffcd54 : 0xffffff }), 0, 0, 0, 0.025),
  )
  const orb = group(scene)
  for (let i = 0; i < 30; i++) {
    round(
      orb,
      new T.MeshBasicMaterial({ color: 0xffdb85, transparent: true, opacity: 0.65 }),
      Math.random() * 13 - 6.5,
      Math.random() * 6 - 2,
      Math.random() * 5 - 4,
      0.007 + Math.random() * 0.014,
    )
  }
  function hand(p, c) {
    const h = group(p)
    const cuff = round(h, c, 0.238, 0, 0, 0.126, 0.073, 0.147)
    cuff.castShadow = true
    round(h, c, 0, 0, 0, 0.245, 0.065, 0.18)
    for (let i = 0; i < 4; i++) round(h, c, -0.25, 0, (i - 1.5) * 0.08, 0.165 - i * 0.009, 0.047, 0.042)
    round(h, c, 0.015, 0.01, 0.174, 0.145, 0.05, 0.06).rotation.y = 0.45
    return h
  }
  const hands = Array.from({ length: 12 }, () => hand(base, '#f7c19b'))
  new T.BufferGeometryLoader().load('/static/models/hand.json' + version, (shape) => {
    shape.computeVertexNormals()
    const skin = new T.MeshStandardMaterial({ map: texture('models/young_asian_male.webp'), roughness: 0.59 })
    for (const h of hands) {
      h.clear()
      const cuff = cyl(h, '#946655', 0.423, 0, 0, 0.134, 0.169, 0.14)
      cuff.rotation.z = Math.PI / 2
      cuff.scale.x = 0.65
      cuff.castShadow = true
      mesh(h, shape, skin).castShadow = true
    }
  })
  const arrow = group(scene)
  const glow = new T.MeshBasicMaterial({ color: 0xffdf57 })
  cyl(arrow, glow, 0, 0, 0, 0.17, 0.24, 0)
  cyl(arrow, glow, 0, 0.17, 0, 0.068, 0.15)
  const ring = mesh(
    scene,
    geometry('target', () => new T.TorusGeometry(0.64, 0.025, 8, 50)),
    glow,
  )
  ring.rotation.x = Math.PI / 2

  const seats = [],
    aim = vec(0, 0.63, 0),
    anchor = vec()
  for (let i = 0; i < 6; i++) {
    const body = group(scene)
    const tab = document.createElement('span')
    tab.className = 'seat'
    const bubble = document.createElement('span')
    bubble.className = 'speech'
    bubble.hidden = true
    root.append(tab, bubble)
    round(body, '#51291b', 0, -0.94, 0, 0.79, 0.15, 0.73)
    round(body, '#51291b', 0, -0.32, -0.53, 0.8, 0.87, 0.14)
    for (const x of [-0.47, 0.47])
      for (const z of [-0.39, 0.39]) {
        cyl(body, '#35180d', x, -1.67, z, 0.075, 1.52, 0.055)
      }
    floorShadow(body, 1.45, 0.26)
    const cup = shot(body, 0, 0)
    cup.scale.setScalar(0.88)
    const shadow = contact(body, 0, 0, 0.29, 0.26)
    const palm = contact(body, 0, 0, 0.26, 0.33)
    palm.material = shade.clone()
    seats.push({ body, tab, cup, shadow, palm, bubble })
  }
  let width,
    height,
    since = 0,
    roster = '',
    last = 0,
    local,
    ev,
    hit = 0,
    seatReady = false,
    pendingFrame = null,
    renderedAt = 0
  function frame(s, id, t, dt, shake, wide, speech = 0, response = false, now = s.now) {
    for (const [load, at] of retries) {
      if (t < at) continue
      retries.delete(load)
      load()
    }
    // The opaque loading screen only needs one complete warm-up frame.
    if (s.g.loading && seatReady) return true
    // Do not queue expensive software frames behind a busy GPU. Input and the
    // host clock continue on every animation tick while rendering catches up.
    if (pendingFrame) {
      if (gl.clientWaitSync(pendingFrame, 0, 0) === gl.TIMEOUT_EXPIRED) return
      gl.deleteSync(pendingFrame)
      pendingFrame = null
    }
    if (soft && t - renderedAt < 80 && s.event.num === last) return
    if (soft && renderedAt) dt = Math.max(dt, t - renderedAt)
    renderedAt = t
    const w = root.clientWidth,
      h = root.clientHeight
    if (w < 1 || h < 1) return
    if (w !== width || h !== height) {
      width = w
      height = h
      const extraTop = root.offsetTop,
        extraRight = root.parentElement.clientWidth - w
      render.setSize(
        w + extraRight,
        h + extraTop + Math.min(65, root.parentElement.clientHeight - h - extraTop),
      )
      Object.assign(render.domElement.style, { position: 'absolute', top: -extraTop + 'px', left: '0' })
      cam.aspect = w / h
      cam.updateProjectionMatrix()
    }
    const key = s.players.map((p) => p.id + p.role).join()
    if (key !== roster) {
      lastFocus = fromSeat = null
      spin = dest = 0
      roster = key
      pan = 0
      since = t
      for (const seat of seats) seat.motion = {}
      local = s.players.findIndex((p) => p.id === id)
    }
    const newEvent = s.event.num !== last
    if (newEvent) {
      last = s.event.num
      hit = t
      ev = s.event
      if (ev.type === 'point') fromSeat = ev.by ? s.players.findIndex((p) => p.id === ev.by) : lastFocus
      if (ev.type === 'intro') dest += Math.PI * 4
    }
    const n = s.players.length,
      age = t - hit
    const pointing = ev?.type === 'point' && (s.phase === 'play' || s.phase === 'pause') && !s.g.chant
    const focus = s.players.findIndex((p) => p.id === (pointing ? ev.id : s.focus))
    const mine = pointing && ev.id === id
    glow.color.setHex(mine ? 0x5dffed : 0xffdf57)
    ray.material.color.copy(glow.color)
    bead.material.color.copy(glow.color)
    arrow.scale.setScalar(pointing ? 1.32 + 0.15 * Math.sin(age * 0.015) : 1)
    const close =
      wide &&
      focus !== local &&
      ev?.type === 'shot' &&
      s.phase === 'result' &&
      !(ev.losers?.length > 1) &&
      age >= 405 &&
      age < 1470 &&
      focus >= 0 &&
      !!seats[focus].person
    root.classList.toggle('closeup', close)
    const intro = Math.max(0, 1 - (t - since) / 1400)
    const level = bottles[s.level] ? s.level : 1
    if (root.dataset.drink !== bottles[level].name) {
      root.dataset.drink = bottles[level].name
      bottles.forEach(({ table, pointer }, i) => (table.visible = pointer.visible = i === level))
    }
    const clearTable = s.game === 4 && s.phase !== 'choose' && s.phase !== 'end'
    // Standing bottles stay in their own places. Park the turn indicator
    // off the tabletop while hands are crossing its sweep.
    spinner.visible = !clearTable
    const lit = focus >= 0 && !wide && s.phase !== 'choose'
    spot.intensity += ((lit ? 3.4 : 0) - spot.intensity) * (1 - Math.exp(-dt * 0.009))
    bounce.intensity = 1.18 + 0.07 * Math.sin(t * 0.002) + 0.05 * Math.cos(t * 0.0034)
    const singer = s.players.findIndex((p) => p.id === (s.g.speaker ?? s.proposer))
    let reachOver = 0
    const watching = s.g.chant && !response ? singer : focus
    const arc = [0, 0, 0, 0.67, 0.96, 1.18, 1.34][n]
    const seatAngle = (i) =>
      i === local ? Math.PI : n <= 2 ? 0 : ((2 * (((i - local + n) % n) - 1)) / (n - 2) - 1) * arc
    seats.forEach((seat, i) => {
      const { body, tab, cup, shadow, palm } = seat
      const p = s.players[i]
      body.visible = !!p && (!close || i === focus)
      tab.hidden = !p || close || (i === local && !wide)
      if (!p) return
      const a = seatAngle(i)
      const heading = i === local ? Math.PI : a * 0.68
      const x = -Math.sin(a),
        z = -Math.cos(a),
        r = 4.02
      body.position.set(x * r, 0, z * r)
      const active = focus === i,
        role = p.role,
        out = p.ko || p.left,
        struck = ev?.id === p.id
      const g = s.g
      const answer = g.answers?.[p.id]
      const elapsed = answer ? now - answer.at : -1
      const berry = s.game === 0 && elapsed >= 0 && answer.beat > 0 ? elapsed / answer.beat : -1
      const gesture = s.game === 7 && elapsed >= 0 && elapsed < 760 ? answer.gesture : null
      const destination =
        gesture?.kind === 'send'
          ? s.players.findIndex((q) => q.id === gesture.to)
          : pointing && fromSeat === i
            ? focus
            : -1
      const direction = destination < 0 ? 0 : seatAngle(destination)
      const bearing = Math.atan2(-Math.sin(direction) - x, -Math.cos(direction) - z) - heading
      const aimAngle = destination < 0 ? 0 : Math.atan2(Math.sin(bearing), Math.cos(bearing))
      const tower = s.game === 4 && Array.isArray(g.placed) && !out
      const release = s.phase === 'result' ? 1 - T.MathUtils.smoothstep(now - s.start, 220, 455) : 1
      const first = tower ? g.stack.indexOf(p.id) : -1
      const entered = first < 0 ? 0 : Math.min(...g.placed.filter((_, k) => g.stack[k] === p.id))
      const leaning = first < 0 ? 0 : T.MathUtils.smoothstep(now - entered, 0, 370) * release
      if (i === local) reachOver = leaning
      const toward = i === local ? Math.PI : a
      body.rotation.y = T.MathUtils.lerp(heading, toward, leaning)
      const palms = [null, null]
      if (first >= 0) {
        const u = g.count ? T.MathUtils.smoothstep(now - g.movedAt, 0, 215) : 1
        for (let k = 0; k < g.stack.length; k++) {
          if (g.stack[k] !== p.id) continue
          const side = g.sides[k] === '왼손' ? 0 : 1
          const travel = T.MathUtils.smoothstep(now - g.placed[k], 0, 430)
          const moved = g.count > 0 && k === g.stack.length - 1
          const level = g.count === 0 ? k : moved ? k * u : k + 1 - u
          const lift = moved ? Math.sin(u * Math.PI) : 0
          palms[side] = {
            weight: travel * release,
            y: 0.147 + level * 0.135 + 0.48 * Math.sin(travel * Math.PI) + 0.26 * lift,
            z: r - 0.36 - 0.74 * lift,
            x: (side === 0 ? 1 : -1) * (0.095 + lift * 0.26),
          }
        }
      }
      if (seat.role !== role) {
        seat.person?.dispose()
        seat.role = role
        seat.person = null
        delete tab.dataset.model
        tab.classList.add('waiting')
        seat.retryAt = 0
        seat.failures = 0
      }
      if (t >= seat.retryAt) {
        seat.retryAt = Infinity
        const request = (seat.request = actor(role, body))
        request
          .then((person) => {
            if (seat.request !== request) return person.dispose()
            body.add(person.model)
            seat.person = person
            tab.classList.remove('waiting')
            tab.dataset.model = role
          })
          .catch(() => {
            if (seat.request !== request) return
            if (++seat.failures >= 2) tab.dataset.model = 'failed'
            seat.retryAt = performance.now() + Math.min(60000, 1500 * 2 ** (seat.failures - 1))
          })
      }
      const delay = (i * 73 + role * 41) % 236
      // Each seat finishes its gesture even if a different player acts mid-motion.
      const motion = seat.motion
      const penalized = ev?.losers?.includes(p.id) ?? struck
      const audience = ev?.type === 'shot' && s.phase === 'result' && !penalized && !out
      const speaking = audience && ev.reply?.id === p.id && age >= 1440 && age < 2640
      if (newEvent) {
        if (ev.type === 'point' && fromSeat === i && s.game !== 7) {
          motion.point = t
          motion.to = s.players.findIndex((q) => q.id === ev.id)
        }
        if (ev.type === 'shot') {
          if (penalized) motion.shot = t
          else if (audience) {
            motion.celebrate = t + 990 + delay
            motion.good = t + delay
          }
        }
        if (struck && ev.type === 'clap' && s.game !== 7 && s.game !== 4 && s.game !== 0) motion.clap = t
        if (struck && ev.type === 'good' && s.game !== 7 && s.game !== 0) motion.good = t
      }
      // Drive the avatar from the accepted answer already shared by the host.
      const claps = s.game === 8 && elapsed >= 0 && elapsed < 1150
        ? ['👏', '👏👏', '👏👏👏'].indexOf(answer.text) + 1 : 0
      const clapAge = claps ? elapsed - Math.min(claps - 1, Math.floor(elapsed / 340)) * 340
        : berry >= 0 && !p.bot ? elapsed : motion.clap === undefined ? -1 : t - motion.clap
      const talker = s.players.findIndex((q) => q.id === ev?.reply?.id)
      const glance = age > 1700 + delay && age < 2380 + delay && talker >= 0 && i !== talker
      const gazeTarget =
        destination >= 0
          ? destination
          : t - motion.point < 600
            ? motion.to
            : ev?.type === 'shot' && s.phase === 'result' && glance
              ? talker
              : s.phase === 'choose' && i === focus
                ? (i + 1) % n
                : watching
      const target = gazeTarget >= 0 && gazeTarget !== i ? seatAngle(gazeTarget) : 0
      const gazeAngle = Math.atan2(-Math.sin(target) - x, -Math.cos(target) - z) - heading
      const look =
        gazeTarget < 0 || gazeTarget === i
          ? 0
          : T.MathUtils.clamp(Math.atan2(Math.sin(gazeAngle), Math.cos(gazeAngle)) * 0.74, -0.81, 0.81)
      const raised = seat.person?.pose(t + i * 879, dt, a, cup, {
        active,
        firstPerson: i === local && !wide,
        berry,
        gesture: gesture?.kind,
        gestureAge: elapsed,
        aimAngle,
        leaning,
        palms,
        out,
        look,
        delay,
        drunk: p.drunk / 100,
        speech: out ? 0 : Math.max(response || singer === i ? speech : 0, callEnvelope(p.id)),
        shot: motion.shot === undefined ? -1 : t - motion.shot,
        celebrate: motion.celebrate === undefined ? -1 : t - motion.celebrate,
        toast: t - since,
        point: motion.point === undefined ? -1 : t - motion.point,
        clap: clapAge,
        good: motion.good === undefined ? -1 : t - motion.good,
      })
      cup.visible = !!seat.person
      shadow.position.set(cup.position.x, 0.018, cup.position.z)
      shadow.visible = !!seat.person && !raised
      const hand = seat.person?.freeHand
      palm.visible = !close && !!hand && hand.y < 0.55
      if (palm.visible) {
        palm.position.set(hand.x, 0.016, hand.z + 0.21)
        palm.material.opacity = 0.72 * (1 - T.MathUtils.smoothstep(hand.y, 0.25, 0.55))
      }
      if (active) {
        arrow.position.set(x * r, 2.59 + Math.sin(t * 0.008) * 0.065, z * r)
        body.localToWorld(ring.position.set(0, 0.065, 1.45))
        spot.position.set(x * 2.9, 2.87, z * 2.9 + 0.55)
      }
      const bunnyRole =
        s.game === 7 && s.phase === 'play'
          ? g.bunny === p.id
            ? '🐰 '
            : g.neighbors?.includes(p.id)
              ? '🥕 '
              : ''
          : ''
      tab.textContent =
        bunnyRole +
        (out ? '💤 ' : p.id === id && p.name !== '나' ? '나 · ' : '') +
        (p.id !== id && p.name === '나' ? '방장' : p.name)
      tab.style.setProperty('--seat', roles[role][4])
      tab.classList.toggle('active', active)
      tab.classList.toggle('recipient', active && pointing)
      tab.classList.toggle('mine', active && mine)
      tab.classList.toggle('speaking', speaking)
      tab.classList.toggle(
        'run',
        !!ev?.streak && age < 420 && i === s.players.findIndex((q) => q.id === (ev.by ?? ev.id)),
      )
    })
    if (focus >= 0 && focus !== lastFocus) {
      const pos = seats[focus].body.position
      const theta = Math.atan2(1.57 - pos.z, pos.x)
      dest += Math.atan2(Math.sin(theta - dest), Math.cos(theta - dest)) + (s.game === 1 ? Math.PI * 2 : 0)
      lastFocus = focus
    }
    spin += (dest - spin) * (1 - Math.exp(-dt * 0.008))
    spinner.rotation.y = spin
    ray.visible = bead.visible =
      pointing && age < 990 && fromSeat != null && fromSeat >= 0 && focus >= 0 && fromSeat !== focus
    if (ray.visible) {
      path.v0.copy(seats[fromSeat].body.position)
      path.v0.y = 1.26
      path.v2.copy(seats[focus].body.position)
      path.v2.y = 1.21
      if (!wide && fromSeat === local) path.v0.set(0.38, 0.31, 2.44)
      if (!wide && focus === local) path.v2.set(0, 0.23, 2.52)
      path.v1.lerpVectors(path.v0, path.v2, 0.5)
      path.v1.y = !wide && (focus === local || fromSeat === local) ? 1.62 : 2.24
      path.v1.z += 1
      const progress = Math.min(1, (age + 28) / (s.game === 1 ? 135 : 235))
      const attr = ray.geometry.attributes.position
      for (let i = 0; i <= 24; i++) {
        const v = path.getPoint((i / 24) * progress, anchor)
        attr.setXYZ(i, v.x, v.y, v.z)
      }
      attr.needsUpdate = true
      path.getPoint(progress, bead.position)
    }
    base.visible = !close
    ring.visible = !close && (wide || focus !== local) && focus >= 0 && s.phase !== 'end'
    arrow.visible = ring.visible && (pointing || !(s.game === 5 && s.phase === 'play'))
    const settle = intro ** 2
    const wobble = shake ? 0.042 : 0
    const shotAge = ev?.type === 'shot' && focus === local && s.phase === 'result' ? age : 0
    const sip = T.MathUtils.smoothstep(shotAge, 350, 790) * (1 - T.MathUtils.smoothstep(shotAge, 1060, 1500))
    const vertical = Math.max(61, (2 * Math.atan((n >= 5 ? 1.08 : 0.94) / cam.aspect) * 180) / Math.PI)
    cam.fov = wide
      ? Math.max(49, (2 * Math.atan(0.78 / cam.aspect) * 180) / Math.PI)
      : vertical + reachOver * 6
    cam.updateProjectionMatrix()
    const eye = 1.68 + 0.49 * reachOver + settle * 1.26 + 0.012 * Math.sin(t * 0.002)
    cam.position.set(
      Math.sin(t * 0.011) * wobble,
      wide ? 9.4 : eye + Math.sin(t * 0.014) * wobble,
      wide ? 8.8 : 3.88 + settle * 0.72 - 2.03 * reachOver,
    )
    aim.set(0, wide ? 0.05 : 0.16 + 0.43 * reachOver + 1.68 * sip, wide ? 0 : 0.05 - 0.08 * reachOver)
    cam.lookAt(aim)
    if (!wide) {
      // Turning the head rotates the scenery and all props as one.
      const yaw =
        focus >= 0 && focus !== local && !intro && !clearTable
          ? Math.sin(seatAngle(focus)) * (cam.aspect < 1.65 ? 0.027 : 0.075)
          : 0
      pan += (yaw - pan) * (1 - Math.exp(-dt * 0.006))
      cam.rotateOnWorldAxis(up, pan * (1 - reachOver))
    }
    // A second lens on the same seated actor. No change to the table transform.
    const regularFov = cam.fov
    if (close) {
      const actor = seats[focus].body
      const side = seatAngle(focus) < 0 ? 1 : -1
      const dolly = T.MathUtils.smoothstep(age, 0, 1850)
      cam.fov = 32
      cam.updateProjectionMatrix()
      const distance = 4.15 + Math.max(0, 1 - cam.aspect) * 2 - 0.23 * dolly
      cam.position.set(-side * 1.42, 1.61 + 0.035 * dolly, distance)
      actor.localToWorld(cam.position)
      anchor.set(-Math.min(0.74, Math.max(0, cam.aspect - 1) * 0.68), 1.34, 0.12)
      cam.lookAt(actor.localToWorld(anchor))
    }
    cam.rotateZ(wobble * 0.25 * Math.sin(t * 0.008) - settle * 0.045)
    cam.updateMatrixWorld()
    const speakers = []
    seats.forEach(({ tab, body, bubble }, i) => {
      const p = s.players[i]
      const reply = p && (!close || i === focus) && spoken(s, p, id, now)
      bubble.hidden = !reply
      if (reply) {
        if (bubble.dataset.seq !== String(reply.seq) || bubble.textContent !== reply.text) {
          bubble.textContent = reply.text
          bubble.dataset.seq = reply.seq
          bubble.style.setProperty('--seat', roles[p.role][4])
          bubble.classList.toggle('alternate', reply.seq % 2 === 1)
        }
        anchor.copy(body.position)
        anchor.y = 2.33
        anchor.project(cam)
        const head = close ? w * 0.84 : ((anchor.x + 1) * w) / 2
        const bottom = close ? h * 0.26 : ((1 - anchor.y) * h) / 2 - 9
        speakers.push({ bubble, head, bottom })
      }
      if (i >= n || close || (i === local && !wide)) return
      anchor.copy(body.position)
      anchor.y = 0.19
      anchor.z += 0.07
      anchor.project(cam)
      tab.style.left = Math.max(8, Math.min(92, (anchor.x + 1) * 50)) + '%'
      tab.style.top = (1 - anchor.y) * 50 + '%'
    })
    // Keep each pointer aimed at its speaker. Spread crowded bubbles sideways,
    // since a second row below the first would cover neighbouring faces.
    if (speakers.length) {
      speakers.sort((a, b) => a.head - b.head)
      const limit = Math.floor((w - 8) / speakers.length) - 5
      for (const { bubble } of speakers)
        bubble.style.maxWidth = Math.min(180, limit, Math.floor(w * 0.38)) + 'px'
      let left = 4
      for (const box of speakers) {
        box.width = box.bubble.offsetWidth
        box.y = Math.max(4, box.bottom - box.bubble.offsetHeight)
        box.x = Math.max(left, box.head - box.width / 2)
        left = box.x + box.width + 5
      }
      let right = w - 4
      for (const { bubble, head, x, y, width } of speakers.reverse()) {
        const pos = Math.min(x, right - width)
        bubble.style.left = pos + 'px'
        bubble.style.top = y + 'px'
        bubble.style.setProperty('--tip', Math.max(9, Math.min(width - 9, head - pos)) + 'px')
        right = pos - 5
      }
    }
    hands.forEach((o, i) => {
      const stack = s.g.stack || []
      // Only use the stand-in hand for an actor that has not loaded yet.
      o.visible =
        !close &&
        s.game === 4 &&
        i < stack.length &&
        (!s.g.placed || !seats[s.players.findIndex((p) => p.id === stack[i])]?.person)
      if (!o.visible) return
      const moved = s.g.count > 0 && (ev?.type === 'clap' || ev?.type === 'shot')
      const u = moved ? Math.min(1, age / 230) : 1
      const lifting = i === stack.length - 1
      const height = lifting ? i * u : i + 1 - u
      o.position.set(
        lifting ? 0.88 * Math.sin(u * Math.PI) : 0,
        0.49 + height * 0.096 + (lifting ? 0.35 * Math.sin(u * Math.PI) : 0),
        0,
      )
      if (lifting && !s.g.count && ev?.type === 'clap') {
        const from = seats[s.players.findIndex((p) => p.id === stack[i])].body.position
        const distance = Math.max(0, 1 - age / 260) ** 2
        o.position.x = from.x * distance * 0.55
        o.position.z = from.z * distance * 0.55
        o.position.y += 0.6 * distance
      }
      const left = s.g.sides?.[i] === '왼손'
      o.scale.z = left ? -1 : 1
      o.rotation.y = ((i + s.g.count) % stack.length) * 1.77
      o.children[0].material = material(roles[s.players.find((p) => p.id === stack[i]).role][4])
    })
    sparks.forEach((o, i) => {
      const idx = s.players.findIndex((p) => p.id === ev?.id)
      o.visible =
        !close &&
        (wide || idx !== local) &&
        idx >= 0 &&
        age < 720 &&
        ['shot', 'clap', 'good', 'point'].includes(ev?.type)
      if (!o.visible) return
      const u = age / 720,
        a = i * 2.4
      o.position.copy(seats[idx].body.position)
      o.position.x += Math.sin(a) * u * 1.42
      o.position.z += Math.cos(a) * u * 1.25 + 0.5
      o.position.y += 0.7 + u * (2.2 + (i % 5) * 0.37) - u * u * 2.3
      o.scale.set(0.032, 0.09, 0.032).multiplyScalar(1 - u)
      o.rotation.z = a + u * 6
    })
    orb.rotation.y = t * 0.00003
    if (close) {
      const sb = seats[focus].body
      sb.localToWorld(spot.position.set(0.7, 2.64, 1.87))
      spot.intensity = 3.65
    }
    if (s.g.loading && s.players.some((p, i) => !p.left && !seats[i].person)) return
    // Labels use the unobstructed window. Continue the same image beneath the HUD.
    const aspect = cam.aspect
    cam.setViewOffset(w, h, 0, -root.offsetTop, render.domElement.clientWidth, render.domElement.clientHeight)
    render.render(scene, cam)
    cam.clearViewOffset()
    cam.aspect = aspect
    if (close) cam.fov = regularFov
    if (soft) pendingFrame = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
    if (s.g.loading) {
      // On software renderers the first shader compilation can block the guest for seconds.
      if (soft && !seatReady) gl.finish()
      seatReady = true
      return true
    }
  }
  return {
    frame,
    loaded(players) {
      return players.filter((p, i) => !p.left && seats[i].role === p.role && seats[i].person).length
    },
    reset() {
      root.classList.remove('closeup')
      for (const seat of seats) {
        seat.bubble.hidden = true
        delete seat.bubble.dataset.seq
      }
      seatReady = false
      if (pendingFrame) gl.deleteSync(pendingFrame)
      pendingFrame = null
      roster = ''
      last = 0
      ev = null
    },
    canvas: render.domElement,
  }
}
function fallback(root) {
  root.classList.add('flat')
  let prev
  return {
    reset() {
      prev = null
    },
    frame(s, id, t, dt, shake, wide, speech, response, now = s.now) {
      const answers = s.players.map((p) => spoken(s, p, id, now)?.text)
      const key = JSON.stringify(answers) + s.players.map((p) => p.name + p.role + p.ko).join() + s.focus
      if (prev === key) return
      prev = key
      root.replaceChildren(
        ...s.players.map((p, i) => {
          const el = document.createElement('span')
          el.className = 'standin ' + (p.id === s.focus ? 'active' : '')
          el.textContent = answers[i] ? p.name + ' · ' + answers[i] : p.name
          el.style.backgroundPosition = (p.role % 3) * 50 + '% ' + (p.role > 2 ? 100 : 0) + '%'
          return el
        }),
      )
    },
  }
}
