// Local voice-note capture only. No network, upload, or permission on import.
export const VOICE_LIMIT_MS = 60_000;
export const VOICE_MAX_BYTES = 2 * 1024 * 1024;
export const voiceMimeTypes = Object.freeze(['audio/webm;codecs=opus','audio/mp4','audio/ogg;codecs=opus','audio/webm','audio/ogg']);
export function preferredVoiceMime(Recorder) {
  return voiceMimeTypes.find(type => Recorder?.isTypeSupported?.(type)) || '';
}
export function remainingVoiceSeconds(start, now) {
  return Math.max(0, Math.min(60, Math.ceil((VOICE_LIMIT_MS - (now - start)) / 1000)));
}
export function voiceComposerMode(text, hasPhoto, state='idle') {
  if (state !== 'idle') return state;
  return String(text ?? '').trim() || hasPhoto ? 'send' : 'mic';
}
function stopTracks(stream) {
  for (const track of stream?.getTracks?.() || []) track.stop();
}
export function createVoiceRecorder({
  mediaDevices = globalThis.navigator?.mediaDevices,
  Recorder = globalThis.MediaRecorder,
  now = () => performance.now(),
  onChange = () => {},
  onError = () => {},
  onPreview = () => {},
  onStream = () => {},
} = {}) {
  let state = 'idle', generation = 0, stream, recorder, timer, deadline, started, chunks = [], bytes = 0;
  const supported = Boolean(mediaDevices?.getUserMedia && Recorder && preferredVoiceMime(Recorder));
  function transition(next, seconds=60) { state = next; onChange({state, seconds}); }
  function clearTimers() { clearInterval(timer); clearTimeout(deadline); timer = deadline = undefined; }
  // Meter observes the same capture stream, never requests another microphone.
  function notifyStream(value){try{onStream(value);}catch{/* Visualization must not break recording. */}}
  function releaseStream(){if(stream){const current=stream;stream=undefined;notifyStream(null);stopTracks(current);}}
  function reset() {
    generation++;
    clearTimers();
    const current = recorder; recorder = undefined;
    if (current && current.state !== 'inactive') { try { current.stop(); } catch {} }
    releaseStream(); chunks = []; bytes = 0;
    transition('idle');
  }
  function fail(message) { reset(); onError(message); }
  function stop() {
    if (state !== 'recording') return;
    clearTimers();
    transition('stopping', remainingVoiceSeconds(started, now()));
    try { recorder.stop(); } catch { fail('Could not finish recording. Please try again.'); }
    releaseStream();
  }
  async function start() {
    if (state !== 'idle') return;
    if (!supported) { onError('Voice recording is not supported in this browser.'); return; }
    const token = ++generation;
    transition('requesting');
    try {
      const acquired = await mediaDevices.getUserMedia({audio: true, video: false});
      if (token !== generation) { stopTracks(acquired); return; }
      stream = acquired;
      recorder = new Recorder(stream, {mimeType: preferredVoiceMime(Recorder), audioBitsPerSecond: 32000});
      const current = recorder;
      chunks = []; bytes = 0;
      current.ondataavailable = event => {
        if (token !== generation || !event.data?.size) return;
        bytes += event.data.size;
        if (bytes > VOICE_MAX_BYTES) { fail('Voice message is too large. Try a shorter recording.'); return; }
        chunks.push(event.data);
      };
      current.onerror = () => { if (token === generation) fail('Recording failed. Please try again.'); };
      current.onstop = () => {
        if (token !== generation) return;
        clearTimers(); releaseStream(); recorder = undefined;
        const durationMs = Math.min(VOICE_LIMIT_MS, Math.max(0, Math.round(now() - started)));
        const mime = (current.mimeType || chunks[0]?.type || '').split(';')[0];
        const blob = new Blob(chunks, {type: mime});
        chunks = []; bytes = 0;
        if (!['audio/webm','audio/mp4','audio/ogg'].includes(mime) || !blob.size || blob.size > VOICE_MAX_BYTES) {
          fail('No valid recording was captured. Please try again.'); return;
        }
        transition('preview', remainingVoiceSeconds(started, now()));
        onPreview({blob, durationMs, mime});
      };
      current.start(250);
      started = now();
      transition('recording');
      notifyStream(stream);
      timer = setInterval(() => {
        if (token !== generation || state !== 'recording') return;
        const seconds = remainingVoiceSeconds(started, now());
        if (!seconds) stop(); else onChange({state, seconds});
      }, 100);
      deadline = setTimeout(stop, VOICE_LIMIT_MS);
    } catch {
      if (token === generation) fail('Microphone access or recording is unavailable. Check permissions and try again.');
    }
  }
  return {supported, start, stop, cancel: reset, dispose: reset, get state() { return state; }};
}
