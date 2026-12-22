// Procedural Web Audio API synthesizer for SAFTY VR 0.1 Test
// Works natively in Meta Quest 3S Browser, Chrome Desktop, and POCO F6 Mobile!

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.humStarted = false;
    this.noiseBuf = null;
  }

  init() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.78;
      this.master.connect(this.ctx.destination);
      this._buildNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
    if (!this.humStarted) {
      this.startFacilityHum();
    }
  }

  _buildNoiseBuffer() {
    const len = this.ctx.sampleRate * 1.5;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
  }

  _distAtten(pos, listenerPos, maxDist = 28) {
    if (!pos || !listenerPos) return 1.0;
    const dx = pos.x - listenerPos.x;
    const dy = pos.y - listenerPos.y;
    const dz = pos.z - listenerPos.z;
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
    return Math.max(0.0, 1.0 - d / maxDist);
  }

  startFacilityHum() {
    if (!this.ctx || this.humStarted) return;
    this.humStarted = true;
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.value = 55;
    osc2.type = 'triangle';
    osc2.frequency.value = 110;
    g.gain.value = 0.032;
    osc1.connect(g);
    osc2.connect(g);
    g.connect(this.master);
    osc1.start();
    osc2.start();
  }

  playSlap(strength = 0.7, surface = 'stone') {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    const baseHz = surface === 'metal' ? 320 : (surface === 'flesh' ? 120 : 210);
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(baseHz * (0.9 + Math.random() * 0.2), now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.09);
    g.gain.setValueAtTime(0.28 * strength, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.10);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  playClick(pitch = 920) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 1.35, now + 0.05);
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  playSpawn() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(720, now + 0.22);
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  playChirp(pos, listenerPos) {
    if (!this.ctx) return;
    const att = this._distAtten(pos, listenerPos, 24);
    if (att <= 0.02) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    const base = 360 + Math.random() * 140;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.linearRampToValueAtTime(base + 190, now + 0.09);
    osc.frequency.linearRampToValueAtTime(base - 40, now + 0.18);
    g.gain.setValueAtTime(0.16 * att, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.20);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  playSkullCrack() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(1400, now);
    filt.frequency.exponentialRampToValueAtTime(260, now + 0.22);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.65, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    src.connect(filt);
    filt.connect(g);
    g.connect(this.master);
    src.start(now);
    src.stop(now + 0.26);
    this.playSlap(1.0, 'flesh');
  }

  playFleshRip() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.Q.value = 3.0;
    filt.frequency.setValueAtTime(420, now);
    filt.frequency.linearRampToValueAtTime(980, now + 0.14);
    filt.frequency.exponentialRampToValueAtTime(220, now + 0.30);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.55, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.32);
    src.connect(filt);
    filt.connect(g);
    g.connect(this.master);
    src.start(now);
    src.stop(now + 0.34);
  }

  playChipVoice(pos, listenerPos) {
    if (!this.ctx) return;
    const att = this._distAtten(pos, listenerPos, 18);
    if (att <= 0.02) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'square';
    const base = 360 + Math.random() * 240;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.setValueAtTime(base * 1.45, now + 0.08);
    osc.frequency.setValueAtTime(base * 0.78, now + 0.16);
    osc.frequency.setValueAtTime(base * 1.25, now + 0.24);
    g.gain.setValueAtTime(0.14 * att, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.36);
  }

  playChipBreak() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(980, now);
    osc.frequency.exponentialRampToValueAtTime(65, now + 0.40);
    g.gain.setValueAtTime(0.35, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.44);
    this.playSkullCrack();
  }

  playMonsterStep(pos, listenerPos) {
    if (!this.ctx) return;
    const att = this._distAtten(pos, listenerPos, 30);
    if (att <= 0.02) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(92, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.16);
    g.gain.setValueAtTime(0.55 * att, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.20);
  }

  playMonsterRoar(pos, listenerPos) {
    if (!this.ctx) return;
    const att = this._distAtten(pos, listenerPos, 36);
    if (att <= 0.02) return;
    const now = this.ctx.currentTime;
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const shaper = this.ctx.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const x = (i * 2) / 256 - 1;
      curve[i] = Math.tanh(x * 4.5);
    }
    shaper.curve = curve;
    const g = this.ctx.createGain();
    osc1.type = 'sawtooth';
    osc2.type = 'square';
    osc1.frequency.setValueAtTime(125, now);
    osc1.frequency.exponentialRampToValueAtTime(62, now + 0.78);
    osc2.frequency.setValueAtTime(340, now);
    osc2.frequency.exponentialRampToValueAtTime(140, now + 0.78);
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.45 * att, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.82);
    osc1.connect(shaper);
    osc2.connect(shaper);
    shaper.connect(g);
    g.connect(this.master);
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.85);
    osc2.stop(now + 0.85);
  }

  playDoorSlide(pos, listenerPos) {
    if (!this.ctx) return;
    const att = this._distAtten(pos, listenerPos, 28);
    if (att <= 0.02) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(220, now);
    filt.frequency.linearRampToValueAtTime(480, now + 0.45);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.28 * att, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
    src.connect(filt);
    filt.connect(g);
    g.connect(this.master);
    src.start(now);
    src.stop(now + 0.55);
  }

  playDoorBang(pos, listenerPos) {
    if (!this.ctx) return;
    const att = this._distAtten(pos, listenerPos, 34);
    if (att <= 0.02) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.34);
    g.gain.setValueAtTime(0.75 * att, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.40);
    this.playSkullCrack();
  }

  playTapeLog(seedHz = 260) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(980, now);
    osc.frequency.setValueAtTime(seedHz, now + 0.12);
    for (let k = 1; k <= 10; k++) {
      osc.frequency.setValueAtTime(seedHz * (0.8 + ((k * 37) % 10) * 0.07), now + 0.12 + k * 0.20);
    }
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = 650;
    g.gain.setValueAtTime(0.14, now);
    g.gain.setValueAtTime(0.14, now + 2.1);
    g.gain.exponentialRampToValueAtTime(0.001, now + 2.35);
    osc.connect(filt);
    filt.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 2.4);
  }

  playRecordedBuffer(audioBuffer, pos, listenerPos) {
    if (!this.ctx || !audioBuffer) return false;
    const att = this._distAtten(pos, listenerPos, 32);
    const src = this.ctx.createBufferSource();
    src.buffer = audioBuffer;
    const g = this.ctx.createGain();
    g.gain.value = Math.max(0.25, att * 1.15);
    src.connect(g);
    g.connect(this.master);
    src.start();
    return true;
  }
}

export const SoundFX = new SoundEngine();
