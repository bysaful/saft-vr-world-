import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GameState } from './state.js';
import { SoundFX } from './audio.js';
import { MicSystem } from './mic.js';
import { WorldManager } from './world.js';
import { EntityManager } from './entities.js';
import { PlayerRig } from './player.js';

const canvas = document.getElementById('vr-canvas');
const statusEl = document.getElementById('loading-status');
const btnVR = document.getElementById('btn-enter-vr');
const btnFlat = document.getElementById('btn-enter-flat');
const startOverlay = document.getElementById('start-overlay');
const toastEl = document.getElementById('toast-msg');

let toastTimer = null;
function showToast(msg) {
  if (!toastEl) return;
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2600);
}

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;
renderer.xr.enabled = true;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.04, 120);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// Load all 5 modular GLB files from ./models/
const loader = new GLTFLoader();
const loadGLB = (url) => new Promise((res, rej) => loader.load(url, res, undefined, rej));

async function boot() {
  try {
    const [player, monster, lobby, facility, cone] = await Promise.all([
      loadGLB('./models/safty_player.glb'),
      loadGLB('./models/safty_monster.glb'),
      loadGLB('./models/gilla_lobby.glb'),
      loadGLB('./models/gilla_facility.glb'),
      loadGLB('./models/traffic_cone.glb'),
    ]);
    const assets = { player, monster, lobby, facility, cone };
    statusEl.textContent = 'Все 5 моделей (.glb) загружены! Выбирай режим запуска:';

    const entities = new EntityManager(scene, assets, showToast);
    let playerRig = null;

    const world = new WorldManager(scene, assets, {
      switchToFacility: () => {
        SoundFX.playDoorSlide(null, null);
        entities.clearAll();
        world.loadFacility();
        playerRig.teleportTo(0, 0, 11.4, 0);
        // Spawn 2 friendly sandbox Gillas inside Main Plant!
        entities.spawnGilla(new THREE.Vector3(-1.8, 0.45, 0.2), 2);
        entities.spawnGilla(new THREE.Vector3( 1.9, 0.45, 1.4), 4);
        showToast('SECTOR 02 // ЗАБРОШЕННЫЙ КОМПЛЕКС (5 бронедверей + Монстр)');
      },
      switchToLobby: () => {
        SoundFX.playDoorSlide(null, null);
        entities.clearAll();
        world.loadLobby();
        playerRig.teleportTo(0, 0, -1.8, 0);
        showToast('LOBBY HUB // Комп SAFTY + Зеркало + Пульт записей');
      },
      spawnGilla: () => entities.spawnGilla(),
      spawnMonster: () => entities.spawnMonster(),
      clearEntities: () => {
        entities.clearAll();
        showToast('Цех очищен.');
      }
    });

    playerRig = new PlayerRig(scene, camera, renderer, assets, world, entities, showToast);
    GameState.on('skin', () => world.syncSkinVisuals());
    GameState.on('stats', () => {
      if (GameState.currentScene === 'lobby' && world.pcTab === 2) world._drawPCTab(2);
    });

    // Start inside Dedicated Bunker Lobby!
    world.loadLobby();
    playerRig.teleportTo(0, 0, -1.8, 0);

    // Enable Flat & WebXR buttons
    btnFlat.disabled = false;
    if (navigator.xr) {
      const ok = await navigator.xr.isSessionSupported('immersive-vr').catch(() => false);
      btnVR.disabled = !ok;
      if (!ok) btnVR.textContent = 'VR НЕ НАЙДЕН (ОТКРОЙ В QUEST 3S)';
    } else {
      btnVR.textContent = 'VR НЕДОСТУПЕН НА ЭТОМ УСТРОЙСТВЕ';
    }

    btnFlat.addEventListener('click', async () => {
      SoundFX.init();
      await MicSystem.enableMicrophone();
      startOverlay.classList.add('hidden');
      document.getElementById('crosshair')?.classList.remove('hidden');
      if (playerRig.isMobile) {
        document.getElementById('touch-ui')?.classList.remove('hidden');
      } else {
        canvas.requestPointerLock?.();
      }
      showToast('Добро пожаловать в SAFTY VR 0.1 test!');
    });

    btnVR.addEventListener('click', async () => {
      SoundFX.init();
      await MicSystem.enableMicrophone();
      try {
        const session = await navigator.xr.requestSession('immersive-vr', {
          optionalFeatures: ['local-floor', 'bounded-floor']
        });
        session.addEventListener('end', () => {
          playerRig.onExitVR();
          startOverlay.classList.remove('hidden');
        });
        await renderer.xr.setSession(session);
        startOverlay.classList.add('hidden');
        playerRig.onEnterVR();
      } catch (xrErr) {
        showToast('Ошибка WebXR: ' + xrErr.message);
      }
    });

    // Main 90Hz WebXR / 60Hz Flat loop
    let lastTime = performance.now();
    renderer.setAnimationLoop((now) => {
      const dt = Math.min(0.05, (now - lastTime) * 0.001);
      lastTime = now;
      const tSec = now * 0.001;

      const pPos = playerRig.rig.position;
      MicSystem.update(dt, pPos);
      playerRig.update(dt);
      world.update(dt, tSec);
      entities.update(dt, pPos, () => playerRig.onCaughtByMonster(), world.doors, world.getActiveColliders());

      renderer.render(scene, camera);
    });
  } catch (err) {
    console.error(err);
    statusEl.textContent = 'Ошибка загрузки моделей! Запускай через GitHub Pages или локальный сервер (не file://).';
  }
}

boot();
