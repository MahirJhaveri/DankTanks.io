// Mirrors the values in src/shared/constants.js that the 3D renderer needs.
// In a real integration this module would simply re-export the shared constants.

export const MAP_SIZE = 4500;
export const PLAYER_RADIUS = 40;
export const PLAYER_MAX_HP = 100;
export const PLAYER_SPEED = 500;
export const BULLET_SPEED = 1000;
export const BULLET_RADIUS = 5;

const OBSTACLES_RELATIVE = [
  [[0.1667, 0.1667], [0.2667, 0.0667], [0.3, 0.2333], [0.2, 0.2], [0.1667, 0.1667]],
  [[0.6667, 0.6667], [0.7333, 0.7333], [0.8, 0.6667], [0.7667, 0.6], [0.6667, 0.6667]],
  [[0.7, 0.3667], [0.7, 0.3], [0.67, 0.2333], [0.6, 0.3], [0.6167, 0.3667], [0.6633, 0.4], [0.7, 0.3667]],
  [[0.1333, 0.5667], [0.1833, 0.6333], [0.2333, 0.6], [0.2, 0.3], [0.1333, 0.5667]],
];

export const OBSTACLES = OBSTACLES_RELATIVE.map(poly => poly.map(([x, y]) => [x * MAP_SIZE, y * MAP_SIZE]));

export const TANK = {
  BLUE: 0, RED: 1, GREEN: 2, GRAY: 3, USA: 4, PUMPKIN: 5, PIZZA: 6, COW: 7,
};

export const TANK_NAMES = {
  0: 'Blue Steel',
  1: 'Cherry Bomber',
  2: 'Green Machine',
  3: 'Iron Giant',
  4: 'Star Spangled Slammer',
  5: 'Pumpkin Smasher',
  6: 'Pizza Panzer',
  7: 'Moo-ving Target',
};

export const POWERUP_COLORS = {
  health: 0x2bff5a,
  shield: 0x00d9ff,
  speed: 0xffa500,
  crown: 0xffd34d,
};

// Game (x, y) pixels -> three.js (x, height, z). 1 world unit = 1 game pixel.
// direction 0 = "up" on the 2D map (-y), forward vector = (sin d, -cos d).
export const forward2D = d => [Math.sin(d), -Math.cos(d)];

export function pointInPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}

// Small deterministic PRNG so screenshots are reproducible.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
