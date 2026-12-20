// Only a small mirrored luminance map lives in memory. Coordinates match the preview.
export const W = 128, H = 80

// Count runs separated by gaps across the finger tips, above a connected palm.
function fingers(mask, start) {
  let count = 0, streak = 0, best = 0
  for (let y = 4; y < H - 4; y++) {
    let runs = 0, width = 0, widest = 0
    for (let x = start; x <= start + 48; x++) {
      if (x < start + 48 && mask[y * W + x]) width++
      else {
        if (width >= 2) runs++
        widest = Math.max(widest, width)
        width = 0
      }
    }
    if (widest >= 15 && best) return best
    if (!runs || runs > 5 || widest > 11) streak = 0
    else {
      streak = runs === count ? streak + 1 : 1
      if (streak >= 5) best = Math.max(best, runs)
    }
    count = runs
  }
  return 0
}

// Follow the two foreground lobes across the frame. A squeeze requires both
// silhouettes to shrink together, then reopen before another can register.
class Grips {
  pair(mask, t) {
    let area = 0, sumX = 0, sumY = 0
    const cols = new Uint8Array(W)
    for (let y = 6; y < 68; y++) {
      for (let x = 2; x < W - 2; x++) {
        if (!mask[y * W + x]) continue
        cols[x]++
        area++
        sumX += x
        sumY += y
      }
    }
    if (area < 155 || area > 3300) {
      this.open = null
      return {}
    }
    const x = sumX / area, y = sumY / area
    let l = 0, r = 0, gap = 0
    for (let i = 0; i < W; i++) {
      if (Math.abs(i - x) < 3) gap += cols[i]
      else if (i < x) l += cols[i]
      else r += cols[i]
    }
    if (l < 65 || r < 65 || gap > area * .085) {
      this.open = null
      return {}
    }
    const aim = Math.min(.999, Math.max(0, (x - 26) / 76))
    const ref = this.open
    if (!ref || t-ref.at > 650 || Math.abs(x-ref.x)>15 || Math.abs(y-ref.y)>13) {
      this.open = {l,r,x,y,at:t}
      this.closed = false
    } else if (!this.closed && l < ref.l*.81 && r < ref.r*.81 && t-ref.at >= 30) {
      this.closed = true
      this.low = {l,r}
      return {squeeze:true,aim}
    } else if (this.closed) {
      this.low.l=Math.min(l,this.low.l)
      this.low.r=Math.min(r,this.low.r)
      if (l>this.low.l*1.23 && r>this.low.r*1.23) {
        this.closed=false
        this.open={l,r,x,y,at:t}
      }
    } else if (l+r > ref.l+ref.r) this.open={l,r,x,y,at:t}
    return {aim}
  }
}

export class Vision {
  background = new Float32Array(W * H)
  mask = new Uint8Array(W * H)
  frames = 0
  grips = new Grips()
  history = [new Uint8Array(W*H),new Uint8Array(W*H)]
  lastClap = -Infinity
  lastGrip = -Infinity
  scan(pixels, t) {
    const { background, mask } = this
    const calibrate = this.frames < 14
    const previous = this.history[this.frames % 2]
    let ml=0, mr=0, mc=0, yl=0, yr=0, xc=0
    let left = 0, right = 0, upperL = 0, upperR = 0, middle = 0, top = 0, lowL = 0, lowR = 0
    for (let i = 0; i < mask.length; i++) {
      const j = i * 4
      const luma = (pixels[j] + 2 * pixels[j+1] + pixels[j+2]) / 4
      const delta = luma - background[i]
      if (i >= W * 10 && Math.abs(luma-previous[i]) > 20) {
        const x=i%W, y=i>>7
        if (x<44) {ml++;yl+=y}
        else if (x>=84) {mr++;yr+=y}
        else if (y>=32) mc++
        if (x<44 || x>=84 || y>=32) xc+=x
      }
      previous[i]=luma
      mask[i] = !calibrate && Math.abs(delta) > 35 ? 1 : 0
      background[i] += delta * (calibrate ? 1 / (this.frames + 1) : mask[i] ? .005 : .1)
      if (!mask[i]) continue
      const x = i % W, y = i >> 7
      if (x < 45) {
        left++
        if (y < 28) upperL++
        if (y > 44) lowL++
      } else if (x >= 83) {
        right++
        if (y < 28) upperR++
        if (y > 44) lowR++
      } else if (y < 21) top++
      else if (y > 36) middle++
    }
    this.frames++
    if (calibrate) return { calibrate }
    // Ignore camera shake / a global exposure jump.
    if (left + right + middle + top > 4900) {
      this.spread = null
      this.pose = this.previous = ''
      this.grips.open = null
      this.burst = null
      this.last = this.rising = 0
      return {}
    }
    const both = left > 210 && right > 210
    // Compare recent movement as well as a fixed background. A sleeve or
    // shadow left behind by the first hand must not hide the second one.
    const moving = ml+mr+mc
    const dy=ml>110 && mr>110 ? yl/ml-yr/mr : 0
    const arm = Math.abs(dy)>15 && Math.max(ml,mr)<Math.min(ml,mr)*5 && moving<3300
      ? (dy<0?'L':'R') : upperL > 140 && lowR > 160 && upperR < 90 && lowL < 150 ? 'L'
      : upperR > 140 && lowL > 160 && upperL < 90 && lowR < 150 ? 'R' : ''
    if (both && !arm && middle < 155) this.spread = t
    if (ml>210 && mr>210 && mc < (ml+mr)*.5 && !arm) this.spread=t
    const closing = (middle>360 && left<195 && right<195) ||
      (middle>285 && mc>550 && mc>ml+mr && moving<3300)
    const clap = this.spread != null && t-this.spread<450 && closing && t-this.lastClap>170
    if (clap) this.lastClap=t
    if (clap) this.spread = null
    const pose = arm ? 'carrot' : left > 225 && right < Math.max(130,left*.41) ? 'left'
      : right > 225 && left < Math.max(130,right*.41) ? 'right' : ''
    this.rising = top > 310 ? (this.rising || 0) + 1 : 0
    const rise = this.rising === 2 && !this.raised
    if (rise || top < 180) this.raised = rise
    const edge = pose && pose !== this.pose && pose === this.previous
    if (!pose || edge) this.pose = pose
    this.previous = pose
    const grip = arm ? {} : this.grips.pair(mask,t)
    if (arm) this.grips.open = null
    // Near the chest the fingers often overlap the shirt. Look for a
    // complete bilateral opening and contraction when the outline is lost.
    const paired = mc>380 && mc>ml+mr || ml>180 && mr>180 && mc>100 && Math.abs(dy)<13
    if (paired && !arm && moving<3300 && (!this.burst || moving>this.burst.area))
      this.burst={area:moving,at:t,x:xc/moving}
    if (this.burst && (arm || t-this.burst.at>320)) this.burst=null
    if (this.burst && moving<this.burst.area*.43 && t-this.burst.at>=60) {
      if (moving>65 && !grip.squeeze && this.burst.area>550) {
        grip.squeeze=true
        grip.aim=Math.min(.999,Math.max(0,(this.burst.x-26)/76))
      }
      this.burst=null
    }
    if (grip.squeeze && t-this.lastGrip<190) grip.squeeze=false
    if (grip.squeeze) this.lastGrip=t
    const n = pose === 'left' ? fingers(mask, 1) : pose === 'right' ? fingers(mask, 79) : 0
    if (!n || n !== this.last) this.fingerSince = t
    const stable = n && t - this.fingerSince >= (n === 3 ? 200 : 160)
    const result = { ...grip, pose, edge, clap, rise, arm, fingers: stable ? n : 0 }
    this.last = n
    return result
  }
}

// AudioWorklet supplies one 16 ms window at a time, independently of WebGL FPS.
export class SoundGate {
  floor = .008
  last = -Infinity
  speech = 0
  sample(rms, sharpness, t) {
    const gate = Math.max(.037, this.floor * 3)
    this.floor += (rms - this.floor) * (rms > gate ? .015 : .08)
    const clap = rms > gate && sharpness > .33 && rms > (this.prev || 0) * 1.65
    this.prev = rms
    if (clap) this.block = t + 120
    this.speech = rms > gate && !(t < this.block) ? this.speech + 1 : 0
    if (t - this.last < 165) return
    if (clap || this.speech === 5) {
      this.last = t
      return clap ? 'clap' : 'voice'
    }
  }
}

export class MotionInput {
  update(s, id, elapsed, remaining, t, frame = {}, audio, mic) {
    const { game, seq, g } = s
    if (this.seq !== seq) {
      this.seq = seq
      this.count = 0
      this.sent = null
      this.squeezes = 0
      this.firstAim = null
      this.carrot = false
      this.lastSqueeze = -Infinity
    }
    const allowed = s.prompts[id]?.map(([v]) => v)
    if (s.phase !== 'play' || !allowed?.length || remaining <= 0) return
    const clap = mic ? audio === 'clap' : frame.clap
    let key
    if (game === 0 && s.curPid === id && clap) key = 'hit'
    if (game === 2 && (frame.rise || audio === 'voice')) key = 'call'
    if (game === 4 && frame.edge) {
      if (g.stage === 'place') key = frame.pose
      const expected = g.sides?.[0] === '오른손' ? 'right' : 'left'
      if (g.stage === 'count' && frame.pose === expected) key = 'hand'
    }
    if (game === 5 && elapsed >= g.open && frame.fingers) key = String(frame.fingers)
    if (game === 7) {
      if (frame.squeeze && t - this.lastSqueeze >= 105) {
        if (t - this.lastSqueeze > g.beat * 1.65) this.squeezes = 0
        this.lastSqueeze = t
        if (!this.squeezes) this.firstAim = frame.aim
        this.squeezes++
        this.aim = (frame.aim + this.firstAim) / 2
      }
      if (frame.edge && frame.pose === 'carrot') this.carrot = true
      if (elapsed >= g.open) {
        if (g.step === 2 && this.carrot) key = 'carrot'
        else if (this.squeezes >= 2) {
          key = g.step === 2 ? 'bunny' : allowed[Math.floor(this.aim * allowed.length)]
        }
      }
    }
    if (game === 8) {
      if (clap && this.count < 3) {
        this.count++
        this.last = t
      }
      if (this.count && (this.count === 3 || t - this.last >= 325 || remaining < 110))
        key = String(this.count)
    }
    if (!allowed.includes(key) || this.sent === key) return
    this.sent = key
    return key
  }
}
