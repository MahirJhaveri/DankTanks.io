import {
  MAP_SIZE, OBSTACLES, TANK, BULLET_SPEED, forward2D, pointInPolygon, mulberry32,
} from './config.js';

// A tiny client-side stand-in for the server. getState() returns exactly the
// shape of game.createUpdate(): { me, others, bullets, explosions, crowns, powerups }.
// Bots steer smoothly here (not just 4-way snapping) to preview how that feels.

const SPEED = 260; // slowed a little vs. the server's 500 so screenshots read well

export class MockGame {
  constructor({ seed = 1, scenario = 'battle' } = {}) {
    this.rand = mulberry32(seed);
    this.time = 0;
    this.bullets = [];
    this.explosions = [];
    this.nextId = 1;
    this.input = null;
    this.tanks = scenario === 'lineup' ? lineup() : battle();
    this.powerups = scenario === 'lineup' ? [] : [
      { id: 'p1', type: 'health', x: 1590, y: 2060 },
      { id: 'p2', type: 'shield', x: 1230, y: 1880 },
      { id: 'p3', type: 'speed', x: 2150, y: 1870 },
    ];
    this.crowns = scenario === 'lineup' ? [] : [{ x: 1300, y: 2560 }];
    this.schedule = scenario === 'lineup' ? [] : [{ t: 2.86, x: 2060, y: 2390 }];
    this.scripted = 3.0; // seconds of scripted motion before free roam
    if (scenario === 'battle') this.rewind(this.scripted);
  }

  // Run tank motion backwards so that after `secs` they arrive at their designed poses.
  rewind(secs) {
    const dt = 1 / 60;
    for (let i = 0; i < secs * 60; i++) {
      this.tanks.forEach(t => {
        const [fx, fy] = forward2D(t.direction);
        t.x -= fx * t.speed * dt; t.y -= fy * t.speed * dt;
        t.direction -= t.turn * dt;
      });
    }
  }

  get me() { return this.tanks[0]; }

  step(dt) {
    this.time += dt;
    const free = this.time > this.scripted;

    this.tanks.forEach((t, idx) => {
      if (idx === 0 && this.input) {
        // Player-controlled: steer toward the requested heading, aim at mouse.
        if (this.input.heading !== null) {
          let d = this.input.heading - t.direction;
          d = Math.atan2(Math.sin(d), Math.cos(d));
          t.direction += Math.sign(d) * Math.min(Math.abs(d), dt * 6);
        }
        t.turretDirection = this.input.aim;
        t.speed = this.input.moving ? SPEED * 1.4 : 0;
        if (this.input.firing) t.fireEvery = 0.25; else t.fireEvery = 0;
      } else if (free && t.speed > 0) {
        if (this.rand() < 0.01) t.turn = (this.rand() - 0.5) * 2;
      }
      t.direction += t.turn * dt;
      const [fx, fy] = forward2D(t.direction);
      let nx = t.x + fx * t.speed * dt; let ny = t.y + fy * t.speed * dt;
      const blocked = nx < 60 || ny < 60 || nx > MAP_SIZE - 60 || ny > MAP_SIZE - 60
        || OBSTACLES.some(p => pointInPolygon(nx + fx * 40, ny + fy * 40, p));
      if (blocked) { t.direction += Math.PI * 0.6; nx = t.x; ny = t.y; }
      t.x = nx; t.y = ny;

      if (t.target !== undefined && !(idx === 0 && this.input)) {
        const tg = this.tanks.find(o => o.id === t.target);
        if (tg) {
          const want = Math.atan2(tg.x - t.x, -(tg.y - t.y)) + (t.aimError || 0);
          let d = want - t.turretDirection; d = Math.atan2(Math.sin(d), Math.cos(d));
          t.turretDirection += d * Math.min(1, dt * 5);
        }
      }
      if (t.fireEvery > 0) {
        t.cool = (t.cool ?? t.fireOffset ?? 0) - dt;
        if (t.cool <= 0) { t.cool = t.fireEvery; this.fire(t); }
      }
    });

    this.bullets = this.bullets.filter(b => {
      const [fx, fy] = forward2D(b.drawAngle);
      b.x += fx * BULLET_SPEED * dt; b.y += fy * BULLET_SPEED * dt;
      b.life -= dt;
      if (b.life <= 0) return false;
      if (OBSTACLES.some(p => pointInPolygon(b.x, b.y, p))) return false;
      return !this.tanks.some(t => t.id !== b.parentID && Math.hypot(t.x - b.x, t.y - b.y) < 40);
    });

    this.schedule.filter(s => s.t <= this.time && !s.done).forEach(s => {
      s.done = true; this.explosions.push({ x: s.x, y: s.y, age: 0 });
    });
    if (free && this.rand() < dt * 0.25) {
      const t = this.tanks[1 + Math.floor(this.rand() * (this.tanks.length - 1))];
      this.explosions.push({ x: t.x + 300, y: t.y - 200, age: 0 });
    }
    this.explosions.forEach(e => { e.age += dt; });
    this.explosions = this.explosions.filter(e => e.age < 8 / 15);
  }

  fire(t) {
    const [fx, fy] = forward2D(t.turretDirection);
    const mk = a => ({ id: `b${this.nextId++}`, x: t.x + fx * 62, y: t.y + fy * 62, drawAngle: a, parentID: t.id, life: 0.9 });
    if (t.crownPowerup) {
      this.bullets.push(mk(t.turretDirection - 0.05), mk(t.turretDirection + 0.05));
    } else this.bullets.push(mk(t.turretDirection));
  }

  getState() {
    const ser = t => ({
      id: t.id, x: t.x, y: t.y, direction: t.direction, turretDirection: t.turretDirection,
      username: t.username, hp: t.hp, tankStyle: t.tankStyle, kills: t.kills || 0,
      activeEffects: (t.effects || []).map(type => ({ type, duration: 10, activatedAt: 0 })),
      crownPowerup: t.crownPowerup || null,
    });
    return {
      t: this.time,
      me: ser(this.me),
      others: this.tanks.slice(1).map(ser),
      bullets: this.bullets.map(({ id, x, y, drawAngle }) => ({ id, x, y, drawAngle })),
      explosions: this.explosions.map(({ x, y, age }) => ({ x, y, state: `explosions/explosion${1 + Math.floor(age * 15)}.png` })),
      crowns: this.crowns,
      powerups: this.powerups,
    };
  }

  leaderboard() {
    return [...this.tanks].sort((a, b) => b.score - a.score).slice(0, 5)
      .map(t => ({ username: t.username, score: t.score, kills: t.kills || 0 }));
  }
}

function tank(id, username, tankStyle, x, y, direction, extra = {}) {
  return {
    id, username, tankStyle, x, y, direction, turretDirection: direction,
    hp: 100, speed: SPEED, turn: 0, fireEvery: 0, score: 0, ...extra,
  };
}

// Designed poses at t = 3s (positions are the *final* frame of the shot).
function battle() {
  return [
    tank('me', 'You', TANK.BLUE, 1550, 2250, 0.25 * Math.PI, {
      turn: 0.35, target: 'r', fireEvery: 0.45, fireOffset: 0.1, score: 1240, kills: 4, turretDirection: 0.3,
    }),
    tank('r', 'Blaze', TANK.RED, 1880, 2080, -0.6 * Math.PI, {
      turn: -0.25, target: 'me', fireEvery: 0.6, fireOffset: 0.35, hp: 30, score: 860, kills: 2, effects: ['shield'],
    }),
    tank('p', 'Pizza Pete', TANK.PIZZA, 1830, 2590, 1.3 * Math.PI, {
      turn: 0.2, target: 'me', fireEvery: 0.35, fireOffset: 0.2, aimError: 0.12, score: 2210, kills: 9, crownPowerup: 'rapidfire',
    }),
    tank('c', 'Moo', TANK.COW, 1180, 2380, 0.05 * Math.PI, {
      turn: -0.15, target: 'p', fireEvery: 0.8, fireOffset: 0.5, hp: 65, score: 410, kills: 1,
    }),
    tank('k', 'Jack', TANK.PUMPKIN, 1290, 2060, -0.15 * Math.PI, {
      turn: 0.0, target: 'r', fireEvery: 0.7, fireOffset: 0.6, score: 650, kills: 3, effects: ['speed'], speed: SPEED * 1.5,
    }),
    tank('u', 'Freedom', TANK.USA, 2180, 2150, -0.75 * Math.PI, { turn: 0.1, score: 320 }),
    tank('g', 'Viper', TANK.GREEN, 2300, 2700, -0.4 * Math.PI, { turn: -0.2, score: 150 }),
  ];
}

function lineup() {
  const styles = [TANK.BLUE, TANK.RED, TANK.GREEN, TANK.GRAY, TANK.USA, TANK.PUMPKIN, TANK.PIZZA, TANK.COW];
  return styles.map((s, i) => {
    const col = i % 4; const row = Math.floor(i / 4);
    return tank(`t${i}`, '', s, 2010 + col * 160, 2170 + row * 190, 0.85 * Math.PI, {
      speed: 0, turretDirection: 0.85 * Math.PI + (col - 1.5) * 0.25,
    });
  });
}
