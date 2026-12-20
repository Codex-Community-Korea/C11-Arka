// Discard PCM locally. Only send RMS and first-difference energy to this tab.
class Levels extends AudioWorkletProcessor {
  n = 0
  power = 0
  diff = 0
  prev = 0
  process(inputs) {
    const samples = inputs[0][0]
    if (!samples) return true
    for (const value of samples) {
      this.power += value * value
      this.diff += (value - this.prev) ** 2
      this.prev = value
    }
    this.n += samples.length
    if (this.n >= sampleRate * .016) {
      this.port.postMessage([Math.sqrt(this.power / this.n), Math.sqrt(this.diff / (this.power + 1e-9)), currentTime])
      this.n = this.power = this.diff = 0
    }
    return true
  }
}
registerProcessor('sulgame-levels', Levels)
