(() => {
  'use strict';

  // Zero-dependency Web Audio synthesizer:
  // 1. Cozy fireplace low rumble + stochastic wood crackle (with stoke boost)
  // 2. Gentle celesta / music-box playing "Silent Night" & "We Wish You a Merry Christmas"
  // 3. Soft sparkle chime on gift open / tree touch

  const MELODY = [
    // Silent Night (opening phrase, gentle lullaby feel)
    { freq: 392.0, dur: 0.75 }, // G4
    { freq: 440.0, dur: 0.25 }, // A4
    { freq: 392.0, dur: 0.5 },  // G4
    { freq: 329.63, dur: 1.5 }, // E4
    { freq: 392.0, dur: 0.75 }, // G4
    { freq: 440.0, dur: 0.25 }, // A4
    { freq: 392.0, dur: 0.5 },  // G4
    { freq: 329.63, dur: 1.5 }, // E4
    { freq: 587.33, dur: 1.0 }, // D5
    { freq: 587.33, dur: 0.5 }, // D5
    { freq: 493.88, dur: 1.5 }, // B4
    { freq: 523.25, dur: 1.0 }, // C5
    { freq: 523.25, dur: 0.5 }, // C5
    { freq: 392.0, dur: 1.5 },  // G4
    { freq: 440.0, dur: 1.0 },  // A4
    { freq: 440.0, dur: 0.5 },  // A4
    { freq: 523.25, dur: 0.75 }, // C5
    { freq: 493.88, dur: 0.25 }, // B4
    { freq: 440.0, dur: 0.5 },  // A4
    { freq: 392.0, dur: 0.75 }, // G4
    { freq: 440.0, dur: 0.25 }, // A4
    { freq: 392.0, dur: 0.5 },  // G4
    { freq: 329.63, dur: 1.6 }, // E4
    { freq: 0, dur: 0.8 }       // gentle pause
  ];

  class CozyAudioEngine {
    constructor() {
      this.ctx = null;
      this.masterGain = null;
      this.fireGain = null;
      this.running = false;
      this.melodyIndex = 0;
      this.melodyTimer = null;
      this.crackleTimer = null;
      this.suspendTimer = null;
      this.transientTimers = new Set();
      this.crackleIntensity = 1;
    }

    _setTransientTimeout(fn, delay) {
      const id = setTimeout(() => {
        this.transientTimers.delete(id);
        fn();
      }, delay);
      this.transientTimers.add(id);
      return id;
    }

    _clearTransientTimers() {
      for (const id of this.transientTimers) {
        clearTimeout(id);
      }
      this.transientTimers.clear();
    }

    toggle() {
      if (this.running) {
        this.stop();
        return false;
      }
      this.start();
      return true;
    }

    start() {
      if (this.running) return;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      clearTimeout(this.suspendTimer);
      this._clearTransientTimers();

      if (!this.ctx) {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.001;
        this.masterGain.connect(this.ctx.destination);
        this._setupFireplaceBed();
      }

      if (this.ctx.state === 'suspended') {
        this.ctx.resume();
      }

      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(0.65, now, 0.35);
      this.running = true;

      this._scheduleNextNote();
      this._scheduleNextCrackle();
    }

    stop() {
      if (!this.running || !this.ctx) return;
      this.running = false;
      clearTimeout(this.melodyTimer);
      clearTimeout(this.crackleTimer);
      this._clearTransientTimers();
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(0.0001, now, 0.18);
      clearTimeout(this.suspendTimer);
      this.suspendTimer = setTimeout(() => {
        if (!this.running && this.ctx && this.ctx.state === 'running') {
          this.ctx.suspend();
        }
      }, 450);
    }

    boostCrackle() {
      if (!this.running || !this.ctx) return;
      this.crackleIntensity = 2.4;
      // Play an immediate burst of warm wood pops
      for (let i = 0; i < 4; i++) {
        this._setTransientTimeout(() => {
          if (this.running) this._playCracklePop(0.18 + Math.random() * 0.14);
        }, i * 75 + Math.random() * 50);
      }
      this._setTransientTimeout(() => {
        this.crackleIntensity = 1;
      }, 2600);
    }

    playChime() {
      if (!this.running || !this.ctx) return;
      const notes = [659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        this._setTransientTimeout(() => {
          if (this.running) this._playMusicBoxTone(freq, 0.7, 0.12);
        }, idx * 75);
      });
    }

    _setupFireplaceBed() {
      // Filtered brown noise for cozy warm fireplace rumble
      const bufferSize = this.ctx.sampleRate * 3;
      const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        data[i] = (lastOut + 0.02 * white) / 1.02;
        lastOut = data[i];
        data[i] *= 2.8;
      }

      const noise = this.ctx.createBufferSource();
      noise.buffer = buffer;
      noise.loop = true;

      const lowpass = this.ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 260;

      this.fireGain = this.ctx.createGain();
      this.fireGain.gain.value = 0.26;

      noise.connect(lowpass);
      lowpass.connect(this.fireGain);
      this.fireGain.connect(this.masterGain);
      noise.start();
    }

    _scheduleNextCrackle() {
      if (!this.running) return;
      const baseDelay = (140 + Math.random() * 520) / this.crackleIntensity;
      this.crackleTimer = setTimeout(() => {
        if (!this.running) return;
        this._playCracklePop((0.06 + Math.random() * 0.11) * Math.min(this.crackleIntensity, 1.8));
        this._scheduleNextCrackle();
      }, baseDelay);
    }

    _playCracklePop(volume) {
      const ctx = this.ctx;
      const now = ctx.currentTime;
      const len = Math.floor(ctx.sampleRate * (0.012 + Math.random() * 0.022));
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const ch = buf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        const env = Math.pow(1 - i / len, 2.5);
        ch[i] = (Math.random() * 2 - 1) * env;
      }

      const src = ctx.createBufferSource();
      src.buffer = buf;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1400 + Math.random() * 2600;
      bp.Q.value = 2.2;

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);

      src.connect(bp);
      bp.connect(gain);
      gain.connect(this.masterGain);
      src.start(now);
    }

    _scheduleNextNote() {
      if (!this.running) return;
      const note = MELODY[this.melodyIndex];
      this.melodyIndex = (this.melodyIndex + 1) % MELODY.length;

      if (note.freq > 0) {
        this._playMusicBoxTone(note.freq, note.dur * 1.35, 0.11);
      }

      this.melodyTimer = setTimeout(() => {
        this._scheduleNextNote();
      }, note.dur * 640);
    }

    _playMusicBoxTone(freq, decaySec, peakGain) {
      const ctx = this.ctx;
      const now = ctx.currentTime;

      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      osc1.type = 'sine';
      osc2.type = 'triangle';
      osc1.frequency.setValueAtTime(freq, now);
      osc2.frequency.setValueAtTime(freq * 2, now); // soft music-box overtone

      const g1 = ctx.createGain();
      const g2 = ctx.createGain();
      g1.gain.setValueAtTime(0.0001, now);
      g1.gain.linearRampToValueAtTime(peakGain, now + 0.014);
      g1.gain.exponentialRampToValueAtTime(0.0001, now + decaySec);

      g2.gain.setValueAtTime(0.0001, now);
      g2.gain.linearRampToValueAtTime(peakGain * 0.22, now + 0.01);
      g2.gain.exponentialRampToValueAtTime(0.0001, now + decaySec * 0.45);

      osc1.connect(g1);
      osc2.connect(g2);
      g1.connect(this.masterGain);
      g2.connect(this.masterGain);

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + decaySec + 0.05);
      osc2.stop(now + decaySec + 0.05);
    }
  }

  window.CozyAudioEngine = CozyAudioEngine;
})();
