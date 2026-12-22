// Live Microphone Capture, Mouth Lip-Sync, Tape Recording & Monster Hearing Event Bus
import { GameState } from './state.js';
import { SoundFX } from './audio.js';

export const HEARING_THRESHOLD = 0.16;

class MicManager {
  constructor() {
    this.micLevel = 0;
    this.mouthOpen = 0;
    this.isRecording = false;
    this.simulatedTalk = false;
    this.micGranted = false;

    this._stream = null;
    this._analyser = null;
    this._timeData = null;
    this._recorder = null;
    this._chunks = [];
    this._listeners = [];
    this._alertCd = 0;
    this._simT = 0;
  }

  async enableMicrophone() {
    if (this.micGranted) return true;
    try {
      SoundFX.init();
      this._stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      const src = SoundFX.ctx.createMediaStreamSource(this._stream);
      this._analyser = SoundFX.ctx.createAnalyser();
      this._analyser.fftSize = 512;
      this._timeData = new Float32Array(this._analyser.fftSize);
      src.connect(this._analyser);
      this.micGranted = true;
      return true;
    } catch (err) {
      console.warn('[SAFTY MIC] Микрофон недоступен, используйте кнопку [V] / ГОВОРИТЬ:', err.message);
      this.micGranted = false;
      return false;
    }
  }

  onNoise(fn) {
    this._listeners.push(fn);
  }

  emitNoise(pos, loudness, tag = 'noise') {
    for (const fn of this._listeners) fn(pos, loudness, tag);
  }

  startRecording() {
    if (!this._stream || typeof MediaRecorder === 'undefined') {
      this.isRecording = true;
      return false;
    }
    this._chunks = [];
    try {
      this._recorder = new MediaRecorder(this._stream);
      this._recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) this._chunks.push(e.data);
      };
      this._recorder.onstop = async () => {
        if (this._chunks.length === 0) return;
        const blob = new Blob(this._chunks, { type: this._recorder.mimeType || 'audio/webm' });
        try {
          const arrBuf = await blob.arrayBuffer();
          SoundFX.init();
          GameState.recordedVoiceBuffer = await SoundFX.ctx.decodeAudioData(arrBuf);
        } catch (decodeErr) {
          console.warn('[SAFTY MIC] Decode error:', decodeErr);
        }
      };
      this._recorder.start();
      this.isRecording = true;
      return true;
    } catch (e) {
      this.isRecording = false;
      return false;
    }
  }

  stopRecording() {
    if (this._recorder && this._recorder.state !== 'inactive') {
      this._recorder.stop();
    }
    this.isRecording = false;
  }

  update(dt, playerPos) {
    this._alertCd = Math.max(0, this._alertCd - dt);
    let raw = 0;

    if (this._analyser && this._timeData) {
      this._analyser.getFloatTimeDomainData(this._timeData);
      let sum = 0;
      for (let i = 0; i < this._timeData.length; i++) sum += this._timeData[i] * this._timeData[i];
      raw = Math.sqrt(sum / this._timeData.length) * 6.5;
    }

    if (this.simulatedTalk) {
      this._simT += dt * 18.0;
      raw = Math.max(raw, 0.65 + 0.25 * Math.sin(this._simT) + 0.1 * Math.sin(this._simT * 2.7));
    }

    const lerpK = Math.min(1.0, dt * 16.0);
    this.micLevel += (Math.min(1.0, raw) - this.micLevel) * lerpK;
    this.mouthOpen = Math.max(0, Math.min(1.0, (this.micLevel - 0.05) * 1.55));

    const badge = document.getElementById('mic-badge');
    if (badge) {
      if (this.micLevel >= HEARING_THRESHOLD) {
        badge.textContent = 'MIC: СЛЫШНО!';
        badge.classList.add('loud');
      } else {
        badge.textContent = this.micGranted ? 'MIC: ТИХО' : 'MIC: [V] / ГОВОРИТЬ';
        badge.classList.remove('loud');
      }
    }

    if (this.micLevel >= HEARING_THRESHOLD && this._alertCd <= 0 && playerPos) {
      this._alertCd = 0.48;
      this.emitNoise(playerPos.clone(), Math.min(1.2, this.micLevel * 1.25), 'player_voice');
    }
  }
}

export const MicSystem = new MicManager();
