// Browser-test microphone capture; batches 16 kHz PCM outside the UI thread.
class NewVoicePCM extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = [];
  }

  process(inputs) {
    const input = inputs[0]?.[0];
    if (input) {
      for (let i = 0; i < input.length; i++) this.buffer.push(input[i]);
    }
    if (this.buffer.length >= 2048) this.port.postMessage(this.buffer.splice(0, 2048));
    return true;
  }
}

registerProcessor("new-voice-pcm", NewVoicePCM);
