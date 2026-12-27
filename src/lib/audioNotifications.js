export const AUDIO_NOTIFICATION_EVENT = "wajeeh:audio-notification";

const SEQUENCES = Object.freeze({
  complete: Object.freeze([
    Object.freeze({ frequency: 523.25, offset: 0, duration: 0.14 }),
    Object.freeze({ frequency: 659.25, offset: 0.14, duration: 0.14 }),
    Object.freeze({ frequency: 783.99, offset: 0.28, duration: 0.2 }),
  ]),
  attention: Object.freeze([
    Object.freeze({ frequency: 783.99, offset: 0, duration: 0.12 }),
    Object.freeze({ frequency: 587.33, offset: 0.16, duration: 0.12 }),
    Object.freeze({ frequency: 783.99, offset: 0.32, duration: 0.15 }),
  ]),
});

let audioContext;

export function getAudioNotificationSequence(type) {
  const sequence = SEQUENCES[type];
  return sequence ? sequence.map((note) => ({ ...note })) : null;
}

// Call from a real user gesture. The shared context stays unlocked for later
// async generation events, which browsers would otherwise silence as autoplay.
export async function unlockAudioNotifications() {
  if (typeof window === "undefined") return false;
  const AudioContextConstructor = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextConstructor) return false;

  try {
    audioContext ??= new AudioContextConstructor();
    if (audioContext.state !== "running") await audioContext.resume();
    return audioContext.state === "running";
  } catch {
    return false;
  }
}

export function playAudioNotification(type) {
  const sequence = getAudioNotificationSequence(type);
  if (!sequence || !audioContext || audioContext.state !== "running") return false;

  try {
    const startAt = audioContext.currentTime;
    for (const note of sequence) {
      const start = startAt + note.offset;
      const oscillator = audioContext.createOscillator();
      const gain = audioContext.createGain();
      oscillator.type = "sine";
      oscillator.frequency.setValueAtTime(note.frequency, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.045, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + note.duration);
      oscillator.connect(gain);
      gain.connect(audioContext.destination);
      oscillator.start(start);
      oscillator.stop(start + note.duration + 0.02);
    }
    return true;
  } catch {
    return false;
  }
}

export function notifyAudioNotification(type) {
  if (typeof window === "undefined" || !getAudioNotificationSequence(type)) return;
  window.dispatchEvent(new CustomEvent(AUDIO_NOTIFICATION_EVENT, { detail: { type } }));
}
