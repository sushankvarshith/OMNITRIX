// Web Audio resamples the input track into the 16 kHz capture context.
class ScreenixMicrophone extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples = new Int16Array(1600);
    this.index = 0;
  }
  process(inputs) {
    for (const value of inputs[0]?.[0] || []) {
      this.samples[this.index++] = Math.round(Math.max(-1, Math.min(1, value)) * 32767);
      if (this.index === this.samples.length) {
        this.port.postMessage({ pcm: this.samples, at: currentTime }, [this.samples.buffer]);
        this.samples = new Int16Array(1600);
        this.index = 0;
      }
    }
    return true;
  }
}
registerProcessor('screenix-microphone', ScreenixMicrophone);
