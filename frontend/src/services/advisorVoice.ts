const MAX_SECONDS = 15;
const SAMPLE_RATE = 16_000;
const MAX_FILE_BYTES = 10 * 1024 * 1024;

export function recordingSupported() {
  return typeof navigator.mediaDevices?.getUserMedia === 'function' && typeof MediaRecorder !== 'undefined';
}

export async function recordVoice(signal: AbortSignal, onRecording: (finish: () => void) => void): Promise<Blob> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
  try {
    signal.throwIfAborted();
    const recorder = new MediaRecorder(stream);
    return await new Promise((resolve, reject) => {
      const chunks: Blob[] = [];
      const stop = () => { if (recorder.state === 'recording') recorder.stop(); };
      const handleAbort = () => { stop(); reject(signal.reason); };
      const timer = window.setTimeout(stop, MAX_SECONDS * 1000);
      const cleanup = () => {
        window.clearTimeout(timer);
        signal.removeEventListener('abort', handleAbort);
      };
      recorder.ondataavailable = ({ data }) => { if (data.size) chunks.push(data); };
      recorder.onstop = () => {
        cleanup();
        resolve(new Blob(chunks, { type: recorder.mimeType }));
      };
      recorder.onerror = () => { cleanup(); reject(new Error('audio-capture')); };
      signal.addEventListener('abort', handleAbort, { once: true });
      try { recorder.start(); onRecording(stop); }
      catch (error) { cleanup(); reject(error); }
    });
  } finally {
    stream.getTracks().forEach((track) => track.stop());
  }
}

export type AdvisorSpeechLanguage = 'mr' | 'en';

export async function transcribeOnDevice(
  file: Blob, language: AdvisorSpeechLanguage, signal: AbortSignal, onReady: () => void,
): Promise<string> {
  if (!file.size) throw new Error('no-speech');
  if (file.size > MAX_FILE_BYTES) throw new Error('audio-length');
  const context = new OfflineAudioContext(1, 1, SAMPLE_RATE);
  const decoded = await context.decodeAudioData(await file.arrayBuffer()).catch(() => { throw new Error('audio-format'); });
  if (decoded.duration > MAX_SECONDS + 1) throw new Error('audio-length');
  signal.throwIfAborted();

  const downmix = new OfflineAudioContext(1, Math.max(1, Math.round(decoded.duration * SAMPLE_RATE)), SAMPLE_RATE);
  const input = downmix.createBufferSource();
  input.buffer = decoded;
  input.connect(downmix.destination);
  input.start();
  const audio = (await downmix.startRendering()).getChannelData(0);
  signal.throwIfAborted();
  const rms = Math.sqrt(audio.reduce((sum, sample) => sum + sample * sample, 0) / audio.length);
  if (audio.length < SAMPLE_RATE / 4 || rms < 0.001) throw new Error('no-speech');

  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./advisorVoice.worker.ts', import.meta.url), { type: 'module' });
    const abort = () => { cleanup(); reject(signal.reason); };
    const fail = () => { cleanup(); reject(new Error('local-failed')); };
    const timer = window.setTimeout(fail, language === 'mr' ? 300_000 : 150_000);
    const cleanup = () => {
      window.clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      worker.terminate();
    };
    signal.addEventListener('abort', abort, { once: true });
    worker.onerror = fail;
    worker.onmessage = ({ data }) => {
      if (data.phase === 'transcribing') { onReady(); return; }
      cleanup();
      if (typeof data.text === 'string') resolve(data.text);
      else if (data.error === 'no-speech' || data.error === 'unreliable-transcript') reject(new Error(data.error));
      else reject(new Error('local-failed'));
    };
    worker.postMessage({ audio, language: language === 'mr' ? 'marathi' : 'english' }, [audio.buffer]);
  });
}
