// Runs on the browser's audio thread: microphone sound in 20 ms pieces of 16-bit samples at 16 kHz.
class Microphone extends AudioWorkletProcessor {
  constructor() {
    super();
    this.out = new Int16Array(320);
    this.n = 0;
    this.at = 0;
    this.sum = 0;
    this.count = 0;
    this.step = sampleRate / 16000;
  }
  process([input]) {
    const x = input[0];
    if (!x) return true;
    for (let i = 0; i < x.length; i++) {
      // Averaging the samples in each step also removes most sound above what 16 kHz can carry.
      this.sum += x[i];
      this.count++;
      this.at++;
      if (this.at < this.step) continue;
      this.at -= this.step;
      const v = Math.max(-1, Math.min(1, this.sum / this.count));
      this.sum = this.count = 0;
      this.out[this.n++] = v * 32767;
      if (this.n === 320) {
        this.port.postMessage(this.out.buffer, [this.out.buffer]);
        this.out = new Int16Array(320);
        this.n = 0;
      }
    }
    return true;
  }
}
registerProcessor("microphone", Microphone);
