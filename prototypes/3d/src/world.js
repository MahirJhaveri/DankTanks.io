import * as THREE from 'three';
import { MAP_SIZE, OBSTACLES, mulberry32, pointInPolygon } from './config.js';
import * as T from './textures.js';

// Builds the static arena: ground, grid, obstacles (the exact server polygons,
// extruded), boundary walls, out-of-bounds scenery and ambient particles.

export function buildWorld(scene, theme, renderer, withScenery = true) {
  const group = new THREE.Group();
  scene.add(group);
  const updaters = [];

  // ---------- Ground ----------
  let groundMat;
  if (theme.ground.type === 'texture') {
    const tex = new THREE.TextureLoader().load(theme.ground.url);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(theme.ground.repeat, theme.ground.repeat * (2048 / 1080) / 1.9);
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    groundMat = new THREE.MeshStandardMaterial({ map: tex, color: theme.ground.tint, roughness: 1, metalness: 0 });
  } else if (theme.ground.type === 'snow') {
    groundMat = new THREE.MeshStandardMaterial({ map: T.snowGround(), roughness: 0.85, metalness: 0 });
  } else {
    groundMat = new THREE.MeshStandardMaterial({
      map: T.groundGradient(theme.name, theme.ground.inner, theme.ground.outer, theme.ground.noise),
      roughness: theme.name === 'Neon Cyberpunk' ? 0.35 : 0.92,
      metalness: theme.name === 'Neon Cyberpunk' ? 0.5 : 0,
    });
  }
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(MAP_SIZE, MAP_SIZE).rotateX(-Math.PI / 2), groundMat);
  ground.position.set(MAP_SIZE / 2, 0, MAP_SIZE / 2);
  ground.receiveShadow = true;
  group.add(ground);

  // Outside-the-arena terrain (slightly lower + darker so the boundary reads)
  const outerMat = groundMat.clone();
  outerMat.color = new THREE.Color(groundMat.color).multiplyScalar(0.55);
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(MAP_SIZE * 4, MAP_SIZE * 4).rotateX(-Math.PI / 2), outerMat);
  outer.position.set(MAP_SIZE / 2, -6, MAP_SIZE / 2);
  outer.receiveShadow = true;
  group.add(outer);

  // ---------- Grid (100px cells, same as 2D) ----------
  const gridMat = new THREE.MeshBasicMaterial({
    map: T.gridTex(theme.grid.color), transparent: true, opacity: theme.grid.opacity, depthWrite: false,
    blending: theme.grid.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  if (theme.grid.additive) gridMat.color.setScalar(1.6);
  const grid = new THREE.Mesh(new THREE.PlaneGeometry(MAP_SIZE, MAP_SIZE).rotateX(-Math.PI / 2), gridMat);
  grid.position.set(MAP_SIZE / 2, 0.6, MAP_SIZE / 2);
  grid.renderOrder = 1;
  group.add(grid);

  // ---------- Obstacles ----------
  const o = theme.obstacle;
  OBSTACLES.forEach((poly, idx) => {
    const pts = poly.slice(0, -1);
    const shape = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, -y)));
    const bevel = o.style === 'rock' ? 26 : 14;
    const g = new THREE.ExtrudeGeometry(shape, {
      depth: o.height, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel,
      bevelOffset: -bevel, bevelSegments: o.style === 'rock' ? 2 : 4, curveSegments: 1,
    });
    g.rotateX(-Math.PI / 2);
    if (o.style === 'rock') roughen(g, mulberry32(100 + idx), poly);
    g.computeVertexNormals();

    let mat;
    if (o.style === 'ice') {
      mat = new THREE.MeshPhysicalMaterial({
        color: o.color, roughness: o.roughness, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05,
        emissive: o.emissive, emissiveIntensity: o.emissiveIntensity, transparent: true, opacity: 0.88,
        flatShading: true, ior: 1.3, envMapIntensity: 1.6,
      });
    } else {
      mat = new THREE.MeshStandardMaterial({
        color: o.color, roughness: o.roughness, metalness: o.metalness, emissive: o.emissive,
        emissiveIntensity: o.emissiveIntensity, flatShading: o.style !== 'smooth',
      });
    }
    const m = new THREE.Mesh(g, mat);
    m.castShadow = true; m.receiveShadow = true;
    group.add(m);

    if (o.style === 'neon' || o.style === 'smooth') {
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(g, 30), new THREE.LineBasicMaterial({
        color: new THREE.Color(o.style === 'neon' ? o.emissive : 0xe7a6ff).multiplyScalar(o.style === 'neon' ? 3 : 1.2),
        toneMapped: o.style !== 'neon', transparent: true, opacity: o.style === 'neon' ? 1 : 0.5,
      }));
      group.add(edges);
    }
    if (o.style === 'neon') {
      // stacked light strips along the walls
      for (let k = 1; k <= 3; k++) {
        const ring = outline(pts, 2 + k * (o.height / 4), new THREE.Color(k === 2 ? 0x00f0ff : o.emissive).multiplyScalar(2.5));
        group.add(ring);
      }
    }
    if (o.style === 'rock') scatterBoulders(group, pts, mat, mulberry32(200 + idx), poly);
    if (o.style === 'ice') scatterCrystals(group, pts, mat, mulberry32(300 + idx), poly);

    group.add(groundGlow(pts, o.glow, o.style === 'neon' ? 1.0 : 0.55));
  });

  // ---------- Boundary walls ----------
  buildWalls(group, theme);

  // ---------- Scenery beyond the walls ----------
  if (!withScenery) return finish();
  if (theme.scenery === 'dunes') buildDunes(group, outerMat);
  if (theme.scenery === 'ice') buildIceSpires(group);
  if (theme.scenery === 'city') buildCity(group);

  return finish();

  function finish() {
  return {
    group,
    addAmbient: target => {
      const amb = buildAmbient(theme, target);
      if (amb) { scene.add(amb.points); updaters.push(amb.update); }
    },
    update: (dt, t, target) => updaters.forEach(fn => fn(dt, t, target)),
  };
  }
}

function roughen(g, rand, poly) {
  // Jitter vertices of the rock (keeping the footprint inside the polygon) for a chiselled look.
  const pos = g.attributes.position;
  const seen = new Map();
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(1)},${pos.getY(i).toFixed(1)},${pos.getZ(i).toFixed(1)}`;
    if (!seen.has(key)) seen.set(key, [(rand() - 0.5) * 18, (rand() - 0.3) * 26, (rand() - 0.5) * 18]);
    const [dx, dy, dz] = seen.get(key);
    const y = pos.getY(i);
    if (y > 5) {
      const nx = pos.getX(i) + dx; const nz = pos.getZ(i) + dz;
      if (pointInPolygon(nx, nz, poly)) { pos.setX(i, nx); pos.setZ(i, nz); }
      pos.setY(i, y + dy);
    }
  }
  g.deleteAttribute('normal');
}

function outline(pts, y, color) {
  const arr = [];
  pts.forEach(([x, z], i) => {
    const [x2, z2] = pts[(i + 1) % pts.length];
    arr.push(x, y, z, x2, y, z2);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color, toneMapped: false }));
}

// Additive gradient ribbon around an obstacle's base: the 3D version of the 2D shadowBlur glow.
function groundGlow(pts, color, strength) {
  const width = 90;
  // winding (signed area) determines which edge normal points outward
  let area = 0;
  pts.forEach(([x1, z1], i) => { const [x2, z2] = pts[(i + 1) % pts.length]; area += x1 * z2 - x2 * z1; });
  const sign = area > 0 ? 1 : -1;
  const pos = []; const uv = [];
  pts.forEach(([x1, z1], i) => {
    const [x2, z2] = pts[(i + 1) % pts.length];
    let nx = (z2 - z1) * sign; let nz = -(x2 - x1) * sign;
    const len = Math.hypot(nx, nz); nx /= len; nz /= len;
    const a = [x1, z1]; const b = [x2, z2];
    const a2 = [x1 + nx * width, z1 + nz * width]; const b2 = [x2 + nx * width, z2 + nz * width];
    pos.push(a[0], 1, a[1], b[0], 1, b[1], b2[0], 1, b2[1], a[0], 1, a[1], b2[0], 1, b2[1], a2[0], 1, a2[1]);
    uv.push(0, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 1);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uColor: { value: new THREE.Color(color) }, uStrength: { value: strength } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'uniform vec3 uColor; uniform float uStrength; varying vec2 vUv; void main(){ float a=pow(1.-vUv.y,2.2)*uStrength; gl_FragColor=vec4(uColor*a,a); }',
  });
  const m = new THREE.Mesh(g, mat);
  m.renderOrder = 2;
  return m;
}

function scatterBoulders(group, pts, mat, rand, poly) {
  for (let i = 0; i < pts.length * 3; i++) {
    const [x1, z1] = pts[i % pts.length];
    const [x2, z2] = pts[(i + 1) % pts.length];
    const t = rand();
    let x = x1 + (x2 - x1) * t; let z = z1 + (z2 - z1) * t;
    // nudge toward centroid so boulders stay inside the collision footprint
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    x += (cx - x) * 0.08; z += (cz - z) * 0.08;
    if (!pointInPolygon(x, z, poly)) continue;
    const r = 18 + rand() * 26;
    const b = new THREE.Mesh(new THREE.DodecahedronGeometry(r, 0), mat);
    b.position.set(x, r * 0.5, z);
    b.rotation.set(rand() * 3, rand() * 3, rand() * 3);
    b.scale.y = 0.7;
    b.castShadow = true; b.receiveShadow = true;
    group.add(b);
  }
}

function scatterCrystals(group, pts, mat, rand, poly) {
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  for (let i = 0; i < 14; i++) {
    const [x1, z1] = pts[i % pts.length];
    let x = x1 + (cx - x1) * (0.15 + rand() * 0.6);
    let z = z1 + (cz - z1) * (0.15 + rand() * 0.6);
    x += (rand() - 0.5) * 60; z += (rand() - 0.5) * 60;
    if (!pointInPolygon(x, z, poly)) continue;
    const h = 120 + rand() * 180;
    const c = new THREE.Mesh(new THREE.ConeGeometry(18 + rand() * 18, h, 5), mat);
    c.position.set(x, 150 + h / 2 - 20, z);
    c.rotation.set((rand() - 0.5) * 0.5, rand() * 3, (rand() - 0.5) * 0.5);
    c.castShadow = true;
    group.add(c);
  }
}

function buildWalls(group, theme) {
  const h = 46; const th = 28;
  const mat = new THREE.MeshStandardMaterial({ color: theme.wall.color, roughness: 0.7, metalness: 0.3 });
  const capMat = theme.wall.stripe
    ? new THREE.MeshStandardMaterial({ map: T.hazardStripes(), roughness: 0.6 })
    : new THREE.MeshStandardMaterial({ color: theme.wall.neon || 0xdbeaf5, emissive: theme.wall.neon || 0x000000, emissiveIntensity: theme.wall.neon ? 2.5 : 0, roughness: 0.4 });
  const L = MAP_SIZE + th * 2;
  const specs = [
    [MAP_SIZE / 2, -th / 2, L, th], [MAP_SIZE / 2, MAP_SIZE + th / 2, L, th],
    [-th / 2, MAP_SIZE / 2, th, L], [MAP_SIZE + th / 2, MAP_SIZE / 2, th, L],
  ];
  specs.forEach(([x, z, w, d]) => {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    wall.position.set(x, h / 2, z);
    wall.castShadow = true; wall.receiveShadow = true;
    group.add(wall);
    const capTex = capMat.map ? capMat.map.clone() : null;
    let cm = capMat;
    if (capTex) {
      capTex.needsUpdate = true; capTex.wrapS = capTex.wrapT = THREE.RepeatWrapping;
      capTex.repeat.set(Math.max(w, d) / 120, 1);
      if (d > w) { capTex.rotation = Math.PI / 2; }
      cm = capMat.clone(); cm.map = capTex;
    }
    const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 2, 6, d + 2), cm);
    cap.position.set(x, h + 3, z);
    group.add(cap);
  });
}

function buildDunes(group, mat) {
  const rand = mulberry32(55);
  const m = mat.clone(); m.color = new THREE.Color(0xb8763c);
  for (let i = 0; i < 70; i++) {
    const side = i % 4; const t = rand();
    const off = 300 + rand() * 1200;
    let x; let z;
    if (side === 0) { x = t * MAP_SIZE; z = -off; } else if (side === 1) { x = t * MAP_SIZE; z = MAP_SIZE + off; } else if (side === 2) { x = -off; z = t * MAP_SIZE; } else { x = MAP_SIZE + off; z = t * MAP_SIZE; }
    const r = 250 + rand() * 450;
    const d = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), m);
    d.scale.set(1.6, 0.25 + rand() * 0.2, 1);
    d.rotation.y = rand() * 3;
    d.position.set(x, -10, z);
    d.receiveShadow = true;
    group.add(d);
  }
}

function buildIceSpires(group) {
  const rand = mulberry32(66);
  const m = new THREE.MeshStandardMaterial({ color: 0xbfe0f2, roughness: 0.2, flatShading: true });
  for (let i = 0; i < 90; i++) {
    const side = i % 4; const t = rand(); const off = 200 + rand() * 1400;
    let x; let z;
    if (side === 0) { x = t * MAP_SIZE; z = -off; } else if (side === 1) { x = t * MAP_SIZE; z = MAP_SIZE + off; } else if (side === 2) { x = -off; z = t * MAP_SIZE; } else { x = MAP_SIZE + off; z = t * MAP_SIZE; }
    const h = 200 + rand() * 700;
    const c = new THREE.Mesh(new THREE.ConeGeometry(80 + rand() * 160, h, 6), m);
    c.position.set(x, h / 2 - 10, z);
    c.rotation.y = rand() * 3;
    c.castShadow = true;
    group.add(c);
  }
}

function buildCity(group) {
  const rand = mulberry32(77);
  const win = T.windowsTex();
  for (let i = 0; i < 110; i++) {
    const side = i % 4; const t = rand(); const off = 250 + rand() * 1500;
    let x; let z;
    if (side === 0) { x = t * MAP_SIZE; z = -off; } else if (side === 1) { x = t * MAP_SIZE; z = MAP_SIZE + off; } else if (side === 2) { x = -off; z = t * MAP_SIZE; } else { x = MAP_SIZE + off; z = t * MAP_SIZE; }
    const h = 300 + rand() * 1400; const w = 120 + rand() * 200;
    const tex = win.clone(); tex.needsUpdate = true; tex.repeat.set(w / 100, h / 200);
    const m = new THREE.MeshStandardMaterial({ color: 0x0c0c18, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 1.4, roughness: 0.3, metalness: 0.7 });
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), m);
    b.position.set(x, h / 2, z);
    group.add(b);
  }
}

function buildAmbient(theme, target) {
  if (!theme.ambient) return null;
  const N = theme.ambient === 'snow' ? 1500 : 500;
  const R = 1500;
  const rand = mulberry32(99);
  const pos = new Float32Array(N * 3);
  const speed = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = target.x + (rand() - 0.5) * R * 2;
    pos[i * 3 + 1] = rand() * 600;
    pos[i * 3 + 2] = target.z + (rand() - 0.5) * R * 2;
    speed[i] = 0.5 + rand();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const color = { snow: 0xffffff, dust: 0xffe0b0, sparks: 0xff4af0 }[theme.ambient];
  const mat = new THREE.PointsMaterial({
    color, size: theme.ambient === 'snow' ? 7 : 4, map: T.softDot(), transparent: true, depthWrite: false,
    opacity: theme.ambient === 'snow' ? 0.9 : 0.5, blending: theme.ambient === 'sparks' ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  if (theme.ambient === 'sparks') mat.color.multiplyScalar(2);
  const points = new THREE.Points(g, mat);
  points.frustumCulled = false;
  const update = (dt, t, tgt) => {
    for (let i = 0; i < N; i++) {
      const k = i * 3;
      if (theme.ambient === 'snow') {
        pos[k + 1] -= 60 * speed[i] * dt; pos[k] += 25 * dt * Math.sin(t + i);
      } else {
        pos[k + 1] += 12 * speed[i] * dt; pos[k] += 10 * dt;
      }
      if (pos[k + 1] < 0) pos[k + 1] += 600;
      if (pos[k + 1] > 600) pos[k + 1] -= 600;
      if (pos[k] < tgt.x - R) pos[k] += R * 2; if (pos[k] > tgt.x + R) pos[k] -= R * 2;
      if (pos[k + 2] < tgt.z - R) pos[k + 2] += R * 2; if (pos[k + 2] > tgt.z + R) pos[k + 2] -= R * 2;
    }
    g.attributes.position.needsUpdate = true;
  };
  return { points, update };
}
