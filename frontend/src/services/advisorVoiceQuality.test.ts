import { describe, expect, it } from 'vitest';
import { hasTranscriptLoop } from './advisorVoiceQuality';

describe('advisor transcription quality', () => {
  it('rejects the joined syllable loop produced for a WhatsApp recording', () => {
    expect(hasTranscriptLoop('Akaada' + 'bara'.repeat(40))).toBe(true);
  });

  it('rejects repeated words in Marathi', () => {
    expect(hasTranscriptLoop('कापूस, '.repeat(8))).toBe(true);
  });

  it('allows normal repetition in a question', () => {
    expect(hasTranscriptLoop('आज कापसाचा भाव किती आहे? उद्या कापसाचा भाव किती असेल?')).toBe(false);
  });
});
