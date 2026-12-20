import { performanceTrack, pointTrack } from './mocap.js'
import { groom, hairMotion } from './hair.js'
import * as T from './vendor/three.module.min.js'
import { GLTFLoader } from './vendor/GLTFLoader.js'
import { clone } from './vendor/SkeletonUtils.js'

const templates = new Map()
const manager = new T.LoadingManager()
const version = new URL(import.meta.url).search
// A stalled socket never reaches GLTFLoader's error handler. Reset the idle
// deadline on each chunk so a slow but healthy transfer can finish.
async function download(path) {
  const controller = new AbortController()
  const cancel = () => controller.abort()
  const deadline = setTimeout(cancel, 180000)
  let idle = setTimeout(cancel, 15000)
  try {
    const response = await fetch('/static/models/' + path + version, {
      signal: controller.signal,
      priority: 'high',
    })
    if (!response.ok) throw Error('model ' + response.status)
    if (!response.body) return await response.blob()
    const reader = response.body.getReader()
    const chunks = []
    while (true) {
      const { value, done } = await reader.read()
      if (done) return new Blob(chunks, { type: response.headers.get('content-type') || '' })
      chunks.push(value)
      clearTimeout(idle)
      idle = setTimeout(cancel, 15000)
    }
  } finally {
    clearTimeout(idle)
    clearTimeout(deadline)
  }
}
const images = new Map()
function image(path) {
  if (!images.has(path)) {
    const task = download(path)
      .then(async (blob) => {
        const url = URL.createObjectURL(blob)
        try {
          return await new T.ImageLoader().loadAsync(url)
        } finally {
          URL.revokeObjectURL(url)
        }
      })
      .catch((error) => {
        images.delete(path)
        throw error
      })
    images.set(path, task)
  }
  return images.get(path).then((img) => {
    const map = new T.Texture(img)
    map.needsUpdate = true
    return map
  })
}
manager.addHandler(/\.webp$/i, {
  load(url, ready, progress, fail) {
    image(url.split('/').pop()).then(ready, fail)
  },
})
async function loadBody(role) {
  const data = await download(role + '.glb')
  const [body, atlas] = await Promise.all([
    loader.parseAsync(await data.arrayBuffer(), '/static/models/'),
    (complexion ??= image('complexions.webp').catch(() => (complexion = null))),
  ])
  // GLTFLoader otherwise accepts a failed WebP and silently drops the skin.
  if (!atlas) throw Error('missing complexion')
  body.scene.traverse((node) => {
    if (node.isSkinnedMesh && !node.material.map) throw Error('missing actor texture')
  })
  return { scene: body.scene, atlas }
}
const loader = new GLTFLoader(manager)
const vec = (...xyz) => new T.Vector3(...xyz)
const quat = () => new T.Quaternion()
const tint = [0xcc7066, 0x9dbcd9, 0x9dc4b2, 0xe7c4a0, 0xd6bdde, 0xdb955c]
let complexion
// Calibrated landmarks for each performer, normalized to a single atlas tile:
// eye, nose base, lip seam, chin, eye center distance from midline and mouth half width.
const landmarks = [
  [0.36133, 0.60156, 0.73242, 0.9375, 0.15625, 0.11523, 0.51172],
  [0.33008, 0.58203, 0.72461, 0.94727, 0.15625, 0.125, 0.51172],
  [0.34375, 0.56445, 0.70117, 0.94141, 0.15625, 0.12891, 0.50977],
  [0.34766, 0.58984, 0.72656, 0.93164, 0.1582, 0.11133, 0.51172],
  [0.35547, 0.59375, 0.72266, 0.92969, 0.15625, 0.11523, 0.50977],
  [0.33398, 0.56836, 0.71289, 0.94141, 0.16211, 0.12305, 0.52734],
]

function skinSurface(mesh, origin, role, texture) {
  const female = [0, 3, 4].includes(role)
  const [eye, nose, lip, chin, pupil, corner, cx] = landmarks[role]
  const geometry = mesh.geometry
  const p = geometry.attributes.position
  const face = new Float32Array(p.count * 3)
  const rest = new Float32Array(p.count * 3)
  const eyeHeight = female ? 0.32 : 0.44
  const eyeX = female ? 0.284 : 0.3
  const lipHeight = female ? -0.292 : -0.265
  const noseHeight = female ? -0.087 : -0.005
  const jaw = [-0.67, -0.76, -0.71, -0.714, -0.699, -0.741][role]
  const mix = T.MathUtils.lerp,
    ramp = T.MathUtils.smoothstep
  for (let i = 0; i < p.count; i++) {
    // Compute in the undeformed bind pose so the texture stays attached to
    // the skin through mouth, eyelid and cheek blend shapes.
    const x = p.getX(i) - origin.x,
      y = p.getY(i) - origin.y,
      z = p.getZ(i) - origin.z
    const cheek = mix(corner / 0.229, pupil / eyeX, ramp(y, lipHeight, noseHeight))
    const scale = mix(cheek, pupil / eyeX, ramp(Math.abs(x), 0.2, 0.46))
    const u = cx + x * scale * (1 - 0.165 * ramp(Math.abs(x), 0.32, 0.65))
    let v
    if (y >= eyeHeight) v = eye - (y - eyeHeight) * (pupil / eyeX)
    else if (y >= noseHeight) v = mix(eye, nose, (eyeHeight - y) / (eyeHeight - noseHeight))
    else if (y >= lipHeight) v = mix(nose, lip, (noseHeight - y) / (noseHeight - lipHeight))
    else v = mix(lip, chin, (lipHeight - y) / (lipHeight - jaw))
    face[3 * i] = ((role % 3) + T.MathUtils.clamp(u, 0.02, 0.98)) / 3
    face[3 * i + 1] = (Math.floor(role / 3) + T.MathUtils.clamp(v, 0.015, 0.985)) / 2
    const contour = 0.316 - 0.142 * ramp(v, 0.47, 0.93)
    face[3 * i + 2] =
      ramp(z, 0.38, 0.66) *
      ramp(v, 0.04, 0.17) *
      (1 - ramp(v, chin - 0.21, chin - 0.045)) *
      (1 - ramp(Math.abs(u - 0.5), contour - 0.09, contour + 0.041))
    rest[3 * i] = Math.abs(x) - eyeX
    rest[3 * i + 1] = y - eyeHeight
    rest[3 * i + 2] = y - lipHeight
  }
  geometry.setAttribute('faceUV', new T.BufferAttribute(face, 3))
  geometry.setAttribute('faceRest', new T.BufferAttribute(rest, 3))
  const m = mesh.material
  m.roughness = 0.59
  m.bumpMap = m.map
  m.bumpScale = 0.002
  m.onBeforeCompile = (shader) => {
    shader.uniforms.complexion = { value: texture }
    const vary = 'varying vec3 portraitUV; varying vec3 restFace;\n'
    shader.vertexShader =
      vary +
      'attribute vec3 faceUV; attribute vec3 faceRest;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      portraitUV=faceUV;
      restFace=faceRest;
    `,
      )
    shader.fragmentShader =
      vary +
      'uniform sampler2D complexion;\n' +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `
      #include <color_fragment>
      vec3 albedo=texture2D(complexion,portraitUV.xy).rgb;
      float lid=length(restFace.xy/vec2(.166,.074));
      float mask=portraitUV.z*smoothstep(.87,1.32,lid);
      float detail=fract(52.982*fract(dot(floor(portraitUV.xy*vec2(3400.,2200.)),vec2(.06711,.00584))));
      vec3 flesh=albedo*vec3(1.27,1.14,1.035)*(.943+.114*detail);
      float cheek=length((restFace.xy-vec2(.044,-.229))/vec2(.235,.164));
      float blush=1.-smoothstep(.04,1.16,cheek);
      flesh*=mix(vec3(1.),vec3(1.095,.928,.914),blush);
      float detailWeight=.83+.14*(1.-smoothstep(.035,.12,abs(restFace.z)));
      diffuseColor.rgb=mix(diffuseColor.rgb*vec3(.97,.947,.94),flesh,detailWeight*mask);
    `,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `
      #include <roughnessmap_fragment>
      roughnessFactor-=mask*(.063+.045*detail+.115*(1.-smoothstep(.04,.13,abs(restFace.z))));
    `,
        )
        .replace(
          '#include <opaque_fragment>',
          `
      float edge=pow(1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.),3.);
      float wrap=clamp(normal.y*.45+.55,0.,1.);
      outgoingLight+=vec3(.23,.069,.039)*edge*diffuseColor.rgb;
      outgoingLight+=vec3(.08,.043,.035)*(1.-wrap)*diffuseColor.rgb;
      #include <opaque_fragment>
    `,
        )
  }
}

function template(role) {
  if (!templates.has(role))
    templates.set(
      role,
      loadBody(role)
        .then(({ scene, atlas }) => {
          if (atlas) {
            atlas.flipY = false
            atlas.colorSpace = T.SRGBColorSpace
            atlas.anisotropy = 4
          }
          const origin = scene.getObjectByName('head').getWorldPosition(vec())
          scene.traverse((o) => {
            if (!o.isSkinnedMesh) return
            o.frustumCulled = false
            o.castShadow = true
            o.receiveShadow = true
            const m = o.material
            if (o.name === 'skin' && atlas) skinSurface(o, origin, role, atlas)
            else if (o.name === 'skin') {
              m.roughness = 0.51
              m.bumpMap = m.map
              m.bumpScale = 0.002
              // Warm scattered light along the silhouette of cheeks and ears.
              m.onBeforeCompile = (shader) => {
                shader.fragmentShader = shader.fragmentShader.replace(
                  '#include <opaque_fragment>',
                  `
                  float edge = pow(1.0-clamp(dot(normal,normalize(vViewPosition)),0.0,1.0),3.0);
                  outgoingLight += vec3(.16,.045,.026)*edge*diffuseColor.rgb;
                  #include <opaque_fragment>
                `,
                )
              }
            }
            if (o.name === 'eyes') {
              m.roughness = 0.21
              m.color.setHex(0xe7ded5)
              m.onBeforeCompile = (shader) => {
                shader.fragmentShader = shader.fragmentShader.replace(
                  '#include <opaque_fragment>',
                  `
                  float catchlight = pow(max(dot(normal,normalize(vec3(-.25,.24,1.))),0.),125.);
                  outgoingLight += vec3(.66,.62,.57)*catchlight;
                  #include <opaque_fragment>
                `,
                )
              }
            }
            if (o.name === 'lashes') {
              m.alphaTest = 0.27
              m.alphaToCoverage = true
            }
            if (o.name === 'brows') {
              m.alphaTest = 0.1
              m.transparent = true
              m.depthWrite = false
              m.opacity = atlas ? 0.12 : 0.9
            }
            if (o.name === 'clothes') {
              m.bumpMap = m.map
              m.bumpScale = 0.006
              m.roughness = 0.86
              m.onBeforeCompile = (shader) => {
                shader.fragmentShader = shader.fragmentShader
                  .replace(
                    '#include <color_fragment>',
                    `
                  #include <color_fragment>
                  vec2 threads=vMapUv*vec2(1180.,1750.);
                  float fade=1.-smoothstep(.6,2.5,length(fwidth(threads)));
                  float weave=sin(threads.x*3.14)*cos(threads.y*3.14);
                  diffuseColor.rgb*=1.+.12*weave*fade;
                `,
                  )
                  .replace(
                    '#include <opaque_fragment>',
                    `
                  float nap=pow(1.-abs(dot(normal,normalize(vViewPosition))),3.);
                  outgoingLight+=nap*(.09*sqrt(diffuseColor.rgb)+.022);
                  #include <opaque_fragment>
                `,
                  )
              }
            }
            if (o.name === 'hair') {
              m.roughness = 0.69
              m.bumpMap = m.map
              m.bumpScale = 0.005
              m.onBeforeCompile = (shader) => {
                // Break up broad glossy highlights along the hair texture.
                shader.fragmentShader = shader.fragmentShader.replace(
                  '#include <opaque_fragment>',
                  `
                  float fibers=dot(diffuseColor.rgb,vec3(.28,.56,.16));
                  float sheen=.36+.58*smoothstep(.006,.098,fibers);
                  outgoingLight -= (1.-sheen)*(reflectedLight.directSpecular+reflectedLight.indirectSpecular);
                  #include <opaque_fragment>
                `,
                )
              }
              m.alphaToCoverage = true
            }

            if (o.name === 'clothes') {
              m.color.setHex(tint[role])
              m.roughness = 0.88
              m.onBeforeCompile = (shader) => {
                shader.fragmentShader = shader.fragmentShader.replace(
                  '#include <opaque_fragment>',
                  `
                  float grazing=1.-clamp(dot(normal,normalize(vViewPosition)),0.,1.);
                  outgoingLight+=pow(grazing,3.5)*(.26*diffuseColor.rgb+vec3(.024,.027,.035));
                  #include <opaque_fragment>
                `,
                )
              }
            }
            if (o.name === 'hair') o.material.alphaTest = 0.24
          })
          groom(scene, role)
          if (role === 1 || role === 4) {
            const head = scene.getObjectByName('head')
            const mat = new T.MeshStandardMaterial({ color: 0x251c20, roughness: 0.32 })
            function piece(g, x, y, z) {
              const o = new T.Mesh(g, mat)
              o.position.set(x, y, z)
              o.position.y += role === 1 ? 0.11 : 0
              o.position.z += role === 1 ? 0.18 : 0.065
              head.add(o)
            }
            for (const s of [-1, 1]) {
              piece(new T.TorusGeometry(0.236, 0.019, 6, 28), s * 0.305, 0.31, 0.87)
              piece(new T.BoxGeometry(0.027, 0.034, 0.78), s * 0.55, 0.34, 0.49)
            }
            piece(new T.BoxGeometry(0.15, 0.035, 0.04), 0, 0.33, 0.87)
          }
          return scene
        })
        .catch((e) => {
          templates.delete(role)
          throw e
        }),
    )
  return templates.get(role)
}

// Solve shoulder and elbow in seat coordinates, with the elbow down and out.
function arm(bone, side, s, scale) {
  const upper = bone('upperarm01_' + side),
    lower = bone('lowerarm01_' + side),
    hand = bone('wrist_' + side)
  const a = lower.position.length() * scale,
    b = hand.position.length() * scale
  const upperAxis = lower.position.clone().normalize(),
    lowerAxis = hand.position.clone().normalize()
  const delta = vec(),
    elbow = vec(),
    pole = vec(),
    q1 = quat(),
    q2 = quat()
  const wristTurn = quat(),
    axisY = vec(0, 1, 0),
    forward = vec(0, 0, 1)
  const fingers = Array.from({ length: 4 }, (_, j) => [
    bone('finger' + (j + 2) + '-1_' + side),
    bone('finger' + (j + 2) + '-2_' + side),
  ])
  const thumb = bone('finger1-1_' + side)
  const shoulder = upper.position.clone(),
    slide = vec()
  return (target, tilt, curl, point, roll, lift, grip, twist, stack, bentArm = 0) => {
    upper.position.copy(shoulder)
    upper.position.y += lift * 0.22
    upper.position.z += lift * 0.17
    upper.getWorldPosition(delta)
    bone.seat.worldToLocal(delta)
    // Let the shoulder follow a fully extended arm. Otherwise clamping the
    // wrist leaves a gap at the bottom and top of a tall stack.
    if (stack && delta.distanceTo(target) > a + b - 0.012) {
      slide.copy(delta).lerp(target, stack * (1 - (a + b - 0.012) / delta.distanceTo(target)))
      delta.copy(slide)
      upper.parent.worldToLocal(bone.seat.localToWorld(slide))
      upper.position.copy(slide)
    }
    delta.subVectors(target, delta)
    const d = T.MathUtils.clamp(delta.length(), Math.abs(a - b) + 0.001, a + b - 0.001)
    delta.normalize()
    const along = (a * a - b * b + d * d) / (2 * d)
    pole.set(
      (0.58 + point * 0.19 + lift * 0.08) * s,
      -1 + lift * 0.18,
      -0.5 + (grip ? Math.abs(grip.x) * 1.56 : 0),
    )
    if (bentArm) pole.lerp(slide.set(s * 1.4, -bentArm, 0.12), Math.abs(bentArm))
    pole.addScaledVector(delta, -pole.dot(delta)).normalize()
    elbow
      .copy(delta)
      .multiplyScalar(along)
      .addScaledVector(pole, Math.sqrt(Math.max(0, a * a - along * along)))
    delta.multiplyScalar(d).sub(elbow)
    q1.setFromUnitVectors(upperAxis, elbow.normalize())
    q2.setFromUnitVectors(lowerAxis, delta.normalize())
    upper.parent.getWorldQuaternion(upper.quaternion).invert().multiply(bone.seat.quaternion).multiply(q1)
    lower.quaternion.copy(q1).invert().multiply(q2)
    hand.rotation.set(-0.54 - tilt, -s * 0.62, 0, 'YXZ')
    hand.quaternion.premultiply(wristTurn.setFromAxisAngle(forward, s * roll))
    if (grip) hand.quaternion.premultiply(grip)
    if (twist) hand.quaternion.premultiply(q1.setFromAxisAngle(axisY, twist))
    if (point > 0) {
      const axis = elbow
        .set(0.23 * s, -0.75, 1.17)
        .normalize()
        .applyQuaternion(hand.quaternion)
      const direction = pole.set(target.x - s * 0.4, 0.1, 1).normalize()
      q1.setFromUnitVectors(axis, direction)
      hand.quaternion.slerp(q1.multiply(hand.quaternion), point)
    }
    hand.quaternion.premultiply(q2.invert())
    thumb.rotation.set(0.04 + 0.1 * curl, -s * 0.14 * curl, s * 0.09 * curl)
    for (let j = 0; j < 4; j++) {
      const bend = j === 0 ? curl * (1 - point) : curl * (1 + 0.042 * j)
      const spread = (j - 1.5) * 0.025
      fingers[j][0].rotation.set(spread, -s * 0.32 * bend, -s * 0.28 * bend)
      fingers[j][1].rotation.set(0, -s * 0.61 * bend, -s * 0.75 * bend)
    }
  }
}
// Keep the original rig, fingers and skin deformation for the camera wearer.
// Only the index buffer changes. Never mutate a geometry shared with another seat.
const firstPersonGeometry = new WeakMap()
function armGeometry(skin) {
  const source = skin.geometry
  if (firstPersonGeometry.has(source)) return firstPersonGeometry.get(source)
  const mask = skin.skeleton.bones.map((b) =>
    /^(upperarm|lowerarm|wrist|finger|metacarpal|hand|thumb)/i.test(b.name),
  )
  const { skinIndex, skinWeight } = source.attributes
  const selected = new Uint8Array(skinIndex.count)
  for (let i = 0; i < selected.length; i++) {
    let weight = 0
    for (let j = 0; j < 4; j++) if (mask[skinIndex.array[i * 4 + j]]) weight += skinWeight.getComponent(i, j)
    selected[i] = weight > 0.35
  }
  const idx = source.index.array,
    tris = []
  for (let k = 0; k < idx.length; k += 3)
    if (selected[idx[k]] && selected[idx[k + 1]] && selected[idx[k + 2]])
      tris.push(idx[k], idx[k + 1], idx[k + 2])
  const arms = new T.BufferGeometry()
  for (const [attr, value] of Object.entries(source.attributes)) arms.setAttribute(attr, value)
  arms.morphAttributes = source.morphAttributes
  arms.morphTargetsRelative = source.morphTargetsRelative
  arms.setIndex(tris)
  firstPersonGeometry.set(source, arms)
  return arms
}
export async function actor(role, seat) {
  const model = clone(await template(role)),
    nodes = {}
  model.traverse((o) => {
    nodes[o.name] = o
  })
  const whole = nodes.skin.geometry
  let wearing = false
  const moveHair = hairMotion(nodes, role)
  const bone = (k) => nodes[k]
  bone.seat = seat
  const hip = nodes.upperleg01_L.getWorldPosition(vec()).y
  const head = nodes.head.getWorldPosition(vec()).y
  const scale = 2.46 / (head - hip)
  model.scale.setScalar(scale)
  model.position.y = -0.77 - hip * scale
  const baseY = model.position.y
  const arms = ['L', 'R'].map((side, i) => {
    bone('upperleg01_' + side).rotation.x = -1.46
    bone('lowerleg01_' + side).rotation.x = 1.46
    return arm(bone, side, 1 - 2 * i, scale)
  })
  const target = vec(),
    mouth = vec(),
    rest = vec()
  const female = [0, 3, 4].includes(role)
  const ease = T.MathUtils.smoothstep
  const pulse = (time, a, b, c, d) => ease(time, a, b) * (1 - ease(time, c, d))
  const temperament = [0.79, 1.05, 1.21, 0.87, 0.98, 1.12][role]
  const phase = role * 1.773
  let eyes = 0,
    torso = 0,
    shoulder = 0,
    talking = 0
  let slump = 0,
    gaze = 0,
    attention = 0,
    voice = 0
  const style = [0.95, 0.72, 1.07, 0.88, 0.64, 1][role]
  const blinkPeriod = 3530 + role * 217
  const pointPose = new Float32Array(3)
  const track = performanceTrack(role)
  const freeHand = vec()
  return {
    model,
    freeHand,
    pose(t, dt, angle, cup, cue) {
      if (wearing !== !!cue.firstPerson) {
        wearing = !!cue.firstPerson
        nodes.skin.geometry = wearing ? armGeometry(nodes.skin) : whole
        model.traverse((o) => {
          if (o.isMesh && o !== nodes.skin) o.visible = !wearing
        })
      }
      const { out, active, look, speech, celebrate, shot, point, clap, good, toast, delay, drunk } = cue
      const { gesture, gestureAge: age = -1, aimAngle = 0, berry = -1, leaning = 0, palms = [] } = cue
      const side = angle < 0 ? 1 : -1
      const syllable = pulse(berry, 0, 0.09, 0.19, 0.34) + 0.91 * pulse(berry, 0.23, 0.37, 0.45, 0.67)
      const nod = pulse(berry, 0, 0.18, 0.26, 0.59) - 0.26 * pulse(berry, 0.35, 0.62, 0.66, 0.8)
      const action = gesture ? pulse(age, 0, 145, 456, 677) : 0
      const doubleBeat = pulse(age, 0, 104, 145, 275) + pulse(age, 240, 348, 404, 549)
      const toss = gesture === 'send' ? action : 0
      const swing = T.MathUtils.clamp(aimAngle, -1.49, 1.49)
      const twist = (toss + (point >= 0 ? pulse(point, 0, 160, 335, 570) : 0)) * swing
      // Rotate around the hips, keeping both legs underneath the table.
      const pitch = leaning * 0.54
      model.rotation.x = pitch
      model.position.y = baseY + (1 - Math.cos(pitch)) * hip * scale + 0.61 * leaning
      model.position.z = 0.74 * leaning - Math.sin(pitch) * hip * scale
      nodes.upperleg01_L.rotation.x = nodes.upperleg01_R.rotation.x = -1.46 - pitch
      const capture = track(t, shot, side)
      // Constrain the middle of the reach to maintain lip contact.
      const drink = Math.max(ease(capture[6], 0.015, 0.95), pulse(shot, 320, 664, 1040, 1530))
      const tilt = pulse(shot, 540, 813, 1004, 1305)
      const swallow = pulse(shot, 850, 951, 977, 1150)
      const grimace = pulse(shot, 1140, 1420, 1520, 2020)
      const preparation = pulse(point, 0, 68, 78, 168)
      pointTrack(point, pointPose)
      const reach = pointPose[1]
      const cheer = Math.min(1, pulse(celebrate, 90, 480, 1130, 1660) * style) * (1 - drink)
      const hit = pulse(clap, 0, 154, 187, 418) * (1 - drink)
      const yes = pulse(good, 0, 170, 201, 503) - 0.24 * pulse(good, 210, 438, 463, 642)
      const lean = pulse(toast, delay + 32, delay + 515, delay + 847, delay + 1540)
      const laugh = cheer * (0.58 + 0.42 * Math.sin((celebrate * 0.024) / temperament + phase))
      const chuckle = cheer * Math.sin((celebrate * 0.025) / temperament)
      const peep = pulse(celebrate, 175, 500, 905, 1320) * (role === 4 ? 1 : 0)
      const liftFist = pulse(celebrate, 160, 485, 740, 1250) * (role === 5 ? 1 : 0)
      const breath = Math.sin(t * (0.0022 + 0.00017 * role) + phase)
      const sway = Math.sin(t * 0.0019 + phase) * drunk
      const shift = Math.sin(t * 0.00084 + phase) * Math.sin(t * 0.0013)
      const glance = Math.sin(t * 0.0022 + phase) * 0.12 * pulse(t % 4700, 3050, 3210, 3620, 3900)
      const step = Math.min(150, dt)
      const follow = (current, desired, rate) =>
        current + (desired - current) * (1 - Math.exp((-step * rate) / temperament))
      eyes = follow(eyes, look + glance, 0.029)
      gaze = follow(gaze, eyes, 0.012)
      torso = follow(torso, gaze, 0.0057)
      shoulder = follow(shoulder, Math.max(reach, lean, drink, hit, cheer), 0.014)
      attention = follow(attention, active ? 1 : 0, 0.006)
      voice = follow(voice, Math.max(speech, syllable), 0.023)
      talking = follow(talking, Math.min(1, speech * 2), speech > talking ? 0.014 : 0.006)
      slump = follow(slump, out && !(shot >= 0 && shot < 1700) ? 1 : 0, 0.004)
      const live = 1 - slump
      const blinkTime = (t + phase * 371) % blinkPeriod
      const blink = pulse(blinkTime, 18, 80, 100, 211)
      const face = nodes.skin.morphTargetInfluences
      face[0] = Math.max(blink, slump, tilt * 0.58, grimace * 0.6)
      face[1] =
        (0.24 + 0.09 * breath + yes * 0.5 + attention * 0.15 + cheer * 0.64 + lean * 0.42) *
        (1 - drink) *
        live
      face[2] = (0.8 * drink + 0.16 * voice + 0.55 * grimace) * live
      face[3] =
        Math.min(0.56, 0.54 * Math.max(voice, syllable) + laugh * 0.37 + yes * 0.13) * (1 - drink) * live
      face[4] = (0.26 * attention + 0.4 * reach + 0.29 * voice + 0.32 * lean) * live
      face[5] = (grimace * 0.34 + laugh * 0.49 + drunk * 0.17 + tilt * 0.22) * live
      nodes.teeth.morphTargetInfluences[0] = face[3]
      nodes.lashes.morphTargetInfluences[0] = face[0]
      nodes.lashes.morphTargetInfluences[1] = face[5]
      nodes.brows.morphTargetInfluences[0] = face[4]
      // Pelvis, rib cage and neck follow the eyes at different rates.
      const weight = (0.05 * shift + 0.034 * sway) * live
      const recoil = grimace * 0.08 - 0.082 * preparation
      nodes.spine03.rotation.set(
        0.045 +
          0.018 * breath +
          0.61 * slump +
          pointPose[2] +
          0.095 * lean -
          0.11 * cheer +
          0.047 * chuckle +
          0.14 * peep -
          0.055 * tilt +
          recoil +
          0.053 * attention,
        0.15 * torso * live - side * (0.08 * reach - 0.05 * drink),
        weight,
      )
      nodes.spine01.rotation.set(
        0.016 * breath + 0.21 * slump + 0.058 * reach - 0.063 * tilt + 0.027 * voice,
        0.12 * torso * live + side * 0.043 * shoulder,
        0.012 * breath +
          0.11 * slump +
          0.041 * cheer -
          0.42 * weight +
          side * (0.042 * reach - 0.071 * drink),
      )
      nodes.neck01.rotation.set(0.025 * yes - 0.073 * tilt + 0.08 * slump, 0.24 * gaze * live, -0.17 * weight)
      nodes.head.rotation.set(
        0.031 +
          0.032 * Math.sin(t * 0.0036 + phase) -
          0.08 * tilt +
          0.38 * slump +
          0.148 * yes +
          0.084 * voice -
          0.1 * cheer +
          0.083 * laugh +
          0.066 * peep -
          0.047 * swallow +
          0.143 * grimace,
        (gaze * 0.47 - angle * 0.13 + 0.038 * Math.sin(t * 0.0015 + phase)) * (1 - drink) * live,
        0.025 * breath +
          0.19 * slump +
          0.04 * sway +
          0.056 * cheer +
          0.062 * chuckle +
          side * (0.085 * drink - 0.055 * reach) +
          0.045 * shift * live,
      )
      // Split the measured rotations across the two spine and two neck joints.
      const followClip = (node, index, fraction) => {
        const r = node.rotation,
          gain = fraction * live
        r.x += gain * capture[index]
        r.y += gain * capture[index + 1] * (1 - 0.68 * drink)
        r.z += gain * capture[index + 2] * (1 - 0.65 * drink)
      }
      followClip(nodes.spine03, 0, 0.5)
      followClip(nodes.spine01, 0, 0.45)
      followClip(nodes.neck01, 3, 0.24)
      followClip(nodes.head, 3, 0.56)
      nodes.spine03.rotation.x += 0.49 * leaning + 0.115 * toss + 0.045 * nod
      nodes.spine03.rotation.y += 0.39 * twist
      nodes.spine01.rotation.y += 0.18 * twist
      nodes.head.rotation.x += 0.123 * nod + 0.068 * action * doubleBeat - 0.34 * leaning
      nodes.neck01.rotation.x -= 0.23 * leaning
      moveHair(dt)
      for (const eye of [nodes.eye_L, nodes.eye_R]) {
        eye.rotation.set(
          0.023 * Math.sin(t * 0.0027) - 0.051 * attention + 0.098 * drink,
          live * (0.14 * eyes + 0.23 * (eyes - gaze) + 0.019 * Math.sin(t * 0.006)) * (1 - drink),
          0,
        )
      }
      // Rotate about the inside rim at the mouth, then trace the reverse arc to the table.
      mouth.set(0, female ? -0.287 : -0.23, female ? 0.99 : 1.05)
      seat.worldToLocal(nodes.head.localToWorld(mouth))
      cup.rotation.set(-tilt * 0.83 + 0.24 * capture[7], 0, -side * (0.056 * lean + 0.034 * drink))
      cup.position.set(
        side * (0.42 - 0.18 * lean),
        0.018 + 0.79 * lean,
        (wearing ? 1.79 : 1.38) + 0.27 * lean,
      )
      mouth.sub(rest.set(0, 0.32, -0.146).multiply(cup.scale).applyQuaternion(cup.quaternion))
      cup.position.lerp(mouth, drink)
      const arc = drink * (1 - drink)
      cup.position.z += (0.53 + 0.24 * capture[8]) * arc
      cup.position.x += side * 0.28 * arc
      const claps = 0.5 - 0.5 * Math.cos(((celebrate - 192) * 0.023) / temperament)
      const applauds = role === 0 || role === 3
      const clapPower = Math.max(hit, applauds ? Math.min(1, cheer * 1.24) * (0.55 + 0.45 * claps) : 0)
      const raiseCup = role === 2 ? cheer : 0
      cup.position.y += 0.63 * raiseCup
      cup.position.z += 0.19 * raiseCup
      cup.position.x -= side * 0.09 * raiseCup
      const explain =
        talking * live * (1 - drink) * (1 - clapPower) * (0.7 + 0.3 * Math.sin(t * 0.012 + phase))
      for (let i = 0; i < 2; i++) {
        const s = 1 - 2 * i,
          holding = s === side
        if (holding) {
          target
            .set(s * 0.201, female ? 0.258 : 0.272, -0.306)
            .applyQuaternion(cup.quaternion)
            .add(cup.position)
        } else {
          target.set(
            s * (0.59 + 0.035 * shift),
            (female ? 0.269 : 0.303) + 0.004 * breath,
            (wearing ? 1.53 : 1.065) + 0.039 * shift - 0.083 * preparation,
          )
          target.lerp(
            rest.set(s * (0.53 + 0.17 * breath), 0.74 + 0.25 * voice, 1.34 + 0.16 * breath),
            explain,
          )
          if (role === 1) target.lerp(rest.set(s * 0.39 + look * 0.5, 1.03 + 0.095 * chuckle, 1.43), cheer)
          if (role === 4) target.lerp(rest.set(s * 0.19, 1.45 + 0.04 * chuckle, 0.71), peep)
          if (role === 5) target.lerp(rest.set(s * 0.74, 1.32 + 0.23 * claps, 0.79), liftFist)
          target.y += (0.92 + 0.069 * style - target.y) * pointPose[0]
          target.lerp(
            rest.set(s * 0.22 + 1.55 * Math.sin(swing), target.y + 0.16, 0.22 + 1.52 * Math.cos(swing)),
            reach,
          )
          target.y += yes * 0.23 + lean * 0.08 + 0.052 * preparation
        }
        target.lerp(rest.set(s * 0.054, 0.91, 1.01 + s * 0.047), clapPower)
        const palm = palms[i]
        const stacking = palm?.weight || 0
        const moving = Math.max(stacking, action) * (1 - drink) * live
        const crook = (i ? -1 : 1) * (1 - 2 * ease(age, 183, 310))
        if (stacking) target.lerp(rest.set(palm.x, palm.y, palm.z), moving)
        else if (gesture === 'bunny') {
          target.lerp(
            rest.set(s * (0.35 - 0.11 * doubleBeat), 1.23 + 0.08 * doubleBeat, 0.92 - 0.29 * doubleBeat),
            moving,
          )
        } else if (gesture === 'carrot') {
          // Opposed right angles. Swap the raised and lowered arms on the second beat.
          target.lerp(rest.set(s * 1.02, 1.12 + 0.75 * crook, 0.53), moving)
        } else if (gesture === 'send') {
          const extension = 1.28 + 0.31 * doubleBeat
          target.lerp(
            rest.set(
              Math.sin(swing) * extension + s * 0.24 * Math.cos(swing),
              1.05 + 0.18 * doubleBeat,
              Math.cos(swing) * extension - s * 0.24 * Math.sin(swing) + 0.21,
            ),
            moving,
          )
        }
        if (!holding) target.y += nod * 0.25
        target.lerp(rest.set(s * 0.27, female ? 0.249 : 0.263, 1.16 - 0.06 * s), slump)
        if (!holding) freeHand.copy(target)
        const lift = Math.max(
          holding ? Math.max(lean, drink, raiseCup) : Math.max(reach, peep, liftFist),
          clapPower,
          moving,
        )
        const bend = T.MathUtils.lerp(
          (holding ? 1.05 : 0.24 + reach * 1.21 + liftFist * 1.03) * (1 - clapPower * 0.93),
          0.24,
          slump,
        )
        arms[i](
          target,
          T.MathUtils.lerp(
            (holding ? -0.06 * lean : 0.29 - 0.02 * reach) +
              clapPower * (holding ? 1.07 : 0.78) +
              slump * (holding ? 0.29 : 0),
            stacking ? 0.39 : gesture === 'carrot' ? 0.81 : 0.38,
            moving,
          ),
          T.MathUtils.lerp(
            bend,
            stacking ? 0.08 : gesture === 'carrot' ? 1.34 : 0.09 + 1.27 * doubleBeat,
            moving,
          ),
          holding ? 0 : Math.max(reach, role === 1 ? cheer : 0),
          T.MathUtils.lerp(
            (holding ? 0 : 1.13 * (1 - reach) * (1 - explain)) * (1 - clapPower) * live + slump,
            stacking ? 1.13 : gesture === 'bunny' ? 0.12 : 0.58,
            moving,
          ),
          lift * 0.7 + shoulder * 0.3,
          holding ? cup.quaternion : null,
          holding ? toss * swing : twist,
          stacking ? moving : 0,
          gesture === 'carrot' ? crook * moving : 0,
        )
      }
      return drink + lean + raiseCup > 0.09
    },
    dispose() {
      model.removeFromParent()
      model.traverse((o) => o.skeleton?.dispose())
    },
  }
}
