/**
 * Optional spoken tips (default off). Only voices that run on the device
 * (localService) are used: a network voice would send the text elsewhere.
 */
export function speakTip(text: string): boolean {
  if (typeof speechSynthesis === 'undefined') return false;
  const voices = speechSynthesis.getVoices().filter((v) => v.localService && /^nl/i.test(v.lang));
  if (!voices.length) return false;
  const u = new SpeechSynthesisUtterance(text.replace(/\*/g, ''));
  u.voice = voices[0];
  u.lang = voices[0].lang;
  u.rate = 1;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
  return true;
}
