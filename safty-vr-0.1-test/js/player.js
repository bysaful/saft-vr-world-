import * as THREE from 'three';
import { GameState } from './state.js';
import { SoundFX } from './audio.js';
import { MicSystem } from './mic.js';
import { makeTextPlane, tintModelFur, hideModelGore } from './world.js';
import { resolveSphereColliders } from './entities.js';

export class PlayerRig {
  constructor(scene, camera, renderer, assets, world, entities, showToast) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.assets = assets;
    this.world = world;
    this.entities = entities;
    this.showToast = showToast;

    this.rig = new THREE.Group();
    this.scene.add(this.rig);
    this.rig.add(this.camera);
    this.camera.position.set(0, 1.48, 0);

    // Camera-attached nearly transparent 3D watermark (works inside Quest 3S stereo VR!)
    this.vrWatermark = makeTextPlane('0.1 test by bysaful', 0.36, 0.06, {
      cw: 512, bg: 'transparent', bodySize: 42, padX: 4, padY: 12, textColor: 'rgba(255,255,255,0.22)'
    });
    this.vrWatermark.material.depthTest = false;
    this.vrWatermark.renderOrder = 999;
    this.vrWatermark.position.set(-0.26, 0.16, -0.72);
    this.vrWatermark.visible = false; // Shown automatically when XR session starts!
    this.camera.add(this.vrWatermark);

    this.spawnPos = new THREE.Vector3(0, 0, -1.8);
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = -0.05;
    this.isGrounded = true;
    this.swingT = 0;

    // Hands: ONLY hands visible in first-person (body hidden like GILLA!)
    this.survHands = [this._extractHand(assets.player.scene, 'Forearm_L', 1, true),
                      this._extractHand(assets.player.scene, 'Forearm_R', -1, true)];
    this.monHands  = [this._extractHand(assets.monster.scene, 'Monster_Forearm_L', 1, false),
                      this._extractHand(assets.monster.scene, 'Monster_Forearm_R', -1, false)];

    this.controllers = [renderer.xr.getController(0), renderer.xr.getController(1)];
    for (let i = 0; i < 2; i++) {
      this.rig.add(this.controllers[i]);
      this.controllers[i].add(this.survHands[i]);
      this.controllers[i].add(this.monHands[i]);
    }

    // VR state
    this.prevHandPos = [new THREE.Vector3(), new THREE.Vector3()];
    this.handVel = [new THREE.Vector3(), new THREE.Vector3()];
    this.wasTouch = [false, false];
    this.vrInited = false;
    this.held = [null, null];
    this.prevBtns = [
      { grip: false, trig: false, ax: false, by: false },
      { grip: false, trig: false, ax: false, by: false }
    ];
    this.snapCd = 0;

    // Flat/Desktop/Mobile state
    this.keys = {};
    this.joy = { x: 0, y: 0 };
    this.isMobile = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;
    this.raycaster = new THREE.Raycaster();

    this._setupFlatHands();
    this._bindEvents();

    GameState.on('skin', (sk) => this.syncSkin(sk.color));
    GameState.on('monsterMode', (isMon) => {
      this.syncMode(isMon);
      if (isMon) SoundFX.playMonsterRoar(this.rig.position, this.rig.position);
    });
    this.syncSkin(GameState.getSkin().color);
    this.syncMode(GameState.isMonsterMode);
  }

  _extractHand(glbScene, nodeName, sideS, isSurvivor) {
    const holder = new THREE.Group();
    const clone = glbScene.clone(true);
    const arm = clone.getObjectByName(nodeName);
    if (arm) {
      if (isSurvivor) hideModelGore(arm);
      arm.parent?.remove(arm);
      if (isSurvivor) {
        arm.position.set(-sideS * 0.12, -0.02, 0.25);
        arm.rotation.set(THREE.MathUtils.degToRad(-76), THREE.MathUtils.degToRad(sideS * 12), THREE.MathUtils.degToRad(sideS * 28));
      } else {
        arm.position.set(-sideS * 0.14, -0.05, 0.34);
        arm.rotation.set(THREE.MathUtils.degToRad(-74), THREE.MathUtils.degToRad(sideS * 10), THREE.MathUtils.degToRad(sideS * 24));
        arm.scale.setScalar(0.76);
      }
      holder.add(arm);
    }
    return holder;
  }

  _setupFlatHands() {
    // Attach hands cleanly to camera for Desktop / POCO F6 phone play
    for (let i = 0; i < 2; i++) {
      const s = i === 0 ? -1 : 1;
      for (const h of [this.survHands[i], this.monHands[i]]) {
        this.camera.add(h);
        h.position.set(s * 0.30, -0.25, -0.44);
        h.rotation.set(0.14, -s * 0.22, s * 0.14);
      }
    }
  }

  onEnterVR() {
    this.vrWatermark.visible = true;
    document.getElementById('watermark-2d')?.classList.add('hidden');
    document.getElementById('touch-ui')?.classList.add('hidden');
    document.getElementById('crosshair')?.classList.add('hidden');
    this.camera.position.set(0, 0, 0);
    this.camera.rotation.set(0, 0, 0);
    for (let i = 0; i < 2; i++) {
      for (const h of [this.survHands[i], this.monHands[i]]) {
        this.controllers[i].add(h);
        h.position.set(0, 0, 0);
        h.rotation.set(0, 0, 0);
      }
    }
    this.vrInited = false;
  }

  onExitVR() {
    this.vrWatermark.visible = false;
    document.getElementById('watermark-2d')?.classList.remove('hidden');
    this.camera.position.set(0, 1.48, 0);
    this._setupFlatHands();
  }

  syncSkin(hex) {
    tintModelFur(this.survHands[0], hex);
    tintModelFur(this.survHands[1], hex);
  }

  syncMode(isMon) {
    this.survHands[0].visible = !isMon;
    this.survHands[1].visible = !isMon;
    this.monHands[0].visible = isMon;
    this.monHands[1].visible = isMon;
  }

  teleportTo(x, y, z, yawRad = 0) {
    this.releaseGrab(0, new THREE.Vector3());
    this.releaseGrab(1, new THREE.Vector3());
    this.spawnPos.set(x, y, z);
    this.rig.position.set(x, y, z);
    this.vel.set(0, 0, 0);
    this.yaw = yawRad;
    this.rig.rotation.y = yawRad;
    this.vrInited = false;
  }

  onCaughtByMonster() {
    const fl = document.getElementById('blood-flash');
    if (fl) {
      fl.style.opacity = '0.82';
      setTimeout(() => { fl.style.opacity = '0'; }, 350);
    }
    this.showToast('МОНСТР ПОЙМАЛ ТЕБЯ! Возврат в шлюз...');
    this.teleportTo(this.spawnPos.x, this.spawnPos.y, this.spawnPos.z, 0);
  }

  _bindEvents() {
    window.addEventListener('keydown', (e) => {
      this.keys[e.code] = true;
      if (e.code === 'KeyV') MicSystem.simulatedTalk = true;
      if (e.code === 'KeyM') {
        GameState.toggleMonsterMode();
        this.showToast(GameState.isMonsterMode ? 'РЕЖИМ МОНСТРА ВКЛЮЧЁН!' : 'РЕЖИМ ВЫЖИВШЕГО');
      }
      if (e.code === 'KeyR' && GameState.isMonsterMode) {
        SoundFX.playMonsterRoar(this.rig.position, this.rig.position);
        MicSystem.emitNoise(this.rig.position.clone(), 1.2, 'monster_roar');
      }
      if (e.code === 'KeyE') this.flatCrushHead();
      if (e.code === 'KeyQ') this.flatSeverLimb();
      if (e.code === 'KeyG' && GameState.currentScene === 'facility') {
        const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.getWorldQuaternion(new THREE.Quaternion()));
        fwd.y = 0; fwd.normalize();
        const p = this.rig.position.clone().addScaledVector(fwd, 2.2);
        p.y = 0.45;
        this.entities.spawnGilla(p);
      }
    });
    window.addEventListener('keyup', (e) => {
      this.keys[e.code] = false;
      if (e.code === 'KeyV') MicSystem.simulatedTalk = false;
    });

    // Desktop Mouse Look & Actions
    const canvas = this.renderer.domElement;
    canvas.addEventListener('mousedown', (e) => {
      if (this.renderer.xr.isPresenting || this.isMobile) return;
      if (document.pointerLockElement !== canvas) {
        canvas.requestPointerLock?.();
        return;
      }
      if (e.button === 0) this.flatPrimaryPress();
      else if (e.button === 2) this.flatSecondaryAction();
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0 && !this.renderer.xr.isPresenting && !this.isMobile) {
        this.flatReleaseGrab();
      }
    });
    window.addEventListener('contextmenu', (e) => e.preventDefault());
    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== canvas) return;
      this.yaw -= e.movementX * 0.0024;
      this.pitch = Math.max(-1.4, Math.min(1.4, this.pitch - e.movementY * 0.0024));
      this.rig.rotation.y = this.yaw;
      this.camera.rotation.x = this.pitch;
    });

    // POCO F6 Mobile Touch Joystick + Swipe Look + Buttons!
    this._bindTouchControls(canvas);
  }

  _bindTouchControls(canvas) {
    const joyZone = document.getElementById('joy-zone');
    const joyKnob = document.getElementById('joy-knob');
    let joyId = null;
    let lookId = null;
    let lastLookX = 0, lastLookY = 0;

    joyZone?.addEventListener('touchstart', (e) => {
      e.preventDefault();
      const t = e.changedTouches[0];
      joyId = t.identifier;
      this._updateJoy(t, joyZone, joyKnob);
    }, { passive: false });
    joyZone?.addEventListener('touchmove', (e) => {
      e.preventDefault();
      for (const t of e.changedTouches) if (t.identifier === joyId) this._updateJoy(t, joyZone, joyKnob);
    }, { passive: false });
    const resetJoy = (e) => {
      for (const t of e.changedTouches) {
        if (t.identifier === joyId) {
          joyId = null;
          this.joy.x = 0; this.joy.y = 0;
          if (joyKnob) { joyKnob.style.left = '42px'; joyKnob.style.top = '42px'; }
        }
      }
    };
    joyZone?.addEventListener('touchend', resetJoy);
    joyZone?.addEventListener('touchcancel', resetJoy);

    canvas.addEventListener('touchstart', (e) => {
      if (this.renderer.xr.isPresenting) return;
      for (const t of e.changedTouches) {
        if (lookId === null && t.clientX > window.innerWidth * 0.35) {
          lookId = t.identifier;
          lastLookX = t.clientX;
          lastLookY = t.clientY;
        }
      }
    }, { passive: true });
    canvas.addEventListener('touchmove', (e) => {
      if (this.renderer.xr.isPresenting) return;
      for (const t of e.changedTouches) {
        if (t.identifier === lookId) {
          const dx = t.clientX - lastLookX;
          const dy = t.clientY - lastLookY;
          lastLookX = t.clientX; lastLookY = t.clientY;
          this.yaw -= dx * 0.0052;
          this.pitch = Math.max(-1.35, Math.min(1.35, this.pitch - dy * 0.0052));
          this.rig.rotation.y = this.yaw;
          this.camera.rotation.x = this.pitch;
        }
      }
    }, { passive: true });
    const endLook = (e) => {
      for (const t of e.changedTouches) if (t.identifier === lookId) lookId = null;
    };
    canvas.addEventListener('touchend', endLook);
    canvas.addEventListener('touchcancel', endLook);

    const bindTap = (id, fn) => {
      const el = document.getElementById(id);
      el?.addEventListener('touchstart', (e) => { e.preventDefault(); SoundFX.init(); fn(el); }, { passive: false });
      el?.addEventListener('click', () => { if (!this.isMobile) { SoundFX.init(); fn(el); } });
    };
    bindTap('t-use', () => {
      if (this.held[0]) this.flatReleaseGrab();
      else this.flatPrimaryPress();
    });
    bindTap('t-chip', () => this.flatSecondaryAction());
    bindTap('t-crush', () => this.flatCrushHead());
    bindTap('t-sever', () => this.flatSeverLimb());
    bindTap('t-jump', () => { if (this.isGrounded) { this.vel.y = 6.8; this.isGrounded = false; SoundFX.playSlap(0.7); } });
    bindTap('t-mon', (el) => {
      GameState.toggleMonsterMode();
      el.classList.toggle('active', GameState.isMonsterMode);
      this.showToast(GameState.isMonsterMode ? 'РЕЖИМ МОНСТРА!' : 'РЕЖИМ ВЫЖИВШЕГО');
    });

    const talkEl = document.getElementById('t-talk');
    talkEl?.addEventListener('touchstart', (e) => { e.preventDefault(); MicSystem.simulatedTalk = true; talkEl.classList.add('active'); }, { passive: false });
    const stopTalk = () => { MicSystem.simulatedTalk = false; talkEl?.classList.remove('active'); };
    talkEl?.addEventListener('touchend', stopTalk);
    talkEl?.addEventListener('touchcancel', stopTalk);
  }

  _updateJoy(touch, zone, knob) {
    const r = zone.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let dx = (touch.clientX - cx) / 48;
    let dy = (touch.clientY - cy) / 48;
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    this.joy.x = dx;
    this.joy.y = dy;
    if (knob) {
      knob.style.left = `${42 + dx * 38}px`;
      knob.style.top  = `${42 + dy * 38}px`;
    }
  }

  // ==================== FLAT / TOUCH INTERACTIONS ====================
  _raycastFlat(maxDist = 3.5) {
    this.raycaster.setFromCamera(new THREE.Vector2(0, 0), this.camera);
    this.raycaster.far = maxDist;
    // 1. Check 3D Touch Buttons first!
    const btnMeshes = this.world.buttons.map((b) => b.mesh);
    const hitB = this.raycaster.intersectObjects(btnMeshes, false);
    if (hitB.length > 0 && hitB[0].object.userData.touchButton) {
      return { type: 'button', ref: hitB[0].object.userData.touchButton };
    }
    // 2. Check Chips, Gillas, and Cones
    const targets = [];
    for (const c of this.entities.chips) targets.push(c.group);
    for (const g of this.entities.gillas) targets.push(g.group);
    for (const p of this.world.props) targets.push(p);
    const hits = this.raycaster.intersectObjects(targets, true);
    if (hits.length > 0) {
      let cur = hits[0].object;
      while (cur) {
        if (cur.userData.aiChip) return { type: 'chip', ref: cur.userData.aiChip };
        if (cur.userData.gilla) return { type: 'gilla', ref: cur.userData.gilla };
        if (cur.userData.grabbableProp) return { type: 'prop', ref: cur };
        cur = cur.parent;
      }
    }
    return null;
  }

  flatPrimaryPress() {
    const hit = this._raycastFlat(3.6);
    if (!hit) return;
    if (hit.type === 'button') {
      hit.ref.press();
      return;
    }
    if (GameState.isMonsterMode && hit.type === 'gilla') {
      SoundFX.playMonsterRoar(this.rig.position, this.rig.position);
      hit.ref.popSkullCap();
      hit.ref.severNextLimb();
      hit.ref.killBody(new THREE.Vector3(0, 1.5, -3).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw));
      return;
    }
    this.startGrab(0, hit);
  }

  flatReleaseGrab() {
    if (!this.held[0]) return;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.getWorldQuaternion(new THREE.Quaternion()));
    const throwV = fwd.multiplyScalar(GameState.isMonsterMode ? 11.5 : 8.0).add(new THREE.Vector3(0, 1.8, 0));
    this.releaseGrab(0, throwV);
  }

  flatSecondaryAction() {
    if (this.held[0]?.type === 'chip') {
      this.held[0].ref.breakChip();
      return;
    }
    let gilla = this.held[0]?.type === 'gilla' ? this.held[0].ref : null;
    if (!gilla) {
      const hit = this._raycastFlat(3.6);
      if (hit?.type === 'chip') { hit.ref.breakChip(); return; }
      if (hit?.type === 'gilla') gilla = hit.ref;
    }
    if (gilla) {
      if (!gilla.skullOpened) {
        gilla.popSkullCap();
        this.showToast('Череп вскрыт! Жми ещё раз чтобы вырвать чип SAFT-AI!');
      } else if (!gilla.chipRipped) {
        const chip = gilla.ripAIChip();
        if (this.held[0]?.ref === gilla) this.releaseGrab(0, new THREE.Vector3());
        if (chip) {
          this.startGrab(0, { type: 'chip', ref: chip });
          this.showToast('ЧИП ВЫРВАН! Тело мертво — сломай чип (ПКМ / ЧЕРЕП)!');
        }
      }
    }
  }

  flatCrushHead() {
    let gilla = this.held[0]?.type === 'gilla' ? this.held[0].ref : null;
    if (!gilla) {
      const hit = this._raycastFlat(3.6);
      if (hit?.type === 'gilla') gilla = hit.ref;
    }
    if (gilla) gilla.crushHead();
  }

  flatSeverLimb() {
    let gilla = this.held[0]?.type === 'gilla' ? this.held[0].ref : null;
    if (!gilla) {
      const hit = this._raycastFlat(3.6);
      if (hit?.type === 'gilla') gilla = hit.ref;
    }
    if (gilla) gilla.severNextLimb();
  }

  startGrab(idx, item) {
    this.held[idx] = item;
    if (item.type === 'gilla') item.ref.isGrabbed = true;
    else if (item.type === 'chip') item.ref.isGrabbed = true;
    else if (item.type === 'prop') item.ref.userData.isGrabbed = true;
  }

  releaseGrab(idx, throwVel) {
    const item = this.held[idx];
    this.held[idx] = null;
    if (!item) return;
    if (item.type === 'gilla') { item.ref.isGrabbed = false; item.ref.vel.copy(throwVel); }
    else if (item.type === 'chip') { item.ref.isGrabbed = false; item.ref.vel.copy(throwVel); }
    else if (item.type === 'prop') { item.ref.userData.isGrabbed = false; item.ref.userData.vel.copy(throwVel); }
  }

  _moveHeld(idx, pos, quat) {
    const item = this.held[idx];
    if (!item) return;
    if (item.type === 'gilla') {
      item.ref.group.position.lerp(pos.clone().add(new THREE.Vector3(0, -0.32, 0)), 0.45);
    } else if (item.type === 'chip') {
      item.ref.group.position.lerp(pos, 0.55);
      item.ref.group.quaternion.copy(quat);
    } else if (item.type === 'prop') {
      item.ref.position.lerp(pos, 0.55);
      item.ref.quaternion.copy(quat);
    }
  }

  // ==================== UPDATE LOOP (WebXR VR + Desktop + POCO F6) ====================
  update(dt) {
    const colliders = this.world.getActiveColliders();
    if (this.renderer.xr.isPresenting) {
      this._updateVR(dt, colliders);
    } else {
      this._updateFlat(dt, colliders);
    }
  }

  _updateFlat(dt, colliders) {
    let mx = this.joy.x;
    let mz = this.joy.y;
    if (this.keys.KeyW || this.keys.ArrowUp) mz -= 1;
    if (this.keys.KeyS || this.keys.ArrowDown) mz += 1;
    if (this.keys.KeyA || this.keys.ArrowLeft) mx -= 1;
    if (this.keys.KeyD || this.keys.ArrowRight) mx += 1;

    const mult = GameState.isMonsterMode ? 1.28 : 1.0;
    const speed = (this.keys.ShiftLeft ? 6.8 : 4.6) * mult;
    const move = new THREE.Vector3(mx, 0, mz);
    if (move.lengthSq() > 0.01) {
      move.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);
      this.vel.x += (move.x * speed - this.vel.x) * Math.min(1, dt * 10);
      this.vel.z += (move.z * speed - this.vel.z) * Math.min(1, dt * 10);
      this.swingT += dt * (this.keys.ShiftLeft ? 11.5 : 7.8);
    } else {
      this.vel.x *= Math.max(0, 1 - dt * 10);
      this.vel.z *= Math.max(0, 1 - dt * 10);
    }

    if (this.keys.Space && this.isGrounded) {
      this.vel.y = 6.8 * (GameState.isMonsterMode ? 1.15 : 1.0);
      this.isGrounded = false;
      if (GameState.isMonsterMode) SoundFX.playMonsterStep(this.rig.position, this.rig.position);
      else SoundFX.playSlap(0.65);
    }

    this.vel.y -= 16.5 * dt;
    this.rig.position.addScaledVector(this.vel, dt);
    resolveSphereColliders(this.rig.position, 0.34, 1.55, colliders, this.vel);

    if (this.rig.position.y <= 0) {
      this.rig.position.y = 0;
      this.vel.y = 0;
      this.isGrounded = true;
    }

    // Subtle first-person arm bobbing
    const hands = GameState.isMonsterMode ? this.monHands : this.survHands;
    hands[0].position.y = -0.25 + Math.sin(this.swingT) * 0.045;
    hands[1].position.y = -0.25 - Math.sin(this.swingT) * 0.045;

    if (this.held[0]) {
      const q = this.camera.getWorldQuaternion(new THREE.Quaternion());
      const hp = this.camera.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, -0.05, -1.12).applyQuaternion(q));
      this._moveHeld(0, hp, q);
    }
  }

  _updateVR(dt, colliders) {
    const session = this.renderer.xr.getSession();
    const sources = session ? Array.from(session.inputSources) : [];
    const pushSum = new THREE.Vector3();
    let anyTouch = false;
    const spdBonus = GameState.isMonsterMode ? 1.25 : 1.0;

    this.snapCd = Math.max(0, this.snapCd - dt);

    for (let i = 0; i < 2; i++) {
      const ctrl = this.controllers[i];
      const wp = ctrl.getWorldPosition(new THREE.Vector3());
      const wq = ctrl.getWorldQuaternion(new THREE.Quaternion());

      if (!this.vrInited) this.prevHandPos[i].copy(wp);
      const instV = wp.clone().sub(this.prevHandPos[i]).divideScalar(Math.max(dt, 0.004));
      this.handVel[i].lerp(instV, Math.min(1, dt * 16));

      // Match gamepad for this controller index
      const src = sources[i];
      const gp = src && src.gamepad;
      const gripNow = gp && gp.buttons[1] ? gp.buttons[1].pressed || gp.buttons[1].value > 0.55 : false;
      const trigNow = gp && gp.buttons[0] ? gp.buttons[0].pressed || gp.buttons[0].value > 0.65 : false;
      const axNow   = gp && gp.buttons[4] ? gp.buttons[4].pressed : false;
      const byNow   = gp && gp.buttons[5] ? gp.buttons[5].pressed : false;

      // Right thumbstick snap-turn
      if (src?.handedness === 'right' && gp?.axes?.length >= 4 && Math.abs(gp.axes[2]) > 0.65 && this.snapCd <= 0) {
        this.rig.rotation.y -= Math.sign(gp.axes[2]) * THREE.MathUtils.degToRad(35);
        this.snapCd = 0.28;
      }

      const pulse = (s, ms) => gp?.hapticActuators?.[0]?.pulse?.(s, ms);

      // 1. Physical hand press on any 3D TouchButton3D!
      for (const b of this.world.buttons) {
        const bp = b.group.getWorldPosition(new THREE.Vector3());
        if (wp.distanceTo(bp) < b.hitRadius + 0.08) {
          if (b.press()) pulse(0.5, 40);
        }
      }

      // 2. Grab / Throw / Gore / Chip / Monster Swipe
      const pb = this.prevBtns[i];
      if (GameState.isMonsterMode && byNow && !pb.by) {
        SoundFX.playMonsterRoar(this.rig.position, this.rig.position);
        MicSystem.emitNoise(this.rig.position.clone(), 1.2, 'monster_roar');
        pulse(0.9, 140);
      }

      if (gripNow && !pb.grip && !this.held[i]) {
        const near = this._findNearestVRGrabbable(wp, 0.34);
        if (near) { this.startGrab(i, near); pulse(0.45, 45); }
      } else if (!gripNow && pb.grip && this.held[i]) {
        this.releaseGrab(i, this.handVel[i].clone().multiplyScalar(GameState.isMonsterMode ? 2.0 : 1.45));
      }

      if (this.held[i]) {
        this._moveHeld(i, wp, wq);
        if (trigNow && !pb.trig) {
          if (this.held[i].type === 'chip') { this.held[i].ref.breakChip(); pulse(0.95, 120); }
          else if (this.held[i].type === 'gilla') {
            const g = this.held[i].ref;
            if (!g.skullOpened) g.popSkullCap();
            else if (!g.chipRipped) {
              const ch = g.ripAIChip();
              this.releaseGrab(i, new THREE.Vector3());
              if (ch) this.startGrab(i, { type: 'chip', ref: ch });
            }
            pulse(0.9, 100);
          }
        }
        if (axNow && !pb.ax && this.held[i]?.type === 'gilla') { this.held[i].ref.crushHead(); pulse(1.0, 150); }
        if (byNow && !pb.by && this.held[i]?.type === 'gilla' && !GameState.isMonsterMode) {
          this.held[i].ref.severNextLimb(); pulse(0.85, 90);
        }
      } else {
        // Free hand: check monster swipe on Gillas OR Gorilla hand locomotion against floor/walls!
        const swipeSpd = GameState.isMonsterMode ? 1.8 : 3.4;
        if (this.handVel[i].length() > swipeSpd) {
          const near = this._findNearestVRGrabbable(wp, 0.28);
          if (near?.type === 'gilla') {
            if (GameState.isMonsterMode) {
              near.ref.popSkullCap(); near.ref.severNextLimb(); near.ref.killBody(this.handVel[i].clone());
              pulse(1.0, 130);
            } else {
              near.ref.vel.addScaledVector(this.handVel[i], 1.2);
              SoundFX.playSlap(0.9, 'flesh');
              pulse(0.6, 50);
            }
          }
        }

        // Gorilla Hand Locomotion: touch floor (Y <= 0.09) or any solid wall/crate collider!
        let touched = wp.y <= 0.095;
        if (!touched) {
          for (const b of colliders) {
            if (b[6] === 'floor') continue;
            if (wp.x >= b[0]-0.09 && wp.x <= b[3]+0.09 && wp.y >= b[1]-0.09 && wp.y <= b[4]+0.09 && wp.z >= b[2]-0.09 && wp.z <= b[5]+0.09) {
              touched = true; break;
            }
          }
        }
        if (touched) {
          anyTouch = true;
          if (!this.wasTouch[i]) {
            pulse(0.35, 35);
            if (GameState.isMonsterMode) SoundFX.playMonsterStep(wp, wp);
            else SoundFX.playSlap(Math.min(1, instV.length() * 0.25), 'stone');
          }
          const push = this.prevHandPos[i].clone().sub(wp).divideScalar(Math.max(dt, 0.008));
          if (push.length() > 0.35) pushSum.add(push);
        }
        this.wasTouch[i] = touched;
      }

      this.prevHandPos[i].copy(wp);
      pb.grip = gripNow; pb.trig = trigNow; pb.ax = axNow; pb.by = byNow;
    }

    this.vrInited = true;

    if (pushSum.length() > 0.08) {
      const spd = Math.min(pushSum.length() * 1.18 * spdBonus, 10.2 * spdBonus);
      this.vel.copy(pushSum.normalize().multiplyScalar(spd));
    } else {
      this.vel.y -= 17.0 * dt;
      this.vel.multiplyScalar(anyTouch ? 0.84 : 0.985);
    }

    this.rig.position.addScaledVector(this.vel, dt);
    resolveSphereColliders(this.rig.position, 0.32, 1.5, colliders, this.vel);
    if (this.rig.position.y < 0) {
      this.rig.position.y = 0;
      if (this.vel.y < 0) this.vel.y = 0;
    }
  }

  _findNearestVRGrabbable(wp, maxR) {
    let best = null, bd = maxR;
    for (const c of this.entities.chips) {
      const d = wp.distanceTo(c.group.position);
      if (d < bd) { bd = d; best = { type: 'chip', ref: c }; }
    }
    for (const g of this.entities.gillas) {
      const d = wp.distanceTo(g.group.position.clone().add(new THREE.Vector3(0, 0.45, 0)));
      if (d < bd + 0.14) { bd = d; best = { type: 'gilla', ref: g }; }
    }
    for (const p of this.world.props) {
      const d = wp.distanceTo(p.position);
      if (d < bd) { bd = d; best = { type: 'prop', ref: p }; }
    }
    return best;
  }
}
