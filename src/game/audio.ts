export class PaperAudio {
  private context: AudioContext | null = null
  private output: GainNode | null = null
  private enabled = true
  private lastPaperAt = 0

  setEnabled(enabled: boolean): void {
    this.enabled = enabled
    const nodes = this.nodes()
    if (nodes) nodes.output.gain.setTargetAtTime(enabled ? 0.18 : 0, nodes.context.currentTime, 0.03)
  }

  isEnabled(): boolean {
    return this.enabled
  }

  async unlock(): Promise<void> {
    if (!this.enabled) return
    if (!this.context || !this.output) {
      const context = new AudioContext()
      const output = context.createGain()
      output.gain.value = 0.18
      output.connect(context.destination)
      this.context = context
      this.output = output
    }
    if (this.context.state === 'suspended') await this.context.resume()
  }

  paper(): void {
    const nodes = this.nodes()
    if (!nodes) return
    const now = nodes.context.currentTime
    if (now - this.lastPaperAt < 0.18) return
    this.lastPaperAt = now

    const duration = 0.16
    const buffer = nodes.context.createBuffer(1, Math.floor(nodes.context.sampleRate * duration), nodes.context.sampleRate)
    const channel = buffer.getChannelData(0)
    let smooth = 0
    for (let index = 0; index < channel.length; index += 1) {
      const envelope = Math.sin((Math.PI * index) / channel.length)
      smooth = smooth * 0.84 + (Math.random() * 2 - 1) * 0.16
      channel[index] = smooth * envelope * 0.6
    }

    const source = nodes.context.createBufferSource()
    const filter = nodes.context.createBiquadFilter()
    const gain = nodes.context.createGain()
    source.buffer = buffer
    filter.type = 'lowpass'
    filter.frequency.value = 1250
    gain.gain.value = 0.32
    source.connect(filter).connect(gain).connect(nodes.output)
    source.start()
  }

  clue(): void {
    const nodes = this.nodes()
    if (!nodes) return
    this.tone(620, nodes.context.currentTime, 0.08, 0.14)
    this.tone(880, nodes.context.currentTime + 0.07, 0.16, 0.1)
  }

  bell(): void {
    const nodes = this.nodes()
    if (!nodes) return
    this.tone(330, nodes.context.currentTime, 0.55, 0.08, 'triangle')
    this.tone(660, nodes.context.currentTime, 0.4, 0.035, 'sine')
  }

  tap(): void {
    const nodes = this.nodes()
    if (!nodes) return
    this.tone(180, nodes.context.currentTime, 0.045, 0.07, 'triangle')
  }

  private nodes(): { context: AudioContext; output: GainNode } | null {
    if (!this.enabled || !this.context || !this.output) return null
    return { context: this.context, output: this.output }
  }

  private tone(
    frequency: number,
    at: number,
    duration: number,
    volume: number,
    type: OscillatorType = 'sine',
  ): void {
    const nodes = this.nodes()
    if (!nodes) return
    const oscillator = nodes.context.createOscillator()
    const gain = nodes.context.createGain()
    oscillator.type = type
    oscillator.frequency.setValueAtTime(frequency, at)
    oscillator.frequency.exponentialRampToValueAtTime(frequency * 0.82, at + duration)
    gain.gain.setValueAtTime(0.0001, at)
    gain.gain.exponentialRampToValueAtTime(volume, at + 0.012)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration)
    oscillator.connect(gain).connect(nodes.output)
    oscillator.start(at)
    oscillator.stop(at + duration + 0.02)
  }
}
