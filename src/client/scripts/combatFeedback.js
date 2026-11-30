// Combat feedback ("juice"): screen shake, turret recoil kick, hit flashes,
// dash bursts and a damage vignette. Purely client-side: it watches the
// counters/hp in each game update and reacts when they change.
import { playSound, SOUNDS } from './audio';
import { createTankSmoke } from './particles';

const Constants = require('../../shared/constants');

const { PLAYER_RADIUS } = Constants;

// Tuning
const SHAKE_MAX_OFFSET = 20; // px at full trauma
const SHAKE_DECAY = 1.6; // trauma lost per second
const TRAUMA_FIRE = 0.22;
const TRAUMA_DASH = 0.3;
const TRAUMA_HIT = 0.5;
const TURRET_KICK_DISTANCE = 9; // px
const TURRET_KICK_DURATION = 110; // ms
const HIT_FLASH_DURATION = 140; // ms
const VIGNETTE_DURATION = 350; // ms

let trauma = 0;
let lastShakeUpdate = 0;
let vignetteAt = 0;

// Per-tank tracking: id -> { shots, dashes, hp, kickAt, flashAt }
const tracked = new Map();

export function addTrauma(amount) {
    trauma = Math.min(1, trauma + amount);
}

/**
 * Current camera shake offset. Trauma is squared so small events are subtle
 * and big ones (getting hit) are punchy.
 */
export function getShakeOffset() {
    const now = Date.now();
    const dt = lastShakeUpdate ? (now - lastShakeUpdate) / 1000 : 0;
    lastShakeUpdate = now;
    trauma = Math.max(0, trauma - SHAKE_DECAY * dt);
    if (trauma === 0) {
        return { x: 0, y: 0 };
    }
    const magnitude = SHAKE_MAX_OFFSET * trauma * trauma;
    // Layered sines give a jittery but smooth shake without allocating noise tables
    const t = now / 1000;
    return {
        x: magnitude * (Math.sin(t * 71) * 0.6 + Math.sin(t * 113) * 0.4),
        y: magnitude * (Math.sin(t * 83 + 1.3) * 0.6 + Math.sin(t * 127 + 2.1) * 0.4),
    };
}

function emitDashBurst(tank) {
    const backX = tank.x - Math.sin(tank.direction) * PLAYER_RADIUS;
    const backY = tank.y + Math.cos(tank.direction) * PLAYER_RADIUS;
    for (let i = 0; i < 4; i++) {
        createTankSmoke(backX, backY, tank.direction, tank.hp, Constants);
    }
}

/**
 * Compare each tank against what we saw last frame and fire off effects.
 * isMe: the local player gets screen shake, sounds and the damage vignette.
 */
function trackTank(tank, isMe, now) {
    const id = tank.id || 'me';
    const prev = tracked.get(id);
    if (!prev) {
        tracked.set(id, {
            shots: tank.shots, dashes: tank.dashes, hp: tank.hp, kickAt: 0, flashAt: 0,
        });
        return;
    }

    if (tank.shots > prev.shots) {
        prev.kickAt = now;
        if (isMe) addTrauma(TRAUMA_FIRE);
    }

    if (tank.dashes > prev.dashes) {
        emitDashBurst(tank);
        if (isMe) {
            addTrauma(TRAUMA_DASH);
            playSound(SOUNDS.DASH, 0.3);
        }
    }

    if (tank.hp < prev.hp) {
        prev.flashAt = now;
        if (isMe) {
            addTrauma(TRAUMA_HIT);
            vignetteAt = now;
            playSound(SOUNDS.HIT, 0.35);
        }
    }

    prev.shots = tank.shots;
    prev.dashes = tank.dashes;
    prev.hp = tank.hp;
}

export function updateCombatFeedback(me, others) {
    const now = Date.now();
    trackTank(me, true, now);
    others.forEach(other => trackTank(other, false, now));

    // Forget tanks that are gone
    const ids = new Set([me.id || 'me', ...others.map(o => o.id || 'me')]);
    for (const id of tracked.keys()) {
        if (!ids.has(id)) tracked.delete(id);
    }
}

/** Backward offset (px) to draw a tank's turret at, right after it fires */
export function getTurretKick(tank) {
    const entry = tracked.get(tank.id || 'me');
    if (!entry) return 0;
    const elapsed = Date.now() - entry.kickAt;
    if (elapsed >= TURRET_KICK_DURATION) return 0;
    return TURRET_KICK_DISTANCE * (1 - elapsed / TURRET_KICK_DURATION);
}

/** 0..1 strength of the white hit flash on a tank */
export function getHitFlash(tank) {
    const entry = tracked.get(tank.id || 'me');
    if (!entry) return 0;
    const elapsed = Date.now() - entry.flashAt;
    if (elapsed >= HIT_FLASH_DURATION) return 0;
    return 1 - elapsed / HIT_FLASH_DURATION;
}

/** Red edge vignette when the local player takes damage */
export function renderDamageVignette(canvas) {
    const elapsed = Date.now() - vignetteAt;
    if (elapsed >= VIGNETTE_DURATION) return;
    const alpha = 0.45 * (1 - elapsed / VIGNETTE_DURATION);
    const context = canvas.getContext('2d');
    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    const gradient = context.createRadialGradient(
        cx, cy, Math.min(cx, cy) * 0.55,
        cx, cy, Math.max(cx, cy) * 1.15,
    );
    gradient.addColorStop(0, 'rgba(255, 0, 0, 0)');
    gradient.addColorStop(1, `rgba(255, 20, 20, ${alpha})`);
    context.save();
    context.fillStyle = gradient;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.restore();
}

export function resetCombatFeedback() {
    tracked.clear();
    trauma = 0;
    vignetteAt = 0;
    lastShakeUpdate = 0;
}
