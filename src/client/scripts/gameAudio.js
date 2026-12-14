// Turns game-state changes into sounds. Called once per rendered frame with the same
// (interpolated) state that is drawn, so sounds line up with what the player sees.
//
// Events are detected by diffing consecutive frames:
//   - new bullet id near its shooter         -> cannon shot (mine centred, others spatial)
//   - tank.hitsTaken increased               -> hit marker / clang / shield ping / impact
//   - my bumps counter increased             -> obstacle crunch
//   - new explosion id                       -> explosion
//   - my movement speed and HP               -> engine rumble and low-health heartbeat

import {
    playShot, playHitMarker, playHitTaken, playShieldBlock, playImpact, playExplosion, playBump,
} from './combatSounds';
import {
    startEngine, updateEngine, stopEngine, updateHeartbeat, resetHeartbeat,
} from './loopSounds';

const Constants = require('../../shared/constants');

const { AUDIO, PLAYER_SPEED } = Constants;

let active = false;
let seenBullets = new Set();
let seenExplosions = new Set();
const lastShotAt = new Map(); // shooter id -> ms timestamp of last shot sound
const prevTanks = new Map(); // tank id -> { hitsTaken, bumps, hp }
let prevMe = null; // { x, y, time }
let smoothedSpeed = 1;

/* Call when a new game starts */
export function startGameAudio() {
    stopGameAudio();
    active = true;
}

/* Call on game over: silences loops and forgets tracked state */
export function stopGameAudio() {
    active = false;
    stopEngine();
    resetHeartbeat();
    seenBullets = new Set();
    seenExplosions = new Set();
    lastShotAt.clear();
    prevTanks.clear();
    prevMe = null;
    smoothedSpeed = 1;
}

function handleBullets(me, tanksById, bullets, isFirstFrame) {
    const now = Date.now();
    const current = new Set();
    bullets.forEach((bullet) => {
        current.add(bullet.id);
        if (seenBullets.has(bullet.id) || isFirstFrame) return;

        // Only bullets that appear right next to their shooter are fresh shots
        // (not ones flying in from outside the update radius)
        const shooter = tanksById.get(bullet.parentID);
        if (!shooter) return;
        const sx = bullet.x - shooter.x;
        const sy = bullet.y - shooter.y;
        if (sx * sx + sy * sy > AUDIO.SHOT_SPAWN_RADIUS ** 2) return;

        // Crown double-shot spawns two bullets at once: play one sound
        if (now - (lastShotAt.get(shooter.id) || 0) < AUDIO.SHOT_DEDUPE_MS) return;
        lastShotAt.set(shooter.id, now);

        playShot({
            dx: shooter.x - me.x,
            dy: shooter.y - me.y,
            mine: shooter.id === me.id,
            rapid: !!shooter.crownPowerup,
        });
    });
    seenBullets = current;
}

function handleTankEvents(me, tanks) {
    const present = new Set();
    tanks.forEach((tank) => {
        present.add(tank.id);
        const prev = prevTanks.get(tank.id);
        const hitsTaken = tank.hitsTaken || 0;
        const bumps = tank.bumps || 0;
        prevTanks.set(tank.id, { hitsTaken, bumps, hp: tank.hp });
        if (!prev) return;

        const isMe = tank.id === me.id;
        const dx = tank.x - me.x;
        const dy = tank.y - me.y;
        // HP not dropping alongside a hit/bump means a shield absorbed it
        const blocked = tank.hp >= prev.hp;

        if (hitsTaken > prev.hitsTaken) {
            if (isMe) {
                if (blocked) {
                    playShieldBlock({ mine: true });
                } else {
                    playHitTaken();
                }
            } else if (tank.lastHitBy === me.id) {
                if (blocked) {
                    playShieldBlock({ dx, dy, volume: 0.3 });
                } else {
                    playHitMarker();
                }
            } else if (blocked) {
                playShieldBlock({ dx, dy });
            } else {
                playImpact({ dx, dy });
            }
        }

        if (isMe && bumps > prev.bumps) {
            playBump({ blocked });
        }
    });

    // Forget tanks that left the update radius or died
    prevTanks.forEach((_, id) => {
        if (!present.has(id)) prevTanks.delete(id);
    });
}

function handleExplosions(me, explosions, isFirstFrame) {
    const current = new Set();
    explosions.forEach((explosion) => {
        if (!explosion.id) return;
        current.add(explosion.id);
        if (seenExplosions.has(explosion.id) || isFirstFrame) return;
        playExplosion({ dx: explosion.x - me.x, dy: explosion.y - me.y });
    });
    seenExplosions = current;
}

function handleEngine(me) {
    const time = performance.now();
    if (prevMe) {
        const dt = (time - prevMe.time) / 1000;
        if (dt > 0) {
            const dx = me.x - prevMe.x;
            const dy = me.y - prevMe.y;
            // Clamp: obstacle knock-back teleports the tank and would spike the reading
            const ratio = Math.min(2, Math.sqrt(dx * dx + dy * dy) / dt / PLAYER_SPEED);
            smoothedSpeed += (ratio - smoothedSpeed) * Math.min(1, dt * 8);
        }
    }
    prevMe = { x: me.x, y: me.y, time };
    updateEngine(smoothedSpeed);
}

/* Per-frame entry point */
export function updateGameAudio(state) {
    const { me } = state;
    if (!active || !me) return;

    const isFirstFrame = prevMe === null;
    if (isFirstFrame) {
        startEngine();
    }

    const others = state.others || [];
    const tanks = [me, ...others];
    const tanksById = new Map(tanks.map(t => [t.id, t]));

    handleBullets(me, tanksById, state.bullets || [], isFirstFrame);
    handleTankEvents(me, tanks);
    handleExplosions(me, state.explosions || [], isFirstFrame);
    handleEngine(me);
    updateHeartbeat(me.hp);
}
