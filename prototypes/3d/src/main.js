import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  MAP_SIZE, OBSTACLES, PLAYER_MAX_HP, TANK_NAMES, forward2D,
} from './config.js';
import { getTheme, THEMES } from './themes.js';
import { buildWorld } from './world.js';
import { createTank, updateTank } from './tanks.js';
import { Effects } from './effects.js';
import { MockGame } from './mockGame.js';

const params = new URLSearchParams(location.search);
const themeKey = params.get('theme') || 'desert';
const camMode = params.get('cam') || 'tactical';
const scenario = params.get('scene') || 'battle';
const freezeAt = params.has('freeze') ? parseFloat(params.get('freeze')) : null;
const play = params.get('play') === '1';
const clean = params.get('ui') === '0';
const theme = getTheme(themeKey);

// ---------------------------------------------------------------------------
// Renderer / scene
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = theme.exposure;
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(theme.clear);
scene.fog = new THREE.Fog(theme.fog.color, theme.fog.near, theme.fog.far);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.35;

const hemi = new THREE.HemisphereLight(theme.hemi.sky, theme.hemi.ground, theme.hemi.intensity);
scene.add(hemi);
const sun = new THREE.DirectionalLight(theme.sun.color, theme.sun.intensity);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -1100; sun.shadow.camera.right = 1100;
sun.shadow.camera.top = 1100; sun.shadow.camera.bottom = -1100;
sun.shadow.camera.near = 10; sun.shadow.camera.far = 4000;
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 1.5;
scene.add(sun, sun.target);
const sunDir = new THREE.Vector3(...theme.sun.dir).normalize();

window.__scene = scene;
const world = buildWorld(scene, theme, renderer, params.get('scenery') !== '0');
const effects = new Effects(scene, theme);
const game = new MockGame({ seed: 7, scenario });

// ---------------------------------------------------------------------------
// Camera rig
// ---------------------------------------------------------------------------
const aspect = window.innerWidth / window.innerHeight;
let camera;
if (camMode === 'iso') {
  const h = 1050;
  camera = new THREE.OrthographicCamera(-h * aspect / 2, h * aspect / 2, h / 2, -h / 2, 1, 8000);
} else {
  camera = new THREE.PerspectiveCamera(camMode === 'chase' ? 55 : 38, aspect, 5, 9000);
}
const camFocus = new THREE.Vector3();
let camInit = false;

function updateCamera(me, dt) {
  const [ax, az] = forward2D(me.turretDirection);
  let focus; let offset;
  if (scenario === 'lineup') {
    focus = new THREE.Vector3(2250, 20, 2265);
    offset = new THREE.Vector3(-90, 380, 590);
  } else if (camMode === 'chase') {
    // behind and above the turret, looking ahead
    focus = new THREE.Vector3(me.x + ax * 260, 30, me.y + az * 260);
    offset = new THREE.Vector3(-ax * 520, 330, -az * 520);
  } else if (camMode === 'iso') {
    focus = new THREE.Vector3(me.x + ax * 90, 0, me.y + az * 90);
    offset = new THREE.Vector3(-1400, 1700, 1400);
  } else {
    // tactical: screen-aligned like the 2D game (W = up), tilted ~58deg, with aim look-ahead
    focus = new THREE.Vector3(me.x + ax * 110, 0, me.y + az * 110);
    offset = new THREE.Vector3(0, 1080, 720);
  }
  const k = camInit ? Math.min(1, dt * 5) : 1;
  camFocus.lerp(focus, k);
  camera.position.copy(camFocus).add(offset);
  camera.lookAt(camFocus);
  camInit = true;

  // keep the shadow frustum centred on the action
  sun.target.position.copy(camFocus);
  sun.position.copy(camFocus).addScaledVector(sunDir, 2000);
}

// ---------------------------------------------------------------------------
// Post-processing
// ---------------------------------------------------------------------------
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
window.__bloom = null;
const bloom = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), theme.bloom.strength, theme.bloom.radius, theme.bloom.threshold);
composer.addPass(bloom);
window.__bloom = bloom;
composer.addPass(new OutputPass());
effects.setCamera(camera, window.innerHeight * renderer.getPixelRatio());

// ---------------------------------------------------------------------------
// HUD (HTML overlay, mirrors existing DOM UI)
// ---------------------------------------------------------------------------
const labelsEl = document.getElementById('labels');
const labels = new Map();
function label(id) {
  let l = labels.get(id);
  if (!l) {
    l = document.createElement('div');
    l.className = 'tag';
    l.innerHTML = '<div class="name"></div><div class="hp"><div class="fill"></div></div>';
    labelsEl.appendChild(l);
    labels.set(id, l);
  }
  return l;
}
const _p = new THREE.Vector3();
function updateLabels(players, meId) {
  const alive = new Set();
  players.forEach(p => {
    alive.add(p.id);
    const l = label(p.id);
    _p.set(p.x, scenario === 'lineup' ? -40 : (p.crownPowerup ? 140 : 78), p.y).project(camera);
    const x = (_p.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-_p.y * 0.5 + 0.5) * window.innerHeight;
    l.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    l.querySelector('.name').textContent = scenario === 'lineup' ? TANK_NAMES[p.tankStyle] : p.username;
    l.classList.toggle('me', p.id === meId);
    l.classList.toggle('lineup', scenario === 'lineup');
    const hp = p.hp / PLAYER_MAX_HP;
    const fill = l.querySelector('.fill');
    fill.style.width = `${hp * 100}%`;
    fill.style.background = hp > 0.5 ? '#4cff7a' : hp > 0.25 ? '#ffc23d' : '#ff4040';
  });
  for (const [id, l] of labels) if (!alive.has(id)) { l.remove(); labels.delete(id); }
}

const minimap = document.getElementById('minimap');
const mm = minimap.getContext('2d');
function drawMinimap(state) {
  const s = minimap.width / MAP_SIZE;
  mm.clearRect(0, 0, minimap.width, minimap.height);
  mm.fillStyle = 'rgba(0,0,0,0.35)'; mm.fillRect(0, 0, minimap.width, minimap.height);
  mm.fillStyle = `#${new THREE.Color(theme.obstacle.color).getHexString()}`;
  OBSTACLES.forEach(poly => { mm.beginPath(); poly.forEach(([x, y]) => mm.lineTo(x * s, y * s)); mm.fill(); });
  state.others.forEach(o => { mm.fillStyle = o.crownPowerup ? '#ffd34d' : '#ff4b4b'; mm.beginPath(); mm.arc(o.x * s, o.y * s, 2.5, 0, 7); mm.fill(); });
  mm.fillStyle = '#4cc3ff'; mm.beginPath(); mm.arc(state.me.x * s, state.me.y * s, 3.5, 0, 7); mm.fill();
}
function drawLeaderboard() {
  const rows = game.leaderboard().map((r, i) => `<tr class="${r.username === 'You' ? 'me' : ''}"><td>${i + 1}</td><td>${r.username}</td><td>${r.score}</td><td>${r.kills}</td></tr>`).join('');
  document.querySelector('#leaderboard tbody').innerHTML = rows;
  const me = game.me;
  document.getElementById('score').textContent = `Score: ${me.score}  |  Kills: ${me.kills}`;
}

if (clean || scenario === 'lineup') document.body.classList.add('clean');
if (params.get('proto') === '0') document.getElementById('proto').style.display = 'none';
if (scenario === 'lineup') document.body.classList.add('lineup');
document.getElementById('theme-name').textContent = `${theme.name} · ${camMode}`;
const picker = document.getElementById('picker');
Object.keys(THEMES).forEach(k => {
  const a = document.createElement('a');
  const p = new URLSearchParams(params); p.set('theme', k); a.href = `?${p}`; a.textContent = THEMES[k].name;
  if (k === themeKey) a.className = 'on'; picker.appendChild(a);
});
['tactical', 'chase', 'iso'].forEach(k => {
  const a = document.createElement('a');
  const p = new URLSearchParams(params); p.set('cam', k); a.href = `?${p}`; a.textContent = `cam: ${k}`;
  if (k === camMode) a.className = 'on'; picker.appendChild(a);
});

// ---------------------------------------------------------------------------
// Input (play=1): WASD heading, mouse aim via ray-cast onto the barrel plane.
// This replaces the 2D atan2-from-screen-centre aim, which breaks under perspective.
// ---------------------------------------------------------------------------
if (play) {
  const input = { heading: null, moving: false, aim: 0, firing: false };
  game.input = input;
  const keys = new Set();
  const recompute = () => {
    let x = 0; let y = 0;
    if (keys.has('w')) y -= 1; if (keys.has('s')) y += 1; if (keys.has('a')) x -= 1; if (keys.has('d')) x += 1;
    if (camMode === 'chase') { // camera-relative controls
      const yaw = Math.atan2(camFocus.x - camera.position.x, -(camFocus.z - camera.position.z));
      const lx = x; const ly = y;
      x = lx * Math.cos(yaw) - ly * Math.sin(yaw); y = lx * Math.sin(yaw) + ly * Math.cos(yaw);
    }
    input.moving = x !== 0 || y !== 0;
    if (input.moving) input.heading = Math.atan2(x, -y);
  };
  window.addEventListener('keydown', e => { keys.add(e.key.toLowerCase()); recompute(); });
  window.addEventListener('keyup', e => { keys.delete(e.key.toLowerCase()); recompute(); });
  const ray = new THREE.Raycaster(); const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -40); const hit = new THREE.Vector3();
  window.addEventListener('mousemove', e => {
    ray.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1), camera);
    if (ray.ray.intersectPlane(plane, hit)) input.aim = Math.atan2(hit.x - game.me.x, -(hit.z - game.me.y));
  });
  window.addEventListener('mousedown', () => { input.firing = true; });
  window.addEventListener('mouseup', () => { input.firing = false; });
}

// ---------------------------------------------------------------------------
// Frame loop
// ---------------------------------------------------------------------------
const tanks = new Map();
let simTime = 0;
let ambientAdded = false;

function simulate(dt) {
  game.step(dt);
  simTime += dt;
  const state = game.getState();
  const players = [state.me, ...state.others];
  const alive = new Set();
  players.forEach(p => {
    alive.add(p.id);
    let t = tanks.get(p.id);
    if (!t) { t = createTank(p.tankStyle); tanks.set(p.id, t); scene.add(t.root); }
    updateTank(t, p, dt, simTime);
  });
  for (const [id, t] of tanks) if (!alive.has(id)) { scene.remove(t.root); tanks.delete(id); }

  effects.syncBullets(state.bullets, [...tanks.values()], dt);
  effects.syncExplosions(state.explosions);
  effects.syncPowerups(state.powerups, state.crowns, simTime);
  effects.syncAuras(players, tanks, dt, simTime);
  effects.update(dt);
  updateCamera(state.me, dt);
  if (!ambientAdded) { if (params.get('amb') !== '0') world.addAmbient(camFocus); ambientAdded = true; }
  world.update(dt, simTime, camFocus);
  return state;
}

function draw(state) {
  composer.render();
  updateLabels([state.me, ...state.others], state.me.id);
  drawMinimap(state);
  drawLeaderboard();
}

window.addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  if (camera.isPerspectiveCamera) { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
  effects.setCamera(camera, innerHeight * renderer.getPixelRatio());
});

if (freezeAt !== null) {
  // Deterministic screenshot mode: fixed-step simulate, then render one frame.
  let state;
  const steps = Math.round(freezeAt * 60);
  for (let i = 0; i < steps; i++) state = simulate(1 / 60);
  // give the desert texture a moment to load before the final render
  window.__draw = () => draw(state);
  setTimeout(() => { draw(state); draw(state); window.__ready = true; }, 600);
} else {
  let last = performance.now();
  const loop = now => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    draw(simulate(dt));
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
