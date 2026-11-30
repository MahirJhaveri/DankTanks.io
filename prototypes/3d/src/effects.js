import * as THREE from 'three';
import { POWERUP_COLORS, forward2D, mulberry32 } from './config.js';
import * as T from './textures.js';

const rand = mulberry32(1234);
const rr = (a, b) => a + rand() * (b - a);

// ---------------------------------------------------------------------------
// GPU particle pool: one draw call per blend mode.
// ---------------------------------------------------------------------------
class ParticlePool {
  constructor(scene, max, { additive, texture }) {
    this.max = max;
    this.items = [];
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { uTex: { value: texture }, uScale: { value: 500 }, uOrtho: { value: 0 } },
      vertexShader: `
        attribute vec3 aColor; attribute float aSize; attribute float aAlpha;
        uniform float uScale; uniform float uOrtho;
        varying vec3 vColor; varying float vAlpha;
        void main(){
          vColor=aColor; vAlpha=aAlpha;
          vec4 mv = modelViewMatrix*vec4(position,1.);
          gl_Position = projectionMatrix*mv;
          gl_PointSize = uOrtho > 0.5 ? aSize*uScale : aSize*uScale/-mv.z;
        }`,
      fragmentShader: `
        uniform sampler2D uTex; varying vec3 vColor; varying float vAlpha;
        void main(){ vec4 t=texture2D(uTex, gl_PointCoord); gl_FragColor=vec4(vColor*t.rgb, t.a*vAlpha); }`,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 6 : 5;
    scene.add(this.points);
  }

  spawn(p) {
    if (this.items.length >= this.max) this.items.shift();
    this.items.push({
      x: p.x, y: p.y, z: p.z, vx: p.vx || 0, vy: p.vy || 0, vz: p.vz || 0,
      life: p.life, age: 0, size0: p.size, size1: p.size1 ?? p.size,
      color: new THREE.Color(p.color), color1: p.color1 !== undefined ? new THREE.Color(p.color1) : null,
      alpha: p.alpha ?? 1, gravity: p.gravity || 0, drag: p.drag ?? 1,
    });
  }

  update(dt) {
    const { items } = this;
    for (let i = items.length - 1; i >= 0; i--) {
      const p = items[i];
      p.age += dt;
      if (p.age >= p.life) { items.splice(i, 1); continue; }
      const d = p.drag ** (dt * 60);
      p.vx *= d; p.vy *= d; p.vz *= d;
      p.vy -= p.gravity * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      if (p.y < 1) { p.y = 1; p.vy = Math.abs(p.vy) * 0.3; }
    }
    const c = new THREE.Color();
    for (let i = 0; i < this.max; i++) {
      const p = items[i];
      if (!p) { this.alpha[i] = 0; this.size[i] = 0; continue; }
      const k = p.age / p.life;
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      c.copy(p.color); if (p.color1) c.lerp(p.color1, k);
      this.col[i * 3] = c.r; this.col[i * 3 + 1] = c.g; this.col[i * 3 + 2] = c.b;
      this.size[i] = p.size0 + (p.size1 - p.size0) * k;
      this.alpha[i] = p.alpha * (1 - k) * Math.min(1, p.age * 20);
    }
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = a.aColor.needsUpdate = a.aSize.needsUpdate = a.aAlpha.needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------
// Trail marks: instanced quads with per-instance alpha
// ---------------------------------------------------------------------------
class TrailMarks {
  constructor(scene, max, color) {
    this.max = max; this.next = 0;
    const g = new THREE.PlaneGeometry(12, 9).rotateX(-Math.PI / 2);
    this.alpha = new Float32Array(max);
    this.age = new Float32Array(max).fill(99);
    g.setAttribute('aAlpha', new THREE.InstancedBufferAttribute(this.alpha, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uColor: { value: new THREE.Color(color) } },
      vertexShader: 'attribute float aAlpha; varying float vA; void main(){ vA=aAlpha; gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.); }',
      fragmentShader: 'uniform vec3 uColor; varying float vA; void main(){ gl_FragColor=vec4(uColor, vA); }',
    });
    this.mesh = new THREE.InstancedMesh(g, mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
    scene.add(this.mesh);
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.up = new THREE.Vector3(0, 1, 0);
  }

  add(x, z, yaw) {
    const i = this.next; this.next = (this.next + 1) % this.max;
    this.q.setFromAxisAngle(this.up, yaw);
    this.m.compose(new THREE.Vector3(x, 0.9, z), this.q, new THREE.Vector3(1, 1, 1));
    this.mesh.setMatrixAt(i, this.m);
    this.age[i] = 0;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  update(dt, life) {
    for (let i = 0; i < this.max; i++) {
      this.age[i] += dt;
      this.alpha[i] = Math.max(0, 1 - this.age[i] / life) * 0.45;
    }
    this.mesh.geometry.attributes.aAlpha.needsUpdate = true;
  }
}

// ---------------------------------------------------------------------------
// Shared meshes
// ---------------------------------------------------------------------------
function makeCrown(scale = 1) {
  const g = new THREE.Group();
  const gold = new THREE.MeshStandardMaterial({ color: 0xffc83d, metalness: 1, roughness: 0.25, emissive: 0x8a5a00, emissiveIntensity: 0.4 });
  const band = new THREE.Mesh(new THREE.CylinderGeometry(14, 12, 10, 20, 1, true), gold);
  band.material.side = THREE.DoubleSide;
  g.add(band);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(4, 13, 6), gold);
    spike.position.set(Math.cos(a) * 13, 11, Math.sin(a) * 13);
    g.add(spike);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(2.2, 8, 6), gold);
    ball.position.set(Math.cos(a) * 13, 18, Math.sin(a) * 13);
    g.add(ball);
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(2.6), new THREE.MeshStandardMaterial({
      color: i % 2 ? 0xff2244 : 0x2266ff, emissive: i % 2 ? 0xff2244 : 0x2266ff, emissiveIntensity: 0.8, roughness: 0.1,
    }));
    gem.position.set(Math.cos(a + 0.63) * 14.2, 0, Math.sin(a + 0.63) * 14.2);
    g.add(gem);
  }
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  g.scale.setScalar(scale);
  return g;
}

function shieldMaterial(color) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(color) }, uFlicker: { value: 1 } },
    vertexShader: `
      varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main(){
        vP = position;
        vec4 wp = modelMatrix*vec4(position,1.);
        vN = normalize(mat3(modelMatrix)*normal);
        vV = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix*viewMatrix*wp;
      }`,
    fragmentShader: `
      uniform float uTime; uniform vec3 uColor; uniform float uFlicker;
      varying vec3 vN; varying vec3 vV; varying vec3 vP;
      void main(){
        float f = pow(1.0 - abs(dot(vN, vV)), 2.5);
        // hex-ish lattice
        vec2 p = vec2(atan(vP.z, vP.x)*6.0, vP.y*0.22);
        vec2 q = abs(fract(p + vec2(0.5*floor(p.y), 0.)) - 0.5);
        float hex = smoothstep(0.42, 0.5, max(q.x, q.y));
        float scan = smoothstep(0.0, 0.08, abs(fract(vP.y*0.02 - uTime*0.6) - 0.5) - 0.42);
        float a = (f*0.9 + hex*0.18 + scan*0.25) * uFlicker;
        gl_FragColor = vec4(uColor*a*1.6, a);
      }`,
  });
}

function ringMaterial(color, inner = 0.75) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color(color) }, uTime: { value: 0 }, uAlpha: { value: 1 }, uDash: { value: 0 } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `
      uniform vec3 uColor; uniform float uTime; uniform float uAlpha; uniform float uDash; varying vec2 vUv;
      void main(){
        vec2 c = vUv-0.5; float r = length(c)*2.0;
        float band = smoothstep(${inner.toFixed(2)}, ${((inner + 1) / 2).toFixed(2)}, r) * (1.0 - smoothstep(${((inner + 1) / 2).toFixed(2)}, 1.0, r));
        float ang = atan(c.y, c.x);
        float dash = uDash > 0.5 ? step(0.0, sin(ang*10.0 + uTime*8.0)) : 1.0;
        float a = band * dash * uAlpha;
        gl_FragColor = vec4(uColor*a*2.0, a);
      }`,
  });
}

function powerupIcon(type) {
  const g = new THREE.Group();
  const glossy = (c, e = 0.25) => new THREE.MeshPhysicalMaterial({ color: c, emissive: c, emissiveIntensity: e, roughness: 0.15, clearcoat: 1, metalness: 0.1 });
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.3, roughness: 0.3 });
  if (type === 'health') {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(20, 20, 9, 32).rotateX(Math.PI / 2), glossy(0xe0262e));
    g.add(disc);
    [[22, 7], [7, 22]].forEach(([w, h]) => {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(w, h, 12), white); g.add(bar);
    });
  } else if (type === 'shield') {
    const s = new THREE.Shape();
    s.moveTo(0, 20); s.quadraticCurveTo(12, 16, 18, 16); s.quadraticCurveTo(18, -6, 0, -22);
    s.quadraticCurveTo(-18, -6, -18, 16); s.quadraticCurveTo(-12, 16, 0, 20);
    const geom = new THREE.ExtrudeGeometry(s, { depth: 6, bevelEnabled: true, bevelThickness: 2, bevelSize: 2, bevelSegments: 3 });
    geom.center();
    g.add(new THREE.Mesh(geom, glossy(0x14b6ff, 0.4)));
    const inner = new THREE.Mesh(geom.clone().scale(0.55, 0.55, 1.4), white);
    g.add(inner);
  } else if (type === 'speed') {
    const s = new THREE.Shape();
    s.moveTo(4, 22); s.lineTo(-12, -2); s.lineTo(-1, -2); s.lineTo(-6, -22); s.lineTo(12, 4); s.lineTo(1, 4); s.lineTo(4, 22);
    const geom = new THREE.ExtrudeGeometry(s, { depth: 7, bevelEnabled: true, bevelThickness: 2, bevelSize: 1.5, bevelSegments: 2 });
    geom.center();
    g.add(new THREE.Mesh(geom, glossy(0xffa500, 0.6)));
  }
  g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}

// ---------------------------------------------------------------------------
// Effects manager: diffs server state each frame and spawns/updates visuals.
// ---------------------------------------------------------------------------
export class Effects {
  constructor(scene, theme) {
    this.scene = scene;
    this.theme = theme;
    this.smoke = new ParticlePool(scene, 1400, { additive: false, texture: T.smokePuff() });
    this.fire = new ParticlePool(scene, 1600, { additive: true, texture: T.softDot() });
    const trailColor = { 'Arctic Frost': 0x7d98ab, 'Neon Cyberpunk': 0x00f0ff, 'Desert Warfare': 0x4a2a10 }[theme.name] ?? 0x111111;
    this.trails = new TrailMarks(scene, 900, trailColor);
    this.bullets = new Map();
    this.explosions = [];
    this.seenExplosions = new Map();
    this.powerups = new Map();
    this.crowns = [];
    this.auras = new Map();
    this.lights = [0, 1, 2].map(() => {
      const l = new THREE.PointLight(0xff8a3a, 0, 700, 1.6); scene.add(l); return { light: l, t: 99 };
    });
    this.bulletGeo = new THREE.CapsuleGeometry(3.2, 26, 4, 8).rotateX(Math.PI / 2);
    this.bulletMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xff3b2f).multiplyScalar(9), toneMapped: false });
    this.bulletCoreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xfff2c0).multiplyScalar(6), toneMapped: false });
    this.glowTex = T.softDot();
    this.scorches = [];
  }

  setCamera(camera, height) {
    const ortho = camera.isOrthographicCamera;
    [this.smoke, this.fire].forEach(p => {
      p.mat.uniforms.uOrtho.value = ortho ? 1 : 0;
      p.mat.uniforms.uScale.value = ortho ? camera.zoom * height / (camera.top - camera.bottom) : height / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    });
  }

  flashLight(x, y, z, color, intensity) {
    const l = this.lights.reduce((a, b) => (a.t > b.t ? a : b));
    l.light.position.set(x, y, z); l.light.color.set(color); l.t = 0; l.peak = intensity;
  }

  // ---- Bullets ----------------------------------------------------------
  syncBullets(bullets, tanks, dt) {
    const alive = new Set();
    bullets.forEach(b => {
      alive.add(b.id);
      let v = this.bullets.get(b.id);
      if (!v) {
        v = new THREE.Group();
        v.add(new THREE.Mesh(this.bulletGeo, this.bulletMat));
        const core = new THREE.Mesh(this.bulletGeo, this.bulletCoreMat); core.scale.set(0.45, 0.45, 0.8); v.add(core);
        const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: 0xff3020, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0.8 }));
        glow.scale.set(60, 60, 1); v.add(glow);
        this.scene.add(v);
        this.bullets.set(b.id, v);
        this.onMuzzle(b, tanks);
      }
      v.position.set(b.x, 40, b.y);
      v.rotation.y = -b.drawAngle;
      v.userData.last = b;
      // ember trail
      const [fx, fz] = forward2D(b.drawAngle);
      this.fire.spawn({ x: b.x - fx * 16, y: 40, z: b.y - fz * 16, life: 0.18, size: 12, size1: 3, color: 0xff4a20, alpha: 0.7 });
    });
    for (const [id, v] of this.bullets) {
      if (!alive.has(id)) {
        const b = v.userData.last;
        this.impact(b.x, 40, b.y, b.drawAngle);
        this.scene.remove(v);
        this.bullets.delete(id);
      }
    }
  }

  onMuzzle(b, tanks) {
    // The tank whose barrel is closest to the new bullet fired it: kick its barrel.
    let best = null; let bd = 1e9;
    tanks.forEach(t => {
      const d = Math.hypot(t.root.position.x - b.x, t.root.position.z - b.y);
      if (d < bd) { bd = d; best = t; }
    });
    if (best && bd < 140) best.recoil = 1;
    const [fx, fz] = forward2D(b.drawAngle);
    for (let i = 0; i < 10; i++) {
      const s = rr(80, 380);
      this.fire.spawn({
        x: b.x, y: 40, z: b.y, vx: fx * s + rr(-60, 60), vy: rr(-20, 50), vz: fz * s + rr(-60, 60),
        life: rr(0.08, 0.2), size: rr(14, 26), size1: 4, color: 0xffd27a, color1: 0xff5a1a, drag: 0.85,
      });
    }
    for (let i = 0; i < 4; i++) {
      this.smoke.spawn({ x: b.x, y: 40, z: b.y, vx: fx * rr(30, 90), vy: rr(10, 40), vz: fz * rr(30, 90), life: rr(0.5, 0.9), size: 18, size1: 46, color: 0x9a9a9a, alpha: 0.35, drag: 0.92 });
    }
    this.flashLight(b.x, 50, b.y, 0xffb060, 2500);
  }

  impact(x, y, z, angle) {
    const [fx, fz] = forward2D(angle);
    for (let i = 0; i < 14; i++) {
      const s = rr(100, 320);
      this.fire.spawn({ x, y, z, vx: -fx * s + rr(-150, 150), vy: rr(40, 260), vz: -fz * s + rr(-150, 150), life: rr(0.2, 0.45), size: rr(5, 9), size1: 1, color: 0xffe0a0, color1: 0xff4010, gravity: 700, drag: 0.96 });
    }
  }

  // ---- Explosions -------------------------------------------------------
  syncExplosions(explosions) {
    // Server explosions carry no id; key them by position.
    explosions.forEach(e => {
      const key = `${Math.round(e.x)},${Math.round(e.y)}`;
      if (!this.seenExplosions.has(key)) { this.seenExplosions.set(key, 0); this.spawnExplosion(e.x, e.y); }
      this.seenExplosions.set(key, 0);
    });
    for (const [k, t] of this.seenExplosions) { if (t > 2) this.seenExplosions.delete(k); else this.seenExplosions.set(k, t + 1 / 60); }
  }

  spawnExplosion(x, z) {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    const balls = [];
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, toneMapped: false, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.userData = { off: new THREE.Vector3(rr(-25, 25), rr(15, 55), rr(-25, 25)), max: rr(22, 46), delay: i * 0.03 };
      group.add(m); balls.push(m);
    }
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), ringMaterial(0xffa040, 0.82));
    ring.position.y = 2; group.add(ring);
    this.scene.add(group);
    this.explosions.push({ group, balls, ring, age: 0 });

    for (let i = 0; i < 40; i++) {
      const a = rr(0, Math.PI * 2); const s = rr(150, 650);
      this.fire.spawn({ x, y: 25, z, vx: Math.cos(a) * s, vy: rr(150, 650), vz: Math.sin(a) * s, life: rr(0.5, 1.1), size: rr(5, 10), size1: 1, color: 0xffeeaa, color1: 0xff3300, gravity: 900, drag: 0.97 });
    }
    for (let i = 0; i < 24; i++) {
      const a = rr(0, Math.PI * 2); const s = rr(20, 140);
      this.smoke.spawn({ x: x + Math.cos(a) * 20, y: rr(20, 60), z: z + Math.sin(a) * 20, vx: Math.cos(a) * s, vy: rr(40, 120), vz: Math.sin(a) * s, life: rr(1.6, 2.8), size: rr(30, 50), size1: rr(150, 230), color: 0x2a2522, color1: 0x6a6560, alpha: 0.45, drag: 0.96 });
    }
    // flame volume
    for (let i = 0; i < 18; i++) {
      const a = rr(0, Math.PI * 2); const s = rr(40, 200);
      this.fire.spawn({ x: x + Math.cos(a) * 15, y: rr(15, 50), z: z + Math.sin(a) * 15, vx: Math.cos(a) * s, vy: rr(60, 200), vz: Math.sin(a) * s, life: rr(0.35, 0.7), size: rr(60, 110), size1: rr(20, 40), color: 0xffd070, color1: 0xff3000, alpha: 0.85, drag: 0.9 });
    }
    // debris chunks
    for (let i = 0; i < 10; i++) {
      const a = rr(0, Math.PI * 2); const s = rr(200, 450);
      this.smoke.spawn({ x, y: 30, z, vx: Math.cos(a) * s, vy: rr(250, 500), vz: Math.sin(a) * s, life: rr(0.7, 1.1), size: 9, size1: 7, color: 0x111111, alpha: 1, gravity: 1200, drag: 0.99 });
    }
    // scorch mark on the ground
    const sc = new THREE.Mesh(new THREE.PlaneGeometry(190, 190).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: T.scorchTex(), transparent: true, depthWrite: false }));
    sc.position.set(x, 0.8, z); sc.rotation.y = rr(0, 3); sc.renderOrder = 1;
    this.scene.add(sc); this.scorches.push({ m: sc, age: 0 });
    this.flashLight(x, 80, z, 0xff8a3a, 30000);
  }

  // ---- Powerups & crowns ------------------------------------------------
  syncPowerups(powerups, crowns, t) {
    const alive = new Set();
    powerups.forEach(p => {
      alive.add(p.id);
      let v = this.powerups.get(p.id);
      if (!v) { v = this.makePickup(p.type); this.powerups.set(p.id, v); }
      this.animatePickup(v, p.x, p.y, t, p.id.length);
    });
    for (const [id, v] of this.powerups) if (!alive.has(id)) { this.scene.remove(v.root); this.powerups.delete(id); }

    while (this.crowns.length < crowns.length) this.crowns.push(this.makePickup('crown'));
    while (this.crowns.length > crowns.length) this.scene.remove(this.crowns.pop().root);
    crowns.forEach((c, i) => this.animatePickup(this.crowns[i], c.x, c.y, t, i));
  }

  makePickup(type) {
    const root = new THREE.Group();
    const color = POWERUP_COLORS[type];
    const icon = type === 'crown' ? makeCrown(1.6) : powerupIcon(type);
    root.add(icon);
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(110, 110).rotateX(-Math.PI / 2), ringMaterial(color, 0.6));
    pad.position.y = 1.2; pad.renderOrder = 3; root.add(pad);
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(120, 120).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({
      map: this.glowTex, color: new THREE.Color(color).multiplyScalar(0.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    glow.position.y = 1; root.add(glow);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(22, 30, 160, 20, 1, true), new THREE.MeshBasicMaterial({
      map: T.beamTex(), color: new THREE.Color(color).multiplyScalar(0.5), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    beam.position.y = 80; root.add(beam);
    this.scene.add(root);
    return { root, icon, pad, type };
  }

  animatePickup(v, x, z, t, phase) {
    v.root.position.set(x, 0, z);
    v.icon.position.y = 38 + Math.sin(t * 2.5 + phase) * 6;
    v.icon.rotation.y = t * (v.type === 'crown' ? 1.2 : 1.8) + phase;
    v.pad.material.uniforms.uAlpha.value = 0.6 + 0.4 * Math.sin(t * 4 + phase);
    const s = 1 + 0.08 * Math.sin(t * 4 + phase);
    v.pad.scale.set(s, 1, s);
  }

  // ---- Per-tank auras (shield / speed / crown) + exhaust + damage smoke ----
  syncAuras(players, tanks, dt, t) {
    const alive = new Set();
    players.forEach(p => {
      const key = p.id; alive.add(key);
      const tank = tanks.get(key);
      if (!tank) return;
      let a = this.auras.get(key);
      if (!a) { a = {}; this.auras.set(key, a); }
      const eff = new Set((p.activeEffects || []).map(e => e.type));

      // shield bubble
      if (eff.has('shield') && !a.shield) {
        a.shield = new THREE.Mesh(new THREE.SphereGeometry(62, 32, 20), shieldMaterial(0x00d9ff));
        a.shield.scale.y = 0.72; a.shield.position.y = 18; a.shield.renderOrder = 7;
        tank.root.add(a.shield);
      } else if (!eff.has('shield') && a.shield) { tank.root.remove(a.shield); a.shield = null; }
      if (a.shield) { a.shield.material.uniforms.uTime.value = t; }

      // speed ring + streaks
      if (eff.has('speed') && !a.speed) {
        a.speed = new THREE.Mesh(new THREE.PlaneGeometry(150, 150).rotateX(-Math.PI / 2), ringMaterial(0xffa500, 0.8));
        a.speed.material.uniforms.uDash.value = 1; a.speed.position.y = 2; a.speed.renderOrder = 3;
        tank.root.add(a.speed);
      } else if (!eff.has('speed') && a.speed) { tank.root.remove(a.speed); a.speed = null; }
      if (a.speed) {
        a.speed.material.uniforms.uTime.value = t;
        const [fx, fz] = forward2D(p.direction);
        for (let k = 0; k < 2; k++) {
          const side = k ? 1 : -1;
          this.fire.spawn({ x: p.x - fx * 40 + fz * side * 28, y: rr(6, 30), z: p.y - fz * 40 - fx * side * 28, vx: -fx * 120, vy: 0, vz: -fz * 120, life: 0.35, size: 12, size1: 2, color: 0xffb030, color1: 0xff4000, alpha: 0.8 });
        }
      }

      // crown holder: floating crown + golden ring + sparkles
      if (p.crownPowerup && !a.crown) {
        a.crown = new THREE.Group();
        a.crown.add(makeCrown(1.3));
        const ring = new THREE.Mesh(new THREE.PlaneGeometry(170, 170).rotateX(-Math.PI / 2), ringMaterial(0xffc83d, 0.86));
        ring.position.y = -96; ring.renderOrder = 3;
        a.crown.add(ring); a.crown.userData.ring = ring;
        tank.root.add(a.crown);
      } else if (!p.crownPowerup && a.crown) { tank.root.remove(a.crown); a.crown = null; }
      if (a.crown) {
        a.crown.position.y = 98 + Math.sin(t * 3) * 5;
        a.crown.children[0].rotation.y = t * 1.5;
        a.crown.rotation.y = -tank.root.rotation.y;
        a.crown.userData.ring.position.y = 2 - a.crown.position.y;
        a.crown.userData.ring.material.uniforms.uAlpha.value = 0.55 + 0.45 * Math.sin(t * 5);
        if (rand() < 0.35) this.fire.spawn({ x: p.x + rr(-40, 40), y: rr(70, 120), z: p.y + rr(-40, 40), vy: 30, life: 0.7, size: 8, size1: 1, color: 0xffe27a, alpha: 0.9 });
      }

      // exhaust + damage smoke (2D game: smoke density grows as HP drops)
      if (tank.speed > 50 && rand() < 0.5) {
        const [fx, fz] = forward2D(p.direction);
        const dmg = 1 - p.hp / 100;
        this.smoke.spawn({
          x: p.x - fx * 38, y: 28, z: p.y - fz * 38, vx: -fx * 40 + rr(-15, 15), vy: rr(30, 60), vz: -fz * 40 + rr(-15, 15),
          life: rr(0.7, 1.2), size: 14, size1: 40 + dmg * 50, color: dmg > 0.5 ? 0x1c1c1c : 0x8c8c8c, alpha: 0.25 + dmg * 0.5, drag: 0.95,
        });
      }
      if (p.hp < 40 && rand() < 0.6) {
        this.fire.spawn({ x: p.x + rr(-10, 10), y: 34, z: p.y + rr(-10, 10), vy: rr(40, 90), life: rr(0.25, 0.5), size: rr(14, 24), size1: 4, color: 0xffb040, color1: 0xff2a00 });
        this.smoke.spawn({ x: p.x, y: 40, z: p.y, vx: rr(-10, 10), vy: rr(60, 110), vz: rr(-10, 10), life: rr(1.2, 1.8), size: 24, size1: 90, color: 0x161616, alpha: 0.6, drag: 0.97 });
      }

      // tread marks
      if (tank.speed > 50) {
        const last = a.lastMark;
        if (!last || Math.hypot(last[0] - p.x, last[1] - p.y) > 15) {
          const yaw = tank.root.rotation.y;
          const rx = Math.cos(yaw) * 29; const rz = -Math.sin(yaw) * 29;
          this.trails.add(p.x + rx, p.y + rz, yaw);
          this.trails.add(p.x - rx, p.y - rz, yaw);
          a.lastMark = [p.x, p.y];
        }
      }
    });
    for (const k of this.auras.keys()) if (!alive.has(k)) this.auras.delete(k);
  }

  update(dt) {
    this.smoke.update(dt);
    this.fire.update(dt);
    this.trails.update(dt, 2.5);
    this.lights.forEach(l => {
      l.t += dt;
      l.light.intensity = l.t < 0.35 ? (l.peak || 0) * (1 - l.t / 0.35) ** 2 : 0;
    });
    for (let i = this.explosions.length - 1; i >= 0; i--) {
      const e = this.explosions[i];
      e.age += dt;
      const k = e.age / 0.9;
      e.balls.forEach(b => {
        const a = Math.max(0, e.age - b.userData.delay);
        const g = Math.min(1, a / 0.25);
        const s = b.userData.max * (0.3 + 0.7 * (1 - (1 - g) ** 3));
        b.scale.setScalar(s);
        b.position.copy(b.userData.off).multiplyScalar(0.5 + g * 0.5);
        b.position.y += a * 40;
        const c = new THREE.Color(0xffc060).lerp(new THREE.Color(0xff3a08), Math.min(1, a * 3.5)).multiplyScalar(1.5 * Math.max(0, 1 - a / 0.45));
        b.material.color.copy(c);
      });
      const rs = 40 + e.age * 900;
      e.ring.scale.set(rs, 1, rs);
      e.ring.material.uniforms.uAlpha.value = Math.max(0, 1 - e.age / 0.45);
      if (k >= 1) { this.scene.remove(e.group); this.explosions.splice(i, 1); }
    }
    for (let i = this.scorches.length - 1; i >= 0; i--) {
      const s = this.scorches[i]; s.age += dt;
      s.m.material.opacity = Math.max(0, 1 - Math.max(0, s.age - 6) / 3);
      if (s.age > 9) { this.scene.remove(s.m); this.scorches.splice(i, 1); }
    }
  }
}

export { makeCrown };
