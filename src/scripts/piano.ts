// src/scripts/piano.ts
// The playable keyboard of <InteractivePiano>. The keys in the markup are the only list of notes:
// each carries its frequency and, in the middle octave, the letter that plays it.
import { readString, writeString } from './store';

/** 'off' once the reader has turned the letter keys off. A preference, not part of a backup. */
const SHORTCUTS = 'cp-piano-shortcuts';
let shortcuts = readString(SHORTCUTS) !== 'off';
let audio: AudioContext | undefined;

/** A triangle fundamental plus a quiet sine octave, with a fast attack and a ~1.2s decay. */
function sound(frequency: number): void {
  try {
    audio ??= new AudioContext();
    if (audio.state !== 'running') audio.resume();
    const now = audio.currentTime;

    const master = audio.createGain();
    master.gain.setValueAtTime(0, now);
    master.gain.linearRampToValueAtTime(0.6, now + 0.008);
    master.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);
    master.connect(audio.destination);

    const voices: [OscillatorType, number, number][] = [['triangle', frequency, 0.5], ['sine', frequency * 2, 0.15]];
    for (const [type, hz, level] of voices) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(hz, now);
      gain.gain.setValueAtTime(level, now);
      osc.connect(gain).connect(master);
      osc.start(now);
      osc.stop(now + 1.25);
    }
  } catch (error) {
    console.warn('AudioContext setup failed:', error);
  }
}

/** Sounds a key and lights it; with `holdMs` it releases by itself. */
function play(key: HTMLElement, holdMs?: number): void {
  sound(Number(key.dataset.freq));
  key.classList.add('pressed');
  if (holdMs) setTimeout(() => key.classList.remove('pressed'), holdMs);
}

const keyAt = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLElement>('.piano-key') : null);

for (const keyboard of document.querySelectorAll<HTMLElement>('.keyboard')) {
  /** A first touch, held back until the finger lifts: browsers allow no sound before that. */
  let waiting: HTMLElement | null = null;

  keyboard.addEventListener('pointerdown', (event) => {
    const key = keyAt(event.target);
    if (!key || event.button !== 0) return;
    if (event.pointerType !== 'mouse' && audio?.state !== 'running') waiting = key;
    else play(key, 150);
  });
  keyboard.addEventListener('pointerup', () => {
    if (waiting) play(waiting, 150);
    waiting = null;
  });
  // The finger turned into a scroll: nothing was meant to sound.
  keyboard.addEventListener('pointercancel', () => (waiting = null));

  // Enter, Space and screen readers click without a pointer (`detail` is then 0).
  keyboard.addEventListener('click', (event) => {
    const key = keyAt(event.target);
    if (key && event.detail === 0) play(key, 150);
  });

  // One tab stop for the whole keyboard; the arrow keys move along it.
  keyboard.addEventListener('keydown', (event) => {
    const keys = [...keyboard.querySelectorAll<HTMLElement>('.piano-key')].filter((key) => key.offsetParent);
    const at = keys.indexOf(document.activeElement as HTMLElement);
    const moves: Record<string, number | undefined> = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: keys.length - 1 };
    const to = moves[event.key];
    if (at < 0 || to === undefined) return;
    event.preventDefault();
    const next = keys[Math.min(Math.max(to, 0), keys.length - 1)];
    keyboard.querySelectorAll<HTMLElement>('.piano-key').forEach((key) => (key.tabIndex = key === next ? 0 : -1));
    next.focus();
  });
}

// ---------- Letter keys ----------

/** Never while typing somewhere (the search box included) or using a browser shortcut. */
const isTyping = (event: KeyboardEvent) =>
  event.ctrlKey || event.metaKey || event.altKey || !!document.querySelector('dialog[open]') ||
  (event.target instanceof HTMLElement && event.target.matches('input:not([type="checkbox"]), textarea, select, [contenteditable]'));

const keysFor = (letter: string) => (/^[a-z]$/.test(letter) ? [...document.querySelectorAll<HTMLElement>(`.piano-key[data-key="${letter}"]`)] : []);
const release = (keys: Iterable<HTMLElement>) => { for (const key of keys) key.classList.remove('pressed'); };

document.addEventListener('keydown', (event) => {
  if (!shortcuts || event.repeat || isTyping(event)) return;
  const [key, ...copies] = keysFor(event.key.toLowerCase());
  if (!key) return;
  play(key);
  for (const copy of copies) copy.classList.add('pressed');
});
document.addEventListener('keyup', (event) => release(keysFor(event.key.toLowerCase())));
// The key-up goes to another window if focus leaves while a letter is held.
addEventListener('blur', () => release(document.querySelectorAll<HTMLElement>('.piano-key.pressed')));

for (const box of document.querySelectorAll<HTMLInputElement>('.piano-shortcuts input')) {
  box.checked = shortcuts;
  box.addEventListener('change', () => {
    shortcuts = box.checked;
    writeString(SHORTCUTS, shortcuts ? null : 'off');
  });
}

// ---------- The first chord ----------

for (const button of document.querySelectorAll<HTMLElement>('.intro-chord-block')) {
  const keyboard = button.closest('.piano-component');
  button.addEventListener('click', () => {
    for (const note of ['C4', 'E4', 'G4']) {
      const key = keyboard?.querySelector<HTMLElement>(`.piano-key[data-note="${note}"]`);
      if (key) play(key, 250);
    }
  });
  // A held Enter would otherwise play the chord dozens of times a second.
  button.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.repeat) event.preventDefault();
  });
}
