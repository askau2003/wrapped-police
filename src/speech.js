import { config } from './config.js';

// Discord reports "speaking" for any audio at all, so a click or a creaking chair looks like talking.
// Only sound that lasts MIN_SPEECH_MS without a break is passed on.
export function onSpeech(speaking, callback) {
  const pending = new Map();
  speaking.on('start', (userId) => {
    clearTimeout(pending.get(userId));
    pending.set(
      userId,
      setTimeout(() => {
        pending.delete(userId);
        callback(userId);
      }, config.minSpeechMs),
    );
  });
  speaking.on('end', (userId) => {
    clearTimeout(pending.get(userId));
    pending.delete(userId);
  });
}
