// One small audio block at a time, only to this tab's local matcher.
class Levels extends AudioWorkletProcessor {
  block = new Float32Array(Math.ceil(sampleRate * .016) + 128)
  n = 0
  power = 0
  diff = 0
  prev = 0
  process(inputs) {
    const samples = inputs[0][0]
    if (!samples) return true
    this.block.set(samples, this.n)
    for (const value of samples) {
      this.power += value * value
      this.diff += (value - this.prev) ** 2
      this.prev = value
    }
    this.n += samples.length
    if (this.n >= sampleRate * .016) {
      this.port.postMessage([Math.sqrt(this.power / this.n), Math.sqrt(this.diff / (this.power + 1e-9)), currentTime, this.block.slice(0,this.n)])
      this.n = this.power = this.diff = 0
    }
    return true
  }
}
registerProcessor('sulgame-levels', Levels)
