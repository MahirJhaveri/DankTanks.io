import * as THREE from 'three';
import { mulberry32 } from './config.js';

// All textures are generated procedurally on canvases so the prototype needs
// no new art assets. Each is cached by key.

const cache = new Map();

function canvasTex(key, w, h, draw, { srgb = true, repeat = null } = {}) {
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  cache.set(key, t);
  return t;
}

function noise(g, w, h, amount, rand, dark = true) {
  const img = g.getImageData(0, 0, w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rand() - (dark ? 0.6 : 0.5)) * 255 * amount;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
}

export function softDot() {
  return canvasTex('softDot', 64, 64, (g, w) => {
    const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.35, 'rgba(255,255,255,0.6)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, w);
  });
}

export function smokePuff() {
  return canvasTex('smokePuff', 128, 128, (g, w) => {
    const rand = mulberry32(7);
    for (let i = 0; i < 14; i++) {
      const x = w / 2 + (rand() - 0.5) * w * 0.4;
      const y = w / 2 + (rand() - 0.5) * w * 0.4;
      const r = w * (0.18 + rand() * 0.18);
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(255,255,255,0.35)');
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, w);
    }
  });
}

export function groundGradient(key, inner, outer, noiseAmt) {
  return canvasTex(`ground-${key}`, 1024, 1024, (g, w) => {
    const gr = g.createRadialGradient(w / 2, w / 2, w * 0.05, w / 2, w / 2, w * 0.7);
    gr.addColorStop(0, inner); gr.addColorStop(1, outer);
    g.fillStyle = gr; g.fillRect(0, 0, w, w);
    noise(g, w, w, noiseAmt, mulberry32(3));
  });
}

export function snowGround() {
  return canvasTex('snow', 1024, 1024, (g, w) => {
    const gr = g.createRadialGradient(w / 2, w / 2, w * 0.05, w / 2, w / 2, w * 0.75);
    gr.addColorStop(0, '#d5e4ee'); gr.addColorStop(1, '#95b6cf');
    g.fillStyle = gr; g.fillRect(0, 0, w, w);
    const rand = mulberry32(11);
    // wind-swept drifts
    for (let i = 0; i < 260; i++) {
      const x = rand() * w; const y = rand() * w;
      const rx = 20 + rand() * 90; const ry = 4 + rand() * 12;
      g.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.18)' : 'rgba(120,160,195,0.12)';
      g.beginPath(); g.ellipse(x, y, rx, ry, -0.4, 0, Math.PI * 2); g.fill();
    }
    noise(g, w, w, 0.05, rand, false);
  });
}

export function gridTex(color) {
  return canvasTex(`grid-${color}`, 128, 128, (g, w) => {
    g.clearRect(0, 0, w, w);
    g.strokeStyle = color; g.lineWidth = 3;
    g.strokeRect(0, 0, w, w);
  }, { srgb: true, repeat: [45, 45] });
}

export function hazardStripes() {
  return canvasTex('hazard', 128, 32, (g, w, h) => {
    g.fillStyle = '#f2b600'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1a1a1a';
    for (let x = -h; x < w + h; x += 32) {
      g.beginPath(); g.moveTo(x, h); g.lineTo(x + 16, h); g.lineTo(x + 16 + h, 0); g.lineTo(x + h, 0); g.fill();
    }
  }, { repeat: [1, 1] });
}

export function treadTex() {
  const t = canvasTex('tread', 64, 256, (g, w, h) => {
    g.fillStyle = '#2a2a2c'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 16) {
      g.fillStyle = '#4a4a4e'; g.fillRect(2, y + 2, w - 4, 9);
      g.fillStyle = '#18181a'; g.fillRect(0, y + 12, w, 3);
    }
  });
  return t;
}

export function panelTex() {
  return canvasTex('panel', 256, 256, (g, w) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, w);
    g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 2;
    g.strokeRect(20, 20, w - 40, w - 40);
    g.beginPath(); g.moveTo(20, w / 2); g.lineTo(w - 20, w / 2); g.stroke();
    g.fillStyle = 'rgba(0,0,0,0.25)';
    [[30, 30], [w - 30, 30], [30, w - 30], [w - 30, w - 30]].forEach(([x, y]) => {
      g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill();
    });
    noise(g, w, w, 0.04, mulberry32(5));
  });
}

export function camoTex() {
  return canvasTex('camo', 256, 256, (g, w) => {
    g.fillStyle = '#4e8a3c'; g.fillRect(0, 0, w, w);
    const rand = mulberry32(21);
    const cols = ['#2f5a25', '#6faa52', '#3c3a22'];
    for (let i = 0; i < 40; i++) {
      g.fillStyle = cols[i % 3];
      g.beginPath();
      const cx = rand() * w; const cy = rand() * w; const r = 14 + rand() * 26;
      for (let a = 0; a < Math.PI * 2; a += 0.6) {
        const rr = r * (0.6 + rand() * 0.6);
        g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      g.fill();
    }
  });
}

export function starsTex() {
  return canvasTex('usaStars', 256, 256, (g, w) => {
    g.fillStyle = '#1c2f6e'; g.fillRect(0, 0, w, w);
    g.fillStyle = '#ffffff';
    const star = (cx, cy, r) => {
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + i * Math.PI / 5;
        const rr = i % 2 ? r * 0.45 : r;
        g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      g.fill();
    };
    for (let y = 0; y < 5; y++) for (let x = 0; x < 5; x++) star(26 + x * 51 + (y % 2) * 12, 26 + y * 51, 11);
  });
}

export function stripesTex() {
  return canvasTex('usaStripes', 256, 256, (g, w) => {
    for (let i = 0; i < 8; i++) {
      g.fillStyle = i % 2 ? '#ffffff' : '#c8202f';
      g.fillRect(0, i * 32, w, 32);
    }
  });
}

export function pizzaTex() {
  return canvasTex('pizza', 512, 512, (g, w) => {
    g.fillStyle = '#c8832e'; g.fillRect(0, 0, w, w); // crust
    g.fillStyle = '#f6c443';
    g.beginPath(); g.roundRect(34, 34, w - 68, w - 68, 40); g.fill(); // cheese
    const rand = mulberry32(9);
    for (let i = 0; i < 60; i++) { // cheese blisters
      g.fillStyle = `rgba(255,${200 + rand() * 40},90,0.5)`;
      g.beginPath(); g.arc(50 + rand() * (w - 100), 50 + rand() * (w - 100), 6 + rand() * 14, 0, 7); g.fill();
    }
    g.fillStyle = 'rgba(220,90,30,0.35)';
    for (let i = 0; i < 30; i++) { g.beginPath(); g.arc(50 + rand() * (w - 100), 50 + rand() * (w - 100), 4 + rand() * 8, 0, 7); g.fill(); }
    const pep = [[130, 130], [380, 140], [120, 370], [390, 380], [250, 250], [260, 90], [250, 420]];
    pep.forEach(([x, y]) => {
      g.fillStyle = '#b5232a'; g.beginPath(); g.arc(x, y, 46, 0, 7); g.fill();
      g.fillStyle = '#8e161c';
      for (let k = 0; k < 6; k++) { g.beginPath(); g.arc(x + (rand() - 0.5) * 60, y + (rand() - 0.5) * 60, 5, 0, 7); g.fill(); }
    });
    for (let i = 0; i < 9; i++) { // olives
      const x = 60 + rand() * (w - 120); const y = 60 + rand() * (w - 120);
      g.strokeStyle = '#1b1b1b'; g.lineWidth = 9; g.beginPath(); g.arc(x, y, 12, 0, 7); g.stroke();
    }
    g.fillStyle = '#3d9a3a';
    for (let i = 0; i < 7; i++) { // basil
      const x = 60 + rand() * (w - 120); const y = 60 + rand() * (w - 120);
      g.beginPath(); g.ellipse(x, y, 16, 8, rand() * 3, 0, 7); g.fill();
    }
  });
}

export function pepperoniTex() {
  return canvasTex('pepperoni', 256, 256, (g, w) => {
    g.fillStyle = '#b5232a'; g.fillRect(0, 0, w, w);
    const rand = mulberry32(4);
    for (let i = 0; i < 40; i++) {
      g.fillStyle = rand() > 0.5 ? '#8e161c' : '#d9454a';
      g.beginPath(); g.arc(rand() * w, rand() * w, 4 + rand() * 9, 0, 7); g.fill();
    }
  });
}

export function breadstickTex() {
  return canvasTex('breadstick', 64, 256, (g, w, h) => {
    g.fillStyle = '#e3a857'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#a86a28'; g.lineWidth = 6;
    for (let y = -40; y < h; y += 38) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y + 40); g.stroke(); }
    const rand = mulberry32(8);
    g.fillStyle = '#fff6dc';
    for (let i = 0; i < 40; i++) g.fillRect(rand() * w, rand() * h, 3, 2);
  });
}

export function cowTex() {
  return canvasTex('cow', 512, 512, (g, w) => {
    g.fillStyle = '#f7f4ee'; g.fillRect(0, 0, w, w);
    const rand = mulberry32(31);
    g.fillStyle = '#151515';
    for (let i = 0; i < 11; i++) {
      const cx = rand() * w; const cy = rand() * w; const r = 30 + rand() * 50;
      g.beginPath();
      for (let a = 0; a <= Math.PI * 2 + 0.01; a += 0.35) {
        const rr = r * (0.7 + rand() * 0.45);
        g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      g.fill();
    }
  });
}

export function pumpkinTex() {
  return canvasTex('pumpkin', 512, 256, (g, w, h) => {
    g.fillStyle = '#e8741a'; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 32) {
      const gr = g.createLinearGradient(x, 0, x + 32, 0);
      gr.addColorStop(0, 'rgba(120,40,0,0.45)');
      gr.addColorStop(0.5, 'rgba(255,170,60,0.25)');
      gr.addColorStop(1, 'rgba(120,40,0,0.45)');
      g.fillStyle = gr; g.fillRect(x, 0, 32, h);
    }
  });
}

// Jack-o'-lantern face; used both as colour map (dark cut-outs) and emissive map (glow).
export function pumpkinFace(emissive) {
  return canvasTex(`pumpkinFace-${emissive}`, 512, 256, (g, w, h) => {
    if (emissive) { g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.fillStyle = '#ffcc33'; } else {
      const base = pumpkinTex().image; g.drawImage(base, 0, 0); g.fillStyle = '#3a1500';
    }
    const cx = w * 0.75; const cy = h * 0.5;
    const tri = (x, y, s) => { g.beginPath(); g.moveTo(x - s, y + s * 0.6); g.lineTo(x + s, y + s * 0.6); g.lineTo(x, y - s * 0.8); g.fill(); };
    tri(cx - 26, cy - 24, 16); tri(cx + 26, cy - 24, 16);
    g.beginPath();
    g.moveTo(cx - 44, cy + 10);
    for (let i = 0; i <= 8; i++) g.lineTo(cx - 44 + i * 11, cy + 10 + (i % 2 ? 10 : 0));
    g.lineTo(cx + 44, cy + 10); g.quadraticCurveTo(cx, cy + 60, cx - 44, cy + 10); g.fill();
  });
}

export function radialGlow(key, color) {
  return canvasTex(`glow-${key}`, 128, 128, (g, w) => {
    const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    gr.addColorStop(0, color);
    gr.addColorStop(0.4, color.replace(/[\d.]+\)$/, '0.35)'));
    gr.addColorStop(1, color.replace(/[\d.]+\)$/, '0)'));
    g.fillStyle = gr; g.fillRect(0, 0, w, w);
  });
}

export function beamTex() {
  return canvasTex('beam', 16, 128, (g, w, h) => {
    const gr = g.createLinearGradient(0, h, 0, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0.9)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
}

export function scorchTex() {
  return canvasTex('scorch', 128, 128, (g, w) => {
    const rand = mulberry32(13);
    for (let i = 0; i < 10; i++) {
      const x = w / 2 + (rand() - 0.5) * 30; const y = w / 2 + (rand() - 0.5) * 30;
      const gr = g.createRadialGradient(x, y, 0, x, y, w * 0.4);
      gr.addColorStop(0, 'rgba(10,8,6,0.5)'); gr.addColorStop(1, 'rgba(10,8,6,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, w);
    }
  });
}

export function windowsTex() {
  return canvasTex('windows', 64, 256, (g, w, h) => {
    g.fillStyle = '#05050c'; g.fillRect(0, 0, w, h);
    const rand = mulberry32(17);
    for (let y = 6; y < h; y += 12) {
      for (let x = 6; x < w; x += 12) {
        if (rand() > 0.55) { g.fillStyle = rand() > 0.5 ? '#ff2bd6' : '#22e6ff'; g.fillRect(x, y, 6, 6); }
      }
    }
  }, { repeat: [2, 2] });
}
