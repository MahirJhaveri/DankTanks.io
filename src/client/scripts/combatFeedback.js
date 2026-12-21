// Combat feedback: small, local effects only. A brief turret nudge when a tank
// fires, a soft tint on a tank that gets hit, a smoke puff when a tank dashes,
// and a sound for your own dashes (hit sounds are handled by gameAudio.js).
//
// Deliberately calm: no screen shake and no full-screen flashes. The hit tint
// is faint, short, and limited to about 3 per second per tank (well under the
// photosensitivity guideline of no more than 3 flashes in any one second).
// Purely client-side: it watches counters/hp in each game update.
import { playSound, SOUNDS } from './audio';
import { createTankSmoke } from './particles';

const Constants = require('../../shared/constants');

const { PLAYER_RADIUS } = Constants;

// Tuning
const TURRET_KICK_DISTANCE = 5; // px
const TURRET_KICK_DURATION = 100; // ms
const HIT_TINT_STRENGTH = 0.3; // max alpha of the brightening overlay
const HIT_TINT_DURATION = 150; // ms
const HIT_TINT_MIN_INTERVAL = 350; // ms between tints on the same tank

// Per-tank tracking: id -> { shots, dashes, hp, kickAt, tintAt }
const tracked = new Map();

function emitDashPuff(tank) {
    const backX = tank.x - Math.sin(tank.direction) * PLAYER_RADIUS;
    const backY = tank.y + Math.cos(tank.direction) * PLAYER_RADIUS;
    for (let i = 0; i < 3; i++) {
        createTankSmoke(backX, backY, tank.direction, tank.hp, Constants);
    }
}

/**
 * Compare each tank against what we saw last frame and fire off effects.
 * isMe: the dash sound is only played for the local player.
 */
function trackTank(tank, isMe, now) {
    const id = tank.id || 'me';
    const prev = tracked.get(id);
    if (!prev) {
        tracked.set(id, {
            shots: tank.shots, dashes: tank.dashes, hp: tank.hp, kickAt: 0, tintAt: 0,
        });
        return;
    }

    if (tank.shots > prev.shots) {
        prev.kickAt = now;
    }

    if (tank.dashes > prev.dashes) {
        emitDashPuff(tank);
        if (isMe) playSound(SOUNDS.DASH, 0.25);
    }

    if (tank.hp < prev.hp) {
        if (now - prev.tintAt >= HIT_TINT_MIN_INTERVAL) {
            prev.tintAt = now;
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

/** Alpha (0..HIT_TINT_STRENGTH) of the soft tint on a tank that was just hit */
export function getHitFlash(tank) {
    const entry = tracked.get(tank.id || 'me');
    if (!entry) return 0;
    const elapsed = Date.now() - entry.tintAt;
    if (elapsed >= HIT_TINT_DURATION) return 0;
    return HIT_TINT_STRENGTH * (1 - elapsed / HIT_TINT_DURATION);
}

export function resetCombatFeedback() {
    tracked.clear();
}
