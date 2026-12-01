// Tank-view camera: the world rotates around the player's tank so the tank
// always faces straight up the screen, and the view looks ahead of the tank
// (more so at speed). Client-only; the server never knows about the camera.
const Constants = require('../../shared/constants');

const { PLAYER_SPEED } = Constants;

// Tuning
const LOOKAHEAD_IDLE = 0.14; // look-ahead at rest, as a fraction of screen height
const LOOKAHEAD_FULL_SPEED = 0.26; // look-ahead at top speed
const LOOKAHEAD_FOLLOW = 3; // how fast look-ahead distance adapts to speed (1/s)

let angle = null; // camera rotation (world direction that points up the screen) = hull heading
let lookahead = 0; // px between the tank and the screen center
let lastUpdate = 0;

/**
 * Advance the camera toward the player's tank. Returns the world point at the
 * center of the screen and the rotation to draw the world with.
 */
export function updateCamera(me, viewHeight) {
    const now = Date.now();
    const dt = lastUpdate ? Math.min(0.1, (now - lastUpdate) / 1000) : 0;
    lastUpdate = now;

    if (angle === null) {
        lookahead = LOOKAHEAD_IDLE * viewHeight;
    }

    // Locked to the hull: the tank never turns relative to the player.
    // (me.direction is already smoothly interpolated between server updates.)
    angle = me.direction;

    const speed = Math.hypot(me.vx || 0, me.vy || 0);
    const speedRatio = Math.min(1, speed / PLAYER_SPEED);
    const target = viewHeight
        * (LOOKAHEAD_IDLE + (LOOKAHEAD_FULL_SPEED - LOOKAHEAD_IDLE) * speedRatio);
    lookahead += (target - lookahead) * (1 - Math.exp(-LOOKAHEAD_FOLLOW * dt));

    return {
        x: me.x + Math.sin(angle) * lookahead,
        y: me.y - Math.cos(angle) * lookahead,
        angle,
    };
}

/** World direction that currently points straight up the screen */
export function getCameraAngle() {
    return angle || 0;
}

/** Where the player's tank sits on screen (below center by the look-ahead) */
export function getTankScreenPosition() {
    return { x: window.innerWidth / 2, y: window.innerHeight / 2 + lookahead };
}

export function resetCamera() {
    angle = null;
    lookahead = 0;
    lastUpdate = 0;
}
