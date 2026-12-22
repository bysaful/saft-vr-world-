// Global shared state preserved across Lobby <-> Facility transitions

export const SKIN_PALETTE = [
  { name: 'Синий GILLA', color: 0x2980e6 },
  { name: 'Алый',        color: 0xdb2429 },
  { name: 'Токсик',      color: 0x33cc3d },
  { name: 'Золото',      color: 0xf2bd1f },
  { name: 'Оранжевый',   color: 0xf26b14 },
  { name: 'Фиолетовый',  color: 0x8f33e0 },
  { name: 'Неон Циан',   color: 0x14d1f0 },
  { name: 'Розовый',     color: 0xf057ad },
  { name: 'Белый',       color: 0xebf0f7 },
  { name: 'Чёрный SAFT', color: 0x171a21 },
];

export const GameState = {
  currentScene: 'lobby', // 'lobby' | 'facility'
  skinIndex: 0,
  coneEnabled: false,
  isMonsterMode: false,
  recordedVoiceBuffer: null, // Web Audio AudioBuffer recorded from player mic
  gillasKilled: 0,
  chipsBroken: 0,
  listeners: {
    skin: [],
    monsterMode: [],
    stats: [],
  },

  getSkin() {
    return SKIN_PALETTE[this.skinIndex] || SKIN_PALETTE[0];
  },

  setSkin(idx) {
    this.skinIndex = Math.max(0, Math.min(SKIN_PALETTE.length - 1, idx));
    const sk = this.getSkin();
    for (const fn of this.listeners.skin) fn(sk, this.skinIndex);
  },

  cycleSkin() {
    this.setSkin((this.skinIndex + 1) % SKIN_PALETTE.length);
  },

  toggleCone() {
    this.coneEnabled = !this.coneEnabled;
    const sk = this.getSkin();
    for (const fn of this.listeners.skin) fn(sk, this.skinIndex);
  },

  setMonsterMode(enabled) {
    if (this.isMonsterMode === enabled) return;
    this.isMonsterMode = enabled;
    for (const fn of this.listeners.monsterMode) fn(enabled);
  },

  toggleMonsterMode() {
    this.setMonsterMode(!this.isMonsterMode);
  },

  notifyStats() {
    for (const fn of this.listeners.stats) fn();
  },

  on(type, fn) {
    if (this.listeners[type]) this.listeners[type].push(fn);
  }
};
