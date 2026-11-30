import {
    updateTurretDirection, updateDriveInput, triggerDash, updateFireToggle,
} from './networking';
import { intialToggle } from './index';

// INPUT CONFIG (classic tank controls):
// Mouse pointer aims the turret
// W/S (or Up/Down) drive forward/reverse, A/D (or Left/Right) rotate the hull
// Shift or Space dashes

const FORWARD_KEYS = ['KeyW', 'ArrowUp'];
const REVERSE_KEYS = ['KeyS', 'ArrowDown'];
const LEFT_KEYS = ['KeyA', 'ArrowLeft'];
const RIGHT_KEYS = ['KeyD', 'ArrowRight'];
const DASH_KEYS = ['ShiftLeft', 'ShiftRight', 'Space'];
const DRIVE_KEYS = [...FORWARD_KEYS, ...REVERSE_KEYS, ...LEFT_KEYS, ...RIGHT_KEYS];

const heldKeys = new Set();
let lastThrottle = 0;
let lastTurn = 0;

function isHeld(keys) {
    return keys.some(key => heldKeys.has(key));
}

// Only send driving input to the server when it actually changes
function sendDriveInput(force = false) {
    const throttle = (isHeld(FORWARD_KEYS) ? 1 : 0) - (isHeld(REVERSE_KEYS) ? 1 : 0);
    const turn = (isHeld(RIGHT_KEYS) ? 1 : 0) - (isHeld(LEFT_KEYS) ? 1 : 0);
    if (force || throttle !== lastThrottle || turn !== lastTurn) {
        lastThrottle = throttle;
        lastTurn = turn;
        updateDriveInput(throttle, turn);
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

// handles input for each client
function handleMouseInput(x, y) {
    const dir = Math.atan2(x - window.innerWidth / 2, window.innerHeight / 2 - y);
    updateTurretDirection(dir);
}

function onKeyDown(event) {
    const { code } = event;
    if (DRIVE_KEYS.includes(code)) {
        event.preventDefault(); // keep arrow keys from scrolling the page
        heldKeys.add(code);
        sendDriveInput();
    } else if (DASH_KEYS.includes(code)) {
        event.preventDefault(); // keep Space from scrolling / pressing buttons
        if (!event.repeat) {
            triggerDash();
        }
    }
}

function onKeyUp(event) {
    if (heldKeys.delete(event.code)) {
        sendDriveInput();
    }
}

// Release everything if the window loses focus, so the tank doesn't drive off on its own
function onBlur() {
    heldKeys.clear();
    sendDriveInput();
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
    sendDriveInput(true);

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
