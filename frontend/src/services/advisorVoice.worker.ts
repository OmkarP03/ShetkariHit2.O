import { env, pipeline } from '@huggingface/transformers';
import { transcribeMarathi } from './advisorMarathiSpeech';
import { hasTranscriptLoop } from './advisorVoiceQuality';

env.allowLocalModels = false;
if (env.backends.onnx.wasm) env.backends.onnx.wasm.numThreads = 1;
async function transcribeEnglish(audio: Float32Array, onReady: () => void) {
  const recognizer = await pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny', {
    device: 'wasm', dtype: 'q8', revision: 'e5ff7c06a3f1b0c44723da3a49509e2d5dca72dd',
  });
  onReady();
  const output = await recognizer(audio, {
    language: 'english', task: 'transcribe', no_repeat_ngram_size: 5, max_new_tokens: 160,
  });
  return (Array.isArray(output) ? output[0]?.text : output.text)?.trim();
}

self.onmessage = async ({ data }: MessageEvent<{ audio: Float32Array; language: 'marathi' | 'english' }>) => {
  try {
    const transcribe = data.language === 'marathi' ? transcribeMarathi : transcribeEnglish;
    const text = await transcribe(data.audio, () => self.postMessage({ phase: 'transcribing' }));
    if (!text || !/\p{L}/u.test(text)) self.postMessage({ error: 'no-speech' });
    else if (hasTranscriptLoop(text)) self.postMessage({ error: 'unreliable-transcript' });
    else self.postMessage({ text });
  } catch {
    self.postMessage({ error: 'local-failed' });
  }
};
