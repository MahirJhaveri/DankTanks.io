// Continuous / repeating sounds: the player's tank engine and the low-health heartbeat.

import {
    getAudioContext, getWorldBus, getFeedbackBus, createNoiseSource,
} from './audio';

const Constants = require('../../shared/constants');

const { AUDIO } = Constants;

const ENGINE_VOLUME = 0.14;
const SILENT = 0.0001;

let engine = null;
let nextBeatAt = 0;

/* ---------- Engine ---------- */

/*
 * Diesel rumble (two detuned sawtooths + sub through a resonant lowpass, amplitude-modulated
 * for a "chug") layered with tread clatter (band-passed noise gated by a square LFO).
 */
export function startEngine() {
    const ctx = getAudioContext();
    if (!ctx || engine) return;
    const t = ctx.currentTime;
    const nodes = [];
    const osc = (type, freq) => {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.value = freq;
        nodes.push(o);
        return o;
    };

    const out = ctx.createGain();
    out.gain.value = SILENT;
    out.connect(getWorldBus());

    // Diesel body
    const bodyFilter = ctx.createBiquadFilter();
    bodyFilter.type = 'lowpass';
    bodyFilter.frequency.value = 300;
    bodyFilter.Q.value = 4;
    const chug = ctx.createGain();
    chug.gain.value = 0.7;
    bodyFilter.connect(chug);
    chug.connect(out);

    const saw1 = osc('sawtooth', 40);
    const saw2 = osc('sawtooth', 40 * 1.007);
    const sub = osc('sine', 20);
    const subGain = ctx.createGain();
    subGain.gain.value = 0.8;
    saw1.connect(bodyFilter);
    saw2.connect(bodyFilter);
    sub.connect(subGain);
    subGain.connect(chug);

    // Chug: LFO wobbles the body's amplitude around 0.7 +/- 0.3
    const chugLfo = osc('sine', 11);
    const chugDepth = ctx.createGain();
    chugDepth.gain.value = 0.3;
    chugLfo.connect(chugDepth);
    chugDepth.connect(chug.gain);

    // Tread clatter: noise gated on/off by a square LFO
    const clatterNoise = createNoiseSource(true);
    nodes.push(clatterNoise);
    const clatterFilter = ctx.createBiquadFilter();
    clatterFilter.type = 'bandpass';
    clatterFilter.frequency.value = 1800;
    clatterFilter.Q.value = 1.5;
    const clatterGate = ctx.createGain();
    clatterGate.gain.value = 0.5;
    const clatterLfo = osc('square', 14);
    const clatterDepth = ctx.createGain();
    clatterDepth.gain.value = 0.5;
    clatterLfo.connect(clatterDepth);
    clatterDepth.connect(clatterGate.gain);
    const clatterLevel = ctx.createGain();
    clatterLevel.gain.value = 0.05;
    clatterNoise.connect(clatterFilter);
    clatterFilter.connect(clatterGate);
    clatterGate.connect(clatterLevel);
    clatterLevel.connect(out);

    nodes.forEach(n => n.start(t));
    out.gain.setTargetAtTime(ENGINE_VOLUME * 0.6, t, 0.15); // fade in

    engine = {
        out, saw1, saw2, sub, bodyFilter, chugLfo, clatterLfo, clatterLevel, nodes,
    };
}

/*
 * Drive the engine sound from movement.
 * speedRatio: current speed / base PLAYER_SPEED (1 = cruising, ~1.5 = speed boost, 0 = stalled)
 */
export function updateEngine(speedRatio) {
    const ctx = getAudioContext();
    if (!ctx || !engine) return;
    const t = ctx.currentTime;
    const s = Math.max(0, Math.min(1.8, speedRatio));
    const ramp = 0.12;

    const freq = 30 + 18 * s; // ~48Hz cruising, ~57Hz boosted
    engine.saw1.frequency.setTargetAtTime(freq, t, ramp);
    engine.saw2.frequency.setTargetAtTime(freq * 1.007, t, ramp);
    engine.sub.frequency.setTargetAtTime(freq / 2, t, ramp);
    engine.bodyFilter.frequency.setTargetAtTime(180 + 200 * s, t, ramp);
    engine.chugLfo.frequency.setTargetAtTime(6 + 6 * s, t, ramp);
    engine.clatterLfo.frequency.setTargetAtTime(6 + 10 * s, t, ramp);
    engine.clatterLevel.gain.setTargetAtTime(0.01 + 0.06 * Math.min(s, 1.5), t, ramp);
    engine.out.gain.setTargetAtTime(ENGINE_VOLUME * (0.45 + 0.4 * Math.min(s, 1.5)), t, 0.2);
}

export function stopEngine() {
    const ctx = getAudioContext();
    if (!ctx || !engine) return;
    const t = ctx.currentTime;
    const { out, nodes } = engine;
    out.gain.cancelScheduledValues(t);
    out.gain.setTargetAtTime(SILENT, t, 0.08);
    nodes.forEach(n => n.stop(t + 0.5));
    setTimeout(() => out.disconnect(), 600);
    engine = null;
}

/* ---------- Low-health heartbeat ---------- */

function thump(ctx, t, freq, volume) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * 0.6, t + 0.12);
    g.gain.setValueAtTime(SILENT, t);
    g.gain.linearRampToValueAtTime(volume, t + 0.012);
    g.gain.exponentialRampToValueAtTime(SILENT, t + 0.18);
    o.connect(g);
    g.connect(getFeedbackBus());
    o.start(t);
    o.stop(t + 0.2);
}

/*
 * Call every frame with the player's HP. Schedules "lub-dub" beats slightly ahead of time
 * while HP is low; beats speed up when HP is critical.
 */
export function updateHeartbeat(hp) {
    const ctx = getAudioContext();
    if (!ctx || ctx.state !== 'running') return;
    if (hp <= 0 || hp > AUDIO.LOW_HP_THRESHOLD) {
        nextBeatAt = 0;
        return;
    }
    const now = ctx.currentTime;
    if (nextBeatAt < now) {
        nextBeatAt = now + 0.05;
    }
    if (nextBeatAt - now > 0.1) {
        return; // next beat already scheduled
    }
    const critical = hp <= AUDIO.CRITICAL_HP_THRESHOLD;
    const volume = critical ? 0.55 : 0.42;
    thump(ctx, nextBeatAt, 68, volume);
    thump(ctx, nextBeatAt + 0.15, 56, volume * 0.7);
    nextBeatAt += critical ? 0.55 : 0.85;
}

export function resetHeartbeat() {
    nextBeatAt = 0;
}
