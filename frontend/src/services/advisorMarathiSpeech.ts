import { mel_filter_bank, spectrogram, window_function } from '@huggingface/transformers';
import { env, InferenceSession, Tensor } from 'onnxruntime-web';

const MODEL_URL = 'https://huggingface.co/parismitaglobalsolutions/indicconformer-sherpa-onnx/resolve/9721eb71eea141fae0982cfcdb9dd2e3d4953c4a/';
const FFT_SIZE = 512;
const HOP_SIZE = 160;
const MEL_BINS = 80;

async function modelAsset(name: string) {
  const url = MODEL_URL + name;
  const cache = await globalThis.caches?.open('shetkarihit-marathi-speech').catch(() => undefined);
  const cached = await cache?.match(url).catch(() => undefined);
  if (cached) return cached;
  const response = await fetch(url, { credentials: 'omit' });
  if (!response.ok) throw new Error('Marathi model download failed');
  await cache?.put(url, response.clone()).catch(() => undefined);
  return response;
}

async function marathiFeatures(audio: Float32Array) {
  const emphasized = audio.map((sample, i) => sample - 0.97 * (audio[i - 1] ?? 0));
  const window = new Float64Array(FFT_SIZE);
  window.set(window_function(400, 'hann', { periodic: false }), (FFT_SIZE - 400) / 2);
  const filters = mel_filter_bank(FFT_SIZE / 2 + 1, MEL_BINS, 0, 8000, 16000, 'slaney', 'slaney');
  const frames = Math.floor(audio.length / HOP_SIZE);
  // Match NeMo's 16 kHz log-mel features and normalize each frequency bin over valid frames.
  const mel = await spectrogram(emphasized, window, FFT_SIZE, HOP_SIZE, {
    power: 2, pad_mode: 'constant', mel_filters: filters, log_mel: 'log',
    mel_floor: 0, mel_offset: 2 ** -24, max_num_frames: frames + 1,
  });
  const values = mel.data as Float32Array;
  for (let bin = 0; bin < MEL_BINS; bin++) {
    const row = values.subarray(bin * (frames + 1), (bin + 1) * (frames + 1));
    const valid = row.subarray(0, frames);
    const mean = valid.reduce((sum, value) => sum + value, 0) / frames;
    const variance = valid.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (frames - 1);
    const scale = Math.sqrt(variance) + 1e-5;
    row.set(valid.map(value => (value - mean) / scale));
    row[frames] = 0;
  }
  return {
    audio_signal: new Tensor('float32', values, [1, MEL_BINS, frames + 1]),
    length: new Tensor('int64', BigInt64Array.of(BigInt(frames)), [1]),
  };
}

export async function transcribeMarathi(audio: Float32Array, onReady: () => void) {
  env.wasm.numThreads = 1;
  const [model, vocabulary] = await Promise.all([
    modelAsset('mr/model.int8.onnx').then(response => response.arrayBuffer()),
    modelAsset('tokens.txt').then(response => response.text()),
  ]);
  const session = await InferenceSession.create(model, { executionProviders: ['wasm'] });
  onReady();
  const features = await marathiFeatures(audio);
  const { logprobs } = await session.run(features);
  const [, timeSteps, tokenCount] = logprobs.dims;
  const logits = logprobs.data as Float32Array;
  const tokens = new Map(vocabulary.trim().split(/\r?\n/).map(line => {
    const separator = line.lastIndexOf(' ');
    return [Number(line.slice(separator + 1)), line.slice(0, separator)];
  }));
  const frames = Number(features.length.data[0]);
  const validSteps = Math.min(timeSteps, Math.ceil(frames / 4));
  const pieces: string[] = [];
  let previous = -1;
  // CTC collapses adjacent equal tokens, with blank separating intentionally repeated tokens.
  for (let step = 0; step < validSteps; step++) {
    const offset = step * tokenCount;
    let best = 0;
    for (let token = 1; token < tokenCount; token++) {
      if (logits[offset + token] > logits[offset + best]) best = token;
    }
    const piece = tokens.get(best);
    if (best !== previous && piece && piece !== '<blk>' && piece !== '<unk>') pieces.push(piece);
    previous = best;
  }
  return pieces.join('').replace(/▁/g, ' ').trim();
}
