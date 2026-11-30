// Offline processing keeps exported audio identical to the preview.
export const PRESETS = {
  dry: {name: 'No effect', description: 'Start with your own voice. Adjust pitch or echo below if you like.'},
  jackpot: {name: 'Jackpot chorus', description: 'A bright upper fifth joins your voice on a jackpot, followed by a short echo.', harmony: 7, cutoff: 5800, taps: [[.014, 1.1]], echo: .32, amount: .8},
  giant: {name: 'Pinball giant', description: 'An octave-down double puts weight behind a boss or multiball announcement.', harmony: -12, cutoff: 1700, taps: [[.008, 1.4]], amount: .85},
  spinner: {name: 'Spinner sweep', description: 'A resonant sweep pulses under your words and speeds up as the line plays.', sweep: true, taps: [[.016, 1.6]], amount: .85},
  mic: {name: 'Table mic', description: 'Bring quieter syllables forward so instructions carry over the table sounds.', presence: true},
  double: {name: 'Party double', description: 'A soft second take shadows your voice. Try it on a cheer or a multiball start.', taps: [[.024, .45]], drift: .0024, cutoff: 5400},
  room: {name: 'Game room', description: 'Short reflections put your voice in a small, lively room. Try it on a welcome or a mode start.', taps: [[.013, .19], [.023, .15], [.037, .12], [.052, .09], [.071, .06]], cutoff: 4800},
  slap: {name: 'Victory slapback', description: 'One short, darker echo answers your voice. Try it on a jackpot or a win.', taps: [[.094, .42]], cutoff: 3300},
};

function activeRms(samples) {
  let sum = 0, count = 0;
  for (const value of samples) {
    if (Math.abs(value) > .01) { sum += value * value; count++; }
  }
  return count ? Math.sqrt(sum / count) : 0;
}

export function level(samples, targetDb = -18) {
  const rms = activeRms(samples);
  if (!rms) return samples;
  let peak = 0;
  for (const value of samples) peak = Math.max(peak, Math.abs(value));
  const gain = Math.min(10 ** (targetDb / 20) / rms, .891 / peak, 4);
  const fade = Math.max(1, Math.min(160, Math.floor(samples.length / 2)));
  for (let i = 0; i < samples.length; i++) {
    samples[i] *= gain * Math.min(1, i / fade, (samples.length - 1 - i) / fade);
  }
  return samples;
}

// Find only the outer quiet regions; preserve every pause inside the take.
export function trimSilence(samples, rate) {
  const windowSize = Math.max(1, Math.round(rate * .01)), rms = [];
  for (let from = 0; from < samples.length; from += windowSize) {
    const end = Math.min(from + windowSize, samples.length);
    let energy = 0;
    for (let i = from; i < end; i++) energy += samples[i] ** 2;
    rms.push(Math.sqrt(energy / (end - from)));
  }
  const sorted = [...rms].sort((a,b) => a-b), peak = sorted.at(-1) || 0;
  // Never turn an entirely quiet recording into a tiny fragment.
  if (peak < .006) return {samples, start: 0, end: samples.length, activityStart: null, activityEnd: null};
  const floor = sorted[Math.floor(sorted.length * .15)] || 0;
  const threshold = Math.max(.003, peak * .05, Math.min(floor * 3, peak * .25));
  const active = rms.map(value => value >= threshold);
  const first = active.indexOf(true), last = active.lastIndexOf(true);
  if (first < 0) return {samples, start: 0, end: samples.length, activityStart: null, activityEnd: null};
  const start = Math.max(0, first * windowSize - Math.round(rate * .08));
  const end = Math.min(samples.length, (last + 1) * windowSize + Math.round(rate * .15));
  return {samples: samples.slice(start, end), start, end, activityStart: first * windowSize, activityEnd: Math.min(samples.length, (last + 1) * windowSize)};
}

// Add a compressed speech band in parallel. The direct voice keeps its attacks.
function addPresence(samples, band, rate, amount) {
  const threshold = Math.max(.008, activeRms(band) * .48);
  const attack = 1 - Math.exp(-1 / (.004 * rate));
  const release = 1 - Math.exp(-1 / (.075 * rate));
  let envelope = 0;
  for (let i = 0; i < samples.length; i++) {
    const amplitude = Math.abs(band[i]);
    envelope += (amplitude > envelope ? attack : release) * (amplitude - envelope);
    const gain = Math.min(1, (threshold / Math.max(envelope, .0001)) ** .8);
    samples[i] += amount * 1.8 * gain * band[i];
  }
}

async function pitchLayers(samples, rate, pitch, harmony) {
  if (!pitch && !harmony) return {lead: samples, layer: null};
  const worker = new Worker(new URL('./voice-pitch-worker.js', import.meta.url), {type: 'module'});
  try {
    return await new Promise((resolve, reject) => {
      worker.onmessage = ({data}) => data.error ? reject(Error(data.error)) : resolve(data);
      worker.onerror = () => reject(Error('Could not load the pitch processor.'));
      const copy = samples.slice();
      worker.postMessage({samples: copy, rate, pitch, harmony}, [copy.buffer]);
    });
  } finally {
    worker.terminate();
  }
}

async function finishVoice(samples, rate, settings) {
  const amount = settings.amount ?? .6;
  const pitch = settings.pitch ?? 0;
  const echo = settings.echo ?? 0;
  const {lead, layer} = await pitchLayers(samples, rate, pitch, amount && settings.harmony);
  const styled = amount && (settings.presence || settings.taps);
  if (!styled && !echo) return pitch ? level(lead) : lead;

  const context = new OfflineAudioContext(1, samples.length, rate);
  const input = context.createBuffer(1, samples.length, rate);
  input.copyToChannel(layer ?? lead, 0);
  const source = context.createBufferSource();
  source.buffer = input;
  const filtered = context.createBiquadFilter();
  source.connect(filtered);
  if (styled && settings.presence) {
    filtered.type = 'bandpass';
    filtered.frequency.value = 1650;
    filtered.Q.value = .65;
    filtered.connect(context.destination);
  } else if (styled) {
    filtered.type = 'lowpass';
    filtered.frequency.value = settings.cutoff ?? 1500;
    filtered.Q.value = .1;
    if (settings.sweep) {
      filtered.type = 'bandpass';
      filtered.Q.value = 2;
      const motion = context.createOscillator();
      const depth = context.createGain();
      depth.gain.value = 1050;
      motion.frequency.setValueAtTime(2, 0);
      motion.frequency.linearRampToValueAtTime(7, Math.min(1.3, samples.length / rate));
      motion.connect(depth).connect(filtered.frequency);
      motion.start();
    }
    for (const [seconds, gain] of settings.taps) {
      const delay = context.createDelay();
      delay.delayTime.value = seconds;
      const send = context.createGain();
      send.gain.value = amount * gain;
      filtered.connect(delay).connect(send).connect(context.destination);
      if (settings.drift) {
        // Vary only the double's delay. The lead keeps its original timing and pitch.
        const motion = context.createOscillator();
        motion.frequency.value = .73;
        const depth = context.createGain();
        depth.gain.value = settings.drift;
        motion.connect(depth).connect(delay.delayTime);
        motion.start();
      }
    }
  }
  source.start();
  const wet = (await context.startRendering()).getChannelData(0);
  const mix = lead.slice();
  if (styled && settings.presence) addPresence(mix, wet, rate, amount);
  else for (let i = 0; i < mix.length; i++) mix[i] += wet[i];
  if (echo) {
    // Two fading repeats fit inside the take's existing playback window.
    const delay = Math.round(.107 * rate);
    for (let i = mix.length - 1; i >= delay; i--) {
      mix[i] += echo * (lead[i - delay] * .72 + (i >= 2 * delay ? lead[i - 2 * delay] * .32 : 0));
    }
  }
  return level(mix);
}

export async function processVoice(decoded, settings) {
  const rate = 32000, originalLength = Math.ceil(decoded.duration * rate);
  const resampler = new OfflineAudioContext(1, originalLength, rate);
  const source = resampler.createBufferSource();
  source.buffer = decoded;
  source.connect(resampler.destination);
  source.start();
  const mono = await resampler.startRendering();
  const originalSamples = mono.getChannelData(0);
  const trim = settings.autoTrim === false
    ? {samples: originalSamples, start: 0, end: originalLength}
    : trimSilence(originalSamples, rate);
  const samples = await finishVoice(trim.samples, rate, settings);
  return {
    processed: wav(mono, samples), original: wav(mono),
    trim: {start: trim.start / rate, end: trim.end / rate, removed: (originalLength - samples.length) / rate},
    duration: samples.length / rate,
  };
}

export function wav(buffer, samples = buffer.getChannelData(0)) {
  // Game build's existing callout format: 32 kHz, stereo, signed 16-bit PCM.
  const bytes = new ArrayBuffer(44 + samples.length * 4);
  const view = new DataView(bytes);
  const str = (offset, text) => [...text].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)));
  str(0, 'RIFF'); view.setUint32(4, bytes.byteLength - 8, true); str(8, 'WAVE'); str(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true);
  view.setUint32(24, buffer.sampleRate, true); view.setUint32(28, buffer.sampleRate * 4, true);
  view.setUint16(32, 4, true); view.setUint16(34, 16, true); str(36, 'data'); view.setUint32(40, samples.length * 4, true);
  samples.forEach((sample, i) => {
    const value = Math.round(Math.max(-1, Math.min(1, sample)) * (sample < 0 ? 32768 : 32767));
    view.setInt16(44 + i * 4, value, true); view.setInt16(46 + i * 4, value, true);
  });
  return new Blob([bytes], {type: 'audio/wav'});
}
