import * as THREE from 'three';
import { GameState, SKIN_PALETTE } from './state.js';
import { FACILITY_WAYPOINTS } from './maps_data.js';
import { SoundFX } from './audio.js';
import { MicSystem } from './mic.js';
import { tintModelFur, attachAnimatedMouth } from './world.js';

const SEVER_ORDER = ['UpperArm_L', 'UpperArm_R', 'Forearm_L', 'Hand_L', 'Forearm_R', 'Hand_R', 'Torso_Upper', 'Head_Group'];
const CHIP_LINES = [
  'ОШИБКА: ТЕЛО ОТКЛЮЧЕНО',
  'СИГНАЛ: 0%...',
  'НЕ ЛОМАЙ МЕНЯ!',
  'Я ВСЁ ЕЩЁ СЛЫШУ...',
  'BYSAFUL... ЗАЧЕМ?',
  'ДИНАМИК АКТИВЕН...'
];

export function resolveSphereColliders(pos, radius, height, colliders, vel = null) {
  for (const box of colliders) {
    const [x0, y0, z0, x1, y1, z1, tag] = box;
    if (tag === 'floor') continue;
    if (pos.y + height <= y0 || pos.y >= y1) continue;
    const cx = Math.max(x0, Math.min(pos.x, x1));
    const cz = Math.max(z0, Math.min(pos.z, z1));
    const dx = pos.x - cx;
    const dz = pos.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 < radius * radius) {
      const d = Math.sqrt(d2);
      if (d > 1e-4) {
        const push = radius - d;
        pos.x += (dx / d) * push;
        pos.z += (dz / d) * push;
      } else {
        // Inside box: push along shallowest axis
        const penL = Math.abs(pos.x - x0), penR = Math.abs(x1 - pos.x);
        const penF = Math.abs(pos.z - z0), penB = Math.abs(z1 - pos.z);
        const m = Math.min(penL, penR, penF, penB);
        if (m === penL) pos.x = x0 - radius;
        else if (m === penR) pos.x = x1 + radius;
        else if (m === penF) pos.z = z0 - radius;
        else pos.z = z1 + radius;
      }
      if (vel) { vel.x *= 0.4; vel.z *= 0.4; }
    }
  }
}

export class AIChipEntity {
  constructor(chipMesh, worldPos, sceneGroup, mgr) {
    this.mgr = mgr;
    this.isBroken = false;
    this.isGrabbed = false;
    this.vel = new THREE.Vector3((Math.random() - 0.5) * 1.4, 2.2, (Math.random() - 0.5) * 1.4);
    this.speakTimer = 0.6;
    this.pulseT = 0;

    this.group = new THREE.Group();
    this.group.position.copy(worldPos);
    this.group.userData.aiChip = this;
    sceneGroup.add(this.group);

    if (chipMesh) {
      this.visual = chipMesh;
      chipMesh.parent?.remove(chipMesh);
      chipMesh.position.set(0, 0, 0);
      chipMesh.rotation.set(0, 0, 0);
      chipMesh.scale.setScalar(1.35);
      chipMesh.visible = true;
      this.group.add(chipMesh);
    } else {
      this.visual = new THREE.Mesh(
        new THREE.BoxGeometry(0.09, 0.025, 0.09),
        new THREE.MeshStandardMaterial({ color: 0x102038, emissive: 0x10ccff, emissiveIntensity: 1.4 })
      );
      this.group.add(this.visual);
    }

    this.light = new THREE.PointLight(0x18e0ff, 1.6, 2.8);
    this.group.add(this.light);
    SoundFX.playChipVoice(this.group.position, null);
  }

  breakChip() {
    if (this.isBroken) return;
    this.isBroken = true;
    SoundFX.playChipBreak();
    this.light.visible = false;
    this.visual.scale.set(1.2, 0.45, 0.85);
    this.visual.traverse((o) => {
      if (o.isMesh) {
        o.material = new THREE.MeshStandardMaterial({ color: 0x101216, roughness: 0.85 });
      }
    });
    this.mgr.spawnSparks(this.group.position, 0x35ecff, 20);
    GameState.chipsBroken += 1;
    GameState.notifyStats();
  }

  update(dt, listenerPos, colliders) {
    if (!this.isGrabbed) {
      this.vel.y -= 13.5 * dt;
      this.group.position.addScaledVector(this.vel, dt);
      resolveSphereColliders(this.group.position, 0.07, 0.08, colliders, this.vel);
      if (this.group.position.y < 0.03) {
        this.group.position.y = 0.03;
        if (!this.isBroken && Math.abs(this.vel.y) > 3.2) {
          this.breakChip();
        }
        this.vel.y *= -0.35;
        this.vel.x *= 0.7;
        this.vel.z *= 0.7;
      } else {
        this.group.rotation.y += dt * 4.0;
      }
    }
    if (!this.isBroken) {
      this.pulseT += dt;
      const s = 1.0 + 0.08 * Math.sin(this.pulseT * 26);
      this.visual.scale.setScalar(1.35 * s);
      this.light.intensity = 0.8 + 1.1 * (0.5 + 0.5 * Math.sin(this.pulseT * 18));
      this.speakTimer -= dt;
      if (this.speakTimer <= 0) {
        this.speakTimer = 1.6 + Math.random() * 1.4;
        SoundFX.playChipVoice(this.group.position, listenerPos);
        this.mgr.showToast(`[ЧИП]: ${CHIP_LINES[Math.floor(Math.random() * CHIP_LINES.length)]}`);
      }
    }
  }
}

export class GillaEntity {
  constructor(assets, skinColor, wearCone, pos, sceneGroup, mgr) {
    this.mgr = mgr;
    this.isAlive = true;
    this.isGrabbed = false;
    this.skullOpened = false;
    this.chipRipped = false;
    this.headCrushed = false;

    this.group = new THREE.Group();
    this.group.position.copy(pos);
    this.group.userData.gilla = this;
    sceneGroup.add(this.group);

    this.model = assets.player.scene.clone(true);
    this.group.add(this.model);

    this.nodes = {};
    this.goreMeshes = [];
    this.detached = {};
    this.model.traverse((o) => {
      if (o.name) this.nodes[o.name] = o;
      if (o.isMesh) {
        const n = o.name || '';
        if (n.startsWith('Gore_') || n.startsWith('Bone_') || n.startsWith('Brain_') || n.startsWith('AI_Chip') || n.startsWith('Chip_')) {
          this.goreMeshes.push(o);
        }
      }
    });

    this.mouthMesh = attachAnimatedMouth(this.model);
    tintModelFur(this.model, skinColor);

    if (wearCone && this.nodes.SkullCap_Group) {
      const cone = assets.cone.scene.clone(true);
      cone.scale.setScalar(0.56);
      cone.position.set(0, 0.075, 0);
      this.nodes.SkullCap_Group.add(cone);
    }

    this._refreshGoreVisibility();

    this.vel = new THREE.Vector3();
    this.hopTimer = 0.5 + Math.random();
    this.chirpTimer = 3.0 + Math.random() * 5.0;
    this.dir = new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize();
    this.swingT = Math.random() * 6;
    this.mouthOpenT = 0;
    this.deadTilt = 0;
  }

  _isGoreVisible(name) {
    if (this.skullOpened || this.chipRipped || this.headCrushed) {
      if (['Gore_Head_Cavity', 'Bone_Head_SkullRim', 'Gore_SkullCap_Flesh', 'Bone_SkullCap_Rim',
           'Brain_L', 'Brain_R', 'AI_Chip', 'AI_Chip_Pins', 'Chip_Wires_Cyan', 'Chip_Wires_Red'].includes(name)) {
        if (this.chipRipped && (name === 'Chip_Wires_Cyan' || name === 'Chip_Wires_Red')) return false;
        return true;
      }
    }
    if (this.detached.Head_Group && name.includes('Neck')) return true;
    if (this.detached.Torso_Upper && (name.includes('Torso') || name.includes('Ribs'))) return true;
    if (this.detached.UpperArm_L && (name.includes('ShoulderSocket_L') || name.includes('UpperArm_Prox_L') || name.includes('Humerus_Top_L'))) return true;
    if (this.detached.Forearm_L && (name.includes('UpperArm_Dist_L') || name.includes('Humerus_Bot_L') || name.includes('Forearm_Prox_L') || name.includes('Ulna_Top_L'))) return true;
    if (this.detached.Hand_L && (name.includes('Forearm_Dist_L') || name.includes('Wrist_L') || name.includes('Carpal'))) return true;
    if (this.detached.UpperArm_R && (name.includes('ShoulderSocket_R') || name.includes('UpperArm_Prox_R') || name.includes('Humerus_Top_R'))) return true;
    if (this.detached.Forearm_R && (name.includes('UpperArm_Dist_R') || name.includes('Humerus_Bot_R') || name.includes('Forearm_Prox_R') || name.includes('Ulna_Top_R'))) return true;
    if (this.detached.Hand_R && (name.includes('Forearm_Dist_R') || name.includes('Wrist_R') || name.includes('Carpal'))) return true;
    return false;
  }

  _refreshGoreVisibility() {
    for (const m of this.goreMeshes) m.visible = this._isGoreVisible(m.name);
  }

  getHeadPos() {
    const v = new THREE.Vector3(0, 0.72, 0);
    return this.group.localToWorld(v);
  }

  popSkullCap(impulse = null) {
    if (this.skullOpened || this.detached.Head_Group) return false;
    this.skullOpened = true;
    SoundFX.playSkullCrack();
    const hp = this.getHeadPos();
    this.mgr.spawnBloodBurst(hp, 26);
    this.mgr.spawnBloodPuddle(this.group.position);
    this._refreshGoreVisibility();
    const cap = this.nodes.SkullCap_Group;
    if (cap) this.mgr.detachChunk(cap, impulse || new THREE.Vector3((Math.random()-0.5)*2, 2.8, (Math.random()-0.5)*2));
    return true;
  }

  ripAIChip() {
    if (this.chipRipped || this.detached.Head_Group) return null;
    if (!this.skullOpened) this.popSkullCap();
    this.chipRipped = true;
    SoundFX.playFleshRip();
    const hp = this.getHeadPos();
    this.mgr.spawnBloodBurst(hp, 36);
    this.mgr.spawnBloodPuddle(this.group.position);
    this._refreshGoreVisibility();
    const chip = this.mgr.spawnLivingChip(this.nodes.AI_Chip, hp.clone().add(new THREE.Vector3(0, 0.08, 0)));
    this.killBody(new THREE.Vector3((Math.random() - 0.5) * 1.5, 0.4, (Math.random() - 0.5) * 1.5));
    return chip;
  }

  crushHead() {
    if (this.headCrushed || this.detached.Head_Group) return;
    this.headCrushed = true;
    SoundFX.playSkullCrack();
    const hp = this.getHeadPos();
    this.mgr.spawnBloodBurst(hp, 48);
    this.mgr.spawnBloodPuddle(this.group.position);
    if (!this.skullOpened) this.popSkullCap();
    if (this.nodes.Head_Group) this.nodes.Head_Group.scale.set(1.22, 0.36, 1.18);
    if (!this.chipRipped) {
      const chip = this.ripAIChip();
      if (chip) chip.breakChip();
    } else {
      this.killBody(new THREE.Vector3(0, 0.3, -1.2));
    }
  }

  severNextLimb(impulse = null) {
    for (const partName of SEVER_ORDER) {
      if (!this.detached[partName] && this.nodes[partName]) {
        this.detached[partName] = true;
        if (partName === 'UpperArm_L') { this.detached.Forearm_L = true; this.detached.Hand_L = true; }
        if (partName === 'Forearm_L') this.detached.Hand_L = true;
        if (partName === 'UpperArm_R') { this.detached.Forearm_R = true; this.detached.Hand_R = true; }
        if (partName === 'Forearm_R') this.detached.Hand_R = true;
        const nd = this.nodes[partName];
        const wp = new THREE.Vector3();
        nd.getWorldPosition(wp);
        SoundFX.playFleshRip();
        this.mgr.spawnBloodBurst(wp, 32);
        this.mgr.spawnBloodPuddle(wp);
        this._refreshGoreVisibility();
        this.mgr.detachChunk(nd, impulse || new THREE.Vector3((Math.random()-0.5)*3, 2.5, (Math.random()-0.5)*3));
        if (partName === 'Head_Group' || partName === 'Torso_Upper') {
          this.killBody(new THREE.Vector3((Math.random()-0.5)*2, 0.2, (Math.random()-0.5)*2));
        }
        return true;
      }
    }
    return false;
  }

  killBody(pushVel) {
    if (!this.isAlive) return;
    this.isAlive = false;
    this.vel.add(pushVel);
    this.mgr.spawnBloodPuddle(this.group.position);
    GameState.gillasKilled += 1;
    GameState.notifyStats();
  }

  update(dt, listenerPos, colliders) {
    if (this.isGrabbed) {
      this.swingT += dt * 15;
      if (this.nodes.Arm_L_Root && !this.detached.UpperArm_L) this.nodes.Arm_L_Root.rotation.x = Math.sin(this.swingT) * 0.55;
      if (this.nodes.Arm_R_Root && !this.detached.UpperArm_R) this.nodes.Arm_R_Root.rotation.x = -Math.sin(this.swingT) * 0.55;
      if (this.mouthMesh) this.mouthMesh.scale.y = 1.35;
      return;
    }

    if (!this.isAlive) {
      this.deadTilt = Math.min(1.42, this.deadTilt + dt * 4.5);
      this.model.rotation.x = -this.deadTilt;
      this.vel.y -= 15 * dt;
      this.group.position.addScaledVector(this.vel, dt);
      resolveSphereColliders(this.group.position, 0.28, 0.8, colliders, this.vel);
      if (this.group.position.y < 0.14) {
        this.group.position.y = 0.14;
        this.vel.y = 0;
        this.vel.x *= 0.78;
        this.vel.z *= 0.78;
      }
      return;
    }

    // Live sandbox Gilla behavior (hops around Main Plant & chirps!)
    this.swingT += dt * 3.8;
    this.mouthOpenT = Math.max(0, this.mouthOpenT - dt);
    if (this.nodes.Arm_L_Root && !this.detached.UpperArm_L) this.nodes.Arm_L_Root.rotation.x = Math.sin(this.swingT) * 0.22;
    if (this.nodes.Arm_R_Root && !this.detached.UpperArm_R) this.nodes.Arm_R_Root.rotation.x = -Math.sin(this.swingT) * 0.22;
    if (this.mouthMesh) {
      const ty = this.mouthOpenT > 0 ? 1.25 : 0.18;
      this.mouthMesh.scale.y += (ty - this.mouthMesh.scale.y) * Math.min(1, dt * 18);
    }

    this.hopTimer -= dt;
    if (this.hopTimer <= 0 && this.group.position.y <= 0.04) {
      this.hopTimer = 1.0 + Math.random() * 1.2;
      const toCenter = new THREE.Vector3(0 - this.group.position.x, 0, 1.0 - this.group.position.z);
      if (toCenter.length() > 5.8) {
        this.dir.copy(toCenter.normalize());
      } else {
        const ang = (Math.random() - 0.5) * 2.2;
        this.dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), ang).normalize();
      }
      this.vel.set(this.dir.x * 2.5, 3.1, this.dir.z * 2.5);
    }

    this.vel.y -= 14.5 * dt;
    this.group.position.addScaledVector(this.vel, dt);
    resolveSphereColliders(this.group.position, 0.26, 0.85, colliders, this.vel);

    if (this.group.position.y < 0) {
      if (this.vel.length() > 6.2 && !this.skullOpened) this.popSkullCap();
      this.group.position.y = 0;
      this.vel.y = 0;
      this.vel.x *= 0.65;
      this.vel.z *= 0.65;
    }

    const tyaw = Math.atan2(this.dir.x, this.dir.z);
    this.model.rotation.y += (tyaw - this.model.rotation.y) * Math.min(1, dt * 6);

    this.chirpTimer -= dt;
    if (this.chirpTimer <= 0) {
      this.chirpTimer = 5.0 + Math.random() * 7.0;
      SoundFX.playChirp(this.group.position, listenerPos);
      this.mouthOpenT = 0.35;
    }
  }
}

export class MonsterEntity {
  constructor(assets, spawnPos, sceneGroup, mgr) {
    this.mgr = mgr;
    this.state = 'PATROL'; // PATROL | INVESTIGATE | CHASE | BANG_DOOR
    this.group = new THREE.Group();
    this.group.position.copy(spawnPos);
    sceneGroup.add(this.group);

    this.model = assets.monster.scene.clone(true);
    this.group.add(this.model);

    this.torso = this.model.getObjectByName('Monster_Torso');
    this.jaw   = this.model.getObjectByName('Monster_Jaw');
    this.armL  = this.model.getObjectByName('Monster_Arm_L_Root');
    this.armR  = this.model.getObjectByName('Monster_Arm_R_Root');

    this.wpIdx = 7; // Starts in Lab Corridor T-junction!
    this.targetPos = new THREE.Vector3(FACILITY_WAYPOINTS[7].x, 0, FACILITY_WAYPOINTS[7].z);
    this.chaseTarget = null;
    this.blockedDoor = null;

    this.runT = 0;
    this.stepCd = 0;
    this.roarCd = 0;
    this.attackCd = 0;
    this.stateTimer = 0;
    this.bangCount = 0;
    this.bangTimer = 0;

    SoundFX.playMonsterRoar(this.group.position, null);
  }

  onHearSound(worldPos, loudness, tag) {
    if (this.state === 'BANG_DOOR') return;
    if (tag === 'player_voice' && GameState.isMonsterMode) return;
    const maxRange = 22.0 * Math.max(0.4, loudness);
    if (this.group.position.distanceTo(worldPos) <= maxRange) {
      this.targetPos.set(worldPos.x, 0, worldPos.z);
      if (this.state !== 'CHASE') {
        this.state = 'INVESTIGATE';
        this.stateTimer = 8.0;
        if (this.roarCd <= 0) {
          SoundFX.playMonsterRoar(this.group.position, worldPos);
          this.roarCd = 3.0;
        }
      }
    }
  }

  _pickNextWaypoint() {
    const wp = FACILITY_WAYPOINTS[this.wpIdx] || FACILITY_WAYPOINTS[0];
    const nextId = wp.neighbors[Math.floor(Math.random() * wp.neighbors.length)];
    this.wpIdx = nextId;
    const nxt = FACILITY_WAYPOINTS[nextId];
    this.targetPos.set(nxt.x, 0, nxt.z);
  }

  _hasLOS(pA, pB, colliders) {
    const dx = pB.x - pA.x, dz = pB.z - pA.z;
    const dist = Math.hypot(dx, dz);
    const steps = Math.ceil(dist / 0.45);
    for (let s = 1; s < steps; s++) {
      const f = s / steps;
      const sx = pA.x + dx * f;
      const sz = pA.z + dz * f;
      for (const b of colliders) {
        if (b[6] === 'floor' || b[6] === 'glass' || b[6] === 'crate' || b[6] === 'console') continue;
        if (b[1] <= 1.2 && b[4] >= 1.2 && sx >= b[0] && sx <= b[3] && sz >= b[2] && sz <= b[5]) {
          return false;
        }
      }
    }
    return true;
  }

  _checkClosedDoorAhead(dir, doors) {
    const probeX = this.group.position.x + dir.x * 1.15;
    const probeZ = this.group.position.z + dir.z * 1.15;
    for (const d of doors) {
      if (!d.isBlocking()) continue;
      const b = d.colliderBox;
      if (probeX >= b[0] - 0.35 && probeX <= b[3] + 0.35 && probeZ >= b[2] - 0.35 && probeZ <= b[5] + 0.35) {
        return d;
      }
    }
    return null;
  }

  update(dt, playerPos, onPlayerCaught, gillas, doors, colliders) {
    this.stepCd = Math.max(0, this.stepCd - dt);
    this.roarCd = Math.max(0, this.roarCd - dt);
    this.attackCd = Math.max(0, this.attackCd - dt);
    this.stateTimer = Math.max(0, this.stateTimer - dt);

    // 1. Scan line of sight for player or live Gillas
    if (this.state !== 'BANG_DOOR') {
      let best = null;
      let bestDist = 14.5;
      if (!GameState.isMonsterMode && playerPos) {
        const dp = this.group.position.distanceTo(playerPos);
        if (dp < bestDist && this._hasLOS(this.group.position, playerPos, colliders)) {
          bestDist = dp;
          best = { type: 'player', pos: playerPos };
        }
      }
      if (!best) {
        for (const g of gillas) {
          if (!g.isAlive) continue;
          const dg = this.group.position.distanceTo(g.group.position);
          if (dg < bestDist && this._hasLOS(this.group.position, g.group.position, colliders)) {
            bestDist = dg;
            best = { type: 'gilla', ref: g, pos: g.group.position };
          }
        }
      }
      if (best) {
        if (this.state !== 'CHASE' && this.roarCd <= 0) {
          SoundFX.playMonsterRoar(this.group.position, playerPos);
          this.roarCd = 3.2;
        }
        this.state = 'CHASE';
        this.chaseTarget = best;
        this.stateTimer = 7.5;
      }
    }

    // 2. Execute current AI state
    let moveSpd = 0;
    if (this.state === 'PATROL') {
      moveSpd = 3.1;
      if (Math.hypot(this.targetPos.x - this.group.position.x, this.targetPos.z - this.group.position.z) < 1.1) {
        this._pickNextWaypoint();
      }
    } else if (this.state === 'INVESTIGATE') {
      moveSpd = 4.8;
      if (Math.hypot(this.targetPos.x - this.group.position.x, this.targetPos.z - this.group.position.z) < 1.3 || this.stateTimer <= 0) {
        this.state = 'PATROL';
        this._pickNextWaypoint();
      }
    } else if (this.state === 'CHASE') {
      moveSpd = 5.8;
      if (this.chaseTarget) {
        if (this.chaseTarget.type === 'gilla' && !this.chaseTarget.ref.isAlive) {
          this.chaseTarget = null; this.state = 'PATROL'; this._pickNextWaypoint();
        } else if (this.chaseTarget.type === 'player' && GameState.isMonsterMode) {
          this.chaseTarget = null; this.state = 'PATROL'; this._pickNextWaypoint();
        } else {
          const tp = this.chaseTarget.type === 'player' ? playerPos : this.chaseTarget.ref.group.position;
          this.targetPos.set(tp.x, 0, tp.z);
          if (Math.hypot(tp.x - this.group.position.x, tp.z - this.group.position.z) < 1.35 && this.attackCd <= 0) {
            this.attackCd = 0.9;
            if (this.chaseTarget.type === 'gilla') {
              const g = this.chaseTarget.ref;
              SoundFX.playMonsterRoar(this.group.position, playerPos);
              g.popSkullCap();
              g.severNextLimb();
              g.severNextLimb();
              g.killBody(new THREE.Vector3((Math.random()-0.5)*4, 1.5, (Math.random()-0.5)*4));
              this.chaseTarget = null; this.state = 'PATROL'; this._pickNextWaypoint();
            } else {
              SoundFX.playMonsterRoar(this.group.position, playerPos);
              SoundFX.playFleshRip();
              onPlayerCaught();
              this.chaseTarget = null; this.state = 'PATROL'; this._pickNextWaypoint();
            }
          }
        }
      }
      if (!this.chaseTarget || this.stateTimer <= 0) {
        this.chaseTarget = null; this.state = 'PATROL'; this._pickNextWaypoint();
      }
    } else if (this.state === 'BANG_DOOR') {
      if (!this.blockedDoor || !this.blockedDoor.isBlocking()) {
        this.blockedDoor = null;
        this.state = this.chaseTarget ? 'CHASE' : 'PATROL';
      } else {
        this.bangTimer -= dt;
        if (this.bangTimer <= 0) {
          if (this.bangCount > 0) {
            this.bangCount--;
            this.bangTimer = 0.72;
            this.blockedDoor.bang(playerPos);
            this.mgr.spawnSparks(new THREE.Vector3(this.blockedDoor.x, 1.4, this.blockedDoor.z), 0xffb830, 14);
            if (this.armL) this.armL.rotation.x = -1.35;
            if (this.armR) this.armR.rotation.x = -1.35;
          } else {
            this.blockedDoor = null;
            this.chaseTarget = null;
            this.state = 'PATROL';
            this._pickNextWaypoint();
          }
        }
      }
    }

    // 3. Move & slam-door check
    let moving = false;
    if (moveSpd > 0) {
      const dx = this.targetPos.x - this.group.position.x;
      const dz = this.targetPos.z - this.group.position.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.12) {
        const dir = new THREE.Vector3(dx / d, 0, dz / d);
        const closedDoor = this._checkClosedDoorAhead(dir, doors);
        if (closedDoor) {
          this.blockedDoor = closedDoor;
          this.state = 'BANG_DOOR';
          this.bangCount = 3;
          this.bangTimer = 0.18;
          SoundFX.playMonsterRoar(this.group.position, playerPos);
        } else {
          moving = true;
          this.group.position.x += dir.x * moveSpd * dt;
          this.group.position.z += dir.z * moveSpd * dt;
          resolveSphereColliders(this.group.position, 0.36, 1.5, colliders, null);
          const tyaw = Math.atan2(dir.x, dir.z);
          this.model.rotation.y += (tyaw - this.model.rotation.y) * Math.min(1, dt * 8.5);
        }
      }
    }

    // 4. Procedural horror animation (heavy footsteps, lunging arms, wide-open hinged black jaw!)
    const freq = this.state === 'CHASE' ? 13 : (this.state === 'INVESTIGATE' ? 9.5 : 5.8);
    this.runT += dt * (moving ? freq : 2.2);
    if (moving && this.stepCd <= 0) {
      this.stepCd = this.state === 'CHASE' ? 0.24 : 0.42;
      SoundFX.playMonsterStep(this.group.position, playerPos);
    }
    if (this.state !== 'BANG_DOOR') {
      const swing = moving ? (this.state === 'CHASE' ? 0.92 : 0.46) : 0.12;
      if (this.armL) this.armL.rotation.x += (-0.35 + Math.sin(this.runT) * swing - this.armL.rotation.x) * Math.min(1, dt * 14);
      if (this.armR) this.armR.rotation.x += (-0.35 - Math.sin(this.runT) * swing - this.armR.rotation.x) * Math.min(1, dt * 14);
    }
    if (this.torso) {
      this.torso.rotation.z = Math.sin(this.runT) * (moving ? 0.14 : 0.03);
      this.torso.rotation.x = this.state === 'CHASE' ? 0.22 : 0.08;
    }
    if (this.jaw) {
      const jDeg = (this.state === 'CHASE' || this.state === 'BANG_DOOR') ? 42 : (this.state === 'INVESTIGATE' ? 18 : 5 + 3 * Math.sin(this.runT));
      this.jaw.rotation.x += (THREE.MathUtils.degToRad(jDeg) - this.jaw.rotation.x) * Math.min(1, dt * 10);
    }
  }
}

export class EntityManager {
  constructor(scene, assets, showToast) {
    this.scene = scene;
    this.assets = assets;
    this.showToast = showToast;
    this.group = new THREE.Group();
    this.scene.add(this.group);

    this.gillas = [];
    this.monsters = [];
    this.chips = [];
    this.chunks = [];
    this.particles = [];
    this.puddles = [];

    MicSystem.onNoise((pos, loud, tag) => {
      for (const m of this.monsters) m.onHearSound(pos, loud, tag);
    });
  }

  clearAll() {
    while (this.group.children.length > 0) this.group.remove(this.group.children[0]);
    this.gillas = [];
    this.monsters = [];
    this.chips = [];
    this.chunks = [];
    this.particles = [];
    this.puddles = [];
  }

  spawnGilla(pos = null, palIdx = -1) {
    if (this.gillas.length >= 10) {
      const old = this.gillas.shift();
      this.group.remove(old.group);
    }
    const idx = palIdx >= 0 ? palIdx : Math.floor(Math.random() * SKIN_PALETTE.length);
    const p = pos || new THREE.Vector3((Math.random() - 0.5) * 6.0, 0.45, -1.5 + Math.random() * 4.2);
    const wearCone = (idx === 0 && Math.random() < 0.45) || GameState.coneEnabled;
    const g = new GillaEntity(this.assets, SKIN_PALETTE[idx].color, wearCone, p, this.group, this);
    this.gillas.push(g);
    SoundFX.playSpawn();
    return g;
  }

  spawnMonster() {
    if (this.monsters.length >= 2) {
      const old = this.monsters.shift();
      this.group.remove(old.group);
    }
    // Spawns deep in the dark Lab Corridor — hunts through doors & hears your mic!
    const m = new MonsterEntity(this.assets, new THREE.Vector3(-4.5, 0, -9.8), this.group, this);
    this.monsters.push(m);
    this.showToast('ОБЪЕКТ-09 ВЫПУЩЕН В ЛАБ-КОРИДОР! НЕ ШУМИ!');
    return m;
  }

  spawnLivingChip(meshNode, worldPos) {
    const ch = new AIChipEntity(meshNode, worldPos, this.group, this);
    this.chips.push(ch);
    return ch;
  }

  detachChunk(node3d, vel) {
    const wp = new THREE.Vector3();
    const wq = new THREE.Quaternion();
    node3d.getWorldPosition(wp);
    node3d.getWorldQuaternion(wq);
    node3d.parent?.remove(node3d);
    const wrap = new THREE.Group();
    wrap.position.copy(wp);
    wrap.quaternion.copy(wq);
    node3d.position.set(0, 0, 0);
    node3d.rotation.set(0, 0, 0);
    wrap.add(node3d);
    this.group.add(wrap);
    this.chunks.push({
      obj: wrap,
      vel: vel.clone(),
      ang: new THREE.Vector3((Math.random()-0.5)*7, (Math.random()-0.5)*6, (Math.random()-0.5)*7)
    });
  }

  spawnBloodBurst(origin, count = 28) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x8f060a, roughness: 0.14 });
    const geo = new THREE.SphereGeometry(0.018, 6, 6);
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(origin);
      this.group.add(m);
      this.particles.push({
        mesh: m,
        vel: new THREE.Vector3((Math.random()-0.5)*3.4, 1.0 + Math.random()*2.6, (Math.random()-0.5)*3.4),
        life: 0.9 + Math.random() * 0.4
      });
    }
  }

  spawnSparks(origin, colorHex = 0x35ecff, count = 16) {
    const mat = new THREE.MeshBasicMaterial({ color: colorHex });
    const geo = new THREE.BoxGeometry(0.016, 0.016, 0.016);
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(origin);
      this.group.add(m);
      this.particles.push({
        mesh: m,
        vel: new THREE.Vector3((Math.random()-0.5)*4.5, 1.2 + Math.random()*3.0, (Math.random()-0.5)*4.5),
        life: 0.45 + Math.random() * 0.35
      });
    }
  }

  spawnBloodPuddle(nearPos) {
    if (this.puddles.length >= 42) {
      const old = this.puddles.shift();
      this.group.remove(old);
    }
    const r = 0.22 + Math.random() * 0.26;
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(r, r * 1.08, 0.008, 12),
      new THREE.MeshStandardMaterial({ color: 0x6e0408, roughness: 0.12, metalness: 0.06 })
    );
    mesh.position.set(nearPos.x, 0.006, nearPos.z);
    this.group.add(mesh);
    this.puddles.push(mesh);
  }

  update(dt, playerPos, onPlayerCaught, doors, colliders) {
    for (const g of this.gillas) g.update(dt, playerPos, colliders);
    for (const m of this.monsters) m.update(dt, playerPos, onPlayerCaught, this.gillas, doors, colliders);
    for (const c of this.chips) c.update(dt, playerPos, colliders);

    for (const ch of this.chunks) {
      ch.vel.y -= 13.5 * dt;
      ch.obj.position.addScaledVector(ch.vel, dt);
      if (ch.obj.position.y < 0.06) {
        ch.obj.position.y = 0.06;
        ch.vel.y *= -0.28;
        ch.vel.x *= 0.65;
        ch.vel.z *= 0.65;
        ch.ang.multiplyScalar(0.65);
      } else {
        ch.obj.rotation.x += ch.ang.x * dt;
        ch.obj.rotation.y += ch.ang.y * dt;
        ch.obj.rotation.z += ch.ang.z * dt;
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.group.remove(p.mesh);
        this.particles.splice(i, 1);
      } else {
        p.vel.y -= 12.0 * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        if (p.mesh.position.y < 0.01) {
          p.mesh.position.y = 0.01;
          p.vel.multiplyScalar(0.3);
        }
      }
    }
  }
}
