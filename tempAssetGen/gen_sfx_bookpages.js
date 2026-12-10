const fs = require('fs');
const path = require('path');
const ENGINE = '/Users/aribornstein/Library/Application Support/LS Collab/default/ls-extensions/plugins/ls-clad/skills/build-sfx/tools';
const audio = require(ENGINE);
const SR = audio.SAMPLE_RATE;
const PROJECT_ASSETS_SFX = '/Users/aribornstein/Documents/LS Collab/Between two Pages 2/Assets/BookPages/Audio';
fs.mkdirSync(PROJECT_ASSETS_SFX, { recursive: true });

function toStereo(b) {
    if (b && b.left) return b;
    return { left: Float32Array.from(b), right: Float32Array.from(b) };
}
function blank(sec) { const n = Math.floor(sec * SR); return { left: new Float32Array(n), right: new Float32Array(n) }; }
function addSt(out, src, offset, g) {
    src = toStereo(src);
    for (let i = 0; i < src.left.length && i + offset < out.left.length; i++) {
        out.left[i + offset] += src.left[i] * g; out.right[i + offset] += src.right[i] * g;
    }
}
function trim(b, sec) { const n = Math.floor(sec * SR); return { left: b.left.slice(0, n), right: b.right.slice(0, n) }; }
function fadeOutSt(b, sec) {
    const n = Math.min(b.left.length, Math.floor(sec * SR));
    for (let i = 0; i < n; i++) { const g = i / n; const j = b.left.length - 1 - i; b.left[j] *= g; b.right[j] *= g; }
}
function fadeInSt(b, sec) {
    const n = Math.min(b.left.length, Math.floor(sec * SR));
    for (let i = 0; i < n; i++) { const g = i / n; b.left[i] *= g; b.right[i] *= g; }
}
function peakDb(b) { let p = 0; for (const ch of [b.left, b.right]) for (let i = 0; i < ch.length; i++) p = Math.max(p, Math.abs(ch[i])); return 20 * Math.log10(p || 1e-9); }
function scale(b, g) { for (const ch of [b.left, b.right]) for (let i = 0; i < ch.length; i++) ch[i] *= g; }
function finish(b, name, targetPeakDb) {
    b = toStereo(b);
    // normalize to target peak (quiet ambient levels kept below full scale)
    const cur = peakDb(b);
    scale(b, Math.pow(10, (targetPeakDb - cur) / 20));
    const file = path.join(PROJECT_ASSETS_SFX, name + '.wav');
    audio.WavBuilder.write(b, file);
    console.log(JSON.stringify({ name, path: file, duration_s: +(b.left.length / SR).toFixed(3), peak_db: +peakDb(b).toFixed(2) }));
}

// ---------- FireCrackleLoop: seamless 6 s ----------
function fireCrackle() {
    const LOOP = 6, XF = 1.0, TOTAL = LOOP + XF;
    // low whoosh body: pink noise, low-passed, slowly breathing
    let body = audio.granular.grainCloud({
        source: 'pink', duration: TOTAL, grainSizeMs: 120, density: 40, ampJitter: 0.4, panSpread: 0.3,
        filter: { type: 'lp', freq: 500, Q: 0.6 },
    });
    body = toStereo(body);
    audio.humanize.ampWobble(body.left, 0.25, 0.3);
    audio.humanize.ampWobble(body.right, 0.31, 0.3);
    // crackle: sparse sharp grains
    const crackle = toStereo(audio.granular.grainCloud({
        source: 'white', duration: TOTAL, grainSizeMs: 3, density: 28, ampJitter: 0.9, pitchSpread: 8, panSpread: 0.6,
        filter: { type: 'hp', freq: 1800, Q: 0.7 },
    }));
    // occasional pops: small wood-ish snaps
    const pops = blank(TOTAL);
    let t = 0.15;
    while (t < TOTAL - 0.1) {
        const pop = audio.transient_designer.designImpact({
            attack: { kind: 'click', durationMs: 3 + Math.random() * 4, lpHz: 6000, hpHz: 900, gain: 0.6 },
            body: { kind: 'noise', decay: 0.03 + Math.random() * 0.04, hpHz: 1200, lpHz: 5000, gain: 0.3 },
        });
        const pan = (Math.random() * 2 - 1) * 0.5;
        const st = toStereo(pop);
        const g = 0.25 + Math.random() * 0.5;
        for (let i = 0; i < st.left.length; i++) { st.left[i] *= (1 - pan) * 0.7; st.right[i] *= (1 + pan) * 0.7; }
        addSt(pops, st, Math.floor(t * SR), g);
        t += 0.12 + Math.random() * 0.6;
    }
    const mix = blank(TOTAL);
    addSt(mix, body, 0, 0.55);
    addSt(mix, crackle, 0, 0.35);
    addSt(mix, pops, 0, 0.6);
    let out = audio.mix_bus.applyFx(mix, { hpf: 60, lpf: 9000, reverb: { duration: 0.8, roomSize: 0.3, hfDamping: 0.6, wet: 0.15 } });
    out = toStereo(out);
    // seamless loop: crossfade tail [LOOP, LOOP+XF) into head [0, XF)
    const L = Math.floor(LOOP * SR), X = Math.floor(XF * SR);
    const res = { left: new Float32Array(L), right: new Float32Array(L) };
    for (const k of ['left', 'right']) {
        for (let i = 0; i < L; i++) res[k][i] = out[k][i];
        for (let i = 0; i < X; i++) {
            const a = i / X; // equal-power crossfade
            res[k][i] = out[k][i] * Math.sin(a * Math.PI / 2) + out[k][L + i] * Math.cos(a * Math.PI / 2);
        }
    }
    return res;
}

// ---------- IceShimmer: ~1.5 s ----------
function iceShimmer() {
    const D = 1.5;
    const sp = toStereo(audio.sfx_presets.sparkle({ duration: 1.1 }));
    const air = toStereo(audio.granular.grainCloud({
        source: 'white', duration: D, grainSizeMs: 25, density: 160, ampJitter: 0.5, panSpread: 0.7,
        filter: { type: 'bp', freq: 6500, Q: 0.8 },
    }));
    // breathy envelope: swell in, long cold tail
    for (let i = 0; i < air.left.length; i++) {
        const tt = i / SR; const e = Math.min(1, tt / 0.15) * Math.exp(-2.2 * Math.max(0, tt - 0.15));
        air.left[i] *= e; air.right[i] *= e;
    }
    const pings = blank(D);
    [96, 101, 103, 108].forEach((m, idx) => {
        const b = audio.synth_voices.bell(m, 0.6, 70 + Math.random() * 30, 240);
        addSt(pings, b, Math.floor((0.04 + idx * 0.09 + Math.random() * 0.04) * SR), 0.18);
    });
    const mix = blank(D);
    addSt(mix, sp, 0, 0.7);
    addSt(mix, air, 0, 0.35);
    addSt(mix, pings, 0, 0.5);
    let out = toStereo(audio.mix_bus.applyFx(mix, { hpf: 400, reverb: 'plate', width: 1.3 }));
    out = trim(out, D);
    fadeInSt(out, 0.003);
    fadeOutSt(out, 0.25);
    return out;
}

// ---------- DetectChime: < 0.6 s two-note ----------
function detectChime() {
    const D = 0.55;
    const root = 79 + Math.floor(Math.random() * 3); // G5..A5
    const a = audio.synth_voices.bell(root, 0.4, 100, 240);
    const b = audio.synth_voices.bell(root + 7, 0.45, 105, 240);
    const mix = blank(D);
    addSt(mix, a, 0, 0.6);
    addSt(mix, b, Math.floor(0.085 * SR), 0.55);
    let out = toStereo(audio.mix_bus.applyFx(mix, { hpf: 250, lpf: 10000, reverb: { duration: 0.35, roomSize: 0.25, hfDamping: 0.5, wet: 0.18 } }));
    out = trim(out, D);
    fadeInSt(out, 0.002);
    fadeOutSt(out, 0.08);
    return out;
}

const which = process.argv[2] || 'all';
if (which === 'all' || which === 'FireCrackleLoop') finish(fireCrackle(), 'FireCrackleLoop', -9);
if (which === 'all' || which === 'IceShimmer') finish(iceShimmer(), 'IceShimmer', -3);
if (which === 'all' || which === 'DetectChime') finish(detectChime(), 'DetectChime', -3);
