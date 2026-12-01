import {
    updateTurretDirection, updateDriveInput, triggerDash, updateFireToggle,
} from './networking';
import { intialToggle } from './index';
import { getCameraAngle, getTankScreenPosition } from './camera';

// INPUT CONFIG (classic tank controls, tank-view camera):
// Mouse pointer aims the turret (the camera rotates with the tank, so aim is
// re-sent every frame while the view turns under a still cursor)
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

// Last pointer position on screen (null until the mouse/touch moves)
let pointer = null;
let lastSentAim = null;
let aimFrame = null;
const AIM_RESEND_THRESHOLD = 0.004; // radians

function onMouseInput(e) {
    pointer = { x: e.clientX, y: e.clientY };
    sendAim();
}

// for touchscreen devices - not yet supported
function onTouchInput(e) {
    const touch = e.touches[0];
    pointer = { x: touch.clientX, y: touch.clientY };
    sendAim();
}

// Turret direction in world space: angle from the tank's on-screen position
// to the pointer, plus the camera rotation
function sendAim() {
    if (!pointer) return;
    const tank = getTankScreenPosition();
    const screenDir = Math.atan2(pointer.x - tank.x, tank.y - pointer.y);
    const dir = screenDir + getCameraAngle();
    if (lastSentAim === null || Math.abs(dir - lastSentAim) > AIM_RESEND_THRESHOLD) {
        lastSentAim = dir;
        updateTurretDirection(dir);
    }
}

// Keep the turret on the cursor while the camera turns with the tank
function aimLoop() {
    sendAim();
    aimFrame = window.requestAnimationFrame(aimLoop);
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
    lastSentAim = null;
    aimFrame = window.requestAnimationFrame(aimLoop);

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
    if (aimFrame !== null) {
        window.cancelAnimationFrame(aimFrame);
        aimFrame = null;
    }
}
