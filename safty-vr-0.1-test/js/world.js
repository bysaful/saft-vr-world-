import * as THREE from 'three';
import { GameState, SKIN_PALETTE } from './state.js';
import { LOBBY_COLLIDERS, FACILITY_COLLIDERS, FACILITY_DOORS } from './maps_data.js';
import { SoundFX } from './audio.js';
import { MicSystem } from './mic.js';

export function makeTextPlane(text, w, h, opts = {}) {
  const cw = opts.cw || 1024;
  const ch = opts.ch || Math.round(cw * (h / w));
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const draw = (title, bodyLines, accent = '#40d8ff') => {
    ctx.clearRect(0, 0, cw, ch);
    if (opts.bg !== 'transparent') {
      ctx.fillStyle = opts.bg || '#060c16';
      ctx.fillRect(0, 0, cw, ch);
      ctx.strokeStyle = opts.border || '#1e4268';
      ctx.lineWidth = 8;
      ctx.strokeRect(4, 4, cw - 8, ch - 8);
    }
    ctx.textBaseline = 'top';
    let y = opts.padY ?? 28;
    if (title) {
      ctx.font = `bold ${opts.titleSize || 44}px monospace`;
      ctx.fillStyle = accent;
      ctx.fillText(title, opts.padX ?? 34, y);
      y += (opts.titleSize || 44) + 18;
    }
    if (bodyLines) {
      ctx.font = `600 ${opts.bodySize || 29}px monospace`;
      ctx.fillStyle = opts.textColor || '#eaf3ff';
      const lines = Array.isArray(bodyLines) ? bodyLines : String(bodyLines).split('\n');
      for (const ln of lines) {
        ctx.fillText(ln, opts.padX ?? 34, y);
        y += (opts.bodySize || 29) + 10;
      }
    }
    tex.needsUpdate = true;
  };

  draw(opts.title || '', text, opts.accent || '#40d8ff');

  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    transparent: opts.bg === 'transparent',
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.userData.redraw = draw;
  return mesh;
}

export class TouchButton3D {
  constructor({ id, label, color, size, pos, rotY = 0, rotX = 0, wallLabel = false, onPress }) {
    this.id = id;
    this.baseColor = new THREE.Color(color);
    this.onPress = onPress;
    this.cooldown = 0;
    this.pressAnim = 0;

    this.group = new THREE.Group();
    this.group.position.set(pos[0], pos[1], pos[2]);
    this.group.rotation.set(rotX, rotY, 0);

    this.mat = new THREE.MeshStandardMaterial({
      color: this.baseColor,
      emissive: this.baseColor,
      emissiveIntensity: 0.35,
      roughness: 0.35,
      metalness: 0.15,
    });
    this.mesh = new THREE.Mesh(new THREE.BoxGeometry(size[0], size[1], size[2]), this.mat);
    this.mesh.userData.touchButton = this;
    this.group.add(this.mesh);

    if (label) {
      const lp = makeTextPlane(label, wallLabel ? size[0] * 0.92 : size[0] * 0.92, wallLabel ? size[1] * 0.82 : size[2] * 0.82, {
        cw: 384, bg: 'transparent', bodySize: 52, padX: 14, padY: 18, textColor: '#ffffff'
      });
      if (wallLabel) {
        lp.position.set(0, 0, size[2] * 0.5 + 0.005);
      } else {
        lp.rotation.x = -Math.PI / 2;
        lp.position.set(0, size[1] * 0.5 + 0.005, 0);
      }
      this.mesh.add(lp);
    }

    this.hitRadius = Math.max(size[0], size[1], size[2]) * 0.65;
  }

  setHighlight(active) {
    this.mat.emissiveIntensity = active ? 1.05 : 0.32;
  }

  press() {
    if (this.cooldown > 0) return false;
    this.cooldown = 0.28;
    this.pressAnim = 1.0;
    SoundFX.playClick();
    if (this.onPress) this.onPress(this.id);
    return true;
  }

  update(dt) {
    if (this.cooldown > 0) this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.pressAnim > 0) {
      this.pressAnim = Math.max(0, this.pressAnim - dt * 5.0);
      this.mesh.position.y = -0.02 * this.pressAnim;
      this.mat.emissiveIntensity = 0.35 + this.pressAnim * 1.1;
    }
  }
}

export class BlastDoor3D {
  constructor(def, parentGroup, buttonsList) {
    this.id = def.id;
    this.isOpen = def.startOpen;
    this.x = def.x;
    this.z = def.z;
    this.rotY = def.rotY;
    this.width = def.width;
    this.openY = 4.52;
    this.closedY = 1.50;
    this.shakeT = 0;
    this.bangCd = 0;

    this.group = new THREE.Group();
    this.group.position.set(def.x, 0, def.z);
    this.group.rotation.y = def.rotY;
    parentGroup.add(this.group);

    // Steel sliding slab
    this.panel = new THREE.Group();
    this.panel.position.y = this.isOpen ? this.openY : this.closedY;
    this.group.add(this.panel);

    const steelMat = new THREE.MeshStandardMaterial({ color: 0x323942, metalness: 0.65, roughness: 0.42 });
    const slab = new THREE.Mesh(new THREE.BoxGeometry(def.width, 3.0, 0.22), steelMat);
    this.panel.add(slab);

    const stripeMat = new THREE.MeshStandardMaterial({ color: 0xdca41a, roughness: 0.55 });
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(def.width * 0.96, 0.34, 0.25), stripeMat);
    stripe.position.y = -1.22;
    this.panel.add(stripe);

    // Status lamps & physical buttons on BOTH sides!
    this.lampMats = [];
    for (const side of [-1, 1]) {
      const btn = new TouchButton3D({
        id: `${def.id}_${side > 0 ? 'f' : 'b'}`,
        label: def.label || 'ДВЕРЬ',
        color: 0x26b55d,
        size: [0.28, 0.28, 0.12],
        pos: [def.width * 0.5 + 0.26, 1.32, side * 0.38],
        rotY: side > 0 ? 0 : Math.PI,
        wallLabel: true,
        onPress: () => this.toggle()
      });
      this.group.add(btn.group);
      buttonsList.push(btn);

      const lmat = new THREE.MeshStandardMaterial({ color: 0x24eb6b, emissive: 0x24eb6b, emissiveIntensity: 1.4 });
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.06), lmat);
      lamp.position.set(def.width * 0.5 + 0.26, 1.58, side * 0.35);
      this.group.add(lamp);
      this.lampMats.push(lmat);
    }

    // Dynamic world AABB collider for when door is closed!
    const isZ = Math.abs(Math.sin(def.rotY)) > 0.5;
    const hx = isZ ? 0.26 : def.width * 0.5;
    const hz = isZ ? def.width * 0.5 : 0.26;
    this.colliderBox = [def.x - hx, 0.0, def.z - hz, def.x + hx, 3.0, def.z + hz, 'door'];
    this._updateLamps();
  }

  toggle(listenerPos = null) {
    this.isOpen = !this.isOpen;
    SoundFX.playDoorSlide(this.group.position, listenerPos);
    MicSystem.emitNoise(new THREE.Vector3(this.x, 1.4, this.z), 0.85, 'door_slam');
    this._updateLamps();
  }

  _updateLamps() {
    const col = this.isOpen ? 0x24eb6b : 0xff2620;
    for (const m of this.lampMats) {
      m.color.setHex(col);
      m.emissive.setHex(col);
    }
  }

  bang(listenerPos) {
    if (this.isOpen || this.bangCd > 0) return;
    this.bangCd = 0.58;
    this.shakeT = 0.38;
    SoundFX.playDoorBang(this.group.position, listenerPos);
  }

  isBlocking() {
    return !this.isOpen || this.panel.position.y < 2.25;
  }

  update(dt) {
    if (this.bangCd > 0) this.bangCd = Math.max(0, this.bangCd - dt);
    const ty = this.isOpen ? this.openY : this.closedY;
    this.panel.position.y += (ty - this.panel.position.y) * Math.min(1, dt * 9.5);
    if (this.shakeT > 0) {
      this.shakeT = Math.max(0, this.shakeT - dt);
      this.panel.position.z = Math.sin(this.shakeT * 92) * 0.05 * (this.shakeT / 0.38);
    } else {
      this.panel.position.z = 0;
    }
  }
}

const LORE_TAPES = [
  {
    title: 'ЗАПИСЬ #01 // ЧИП SAFT-AI',
    hz: 260,
    text: '[КАССЕТА 01 — ЛАБОРАТОРИЯ]\nЧипы вживлены в мозг подопытных.\nБез чипа тело мгновенно гибнет,\nно динамик продолжает говорить,\nпока его не сломают...'
  },
  {
    title: 'ЗАПИСЬ #02 // ОБЪЕКТ-09',
    hz: 195,
    text: '[КАССЕТА 02 — ТРЕВОГА!]\nОн не похож на обычных Гилл...\nЧёрные глаза. Тёмно-синяя шерсть.\nОн разорвал охрану в цеху и\nушёл в сектор котельной!'
  },
  {
    title: 'ЗАПИСЬ #03 // ТИШИНА',
    hz: 325,
    text: '[КАССЕТА 03 — ПРАВИЛО]\nНЕ ГОВОРИ В МИКРО В КОМПЛЕКСЕ!\nОН СЛЫШИТ КАЖДЫЙ ЗВУК.\nХлопай бронедверями перед ним\nили примани его на этот пульт!'
  }
];

export class RecordingConsole3D {
  constructor(pos, rotY, parentGroup, buttonsList) {
    this.group = new THREE.Group();
    this.group.position.set(pos[0], pos[1], pos[2]);
    this.group.rotation.y = rotY;
    parentGroup.add(this.group);

    this.screen = makeTextPlane(
      'Нажми [REC] — запиши свой голос\nНажми [PLAY] — включи в динамик\n(В комплексе приманивает монстра!)\nИли выбери кассету #1 / #2 / #3.',
      0.84, 0.50,
      { title: 'ПУЛЬТ ЗАПИСЕЙ // ГОТОВ', titleSize: 38, bodySize: 27, accent: '#ff5c4a' }
    );
    this.screen.position.set(0.36, 1.44, -0.025);
    this.group.add(this.screen);

    // 8 animated 3D EQ bars!
    this.eqBars = [];
    for (let i = 0; i < 8; i++) {
      const col = i < 5 ? 0x26e573 : 0xff3b2f;
      const mat = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 1.1 });
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.16, 0.02), mat);
      bar.position.set(-0.68 + i * 0.078, 1.18, -0.015);
      this.group.add(bar);
      this.eqBars.push(bar);
    }

    this.playTimer = 0;
    this.lureCd = 0;
    this.recBtn = null;

    const defs = [
      ['rec',   'REC',      0xeb2424, -0.60],
      ['play',  'PLAY',     0x28d160, -0.32],
      ['stop',  'СТОП',     0x525d70, -0.04],
      ['log_0', 'ЗАПИСЬ 1', 0x2e8feb,  0.24],
      ['log_1', 'ЗАПИСЬ 2', 0xdb8a24,  0.50],
      ['log_2', 'ЗАПИСЬ 3', 0xc238d1,  0.76],
    ];
    for (const [id, lbl, col, x] of defs) {
      const btn = new TouchButton3D({
        id: `rec_${id}`, label: lbl, color: col,
        size: [0.24, 0.07, 0.20], pos: [x, 1.05, 0.22], rotX: 0.24,
        onPress: () => this._handle(id)
      });
      this.group.add(btn.group);
      buttonsList.push(btn);
      if (id === 'rec') this.recBtn = btn;
    }
  }

  _worldPos() {
    const v = new THREE.Vector3(0, 1.2, 0);
    this.group.localToWorld(v);
    return v;
  }

  _handle(id) {
    SoundFX.playClick(320);
    const draw = this.screen.userData.redraw;
    if (id === 'rec') {
      if (!MicSystem.isRecording) {
        MicSystem.enableMicrophone().then(() => {
          MicSystem.startRecording();
          draw('● ЗАПИСЬ С МИКРО...', 'Говори в микрофон!\nНажми [REC] или [СТОП]\nчтобы сохранить на кассету.', '#ff2a2a');
        });
      } else {
        MicSystem.stopRecording();
        draw('ЗАПИСЬ СОХРАНЕНА!', 'Твой голос записан!\nЖми [PLAY], чтобы проиграть\nи приманить монстра сюда!', '#38eb80');
      }
    } else if (id === 'play') {
      if (MicSystem.isRecording) MicSystem.stopRecording();
      this.playTimer = 3.6;
      const played = SoundFX.playRecordedBuffer(GameState.recordedVoiceBuffer, this._worldPos(), null);
      if (played) {
        draw('▶ ИГРАЕТ: ТВОЙ ГОЛОС', '3D-динамик на максимуме!\nМонстр слышит твою запись\nи бежит прямо к этому пульту!', '#38eb80');
      } else {
        SoundFX.playTapeLog(260);
        draw('▶ РАДИО-ПРИМАНКА', 'Своей записи ещё нет —\nвключён маяк приманки!\nНажми [REC] для записи голоса.', '#40d8ff');
      }
      MicSystem.emitNoise(this._worldPos(), 1.1, 'tape_lure');
    } else if (id === 'stop') {
      if (MicSystem.isRecording) MicSystem.stopRecording();
      this.playTimer = 0;
      draw('ПУЛЬТ ЗАПИСЕЙ // СТОП', 'Остановлено. Выбери [REC],\n[PLAY] или кассету #1-#3.', '#99b8d8');
    } else if (id.startsWith('log_')) {
      if (MicSystem.isRecording) MicSystem.stopRecording();
      const idx = parseInt(id.replace('log_', ''), 10);
      const tape = LORE_TAPES[idx] || LORE_TAPES[0];
      SoundFX.playTapeLog(tape.hz);
      this.playTimer = 2.6;
      draw(`▶ ${tape.title}`, tape.text, '#ffc43d');
      MicSystem.emitNoise(this._worldPos(), 1.05, 'tape_lure');
    }
  }

  update(dt, time) {
    if (this.playTimer > 0) {
      this.playTimer = Math.max(0, this.playTimer - dt);
      this.lureCd -= dt;
      if (this.lureCd <= 0) {
        this.lureCd = 0.85;
        MicSystem.emitNoise(this._worldPos(), 1.05, 'tape_lure');
      }
    }
    if (this.recBtn) this.recBtn.setHighlight(MicSystem.isRecording);
    const energy = MicSystem.isRecording ? MicSystem.micLevel : (this.playTimer > 0 ? 0.72 : MicSystem.micLevel * 0.65);
    for (let i = 0; i < this.eqBars.length; i++) {
      const w = 0.14 + energy * (0.45 + 0.55 * Math.abs(Math.sin(time * 12 + i * 0.9)));
      this.eqBars[i].scale.y = Math.max(0.12, Math.min(1.45, w * 1.45));
    }
  }
}

export function tintModelFur(root, hexColor) {
  root.traverse((obj) => {
    if (obj.isMesh && obj.material) {
      const m = obj.material;
      if (m.name === 'mat_fur_blue' || obj.userData.isFurMesh) {
        if (!obj.userData.isFurMesh) {
          obj.material = m.clone();
          obj.material.map = null;
          obj.userData.isFurMesh = true;
        }
        obj.material.color.setHex(hexColor);
        obj.material.needsUpdate = true;
      }
    }
  });
}

export function hideModelGore(root) {
  root.traverse((obj) => {
    if (obj.isMesh) {
      const n = obj.name || '';
      if (n.startsWith('Gore_') || n.startsWith('Bone_') || n.startsWith('Brain_') || n.startsWith('AI_Chip') || n.startsWith('Chip_')) {
        obj.visible = false;
      }
    }
  });
}

export function attachAnimatedMouth(modelRoot) {
  const head = modelRoot.getObjectByName('Head_Group');
  if (!head) return null;
  const mouth = new THREE.Mesh(
    new THREE.BoxGeometry(0.068, 0.028, 0.012),
    new THREE.MeshStandardMaterial({ color: 0x0d0204, roughness: 0.35 })
  );
  mouth.name = 'Animated_Mouth';
  mouth.position.set(0, 0.052, 0.120);
  mouth.scale.set(1, 0.18, 1);
  head.add(mouth);
  return mouth;
}

export class WorldManager {
  constructor(scene, assets, callbacks) {
    this.scene = scene;
    this.assets = assets;
    this.callbacks = callbacks;

    this.root = new THREE.Group();
    this.scene.add(this.root);

    this.staticColliders = [];
    this.buttons = [];
    this.doors = [];
    this.recConsoles = [];
    this.flickerLights = [];
    this.props = [];

    this.mirrorDummy = null;
    this.mirrorMouth = null;
    this.mirrorCone = null;
    this.skinButtons = [];
    this.vuBars = [];
    this.pcScreen = null;
    this.pcTab = 0;
    this.modeBtn = null;
  }

  clear() {
    while (this.root.children.length > 0) this.root.remove(this.root.children[0]);
    this.staticColliders = [];
    this.buttons = [];
    this.doors = [];
    this.recConsoles = [];
    this.flickerLights = [];
    this.props = [];
    this.mirrorDummy = null;
    this.mirrorMouth = null;
    this.mirrorCone = null;
    this.skinButtons = [];
    this.vuBars = [];
    this.pcScreen = null;
    this.modeBtn = null;
  }

  getActiveColliders() {
    const out = this.staticColliders.slice();
    for (const d of this.doors) {
      if (d.isBlocking()) out.push(d.colliderBox);
    }
    return out;
  }

  loadLobby() {
    this.clear();
    GameState.currentScene = 'lobby';
    this.scene.background = new THREE.Color(0x0b0e14);
    this.scene.fog = new THREE.FogExp2(0x10141c, 0.028);

    const mesh = this.assets.lobby.scene.clone(true);
    this.root.add(mesh);
    this.staticColliders = LOBBY_COLLIDERS.map((c) => c.slice());

    // Lighting
    this.root.add(new THREE.AmbientLight(0x889ab0, 0.85));
    const ldefs = [
      [0, 3.9, -1.5, 0xe4f0ff, 2.2, 16],
      [0, 3.9,  2.8, 0xfff0dc, 1.9, 16],
      [0, 1.8, -4.9, 0x3bc8ff, 1.1, 6],
      [0, 3.5,  5.5, 0x24eb6b, 1.4, 7],
      [4.1, 3.3, 5.6, 0xff2820, 1.0, 5],
      [-4.1, 3.3, 5.6, 0xff2820, 1.0, 5],
    ];
    for (const [x, y, z, col, inten, dist] of ldefs) {
      const pl = new THREE.PointLight(col, inten, dist, 1.4);
      pl.position.set(x, y, z);
      this.root.add(pl);
    }

    // 1. SAFTY Computer Screen & 4 physical buttons (North Wall Z=-5.55)
    this.pcScreen = makeTextPlane('', 1.50, 0.82, { titleSize: 42, bodySize: 27 });
    this.pcScreen.position.set(0, 1.48, -5.54);
    this.root.add(this.pcScreen);
    this._drawPCTab(0);

    const pcBtns = [
      ['pc_about',   'О ПРОЕКТЕ',  0x2478eb, -0.48],
      ['pc_ctrl',    'УПРАВЛЕНИЕ', 0x2e94d6, -0.16],
      ['pc_skin',    'МИКРО+СКИН', 0x38b86b,  0.16],
      ['pc_sandbox', 'В SANDBOX>', 0xdb5724,  0.48],
    ];
    for (const [id, lbl, col, x] of pcBtns) {
      const b = new TouchButton3D({
        id, label: lbl, color: col, size: [0.28, 0.06, 0.16], pos: [x, 0.89, -5.30],
        onPress: (bid) => {
          if (bid === 'pc_about') this._drawPCTab(0);
          else if (bid === 'pc_ctrl') this._drawPCTab(1);
          else if (bid === 'pc_skin') {
            if (this.pcTab === 2) GameState.cycleSkin();
            this._drawPCTab(2);
          } else if (bid === 'pc_sandbox') {
            this.callbacks.switchToFacility();
          }
        }
      });
      this.root.add(b.group);
      this.buttons.push(b);
    }

    // 2. Skin Wardrobe + Mirror Dummy with LIVE MOVING MOUTH (West Wall X=-6.06, Z=-0.4)
    const ward = new THREE.Group();
    ward.position.set(-6.06, 0, -0.4);
    ward.rotation.y = Math.PI / 2;
    this.root.add(ward);

    const wt = makeTextPlane('СКИН + ЗЕРКАЛО (ГОВОРИ В МИКРО!)', 2.1, 0.34, { bg: 'transparent', bodySize: 48 });
    wt.position.set(0, 2.22, 0.06);
    ward.add(wt);

    for (let i = 0; i < SKIN_PALETTE.length; i++) {
      const row = Math.floor(i / 5);
      const colI = i % 5;
      const b = new TouchButton3D({
        id: `skin_${i}`, label: '', color: SKIN_PALETTE[i].color,
        size: [0.22, 0.22, 0.09], pos: [-0.62 + colI * 0.31, 1.80 - row * 0.32, 0.05],
        onPress: () => GameState.setSkin(i)
      });
      ward.add(b.group);
      this.buttons.push(b);
      this.skinButtons.push(b);
    }

    const coneBtn = new TouchButton3D({
      id: 'toggle_cone', label: 'КОНУС НА ГОЛОВУ', color: 0xf26b14,
      size: [0.96, 0.22, 0.09], pos: [0, 1.08, 0.05], wallLabel: true,
      onPress: () => GameState.toggleCone()
    });
    ward.add(coneBtn.group);
    this.buttons.push(coneBtn);

    // 6-bar 3D Mic VU Meter next to wardrobe
    for (let i = 0; i < 6; i++) {
      const c = i < 4 ? 0x2ee06b : 0xff3829;
      const bar = new THREE.Mesh(
        new THREE.BoxGeometry(0.16, 0.09, 0.04),
        new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 1.2 })
      );
      bar.position.set(0.92, 1.02 + i * 0.14, 0.05);
      ward.add(bar);
      this.vuBars.push(bar);
    }

    // Mirror Dummy
    this.mirrorDummy = this.assets.player.scene.clone(true);
    this.mirrorDummy.position.set(-4.75, 0.18, -0.4);
    this.mirrorDummy.rotation.y = Math.PI / 2;
    this.mirrorDummy.scale.setScalar(0.95);
    hideModelGore(this.mirrorDummy);
    this.mirrorMouth = attachAnimatedMouth(this.mirrorDummy);
    this.mirrorCone = this.assets.cone.scene.clone(true);
    this.mirrorCone.position.set(0, 0.84, 0.01);
    this.mirrorCone.scale.setScalar(0.56);
    this.mirrorCone.visible = GameState.coneEnabled;
    this.mirrorDummy.add(this.mirrorCone);
    this.root.add(this.mirrorDummy);
    this.syncSkinVisuals();

    // 3. Recording Console ("Пульт с записей") on East Wall (X=5.72, Z=-0.6)
    this.recConsoles.push(new RecordingConsole3D([5.72, 0, -0.6], -Math.PI / 2, this.root, this.buttons));

    // 4. Airlock Door Sign & Enter Sandbox Button (South Wall Z=6.0)
    const sign = makeTextPlane('SECTOR 02 // ЗАБРОШЕННЫЙ КОМПЛЕКС\n[5 БРОНЕДВЕРЕЙ + МОНСТР + SANDBOX]', 3.2, 0.65, { bg: 'transparent', bodySize: 42, textColor: '#48fa8f' });
    sign.position.set(0, 3.85, 5.95);
    sign.rotation.y = Math.PI;
    this.root.add(sign);

    const enterBtn = new TouchButton3D({
      id: 'enter_facility', label: 'ВОЙТИ В КОМПЛЕКС', color: 0x24d166,
      size: [0.84, 0.30, 0.12], pos: [1.88, 1.38, 6.02], rotY: Math.PI, wallLabel: true,
      onPress: () => this.callbacks.switchToFacility()
    });
    this.root.add(enterBtn.group);
    this.buttons.push(enterBtn);

    // 2 interactive cones in Lobby
    this._spawnPropCone(-2.4, 0.25, 3.2);
    this._spawnPropCone( 2.6, 0.25, 3.0);
  }

  loadFacility() {
    this.clear();
    GameState.currentScene = 'facility';
    this.scene.background = new THREE.Color(0x06080c);
    this.scene.fog = new THREE.FogExp2(0x0b0f16, 0.036);

    const mesh = this.assets.facility.scene.clone(true);
    this.root.add(mesh);
    this.staticColliders = FACILITY_COLLIDERS.map((c) => c.slice());

    // Moody Abandoned Industrial Plant Lighting!
    this.root.add(new THREE.AmbientLight(0x6e8098, 0.65));
    const ldefs = [
      [  0.0, 3.4, 11.0, 0xddeaff, 1.9, 13, false], // Airlock Entry
      [ -3.2, 5.4, -1.5, 0xddeaff, 2.3, 18, false], // Main Plant NW
      [  3.2, 5.4, -1.5, 0xffd9a0, 2.1, 18, false], // Main Plant NE
      [ -3.2, 5.4,  3.2, 0xffd9a0, 2.1, 18, false], // Main Plant SW
      [  3.2, 5.4,  3.2, 0xddeaff, 2.2, 18, false], // Main Plant SE
      [-12.0, 3.8,  1.5, 0xffc882, 1.8, 15, true ], // Cargo & Storage Bay (flicker!)
      [ -7.5, 3.2,-10.0, 0xd4e8e0, 1.7, 14, true ], // Lab Corridor (flicker!)
      [  4.2, 3.2, -9.0, 0xffe4b8, 1.9, 13, false], // Security / Recording Office
      [ 11.2, 3.6, -4.5, 0xff4030, 2.0, 16, true ], // Boiler & Reactor Wing (red emergency!)
      [  0.0, 3.4, 13.4, 0x24eb6b, 1.2,  6, false], // Return Airlock Green Beacon
    ];
    for (const [x, y, z, col, inten, dist, flick] of ldefs) {
      const pl = new THREE.PointLight(col, inten, dist, 1.35);
      pl.position.set(x, y, z);
      this.root.add(pl);
      if (flick) this.flickerLights.push({ light: pl, base: inten });
    }

    // 5 WORKING HEAVY BLAST DOORS across all asymmetric wings!
    for (const d of FACILITY_DOORS) {
      this.doors.push(new BlastDoor3D(d, this.root, this.buttons));
    }

    // Sandbox Spawner Console (Main Plant X=0, Z=+5.5)
    const spHdr = makeTextPlane('SANDBOX // СПАВН ГИЛЛ И МОНСТРА', 2.8, 0.42, { bg: 'transparent', bodySize: 44, textColor: '#3be0ff' });
    spHdr.position.set(0, 1.62, 5.5);
    this.root.add(spHdr);

    const spBtns = [
      ['sp_one',     'ГИЛЛА +1',     0x29cc6b, -1.24],
      ['sp_wave',    'ВОЛНА x3',     0xf08a19, -0.62],
      ['sp_monster', 'МОНСТР!',      0x14389e,  0.00],
      ['sp_mode',    'СТАТЬ МОНСТР', 0x8a29d1,  0.62],
      ['sp_clear',   'ОЧИСТИТЬ',     0xdb2929,  1.24],
    ];
    for (const [id, lbl, col, x] of spBtns) {
      const b = new TouchButton3D({
        id, label: lbl, color: col, size: [0.54, 0.10, 0.48], pos: [x, 1.15, 5.5],
        onPress: (bid) => {
          if (bid === 'sp_one') this.callbacks.spawnGilla();
          else if (bid === 'sp_wave') { for (let k = 0; k < 3; k++) this.callbacks.spawnGilla(); }
          else if (bid === 'sp_monster') this.callbacks.spawnMonster();
          else if (bid === 'sp_mode') {
            GameState.toggleMonsterMode();
            if (this.modeBtn) this.modeBtn.setHighlight(GameState.isMonsterMode);
          } else if (bid === 'sp_clear') this.callbacks.clearEntities();
        }
      });
      this.root.add(b.group);
      this.buttons.push(b);
      if (id === 'sp_mode') {
        this.modeBtn = b;
        b.setHighlight(GameState.isMonsterMode);
      }
    }

    // Recording Console inside Security / Observation Office (X=+4.2, Z=-11.2)!
    this.recConsoles.push(new RecordingConsole3D([4.2, 0, -11.2], 0, this.root, this.buttons));

    // Return to Lobby Button inside Airlock Entry Bay (Z=+13.6)
    const retSign = makeTextPlane('ВОЗВРАТ В LOBBY HUB', 2.4, 0.42, { bg: 'transparent', bodySize: 48, textColor: '#48fa8f' });
    retSign.position.set(0, 3.65, 13.55);
    retSign.rotation.y = Math.PI;
    this.root.add(retSign);

    const retBtn = new TouchButton3D({
      id: 'return_lobby', label: 'В LOBBY', color: 0x24d166,
      size: [0.68, 0.28, 0.12], pos: [1.85, 1.38, 13.56], rotY: Math.PI, wallLabel: true,
      onPress: () => this.callbacks.switchToLobby()
    });
    this.root.add(retBtn.group);
    this.buttons.push(retBtn);

    // Cones scattered around facility
    this._spawnPropCone(-3.2, 0.25, 2.2);
    this._spawnPropCone( 3.4, 0.25, -1.8);
    this._spawnPropCone(-11.8, 0.25, 1.5);
  }

  _spawnPropCone(x, y, z) {
    const c = this.assets.cone.scene.clone(true);
    c.position.set(x, y, z);
    c.userData.grabbableProp = true;
    c.userData.vel = new THREE.Vector3();
    c.userData.isGrabbed = false;
    this.root.add(c);
    this.props.push(c);
  }

  _drawPCTab(idx) {
    this.pcTab = idx;
    if (!this.pcScreen) return;
    const draw = this.pcScreen.userData.redraw;
    if (idx === 0) {
      draw(
        'SAFTY VR // 0.1 TEST',
        'Автор: bysaful  |  saftsupport17@gmail.com\n' +
        'Формат: WebXR Three.js (Quest 3S / ПК / POCO F6)\n' +
        'Локации: Отдельное Лобби + Асимметричный Завод\n' +
        '----------------------------------------------\n' +
        'УВАЖЕНИЕ И РЕСПЕКТ GILLA VR:\n' +
        'Сделано с огромным уважением к оригинальной\n' +
        'GILLA VR и её команде. 5 бронедверей, склад,\n' +
        'лаб-коридор, котельная, пульт записей и монстр.',
        '#40d8ff'
      );
    } else if (idx === 1) {
      draw(
        'УПРАВЛЕНИЕ (QUEST 3S / ПК / ТЕЛЕФОН)',
        '[МИКРОФОН]: Говори (или [V] / ГОВОРИТЬ) —\n' +
        'рот двигается в зеркале, а МОНСТР СЛЫШИТ!\n' +
        '[5 ДВЕРЕЙ]: Хлопай перед носом монстра!\n' +
        '[УБИЙСТВО]: Хват -> Череп -> Вырвать ИИ-чип\n' +
        '(тело умирает, чип говорит пока не сломаешь!)\n' +
        '[МОНСТР]: Кнопка [СТАТЬ МОНСТР] или [M] на ПК.',
        '#5ce0ff'
      );
    } else {
      draw(
        'СКИН, МИКРО И СТАТИСТИКА',
        `Цвет рук: ${GameState.getSkin().name}\n` +
        `Оранжевый конус: ${GameState.coneEnabled ? 'ВКЛ' : 'ВЫКЛ'}\n` +
        `Убито Гилл: ${GameState.gillasKilled}  |  Сломано чипов: ${GameState.chipsBroken}\n\n` +
        'Слева — зеркало с живым ртом от микрофона!\n' +
        'Справа — ПУЛЬТ ЗАПИСЕЙ (REC / PLAY / Кассеты).',
        '#42eb82'
      );
    }
  }

  syncSkinVisuals() {
    const sk = GameState.getSkin();
    if (this.mirrorDummy) tintModelFur(this.mirrorDummy, sk.color);
    if (this.mirrorCone) this.mirrorCone.visible = GameState.coneEnabled;
    for (let i = 0; i < this.skinButtons.length; i++) {
      this.skinButtons[i].setHighlight(i === GameState.skinIndex);
    }
    if (this.pcScreen && this.pcTab === 2) this._drawPCTab(2);
  }

  update(dt, time) {
    for (const b of this.buttons) b.update(dt);
    for (const d of this.doors) d.update(dt);
    for (const rc of this.recConsoles) rc.update(dt, time);

    if (this.mirrorDummy) {
      this.mirrorDummy.rotation.y = Math.PI / 2 + Math.sin(time * 1.2) * 0.22;
    }
    if (this.mirrorMouth) {
      const targetSy = 0.16 + MicSystem.mouthOpen * 2.15;
      this.mirrorMouth.scale.y += (targetSy - this.mirrorMouth.scale.y) * Math.min(1, dt * 22);
    }
    for (let i = 0; i < this.vuBars.length; i++) {
      const active = MicSystem.micLevel > ((i + 1) / (this.vuBars.length + 1));
      this.vuBars[i].scale.x = active ? 1.0 : 0.22;
    }
    for (let i = 0; i < this.flickerLights.length; i++) {
      const fl = this.flickerLights[i];
      const n = Math.sin(time * (15 + i * 5)) * Math.sin(time * (29 + i * 7));
      fl.light.intensity = n > 0.76 ? fl.base * 0.22 : fl.base;
    }
    // Simple physics for thrown cones
    for (const pr of this.props) {
      if (pr.userData.isGrabbed) continue;
      const v = pr.userData.vel;
      if (pr.position.y > 0.01 || v.lengthSq() > 0.001) {
        v.y -= 14.0 * dt;
        pr.position.addScaledVector(v, dt);
        if (pr.position.y < 0.0) {
          pr.position.y = 0.0;
          v.y *= -0.35;
          v.x *= 0.72;
          v.z *= 0.72;
        }
      }
    }
  }
}
