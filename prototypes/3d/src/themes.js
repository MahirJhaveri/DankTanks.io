// 3D counterparts of the four themes in src/shared/theme.js.
// Each 2D theme colour is kept (obstacle fill / glow, grid, boundary) and
// extended with lighting, fog and post-processing settings.

export const THEMES = {
  default: {
    name: 'Classic',
    clear: 0x15151b,
    fog: { color: 0x15151b, near: 1700, far: 4300 },
    ground: { type: 'gradient', inner: '#5a5a63', outer: '#1d1d23', noise: 0.05 },
    grid: { color: '#ffffff', opacity: 0.13, additive: false },
    obstacle: {
      color: 0xb24bcb, emissive: 0x652dc1, emissiveIntensity: 0.45, glow: 0x9b4dff,
      roughness: 0.35, metalness: 0.1, height: 150, style: 'smooth',
    },
    wall: { color: 0x26262e, stripe: true },
    hemi: { sky: 0xd8d0ff, ground: 0x2b2440, intensity: 0.9 },
    sun: { color: 0xffffff, intensity: 2.2, dir: [-0.55, 1, 0.35] },
    bloom: { strength: 0.55, radius: 0.55, threshold: 1.0 },
    exposure: 1.05,
    ambient: 'dust',
    scenery: 'none',
  },

  desert: {
    name: 'Desert Warfare',
    clear: 0xd99a5b,
    fog: { color: 0xc98a52, near: 1800, far: 5200 },
    ground: { type: 'texture', url: '../../public/assets/background.png', repeat: 7, tint: '#e6ad7a' },
    grid: { color: '#3a2207', opacity: 0.3, additive: false },
    obstacle: {
      color: 0x5e2e10, emissive: 0xbf4e0c, emissiveIntensity: 0.08, glow: 0xff7a1a,
      roughness: 0.95, metalness: 0.0, height: 170, style: 'rock',
    },
    wall: { color: 0x5c4033, stripe: true },
    hemi: { sky: 0xffe2b8, ground: 0x7a4a20, intensity: 0.65 },
    sun: { color: 0xffd9a8, intensity: 2.3, dir: [-0.7, 0.9, 0.25] },
    bloom: { strength: 0.5, radius: 0.5, threshold: 1.1 },
    exposure: 1.0,
    ambient: 'dust',
    scenery: 'dunes',
  },

  arctic: {
    name: 'Arctic Frost',
    clear: 0xcfe4f0,
    fog: { color: 0xc9dfee, near: 3200, far: 7000 },
    ground: { type: 'snow', inner: '#f4f9fc', outer: '#b8d4e8', noise: 0.08 },
    grid: { color: '#6f9ab8', opacity: 0.22, additive: false },
    obstacle: {
      color: 0xa8d4ec, emissive: 0x3d7ea8, emissiveIntensity: 0.18, glow: 0x7fd4ff,
      roughness: 0.08, metalness: 0.0, height: 190, style: 'ice',
    },
    wall: { color: 0x6090b0, stripe: false },
    hemi: { sky: 0xdcecff, ground: 0x4a6a85, intensity: 0.45 },
    sun: { color: 0xfff6ea, intensity: 2.8, dir: [-0.4, 1, 0.5] },
    bloom: { strength: 0.6, radius: 0.5, threshold: 2.2 },
    exposure: 0.85,
    ambient: 'snow',
    scenery: 'ice',
  },

  neon: {
    name: 'Neon Cyberpunk',
    clear: 0x07070f,
    fog: { color: 0x0b0718, near: 1500, far: 4000 },
    ground: { type: 'gradient', inner: '#1a1a2e', outer: '#05050a', noise: 0.03 },
    grid: { color: '#00f0ff', opacity: 0.22, additive: true },
    obstacle: {
      color: 0x1a0626, emissive: 0xff00ff, emissiveIntensity: 0.25, glow: 0xff00ff,
      roughness: 0.2, metalness: 0.6, height: 160, style: 'neon',
    },
    wall: { color: 0x101020, stripe: false, neon: 0x00f0ff },
    hemi: { sky: 0x8a5cff, ground: 0x120a20, intensity: 1.0 },
    sun: { color: 0xc8b8ff, intensity: 1.3, dir: [-0.5, 1, 0.4] },
    bloom: { strength: 0.85, radius: 0.6, threshold: 0.78 },
    exposure: 1.1,
    ambient: 'sparks',
    scenery: 'city',
  },
};

export function getTheme(key) {
  return THEMES[key] || THEMES.default;
}
