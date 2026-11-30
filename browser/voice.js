import {PRESETS, processVoice} from './voice-audio.js';
import {calloutCatalog} from './recordings.js';
import {requireSession, connectSignOut, voiceRequest} from './voice-session.js';

const session = requireSession();
if (session) connectSignOut(session);
const $ = id => document.getElementById(id);
let decoded, originalFilename, result, savedTake, takePublished, recorder, stream, timer, clock, recording = false, busy = false;
let settings, activeCharacter = null, cast = [];
const conversions = new Map();
const demos = new Map();
function characterKey() { return $('character').value; }
function characterMode() { return $('character-path').checked; }
function clearCharacter() {
  activeCharacter = null;
  message('character-status', '');
}

const urls = new Map();
let selectedCallout, addRecording;
let aiTake = null, appliedAI = null, originalWav = null, aiOptions = null, aiLoading = false;
// Comparing takes should never accidentally play two recordings on top of each other.
document.addEventListener('play', ({target}) => {
  if (!(target instanceof HTMLMediaElement)) return;
  for (const player of document.querySelectorAll('audio')) if (player !== target) player.pause();
}, true);
function message(id, text, error = false) { $(id).textContent = text; $(id).classList.toggle('error', error); }
function replaceAudio(id, blob) {
  if (urls.has(id)) URL.revokeObjectURL(urls.get(id));
  const url = URL.createObjectURL(blob); urls.set(id, url); $(id).src = url;
}
function controls() {
  $('select-callout').hidden = !!selectedCallout;
  $('recording-controls').hidden = !selectedCallout;
  $('take-panel').hidden = !decoded && !cast.length;
  $('take-panel').classList.toggle('cast-only', !decoded);
  const blocked = busy || recording;
  $('local-path').disabled = $('character-path').disabled = blocked;
  $('ai-controls').hidden = $('local-effects').hidden = characterMode();
  $('character-panel').hidden = !characterMode();
  const cached = conversions.has(characterKey());
  $('character').disabled = blocked || !cast.length;
  $('hear-demo').disabled = blocked || !cast.length;
  $('convert').disabled = blocked || !decoded || !cast.length || (!cached && !aiOptions) || activeCharacter === characterKey();
  $('convert').textContent = cached ? 'Use saved conversion · free' : 'Apply character · uses credits';
  $('remove-character').hidden = !activeCharacter;
  $('remove-character').disabled = blocked;
  $('remix').disabled = blocked || !aiOptions || !$('remix-role').value;
  $('remix-role').disabled = blocked || !$('remix-role').value;
  $('use-original').disabled = !decoded || busy || recording;
  $('download-original').disabled = !decoded;
  $('publish').disabled = !session || !result || (characterMode() && !activeCharacter) || takePublished || busy || recording;
  $('download').disabled = !result || (characterMode() && !activeCharacter) || busy || recording;
  $('upload').disabled = !selectedCallout || busy || recording;
  $('record').disabled = !selectedCallout || busy;
  for (const id of ['preset','auto-trim','pitch','echo']) $(id).disabled = !selectedCallout || busy || recording;
  $('amount').disabled = $('preset').value === 'dry' || busy || recording;
  $('ai-enhance').disabled = (!aiOptions && !aiTake) || !originalWav || !!appliedAI || busy || recording || aiLoading;
  $('ai-enhance').textContent = aiTake ? 'Reapply cleanup' : 'Clean up with ElevenLabs';
  $('ai-enhance').hidden = !!appliedAI || (!aiOptions && !aiTake);
  $('ai-reset').hidden = !appliedAI;
  $('ai-reset').disabled = !appliedAI || busy || recording;
  $('ai-refresh').disabled = busy || recording || aiLoading;
}
function invalidate() {
  takePublished = false;
  result = null; $('processed').pause(); $('processed').removeAttribute('src'); $('processed').load();
  if (decoded) message('edit-status', 'Treatment changed. Updating your preview.');
  controls();
}
function changeTreatment() {
  const local = {...PRESETS[$('preset').value], autoTrim: $('auto-trim').checked, amount: Number($('amount').value) / 100, pitch: Number($('pitch').value), echo: Number($('echo').value) / 100};
  $('preset-note').textContent = local.description;
  settings = characterMode() ? {...PRESETS.dry, autoTrim: local.autoTrim} : local;
  invalidate();
  if (decoded) render();
}
$('preset').replaceChildren(...Object.entries(PRESETS).map(([id, preset]) => new Option(preset.name, id)));
function showSliderValues() {
  for (const id of ['amount', 'pitch', 'echo']) {
    const value = Number($(id).value);
    const label = id === 'pitch' ? `${value > 0 ? '+' : ''}${value} semitones` : `${value}%`;
    $(id + '-value').value = label;
    $(id).setAttribute('aria-valuetext', label);
  }
}
for (const id of ['amount', 'pitch', 'echo']) {
  $(id).addEventListener('input', showSliderValues);
  $(id).addEventListener('change', changeTreatment);
}
$('preset').addEventListener('change', changeTreatment);
$('auto-trim').addEventListener('change', changeTreatment);
showSliderValues();
changeTreatment();
async function acceptAudio(blob) {
  if (blob.size > 20 * 1024 * 1024) throw new Error('Choose an audio file under 20 MB and 30 seconds.');
  const context = new AudioContext();
  let audio;
  try { audio = await context.decodeAudioData(await blob.arrayBuffer()); }
  finally { await context.close(); }
  if (!audio.duration || audio.duration > 30.1) throw new Error('Use a take of 30 seconds or less. Short lines work best.');
  conversions.clear(); clearCharacter();
  decoded = audio; result = null; aiTake = null; appliedAI = null; originalWav = null;
  savedTake = selectedCallout;
  takePublished = false;
  updateAICost();
  showCleanupStatus();
  const extension = {'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/wav': 'wav'}[blob.type.split(';')[0]];
  originalFilename = blob.name || (extension ? `${savedTake.id}-original.${extension}` : '');
  replaceAudio('original', blob);
  message('record-status', `Take ready · ${audio.duration.toFixed(1)} seconds. You can record again to replace it.`);
}
$('publish').addEventListener('click', async () => {
  if (!session || !result || (characterMode() && !activeCharacter) || takePublished || busy || recording) return;
  busy = true;
  controls();
  try {
    const body = new FormData();
    for (const [key, value] of Object.entries({
      contributor: session.id, speaker: session.name, line_id: savedTake.id, line_text: savedTake.text,
      status: 'published', settings: JSON.stringify({name: settings.name, amount: settings.amount, pitch: settings.pitch, echo: settings.echo, autoTrim: settings.autoTrim, character: activeCharacter}),
    })) body.append(key, value);
    body.append('original', originalWav, `${savedTake.id}-original.wav`);
    body.append('processed', result.processed, `${savedTake.id}-finni.wav`);
    const take = await voiceRequest(session, '/api/collections/voice_takes/records', {method: 'POST', body});
    takePublished = true;
    addRecording?.(take);
    message('edit-status', 'Published to Three.js. Reload the game to hear your take.');
  } catch {
    message('edit-status', 'Could not publish the recording. Try again or download the WAV.', true);
  } finally {
    busy = false;
    controls();
  }
});

async function render() {
  busy = true; controls(); message('edit-status', 'Preparing preview…');
  try {
    const input = characterMode() ? (conversions.get(activeCharacter) ?? decoded) : (appliedAI ? aiTake : decoded);
    result = await processVoice(input, settings);
    if (!originalWav) originalWav = result.original;
    replaceAudio('processed', result.processed);
    const previewStatus = `${result.duration.toFixed(2)} seconds${!characterMode() && appliedAI ? ' · Noise cleanup applied' : ''}`;
    const name = activeCharacter && cast.find(item => item.id === activeCharacter)?.name;
    if (characterMode() && !activeCharacter) {
      $('processed').removeAttribute('src');
      $('processed').load();
      message('edit-status', 'Apply a character to hear the final preview.');
    } else message('edit-status', name ? previewStatus + ' · ' + name : previewStatus);

  } catch (error) { result = null; message('edit-status', `Could not process audio: ${error.message}`, true); }
  finally { busy = false; controls(); }
}
$('upload').addEventListener('change', async () => {
  const file = $('upload').files[0]; if (!file) return;
  busy = true; controls();
  try { await acceptAudio(file); busy = false; await render(); }
  catch (error) { message('record-status', error.message, true); }
  finally { busy = false; $('upload').value = ''; controls(); }
});
function releaseMic() {
  clearTimeout(timer); clearInterval(clock);
  stream?.getTracks().forEach(track => track.stop()); stream = null;
  recording = false; $('record').textContent = 'Record a take'; controls();
}
function stopRecording() {
  if (recorder?.state === 'recording') { busy = true; recorder.stop(); }
  releaseMic();
}
$('record').addEventListener('click', async () => {
  if (recording) { stopRecording(); return; }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    message('record-status', 'Microphone recording needs HTTPS or localhost and a supported browser. You can upload audio instead.', true); return;
  }
  busy = true; controls();
  try {
    stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,noiseSuppression:false,autoGainControl:false}});
    for (const player of document.querySelectorAll('audio')) player.pause();
    recorder = new MediaRecorder(stream); const chunks = [];
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    recorder.onstop = async () => {
      try { await acceptAudio(new Blob(chunks, {type:recorder.mimeType})); busy = false; await render(); }
      catch (error) { message('record-status', `Recording could not be read. Try again or upload audio. ${error.message}`, true); }
      finally { busy = false; controls(); }
    };
    recorder.onerror = () => { releaseMic(); busy = false; controls(); message('record-status', 'Recording failed. Try again or upload audio.', true); };
    recorder.start(); recording = true; busy = false; controls(); $('record').textContent = 'Stop recording';
    const started = Date.now();
    message('record-status', 'Recording · 0 seconds. Stop when your line is finished.');
    clock = setInterval(() => message('record-status', `Recording · ${Math.floor((Date.now() - started)/1000)} / 30 seconds`), 500);
    timer = setTimeout(stopRecording, 30000);
  } catch (error) { releaseMic(); busy = false; controls(); message('record-status', 'Microphone unavailable. Allow microphone access and retry, or upload audio.', true); }
});
window.addEventListener('pagehide', () => { if (recording) stopRecording(); else releaseMic(); });
$('use-original').addEventListener('click', () => {
  if (!decoded || busy || recording) return;
  clearCharacter();
  appliedAI = null;
  $('local-path').checked = true;
  $('preset').value = 'dry';
  $('auto-trim').checked = false;
  showCleanupStatus();
  for (const id of ['amount', 'pitch', 'echo']) $(id).value = $(id).defaultValue;
  showSliderValues();
  changeTreatment();
});
$('download-original').addEventListener('click', () => {
  const link = document.createElement('a');
  link.href = urls.get('original');
  link.download = originalFilename;
  link.click();
});
$('download').addEventListener('click', () => {
  const link = document.createElement('a'); link.href = urls.get('processed');
  link.download = `${savedTake.id}-finni.wav`; link.click();
});

function clearTake() {
  conversions.clear(); clearCharacter();
  decoded = null; result = null; savedTake = null; aiTake = null; appliedAI = null; originalWav = null;
  updateAICost();
  showCleanupStatus();
  for (const id of ['original','processed']) {
    $(id).pause(); $(id).removeAttribute('src'); $(id).load();
    if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); urls.delete(id); }
  }
  message('record-status', 'Record up to 30 seconds, then preview and publish your take.');
  message('edit-status', 'Record or upload this line to get started.');
  controls();
}
if (session) Promise.all(['/voice-lines.json', '/voice-difficulty.json'].map(async path => {
  const response = await fetch(path);
  if (!response.ok) throw Error();
  return response.json();
})).then(([lines, difficulty]) => {
  addRecording = calloutCatalog(session, lines, difficulty, id => {
    if (busy || recording) return false;
    if (selectedCallout?.id !== id) {
      selectedCallout = {id, text: lines[id]};
      $('script').textContent = selectedCallout.text;
      clearTake();
    }
    $('record').focus();
    return true;
  });
  controls();
}).catch(() => {
  message('catalog-status', 'Callouts could not load. Reload the page to try again.', true);
});
controls();


function showCleanupStatus() {
  message('ai-status', appliedAI ? 'Cleanup applied.' : aiOptions ? '' : 'ElevenLabs cleanup is unavailable here.');
}

function updateAICost() {
  if (!decoded || !aiOptions || aiTake) { $('ai-cost').textContent = ''; return; }
  const minimum = aiOptions.minimum_seconds;
  const billedDuration = Math.max(minimum, decoded.duration);
  const paddingNote = decoded.duration < minimum ? ' Padding is removed before normal trimming.' : '';
  $('ai-cost').textContent = `Sends this take to ElevenLabs for noise removal. Estimated cost $${(billedDuration / 60 * aiOptions.price_per_minute).toFixed(3)}.${paddingNote}`;
}
async function loadAIStatus(showStatus = false) {
  aiLoading = true;
  if (showStatus) message('ai-status', 'Checking ElevenLabs…');
  controls();
  try {
    const response = await fetch('/api/voice-ai/options', {headers: {Authorization: session.token}});
    const data = await response.json().catch(() => ({}));
    if (data.cast) updateCast(data);
    if (!response.ok || !data.enabled || data.tool !== 'audio_isolation') throw Error(data.message || 'ElevenLabs is unavailable.');
    aiOptions = data;
    message('ai-status', showStatus ? 'ElevenLabs is connected.' : '');
  } catch (error) {
    aiOptions = null;
    message('ai-status', showStatus ? error.message : 'ElevenLabs cleanup is unavailable here.', showStatus);
  } finally {
    aiLoading = false;
    updateAICost();
    controls();
  }
}
$('ai-refresh').addEventListener('click', () => loadAIStatus(true));
$('ai-reset').addEventListener('click', async () => {
  if (busy || recording || !decoded) return;
  clearCharacter();
  appliedAI = null;
  message('ai-status', 'Using your original recording. You can reapply the saved AI cleanup at no extra cost.');
  await render();
});
$('ai-enhance').addEventListener('click', async () => {
  if (busy || recording || !decoded || !originalWav || (!aiOptions && !aiTake) || appliedAI) return;
  if (aiTake) {
    clearCharacter();
    appliedAI = true;
    await render();
    message('ai-status', result ? 'Reapplied the saved AI cleanup. No new request was sent.' : 'The saved cleanup could not be previewed. Check the preview error.', !result);
    return;
  }
  busy = true; controls();
  const controller = new AbortController();
  const started = Date.now();
  // Allow the proxy's 200-second read timeout to report an upstream error first.
  const deadline = setTimeout(() => controller.abort(), 210_000);
  message('ai-status', 'Sending your take for cleanup…');
  const elapsed = setInterval(() => {
    const seconds = Math.floor((Date.now() - started) / 1000);
    message('ai-status', `Waiting for the cleaned audio · ${seconds}s elapsed`);
  }, 5000);
  try {
    const response = await fetch('/api/voice-ai/enhance', {method:'POST', headers:{'Content-Type':'audio/wav', Authorization: session.token}, body: originalWav, signal: controller.signal});
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      throw Error(data.message || `Enhancement failed (HTTP ${response.status}). Check ElevenLabs history before retrying.`);
    }
    const bytes = await response.arrayBuffer();
    clearInterval(elapsed);
    clearTimeout(deadline);
    message('ai-status', 'Cleaned audio received. Preparing your preview…');
    const context = new AudioContext();
    let enhanced;
    try { enhanced = await context.decodeAudioData(bytes); }
    finally { await context.close(); }
    if (!enhanced.duration || enhanced.duration > 30.1) throw Error('The AI result is longer than 30 seconds. Use a shorter recording. This enhancement may have been billed.');
    // The bridge appends silence for short takes. Keep the original line length.
    const length = Math.min(enhanced.length, Math.ceil(decoded.duration * enhanced.sampleRate));
    const cropped = new AudioBuffer({numberOfChannels: enhanced.numberOfChannels, length, sampleRate: enhanced.sampleRate});
    for (let channel = 0; channel < enhanced.numberOfChannels; channel++) {
      cropped.copyToChannel(enhanced.getChannelData(channel).subarray(0, length), channel);
    }
    clearCharacter();
    aiTake = cropped; appliedAI = true;
    updateAICost();
    await render();
    if (result) message('ai-status', 'Cleanup applied. The final preview includes your selected effects.');
    else message('ai-status', 'AI cleanup is saved, but the preview could not be prepared. Check the preview error before continuing.', true);
  } catch (error) {
    const reason = controller.signal.aborted
      ? 'Cleanup timed out. Check ElevenLabs usage before retrying because this request may have been billed.'
      : error.message;
    message('ai-status', `${reason} Your original recording is still here.`, true);
  } finally {
    clearInterval(elapsed);
    clearTimeout(deadline);
    busy = false;
    controls();
  }
});
function updateCast(data) {
  cast = data.cast;
  const previous = $('character').value;
  $('character').replaceChildren(...cast.map(item => new Option(item.name, item.id)));
  if (cast.some(item => item.id === previous)) $('character').value = previous;
  const roles = Object.entries(data.remixes || {});
  $('remix-role').replaceChildren(...roles.map(([id, name]) => new Option(name, id)));
  $('remix-panel').hidden = false;
  $('remix-availability').textContent = roles.length ? '' : data.remix_configured
    ? 'The shared remixes are already in the cast.' : 'Set ELEVENLABS_REMIX_SOURCE_ID to an eligible character profile to enable remixing.';
}
async function characterRequest(path, options) {
  const response = await fetch('/api/voice-ai/' + path, {...options, headers: {
    Authorization: session.token, ...options?.headers,
  }});
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw Error(data.message || 'Character request failed. Check usage before retrying.');
  }
  return response;
}
function changeVoicePath() {
  activeCharacter = characterMode() && conversions.has(characterKey()) ? characterKey() : null;
  message('character-status', '');
  $('character-demo').pause();
  $('character-demo').hidden = true;
  changeTreatment();
}
$('local-path').addEventListener('change', changeVoicePath);
$('character-path').addEventListener('change', changeVoicePath);
$('character').addEventListener('change', () => {
  $('character-demo').pause();
  $('character-demo').hidden = true;
  changeVoicePath();
});
$('hear-demo').addEventListener('click', async () => {
  const id = $('character').value;
  try {
    if (!demos.has(id)) {
      const response = await characterRequest('demo/' + id);
      demos.set(id, URL.createObjectURL(await response.blob()));
    }
    if (!characterMode() || $('character').value !== id || recording) return;
    const player = $('character-demo');
    player.src = demos.get(id);
    player.hidden = false;
    await player.play();
  } catch (error) { message('character-status', error.message, true); }
});
$('convert').addEventListener('click', async () => {
  if ($('convert').disabled) return;
  busy = true; controls();
  const id = $('character').value, key = characterKey();
  try {
    if (!conversions.has(key)) {
      message('character-status', 'Converting your performance…');
      const body = originalWav;
      const response = await characterRequest('change/' + id, {method:'POST', headers:{'Content-Type':'audio/wav'}, body});
      const context = new AudioContext();
      try {
        const audio = await context.decodeAudioData(await response.arrayBuffer());
        if (!audio.duration || audio.duration > 30.1) throw Error('Converted audio exceeds the game’s duration limit.');
        conversions.set(key, audio);
      } finally { await context.close(); }
    }
    activeCharacter = key;
    await render();
    message('character-status', 'Character conversion saved for this take.');
  } catch (error) { message('character-status', error.message, true); }
  finally { busy = false; controls(); }
});
$('remove-character').addEventListener('click', () => { clearCharacter(); render(); });
$('remix').addEventListener('click', async () => {
  if ($('remix').disabled) return;
  busy = true; controls();
  const name = $('remix-role').selectedOptions[0].textContent;
  try {
    const response = await characterRequest('remix/' + $('remix-role').value, {method:'POST'});
    updateCast(await response.json());
    $('character').value = cast.find(item => item.name === name).id;
    $('character').dispatchEvent(new Event('change'));
    message('character-status', 'Remix saved. Play its demo for free.');
  } catch (error) { message('character-status', error.message, true); }
  finally { busy = false; controls(); }
});
if (session) loadAIStatus();
