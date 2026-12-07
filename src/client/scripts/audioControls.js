// Mute button + volume slider (bottom-left corner, visible in menu and in game).
// Keyboard shortcut: M toggles mute (ignored while typing in a text field).

import {
    getAudioSettings, setVolume, toggleMute, onAudioSettingsChange, playSound, SOUNDS,
} from './audio';

const container = document.getElementById('audio-controls');
const muteButton = document.getElementById('mute-button');
const volumeSlider = document.getElementById('volume-slider');

function iconFor({ volume, muted }) {
    if (muted || volume === 0) return '\u{1F507}'; // muted speaker
    if (volume < 0.4) return '\u{1F509}'; // speaker, one wave
    return '\u{1F50A}'; // speaker, three waves
}

function render(settings) {
    const silent = settings.muted || settings.volume === 0;
    muteButton.textContent = iconFor(settings);
    muteButton.setAttribute('aria-label', silent ? 'Unmute' : 'Mute');
    muteButton.title = silent ? 'Unmute (M)' : 'Mute (M)';
    volumeSlider.value = Math.round((settings.muted ? 0 : settings.volume) * 100);
}

function onMuteClick() {
    const { volume, muted } = getAudioSettings();
    if (!muted && volume === 0) {
        setVolume(0.5); // unmuting from a zeroed slider: pick an audible level
    } else {
        toggleMute();
    }
    muteButton.blur(); // keep Space/Enter from re-triggering the button
}

function onKeyDown(event) {
    const target = event.target;
    const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')
        && target.type !== 'range';
    if (typing || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'm' || event.key === 'M') {
        onMuteClick();
    }
}

export function initAudioControls() {
    // Clicks on the controls must not reach the game (window listeners fire / aim the turret)
    ['mousedown', 'mouseup', 'click', 'touchstart', 'touchmove'].forEach((evt) => {
        container.addEventListener(evt, e => e.stopPropagation());
    });

    muteButton.addEventListener('click', onMuteClick);
    volumeSlider.addEventListener('input', () => {
        setVolume(volumeSlider.value / 100);
    });
    volumeSlider.addEventListener('change', () => {
        playSound(SOUNDS.BUTTON_CLICK, 0.2); // preview the new level
        volumeSlider.blur();
    });
    window.addEventListener('keydown', onKeyDown);

    onAudioSettingsChange(render);
    render(getAudioSettings());
    container.classList.remove('hidden');
}
