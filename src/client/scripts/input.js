import {
    updateTurretDirection, updateMoveInput, triggerDash, updateFireToggle,
} from './networking';
import { intialToggle } from './index';

// INPUT CONFIG ("point and shoot"):
// W/A/S/D (or arrows) move the tank in that direction on screen
// (W = up, W+D = up-right); release to coast to a stop
// Mouse pointer aims the turret, click fires
// Space or Shift dashes

const UP_KEYS = ['KeyW', 'ArrowUp'];
const DOWN_KEYS = ['KeyS', 'ArrowDown'];
const LEFT_KEYS = ['KeyA', 'ArrowLeft'];
const RIGHT_KEYS = ['KeyD', 'ArrowRight'];
const DASH_KEYS = ['Space', 'ShiftLeft', 'ShiftRight'];
const MOVE_KEYS = [...UP_KEYS, ...DOWN_KEYS, ...LEFT_KEYS, ...RIGHT_KEYS];

const heldKeys = new Set();
let lastMoveX = 0;
let lastMoveY = 0;

function isHeld(keys) {
    return keys.some(key => heldKeys.has(key));
}

// Only send movement to the server when it actually changes
function sendMoveInput(force = false) {
    const x = (isHeld(RIGHT_KEYS) ? 1 : 0) - (isHeld(LEFT_KEYS) ? 1 : 0);
    const y = (isHeld(DOWN_KEYS) ? 1 : 0) - (isHeld(UP_KEYS) ? 1 : 0);
    if (force || x !== lastMoveX || y !== lastMoveY) {
        lastMoveX = x;
        lastMoveY = y;
        updateMoveInput(x, y);
    }
}

function onMouseInput(e) {
    handleMouseInput(e.clientX, e.clientY);
}

// for touchscreen devices - not yet supported
function onTouchInput(e) {
    const touch = e.touches[0];
    handleMouseInput(touch.clientX, touch.clientY);
}

// Turret points from the tank (always at screen center) to the pointer
function handleMouseInput(x, y) {
    const dir = Math.atan2(x - window.innerWidth / 2, window.innerHeight / 2 - y);
    updateTurretDirection(dir);
}

function onKeyDown(event) {
    const { code } = event;
    if (MOVE_KEYS.includes(code)) {
        event.preventDefault(); // keep arrow keys from scrolling the page
        heldKeys.add(code);
        sendMoveInput();
    } else if (DASH_KEYS.includes(code)) {
        event.preventDefault(); // keep Space from scrolling / pressing buttons
        if (!event.repeat) {
            triggerDash();
        }
    }
}

function onKeyUp(event) {
    if (heldKeys.delete(event.code)) {
        sendMoveInput();
    }
}

// Release everything if the window loses focus, so the tank doesn't drive off on its own
function onBlur() {
    heldKeys.clear();
    sendMoveInput();
}

function startFiring() {
    if (intialToggle.checked) {
        updateFireToggle(true);
    }
}

function stopFiring() {
    if (intialToggle.checked) {
        updateFireToggle(false);
    }
}
// used to start sending data to server
export function startCapturingInput() {
    heldKeys.clear();
    sendMoveInput(true);

    window.addEventListener('mousemove', onMouseInput);
    window.addEventListener('click', onMouseInput);

    window.addEventListener('mousedown', startFiring);
    window.addEventListener('mouseup', stopFiring);

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    window.addEventListener('touchstart', onTouchInput);
    window.addEventListener('touchmove', onTouchInput);
}

// stops sending data to server
export function stopCapturingInput() {
    window.removeEventListener('mousemove', onMouseInput);
    window.removeEventListener('click', onMouseInput);

    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('blur', onBlur);

    window.removeEventListener('touchstart', onTouchInput);
    window.removeEventListener('touchmove', onTouchInput);

    window.removeEventListener('mousedown', startFiring);
    window.removeEventListener('mouseup', stopFiring);

    heldKeys.clear();
}
