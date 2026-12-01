// Animated tank treads.
//
// The treads are baked into each tank sprite, so we animate them by scrolling
// the tread texture inside rectangular "windows" that cover only tread pixels.
// Each window's height is a whole multiple of the tread pattern period, so the
// scroll wraps seamlessly. Frames are pre-rendered lazily (once per tank style)
// at a small resolution, so per-tank render cost stays a single drawImage.

import { getTank } from './assets';

const Constants = require('../../shared/constants');

const {
    TANK, PLAYER_RADIUS, TREAD_ANIM_FRAMES, TREAD_ANIM_CYCLES_PER_PIXEL,
} = Constants;

// Frames are rendered at 2x the on-screen size for crisp downscaling
const FRAME_SIZE = PLAYER_RADIUS * 2 * 2;

// Ignore per-frame jumps larger than this (respawn / teleport / knockback)
const MAX_STEP_DISTANCE = 60;

/**
 * Tread geometry in source-image pixels.
 * period: vertical repeat distance of the tread pattern
 * windows: [x, y, w, h] for the left-side treads (mirrored for the right side)
 */
const TREAD_GEOMETRY = {
    // Realistic tanks: 4 tyre pods, lugs repeat every ~76px
    realistic: { period: 76, windows: [[14, 30, 46, 228], [14, 425, 46, 228]] },
    usa: { period: 119, windows: [[22, 47, 66, 357], [22, 630, 66, 357]] },
    // Cartoon tanks: continuous tracks with stripes every 38px
    cartoon: { period: 38, windows: [[36, 60, 66, 456]] },
};

function getGeometry(tankStyle) {
    switch (tankStyle) {
        case TANK.USA:
            return TREAD_GEOMETRY.usa;
        case TANK.PUMPKIN:
        case TANK.PIZZA:
        case TANK.COW:
            return TREAD_GEOMETRY.cartoon;
        default:
            return TREAD_GEOMETRY.realistic;
    }
}

const frameCache = new Map(); // tankStyle -> [canvas, ...]

function buildFrames(tankStyle) {
    const img = getTank(tankStyle);
    if (!img || !img.complete || !img.naturalWidth) {
        return null;
    }
    const W = img.naturalWidth;
    const H = img.naturalHeight;
    const { period, windows: leftWindows } = getGeometry(tankStyle);
    const windows = [
        ...leftWindows,
        ...leftWindows.map(([x, y, w, h]) => [W - x - w, y, w, h]),
    ];

    const work = document.createElement('canvas');
    work.width = W;
    work.height = H;
    const wctx = work.getContext('2d');

    const frames = [];
    for (let k = 0; k < TREAD_ANIM_FRAMES; k++) {
        const shift = Math.round((k * period) / TREAD_ANIM_FRAMES);
        wctx.clearRect(0, 0, W, H);
        wctx.drawImage(img, 0, 0);

        windows.forEach(([x, y, w, h]) => {
            wctx.clearRect(x, y, w, h);
            // Content moves toward the front (up) as the tank drives forward
            wctx.drawImage(img, x, y + shift, w, h - shift, x, y, w, h - shift);
            if (shift > 0) {
                wctx.drawImage(img, x, y, w, shift, x, y + h - shift, w, shift);
            }
        });

        const frame = document.createElement('canvas');
        frame.width = FRAME_SIZE;
        frame.height = FRAME_SIZE;
        const fctx = frame.getContext('2d');
        fctx.imageSmoothingEnabled = true;
        fctx.imageSmoothingQuality = 'high';
        fctx.drawImage(work, 0, 0, FRAME_SIZE, FRAME_SIZE);
        frames.push(frame);
    }
    return frames;
}

function getFrames(tankStyle) {
    if (!frameCache.has(tankStyle)) {
        const frames = buildFrames(tankStyle);
        if (!frames) {
            return null;
        }
        frameCache.set(tankStyle, frames);
    }
    return frameCache.get(tankStyle);
}

// playerId -> { x, y, phase } where phase in [0, 1) is the tread cycle position
const treadState = new Map();

/**
 * Advance the tread animation for a player based on how far it moved
 * along its heading since the last frame.
 */
function advancePhase(player) {
    const id = player.id || 'me';
    const state = treadState.get(id);
    if (!state) {
        treadState.set(id, { x: player.x, y: player.y, phase: 0 });
        return 0;
    }

    const dx = player.x - state.x;
    const dy = player.y - state.y;
    state.x = player.x;
    state.y = player.y;

    if (Math.abs(dx) > MAX_STEP_DISTANCE || Math.abs(dy) > MAX_STEP_DISTANCE) {
        return state.phase;
    }

    // Signed distance along the tank's forward vector (sin d, -cos d)
    const forward = dx * Math.sin(player.direction) - dy * Math.cos(player.direction);
    state.phase = (((state.phase + forward * TREAD_ANIM_CYCLES_PER_PIXEL) % 1) + 1) % 1;
    return state.phase;
}

/**
 * Returns the image to draw for this player's hull (animated treads),
 * falling back to the static sprite if frames are not available.
 */
export function getAnimatedTank(player) {
    const phase = advancePhase(player);
    const frames = getFrames(player.tankStyle);
    if (!frames) {
        return getTank(player.tankStyle);
    }
    const index = Math.floor(phase * frames.length) % frames.length;
    return frames[index];
}

// Remove tracking for players that are no longer present
export function cleanupTreadAnimation(currentPlayers) {
    const ids = new Set(currentPlayers.map(p => p.id || 'me'));
    for (const id of treadState.keys()) {
        if (!ids.has(id)) {
            treadState.delete(id);
        }
    }
}
