// Procedural combat sound effects: cannon shots, hits, shield blocks, explosions, obstacle bumps.
//
// "World" sounds (anything that happens somewhere on the map) take an offset (dx, dy) from the
// player and are attenuated / panned by distance. "Feedback" sounds (things happening to the
// player) bypass spatialization and the hit muffle so they always read clearly.

import {
    getAudioContext, getWorldBus, getFeedbackBus, createOutput, createNoiseSource,
    randomNoiseOffset, reserveWorldVoice, spatialParams, muffleWorld,
} from './audio';

const SILENT = 0.0001; // exponential ramps can't reach 0

/* Attack/decay envelope on an AudioParam starting at time t */
function envelope(param, t, peak, attack, decay) {
    param.setValueAtTime(SILENT, t);
    param.linearRampToValueAtTime(peak, t + attack);
    param.exponentialRampToValueAtTime(SILENT, t + attack + decay);
}

/* Small random pitch variation so repeated sounds don't sound identical */
function randomPitch(amount) {
    return 1 + (Math.random() * 2 - 1) * amount;
}

/* Oscillator with a pitch sweep and envelope, connected to `destination` */
function sweepTone(ctx, destination, {
    type = 'sine', from, to, sweep, t, peak, attack = 0.003, decay,
}) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    if (to !== undefined) {
        osc.frequency.exponentialRampToValueAtTime(to, t + sweep);
    }
    envelope(gain.gain, t, peak, attack, decay);
    osc.connect(gain);
    gain.connect(destination);
    osc.start(t);
    osc.stop(t + attack + decay + 0.02);
}

/* Filtered noise burst with an envelope, connected to `destination` */
function noiseBurst(ctx, destination, {
    filterType = 'bandpass', frequency, q = 1, t, peak, attack = 0.002, decay,
}) {
    const noise = createNoiseSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    filter.type = filterType;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    envelope(gain.gain, t, peak, attack, decay);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(destination);
    noise.start(t, randomNoiseOffset());
    noise.stop(t + attack + decay + 0.02);
}

/*
 * Resolve where a world sound plays. Returns { out, distance } or null when inaudible / voice
 * budget is exhausted. `mine` sounds are centred and at full volume.
 */
function worldOutput(ctx, { dx = 0, dy = 0, mine = false }, volume, duration) {
    let gain = volume;
    let pan = 0;
    let distance = 0;
    if (!mine) {
        const spatial = spatialParams(dx, dy);
        if (!spatial) return null;
        gain *= spatial.gain;
        pan = spatial.pan;
        distance = spatial.distance;
    }
    if (gain < 0.005 || !reserveWorldVoice(duration)) {
        return null;
    }
    const out = createOutput(getWorldBus(), pan);
    out.gain.value = gain;

    // Far-away sounds lose their high end
    const airFilter = ctx.createBiquadFilter();
    airFilter.type = 'lowpass';
    airFilter.frequency.value = 12000 / (1 + distance / 250);
    airFilter.connect(out);
    return { out: airFilter, distance };
}

/*
 * Cannon shot: a noisy "crack" plus a low pitched-down "thump".
 * Rapid-fire (crown) shots are lighter and snappier.
 */
export function playShot({
    dx, dy, mine = false, rapid = false,
}) {
    const ctx = getAudioContext();
    if (!ctx) return;
    const volume = mine ? 0.34 : 0.32;
    const decay = rapid ? 0.11 : 0.18;
    const output = worldOutput(ctx, { dx, dy, mine }, volume, decay + 0.05);
    if (!output) return;

    const t = ctx.currentTime;
    const pitch = randomPitch(0.08);
    noiseBurst(ctx, output.out, {
        frequency: (rapid ? 2400 : 1500) * pitch, q: 0.8, t, peak: 0.9, decay: rapid ? 0.06 : 0.1,
    });
    sweepTone(ctx, output.out, {
        from: (rapid ? 190 : 150) * pitch,
        to: rapid ? 75 : 45,
        sweep: rapid ? 0.07 : 0.14,
        t,
        peak: rapid ? 0.6 : 1.0,
        decay,
    });
}

/* Hit marker: crisp "tink" when one of my bullets damages someone */
export function playHitMarker() {
    const ctx = getAudioContext();
    if (!ctx) return;
    const out = createOutput(getFeedbackBus());
    out.gain.value = 0.2;
    const t = ctx.currentTime;
    const pitch = randomPitch(0.03);
    sweepTone(ctx, out, {
        type: 'triangle', from: 1950 * pitch, t, peak: 1, attack: 0.001, decay: 0.09,
    });
    sweepTone(ctx, out, {
        type: 'sine', from: 2925 * pitch, t, peak: 0.6, attack: 0.001, decay: 0.06,
    });
    noiseBurst(ctx, out, {
        filterType: 'highpass', frequency: 5000, t, peak: 0.5, attack: 0.001, decay: 0.015,
    });
}

/*
 * Glassy "ping" of a shield absorbing a hit or bump.
 * mine=true plays it centred (my shield); otherwise it's spatial.
 */
export function playShieldBlock({
    dx, dy, mine = false, volume = 0.24,
}) {
    const ctx = getAudioContext();
    if (!ctx) return;
    let out;
    if (mine) {
        out = createOutput(getFeedbackBus());
        out.gain.value = volume;
    } else {
        const output = worldOutput(ctx, { dx, dy }, volume, 0.5);
        if (!output) return;
        out = output.out;
    }
    const t = ctx.currentTime;
    const pitch = randomPitch(0.02);
    sweepTone(ctx, out, {
        from: 1568 * pitch, to: 1500 * pitch, sweep: 0.4, t, peak: 0.8, attack: 0.002, decay: 0.45,
    });
    sweepTone(ctx, out, {
        from: 2349 * pitch, to: 2260 * pitch, sweep: 0.3, t, peak: 0.5, attack: 0.002, decay: 0.3,
    });
    sweepTone(ctx, out, {
        from: 3136 * pitch, t, peak: 0.3, attack: 0.001, decay: 0.12,
    });
}

/* Taking a bullet: heavy metal "clang" plus a brief muffle of the world */
export function playHitTaken() {
    const ctx = getAudioContext();
    if (!ctx) return;
    const out = createOutput(getFeedbackBus());
    out.gain.value = 0.3;
    const t = ctx.currentTime;
    const pitch = randomPitch(0.05);

    // Inharmonic partials through a resonant bandpass = struck armour plate
    const metal = ctx.createBiquadFilter();
    metal.type = 'bandpass';
    metal.frequency.value = 1100 * pitch;
    metal.Q.value = 1.5;
    metal.connect(out);
    [233, 367, 541, 797].forEach((freq, i) => {
        sweepTone(ctx, metal, {
            type: i === 0 ? 'square' : 'triangle',
            from: freq * pitch,
            to: freq * pitch * 0.97,
            sweep: 0.25,
            t,
            peak: 0.9 - i * 0.15,
            attack: 0.001,
            decay: 0.28 - i * 0.04,
        });
    });

    sweepTone(ctx, out, {
        from: 120, to: 40, sweep: 0.18, t, peak: 1.2, decay: 0.22,
    });
    noiseBurst(ctx, out, {
        filterType: 'lowpass', frequency: 2500, t, peak: 0.7, decay: 0.07,
    });

    muffleWorld(0.35);
}

/* Someone else getting hit (not by me): a short muffled thud at their position */
export function playImpact({ dx, dy }) {
    const ctx = getAudioContext();
    if (!ctx) return;
    const output = worldOutput(ctx, { dx, dy }, 0.22, 0.15);
    if (!output) return;
    const t = ctx.currentTime;
    noiseBurst(ctx, output.out, {
        filterType: 'lowpass', frequency: 1400, t, peak: 0.8, decay: 0.08,
    });
    sweepTone(ctx, output.out, {
        type: 'triangle', from: 300 * randomPitch(0.1), to: 90, sweep: 0.1, t, peak: 0.7, decay: 0.12,
    });
}

/* Tank explosion: deep rumbling boom, darker and quieter with distance */
export function playExplosion({ dx, dy }) {
    const ctx = getAudioContext();
    if (!ctx) return;
    const output = worldOutput(ctx, { dx, dy }, 0.6, 1.3);
    if (!output) return;
    const t = ctx.currentTime;

    // Noise body with a closing lowpass sweep
    const noise = createNoiseSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    filter.type = 'lowpass';
    filter.Q.value = 0.7;
    filter.frequency.setValueAtTime(3200 / (1 + output.distance / 600), t);
    filter.frequency.exponentialRampToValueAtTime(120, t + 1.0);
    envelope(gain.gain, t, 1, 0.006, 1.1);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(output.out);
    noise.start(t, randomNoiseOffset());
    noise.stop(t + 1.2);

    // Sub-bass punch
    sweepTone(ctx, output.out, {
        from: 95 * randomPitch(0.08), to: 28, sweep: 0.7, t, peak: 1.2, attack: 0.004, decay: 0.85,
    });
}

/* My tank slamming into an obstacle: metallic crunch + rattle */
export function playBump({ blocked = false }) {
    const ctx = getAudioContext();
    if (!ctx) return;
    const out = createOutput(getFeedbackBus());
    out.gain.value = 0.36;
    const t = ctx.currentTime;

    noiseBurst(ctx, out, {
        frequency: 520, q: 1.2, t, peak: 1, decay: 0.16,
    });

    const body = ctx.createBiquadFilter();
    body.type = 'lowpass';
    body.frequency.value = 500;
    body.connect(out);
    sweepTone(ctx, body, {
        type: 'square', from: 95, to: 45, sweep: 0.12, t, peak: 0.6, decay: 0.15,
    });

    // Loose-parts rattle after the impact
    [0.03, 0.065, 0.1].forEach((offset) => {
        noiseBurst(ctx, out, {
            filterType: 'highpass',
            frequency: 2500,
            t: t + offset + Math.random() * 0.015,
            peak: 0.25,
            attack: 0.001,
            decay: 0.02,
        });
    });

    if (blocked) {
        playShieldBlock({ mine: true, volume: 0.16 });
    }
}
