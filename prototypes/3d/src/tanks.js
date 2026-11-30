import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { TANK } from './config.js';
import * as T from './textures.js';

// Procedural low-poly tanks. Footprint matches PLAYER_RADIUS (40px) so the
// 3D hull lines up with the server's collision circle. Forward is -Z.

const geo = {
  tread: new RoundedBoxGeometry(17, 22, 82, 2, 5),
  hull: new RoundedBoxGeometry(46, 16, 70, 2, 4),
  deck: new RoundedBoxGeometry(52, 9, 56, 2, 3),
  fender: new RoundedBoxGeometry(20, 3, 84, 1, 1),
  wheel: new THREE.CylinderGeometry(8, 8, 4, 14).rotateZ(Math.PI / 2),
  turretBox: new RoundedBoxGeometry(30, 13, 34, 3, 5),
  turretRing: new THREE.CylinderGeometry(15, 17, 5, 20),
  barrel: new THREE.CylinderGeometry(3.4, 3.8, 46, 12).rotateX(Math.PI / 2),
  muzzle: new THREE.CylinderGeometry(5.2, 5.2, 9, 12).rotateX(Math.PI / 2),
  hatch: new THREE.CylinderGeometry(6, 6, 3, 12),
  shadowDisc: new THREE.CircleGeometry(46, 32).rotateX(-Math.PI / 2),
};

const SOLID = {
  [TANK.BLUE]: { hull: 0x2f8fdc, accent: 0x174f86, turret: 0x47aaf2 },
  [TANK.RED]: { hull: 0xd8383c, accent: 0x7d1a1e, turret: 0xf0524f },
  [TANK.GREEN]: { hull: 0xffffff, accent: 0x2b4a20, turret: 0x5c9a44, camo: true },
  [TANK.GRAY]: { hull: 0x8b9097, accent: 0x44484e, turret: 0xa0a5ab },
};

function std(color, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.25, ...extra });
}

function mesh(g, m, x = 0, y = 0, z = 0) {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.castShadow = true;
  o.receiveShadow = true;
  return o;
}

function buildSkin(style) {
  const s = {
    hullMat: null, deckMat: null, accentMat: null, turretMat: null,
    barrelMat: std(0x3a3d42, { metalness: 0.6, roughness: 0.4 }),
    extras: [], turretGeo: geo.turretBox, barrelGeo: geo.barrel, muzzle: true, hatch: true,
  };
  if (SOLID[style]) {
    const c = SOLID[style];
    s.hullMat = c.camo ? std(0xffffff, { map: T.camoTex() }) : std(c.hull, { map: T.panelTex() });
    s.deckMat = s.hullMat;
    s.accentMat = std(c.accent);
    s.turretMat = c.camo ? std(0xffffff, { map: T.camoTex() }) : std(c.turret, { map: T.panelTex() });
    return s;
  }
  switch (style) {
    case TANK.USA:
      s.hullMat = std(0xffffff, { map: T.stripesTex() });
      s.deckMat = std(0xffffff, { map: T.starsTex() });
      s.accentMat = std(0x1c2f6e);
      s.turretMat = std(0xffffff, { map: T.starsTex() });
      break;
    case TANK.PUMPKIN:
      s.hullMat = std(0xffffff, { map: T.pumpkinTex(), roughness: 0.7, metalness: 0 });
      s.deckMat = s.hullMat;
      s.accentMat = std(0x2f6a1f, { roughness: 0.8, metalness: 0 });
      s.turretMat = new THREE.MeshStandardMaterial({
        color: 0xffffff, map: T.pumpkinFace(false), emissive: 0xffaa33,
        emissiveMap: T.pumpkinFace(true), emissiveIntensity: 2.2, roughness: 0.7,
      });
      s.turretGeo = new THREE.SphereGeometry(19, 28, 18).scale(1, 0.72, 1);
      s.barrelMat = std(0x3f7a26, { roughness: 0.8, metalness: 0 });
      s.muzzle = false; s.hatch = false;
      s.extras.push(turret => { // stem + leaf
        const stem = mesh(new THREE.CylinderGeometry(2.5, 3.5, 9, 8), s.accentMat, 0, 15, 0);
        stem.rotation.z = 0.25; turret.add(stem);
        const leaf = mesh(new THREE.SphereGeometry(5, 8, 6).scale(1.6, 0.3, 1), s.accentMat, 5, 14, 2);
        turret.add(leaf);
      });
      break;
    case TANK.PIZZA: {
      const crust = std(0xc8832e, { roughness: 0.85, metalness: 0 });
      s.hullMat = crust;
      s.deckMat = std(0xffffff, { map: T.pizzaTex(), roughness: 0.6, metalness: 0 });
      s.accentMat = std(0x8a5a22, { roughness: 0.9, metalness: 0 });
      s.turretMat = std(0xffffff, { map: T.pepperoniTex(), roughness: 0.5, metalness: 0 });
      s.turretGeo = new THREE.CylinderGeometry(18, 19, 8, 28);
      s.barrelMat = std(0xffffff, { map: T.breadstickTex(), roughness: 0.9, metalness: 0 });
      s.barrelGeo = new THREE.CylinderGeometry(4.2, 4.6, 46, 12).rotateX(Math.PI / 2);
      s.muzzle = false; s.hatch = false;
      s.extras.push(turret => {
        const olive = mesh(new THREE.TorusGeometry(5, 2.4, 8, 16).rotateX(Math.PI / 2), std(0x1b1b1b, { roughness: 0.3 }), 0, 5, 0);
        turret.add(olive);
        const basil = std(0x3d9a3a, { roughness: 0.6, metalness: 0 });
        [[-12, 6], [12, 8], [0, 14]].forEach(([x, z]) => turret.add(mesh(new THREE.SphereGeometry(4, 8, 6).scale(1.6, 0.25, 0.8), basil, x, 4.5, z)));
      });
      break;
    }
    case TANK.COW:
      s.hullMat = std(0xb8b8b8, { map: T.cowTex(), roughness: 0.75, metalness: 0 });
      s.deckMat = s.hullMat;
      s.accentMat = std(0x1a1a1a, { roughness: 0.8 });
      s.turretMat = s.hullMat;
      s.barrelMat = std(0xf2a8b8, { roughness: 0.6, metalness: 0 });
      s.muzzle = true; s.hatch = false;
      s.extras.push(turret => {
        const horn = std(0xf1e3c2, { roughness: 0.5, metalness: 0 });
        [-1, 1].forEach(side => {
          const h = mesh(new THREE.ConeGeometry(3, 15, 10), horn, side * 12, 12, 6);
          h.rotation.z = -side * 0.7; turret.add(h);
          const ear = mesh(new THREE.SphereGeometry(5, 10, 8).scale(1.8, 0.5, 1), std(0x1a1a1a), side * 19, 4, 8);
          ear.rotation.z = side * 0.3; turret.add(ear);
        });
        // cowbell
        const bell = mesh(new THREE.CylinderGeometry(3, 5, 7, 10), std(0xd4a23a, { metalness: 0.9, roughness: 0.3 }), 0, -6, -16);
        turret.add(bell);
      });
      break;
    default:
      return buildSkin(TANK.BLUE);
  }
  return s;
}

export function createTank(style) {
  const skin = buildSkin(style);
  const root = new THREE.Group(); // positioned + yaw = hull direction
  const body = new THREE.Group(); // pitch/roll/bob
  root.add(body);

  // Treads (each with its own scrolling texture)
  const treads = [];
  [-1, 1].forEach(side => {
    const tex = T.treadTex().clone();
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, 1.3);
    tex.needsUpdate = true;
    const m = std(0xffffff, { map: tex, roughness: 0.9, metalness: 0.2 });
    const tr = mesh(geo.tread, m, side * 29, 11, 0);
    body.add(tr);
    treads.push(tex);
    for (let i = 0; i < 5; i++) {
      body.add(mesh(geo.wheel, std(0x55585e, { metalness: 0.5 }), side * 38, 10, -30 + i * 15));
    }
    body.add(mesh(geo.fender, skin.accentMat, side * 29, 23.5, 0));
  });

  body.add(mesh(geo.hull, skin.hullMat, 0, 17, 0));
  const deck = mesh(geo.deck, skin.deckMat, 0, 28, 3);
  body.add(deck);

  // Exhausts at the rear
  [-1, 1].forEach(side => body.add(mesh(new THREE.CylinderGeometry(2.5, 2.5, 8, 8).rotateX(Math.PI / 2), std(0x222222), side * 14, 26, 35)));

  // Turret
  const turret = new THREE.Group();
  turret.position.set(0, 35, 2);
  body.add(turret);
  turret.add(mesh(geo.turretRing, skin.accentMat, 0, -1, 0));
  const tBody = mesh(skin.turretGeo, skin.turretMat, 0, 6, 0);
  turret.add(tBody);
  if (skin.hatch) turret.add(mesh(geo.hatch, skin.accentMat, 5, 13, 6));

  const barrel = new THREE.Group(); // recoils along +Z
  barrel.position.set(0, 5, 0);
  turret.add(barrel);
  barrel.add(mesh(skin.barrelGeo, skin.barrelMat, 0, 0, -36));
  if (skin.muzzle) barrel.add(mesh(geo.muzzle, style === TANK.COW ? std(0xe98ea4) : skin.barrelMat, 0, 0, -59));
  skin.extras.forEach(fn => fn(turret));

  // Soft contact shadow (cheap AO under the tank)
  const blob = new THREE.Mesh(geo.shadowDisc, new THREE.MeshBasicMaterial({
    map: T.radialGlow('blob', 'rgba(0,0,0,0.55)'), transparent: true, depthWrite: false,
  }));
  blob.position.y = 0.8;
  blob.renderOrder = 1;
  root.add(blob);

  return {
    root, body, turret, barrel, treads,
    yaw: 0, recoil: 0, lastX: null, lastY: null, speed: 0, roll: 0, pitch: 0, prevYaw: 0,
  };
}

const lerpAngle = (a, b, t) => {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
};

// Apply a serialized player (server shape) to a tank visual.
export function updateTank(tank, p, dt, time) {
  const { root, body, turret, barrel } = tank;
  root.position.set(p.x, 0, p.y);

  // Server direction may snap between cardinal angles; smooth it visually.
  const targetYaw = -p.direction;
  tank.yaw = tank.lastX === null ? targetYaw : lerpAngle(tank.yaw, targetYaw, Math.min(1, dt * 14));
  root.rotation.y = tank.yaw;
  turret.rotation.y = -(p.turretDirection) - tank.yaw;

  // Speed estimate for tread scroll + body motion
  if (tank.lastX !== null && dt > 0) {
    const v = Math.hypot(p.x - tank.lastX, p.y - tank.lastY) / dt;
    tank.speed += (v - tank.speed) * Math.min(1, dt * 8);
  }
  tank.lastX = p.x; tank.lastY = p.y;
  tank.treads.forEach(t => { t.offset.y -= tank.speed * dt / 110; });

  const yawRate = (tank.yaw - tank.prevYaw) / Math.max(dt, 1e-4);
  tank.prevYaw = tank.yaw;
  tank.roll += ((THREE.MathUtils.clamp(yawRate * 0.02, -0.08, 0.08)) - tank.roll) * Math.min(1, dt * 6);
  body.rotation.z = tank.roll;
  body.rotation.x = -0.025 * Math.min(1, tank.speed / 500);
  body.position.y = Math.sin(time * 30) * 0.6 * Math.min(1, tank.speed / 500);

  tank.recoil = Math.max(0, tank.recoil - dt * 6);
  barrel.position.z = tank.recoil * 9;
  turret.position.z = 2 + tank.recoil * 1.5;
}

// World-space muzzle position (for flashes)
const _v = new THREE.Vector3();
export function muzzleWorld(tank) {
  _v.set(0, 0, -62);
  return tank.barrel.localToWorld(_v.clone());
}
