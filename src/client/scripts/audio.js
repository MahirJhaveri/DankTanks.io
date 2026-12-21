// Audio system for game sound effects using Web Audio API
//
// Signal flow:
//   world sounds (shots, explosions, engine) -> worldBus -> muffleFilter --\
//   feedback sounds (UI, pickups, hits on me) -> feedbackBus ---------------+-> masterGain -> limiter -> speakers
// The muffle filter briefly dulls the world when the player takes a hit.
// masterGain carries the user's volume / mute setting (persisted in localStorage).

const SOUNDS = {
    HEALTH_PICKUP: 'health_pickup',
    CROWN_PICKUP: 'crown_pickup',
    SHIELD_PICKUP: 'shield_pickup',
    SPEED_PICKUP: 'speed_pickup',
    KILL: 'kill',
    DEATH: 'death',
    BUTTON_CLICK: 'button_click',
    TYPING: 'typing',
    SWITCH_TOGGLE: 'switch_toggle',
    DASH: 'dash',
};

const SETTINGS_KEY = 'danktanks.audio';
const DEFAULT_SETTINGS = { volume: 0.8, muted: false };

// Max world sounds (shots, impacts, explosions) allowed to overlap; extras are dropped
const MAX_WORLD_VOICES = 24;

// Spatial audio: how loud / where a sound is, based on its offset from the player
const HEARING_RANGE = 1500; // px; beyond this world sounds are silent
const ROLLOFF_DISTANCE = 450; // px; distance at which volume has dropped to half
const PAN_WIDTH = 900; // px; horizontal offset that maps to full left/right pan
const MAX_PAN = 0.8;

let audioContext = null;
let masterGain = null;
let worldBus = null;
let feedbackBus = null;
let muffleFilter = null;
let noiseBuffer = null;
let settings = { ...DEFAULT_SETTINGS };
const worldVoiceEnds = []; // audioContext times at which active world voices finish
const settingsListeners = [];

function loadSettings() {
    try {
        const stored = JSON.parse(window.localStorage.getItem(SETTINGS_KEY));
        if (stored && typeof stored.volume === 'number' && typeof stored.muted === 'boolean') {
            return { volume: Math.min(1, Math.max(0, stored.volume)), muted: stored.muted };
        }
    } catch (e) {
        // Storage unavailable (private mode, blocked cookies): fall back to defaults
    }
    return { ...DEFAULT_SETTINGS };
}

function saveSettings() {
    try {
        window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch (e) {
        // Ignore: settings just won't persist
    }
}

function applyMasterVolume() {
    if (!masterGain) return;
    // Square the slider value so it feels perceptually even
    const target = settings.muted ? 0 : settings.volume * settings.volume;
    masterGain.gain.setTargetAtTime(target, audioContext.currentTime, 0.02);
}

function resumeContext() {
    if (audioContext && audioContext.state === 'suspended' && !document.hidden) {
        audioContext.resume();
    }
}

// Initialize audio context and the mixing graph
export function loadAudio() {
    try {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
    } catch (e) {
        console.warn('Web Audio API not supported:', e);
        return;
    }

    settings = loadSettings();

    // Gentle limiter so many simultaneous sounds don't clip
    const limiter = audioContext.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.15;
    limiter.connect(audioContext.destination);

    masterGain = audioContext.createGain();
    masterGain.gain.value = 0;
    masterGain.connect(limiter);

    muffleFilter = audioContext.createBiquadFilter();
    muffleFilter.type = 'lowpass';
    muffleFilter.frequency.value = 20000;
    muffleFilter.connect(masterGain);

    worldBus = audioContext.createGain();
    worldBus.connect(muffleFilter);

    feedbackBus = audioContext.createGain();
    feedbackBus.connect(masterGain);

    // One second of white noise, shared by every noise-based sound
    const length = audioContext.sampleRate;
    noiseBuffer = audioContext.createBuffer(1, length, audioContext.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
    }

    applyMasterVolume();

    // Browsers start audio suspended until a user gesture
    ['pointerdown', 'keydown', 'touchstart'].forEach((evt) => {
        window.addEventListener(evt, resumeContext, { passive: true });
    });

    // Silence everything (engine loop included) while the tab is in the background
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) {
            audioContext.suspend();
        } else {
            audioContext.resume();
        }
    });

    console.log('Audio system initialized');
}

/* ---------- Helpers shared with the game sound modules ---------- */

export function getAudioContext() {
    return audioContext;
}

export function getWorldBus() {
    return worldBus;
}

export function getFeedbackBus() {
    return feedbackBus;
}

/*
 * Create a white-noise source (caller connects it and calls start/stop).
 * One-shot sounds should start it at randomNoiseOffset() so consecutive
 * sounds don't share the same noise pattern.
 */
export function createNoiseSource(loop = false) {
    const source = audioContext.createBufferSource();
    source.buffer = noiseBuffer;
    source.loop = loop;
    return source;
}

export function randomNoiseOffset() {
    return Math.random() * 0.5;
}

/*
 * Reserve a slot for a world sound lasting `duration` seconds.
 * Returns false when too many world sounds are already playing.
 */
export function reserveWorldVoice(duration) {
    if (!audioContext) return false;
    const now = audioContext.currentTime;
    while (worldVoiceEnds.length && worldVoiceEnds[0] <= now) {
        worldVoiceEnds.shift();
    }
    if (worldVoiceEnds.length >= MAX_WORLD_VOICES) {
        return false;
    }
    worldVoiceEnds.push(now + duration);
    worldVoiceEnds.sort((a, b) => a - b);
    return true;
}

/*
 * Volume multiplier and stereo pan for a sound at offset (dx, dy) from the player.
 * Returns null when the sound is out of hearing range.
 */
export function spatialParams(dx, dy) {
    const distance = Math.sqrt(dx * dx + dy * dy);
    if (distance > HEARING_RANGE) {
        return null;
    }
    const rolloff = 1 / (1 + ((distance / ROLLOFF_DISTANCE) ** 2));
    const edgeFade = 1 - ((distance / HEARING_RANGE) ** 4); // reach exactly 0 at the edge
    const pan = Math.max(-1, Math.min(1, dx / PAN_WIDTH)) * MAX_PAN;
    return { gain: rolloff * edgeFade, pan, distance };
}

/*
 * Create an output node chain (gain -> optional panner -> destination bus).
 * Sound generators connect into the returned gain node.
 */
export function createOutput(destination, pan = 0) {
    const gain = audioContext.createGain();
    if (pan !== 0 && audioContext.createStereoPanner) {
        const panner = audioContext.createStereoPanner();
        panner.pan.value = pan;
        gain.connect(panner);
        panner.connect(destination);
    } else {
        gain.connect(destination);
    }
    return gain;
}

/* Briefly dull the world sounds (used when the player is hit) */
export function muffleWorld(duration = 0.35) {
    if (!muffleFilter) return;
    const now = audioContext.currentTime;
    const freq = muffleFilter.frequency;
    freq.cancelScheduledValues(now);
    freq.setValueAtTime(freq.value, now);
    freq.exponentialRampToValueAtTime(700, now + 0.02);
    freq.exponentialRampToValueAtTime(20000, now + duration);
}

/* ---------- Volume settings (used by the audio controls UI) ---------- */

export function getAudioSettings() {
    return { ...settings };
}

export function setVolume(volume) {
    settings.volume = Math.min(1, Math.max(0, volume));
    if (settings.volume > 0) {
        settings.muted = false;
    }
    applyMasterVolume();
    saveSettings();
    settingsListeners.forEach(fn => fn(getAudioSettings()));
}

export function setMuted(muted) {
    settings.muted = muted;
    applyMasterVolume();
    saveSettings();
    resumeContext();
    settingsListeners.forEach(fn => fn(getAudioSettings()));
}

export function toggleMute() {
    setMuted(!settings.muted);
}

export function onAudioSettingsChange(fn) {
    settingsListeners.push(fn);
}

// Procedurally generate health pickup sound effect
function playHealthPickupSound(volume = 0.3) {
    if (!audioContext) return;

    const now = audioContext.currentTime;

    // Create oscillators for a pleasant "healing chime"
    const osc1 = audioContext.createOscillator();
    const osc2 = audioContext.createOscillator();
    const gainNode = audioContext.createGain();

    // Connect audio graph
    osc1.connect(gainNode);
    osc2.connect(gainNode);
    gainNode.connect(feedbackBus);

    // Configure oscillators (major chord for positive feel)
    osc1.type = 'sine';
    osc2.type = 'sine';

    // Play a rising arpeggio: E -> G# -> B (E major chord)
    // First note (E5 - 659.25 Hz)
    osc1.frequency.setValueAtTime(659.25, now);
    osc2.frequency.setValueAtTime(659.25, now);

    // Second note (G#5 - 830.61 Hz) at 80ms
    osc1.frequency.setValueAtTime(830.61, now + 0.08);
    osc2.frequency.setValueAtTime(830.61, now + 0.08);

    // Third note (B5 - 987.77 Hz) at 160ms
    osc1.frequency.setValueAtTime(987.77, now + 0.16);
    osc2.frequency.setValueAtTime(987.77, now + 0.16);

    // Envelope for smooth attack and decay
    gainNode.gain.setValueAtTime(0, now);
    gainNode.gain.linearRampToValueAtTime(volume, now + 0.02); // Quick attack
    gainNode.gain.setValueAtTime(volume, now + 0.16);
    gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.4); // Gentle decay

    // Start and stop
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.4);
    osc2.stop(now + 0.4);
}

// Procedurally generate crown pickup sound effect
function playCrownPickupSound(volume = 0.4) {
    if (!audioContext) return;

    const now = audioContext.currentTime;

    // Create oscillators for a powerful "power-up" sound
    const osc1 = audioContext.createOscillator();
    const osc2 = audioContext.createOscillator();
    const osc3 = audioContext.createOscillator();
    const gainNode = audioContext.createGain();

    // Connect audio graph
    osc1.connect(gainNode);
    osc2.connect(gainNode);
    osc3.connect(gainNode);
    gainNode.connect(feedbackBus);

    // Power chord (G + D) with square waves for punch
    osc1.type = 'square';
    osc2.type = 'square';
    osc1.frequency.setValueAtTime(196, now); // G3
    osc2.frequency.setValueAtTime(293.66, now); // D4

    // Transition to bright sine wave arpeggio
    osc1.frequency.setValueAtTime(523.25, now + 0.15); // C5
    osc2.frequency.setValueAtTime(659.25, now + 0.25); // E5
    osc3.frequency.setValueAtTime(783.99, now + 0.35); // G5

    osc1.type = 'sine';
    osc2.type = 'sine';
    osc3.type = 'sine';

    // Envelope for punchy attack and smooth decay
    gainNode.gain.setValueAtTime(0, now);
    gainNode.gain.linearRampToValueAtTime(volume, now + 0.01); // Instant attack
    gainNode.gain.setValueAtTime(volume, now + 0.3);
    gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.45); // Smooth decay

    // Start and stop
    osc1.start(now);
    osc2.start(now);
    osc3.start(now + 0.15); // osc3 only for arpeggio
    osc1.stop(now + 0.45);
    osc2.stop(now + 0.45);
    osc3.stop(now + 0.45);
}

// Procedurally generate shield pickup sound effect
function playShieldPickupSound(volume = 0.3) {
    if (!audioContext) return;

    const now = audioContext.currentTime;

    // Create oscillators for a "protective" sound
    const osc1 = audioContext.createOscillator();
    const osc2 = audioContext.createOscillator();
    const gainNode = audioContext.createGain();

    // Connect audio graph
    osc1.connect(gainNode);
    osc2.connect(gainNode);
    gainNode.connect(feedbackBus);

    // Configure oscillators
    osc1.type = 'sine';
    osc2.type = 'triangle';

    // Ascending "protective" sweep: 200Hz → 600Hz
    osc1.frequency.setValueAtTime(200, now);
    osc1.frequency.exponentialRampToValueAtTime(600, now + 0.4);

    osc2.frequency.setValueAtTime(400, now);
    osc2.frequency.exponentialRampToValueAtTime(800, now + 0.4);

    // Smooth envelope
    gainNode.gain.setValueAtTime(0, now);
    gainNode.gain.linearRampToValueAtTime(volume, now + 0.05);
    gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.5);

    // Start and stop
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.5);
    osc2.stop(now + 0.5);
}

// Procedurally generate speed pickup sound effect
function playSpeedPickupSound(volume = 0.35) {
    if (!audioContext) return;

    const now = audioContext.currentTime;

    // Create oscillators for a "fast whoosh" sound
    const osc1 = audioContext.createOscillator();
    const osc2 = audioContext.createOscillator();
    const gainNode = audioContext.createGain();

    // Connect audio graph
    osc1.connect(gainNode);
    osc2.connect(gainNode);
    gainNode.connect(feedbackBus);

    // Configure oscillators with sawtooth for energetic feel
    osc1.type = 'sawtooth';
    osc2.type = 'triangle';

    // Fast ascending sweep: 300Hz → 1200Hz (rapid, energetic)
    osc1.frequency.setValueAtTime(300, now);
    osc1.frequency.exponentialRampToValueAtTime(1200, now + 0.2);

    osc2.frequency.setValueAtTime(450, now);
    osc2.frequency.exponentialRampToValueAtTime(1600, now + 0.2);

    // Quick, punchy envelope
    gainNode.gain.setValueAtTime(0, now);
    gainNode.gain.linearRampToValueAtTime(volume, now + 0.02); // Very fast attack
    gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.25); // Quick decay

    // Start and stop
    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.25);
    osc2.stop(now + 0.25);
}

// Procedurally generate kill confirmation sound effect
function playKillSound(volume = 0.4) {
    if (!audioContext) return;

    const now = audioContext.currentTime;

    // Create oscillators for an aggressive "elimination" sound
    const osc1 = audioContext.createOscillator();
    const osc2 = audioContext.createOscillator();
    const osc3 = audioContext.createOscillator();
    const gainNode = audioContext.createGain();

    // Connect audio graph
    osc1.connect(gainNode);
    osc2.connect(gainNode);
    osc3.connect(gainNode);
    gainNode.connect(feedbackBus);

    // Aggressive descending sweep (like an "elimination" sound)
    // Start high, drop low for impact
    osc1.type = 'sawtooth';
    osc2.type = 'square';
    osc3.type = 'triangle';

    // High impact start (800Hz) → deep punch (100Hz)
    osc1.frequency.setValueAtTime(800, now);
    osc1.frequency.exponentialRampToValueAtTime(100, now + 0.3);

    osc2.frequency.setValueAtTime(400, now);
    osc2.frequency.exponentialRampToValueAtTime(50, now + 0.3);

    // Add harmonic for richness
    osc3.frequency.setValueAtTime(1200, now);
    osc3.frequency.exponentialRampToValueAtTime(150, now + 0.3);

    // Punchy envelope with sharp attack and moderate decay
    gainNode.gain.setValueAtTime(0, now);
    gainNode.gain.linearRampToValueAtTime(volume, now + 0.01); // Immediate impact
    gainNode.gain.setValueAtTime(volume, now + 0.1);
    gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.4); // Smooth fadeout

    // Start and stop
    osc1.start(now);
    osc2.start(now);
    osc3.start(now);
    osc1.stop(now + 0.4);
    osc2.stop(now + 0.4);
    osc3.stop(now + 0.4);
}

// Procedurally generate death sound effect (when player dies)
function playDeathSound(volume = 0.5) {
    if (!audioContext) return;

    const now = audioContext.currentTime;

    // Create oscillators for a dramatic "game over" sound
    const osc1 = audioContext.createOscillator();
    const osc2 = audioContext.createOscillator();
    const osc3 = audioContext.createOscillator();
    const osc4 = audioContext.createOscillator();
    const gainNode = audioContext.createGain();

    // Connect audio graph
    osc1.connect(gainNode);
    osc2.connect(gainNode);
    osc3.connect(gainNode);
    osc4.connect(gainNode);
    gainNode.connect(feedbackBus);

    // Use different wave types for a rich, dramatic sound
    osc1.type = 'sawtooth';
    osc2.type = 'square';
    osc3.type = 'triangle';
    osc4.type = 'sine';

    // Dramatic descending progression: high tension → deep defeat
    // Start with dissonant high frequencies, drop to rumbling lows

    // Main descending tone (440Hz → 55Hz) - A4 to A1
    osc1.frequency.setValueAtTime(440, now);
    osc1.frequency.exponentialRampToValueAtTime(55, now + 0.6);

    // Dissonant harmony (330Hz → 41Hz) - slightly off-key for tension
    osc2.frequency.setValueAtTime(330, now);
    osc2.frequency.exponentialRampToValueAtTime(41, now + 0.6);

    // Lower rumble (220Hz → 27Hz)
    osc3.frequency.setValueAtTime(220, now);
    osc3.frequency.exponentialRampToValueAtTime(27, now + 0.6);

    // Sub-bass impact for weight (110Hz → 20Hz)
    osc4.frequency.setValueAtTime(110, now);
    osc4.frequency.exponentialRampToValueAtTime(20, now + 0.6);

    // Dramatic envelope: sharp attack, sustained peak, long decay
    gainNode.gain.setValueAtTime(0, now);
    gainNode.gain.linearRampToValueAtTime(volume, now + 0.05); // Quick dramatic attack
    gainNode.gain.setValueAtTime(volume, now + 0.2); // Hold at peak
    gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.8); // Long dramatic fadeout

    // Start and stop
    osc1.start(now);
    osc2.start(now);
    osc3.start(now);
    osc4.start(now);
    osc1.stop(now + 0.8);
    osc2.stop(now + 0.8);
    osc3.stop(now + 0.8);
    osc4.stop(now + 0.8);
}

// Procedurally generate mechanical button click sound
function playButtonClickSound(volume = 0.15) {
    if (!audioContext) return;

    const now = audioContext.currentTime;

    // Create noise buffer for mechanical "click"
    const bufferSize = audioContext.sampleRate * 0.05; // 50ms
    const buffer = audioContext.createBuffer(1, bufferSize, audioContext.sampleRate);
    const data = buffer.getChannelData(0);

    // Generate filtered noise for click
    for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.1));
    }

    const noiseSource = audioContext.createBufferSource();
    noiseSource.buffer = buffer;

    // Add tone for mechanical resonance
    const osc = audioContext.createOscillator();
    const gainNode = audioContext.createGain();

    osc.type = 'square';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(80, now + 0.05);

    noiseSource.connect(gainNode);
    osc.connect(gainNode);
    gainNode.connect(feedbackBus);

    // Sharp envelope for mechanical click
    gainNode.gain.setValueAtTime(0, now);
    gainNode.gain.linearRampToValueAtTime(volume, now + 0.005);
    gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.05);

    noiseSource.start(now);
    osc.start(now);
    noiseSource.stop(now + 0.05);
    osc.stop(now + 0.05);
}

// Procedurally generate keyboard typing sound
function playTypingSound(volume = 0.1) {
    if (!audioContext) return;

    const now = audioContext.currentTime;

    // Very short click for keystroke
    const bufferSize = audioContext.sampleRate * 0.02; // 20ms
    const buffer = audioContext.createBuffer(1, bufferSize, audioContext.sampleRate);
    const data = buffer.getChannelData(0);

    // Generate short click noise
    for (let i = 0; i < bufferSize; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.15));
    }

    const noiseSource = audioContext.createBufferSource();
    noiseSource.buffer = buffer;

    const gainNode = audioContext.createGain();
    noiseSource.connect(gainNode);
    gainNode.connect(feedbackBus);

    // Very quick envelope
    gainNode.gain.setValueAtTime(0, now);
    gainNode.gain.linearRampToValueAtTime(volume, now + 0.002);
    gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.02);

    noiseSource.start(now);
    noiseSource.stop(now + 0.02);
}

// Procedurally generate mechanical switch toggle sound
function playSwitchToggleSound(volume = 0.2) {
    if (!audioContext) return;

    const now = audioContext.currentTime;

    // Two-stage mechanical switch sound (down + up)
    const osc1 = audioContext.createOscillator();
    const osc2 = audioContext.createOscillator();
    const gainNode = audioContext.createGain();

    osc1.type = 'square';
    osc2.type = 'triangle';

    // First click (down)
    osc1.frequency.setValueAtTime(200, now);
    osc1.frequency.exponentialRampToValueAtTime(100, now + 0.04);

    // Second click (up) - slightly higher pitch
    osc2.frequency.setValueAtTime(250, now + 0.06);
    osc2.frequency.exponentialRampToValueAtTime(120, now + 0.1);

    osc1.connect(gainNode);
    osc2.connect(gainNode);
    gainNode.connect(feedbackBus);

    // Two-stage envelope
    gainNode.gain.setValueAtTime(0, now);
    gainNode.gain.linearRampToValueAtTime(volume, now + 0.01);
    gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.04);
    gainNode.gain.linearRampToValueAtTime(volume * 0.7, now + 0.07);
    gainNode.gain.exponentialRampToValueAtTime(0.01, now + 0.12);

    osc1.start(now);
    osc1.stop(now + 0.04);
    osc2.start(now + 0.06);
    osc2.stop(now + 0.12);
}

// Procedurally generate dash "whoosh": sweeping band-passed noise + low engine rev
function playDashSound(volume = 0.3) {
    if (!audioContext) return;

    const now = audioContext.currentTime;
    const duration = 0.35;

    const noise = createNoiseSource();
    const filter = audioContext.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.2;
    filter.frequency.setValueAtTime(400, now);
    filter.frequency.exponentialRampToValueAtTime(2500, now + 0.12);
    filter.frequency.exponentialRampToValueAtTime(600, now + duration);

    const noiseGain = audioContext.createGain();
    noiseGain.gain.setValueAtTime(0, now);
    noiseGain.gain.linearRampToValueAtTime(volume, now + 0.03);
    noiseGain.gain.exponentialRampToValueAtTime(0.01, now + duration);

    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(feedbackBus); // respects master volume / mute

    const osc = audioContext.createOscillator();
    const oscGain = audioContext.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(70, now);
    osc.frequency.exponentialRampToValueAtTime(160, now + 0.15);
    oscGain.gain.setValueAtTime(volume * 0.4, now);
    oscGain.gain.exponentialRampToValueAtTime(0.01, now + 0.25);
    osc.connect(oscGain);
    oscGain.connect(feedbackBus);

    noise.start(now, randomNoiseOffset());
    noise.stop(now + duration);
    osc.start(now);
    osc.stop(now + 0.25);
}

// Play a sound effect
export function playSound(soundKey, volume = 0.3) {
    if (!audioContext) {
        return;
    }

    // Resume audio context if suspended (browser autoplay policy)
    resumeContext();

    switch (soundKey) {
        case SOUNDS.HEALTH_PICKUP:
            playHealthPickupSound(volume);
            break;
        case SOUNDS.CROWN_PICKUP:
            playCrownPickupSound(volume);
            break;
        case SOUNDS.SHIELD_PICKUP:
            playShieldPickupSound(volume);
            break;
        case SOUNDS.SPEED_PICKUP:
            playSpeedPickupSound(volume);
            break;
        case SOUNDS.KILL:
            playKillSound(volume);
            break;
        case SOUNDS.DEATH:
            playDeathSound(volume);
            break;
        case SOUNDS.BUTTON_CLICK:
            playButtonClickSound(volume);
            break;
        case SOUNDS.TYPING:
            playTypingSound(volume);
            break;
        case SOUNDS.SWITCH_TOGGLE:
            playSwitchToggleSound(volume);
            break;
        case SOUNDS.DASH:
            playDashSound(volume);
            break;
        default:
            console.warn(`Unknown sound: ${soundKey}`);
    }
}

export { SOUNDS };
