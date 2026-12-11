export function hasTranscriptLoop(text: string) {
  const compact = text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
  // Check fragments as well as words because a decoder loop can join all repetitions.
  return [...compact.matchAll(/(.{1,32}?)\1{4,}/gu)].some(([run]) =>
    run.length >= 15 && run.length * 2 >= compact.length);
}
