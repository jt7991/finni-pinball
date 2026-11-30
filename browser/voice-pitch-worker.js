import {phaseLock} from './vendor/voice-pitch.js';

self.onmessage = ({data: {samples, rate, pitch, harmony}}) => {
  try {
    function shift(semitones) {
      if (!semitones) return samples;
      const shifted = phaseLock(samples, {ratio: 2 ** (semitones / 12), sampleRate: rate, frameSize: 2048, hopSize: 256});
      if (shifted.length !== samples.length || !shifted.every(Number.isFinite)) throw Error('Invalid pitch render.');
      return shifted;
    }
    const lead = shift(pitch);
    const layer = harmony ? shift(pitch + harmony) : null;
    self.postMessage({lead, layer}, layer ? [lead.buffer, layer.buffer] : [lead.buffer]);
  } catch (error) {
    self.postMessage({error: error.message});
  }
};
