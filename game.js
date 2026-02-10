/* 打殭屍：無限彈藥（純 Canvas）
 * 操作：
 * - WASD：移動
 * - 自動攻擊：武器會自己發射（可疊加、多把同時開火）
 * - F：切換瞄準模式（自動鎖定 / 依移動方向）
 * - P：暫停 / 繼續
 * - Enter：開始 / 重新開始
 */

// ---------- 基礎工具 ----------
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a, b) => a + Math.random() * (b - a);
const dist2 = (ax, ay, bx, by) => {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
};
const now = () => performance.now();

function pick(arr) {
  if (!arr || arr.length === 0) return null;
  return arr[Math.floor(Math.random() * arr.length)];
}

const fract = (x) => x - Math.floor(x);
function hash01(i, seed = 1) {
  return fract(Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453123);
}

function panAtWorld(x) {
  // -1..1 based on camera center
  const cam = state?.camera;
  if (!cam) return 0;
  const sx = x - cam.x + GAME.viewW / 2;
  return clamp((sx - GAME.viewW / 2) / (GAME.viewW / 2), -1, 1);
}

// ---------- 音效（WebAudio 合成，無需外部檔案） ----------
let audioCtx = null;
let audioGain = null; // master gain
let audioComp = null; // compressor/limiter
let audioDry = null;
let audioWet = null;
let audioDelay = null;
let audioFb = null;
let audioLp = null;
function audioEnsure() {
  if (audioCtx) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  audioCtx = new AC();
  // master chain: dry/wet -> master -> compressor -> destination
  audioDry = audioCtx.createGain();
  audioWet = audioCtx.createGain();
  audioGain = audioCtx.createGain();
  audioComp = audioCtx.createDynamicsCompressor();

  audioDelay = audioCtx.createDelay(0.35);
  audioDelay.delayTime.value = 0.065; // room-ish slap
  audioFb = audioCtx.createGain();
  audioFb.gain.value = 0.22;
  audioLp = audioCtx.createBiquadFilter();
  audioLp.type = "lowpass";
  audioLp.frequency.value = 2800;

  // wet chain
  audioWet.gain.value = 0.28;
  audioDelay.connect(audioLp);
  audioLp.connect(audioFb);
  audioFb.connect(audioDelay);
  audioLp.connect(audioGain);

  // dry
  audioDry.gain.value = 0.85;
  audioDry.connect(audioGain);

  // master + limiter
  audioGain.gain.value = 0.20; // louder
  audioComp.threshold.value = -18;
  audioComp.knee.value = 24;
  audioComp.ratio.value = 6;
  audioComp.attack.value = 0.003;
  audioComp.release.value = 0.12;
  audioGain.connect(audioComp);
  audioComp.connect(audioCtx.destination);
}
async function audioUnlock() {
  try {
    audioEnsure();
    if (!audioCtx) return;
    if (audioCtx.state === "suspended") await audioCtx.resume();
    // warm-up（避免部分瀏覽器第一次播放吞掉）
    playTone({ type: "sine", freq: 440, dur: 0.01, gain: 0.0002 });
  } catch {
    // ignore
  }
}
function panNode(pan = 0) {
  if (!audioCtx) return null;
  const P = audioCtx.createStereoPanner ? audioCtx.createStereoPanner() : null;
  if (!P) return null;
  P.pan.value = clamp(pan, -1, 1);
  return P;
}
function sfxOut(pan = 0) {
  if (!audioCtx || !audioGain || !audioDry || !audioWet || !audioDelay) return { dry: null, wet: null };
  const p = panNode(pan);
  const dry = audioCtx.createGain();
  const wet = audioCtx.createGain();
  dry.gain.value = 1;
  wet.gain.value = 1;
  if (p) {
    dry.connect(p);
    wet.connect(p);
    p.connect(audioDry);
    p.connect(audioWet);
  } else {
    dry.connect(audioDry);
    wet.connect(audioWet);
  }
  wet.connect(audioDelay);
  return { dry, wet };
}
function playTone({ type = "sine", freq = 440, dur = 0.06, gain = 0.25, detune = 0, slideTo = 0, pan = 0, wet = 0.45 }) {
  if (!audioCtx || !audioGain) return;
  const t0 = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), t0 + dur);
  if (detune) osc.detune.setValueAtTime(detune, t0);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0001, gain), t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(g);
  const out = sfxOut(pan);
  if (out.dry) g.connect(out.dry);
  if (out.wet) {
    const wg = audioCtx.createGain();
    wg.gain.value = clamp(wet, 0, 1);
    g.connect(wg);
    wg.connect(out.wet);
  }
  osc.start(t0);
  osc.stop(t0 + dur + 0.02);
}
function playNoise({ dur = 0.08, gain = 0.18, hp = 900, pan = 0, wet = 0.55 }) {
  if (!audioCtx || !audioGain) return;
  const t0 = audioCtx.currentTime;
  const buf = audioCtx.createBuffer(1, Math.floor(audioCtx.sampleRate * dur), audioCtx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
  const src = audioCtx.createBufferSource();
  src.buffer = buf;
  const filt = audioCtx.createBiquadFilter();
  filt.type = "highpass";
  filt.frequency.value = hp;
  const g = audioCtx.createGain();
  g.gain.setValueAtTime(gain, t0);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filt);
  filt.connect(g);
  const out = sfxOut(pan);
  if (out.dry) g.connect(out.dry);
  if (out.wet) {
    const wg = audioCtx.createGain();
    wg.gain.value = clamp(wet, 0, 1);
    g.connect(wg);
    wg.connect(out.wet);
  }
  src.start(t0);
  src.stop(t0 + dur + 0.02);
}

function fmtPower(x) {
  return `${x.toFixed(1)}×`;
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function chance(p) {
  return Math.random() < p;
}

// ---------- SVG 素材（本地生成，不需外部檔案） ----------
// 你也可以之後把這些輸出成 /assets/*.svg 檔；目前先用 data URI，最簡單好移植。
function svgDataUri(svg) {
  const s = svg
    .replaceAll("\n", "")
    .replaceAll("\t", "")
    .replaceAll(/>\s+</g, "><")
    .trim();
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(s)}`;
}

const ASSETS = {
  player: svgDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <defs>
      <linearGradient id="pskin" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color="#ffe0cf"/>
        <stop offset="1" stop-color="#c98c6b"/>
      </linearGradient>
      <linearGradient id="pcloth" x1="0" x2="1" y1="0" y2="1">
        <stop offset="0" stop-color="#334155"/>
        <stop offset="1" stop-color="#0b1222"/>
      </linearGradient>
      <linearGradient id="parmor" x1="0" x2="1">
        <stop offset="0" stop-color="#94a3b8"/>
        <stop offset="1" stop-color="#1f2937"/>
      </linearGradient>
      <linearGradient id="pmetal" x1="0" x2="1">
        <stop offset="0" stop-color="#f3f4f6"/>
        <stop offset="1" stop-color="#374151"/>
      </linearGradient>
    </defs>
    <ellipse cx="32" cy="56" rx="16" ry="6.5" fill="rgba(0,0,0,.30)"/>
    <!-- legs -->
    <path d="M24 52c1-9 2-15 4-19h8c2 4 3 10 4 19" fill="#0b1222" opacity=".95"/>
    <path d="M22.5 52h9v6H21c0-2 .4-4 1.5-6z" fill="#0f172a"/>
    <path d="M33 52h10.5c1.2 2 1.5 4 1.5 6H33v-6z" fill="#0f172a"/>
    <!-- torso -->
    <path d="M21 22c0-6 5-11 11-11h0c6 0 11 5 11 11v17c0 5-4 9-9 9H30c-5 0-9-4-9-9V22z"
      fill="url(#pcloth)" stroke="#0b0f17" stroke-width="3"/>
    <!-- tactical vest -->
    <path d="M24 24h16c3 0 5 2 5 5v10c0 3-2 6-6 6H25c-4 0-6-3-6-6V29c0-3 2-5 5-5z"
      fill="rgba(0,0,0,.22)" stroke="rgba(255,255,255,.10)" stroke-width="2"/>
    <path d="M26 28h4v6h-4zM34 28h4v6h-4z" fill="rgba(255,255,255,.10)"/>
    <path d="M32 24v26" stroke="rgba(255,255,255,.18)" stroke-width="2" stroke-linecap="round"/>
    <!-- head + helmet -->
    <circle cx="32" cy="15" r="7.2" fill="url(#pskin)" stroke="#0b0f17" stroke-width="2.6"/>
    <path d="M24 14c1-6 5-9 12-8 4 .6 6 3 7 6-3-1-6-1-9 0-4 1-6 2-10 5z" fill="#111827"/>
    <path d="M23.5 14c2-6 7-9 16-7 2 .5 3 1.3 4 2.3-3.5 0-7 1-10 2.5-4 2-7 4-10 2.2z"
      fill="rgba(148,163,184,.35)" stroke="rgba(148,163,184,.55)" stroke-width="1.6"/>
    <circle cx="29.4" cy="15.2" r="1.1" fill="#0b0f17"/>
    <circle cx="34.6" cy="15.2" r="1.1" fill="#0b0f17"/>
    <path d="M29 18.8c2.2 1.5 3.8 1.5 6 0" fill="none" stroke="#0b0f17" stroke-width="1.8" stroke-linecap="round" opacity=".8"/>
    <!-- arms -->
    <path d="M18 30c2-3 5-4 7-3l3 2-3 6-4-2c-2-1-3-1-3-3z" fill="url(#pskin)" stroke="#0b0f17" stroke-width="2"/>
    <path d="M46 30c-2-3-5-4-7-3l-3 2 3 6 4-2c2-1 3-1 3-3z" fill="url(#pskin)" stroke="#0b0f17" stroke-width="2"/>
    <!-- rifle -->
    <path d="M38 30h20c2.6 0 4.2 1.7 4.2 4s-1.6 4-4.2 4H38z" fill="rgba(0,0,0,.20)"/>
    <path d="M39 32h18c2 0 3 1 3 3s-1 3-3 3H39z" fill="url(#pmetal)" stroke="#0b0f17" stroke-width="2.6" stroke-linejoin="round"/>
    <rect x="43" y="28" width="6" height="6" rx="2" fill="#111827" opacity=".35"/>
    <path d="M44 40l5 7" stroke="#0b0f17" stroke-width="2.8" stroke-linecap="round"/>
    <path d="M56 33h6" stroke="#fbbf24" stroke-width="3" stroke-linecap="round" opacity=".85"/>
  </svg>`),
  player2: svgDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <defs>
      <linearGradient id="p2skin" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color="#ffe7d8"/>
        <stop offset="1" stop-color="#c98b69"/>
      </linearGradient>
      <linearGradient id="p2cloth" x1="0" x2="1" y1="0" y2="1">
        <stop offset="0" stop-color="#0f172a"/>
        <stop offset="1" stop-color="#111827"/>
      </linearGradient>
      <linearGradient id="p2armor" x1="0" x2="1">
        <stop offset="0" stop-color="#e5e7eb"/>
        <stop offset="1" stop-color="#334155"/>
      </linearGradient>
      <linearGradient id="p2neon" x1="0" x2="1">
        <stop offset="0" stop-color="#22d3ee"/>
        <stop offset="1" stop-color="#a78bfa"/>
      </linearGradient>
    </defs>
    <ellipse cx="32" cy="56" rx="16" ry="6.5" fill="rgba(0,0,0,.30)"/>
    <path d="M24 52c1-9 2-15 4-19h8c2 4 3 10 4 19" fill="#0b1222" opacity=".95"/>
    <path d="M21.8 52h9.8v6H20.5c0-2 .5-4 1.3-6z" fill="#0f172a"/>
    <path d="M33 52h11.2c.8 2 1.3 4 1.3 6H33v-6z" fill="#0f172a"/>

    <path d="M21 22c0-6 5-11 11-11h0c6 0 11 5 11 11v17c0 5-4 9-9 9H30c-5 0-9-4-9-9V22z"
      fill="url(#p2cloth)" stroke="#0b0f17" stroke-width="3"/>
    <!-- chest plate -->
    <path d="M23 25h18c3 0 6 2 6 6v10c0 4-3 7-7 7H24c-4 0-7-3-7-7V31c0-4 3-6 6-6z"
      fill="url(#p2armor)" stroke="#0b0f17" stroke-width="2.6"/>
    <path d="M25 28h14" stroke="rgba(0,0,0,.22)" stroke-width="2.6" stroke-linecap="round"/>
    <path d="M24 34h20" stroke="rgba(0,0,0,.18)" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M32 25v26" stroke="rgba(255,255,255,.16)" stroke-width="2" stroke-linecap="round"/>

    <circle cx="32" cy="15" r="7.2" fill="url(#p2skin)" stroke="#0b0f17" stroke-width="2.6"/>
    <!-- goggles -->
    <path d="M24.5 14.6h15" stroke="rgba(34,211,238,.65)" stroke-width="3.2" stroke-linecap="round"/>
    <path d="M26 14.6h5.8M32.2 14.6H38" stroke="rgba(167,139,250,.75)" stroke-width="2.2" stroke-linecap="round"/>
    <circle cx="29.4" cy="16" r="1.0" fill="#0b0f17" opacity=".8"/>
    <circle cx="34.6" cy="16" r="1.0" fill="#0b0f17" opacity=".8"/>
    <path d="M29 18.8c2.2 1.5 3.8 1.5 6 0" fill="none" stroke="#0b0f17" stroke-width="1.8" stroke-linecap="round" opacity=".8"/>

    <!-- heavy weapon -->
    <path d="M37 29h21c3 0 5 2 5 5s-2 5-5 5H37z" fill="rgba(0,0,0,.22)"/>
    <path d="M38 32h18c2 0 3 1 3 3s-1 3-3 3H38z" fill="#0f172a" stroke="#0b0f17" stroke-width="2.8" stroke-linejoin="round"/>
    <path d="M46 30h4v10h-4z" fill="url(#p2neon)" opacity=".9"/>
    <path d="M58 33h6" stroke="url(#p2neon)" stroke-width="3.2" stroke-linecap="round" opacity=".95"/>
  </svg>`),
  player3: svgDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <defs>
      <linearGradient id="p3skin" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color="#ffe7d8"/>
        <stop offset="1" stop-color="#c68b6f"/>
      </linearGradient>
      <linearGradient id="p3suit" x1="0" x2="1" y1="0" y2="1">
        <stop offset="0" stop-color="#0b1222"/>
        <stop offset="1" stop-color="#111827"/>
      </linearGradient>
      <linearGradient id="p3neon" x1="0" x2="1">
        <stop offset="0" stop-color="#22d3ee"/>
        <stop offset="1" stop-color="#a78bfa"/>
      </linearGradient>
    </defs>
    <ellipse cx="32" cy="56" rx="16" ry="6.5" fill="rgba(0,0,0,.30)"/>
    <path d="M24 52c1-9 2-15 4-19h8c2 4 3 10 4 19" fill="#0b1222" opacity=".95"/>
    <path d="M21.6 52h10v6H20.5c0-2 .5-4 1.1-6z" fill="#0f172a"/>
    <path d="M33 52h11.4c.6 2 1.1 4 1.1 6H33v-6z" fill="#0f172a"/>

    <path d="M21 22c0-6 5-11 11-11h0c6 0 11 5 11 11v17c0 5-4 9-9 9H30c-5 0-9-4-9-9V22z"
      fill="url(#p3suit)" stroke="#0b0f17" stroke-width="3"/>
    <path d="M23 26h18" stroke="url(#p3neon)" stroke-width="3.2" stroke-linecap="round" opacity=".95"/>
    <path d="M26 31h12" stroke="rgba(255,255,255,.16)" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M32 25v26" stroke="rgba(255,255,255,.14)" stroke-width="2" stroke-linecap="round"/>

    <circle cx="32" cy="15" r="7.2" fill="url(#p3skin)" stroke="#0b0f17" stroke-width="2.6"/>
    <!-- full visor -->
    <path d="M23.5 14.2c2-6 7-8 17-6.2 0 6-3 10.2-7.5 11.2-5 1.1-8.5.6-9.5-5z"
      fill="rgba(34,211,238,.16)" stroke="rgba(34,211,238,.70)" stroke-width="1.8"/>
    <path d="M26 14.8h12" stroke="rgba(167,139,250,.65)" stroke-width="2.4" stroke-linecap="round"/>
    <circle cx="29.4" cy="16" r="1.0" fill="#0b0f17" opacity=".7"/>
    <circle cx="34.6" cy="16" r="1.0" fill="#0b0f17" opacity=".7"/>

    <!-- energy weapon -->
    <path d="M38 32h19c2.6 0 4.2 1.7 4.2 4s-1.6 4-4.2 4H38z" fill="rgba(0,0,0,.22)"/>
    <path d="M39 34h17c2 0 3 1 3 3s-1 3-3 3H39z" fill="#0f172a" stroke="#0b0f17" stroke-width="2.8" stroke-linejoin="round"/>
    <path d="M46 32h3v10h-3z" fill="url(#p3neon)" opacity=".95"/>
    <path d="M56 36h7" stroke="url(#p3neon)" stroke-width="3.4" stroke-linecap="round" opacity=".95"/>
    <path d="M58 36h7" stroke="#ffffff" stroke-width="1.6" stroke-linecap="round" opacity=".55"/>
  </svg>`),
  zombie: svgDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <defs>
      <linearGradient id="zskin" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color="#9ae6b4"/>
        <stop offset="1" stop-color="#1f6f4a"/>
      </linearGradient>
      <linearGradient id="zcloth" x1="0" x2="1" y1="0" y2="1">
        <stop offset="0" stop-color="#6b7280"/>
        <stop offset="1" stop-color="#111827"/>
      </linearGradient>
    </defs>
    <ellipse cx="32" cy="56" rx="16" ry="6" fill="rgba(0,0,0,.30)"/>
    <!-- torn clothes -->
    <path d="M18 26c2-7 8-12 14-12h2c6 0 12 5 14 12v18c0 6-4 10-10 10H28c-6 0-10-4-10-10V26z"
      fill="url(#zcloth)" stroke="#0b0f17" stroke-width="2.8"/>
    <path d="M20 38c6 4 18 6 28 2" fill="none" stroke="rgba(255,255,255,.10)" stroke-width="2" stroke-linecap="round"/>
    <!-- head -->
    <path d="M22 18c0-7 5-12 10-12h0c7 0 12 5 12 12v2c0 4-3 7-7 7H29c-4 0-7-3-7-7v-2z"
      fill="url(#zskin)" stroke="#0b0f17" stroke-width="2.6"/>
    <circle cx="28" cy="18" r="2.2" fill="#e7eefc" opacity=".9"/>
    <circle cx="39" cy="18" r="2.2" fill="#e7eefc" opacity=".9"/>
    <circle cx="28" cy="18" r="1.1" fill="#0b0f17"/>
    <circle cx="39" cy="18" r="1.1" fill="#0b0f17"/>
    <path d="M26 23c4 2 8 2 12 0" fill="none" stroke="#0b0f17" stroke-width="2.4" stroke-linecap="round" opacity=".85"/>
    <!-- blood / scars -->
    <path d="M41 12c2 2 2 4 0 6" fill="none" stroke="#ef4444" stroke-width="2.2" stroke-linecap="round" opacity=".75"/>
    <path d="M24 12c-1 2-1 4 1 6" fill="none" stroke="#ef4444" stroke-width="2.2" stroke-linecap="round" opacity=".65"/>
  </svg>`),
  zombie2: svgDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <defs>
      <linearGradient id="z2skin" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color="#b9f6ca"/>
        <stop offset="1" stop-color="#1b7a4d"/>
      </linearGradient>
      <linearGradient id="z2cloth" x1="0" x2="1" y1="0" y2="1">
        <stop offset="0" stop-color="#9a3412"/>
        <stop offset="1" stop-color="#3b1d0f"/>
      </linearGradient>
    </defs>
    <ellipse cx="32" cy="56" rx="16" ry="6" fill="rgba(0,0,0,.30)"/>
    <path d="M18 26c2-7 8-12 14-12h2c6 0 12 5 14 12v18c0 6-4 10-10 10H28c-6 0-10-4-10-10V26z"
      fill="url(#z2cloth)" stroke="#0b0f17" stroke-width="2.8"/>
    <path d="M22 34c5 2 14 2 20-2" fill="none" stroke="rgba(255,255,255,.12)" stroke-width="2.2" stroke-linecap="round"/>
    <path d="M22 18c0-7 5-12 10-12h0c7 0 12 5 12 12v2c0 4-3 7-7 7H29c-4 0-7-3-7-7v-2z"
      fill="url(#z2skin)" stroke="#0b0f17" stroke-width="2.6"/>
    <circle cx="28" cy="18" r="2.2" fill="#e7eefc" opacity=".9"/>
    <circle cx="39" cy="18" r="2.2" fill="#e7eefc" opacity=".9"/>
    <circle cx="28" cy="18" r="1.1" fill="#0b0f17"/>
    <circle cx="39" cy="18" r="1.1" fill="#0b0f17"/>
    <path d="M25 23c4 3 10 1 14-1" fill="none" stroke="#0b0f17" stroke-width="2.4" stroke-linecap="round" opacity=".85"/>
    <path d="M42 12c2 2 2 4 0 6" fill="none" stroke="#ef4444" stroke-width="2.2" stroke-linecap="round" opacity=".75"/>
    <path d="M23 12c-1 2-1 4 1 6" fill="none" stroke="#ef4444" stroke-width="2.2" stroke-linecap="round" opacity=".65"/>
    <path d="M18 30l6 4" stroke="rgba(0,0,0,.25)" stroke-width="6" stroke-linecap="round"/>
  </svg>`),
  zombieFast: svgDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <defs>
      <linearGradient id="zfskin" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color="#b7f7c5"/>
        <stop offset="1" stop-color="#2a8a5c"/>
      </linearGradient>
      <linearGradient id="zfcloth" x1="0" x2="1" y1="0" y2="1">
        <stop offset="0" stop-color="#4b5563"/>
        <stop offset="1" stop-color="#0b1222"/>
      </linearGradient>
    </defs>
    <ellipse cx="32" cy="56" rx="16" ry="6" fill="rgba(0,0,0,.30)"/>
    <path d="M20 28c2-7 7-12 12-12h2c6 0 11 5 12 12v16c0 6-4 10-10 10H30c-6 0-10-4-10-10V28z"
      fill="url(#zfcloth)" stroke="#0b0f17" stroke-width="2.8"/>
    <path d="M24 34c10 5 18 2 24-1" fill="none" stroke="rgba(255,255,255,.10)" stroke-width="2" stroke-linecap="round"/>
    <path d="M24 18c0-7 5-12 10-12h0c7 0 12 5 12 12v2c0 4-3 7-7 7H31c-4 0-7-3-7-7v-2z"
      fill="url(#zfskin)" stroke="#0b0f17" stroke-width="2.6"/>
    <path d="M22 14l-8-2" stroke="rgba(231,238,252,.85)" stroke-width="3" stroke-linecap="round" opacity=".8"/>
    <path d="M42 14l8-2" stroke="rgba(231,238,252,.85)" stroke-width="3" stroke-linecap="round" opacity=".8"/>
    <circle cx="29" cy="18" r="2.1" fill="#e7eefc" opacity=".9"/>
    <circle cx="38" cy="18" r="2.1" fill="#e7eefc" opacity=".9"/>
    <circle cx="29" cy="18" r="1.0" fill="#0b0f17"/>
    <circle cx="38" cy="18" r="1.0" fill="#0b0f17"/>
    <path d="M27 23c4 1 8 1 12-1" fill="none" stroke="#0b0f17" stroke-width="2.4" stroke-linecap="round" opacity=".85"/>
  </svg>`),
  zombieFast2: svgDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <defs>
      <linearGradient id="zf2skin" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color="#c7ffd8"/>
        <stop offset="1" stop-color="#2a915e"/>
      </linearGradient>
      <linearGradient id="zf2hood" x1="0" x2="1" y1="0" y2="1">
        <stop offset="0" stop-color="#1f2937"/>
        <stop offset="1" stop-color="#0b1222"/>
      </linearGradient>
    </defs>
    <ellipse cx="32" cy="56" rx="16" ry="6" fill="rgba(0,0,0,.30)"/>
    <path d="M20 28c2-7 7-12 12-12h2c6 0 11 5 12 12v16c0 6-4 10-10 10H30c-6 0-10-4-10-10V28z"
      fill="url(#zf2hood)" stroke="#0b0f17" stroke-width="2.8"/>
    <path d="M18 20c4-10 11-12 14-12h0c10 0 16 7 16 16-3-5-7-8-16-8-6 0-10 2-14 4z"
      fill="rgba(0,0,0,.25)"/>
    <path d="M24 18c0-7 5-12 10-12h0c7 0 12 5 12 12v2c0 4-3 7-7 7H31c-4 0-7-3-7-7v-2z"
      fill="url(#zf2skin)" stroke="#0b0f17" stroke-width="2.6"/>
    <path d="M22 14l-8-2" stroke="rgba(231,238,252,.85)" stroke-width="3" stroke-linecap="round" opacity=".8"/>
    <path d="M42 14l8-2" stroke="rgba(231,238,252,.85)" stroke-width="3" stroke-linecap="round" opacity=".8"/>
    <circle cx="29" cy="18" r="2.1" fill="#e7eefc" opacity=".9"/>
    <circle cx="38" cy="18" r="2.1" fill="#e7eefc" opacity=".9"/>
    <circle cx="29" cy="18" r="1.0" fill="#0b0f17"/>
    <circle cx="38" cy="18" r="1.0" fill="#0b0f17"/>
    <path d="M27 23c4 1 8 1 12-1" fill="none" stroke="#0b0f17" stroke-width="2.4" stroke-linecap="round" opacity=".85"/>
    <path d="M36 10c2 1 2 2 1 4" fill="none" stroke="#ef4444" stroke-width="2" stroke-linecap="round" opacity=".7"/>
  </svg>`),
  zombieTank: svgDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <defs>
      <linearGradient id="ztskin" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color="#7ee3a3"/>
        <stop offset="1" stop-color="#1b5e3b"/>
      </linearGradient>
      <linearGradient id="ztarmor" x1="0" x2="1">
        <stop offset="0" stop-color="#4b5563"/>
        <stop offset="1" stop-color="#111827"/>
      </linearGradient>
    </defs>
    <ellipse cx="32" cy="56" rx="16" ry="6" fill="rgba(0,0,0,.32)"/>
    <path d="M16 26c2-8 9-14 16-14h2c7 0 14 6 16 14v18c0 7-5 12-12 12H28c-7 0-12-5-12-12V26z"
      fill="url(#ztarmor)" stroke="#0b0f17" stroke-width="2.8"/>
    <path d="M20 30h24c3 0 6 3 6 6v6c0 4-3 7-7 7H21c-4 0-7-3-7-7v-6c0-3 3-6 6-6z"
      fill="rgba(0,0,0,.22)" stroke="rgba(255,255,255,.08)" stroke-width="2"/>
    <path d="M22 18c0-7 5-12 10-12h0c7 0 12 5 12 12v2c0 4-3 7-7 7H29c-4 0-7-3-7-7v-2z"
      fill="url(#ztskin)" stroke="#0b0f17" stroke-width="2.6"/>
    <rect x="20" y="12" width="24" height="8" rx="4" fill="rgba(0,0,0,.25)"/>
    <circle cx="28" cy="18" r="2.2" fill="#e7eefc" opacity=".9"/>
    <circle cx="39" cy="18" r="2.2" fill="#e7eefc" opacity=".9"/>
    <circle cx="28" cy="18" r="1.1" fill="#0b0f17"/>
    <circle cx="39" cy="18" r="1.1" fill="#0b0f17"/>
    <path d="M26 23c6 2 10 2 14 0" fill="none" stroke="#0b0f17" stroke-width="2.8" stroke-linecap="round" opacity=".85"/>
  </svg>`),
  zombieTank2: svgDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <defs>
      <linearGradient id="zt2skin" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color="#7ee3a3"/>
        <stop offset="1" stop-color="#1b5e3b"/>
      </linearGradient>
      <linearGradient id="zt2armor" x1="0" x2="1">
        <stop offset="0" stop-color="#111827"/>
        <stop offset="1" stop-color="#334155"/>
      </linearGradient>
    </defs>
    <ellipse cx="32" cy="56" rx="16" ry="6" fill="rgba(0,0,0,.33)"/>
    <path d="M14 26c3-9 10-14 18-14h2c8 0 15 6 18 14v18c0 8-6 14-14 14H28c-8 0-14-6-14-14V26z"
      fill="url(#zt2armor)" stroke="#0b0f17" stroke-width="3"/>
    <path d="M18 34h28c3 0 6 3 6 6v6c0 4-3 7-7 7H19c-4 0-7-3-7-7v-6c0-3 3-6 6-6z"
      fill="rgba(0,0,0,.22)" stroke="rgba(255,255,255,.10)" stroke-width="2"/>
    <path d="M22 18c0-7 5-12 10-12h0c7 0 12 5 12 12v2c0 4-3 7-7 7H29c-4 0-7-3-7-7v-2z"
      fill="url(#zt2skin)" stroke="#0b0f17" stroke-width="2.6"/>
    <path d="M20 12l6 6M44 12l-6 6" stroke="#fbbf24" stroke-width="3.6" stroke-linecap="round" opacity=".9"/>
    <circle cx="28" cy="18" r="2.2" fill="#e7eefc" opacity=".9"/>
    <circle cx="39" cy="18" r="2.2" fill="#e7eefc" opacity=".9"/>
    <circle cx="28" cy="18" r="1.1" fill="#0b0f17"/>
    <circle cx="39" cy="18" r="1.1" fill="#0b0f17"/>
    <path d="M26 23c6 2 10 2 14 0" fill="none" stroke="#0b0f17" stroke-width="2.8" stroke-linecap="round" opacity=".85"/>
  </svg>`),
  zombieElite: svgDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <defs>
      <linearGradient id="zeskin" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color="#a7f3d0"/>
        <stop offset="1" stop-color="#14532d"/>
      </linearGradient>
      <linearGradient id="zecloak" x1="0" x2="1" y1="0" y2="1">
        <stop offset="0" stop-color="#0f172a"/>
        <stop offset="1" stop-color="#111827"/>
      </linearGradient>
      <linearGradient id="zeglow" x1="0" x2="1">
        <stop offset="0" stop-color="#22d3ee"/>
        <stop offset="1" stop-color="#a78bfa"/>
      </linearGradient>
    </defs>
    <ellipse cx="32" cy="56" rx="16" ry="6" fill="rgba(0,0,0,.32)"/>
    <path d="M16 26c2-8 9-14 16-14h2c7 0 14 6 16 14v18c0 7-5 12-12 12H28c-7 0-12-5-12-12V26z"
      fill="url(#zecloak)" stroke="#0b0f17" stroke-width="3"/>
    <path d="M22 18c0-7 5-12 10-12h0c7 0 12 5 12 12v2c0 4-3 7-7 7H29c-4 0-7-3-7-7v-2z"
      fill="url(#zeskin)" stroke="#0b0f17" stroke-width="2.6"/>
    <path d="M20 30h24" stroke="url(#zeglow)" stroke-width="3" stroke-linecap="round" opacity=".95"/>
    <circle cx="28" cy="18" r="2.3" fill="rgba(34,211,238,.85)"/>
    <circle cx="39" cy="18" r="2.3" fill="rgba(167,139,250,.85)"/>
    <circle cx="28" cy="18" r="1.0" fill="#0b0f17"/>
    <circle cx="39" cy="18" r="1.0" fill="#0b0f17"/>
    <path d="M26 23c6 3 10 3 14 0" fill="none" stroke="#0b0f17" stroke-width="2.8" stroke-linecap="round" opacity=".9"/>
    <path d="M26 34h12c2 0 4 2 4 4v6c0 3-2 5-5 5H27c-3 0-5-2-5-5v-6c0-2 2-4 4-4z"
      fill="rgba(34,211,238,.10)" stroke="rgba(34,211,238,.65)" stroke-width="2.0"/>
  </svg>`),
  boss: svgDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <defs>
      <linearGradient id="bskin" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color="#ff8a8a"/>
        <stop offset="1" stop-color="#7f1d1d"/>
      </linearGradient>
      <linearGradient id="barmor" x1="0" x2="1">
        <stop offset="0" stop-color="#111827"/>
        <stop offset="1" stop-color="#3f0b0b"/>
      </linearGradient>
    </defs>
    <ellipse cx="32" cy="56" rx="17" ry="7" fill="rgba(0,0,0,.34)"/>
    <path d="M14 28c2-10 11-18 18-18h2c8 0 17 8 18 18v16c0 9-7 16-16 16H30c-9 0-16-7-16-16V28z"
      fill="url(#barmor)" stroke="#0b0f17" stroke-width="3"/>
    <path d="M20 16c0-7 5-12 12-12h0c8 0 14 5 14 12v2c0 5-4 9-9 9H29c-5 0-9-4-9-9v-2z"
      fill="url(#bskin)" stroke="#0b0f17" stroke-width="2.8"/>
    <!-- horns -->
    <path d="M18 12l10 10" stroke="#fbbf24" stroke-width="4" stroke-linecap="round" opacity=".92"/>
    <path d="M46 12l-10 10" stroke="#fbbf24" stroke-width="4" stroke-linecap="round" opacity=".92"/>
    <!-- eyes -->
    <path d="M26 18h6" stroke="#0b0f17" stroke-width="3" stroke-linecap="round"/>
    <path d="M36 18h6" stroke="#0b0f17" stroke-width="3" stroke-linecap="round"/>
    <circle cx="29" cy="18" r="1.4" fill="#e7eefc"/>
    <circle cx="39" cy="18" r="1.4" fill="#e7eefc"/>
    <!-- mouth -->
    <path d="M24 24c6 4 10 4 16 0" fill="none" stroke="#0b0f17" stroke-width="3.4" stroke-linecap="round" opacity=".9"/>
    <!-- chest core -->
    <path d="M26 34h12c2 0 4 2 4 4v6c0 3-2 5-5 5H27c-3 0-5-2-5-5v-6c0-2 2-4 4-4z"
      fill="rgba(239,68,68,.20)" stroke="rgba(239,68,68,.70)" stroke-width="2.2"/>
  </svg>`),
  pet: svgDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <defs>
      <linearGradient id="p" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color="#60a5fa"/>
        <stop offset="1" stop-color="#1d4ed8"/>
      </linearGradient>
    </defs>
    <circle cx="32" cy="32" r="16" fill="url(#p)" stroke="#0b0f17" stroke-width="3"/>
    <path d="M18 22l-6-6 8-2 2 8z" fill="#93c5fd" opacity=".9"/>
    <path d="M46 22l6-6-8-2-2 8z" fill="#93c5fd" opacity=".9"/>
    <circle cx="26" cy="30" r="3.3" fill="#e7eefc"/>
    <circle cx="38" cy="30" r="3.3" fill="#e7eefc"/>
    <circle cx="26" cy="30" r="1.4" fill="#0b0f17"/>
    <circle cx="38" cy="30" r="1.4" fill="#0b0f17"/>
    <path d="M26 40c3 3 9 3 12 0" fill="none" stroke="#e7eefc" stroke-width="3" stroke-linecap="round"/>
  </svg>`),
  pickupHeal: svgDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="10" y="10" width="44" height="44" rx="12" fill="#0f172a" stroke="#e7eefc" stroke-width="3" opacity=".95"/>
    <path d="M30 18h4v10h10v4H34v14h-4V32H20v-4h10V18z" fill="#ef4444"/>
  </svg>`),
  pickupPower: svgDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="10" y="10" width="44" height="44" rx="12" fill="#0f172a" stroke="#e7eefc" stroke-width="3" opacity=".95"/>
    <path d="M34 12L18 38h12l-2 14 18-28H34l0-12z" fill="#f59e0b" stroke="#fbbf24" stroke-width="2" stroke-linejoin="round"/>
  </svg>`),
  pickupCrate: svgDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="12" y="14" width="40" height="36" rx="8" fill="#7c2d12" stroke="#0b0f17" stroke-width="3"/>
    <path d="M12 28h40M32 14v36" stroke="#f59e0b" stroke-width="3" opacity=".85"/>
    <path d="M22 40h20" stroke="#e7eefc" stroke-width="3" opacity=".8"/>
  </svg>`),
  pickupShield: svgDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="10" y="10" width="44" height="44" rx="12" fill="#0f172a" stroke="#e7eefc" stroke-width="3" opacity=".95"/>
    <path d="M32 14c10 6 16 6 16 6v14c0 12-8 18-16 22-8-4-16-10-16-22V20s6 0 16-6z"
      fill="#38bdf8" opacity=".9" stroke="#7dd3fc" stroke-width="2" stroke-linejoin="round"/>
  </svg>`),
  pickupPet: svgDataUri(`
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
    <rect x="10" y="10" width="44" height="44" rx="12" fill="#0f172a" stroke="#e7eefc" stroke-width="3" opacity=".95"/>
    <circle cx="32" cy="32" r="14" fill="#60a5fa" opacity=".95" stroke="#93c5fd" stroke-width="2"/>
    <path d="M32 18v28M18 32h28" stroke="#e7eefc" stroke-width="3" stroke-linecap="round" opacity=".9"/>
  </svg>`),
};

// 圖庫（外部檔案）：之後只要替換 assets/*.svg 就能改造型
const ASSET_FILES = {
  player: "./assets/player.svg",
  player2: "./assets/player2.svg",
  player3: "./assets/player3.svg",
  zombie: "./assets/zombie.svg",
  zombie2: "./assets/zombie2.svg",
  zombie3: "./assets/zombie3.svg",
  zombieFast: "./assets/zombieFast.svg",
  zombieFast2: "./assets/zombieFast2.svg",
  zombieFast3: "./assets/zombieFast3.svg",
  zombieTank: "./assets/zombieTank.svg",
  zombieTank2: "./assets/zombieTank2.svg",
  zombieTank3: "./assets/zombieTank3.svg",
  zombieElite: "./assets/zombieElite.svg",
  zombieElite2: "./assets/zombieElite2.svg",
  // 更多敵人外觀：壞人/魔獸/野獸/吸血鬼/惡魔
  bandit: "./assets/bandit.svg",
  bandit2: "./assets/bandit2.svg",
  bandit3: "./assets/bandit3.svg",
  cultist: "./assets/cultist.svg",
  cultist2: "./assets/cultist2.svg",
  vampire: "./assets/vampire.svg",
  vampire2: "./assets/vampire2.svg",
  demon: "./assets/demon.svg",
  demon2: "./assets/demon2.svg",
  beastWolf: "./assets/beastWolf.svg",
  beastBoar: "./assets/beastBoar.svg",
  ogre: "./assets/ogre.svg",
  boss: "./assets/boss.svg",
  pet: "./assets/pet.svg",
  pickupHeal: "./assets/pickupHeal.svg",
  pickupPower: "./assets/pickupPower.svg",
  pickupCrate: "./assets/pickupCrate.svg",
  pickupShield: "./assets/pickupShield.svg",
  pickupPet: "./assets/pickupPet.svg",
};

function spriteKey(base, anim, i) {
  return `${base}_${anim}_${i}`;
}

function spritePath(base, anim, i) {
  return `./assets/${base}_${anim}_${i}.svg`;
}

function spriteHas(base, anim, frames) {
  // 只要第一張存在就當作整套存在
  return !!images?.[spriteKey(base, anim, 0)];
}

function animFrameIndex(t, fps, frames, seed = 0) {
  const x = (t / 1000) * fps + seed * 10;
  const i = Math.floor(x) % frames;
  return (i + frames) % frames;
}

function animFramesAvailable(base, anim, maxFrames) {
  // 找到連續存在的幀數（至少 1）
  let n = 0;
  for (let i = 0; i < maxFrames; i++) {
    if (!images?.[spriteKey(base, anim, i)]) break;
    n += 1;
  }
  return Math.max(0, n);
}

function getSpriteImage(base, anim, idx) {
  return images?.[spriteKey(base, anim, idx)] ?? images?.[base];
}

function loadImages(assetMap) {
  const entries = Object.entries(assetMap);
  return Promise.all(
    entries.map(([k, src]) => {
      return new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve([k, img]);
        img.onerror = () => resolve([k, null]);
        img.src = src;
      });
    }),
  ).then((pairs) => Object.fromEntries(pairs));
}

// ---------- 遊戲設定 ----------
const GAME = {
  viewW: 1360,
  viewH: 760,
};

const WORLD = {
  w: 3400,
  h: 2200,
  padding: 80,
};

const COLORS = {
  grid: "rgba(255,255,255,.06)",
  vignette: "rgba(0,0,0,.45)",
  hpBg: "rgba(0,0,0,.55)",
  hpFill: "#22c55e",
  hpDanger: "#ef4444",
  dmg: "#f59e0b",
  text: "#e7eefc",
  muted: "rgba(231,238,252,.7)",
};

const PERF = {
  maxBullets: 1500,
  maxFx: 900,
  lowDetailBulletsAt: 520,
};

// 關閉相機震動：某些攻擊在混戰時會造成視覺晃動 + 額外計算，體感更卡
const ENABLE_CAMERA_SHAKE = false;

function fxLowDetail() {
  return state.bullets.length >= PERF.lowDetailBulletsAt || state.fx.length >= PERF.maxFx * 0.75;
}

const SPATIAL = {
  cell: 140, // 越大：建表更快、查詢更粗；越小：更準但 key 更多
};

function cellKey(cx, cy) {
  // world/cell 的數量很小，用 16-bit packing 可避免字串配置
  return ((cx & 0xffff) << 16) | (cy & 0xffff);
}

function buildZombieGrid() {
  const c = SPATIAL.cell;
  const grid = new Map();
  for (const z of state.zombies) {
    const cx = Math.floor(z.x / c);
    const cy = Math.floor(z.y / c);
    const k = cellKey(cx, cy);
    let arr = grid.get(k);
    if (!arr) {
      arr = [];
      grid.set(k, arr);
    }
    arr.push(z);
  }
  return grid;
}

function buildObstacleGrid(obstacles) {
  const c = SPATIAL.cell;
  const grid = new Map();
  for (const o of obstacles ?? []) {
    const minCx = Math.floor(o.x / c);
    const maxCx = Math.floor((o.x + o.w) / c);
    const minCy = Math.floor(o.y / c);
    const maxCy = Math.floor((o.y + o.h) / c);
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cy = minCy; cy <= maxCy; cy++) {
        const k = cellKey(cx, cy);
        let arr = grid.get(k);
        if (!arr) {
          arr = [];
          grid.set(k, arr);
        }
        arr.push(o);
      }
    }
  }
  return grid;
}

function iterNeighborCells(cx, cy) {
  // hot path：避免建立陣列
  return [
    cellKey(cx - 1, cy - 1),
    cellKey(cx, cy - 1),
    cellKey(cx + 1, cy - 1),
    cellKey(cx - 1, cy),
    cellKey(cx, cy),
    cellKey(cx + 1, cy),
    cellKey(cx - 1, cy + 1),
    cellKey(cx, cy + 1),
    cellKey(cx + 1, cy + 1),
  ];
}

function addShake(power) {
  // power: 0~1.2
  if (!ENABLE_CAMERA_SHAKE) return;
  const cam = state.camera;
  cam.shakeV = clamp((cam.shakeV ?? 0) + power, 0, 2.2);
}

// 武器疊加系統：每把武器 10 級，且自動發射（無需按鍵）
const MAX_WEAPON_LEVEL = 10;

const WEAPON_DEFS = {
  rifle: {
    id: "rifle",
    name: "突擊步槍",
    kind: "bullet",
    // 改成低頻「重型狙擊/步槍」：少子彈但更痛、更華麗
    baseCooldownMs: 420,
    baseDamage: 22,
    baseSpeed: 1100,
    baseKnock: 54,
    spreadRad: 0.02,
    pierce: (lv) => (lv >= 8 ? 2 : lv >= 5 ? 1 : 0),
    bullets: (lv) => 1,
  },
  scatter: {
    id: "scatter",
    name: "散彈",
    kind: "scatter",
    // 減彈幕：顆數少一點，但單顆更痛、範圍感更強
    baseCooldownMs: 1180,
    baseDamage: 13.0,
    baseSpeed: 920,
    baseKnock: 74,
    spreadRad: 0.30,
    pellets: (lv) => 3 + Math.floor((lv - 1) / 3), // Lv1=3, Lv10≈6
  },
  bomb: {
    id: "bomb",
    name: "近距離炸彈",
    kind: "bomb",
    baseCooldownMs: 1200,
    baseDamage: 12,
    baseSpeed: 520,
    baseKnock: 80,
    explodeRadius: (lv) => 130 + lv * 10,
    explodeDamage: (lv) => 22 + lv * 5.0,
    explodeKnock: (lv) => 220 + lv * 14,
    ttlMs: 850,
  },
  rail: {
    id: "rail",
    name: "遠距離穿甲",
    kind: "bullet",
    baseCooldownMs: 1050,
    baseDamage: 38,
    baseSpeed: 1700,
    baseKnock: 120,
    spreadRad: 0.0,
    pierce: (lv) => (lv >= 7 ? 2 : lv >= 4 ? 1 : 0),
    bullets: (lv) => 1,
  },
  spinlaser: {
    id: "spinlaser",
    name: "旋轉雷射",
    kind: "spinlaser",
    baseCooldownMs: 1700,
    dps: (lv) => 14 + lv * 5.5,
    length: (lv) => 240 + lv * 28,
    width: (lv) => 10 + lv * 0.6,
    durationMs: (lv) => 520 + lv * 50,
    beams: (lv) => (lv >= 9 ? 3 : lv >= 5 ? 2 : 1),
    rotSpeed: (lv) => 2.4 + lv * 0.08, // rad/s
  },
  nova: {
    id: "nova",
    name: "圓形擴散",
    kind: "nova",
    baseCooldownMs: 1900,
    damage: (lv) => 26 + lv * 8.0,
    maxRadius: (lv) => 220 + lv * 26,
    speed: (lv) => 520 + lv * 22, // px/s
    knock: (lv) => 200 + lv * 10,
  },
  needle: {
    id: "needle",
    name: "針刺連射",
    kind: "bullet",
    // 連射太容易堆出海量子彈：改成低頻重針（更亮、更長尾跡）
    baseCooldownMs: 240,
    baseDamage: 11.5,
    baseSpeed: 1380,
    baseKnock: 34,
    spreadRad: 0.05,
    bullets: (lv) => 1,
  },
  fan: {
    id: "fan",
    name: "扇形彈幕",
    kind: "fan",
    baseCooldownMs: 1500,
    baseDamage: 14.0,
    baseSpeed: 980,
    baseKnock: 44,
    arcRad: (lv) => 0.70 + lv * 0.02,
    count: (lv) => 3 + Math.floor((lv - 1) / 3), // 3..6
  },
  ringburst: {
    id: "ringburst",
    name: "環形齊射",
    kind: "ringburst",
    baseCooldownMs: 3300,
    baseDamage: 15.0,
    baseSpeed: 840,
    baseKnock: 64,
    count: (lv) => 10 + Math.floor(lv * 1.1), // 11..21
  },
  spiral: {
    id: "spiral",
    name: "螺旋彈流",
    kind: "spiral",
    baseCooldownMs: 320,
    baseDamage: 13.0,
    baseSpeed: 1040,
    baseKnock: 26,
    rotStep: (lv) => 0.32 + lv * 0.02,
  },
  shrapbomb: {
    id: "shrapbomb",
    name: "破片炸彈",
    kind: "bomb",
    baseCooldownMs: 1600,
    baseDamage: 11.0,
    baseSpeed: 500,
    baseKnock: 78,
    explodeRadius: (lv) => 150 + lv * 11,
    explodeDamage: (lv) => 20 + lv * 4.4,
    explodeKnock: (lv) => 220 + lv * 14,
    ttlMs: 920,
    // 破片數太多會變成子彈風暴：改少量破片 + 更強爆炸
    shrapnel: (lv) => 6 + Math.floor(lv / 2), // 6..11
  },
  slash: {
    id: "slash",
    name: "近戰斬擊波",
    kind: "slash",
    baseCooldownMs: 720,
    dps: (lv) => 18 + lv * 7.0,
    length: (lv) => 140 + lv * 14,
    width: (lv) => 18 + lv * 1.0,
    durationMs: (lv) => 120 + lv * 8,
    beams: (lv) => (lv >= 8 ? 2 : 1),
  },
};

const WEAPON_POOL = [
  "rifle",
  "needle",
  "scatter",
  "fan",
  "ringburst",
  "spiral",
  "bomb",
  "shrapbomb",
  "rail",
  "slash",
  "spinlaser",
  "nova",
];

const PICKUP_TYPES = {
  heal: { id: "heal", name: "補血", img: "pickupHeal" },
  crate: { id: "crate", name: "武器箱", img: "pickupCrate" },
  shield: { id: "shield", name: "護盾晶片", img: "pickupShield" },
  pet: { id: "pet", name: "寵物核心", img: "pickupPet" },
};

// ---------- 狀態 ----------
const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
canvas.width = GAME.viewW;
canvas.height = GAME.viewH;

const ui = {
  level: document.getElementById("uiLevel"),
  playerLevel: document.getElementById("uiPlayerLevel"),
  xp: document.getElementById("uiXp"),
  shield: document.getElementById("uiShield"),
  weapon: document.getElementById("uiWeapon"),
  pets: document.getElementById("uiPets"),
  power: document.getElementById("uiPower"),
  kills: document.getElementById("uiKills"),
  overlay: document.getElementById("overlay"),
  objective: document.getElementById("uiObjective"),
  btnStart: document.getElementById("btnStart"),
  btnPause: document.getElementById("btnPause"),
};

const input = {
  keys: new Set(),
};

function worldClampX(x) {
  return clamp(x, WORLD.padding, WORLD.w - WORLD.padding);
}
function worldClampY(y) {
  return clamp(y, WORLD.padding, WORLD.h - WORLD.padding);
}

function worldToScreen(x, y) {
  const cam = state.camera;
  const sx = cam.shakeX ?? 0;
  const sy = cam.shakeY ?? 0;
  return {
    x: x - (cam.x + sx) + GAME.viewW / 2,
    y: y - (cam.y + sy) + GAME.viewH / 2,
  };
}

function screenInView(x, y, pad = 120) {
  return x >= -pad && x <= GAME.viewW + pad && y >= -pad && y <= GAME.viewH + pad;
}

function circleAabbResolve(cx, cy, cr, rx, ry, rw, rh) {
  // 最短距離點
  const px = clamp(cx, rx, rx + rw);
  const py = clamp(cy, ry, ry + rh);
  const dx = cx - px;
  const dy = cy - py;
  const d2 = dx * dx + dy * dy;
  if (d2 <= 0.000001) {
    // 幾乎剛好在角落/邊上，給一個小推力避免 NaN
    return { hit: true, nx: 1, ny: 0, push: cr * 0.5 };
  }
  if (d2 > cr * cr) return { hit: false, nx: 0, ny: 0, push: 0 };
  const d = Math.sqrt(d2);
  const nx = dx / d;
  const ny = dy / d;
  return { hit: true, nx, ny, push: cr - d };
}

function generateObstacles(centerX, centerY) {
  // 生成一批障礙物（矩形牆/石塊），避免刷在玩家出生點附近
  const obs = [];
  // 角色變大後：牆不要太密，不然容易卡住，也會增加碰撞計算
  const count = 40;
  let guard = 0;
  while (obs.length < count && guard++ < 2000) {
    const w = rand(70, 180);
    const h = rand(50, 140);
    const x = rand(WORLD.padding, WORLD.w - WORLD.padding - w);
    const y = rand(WORLD.padding, WORLD.h - WORLD.padding - h);

    // 離出生點太近不放
    if (dist2(x + w / 2, y + h / 2, centerX, centerY) < 320 * 320) continue;

    // 避免障礙物太密集（簡單做法：與已有障礙物中心距離）
    let ok = true;
    for (const o of obs) {
      if (dist2(x + w / 2, y + h / 2, o.x + o.w / 2, o.y + o.h / 2) < 165 * 165) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    obs.push({ x, y, w, h });
  }
  return obs;
}

function resetRun() {
  const startX = WORLD.w / 2;
  const startY = WORLD.h / 2;
  state = {
    phase: "menu", // menu | running | paused | dead
    t0: now(),
    t: 0,
    dt: 0,
    nextId: 1,
    level: 1,
    levelKills: 0,
    totalKills: 0,
    playerLevel: 1,
    xp: 0,
    xpToNext: 20,
    // 玩家成長（總體攻防/移速）
    atkMul: 1.0,
    defMul: 0.0, // 0~0.65，減傷比例
    moveMul: 1.0,
    // 武器（疊加）
    weaponLevels: { rifle: 1 }, // id -> level (1..10)
    weaponStacks: { rifle: 1 }, // id -> stack count (no limit)
    weaponNextAt: { rifle: 0 }, // id -> nextFireTime
    weaponPhase: { rifle: 0 }, // id -> extra phase (e.g. spiral angle)
    aimMode: "auto", // auto | move
    boss: null, // 魔王（每 5 關）
    isBossLevel: false,
    // 角色
    player: {
      x: startX,
      y: startY,
      r: 32,
      maxHp: 100,
      hp: 100,
      invulnUntil: 0,
      speed: 260,
      facing: 0,
      lastMoveX: 1,
      lastMoveY: 0,
    },
    camera: { x: startX, y: startY, shakeX: 0, shakeY: 0, shakeV: 0 },
    banner: null, // { text, subText, bornAt, ttlMs }
    autoNextAt: 0, // legacy: 不再使用（保留欄位避免舊狀態殘留）
    shield: {
      max: 60,
      hp: 60,
      regenPerSec: 7,
      regenDelayMs: 900,
      lastDamageAt: -99999,
    },
    // 物件
    bullets: [],
    zombies: [],
    pickups: [],
    pets: [],
    corpses: [], // { x,y,r, base, bornAt, ttlMs, seed }
    lasers: [], // { bornAt, expiresAt, baseAngle, rotSpeed, width, length, dps, beams }
    novas: [], // { bornAt, x, y, r, maxR, speed, dmg, knock, hit: Set<id> }
    obstacles: generateObstacles(startX, startY),
    obGrid: null, // Map<cellKey, obstacles[]>
    fx: [],
    sfxNextAt: {},
    // 關卡
    levelGoal: 0,
    spawned: 0,
    spawnBudget: 0,
    nextSpawnAt: 0,
  };
  // 障礙物是靜態的：建一次格子索引，讓子彈打牆不再是 bullets*obstacles
  state.obGrid = buildObstacleGrid(state.obstacles);
}

function showBanner(text, subText = "", ttlMs = 1200) {
  state.banner = { text, subText, bornAt: state.t, ttlMs };
}

function spawnBoss() {
  const p = state.player;
  const level = state.level;
  // 從玩家附近但不要貼臉
  const ang = rand(0, Math.PI * 2);
  const d = rand(420, 520);
  const x = worldClampX(p.x + Math.cos(ang) * d);
  const y = worldClampY(p.y + Math.sin(ang) * d);

  const hp = 520 + 120 * level + 40 * Math.pow(level, 1.2);
  state.boss = {
    id: state.nextId++,
    type: "boss",
    imgKey: "boss",
    x,
    y,
    r: 84,
    hp,
    maxHp: hp,
    speed: 78 + level * 2.1,
    damage: 24 + level * 2.1,
    pushX: 0,
    pushY: 0,
    wobble: rand(0, Math.PI * 2),
    nextSummonAt: state.t + 1400,
  };
  showBanner("魔王出現！", `第 ${level} 關`, 1400);
}

let state;
resetRun();

let images = null;

function weaponLevel(id) {
  return state.weaponLevels[id] ?? 0;
}

function weaponStack(id) {
  return state.weaponStacks?.[id] ?? (weaponLevel(id) > 0 ? 1 : 0);
}

function weaponName(id) {
  return WEAPON_DEFS[id]?.name ?? id;
}

function weaponCount() {
  return Object.keys(state.weaponLevels).length;
}

function weaponTotalStacks() {
  let s = 0;
  for (const id of Object.keys(state.weaponLevels)) s += weaponStack(id);
  return s;
}

function primaryWeaponId() {
  // 顯示用：挑最高等級的武器作為主武器
  let best = "rifle";
  let bestScore = -1;
  for (const [id, lv] of Object.entries(state.weaponLevels)) {
    const st = weaponStack(id);
    const score = lv + Math.log2(1 + Math.max(0, st - 1)) * 0.75;
    if (score > bestScore) {
      bestScore = score;
      best = id;
    }
  }
  return best;
}

function setOverlayVisible(v) {
  ui.overlay.classList.toggle("hidden", !v);
}

function setObjective(text) {
  ui.objective.textContent = text;
}

function startLevel(level) {
  state.level = level;
  state.phase = "running";
  setOverlayVisible(false);
  state.levelKills = 0;
  state.autoNextAt = 0;
  state.isBossLevel = level % 5 === 0;
  state.boss = null;

  // 難度曲線：每關多一點點殭屍，血更高、速度更快
  const base = 10;
  const per = 5;
  state.levelGoal = Math.floor(base + per * Math.pow(level, 0.95));
  if (state.isBossLevel) state.levelGoal = Math.floor(state.levelGoal * 0.75);

  state.spawned = 0;
  state.spawnBudget = state.levelGoal;
  state.nextSpawnAt = state.t + 500;

  if (state.isBossLevel) {
    setObjective(`第 ${level} 關（魔王）：先清 ${state.levelGoal} 隻雜魚，再擊敗魔王（${state.aimMode === "auto" ? "自動鎖定" : "移動方向"}）。`);
    showBanner(`第 ${level} 關（魔王）`, `雜魚 ${state.levelGoal} + 魔王 1`, 1300);
    spawnBoss();
  } else {
    setObjective(`第 ${level} 關：擊殺 ${state.levelGoal} 隻殭屍過關（${state.aimMode === "auto" ? "自動鎖定" : "移動方向"}）。`);
    showBanner(`第 ${level} 關`, `目標：${state.levelGoal} 隻殭屍`, 1100);
  }
  syncHud();
}

function gameOver() {
  state.phase = "dead";
  setOverlayVisible(true);
  ui.overlay.querySelector(".title").textContent = "你倒下了";
  ui.overlay.querySelector(".note").innerHTML =
    `總擊殺 <b>${state.totalKills}</b>，到達第 <b>${state.level}</b> 關。<br/>按 <b>Enter</b> 或點按鈕重新開始。`;
  ui.btnStart.textContent = "重新開始";
}

function betweenLevels() {
  // 不進入凍結狀態：直接開始下一關，只顯示提示
  const next = state.level + 1;
  startLevel(next);
  showBanner(`下一關：第 ${next} 關`, "已進入下一關", 1100);
}

function isPaused() {
  return state.phase === "paused";
}

function setPaused(pause) {
  if (pause) {
    if (state.phase !== "running") return;
    state.phase = "paused";
    setOverlayVisible(true);
    ui.overlay.querySelector(".title").textContent = "已暫停";
    ui.overlay.querySelector(".note").innerHTML = "按 <b>P</b> 或點右上角按鈕繼續。";
    ui.btnStart.textContent = "繼續";
    if (ui.btnPause) ui.btnPause.textContent = "繼續";
  } else {
    if (state.phase !== "paused") return;
    state.phase = "running";
    setOverlayVisible(false);
    if (ui.btnPause) ui.btnPause.textContent = "暫停";
    // 避免解除暫停後 dt 爆大
    last = now();
  }
}

function syncHud() {
  ui.level.textContent = String(state.level);
  ui.kills.textContent = `${state.levelKills}/${state.levelGoal || 0}`;
  ui.power.textContent = fmtPower(state.atkMul);
  const pid = primaryWeaponId();
  const cnt = weaponCount();
  const extra = Math.max(0, cnt - 1);
  const total = WEAPON_POOL.length;
  const st = weaponStack(pid);
  const totalStacks = weaponTotalStacks();
  ui.weapon.textContent = `${weaponName(pid)} Lv.${weaponLevel(pid)}${st > 1 ? ` x${st}` : ""}${extra ? ` (+${extra})` : ""}｜${cnt}/${total} 種攻擊｜總堆疊 ${totalStacks}`;
  if (ui.shield) ui.shield.textContent = `${Math.ceil(state.shield.hp)}/${state.shield.max}`;
  if (ui.pets) {
    const PET_MAX = 5;
    const n = state.pets.length;
    if (!n) {
      ui.pets.textContent = `0/${PET_MAX}`;
    } else {
      const lvs = state.pets.map((p) => clamp(p.level ?? 1, 1, 10));
      const minLv = Math.min(...lvs);
      const maxLv = Math.max(...lvs);
      const avg = lvs.reduce((a, b) => a + b, 0) / lvs.length;
      ui.pets.textContent = `${n}/${PET_MAX}｜Lv ${minLv}-${maxLv}（均${avg.toFixed(1)}）`;
    }
  }
  if (ui.playerLevel) ui.playerLevel.textContent = String(state.playerLevel);
  if (ui.xp) ui.xp.textContent = `${Math.floor(state.xp)}/${state.xpToNext}`;
}

// ---------- 生成 ----------
function spawnZombie() {
  const p = state.player;
  // 從視窗外刷出（以相機為中心）
  const cam = state.camera;
  const side = Math.floor(Math.random() * 4);
  let x, y;
  const margin = 90;
  const left = cam.x - GAME.viewW / 2 - margin;
  const right = cam.x + GAME.viewW / 2 + margin;
  const top = cam.y - GAME.viewH / 2 - margin;
  const bottom = cam.y + GAME.viewH / 2 + margin;
  if (side === 0) {
    x = rand(left, right);
    y = top;
  } else if (side === 1) {
    x = right;
    y = rand(top, bottom);
  } else if (side === 2) {
    x = rand(left, right);
    y = bottom;
  } else {
    x = left;
    y = rand(top, bottom);
  }
  x = worldClampX(x);
  y = worldClampY(y);

  // 難度：血量/速度隨關卡增加
  const level = state.level;
  const baseHp = 40 + 12 * level + 6 * Math.pow(level, 1.15);
  const baseSpeed = 90 + 6 * level + 3 * Math.pow(level, 1.2);

  // 殭屍變體：一般/快/坦/菁英（外觀不同，強度不同）
  let type = "normal";
  if (level >= 5 && chance(0.10 + level * 0.004)) type = "fast";
  if (level >= 7 && chance(0.07 + level * 0.003)) type = "tank";
  if (level >= 10 && chance(0.04 + level * 0.002)) type = "elite";

  let r = 32;
  let hp = baseHp;
  let speed = baseSpeed;
  let dmg = 10 + 1.2 * level;
  let imgKey = "zombie";

  if (type === "normal") {
    // 普通敵人：混合殭屍 + 人類壞人 + 邪教徒（更多樣）
    const pool = ["zombie", "zombie2", "zombie3", "bandit", "bandit2", "bandit3", "cultist", "cultist2"];
    imgKey = pool[Math.floor(Math.random() * pool.length)];
  }

  if (type === "fast") {
    r = 29;
    hp = baseHp * 0.75;
    speed = baseSpeed * 1.35;
    dmg = dmg * 0.85;
    // 快速：狼人/吸血鬼/快殭屍
    const pool = ["zombieFast", "zombieFast2", "zombieFast3", "beastWolf", "vampire"];
    imgKey = pool[Math.floor(Math.random() * pool.length)];
  } else if (type === "tank") {
    r = 40;
    hp = baseHp * 1.85;
    speed = baseSpeed * 0.78;
    dmg = dmg * 1.25;
    // 坦克：巨獸/食人魔/坦殭屍
    const pool = ["zombieTank", "zombieTank2", "zombieTank3", "beastBoar", "ogre"];
    imgKey = pool[Math.floor(Math.random() * pool.length)];
  } else if (type === "elite") {
    r = 36;
    hp = baseHp * 1.35;
    speed = baseSpeed * 1.1;
    dmg = dmg * 1.35;
    // 菁英：惡魔/高階吸血鬼/菁英殭屍
    const pool = ["zombieElite", "zombieElite2", "demon", "demon2", "vampire2"];
    imgKey = pool[Math.floor(Math.random() * pool.length)];
  }

  state.zombies.push({
    id: state.nextId++,
    type,
    imgKey,
    faceSeed: Math.random(),
    x,
    y,
    r,
    hp,
    maxHp: hp,
    speed,
    damage: dmg,
    pushX: 0,
    pushY: 0,
    lastHitAt: 0,
    wobble: rand(0, Math.PI * 2),
  });

  // 避免一開始就貼臉生成
  if (dist2(x, y, p.x, p.y) < 240 * 240) {
    const ang = Math.atan2(y - p.y, x - p.x);
    const d = 260;
    state.zombies[state.zombies.length - 1].x = p.x + Math.cos(ang) * d;
    state.zombies[state.zombies.length - 1].y = p.y + Math.sin(ang) * d;
    state.zombies[state.zombies.length - 1].x = worldClampX(state.zombies[state.zombies.length - 1].x);
    state.zombies[state.zombies.length - 1].y = worldClampY(state.zombies[state.zombies.length - 1].y);
  }
}

function spawnZombieNear(x, y) {
  // 生成一隻雜魚在指定點附近（避免貼臉）
  const p = state.player;
  const ang = rand(0, Math.PI * 2);
  const d = rand(80, 160);
  const zx = worldClampX(x + Math.cos(ang) * d);
  const zy = worldClampY(y + Math.sin(ang) * d);
  // 臨時把相機移到這裡，以沿用 spawnZombie 的世界邊界與難度；然後覆寫位置
  const oldCam = state.camera;
  state.camera = { x: zx, y: zy };
  spawnZombie();
  state.camera = oldCam;
  const z = state.zombies[state.zombies.length - 1];
  if (z) {
    z.x = zx;
    z.y = zy;
    if (dist2(zx, zy, p.x, p.y) < 220 * 220) {
      z.x = worldClampX(zx + Math.cos(ang) * 120);
      z.y = worldClampY(zy + Math.sin(ang) * 120);
    }
  }
}

function spawnPickup(kind, x, y) {
  state.pickups.push({
    kind,
    x,
    y,
    r: 16,
    bornAt: state.t,
    ttlMs: 12000,
    bob: rand(0, Math.PI * 2),
  });
}

function maybeDropAt(x, y) {
  // 掉落率（避免「累積門檻」互相吃掉）：先決定是否掉落，再用權重抽種類
  const level = state.level;

  const dropChance = 0.44; // 約 44% 會掉落一個道具（其餘不掉）
  if (!chance(dropChance)) return;

  const wHeal = 0.34;
  const wShield = 0.18;
  const wCrate = clamp(0.20 - level * 0.006, 0.08, 0.20); // 武器箱更常見：主成長來源
  const wPet = clamp(0.18 - level * 0.004, 0.08, 0.18);

  const sum = wHeal + wShield + wCrate + wPet;
  let r = Math.random() * sum;
  if ((r -= wHeal) <= 0) return spawnPickup("heal", x, y);
  if ((r -= wShield) <= 0) return spawnPickup("shield", x, y);
  if ((r -= wCrate) <= 0) return spawnPickup("crate", x, y);
  return spawnPickup("pet", x, y);
}

// ---------- 武器（自動疊加） ----------
function weaponScalar(lv, perLv = 0.22) {
  // Lv1=1.0，Lv10≈2.98（夠有感但不爆表）
  return 1 + (lv - 1) * perLv;
}

function weaponCooldownMs(id, lv) {
  const def = WEAPON_DEFS[id];
  const base = def?.baseCooldownMs ?? 800;
  const k = 1 + (lv - 1) * 0.045;
  return clamp(base / k, 38, base);
}

function upgradeWeapon(id, delta = 1) {
  const cur = weaponLevel(id);
  if (cur <= 0) {
    state.weaponLevels[id] = clamp(delta, 1, MAX_WEAPON_LEVEL);
    if (!state.weaponStacks) state.weaponStacks = {};
    if (!state.weaponPhase) state.weaponPhase = {};
    state.weaponStacks[id] = 1;
    state.weaponPhase[id] = state.weaponPhase[id] ?? 0;
    state.weaponNextAt[id] = state.t + 250;
    state.fx.push({ kind: "text", x: state.player.x, y: state.player.y - 22, text: `獲得：${weaponName(id)} Lv.${state.weaponLevels[id]}`, color: "#a78bfa", bornAt: state.t, ttlMs: 1200 });
    syncHud();
    return;
  }
  if (cur < MAX_WEAPON_LEVEL) {
    const next = clamp(cur + delta, 1, MAX_WEAPON_LEVEL);
    state.weaponLevels[id] = next;
    state.fx.push({ kind: "text", x: state.player.x, y: state.player.y - 22, text: `${weaponName(id)} Lv.${next}`, color: "#93c5fd", bornAt: state.t, ttlMs: 950 });
    syncHud();
    return;
  }

  // Lv10 之後：改成無上限堆疊（不再停在上限，也不轉成單純 atk）
  if (!state.weaponStacks) state.weaponStacks = {};
  state.weaponStacks[id] = (state.weaponStacks[id] ?? 1) + 1;
  const st = state.weaponStacks[id];
  state.fx.push({ kind: "text", x: state.player.x, y: state.player.y - 22, text: `${weaponName(id)} 堆疊 x${st}`, color: "#fbbf24", bornAt: state.t, ttlMs: 1050 });
  // 視覺：堆疊越高，越常出現短暫光圈
  if (st >= 3) state.fx.push({ kind: "ring", x: state.player.x, y: state.player.y, r0: 22, r1: 60 + Math.min(160, st * 6), color: "rgba(251,191,36,.45)", bornAt: state.t, ttlMs: 230 });
  syncHud();
}

function unlockOrUpgradeWeapon() {
  // 武器箱：先解鎖新武器；全都解鎖後就優先升級未滿 10 的武器
  try {
    const ids = WEAPON_POOL.slice();
    const locked = ids.filter((id) => weaponLevel(id) <= 0);
    if (locked.length) {
      upgradeWeapon(locked[0], 1); // 固定順序：成長更可預期
      return;
    }
    // 已全解鎖：一直升級/堆疊（無上限）
    // 先偏向把所有武器拉到 Lv10，之後再無上限堆疊
    const notMax = ids.filter((id) => weaponLevel(id) < MAX_WEAPON_LEVEL);
    if (notMax.length) {
      const id = pick(notMax);
      if (id) upgradeWeapon(id, 1);
      return;
    }
    // 全 Lv10：隨機挑一把做堆疊 +1
    const id = pick(ids);
    if (id) upgradeWeapon(id, 1);
  } catch (err) {
    console.error("[unlockOrUpgradeWeapon]", err);
    showBanner("武器箱發生錯誤", "請重新整理頁面", 1800);
  }
}

function spawnBullet(x, y, ang, spec) {
  if (state.bullets.length >= PERF.maxBullets) return;
  const speed = spec.speed;
  const vx = Math.cos(ang) * speed;
  const vy = Math.sin(ang) * speed;
  const low = state.bullets.length >= PERF.lowDetailBulletsAt;
  // 高負載子彈抽樣：降低子彈數量，但用傷害補償讓 DPS 盡量不掉
  let keepProb = 1;
  if (state.bullets.length >= PERF.lowDetailBulletsAt) {
    const t = (state.bullets.length - PERF.lowDetailBulletsAt) / Math.max(1, PERF.maxBullets - PERF.lowDetailBulletsAt);
    keepProb = clamp(1 - t * 0.78, spec.from === "pet" ? 0.30 : 0.22, 1);
    if (Math.random() > keepProb) return;
  }
  const dmg = (spec.damage * state.atkMul) / keepProb;
  state.bullets.push({
    x,
    y,
    vx,
    vy,
    r: (spec.r ?? 4) * (keepProb < 1 ? 1.05 : 1),
    dmg,
    bornAt: state.t,
    ttlMs: spec.ttlMs ?? 900,
    pierce: spec.pierce ?? 0,
    knock: spec.knock ?? 40,
    from: spec.from ?? "player",
    explodeRadius: spec.explodeRadius ?? 0,
    explodeDamage: (spec.explodeDamage ?? 0) / keepProb,
    explodeKnock: spec.explodeKnock ?? 0,
    shrapnel: spec.shrapnel ?? 0,
    shrapnelDmgMul: spec.shrapnelDmgMul ?? 0.35,
    shrapnelSpeed: spec.shrapnelSpeed ?? 960,
    color: spec.color ?? (spec.from === "pet" ? "#93c5fd" : "#e7eefc"),
    glow: low ? 0 : (spec.glow ?? (spec.from === "pet" ? 8 : 10)),
    trail: low ? 0 : (spec.trail ?? 0),
  });

  if (spec.from === "player") {
    // muzzle 特效節流：子彈太多時會造成大量 fx 物件與繪製成本
    if (!low && state.t >= (state.muzzleNextAt ?? 0)) {
      state.muzzleNextAt = state.t + 55;
      state.fx.push({
        kind: "muzzle",
        x: x + Math.cos(ang) * 14,
        y: y + Math.sin(ang) * 14,
        a: ang,
        bornAt: state.t,
        ttlMs: 120,
      });
    }
  }
}

function compactInPlace(arr, keepFn) {
  let w = 0;
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (keepFn(v)) arr[w++] = v;
  }
  arr.length = w;
  return arr;
}

function fireWeapons() {
  if (state.phase !== "running") return;
  const t = state.t;
  for (const id of Object.keys(state.weaponLevels)) {
    const lv = weaponLevel(id);
    if (lv <= 0) continue;
    const nextAt = state.weaponNextAt[id] ?? 0;
    if (t < nextAt) continue;
    try {
      const st = weaponStack(id);
      fireWeapon(id, lv, st);
      state.weaponNextAt[id] = t + weaponCooldownMs(id, lv);
    } catch (err) {
      // 防止單一武器例外導致整個遊戲中斷
      console.error("[fireWeapon]", id, "lv", lv, err);
      state.weaponNextAt[id] = t + 999999; // 暫時停火，避免每幀狂噴錯
      showBanner("武器系統錯誤", `${weaponName(id)} 已暫停（請重新整理）`, 1800);
    }
  }
}

function fireWeapon(id, lv, stack = 1) {
  const def = WEAPON_DEFS[id];
  if (!def) return;
  const p = state.player;
  const aim = p.facing;

  // 堆疊：無上限成長，但做軟性效能保護（避免堆太高直接卡死）
  const stackShots = clamp(stack, 1, 4); // 效能保護：每次最多做 4 次「完整發射」
  const stackMul = 1 + Math.max(0, stack - 1) * 0.12; // 堆疊越高，總體傷害越高（無上限）
  const palette =
    id === "spinlaser"
      ? { c: "#a78bfa", core: "#ffffff" }
      : id === "slash"
        ? { c: "#22d3ee", core: "#e7eefc" }
        : id === "nova"
          ? { c: "#38bdf8", core: "#ffffff" }
          : id === "ringburst"
            ? { c: "#fb7185", core: "#ffffff" }
            : id === "fan"
              ? { c: "#60a5fa", core: "#ffffff" }
              : id === "spiral"
                ? { c: "#c084fc", core: "#ffffff" }
                : id === "bomb" || id === "shrapbomb"
                  ? { c: "#f59e0b", core: "#fff7ed" }
                  : id === "rail"
                    ? { c: "#e5e7eb", core: "#ffffff" }
                    : id === "needle"
                      ? { c: "#22d3ee", core: "#e7eefc" }
                      : id === "scatter"
                        ? { c: "#fbbf24", core: "#ffffff" }
                        : { c: "#e7eefc", core: "#ffffff" };

  // 射擊音效（每把武器節奏不同，且節流避免太吵）
  audioEnsure();
  const key = `shoot:${id}`;
  const nextOk = state.sfxNextAt?.[key] ?? 0;
  if (state.t >= nextOk) {
    const baseCd = weaponCooldownMs(id, lv);
    state.sfxNextAt[key] = state.t + Math.max(55, baseCd * 0.75);
    if (id === "spinlaser" || id === "slash") {
      playTone({ type: "sawtooth", freq: 240 + lv * 10, dur: 0.05, gain: 0.10, slideTo: 180 + lv * 6, pan: 0, wet: 0.65 });
    } else if (id === "bomb" || id === "shrapbomb") {
      playTone({ type: "square", freq: 120, dur: 0.05, gain: 0.10, slideTo: 70, pan: 0, wet: 0.50 });
    } else if (id === "rail") {
      playTone({ type: "triangle", freq: 520, dur: 0.07, gain: 0.12, slideTo: 260, pan: 0, wet: 0.55 });
    } else if (id === "nova" || id === "ringburst") {
      playTone({ type: "sine", freq: 330, dur: 0.06, gain: 0.10, slideTo: 220, pan: 0, wet: 0.60 });
    } else {
      playTone({ type: "triangle", freq: 380 + lv * 6, dur: 0.04, gain: 0.09, slideTo: 260, pan: 0, wet: 0.45 });
    }
  }

  if (def.kind === "spinlaser") {
    const beams = def.beams(lv);
    state.lasers.push({
      bornAt: state.t,
      expiresAt: state.t + def.durationMs(lv),
      baseAngle: aim,
      rotSpeed: def.rotSpeed(lv),
      width: def.width(lv),
      length: def.length(lv),
      dps: def.dps(lv) * stackMul,
      beams: clamp(beams + Math.floor((stack - 1) / 2), 1, 6),
      color: palette.c,
      core: palette.core,
      glow: 18 + lv * 0.9,
    });
    state.fx.push({ kind: "ring", x: p.x, y: p.y, r0: 26, r1: 50 + lv * 6, color: "rgba(99,102,241,.55)", bornAt: state.t, ttlMs: 260 });
    return;
  }

  if (def.kind === "nova") {
    state.novas.push({
      bornAt: state.t,
      x: p.x,
      y: p.y,
      r: 12,
      maxR: def.maxRadius(lv),
      speed: def.speed(lv),
      dmg: def.damage(lv) * state.atkMul * stackMul,
      knock: def.knock(lv),
      hit: new Set(),
      color: palette.c,
    });
    state.fx.push({ kind: "flash", x: p.x, y: p.y, bornAt: state.t, ttlMs: 160, a: 0.9 });
    // 堆疊高時：追加一個稍微延遲的小波（更有存在感）
    if (stack >= 4) {
      state.novas.push({
        bornAt: state.t + 60,
        x: p.x,
        y: p.y,
        r: 12,
        maxR: def.maxRadius(lv) * 0.82,
        speed: def.speed(lv) * 1.05,
        dmg: def.damage(lv) * state.atkMul * (stackMul * 0.55),
        knock: def.knock(lv) * 0.8,
        hit: new Set(),
        color: palette.c,
      });
    }
    return;
  }

  const dmg = def.baseDamage * weaponScalar(lv, 0.22) * stackMul;
  const speed = def.baseSpeed ?? 900;
  const knock = (def.baseKnock ?? 40) * weaponScalar(lv, 0.14);

  if (def.kind === "scatter") {
    const n = def.pellets(lv);
    for (let s = 0; s < stackShots; s++) {
      for (let i = 0; i < n; i++) {
        const a = aim + rand(-def.spreadRad, def.spreadRad);
        spawnBullet(p.x, p.y, a, {
          speed,
          damage: dmg,
          knock,
          from: "player",
          r: 4.4,
          ttlMs: 760,
          color: palette.c,
          glow: 16,
          trail: 1,
        });
      }
    }
    // 改成特效光圈（不再額外加子彈顆數，避免 lag）
    if (lv >= 7) state.fx.push({ kind: "ring", x: p.x, y: p.y, r0: 22, r1: 68 + lv * 4, color: "rgba(251,191,36,.35)", bornAt: state.t, ttlMs: 210 });
    return;
  }

  if (def.kind === "bomb") {
    const exR = def.explodeRadius(lv);
    const exD = def.explodeDamage(lv) * weaponScalar(lv, 0.12) * stackMul;
    const exK = def.explodeKnock(lv);
    for (let s = 0; s < Math.min(stackShots, stack >= 6 ? 2 : 1); s++) {
      const jitter = 0.10 + Math.min(0.06, stack * 0.01);
      const shrapN = typeof def.shrapnel === "function" ? def.shrapnel(lv) : 0;
      spawnBullet(p.x, p.y, aim + rand(-jitter, jitter), {
        speed: def.baseSpeed,
        damage: dmg * 0.55,
        knock: knock * 0.65,
        from: "player",
        r: 6.2,
        ttlMs: def.ttlMs,
        explodeRadius: exR,
        explodeDamage: exD,
        explodeKnock: exK,
        shrapnel: shrapN,
        shrapnelDmgMul: 0.28,
        shrapnelSpeed: 980,
        color: palette.c,
        glow: 18,
        trail: 1,
      });
    }
    state.fx.push({ kind: "spark", x: p.x + Math.cos(aim) * 18, y: p.y + Math.sin(aim) * 18, bornAt: state.t, ttlMs: 220 });
    return;
  }

  if (def.kind === "slash") {
    // 用「短雷射」做近戰斬擊波
    const beams = def.beams(lv);
    state.lasers.push({
      bornAt: state.t,
      expiresAt: state.t + def.durationMs(lv),
      baseAngle: aim,
      rotSpeed: 0,
      width: def.width(lv),
      length: def.length(lv),
      dps: def.dps(lv) * stackMul,
      beams: clamp(beams + Math.floor((stack - 1) / 3), 1, 6),
      color: palette.c,
      core: palette.core,
      glow: 22 + lv * 1.2,
    });
    state.fx.push({ kind: "flash", x: p.x + Math.cos(aim) * 28, y: p.y + Math.sin(aim) * 28, bornAt: state.t, ttlMs: 120, a: 0.7 });
    return;
  }

  if (def.kind === "fan") {
    const n = def.count(lv);
    const arc = def.arcRad(lv);
    for (let s = 0; s < stackShots; s++) {
      for (let i = 0; i < n; i++) {
        const t = n <= 1 ? 0 : i / (n - 1);
        const a = aim + lerp(-arc, arc, t);
        spawnBullet(p.x, p.y, a, { speed, damage: dmg, knock, from: "player", r: 4.6, ttlMs: 820, color: palette.c, glow: 16, trail: 1 });
      }
    }
    state.fx.push({ kind: "ring", x: p.x, y: p.y, r0: 20, r1: 44 + lv * 3, color: "rgba(147,197,253,.35)", bornAt: state.t, ttlMs: 200 });
    return;
  }

  if (def.kind === "ringburst") {
    const n = def.count(lv);
    // 減少「多圈」造成的彈幕爆量：最多 2 圈
    const c = clamp(1 + Math.floor((stack - 1) / 4), 1, 2);
    for (let k = 0; k < c; k++) {
      for (let i = 0; i < n; i++) {
        const a = aim + (i / n) * Math.PI * 2 + k * 0.12;
        spawnBullet(p.x, p.y, a, { speed, damage: dmg * 1.05, knock: knock * 0.85, from: "player", r: 4.2, ttlMs: 720, color: palette.c, glow: 18, trail: 1 });
      }
    }
    state.fx.push({ kind: "flash", x: p.x, y: p.y, bornAt: state.t, ttlMs: 140, a: 0.55 });
    return;
  }

  if (def.kind === "spiral") {
    if (!state.weaponPhase) state.weaponPhase = {};
    const step = def.rotStep(lv);
    const base = (state.weaponPhase[id] ?? 0) + step;
    state.weaponPhase[id] = base;
    // 以前會變成高頻子彈流：改成低頻「螺旋重彈」
    const n = 1 + (lv >= 9 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const a = aim + base + i * 0.22;
      spawnBullet(p.x, p.y, a, { speed: speed * 1.05, damage: dmg * 1.05, knock: knock * 0.8, from: "player", r: 4.1, ttlMs: 820, color: palette.c, glow: 18, trail: 1 });
    }
    if (stack >= 5) state.fx.push({ kind: "ring", x: p.x, y: p.y, r0: 18, r1: 56 + lv * 3, color: "rgba(192,132,252,.32)", bornAt: state.t, ttlMs: 170 });
    return;
  }

  // bullet（rifle/rail 等）
  const count = def.bullets?.(lv) ?? 1;
  const spread = def.spreadRad ?? 0;
  const pierce = def.pierce?.(lv) ?? 0;
  for (let s = 0; s < stackShots; s++) {
    for (let i = 0; i < count; i++) {
      const a = aim + rand(-spread, spread) + (i - (count - 1) / 2) * (count > 1 ? 0.05 : 0) + (s - (stackShots - 1) / 2) * 0.012;
      spawnBullet(p.x, p.y, a, {
        speed,
        damage: dmg,
        knock,
        pierce,
        from: "player",
        r: id === "rail" ? 5.6 : id === "rifle" ? 5.0 : id === "needle" ? 3.6 : 4.2,
        ttlMs: id === "rail" ? 980 : id === "rifle" ? 820 : 900,
        color: palette.c,
        glow: id === "rail" ? 20 : id === "rifle" ? 18 : 14,
        trail: 1,
      });
    }
  }
}

function distPointToSegment(px, py, ax, ay, bx, by) {
  const abx = bx - ax;
  const aby = by - ay;
  const apx = px - ax;
  const apy = py - ay;
  const ab2 = abx * abx + aby * aby;
  const t = ab2 <= 0.000001 ? 0 : clamp((apx * abx + apy * aby) / ab2, 0, 1);
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  return Math.hypot(px - cx, py - cy);
}

function updateLasers(dt) {
  if (!state.lasers.length) return;
  const t = state.t;
  const p = state.player;
  const dts = dt / 1000;
  compactInPlace(state.lasers, (l) => t < l.expiresAt);

  for (const l of state.lasers) {
    const age = (t - l.bornAt) / 1000;
    const beams = l.beams || 1;
    for (let i = 0; i < beams; i++) {
      const ang = l.baseAngle + age * l.rotSpeed + (i / beams) * Math.PI * 2;
      const ax = p.x;
      const ay = p.y;
      const len = l.length ?? 280;
      const bx = p.x + Math.cos(ang) * len;
      const by = p.y + Math.sin(ang) * len;
      const dmg = l.dps * dts * state.atkMul;
      const maxD2 = (len + 160) * (len + 160);

      // boss
      if (state.boss) {
        const bb = state.boss;
        if (dist2(bb.x, bb.y, ax, ay) <= maxD2) {
          const d = distPointToSegment(bb.x, bb.y, ax, ay, bx, by);
          if (d <= bb.r + (l.width ?? 10)) {
            bb.hp -= dmg * 0.75;
            const pushAng = Math.atan2(bb.y - ay, bb.x - ax);
            bb.pushX += Math.cos(pushAng) * 28;
            bb.pushY += Math.sin(pushAng) * 28;
            bb.lastHitAt = t;
          }
        }
      }

      for (const z of state.zombies) {
        if (dist2(z.x, z.y, ax, ay) > maxD2) continue;
        const d = distPointToSegment(z.x, z.y, ax, ay, bx, by);
        if (d <= z.r + (l.width ?? 10)) {
          z.hp -= dmg;
          z.lastHitAt = t;
          const pushAng = Math.atan2(z.y - ay, z.x - ax);
          z.pushX += Math.cos(pushAng) * 34;
          z.pushY += Math.sin(pushAng) * 34;
        }
      }
    }
  }
}

function updateNovas(dt) {
  if (!state.novas.length) return;
  const t = state.t;
  const dts = dt / 1000;
  for (const n of state.novas) {
    // 延遲出生的波：到時間才開始擴散
    if (t < (n.bornAt ?? t)) continue;
    n.r += n.speed * dts;
  }
  // wave thickness
  const thick = 34;

  for (const n of state.novas) {
    if (t < (n.bornAt ?? t)) continue;
    if (state.boss) {
      const bb = state.boss;
      const d = Math.hypot(bb.x - n.x, bb.y - n.y);
      if (d <= n.r + bb.r && d >= n.r - thick - bb.r) {
        // boss 可被同一波多次刷到會太強，簡化：每波最多吃一次
        if (!n.hit.has(bb.id ?? -1)) {
          bb.hp -= n.dmg * 0.7;
          const ang = Math.atan2(bb.y - n.y, bb.x - n.x);
          bb.pushX += Math.cos(ang) * n.knock * 0.5;
          bb.pushY += Math.sin(ang) * n.knock * 0.5;
          bb.lastHitAt = t;
          n.hit.add(bb.id ?? -1);
        }
      }
    }
    for (const z of state.zombies) {
      if (n.hit.has(z.id)) continue;
      const d = Math.hypot(z.x - n.x, z.y - n.y);
      if (d <= n.r + z.r && d >= n.r - thick - z.r) {
        z.hp -= n.dmg;
        z.lastHitAt = t;
        const ang = Math.atan2(z.y - n.y, z.x - n.x);
        z.pushX += Math.cos(ang) * n.knock;
        z.pushY += Math.sin(ang) * n.knock;
        n.hit.add(z.id);
      }
    }
  }

  compactInPlace(state.novas, (n) => t < (n.bornAt ?? t) || n.r < n.maxR);
}

// ---------- 碰撞與效果 ----------
function damagePlayer(amount) {
  const p = state.player;
  if (state.t < p.invulnUntil) return;
  const reduced = amount * (1 - clamp(state.defMul, 0, 0.65));
  // 先扣護盾
  const s = state.shield;
  if (s.hp > 0) {
    s.hp = clamp(s.hp - reduced, 0, s.max);
    s.lastDamageAt = state.t;
    state.fx.push({ kind: "shieldHit", x: p.x, y: p.y, bornAt: state.t, ttlMs: 220 });
    spawnPop(p.x, p.y - 32, pick(["叮！", "擋住！", "護盾！"]), "#7dd3fc", 520, 1.05);
    playTone({ type: "triangle", freq: 720, dur: 0.06, gain: 0.14, slideTo: 520, pan: panAtWorld(p.x), wet: 0.35 });
    addShake(0.12);
    p.invulnUntil = state.t + 220; // 輕微無敵，避免連續貼臉瞬間蒸發
    syncHud();
    return;
  }

  p.hp = clamp(p.hp - reduced, 0, p.maxHp);
  p.invulnUntil = state.t + 500;
  state.fx.push({ kind: "hit", x: p.x, y: p.y, bornAt: state.t, ttlMs: 180 });
  spawnPop(p.x + rand(-8, 8), p.y - 34, pick(["痛！", "啊！", "危！"]), "#fb7185", 620, 1.15);
  playNoise({ dur: 0.06, gain: 0.13, hp: 1200, pan: panAtWorld(p.x), wet: 0.30 });
  addShake(0.22);
  if (p.hp <= 0) gameOver();
}

function healPlayer(amount) {
  const p = state.player;
  p.hp = clamp(p.hp + amount, 0, p.maxHp);
  state.fx.push({ kind: "text", x: p.x, y: p.y - 22, text: `+${amount}`, color: COLORS.hpFill, bornAt: state.t, ttlMs: 700 });
}

function addAtk(delta) {
  state.atkMul = clamp(state.atkMul + delta, 1, 999);
  state.fx.push({ kind: "text", x: state.player.x, y: state.player.y - 22, text: `攻擊 ${fmtPower(state.atkMul)}`, color: COLORS.dmg, bornAt: state.t, ttlMs: 850 });
  syncHud();
}

function spawnPop(x, y, text, color = "#e7eefc", ttlMs = 520, scale = 1.0) {
  state.fx.push({ kind: "pop", x, y, text, color, bornAt: state.t, ttlMs, scale });
}

function spawnBurst(x, y, color = "rgba(34,197,94,.9)", n = 14, ttlMs = 520, speed = 320, size = 3.2) {
  if (fxLowDetail()) {
    n = Math.floor(n * 0.6);
    speed *= 0.85;
    size *= 0.85;
  }
  state.fx.push({ kind: "burst", x, y, color, n, speed, size, seed: Math.random() * 9999, bornAt: state.t, ttlMs });
}

function rechargeShield(amount) {
  const s = state.shield;
  const before = s.hp;
  s.hp = clamp(s.hp + amount, 0, s.max);
  const gain = Math.ceil(s.hp - before);
  if (gain > 0) {
    state.fx.push({ kind: "text", x: state.player.x, y: state.player.y - 22, text: `護盾 +${gain}`, color: "#38bdf8", bornAt: state.t, ttlMs: 850 });
    syncHud();
  }
}

function xpForZombieType(type) {
  if (type === "tank") return 10;
  if (type === "fast") return 7;
  if (type === "elite") return 14;
  if (type === "boss") return 60;
  return 6;
}

function gainXp(amount) {
  state.xp += amount;
  // 升等
  let leveled = false;
  while (state.xp >= state.xpToNext) {
    state.xp -= state.xpToNext;
    state.playerLevel += 1;
    state.xpToNext = Math.floor(20 + 10 * Math.pow(state.playerLevel, 1.15));
    // 升等加成：攻擊/防禦/移速 +、護盾上限 +、回復小幅 +
    state.atkMul += 0.06;
    state.defMul = clamp(state.defMul + 0.015, 0, 0.65);
    state.moveMul = clamp(state.moveMul + 0.02, 1, 2.0);
    state.player.speed = 260 * state.moveMul;
    state.shield.max += 4;
    state.shield.hp = clamp(state.shield.hp + 10, 0, state.shield.max);
    state.shield.regenPerSec += 0.25;

    leveled = true;
    state.fx.push({
      kind: "text",
      x: state.player.x,
      y: state.player.y - 26,
      text: `升等！Lv.${state.playerLevel}`,
      color: "#fbbf24",
      bornAt: state.t,
      ttlMs: 1200,
    });
  }
  if (leveled) syncHud();
  else if (ui.xp) ui.xp.textContent = `${Math.floor(state.xp)}/${state.xpToNext}`;
}

function explodeAt(x, y, radius, damage, knock) {
  const r2 = radius * radius;
  state.fx.push({ kind: "explosion", x, y, radius, bornAt: state.t, ttlMs: 260 });
  addShake(clamp(radius / 220, 0.15, 0.85));
  // 爆炸音效（節流）
  const ek = "expl";
  const next = state.sfxNextAt?.[ek] ?? 0;
  if (state.t >= next) {
    state.sfxNextAt[ek] = state.t + 160;
    const pan = panAtWorld(x);
    // low rumble + air
    playTone({ type: "sine", freq: 78, dur: 0.18, gain: 0.16, slideTo: 46, pan, wet: 0.65 });
    playTone({ type: "triangle", freq: 140, dur: 0.10, gain: 0.08, slideTo: 90, pan, wet: 0.55 });
    playNoise({ dur: 0.14, gain: 0.13, hp: 380, pan, wet: 0.70 });
  }
  // 炸到魔王
  if (state.boss) {
    const b = state.boss;
    const rr = radius + b.r;
    const d2 = dist2(x, y, b.x, b.y);
    if (d2 <= rr * rr) {
      const d = Math.sqrt(d2 || 0.000001);
      const t = clamp(1 - d / rr, 0, 1);
      const dmg = damage * (0.35 + 0.65 * t);
      b.hp -= dmg;
      const ang = Math.atan2(b.y - y, b.x - x);
      b.pushX += Math.cos(ang) * knock * t * 0.8;
      b.pushY += Math.sin(ang) * knock * t * 0.8;
    }
  }
  for (const z of state.zombies) {
    const d2 = dist2(x, y, z.x, z.y);
    const rr = radius + z.r;
    if (d2 <= rr * rr) {
      const d = Math.sqrt(d2 || 0.000001);
      const t = clamp(1 - d / rr, 0, 1);
      const dmg = damage * (0.35 + 0.65 * t);
      z.hp -= dmg;
      z.lastHitAt = state.t;
      const ang = Math.atan2(z.y - y, z.x - x);
      z.pushX += Math.cos(ang) * knock * t;
      z.pushY += Math.sin(ang) * knock * t;
    }
  }
}

function spawnShrapnel(x, y, n, dmg, speed, from = "player") {
  if (!n || n <= 0) return;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rand(-0.08, 0.08);
    spawnBullet(x, y, a, {
      speed: speed ?? 960,
      damage: dmg,
      knock: 22,
      from,
      r: 2.8,
      ttlMs: 520,
    });
  }
  state.fx.push({ kind: "spark", x, y, bornAt: state.t, ttlMs: 220 });
}

function addPet() {
  const p = state.player;
  const PET_MAX = 5;
  const PET_MAX_LV = 10;

  if (state.pets.length < PET_MAX) {
    const idx = state.pets.length;
    const lv = 1;
    const mhp = petMaxHp(lv);
    state.pets.push({
      id: state.nextId++,
      level: lv,
      angle: idx * (Math.PI * 2 / PET_MAX),
      orbit: 46 + idx * 6,
      r: 16,
      x: p.x,
      y: p.y,
      maxHp: mhp,
      hp: mhp,
      invulnUntil: 0,
      nextAtkAt: state.t + 380,
    });
    state.fx.push({ kind: "text", x: p.x, y: p.y - 22, text: `跟班 +1`, color: "#60a5fa", bornAt: state.t, ttlMs: 900 });
    syncHud();
    return;
  }

  // 滿員：改成升級（優先升級未滿 10 的）
  const upgradable = state.pets.filter((pt) => (pt.level ?? 1) < PET_MAX_LV);
  if (upgradable.length) {
    const pet = pick(upgradable);
    if (pet) {
      pet.level = clamp((pet.level ?? 1) + 1, 1, PET_MAX_LV);
      const mhp = petMaxHp(pet.level);
      pet.maxHp = mhp;
      // 升級回一點血，讓升級更有感
      pet.hp = clamp((pet.hp ?? mhp) + mhp * 0.35, 0, mhp);
      state.fx.push({ kind: "text", x: p.x, y: p.y - 22, text: `跟班升級 Lv.${pet.level}`, color: "#93c5fd", bornAt: state.t, ttlMs: 950 });
      syncHud();
    }
    return;
  }

  // 全滿 10：轉成玩家加成
  addAtk(0.04);
}

// ---------- 更新 ----------
function update(dt) {
  state.dt = dt;

  // 暫停：凍結時間
  if (state.phase === "paused") return;

  state.t += dt;

  if (state.phase !== "running") return;

  const p = state.player;
  const s = state.shield;
  const boss = state.boss;

  // 移動
  const up = input.keys.has("w");
  const dn = input.keys.has("s");
  const lf = input.keys.has("a");
  const rt = input.keys.has("d");
  let mx = 0,
    my = 0;
  if (up) my -= 1;
  if (dn) my += 1;
  if (lf) mx -= 1;
  if (rt) mx += 1;
  const mlen = Math.hypot(mx, my) || 1;
  mx /= mlen;
  my /= mlen;
  p.x += mx * p.speed * (dt / 1000);
  p.y += my * p.speed * (dt / 1000);

  // 世界邊界
  p.x = worldClampX(p.x);
  p.y = worldClampY(p.y);

  // 記錄最後移動方向（做「單鍵位射擊方向」）
  if (Math.abs(mx) + Math.abs(my) > 0.001) {
    p.lastMoveX = mx;
    p.lastMoveY = my;
  }

  // 障礙物碰撞：玩家被推開（可繞、可卡位）
  for (const o of state.obstacles) {
    const r = circleAabbResolve(p.x, p.y, p.r, o.x, o.y, o.w, o.h);
    if (r.hit) {
      p.x += r.nx * r.push;
      p.y += r.ny * r.push;
    }
  }
  p.x = worldClampX(p.x);
  p.y = worldClampY(p.y);

  // 面向：預設自動鎖定最近殭屍，或跟隨移動方向
  if (state.aimMode === "auto") {
    const z = findNearestZombie(p.x, p.y);
    if (z) p.facing = Math.atan2(z.y - p.y, z.x - p.x);
    else p.facing = Math.atan2(p.lastMoveY, p.lastMoveX);
  } else {
    p.facing = Math.atan2(p.lastMoveY, p.lastMoveX);
  }

  // 相機跟隨（平滑）
  state.camera.x = clamp(lerp(state.camera.x, p.x, 1 - Math.pow(0.0015, dt / 1000)), GAME.viewW / 2, WORLD.w - GAME.viewW / 2);
  state.camera.y = clamp(lerp(state.camera.y, p.y, 1 - Math.pow(0.0015, dt / 1000)), GAME.viewH / 2, WORLD.h - GAME.viewH / 2);
  // 相機震動（命中/爆炸）
  if (ENABLE_CAMERA_SHAKE) {
    const cam = state.camera;
    cam.shakeV = (cam.shakeV ?? 0) * Math.pow(0.002, dt / 1000);
    const v = cam.shakeV ?? 0;
    if (v > 0.001) {
      const a = Math.sin(state.t * 0.055) * Math.PI * 2;
      cam.shakeX = Math.cos(a) * 10 * v;
      cam.shakeY = Math.sin(a * 1.3) * 8 * v;
    } else {
      cam.shakeX = 0;
      cam.shakeY = 0;
    }
  } else {
    state.camera.shakeV = 0;
    state.camera.shakeX = 0;
    state.camera.shakeY = 0;
  }

  // 護盾緩慢回復（受傷後延遲）
  const sinceDmg = state.t - s.lastDamageAt;
  if (sinceDmg >= s.regenDelayMs && s.hp < s.max) {
    s.hp = clamp(s.hp + s.regenPerSec * (dt / 1000), 0, s.max);
  }
  // HUD 即時更新（護盾會慢慢回復）
  if (ui.shield) ui.shield.textContent = `${Math.ceil(s.hp)}/${s.max}`;

  // 自動武器（疊加）
  fireWeapons();
  updateLasers(dt);
  updateNovas(dt);

  // 生成殭屍
  if (state.spawned < state.spawnBudget && state.t >= state.nextSpawnAt) {
    // 每次可能刷 1~2 隻（後期更常 2 隻）
    spawnZombie();
    state.spawned += 1;
    if (Math.random() < clamp((state.level - 6) * 0.03, 0, 0.55) && state.spawned < state.spawnBudget) {
      spawnZombie();
      state.spawned += 1;
    }
    const baseGap = 800;
    const gap = clamp(baseGap - state.level * 35, 220, 820);
    state.nextSpawnAt = state.t + rand(gap * 0.55, gap * 1.1);
  }

  // 魔王 AI：追玩家 + 召喚雜魚
  if (boss) {
    const ang = Math.atan2(p.y - boss.y, p.x - boss.x);
    const enr = boss.hp < boss.maxHp * 0.5 ? 1.25 : 1.0;
    // push 衰減
    boss.pushX *= Math.pow(0.0006, dt / 1000);
    boss.pushY *= Math.pow(0.0006, dt / 1000);
    boss.x += (Math.cos(ang) * boss.speed * enr + boss.pushX) * (dt / 1000);
    boss.y += (Math.sin(ang) * boss.speed * enr + boss.pushY) * (dt / 1000);
    boss.wobble += dt / 1000;

    // 魔王碰牆
    for (const o of state.obstacles) {
      const r = circleAabbResolve(boss.x, boss.y, boss.r, o.x, o.y, o.w, o.h);
      if (r.hit) {
        boss.x += r.nx * r.push;
        boss.y += r.ny * r.push;
      }
    }
    boss.x = worldClampX(boss.x);
    boss.y = worldClampY(boss.y);

    // 召喚（限制數量，避免無限堆）
    if (state.t >= boss.nextSummonAt && state.zombies.length < 18) {
      // 在魔王附近刷 1~2 隻
      spawnZombieNear(boss.x, boss.y);
      if (chance(0.45)) spawnZombieNear(boss.x, boss.y);
      boss.nextSummonAt = state.t + clamp(2600 - state.level * 90, 900, 2600);
      state.fx.push({ kind: "explosion", x: boss.x, y: boss.y, radius: 80, bornAt: state.t, ttlMs: 200 });
    }
  }

  // 更新子彈
  {
    const dts = dt / 1000;
    for (const b of state.bullets) {
      b.x += b.vx * dts;
      b.y += b.vy * dts;
    }
  }
  // 子彈打牆：用障礙物 grid 只查附近格子，避免 bullets*obstacles 爆炸
  if (state.obstacles.length) {
    const oGrid = state.obGrid ?? buildObstacleGrid(state.obstacles);
    const c = SPATIAL.cell;
    for (const b of state.bullets) {
      const bcx = Math.floor(b.x / c);
      const bcy = Math.floor(b.y / c);
      const keys = iterNeighborCells(bcx, bcy);
      let hitWall = false;
      for (const k of keys) {
        const cell = oGrid.get(k);
        if (!cell) continue;
        for (const o of cell) {
          const r = circleAabbResolve(b.x, b.y, b.r, o.x, o.y, o.w, o.h);
          if (!r.hit) continue;
          // 爆炸武器：撞牆也爆
          if (b.explodeRadius > 0) {
            explodeAt(b.x, b.y, b.explodeRadius, b.explodeDamage * state.atkMul, b.explodeKnock);
            if (b.shrapnel > 0) spawnShrapnel(b.x, b.y, b.shrapnel, b.dmg * (b.shrapnelDmgMul ?? 0.35), b.shrapnelSpeed, b.from);
          }
          b.ttlMs = 0;
          hitWall = true;
          break;
        }
        if (hitWall) break;
      }
    }
  }
  // 子彈清理：另外丟掉離玩家太遠的子彈（看不到也很少有體感收益，卻很吃效能）
  const px = p.x, py = p.y;
  const keepDx = GAME.viewW * 0.95;
  const keepDy = GAME.viewH * 0.95;
  compactInPlace(state.bullets, (b) => {
    if (state.t - b.bornAt > b.ttlMs) return false;
    if (b.x < -80 || b.x > WORLD.w + 80 || b.y < -80 || b.y > WORLD.h + 80) return false;
    if (Math.abs(b.x - px) > keepDx || Math.abs(b.y - py) > keepDy) return false;
    return true;
  });

  // 更新殭屍
  for (const z of state.zombies) {
    const ang = Math.atan2(p.y - z.y, p.x - z.x);
    // push 慢慢衰減
    z.pushX *= Math.pow(0.0006, dt / 1000);
    z.pushY *= Math.pow(0.0006, dt / 1000);
    const vx = Math.cos(ang) * z.speed + z.pushX;
    const vy = Math.sin(ang) * z.speed + z.pushY;
    z.x += vx * (dt / 1000);
    z.y += vy * (dt / 1000);
    z.wobble += dt / 1000;

    // 殭屍碰牆
    for (const o of state.obstacles) {
      const r = circleAabbResolve(z.x, z.y, z.r, o.x, o.y, o.w, o.h);
      if (r.hit) {
        z.x += r.nx * r.push;
        z.y += r.ny * r.push;
      }
    }

    // 世界邊界
    z.x = worldClampX(z.x);
    z.y = worldClampY(z.y);
  }

  // 殭屍互相擠開（避免完全疊在一起）— 用 spatial hash 避免 O(n^2)
  const zGrid = buildZombieGrid();
  const c = SPATIAL.cell;
  for (const a of state.zombies) {
    const cx = Math.floor(a.x / c);
    const cy = Math.floor(a.y / c);
    const keys = iterNeighborCells(cx, cy);
    for (const k of keys) {
      const cell = zGrid.get(k);
      if (!cell) continue;
      for (const b of cell) {
        if (b === a) continue;
        // 只算一次（用 id）
        if ((b.id ?? 0) <= (a.id ?? 0)) continue;
        const rr = a.r + b.r;
        const d2 = dist2(a.x, a.y, b.x, b.y);
        if (d2 > 0.0001 && d2 < rr * rr) {
          const d = Math.sqrt(d2);
          const push = (rr - d) * 0.5;
          const nx = (a.x - b.x) / d;
          const ny = (a.y - b.y) / d;
          a.x += nx * push;
          a.y += ny * push;
          b.x -= nx * push;
          b.y -= ny * push;
        }
      }
    }
  }

  // 子彈打殭屍（用 zGrid 只查附近格子，避免 bullets*zombies 乘法爆炸）
  for (const b of state.bullets) {
    // 先打魔王
    if (state.boss) {
      const bb = state.boss;
      const rr = b.r + bb.r;
      if (dist2(b.x, b.y, bb.x, bb.y) <= rr * rr) {
        bb.hp -= b.dmg;
        const ang = Math.atan2(bb.y - b.y, bb.x - b.x);
        bb.pushX += Math.cos(ang) * b.knock * 0.8;
        bb.pushY += Math.sin(ang) * b.knock * 0.8;
        // spark 節流：大量子彈命中時避免 fx 暴增
        if (!fxLowDetail() || chance(0.35)) state.fx.push({ kind: "spark", x: b.x, y: b.y, bornAt: state.t, ttlMs: 180 });
        if (b.explodeRadius > 0) {
          explodeAt(b.x, b.y, b.explodeRadius, b.explodeDamage * state.atkMul, b.explodeKnock);
          if (b.shrapnel > 0) spawnShrapnel(b.x, b.y, b.shrapnel, b.dmg * (b.shrapnelDmgMul ?? 0.35), b.shrapnelSpeed, b.from);
        }
        b.ttlMs = 0;
        continue;
      }
    }
    const bcx = Math.floor(b.x / c);
    const bcy = Math.floor(b.y / c);
    const keys = iterNeighborCells(bcx, bcy);
    let hitAny = false;
    for (const k of keys) {
      const cell = zGrid.get(k);
      if (!cell) continue;
      for (const z of cell) {
        const rr = b.r + z.r;
        if (dist2(b.x, b.y, z.x, z.y) > rr * rr) continue;
        z.hp -= b.dmg;
        z.lastHitAt = state.t;
        const ang = Math.atan2(z.y - b.y, z.x - b.x);
        z.pushX += Math.cos(ang) * b.knock;
        z.pushY += Math.sin(ang) * b.knock;

        if (!fxLowDetail() || chance(0.30)) state.fx.push({ kind: "spark", x: b.x, y: b.y, bornAt: state.t, ttlMs: 180 });
        // 命中音效節流
        const hk = "hit";
        const nextHit = state.sfxNextAt?.[hk] ?? 0;
        if (state.t >= nextHit) {
          state.sfxNextAt[hk] = state.t + 55;
          playTone({ type: "square", freq: 680, dur: 0.03, gain: 0.07, slideTo: 520, pan: panAtWorld(b.x), wet: 0.25 });
        }

        // 爆炸武器：命中即爆（不受穿透影響）
        if (b.explodeRadius > 0) {
          explodeAt(b.x, b.y, b.explodeRadius, b.explodeDamage * state.atkMul, b.explodeKnock);
          if (b.shrapnel > 0) spawnShrapnel(b.x, b.y, b.shrapnel, b.dmg * (b.shrapnelDmgMul ?? 0.35), b.shrapnelSpeed, b.from);
          b.ttlMs = 0;
          hitAny = true;
          break;
        }

        if (b.pierce > 0) {
          b.pierce -= 1;
        } else {
          b.ttlMs = 0; // 移除子彈
        }
        hitAny = true;
        break;
      }
      if (hitAny) break;
    }
    // 已命中一個目標就停止找其他目標（穿透用 pierce 控制）
  }

  // 殭屍碰到玩家
  for (const z of state.zombies) {
    const rr = z.r + p.r - 2;
    if (dist2(z.x, z.y, p.x, p.y) <= rr * rr) {
      damagePlayer(z.damage ?? (10 + 1.2 * state.level));
      // 擠開
      const ang = Math.atan2(p.y - z.y, p.x - z.x);
      z.pushX -= Math.cos(ang) * 80;
      z.pushY -= Math.sin(ang) * 80;
    }
    // 殭屍也會咬到跟班（跟班會受傷/會死）
    if (state.pets.length) {
      const zdmg = (z.damage ?? (10 + 1.2 * state.level)) * 0.65;
      for (const pet of state.pets) {
        if (!pet || (pet.hp ?? 0) <= 0) continue;
        const prr = (pet.r ?? 14) + z.r - 2;
        if (dist2(z.x, z.y, pet.x, pet.y) <= prr * prr) {
          damagePet(pet, zdmg, z.x, z.y);
          const ang = Math.atan2(pet.y - z.y, pet.x - z.x);
          z.pushX -= Math.cos(ang) * 55;
          z.pushY -= Math.sin(ang) * 55;
          break;
        }
      }
    }
  }

  // 魔王碰到玩家
  if (state.boss) {
    const bb = state.boss;
    const rr = bb.r + p.r - 4;
    if (dist2(bb.x, bb.y, p.x, p.y) <= rr * rr) {
      damagePlayer(bb.damage ?? (28 + 2.2 * state.level));
      const ang = Math.atan2(p.y - bb.y, p.x - bb.x);
      bb.pushX -= Math.cos(ang) * 90;
      bb.pushY -= Math.sin(ang) * 90;
    }
    // 魔王也會踩到跟班
    if (state.pets.length) {
      const bdmg = (bb.damage ?? (28 + 2.2 * state.level)) * 0.85;
      for (const pet of state.pets) {
        if (!pet || (pet.hp ?? 0) <= 0) continue;
        const prr = (pet.r ?? 14) + bb.r - 6;
        if (dist2(bb.x, bb.y, pet.x, pet.y) <= prr * prr) {
          damagePet(pet, bdmg, bb.x, bb.y);
          const ang = Math.atan2(pet.y - bb.y, pet.x - bb.x);
          bb.pushX -= Math.cos(ang) * 95;
          bb.pushY -= Math.sin(ang) * 95;
          break;
        }
      }
    }
  }

  // 死亡與掉落（用殭屍死亡位置掉落）
  if (state.zombies.length) {
    const alive = [];
    for (const z of state.zombies) {
      if (z.hp > 0) {
        alive.push(z);
      } else {
        const firstKillThisRun = state.totalKills === 0;
        const xpGain = xpForZombieType(z.type);
        state.totalKills += 1;
        state.levelKills += 1;
        gainXp(xpGain);

        // 死亡特效：爆散 + 逗趣文字 + 音效
        const deathCol = z.type === "tank" ? "rgba(16,185,129,.95)" : z.type === "fast" ? "rgba(167,139,250,.95)" : "rgba(34,197,94,.9)";
        spawnBurst(z.x, z.y, deathCol, z.type === "tank" ? 22 : 16, 560, z.type === "fast" ? 420 : 340, z.type === "tank" ? 3.8 : 3.2);
        // 只在死亡時跳文字框（更乾淨），且更搞笑
        if (chance(0.70)) spawnPop(z.x + rand(-10, 10), z.y - z.r - 8, pick(["KO!", "我不行了！", "媽媽救我！", "噗—", "倒下！", "GG！", "我投降！"]), "#e7eefc", 720, 1.06);
        // 死亡動畫屍體（短暫留在場上）
        state.corpses.push({
          x: z.x,
          y: z.y,
          r: z.r,
          base: z.imgKey ?? "zombie",
          bornAt: state.t,
          ttlMs: 900,
          seed: z.faceSeed ?? Math.random(),
        });
        const dk = "death";
        const nextD = state.sfxNextAt?.[dk] ?? 0;
        if (state.t >= nextD) {
          state.sfxNextAt[dk] = state.t + 120;
          playTone({ type: "sine", freq: 180, dur: 0.08, gain: 0.08, slideTo: 90 });
          playNoise({ dur: 0.06, gain: 0.06, hp: 700 });
        }

        // 保證你能看到跟班：本局第一次擊殺必掉「寵物核心」
        if (firstKillThisRun) {
          spawnPickup("pet", z.x, z.y);
        } else {
          maybeDropAt(z.x + rand(-12, 12), z.y + rand(-12, 12));
        }
      }
    }
    state.zombies = alive;
    if (state.levelKills > 0) syncHud();
  }

  // 更新掉落物（過期移除）
  compactInPlace(state.pickups, (it) => state.t - it.bornAt <= it.ttlMs);

  // 玩家撿取
  for (let i = state.pickups.length - 1; i >= 0; i--) {
    const it = state.pickups[i];
    const rr = it.r + p.r;
    if (dist2(it.x, it.y, p.x, p.y) <= rr * rr) {
      if (it.kind === "heal") healPlayer(22);
      else if (it.kind === "crate") unlockOrUpgradeWeapon();
      else if (it.kind === "shield") rechargeShield(30);
      else if (it.kind === "pet") addPet();
      state.pickups.splice(i, 1);
    }
  }

  // 寵物：跟隨、環繞、主動出擊近身攻擊（會受傷/會死亡）
  if (state.pets.length) {
    const dts = dt / 1000;
    for (let i = 0; i < state.pets.length; i++) {
      const pet = state.pets[i];
      if (!pet) continue;
      if ((pet.hp ?? 1) <= 0) continue;

      const lv = clamp(pet.level ?? 1, 1, 10);
      // 角度：維持「編隊」的相位
      pet.angle = (pet.angle ?? 0) + dts * (1.15 + i * 0.06);

      // 目標：只在玩家附近的敵人才追
      const tgt = findPetTarget(pet);

      // 預設繞玩家
      const orbit = pet.orbit ?? (46 + i * 6);
      let tx = p.x + Math.cos(pet.angle) * orbit;
      let ty = p.y + Math.sin(pet.angle) * orbit;

      // 有目標就貼身繞打
      if (tgt) {
        const rr = (tgt.r ?? 26) + (pet.r ?? 16) + 10;
        // 用角度讓 5 隻分散站位，不會擠成一坨
        tx = tgt.x + Math.cos(pet.angle) * rr;
        ty = tgt.y + Math.sin(pet.angle) * rr;

        const atkRange = rr + 6;
        if (state.t >= (pet.nextAtkAt ?? 0) && dist2(pet.x, pet.y, tgt.x, tgt.y) <= atkRange * atkRange) {
          const dmg = petDamage(lv);
          const knock = 48 + lv * 5;
          const ang = Math.atan2(tgt.y - pet.y, tgt.x - pet.x);

          // 造成傷害（boss / zombie 共用）
          if (tgt.type === "boss") {
            tgt.hp -= dmg * 0.75;
            tgt.pushX += Math.cos(ang) * knock * 0.7;
            tgt.pushY += Math.sin(ang) * knock * 0.7;
            tgt.lastHitAt = state.t;
          } else {
            tgt.hp -= dmg;
            tgt.pushX += Math.cos(ang) * knock;
            tgt.pushY += Math.sin(ang) * knock;
            tgt.lastHitAt = state.t;
          }

          pet.nextAtkAt = state.t + petAtkCdMs(lv);
          pet.attackingUntil = state.t + 180;
          pet.attackAng = ang;

          // 近戰特效 + 音效
          state.fx.push({ kind: "flash", x: pet.x + Math.cos(ang) * 14, y: pet.y + Math.sin(ang) * 14, bornAt: state.t, ttlMs: 110, a: 0.55 });
          if (!fxLowDetail() || chance(0.5)) state.fx.push({ kind: "ring", x: tgt.x, y: tgt.y, r0: 10, r1: 40 + lv * 2, color: "rgba(96,165,250,.22)", bornAt: state.t, ttlMs: 160 });
          if (!fxLowDetail() || chance(0.65)) state.fx.push({ kind: "claw", x: tgt.x, y: tgt.y, a: ang, bornAt: state.t, ttlMs: 160, size: 26 + lv * 1.4 });
          const sk = "petAtk";
          const nextS = state.sfxNextAt?.[sk] ?? 0;
          if (state.t >= nextS) {
            state.sfxNextAt[sk] = state.t + 70;
            playTone({ type: "square", freq: 720, dur: 0.025, gain: 0.055, slideTo: 520, pan: panAtWorld(pet.x), wet: 0.25 });
          }
        }
      }

      // 移動到目標點
      const sp = petSpeed(lv);
      const dx = tx - pet.x;
      const dy = ty - pet.y;
      const dl = Math.hypot(dx, dy) || 1;
      const step = Math.min(dl, sp * dts);
      pet.x += (dx / dl) * step;
      pet.y += (dy / dl) * step;

      // 障礙物碰撞：寵物也會被推開（避免卡牆）
      for (const o of state.obstacles) {
        const r = circleAabbResolve(pet.x, pet.y, pet.r ?? 14, o.x, o.y, o.w, o.h);
        if (r.hit) {
          pet.x += r.nx * r.push;
          pet.y += r.ny * r.push;
        }
      }
      pet.x = worldClampX(pet.x);
      pet.y = worldClampY(pet.y);
    }

    // 移除死亡寵物
    compactInPlace(state.pets, (pt) => (pt.hp ?? 1) > 0);
  }

  // fx 清理
  compactInPlace(state.fx, (f) => state.t - f.bornAt <= f.ttlMs);
  if (state.fx.length > PERF.maxFx) state.fx = state.fx.slice(state.fx.length - PERF.maxFx);

  // 屍體動畫清理
  compactInPlace(state.corpses, (c) => state.t - c.bornAt <= c.ttlMs);

  // 魔王死亡
  if (state.boss && state.boss.hp <= 0) {
    const xpGain = xpForZombieType("boss");
    gainXp(xpGain);
    showBanner("魔王擊敗！", `EXP +${xpGain}`, 1400);
    // 大量掉落
    spawnPickup("crate", state.boss.x, state.boss.y);
    if (chance(0.6)) spawnPickup("shield", state.boss.x - 20, state.boss.y);
    state.boss = null;
  }

  // 過關判定：擊殺達標且場上無殭屍且已刷完
  const bossOk = !state.isBossLevel || state.boss === null;
  if (bossOk && state.levelKills >= state.levelGoal && state.spawned >= state.spawnBudget && state.zombies.length === 0) {
    betweenLevels();
  }
}

function findNearestZombie(x, y) {
  let best = null;
  let bestD2 = Infinity;
  for (const z of state.zombies) {
    const d2 = dist2(x, y, z.x, z.y);
    if (d2 < bestD2) {
      bestD2 = d2;
      best = z;
    }
  }
  return best;
}

function petMaxHp(lv) {
  return 46 + lv * 14;
}
function petSpeed(lv) {
  return 300 + lv * 18;
}
function petAggroRange(lv) {
  return 520 + lv * 22;
}
function petDamage(lv) {
  // 少量但更痛：配合「不噴子彈」仍能有效清怪
  return (11 + lv * 4.6) * (0.55 + state.atkMul * 0.35);
}
function petAtkCdMs(lv) {
  return clamp(650 - lv * 30, 320, 650);
}

function damagePet(pet, dmg, srcX = null, srcY = null) {
  if (!pet || pet.hp <= 0) return;
  if (state.t < (pet.invulnUntil ?? 0)) return;
  pet.invulnUntil = state.t + 360;
  pet.hp -= dmg;

  // 小特效（節流）
  if (!fxLowDetail() || chance(0.35)) state.fx.push({ kind: "spark", x: pet.x, y: pet.y, bornAt: state.t, ttlMs: 160 });
  const dk = "petHurt";
  const next = state.sfxNextAt?.[dk] ?? 0;
  if (state.t >= next) {
    state.sfxNextAt[dk] = state.t + 90;
    playTone({ type: "triangle", freq: 520, dur: 0.03, gain: 0.06, slideTo: 360, pan: panAtWorld(pet.x), wet: 0.35 });
  }

  if (pet.hp <= 0) {
    pet.hp = 0;
    spawnBurst(pet.x, pet.y, "rgba(96,165,250,.95)", 14, 520, 320, 3.0);
    if (chance(0.9)) spawnPop(pet.x + rand(-8, 8), pet.y - (pet.r ?? 14) - 10, pick(["我倒了…", "救命！", "嗚嗚！", "GG…"]), "#e7eefc", 680, 1.02);
    const ek = "petDead";
    const nextE = state.sfxNextAt?.[ek] ?? 0;
    if (state.t >= nextE) {
      state.sfxNextAt[ek] = state.t + 140;
      playNoise({ dur: 0.08, gain: 0.06, hp: 650, pan: panAtWorld(pet.x), wet: 0.35 });
      playTone({ type: "sine", freq: 220, dur: 0.08, gain: 0.07, slideTo: 110, pan: panAtWorld(pet.x), wet: 0.45 });
    }
  }
}

function findPetTarget(pet) {
  // 只在玩家附近一定範圍內主動出擊，避免寵物跑太遠
  const lv = clamp(pet?.level ?? 1, 1, 10);
  const ar = petAggroRange(lv);
  const ar2 = ar * ar;
  const px = state.player.x;
  const py = state.player.y;

  let best = null;
  let bestD2 = Infinity;

  if (state.boss) {
    const b = state.boss;
    if (dist2(px, py, b.x, b.y) <= ar2) {
      const d2 = dist2(pet.x, pet.y, b.x, b.y);
      best = b;
      bestD2 = d2;
    }
  }
  for (const z of state.zombies) {
    if (dist2(px, py, z.x, z.y) > ar2) continue;
    const d2 = dist2(pet.x, pet.y, z.x, z.y);
    if (d2 < bestD2) {
      bestD2 = d2;
      best = z;
    }
  }
  return best;
}

// ---------- 繪製 ----------
function drawGrid() {
  ctx.save();
  ctx.strokeStyle = COLORS.grid;
  ctx.lineWidth = 1;
  const step = 50;
  const cam = state.camera;
  const ox = ((-cam.x + GAME.viewW / 2) % step + step) % step;
  const oy = ((-cam.y + GAME.viewH / 2) % step + step) % step;
  for (let x = ox; x <= GAME.viewW; x += step) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, GAME.viewH);
    ctx.stroke();
  }
  for (let y = oy; y <= GAME.viewH; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(GAME.viewW, y + 0.5);
    ctx.stroke();
  }
  ctx.restore();
}

function drawVignette() {
  const g = ctx.createRadialGradient(
    GAME.viewW / 2,
    GAME.viewH / 2,
    120,
    GAME.viewW / 2,
    GAME.viewH / 2,
    Math.max(GAME.viewW, GAME.viewH) * 0.72,
  );
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, COLORS.vignette);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, GAME.viewW, GAME.viewH);
}

// 角色尺寸（畫面呈現）：調大會讓角色更清楚，也更有「存在感」
const SPRITE_SCALE = 3.85;

function charHighDetail() {
  // 混戰時自動降階，避免陰影/細節增加額外負擔
  const nBul = state?.bullets?.length ?? 0;
  const nZ = state?.zombies?.length ?? 0;
  return nBul < PERF.lowDetailBulletsAt * 0.7 && nZ < 24 && state?.fx?.length < PERF.maxFx * 0.65;
}

function drawEntityImage(img, x, y, r, rotation = 0, alpha = 1) {
  // 保留舊 API（給掉落物等不需要方向的圖片用）
  if (!img) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.globalAlpha = alpha;
  const s = r * SPRITE_SCALE;
  ctx.drawImage(img, -s / 2, -s / 2, s, s);
  ctx.restore();
}

function drawEntityImageFlip(img, x, y, r, flipX = false, alpha = 1) {
  // 角色用：不旋轉 2D 圖（避免「貼紙在轉」的怪感），只做左右翻轉
  if (!img) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(flipX ? -1 : 1, 1);
  ctx.globalAlpha = alpha;
  // 輕陰影 + 立體感（高負載時自動關閉）
  if (charHighDetail()) {
    ctx.shadowColor = "rgba(0,0,0,.35)";
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 4;
  }
  const s = r * SPRITE_SCALE;
  ctx.drawImage(img, -s / 2, -s / 2, s, s);
  ctx.restore();
}

function drawFunnyFace(x, y, r, mood, seed = 0.5) {
  // mood: "normal" | "hurt" | "dead"
  const s = r;
  const fx = x;
  const fy = y - s * 0.55; // face area higher
  const eyeDx = s * 0.28;
  const eyeDy = s * 0.10;
  const eyeR = Math.max(1.2, s * 0.10);
  const line = Math.max(2, s * 0.10);
  const k = seed;

  ctx.save();
  ctx.globalAlpha = 0.92;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = "rgba(11,15,23,.85)";
  ctx.fillStyle = "rgba(11,15,23,.85)";
  ctx.lineWidth = line;

  const ex1 = fx - eyeDx;
  const ex2 = fx + eyeDx;
  const ey = fy - eyeDy;

  if (mood === "normal") {
    // two dot eyes + smile, with tiny variation
    ctx.beginPath();
    ctx.arc(ex1, ey, eyeR * (0.85 + k * 0.35), 0, Math.PI * 2);
    ctx.arc(ex2, ey, eyeR * (0.85 + (1 - k) * 0.35), 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    const smile = (k > 0.5 ? 1 : -1) * 0.12;
    ctx.arc(fx, fy + s * 0.12, s * 0.22, Math.PI * (0.12 + smile), Math.PI * (0.88 - smile));
    ctx.stroke();
  } else if (mood === "hurt") {
    // spiral / X eyes + O mouth (funny)
    if (k > 0.5) {
      // spiral eyes
      for (const ex of [ex1, ex2]) {
        ctx.beginPath();
        const rr = s * 0.18;
        for (let i = 0; i < 10; i++) {
          const t = i / 10;
          const a = t * Math.PI * 3.2;
          const rad = rr * (1 - t);
          const px = ex + Math.cos(a) * rad;
          const py = ey + Math.sin(a) * rad;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.stroke();
      }
    } else {
      // X eyes
      for (const ex of [ex1, ex2]) {
        ctx.beginPath();
        ctx.moveTo(ex - eyeR * 1.4, ey - eyeR * 1.2);
        ctx.lineTo(ex + eyeR * 1.4, ey + eyeR * 1.2);
        ctx.moveTo(ex + eyeR * 1.4, ey - eyeR * 1.2);
        ctx.lineTo(ex - eyeR * 1.4, ey + eyeR * 1.2);
        ctx.stroke();
      }
    }
    // O mouth
    ctx.beginPath();
    ctx.arc(fx, fy + s * 0.18, s * 0.14, 0, Math.PI * 2);
    ctx.stroke();
  } else if (mood === "dead") {
    // dead: X eyes + tongue
    for (const ex of [ex1, ex2]) {
      ctx.beginPath();
      ctx.moveTo(ex - eyeR * 1.5, ey - eyeR * 1.2);
      ctx.lineTo(ex + eyeR * 1.5, ey + eyeR * 1.2);
      ctx.moveTo(ex + eyeR * 1.5, ey - eyeR * 1.2);
      ctx.lineTo(ex - eyeR * 1.5, ey + eyeR * 1.2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(fx, fy + s * 0.10, s * 0.20, 0, Math.PI);
    ctx.stroke();
    // tongue (pink)
    ctx.save();
    ctx.fillStyle = "rgba(251,113,133,.90)";
    ctx.strokeStyle = "rgba(11,15,23,.55)";
    ctx.lineWidth = Math.max(1.6, line * 0.8);
    roundRect(fx - s * 0.09, fy + s * 0.18, s * 0.18, s * 0.18, s * 0.08);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

function drawDamageGrime(sx, sy, r, hpT, seed = 0.5) {
  // 更「真實」一點：低血量時加血跡/髒汙（混戰時自動關閉）
  if (!charHighDetail()) return;
  if (hpT >= 0.75) return;
  const t = clamp((0.75 - hpT) / 0.75, 0, 1);
  const s = Math.max(6, r * 0.55);
  const dx = (seed * 2 - 1) * s * 0.35;
  const dy = (0.5 - seed) * s * 0.25;
  ctx.save();
  ctx.globalAlpha = 0.10 + 0.28 * t;
  ctx.fillStyle = "rgba(239,68,68,.55)";
  ctx.beginPath();
  ctx.ellipse(sx + dx - s * 0.15, sy + dy - s * 0.10, s * 0.35, s * 0.22, 0.6, 0, Math.PI * 2);
  ctx.ellipse(sx + dx + s * 0.25, sy + dy + s * 0.12, s * 0.28, s * 0.18, -0.3, 0, Math.PI * 2);
  ctx.fill();
  // soot
  ctx.globalAlpha = 0.06 + 0.14 * t;
  ctx.fillStyle = "rgba(0,0,0,.8)";
  ctx.beginPath();
  ctx.ellipse(sx - dx * 0.6, sy + dy * 1.2, s * 0.42, s * 0.28, 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawLasers() {
  if (!state.lasers?.length) return;
  const t = state.t;
  const p = state.player;

  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  for (const l of state.lasers) {
    if (t < l.bornAt || t >= l.expiresAt) continue;
    const age = (t - l.bornAt) / 1000;
    const beams = l.beams || 1;
    const flick = 0.85 + 0.15 * Math.sin(t * 0.03 + l.length * 0.01);
    const w = (l.width ?? 10) * flick;
    const len = l.length ?? 280;
    const glow = l.glow ?? 18;
    const col = l.color ?? "#a78bfa";
    const core = l.core ?? "#ffffff";

    for (let i = 0; i < beams; i++) {
      const ang = (l.baseAngle ?? 0) + age * (l.rotSpeed ?? 0) + (i / beams) * Math.PI * 2;
      const ax = p.x;
      const ay = p.y;
      const bx = p.x + Math.cos(ang) * len;
      const by = p.y + Math.sin(ang) * len;
      const a = worldToScreen(ax, ay);
      const b = worldToScreen(bx, by);
      if (!screenInView(a.x, a.y, 220) && !screenInView(b.x, b.y, 220)) continue;

      // outer glow
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.strokeStyle = col;
      ctx.lineWidth = w + glow;
      ctx.shadowColor = col;
      ctx.shadowBlur = glow * 1.2;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.restore();

      // mid glow
      ctx.save();
      ctx.globalAlpha = 0.42;
      ctx.strokeStyle = col;
      ctx.lineWidth = w + glow * 0.35;
      ctx.shadowColor = col;
      ctx.shadowBlur = glow * 0.8;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.restore();

      // core
      ctx.save();
      ctx.globalAlpha = 0.95;
      ctx.strokeStyle = core;
      ctx.lineWidth = Math.max(2, w * 0.36);
      ctx.shadowColor = core;
      ctx.shadowBlur = glow * 0.35;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.restore();
}

function drawNovas() {
  if (!state.novas?.length) return;
  const t = state.t;
  const thick = 34;

  ctx.save();
  ctx.globalCompositeOperation = "lighter";

  for (const n of state.novas) {
    if (t < (n.bornAt ?? t)) continue;
    const s = worldToScreen(n.x, n.y);
    const r = n.r ?? 0;
    if (!screenInView(s.x, s.y, r + 120)) continue;
    const maxR = n.maxR ?? (r + 1);
    const life = clamp(r / Math.max(1, maxR), 0, 1);
    const col = n.color ?? "#38bdf8";
    const alpha = (1 - life) * 0.55;

    // soft inner haze
    const innerR = r - thick * 0.55;
    ctx.save();
    ctx.globalAlpha = alpha * 0.25;
    ctx.fillStyle = col;
    ctx.shadowColor = col;
    ctx.shadowBlur = 22;
    // Canvas arc() 不接受負半徑：波剛出生時 r 可能很小，內圈要做保護
    if (innerR > 0.5) {
      ctx.beginPath();
      ctx.arc(s.x, s.y, innerR, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // ring glow
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = col;
    ctx.lineWidth = thick * 0.85;
    ctx.shadowColor = col;
    ctx.shadowBlur = 26;
    ctx.beginPath();
    ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // ring core
    ctx.save();
    ctx.globalAlpha = alpha * 0.85;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 3;
    ctx.shadowColor = "#ffffff";
    ctx.shadowBlur = 10;
    ctx.beginPath();
    ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

function drawBar(x, y, w, h, t, fill, bg = COLORS.hpBg) {
  ctx.save();
  ctx.fillStyle = bg;
  roundRect(x, y, w, h, 6);
  ctx.fill();
  const ww = Math.max(0, Math.floor(w * clamp(t, 0, 1)));
  ctx.fillStyle = fill;
  roundRect(x, y, ww, h, 6);
  ctx.fill();
  ctx.restore();
}

function roundRect(x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function draw() {
  // 背景
  ctx.clearRect(0, 0, GAME.viewW, GAME.viewH);
  ctx.fillStyle = "#0a0f18";
  ctx.fillRect(0, 0, GAME.viewW, GAME.viewH);
  drawGrid();

  // 障礙物（牆/石塊）
  for (const o of state.obstacles) {
    const s = worldToScreen(o.x, o.y);
    if (!screenInView(s.x, s.y) && !screenInView(s.x + o.w, s.y + o.h)) continue;
    ctx.save();
    ctx.fillStyle = "rgba(255,255,255,.05)";
    ctx.strokeStyle = "rgba(245,158,11,.22)";
    ctx.lineWidth = 2;
    roundRect(s.x, s.y, o.w, o.h, 14);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // 屍體動畫（死亡幀）
  for (const c of state.corpses) {
    const s = worldToScreen(c.x, c.y);
    if (!screenInView(s.x, s.y, 180)) continue;
    const base = c.base ?? "zombie";
    const frames = animFramesAvailable(base, "dead", 3) || 0;
    const age = state.t - c.bornAt;
    const a = clamp(1 - age / (c.ttlMs ?? 900), 0, 1);
    if (frames > 0) {
      const idx = Math.min(frames - 1, Math.floor((age / (c.ttlMs ?? 900)) * frames));
      const img = getSpriteImage(base, "dead", idx);
      drawEntityImage(img, s.x, s.y, c.r, 0, a);
    } else {
      // 新敵人可能沒有 dead 幀：退回用 base 圖淡出（避免屍體瞬間消失）
      const img = images?.[base] ?? images?.zombie;
      drawEntityImage(img, s.x, s.y, c.r, 0, a * 0.9);
    }
  }

  // 掉落物
  for (const it of state.pickups) {
    const kind = PICKUP_TYPES[it.kind];
    const img = images?.[kind.img];
    const age = (state.t - it.bornAt) / 1000;
    const bob = Math.sin(age * 4 + it.bob) * 4;
    const fade = state.t - it.bornAt > it.ttlMs - 1200 ? clamp((it.ttlMs - (state.t - it.bornAt)) / 1200, 0, 1) : 1;
    const s = worldToScreen(it.x, it.y + bob);
    drawEntityImage(img, s.x, s.y, it.r, 0, fade);
  }

  // 雷射/擴散波（更華麗的能量效果）
  drawLasers();
  drawNovas();

  // 子彈
  ctx.save();
  const nBul = state.bullets.length;
  const lowDetail = nBul >= PERF.lowDetailBulletsAt;
  const midDetail = !lowDetail && nBul >= Math.floor(PERF.lowDetailBulletsAt * 0.72);
  for (const b of state.bullets) {
    const s = worldToScreen(b.x, b.y);
    if (!screenInView(s.x, s.y)) continue;
    const col = b.color ?? (b.from === "pet" ? "#93c5fd" : "#e7eefc");
    const glow = b.glow ?? 10;
    if (lowDetail || midDetail) {
      ctx.globalAlpha = 0.85;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(s.x, s.y, b.r ?? 4, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      ctx.shadowColor = col;
      ctx.shadowBlur = glow;
      // tail
      if (b.trail) {
        const backX = s.x - (b.vx ?? 0) * 0.010;
        const backY = s.y - (b.vy ?? 0) * 0.010;
        ctx.globalAlpha = 0.35;
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(1.5, (b.r ?? 4) * 1.2);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(backX, backY);
        ctx.lineTo(s.x, s.y);
        ctx.stroke();
      }
      // glow orb
      ctx.globalAlpha = 0.9;
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(s.x, s.y, (b.r ?? 4) + 0.6, 0, Math.PI * 2);
      ctx.fill();
      // core
      ctx.globalAlpha = 0.95;
      ctx.shadowBlur = glow * 0.35;
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(s.x, s.y, Math.max(1.4, (b.r ?? 4) * 0.55), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
  ctx.restore();

  // 殭屍
  for (const z of state.zombies) {
    const base = z.imgKey ?? "zombie";
    const s = worldToScreen(z.x, z.y);
    if (!screenInView(s.x, s.y, 160)) continue;
    const walkFrames = animFramesAvailable(base, "walk", 4) || 0;
    const idx = walkFrames ? animFrameIndex(state.t, Math.min(10, 4 + z.speed / 40), walkFrames, z.faceSeed ?? 0.5) : 0;
    let img = walkFrames ? getSpriteImage(base, "walk", idx) : (images?.[base] ?? images?.zombie);
    // 受傷動畫優先
    const hurt = state.t - (z.lastHitAt ?? 0) < 170;
    const hurtFrames = animFramesAvailable(base, "hurt", 2) || 0;
    if (hurt && hurtFrames) {
      const hi = animFrameIndex(state.t - (z.lastHitAt ?? 0), 16, hurtFrames, z.faceSeed ?? 0.5);
      img = getSpriteImage(base, "hurt", hi);
    }
    const flip = state.player.x < z.x; // 目標在左邊就朝左
    const bob = Math.sin(z.wobble * 8) * 2.2; // 不旋轉，改成輕微上下擺動
    drawEntityImageFlip(img, s.x, s.y + bob, z.r, flip, 1);
    drawDamageGrime(s.x, s.y + bob, z.r, z.hp / z.maxHp, z.faceSeed ?? 0.5);
    // 缺 hurt 幀時才用表情覆蓋
    if (hurt && !hurtFrames) drawFunnyFace(s.x, s.y, z.r, "hurt", z.faceSeed ?? 0.5);

    // 血條
    const t = z.hp / z.maxHp;
    const fill = t < 0.35 ? COLORS.hpDanger : COLORS.hpFill;
    drawBar(s.x - 22, s.y - z.r - 16, 44, 8, t, fill);
  }

  // 魔王（更大血條 + 上方 Boss UI）
  if (state.boss) {
    const b = state.boss;
    const s = worldToScreen(b.x, b.y);
    const img = images?.[b.imgKey ?? "boss"] ?? images?.boss;
    const flip = state.player.x < b.x;
    const bob = Math.sin(b.wobble * 6) * 3.4;
    drawEntityImageFlip(img, s.x, s.y + bob, b.r, flip, 1);
    drawDamageGrime(s.x, s.y + bob, b.r, b.hp / b.maxHp, 0.8);
    // Boss 受傷表情更浮誇
    const hurt = state.t - (b.lastHitAt ?? 0) < 220;
    if (hurt) drawFunnyFace(s.x, s.y, b.r, "hurt", 0.8);
    drawBar(s.x - 58, s.y - b.r - 18, 116, 10, b.hp / b.maxHp, "#ef4444");

    ctx.save();
    const ww = 520;
    const x = GAME.viewW / 2 - ww / 2;
    const y = 92;
    ctx.globalAlpha = 0.95;
    drawBar(x, y, ww, 14, b.hp / b.maxHp, "#ef4444", "rgba(0,0,0,.45)");
    ctx.fillStyle = COLORS.text;
    ctx.font = "12px " + getComputedStyle(document.documentElement).getPropertyValue("--mono");
    ctx.textAlign = "center";
    ctx.fillText(`魔王 HP ${Math.ceil(b.hp)}/${Math.ceil(b.maxHp)}`, GAME.viewW / 2, y - 6);
    ctx.restore();
  }

  // 玩家
  {
    const p = state.player;
    const ps = worldToScreen(p.x, p.y);
    const flicker = state.t < p.invulnUntil ? 0.55 + 0.45 * Math.sin(state.t * 0.06) : 1;
    // 讓升等外觀更早看得到
    const tier = state.playerLevel >= 7 ? 3 : state.playerLevel >= 4 ? 2 : 1;
    const base = tier === 3 ? "player3" : tier === 2 ? "player2" : "player";
    const dead = p.hp <= 0 || state.phase === "dead";
    const hurt = !dead && state.t < p.invulnUntil;
    const moving = Math.hypot(p.lastMoveX ?? 0, p.lastMoveY ?? 0) > 0.2 && state.phase === "running";
    const walkFrames = animFramesAvailable(base, "walk", 6) || animFramesAvailable(base, "walk", 4) || 0;
    const hurtFrames = animFramesAvailable(base, "hurt", 2) || 0;
    const deadFrames = animFramesAvailable(base, "dead", 3) || 0;
    let playerImg = images?.[base] ?? images?.player;
    if (dead && deadFrames) {
      const idx = animFrameIndex(state.t, 6, deadFrames, 0.1);
      playerImg = getSpriteImage(base, "dead", idx);
    } else if (hurt && hurtFrames) {
      const idx = animFrameIndex(state.t, 16, hurtFrames, 0.2);
      playerImg = getSpriteImage(base, "hurt", idx);
    } else if (walkFrames) {
      const idx = animFrameIndex(state.t, moving ? 10 : 5, walkFrames, 0.33);
      playerImg = getSpriteImage(base, "walk", idx);
    }
    // 升等外觀：多一圈光暈
    if (tier >= 2) {
      ctx.save();
      ctx.globalAlpha = 0.10;
      ctx.fillStyle = tier === 3 ? "#22c55e" : "#a78bfa";
      ctx.beginPath();
      ctx.arc(ps.x, ps.y, p.r + (tier === 3 ? 24 : 20), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    const flip = (p.lastMoveX ?? 1) < 0;
    const bob = moving ? (Math.sin(state.t * 0.018) * 1.8) : 0;
    drawEntityImageFlip(playerImg, ps.x, ps.y + bob, p.r, flip, flicker);
    drawDamageGrime(ps.x, ps.y + bob, p.r, p.hp / p.maxHp, 0.65);
    // 玩家表情：受傷/護盾/死亡（搞笑）
    if (dead && !deadFrames) drawFunnyFace(ps.x, ps.y, p.r, "dead", 0.65);
    else if (hurt && !hurtFrames) drawFunnyFace(ps.x, ps.y, p.r, "hurt", 0.35);
    else if (!dead && !hurt && !walkFrames) drawFunnyFace(ps.x, ps.y, p.r, "normal", 0.55);

    // 護盾泡泡
    const s = state.shield;
    if (s.hp > 0) {
      const t = clamp(s.hp / s.max, 0, 1);
      ctx.save();
      ctx.globalAlpha = 0.10 + 0.18 * t;
      ctx.strokeStyle = "#7dd3fc";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(ps.x, ps.y, p.r + 16, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 0.06 + 0.10 * t;
      ctx.fillStyle = "#38bdf8";
      ctx.beginPath();
      ctx.arc(ps.x, ps.y, p.r + 16, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 玩家血條（頭上）
    const t = p.hp / p.maxHp;
    const fill = t < 0.35 ? COLORS.hpDanger : COLORS.hpFill;
    drawBar(ps.x - 46, ps.y - p.r - 22, 92, 10, t, fill);
    ctx.save();
    ctx.fillStyle = COLORS.text;
    ctx.font = "12px " + getComputedStyle(document.documentElement).getPropertyValue("--mono");
    ctx.textAlign = "center";
    ctx.fillText(`${Math.ceil(p.hp)}/${p.maxHp}`, ps.x, ps.y - p.r - 25);
    ctx.restore();
  }

  // 特效
  for (const f of state.fx) {
    if (!f || typeof f !== "object") continue;
    const ttl = f.ttlMs ?? 1;
    const born = f.bornAt ?? state.t;
    const t = clamp((state.t - born) / ttl, 0, 1);
    if (f.kind === "muzzle") {
      ctx.save();
      const s = worldToScreen(f.x, f.y);
      ctx.translate(s.x, s.y);
      ctx.rotate(f.a);
      ctx.globalAlpha = 1 - t;
      ctx.fillStyle = "#fbbf24";
      roundRect(-2, -2, 18, 4, 3);
      ctx.fill();
      ctx.restore();
    } else if (f.kind === "petMuzzle") {
      // legacy：寵物已改成近戰，不再發射子彈
      continue;
    } else if (f.kind === "spark") {
      ctx.save();
      const s = worldToScreen(f.x, f.y);
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(s.x, s.y, lerp(2, 12, t), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (f.kind === "claw") {
      // 跟班近戰揮爪弧光
      ctx.save();
      const s = worldToScreen(f.x, f.y);
      const a = f.a ?? 0;
      const sz = f.size ?? 34;
      ctx.translate(s.x, s.y);
      ctx.rotate(a);
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = (1 - t) * 0.95;
      ctx.strokeStyle = "rgba(147,197,253,.9)";
      ctx.lineWidth = lerp(4.5, 2.0, t);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(0, 0, lerp(sz * 0.65, sz * 0.95, t), -0.75, 0.35);
      ctx.stroke();
      ctx.globalAlpha = (1 - t) * 0.35;
      ctx.strokeStyle = "rgba(255,255,255,.9)";
      ctx.lineWidth = lerp(2.2, 1.2, t);
      ctx.beginPath();
      ctx.arc(0, 0, lerp(sz * 0.55, sz * 0.85, t), -0.70, 0.20);
      ctx.stroke();
      ctx.restore();
    } else if (f.kind === "hit") {
      ctx.save();
      const s = worldToScreen(f.x, f.y);
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle = "#ef4444";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(s.x, s.y, lerp(10, 28, t), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (f.kind === "shieldHit") {
      ctx.save();
      const s = worldToScreen(f.x, f.y);
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle = "#7dd3fc";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(s.x, s.y, lerp(14, 34, t), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (f.kind === "explosion") {
      ctx.save();
      const s = worldToScreen(f.x, f.y);
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle = "#f59e0b";
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(s.x, s.y, lerp(10, f.radius ?? 120, t), 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 0.12 * (1 - t);
      ctx.fillStyle = "#fbbf24";
      ctx.beginPath();
      ctx.arc(s.x, s.y, lerp(8, (f.radius ?? 120) * 0.85, t), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (f.kind === "ring") {
      ctx.save();
      const s = worldToScreen(f.x, f.y);
      ctx.globalAlpha = (1 - t) * 0.9;
      ctx.strokeStyle = f.color ?? "rgba(99,102,241,.55)";
      ctx.lineWidth = lerp(2.0, 6.0, t);
      ctx.beginPath();
      ctx.arc(s.x, s.y, lerp(f.r0 ?? 20, f.r1 ?? 80, t), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (f.kind === "flash") {
      ctx.save();
      const s = worldToScreen(f.x, f.y);
      ctx.globalAlpha = (1 - t) * (f.a ?? 0.8);
      ctx.fillStyle = "rgba(255,255,255,.35)";
      ctx.beginPath();
      ctx.arc(s.x, s.y, lerp(12, 70, t), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (f.kind === "burst") {
      ctx.save();
      const s = worldToScreen(f.x, f.y);
      ctx.globalCompositeOperation = "lighter";
      const n = f.n ?? 14;
      const sp = f.speed ?? 320;
      const sz = f.size ?? 3.2;
      const col = f.color ?? "rgba(34,197,94,.9)";
      for (let i = 0; i < n; i++) {
        const h1 = hash01(i, f.seed ?? 1);
        const h2 = hash01(i + 31, f.seed ?? 1);
        const a = (i / n) * Math.PI * 2 + h2 * 0.35;
        const v = sp * (0.35 + h1 * 0.85);
        const px = s.x + Math.cos(a) * v * t;
        const py = s.y + Math.sin(a) * v * t;
        ctx.globalAlpha = (1 - t) * (0.9 - h2 * 0.25);
        ctx.fillStyle = col;
        ctx.shadowColor = col;
        ctx.shadowBlur = 14;
        ctx.beginPath();
        ctx.arc(px, py, lerp(sz, 0.2, t) * (0.8 + h1 * 0.7), 0, Math.PI * 2);
        ctx.fill();
        // core spark
        ctx.globalAlpha = (1 - t) * 0.85;
        ctx.shadowBlur = 8;
        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.arc(px, py, Math.max(0.7, (sz * 0.45) * (0.7 + h2)), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    } else if (f.kind === "pop") {
      ctx.save();
      const s = worldToScreen(f.x, f.y);
      const a = (1 - t);
      const wob = Math.sin((state.t - (f.bornAt ?? state.t)) * 0.03) * 2.2;
      const sc = (f.scale ?? 1) * (t < 0.2 ? lerp(0.6, 1.12, t / 0.2) : lerp(1.12, 1.0, (t - 0.2) / 0.8));
      ctx.translate(s.x, s.y - lerp(0, 18, t));
      ctx.scale(sc, sc);
      ctx.globalAlpha = a;
      ctx.font = "900 18px " + getComputedStyle(document.documentElement).getPropertyValue("--sans");
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const text = String(f.text ?? "");
      const w = ctx.measureText(text).width + 18;
      const h = 28;
      // bubble
      ctx.fillStyle = "rgba(15,22,36,.78)";
      ctx.strokeStyle = f.color ?? "#e7eefc";
      ctx.lineWidth = 2.5;
      ctx.shadowColor = f.color ?? "#e7eefc";
      ctx.shadowBlur = 14;
      roundRect(-w / 2, -h / 2 + wob, w, h, 12);
      ctx.fill();
      ctx.stroke();
      // text
      ctx.shadowBlur = 0;
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "rgba(0,0,0,.55)";
      ctx.lineWidth = 4;
      ctx.strokeText(text, 0, wob);
      ctx.fillText(text, 0, wob);
      ctx.restore();
    } else if (f.kind === "text") {
      ctx.save();
      const s = worldToScreen(f.x, f.y);
      ctx.globalAlpha = 1 - t;
      ctx.fillStyle = f.color ?? COLORS.text;
      ctx.font = "14px " + getComputedStyle(document.documentElement).getPropertyValue("--mono");
      ctx.textAlign = "center";
      ctx.fillText(f.text, s.x, s.y - lerp(0, 18, t));
      ctx.restore();
    }
  }

  // 寵物（畫在玩家上層，子彈已在前面）
  if (state.pets.length) {
    for (const pet of state.pets) {
      const s = worldToScreen(pet.x, pet.y);
      if (!screenInView(s.x, s.y, 140)) continue;
      const lv = clamp(pet.level ?? 1, 1, 10);
      const flip = (pet.x - state.player.x) < 0;
      const hurt = state.t < (pet.invulnUntil ?? 0);
      const attacking = state.t < (pet.attackingUntil ?? 0);

      let img = images?.pet;
      const attackFrames = animFramesAvailable("pet", "attack", 3) || 0;
      const hurtFrames = animFramesAvailable("pet", "hurt", 2) || 0;
      if (attacking && attackFrames) {
        const idx = animFrameIndex(Math.max(0, 180 - ((pet.attackingUntil ?? state.t) - state.t)), 18, attackFrames, 0.2);
        img = getSpriteImage("pet", "attack", idx);
      } else if (hurt && hurtFrames) {
        const idx = animFrameIndex(state.t, 16, hurtFrames, 0.3);
        img = getSpriteImage("pet", "hurt", idx);
      }
      const a = hurt ? 0.72 + 0.28 * Math.sin(state.t * 0.08) : 1;
      drawEntityImageFlip(img, s.x, s.y, (pet.r ?? 14) + lv * 0.15, flip, a);
    }
  }


  // 瞄準線
  if (state.phase === "running") {
    const p = state.player;
    const ps = worldToScreen(p.x, p.y);
    const a = p.facing;
    ctx.save();
    ctx.globalAlpha = 0.25;
    ctx.strokeStyle = "#e7eefc";
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 8]);
    ctx.beginPath();
    ctx.moveTo(ps.x + Math.cos(a) * 18, ps.y + Math.sin(a) * 18);
    ctx.lineTo(ps.x + Math.cos(a) * 240, ps.y + Math.sin(a) * 240);
    ctx.stroke();
    ctx.restore();
  }

  drawVignette();

  // 關卡提示 Banner
  if (state.banner) {
    const t = clamp((state.t - state.banner.bornAt) / state.banner.ttlMs, 0, 1);
    const fade = t < 0.15 ? t / 0.15 : t > 0.85 ? (1 - t) / 0.15 : 1;
    const y = 28 + (1 - fade) * -10;
    ctx.save();
    ctx.globalAlpha = 0.92 * fade;
    ctx.fillStyle = "rgba(16,24,39,.85)";
    ctx.strokeStyle = "rgba(255,255,255,.10)";
    ctx.lineWidth = 1;
    const w = 420;
    const x = GAME.viewW / 2 - w / 2;
    roundRect(x, y, w, 54, 16);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = COLORS.text;
    ctx.textAlign = "center";
    ctx.font = "18px " + getComputedStyle(document.documentElement).getPropertyValue("--sans");
    ctx.fillText(state.banner.text, GAME.viewW / 2, y + 24);
    if (state.banner.subText) {
      ctx.fillStyle = COLORS.muted;
      ctx.font = "12px " + getComputedStyle(document.documentElement).getPropertyValue("--mono");
      ctx.fillText(state.banner.subText, GAME.viewW / 2, y + 42);
    }
    ctx.restore();
    if (state.t - state.banner.bornAt >= state.banner.ttlMs) state.banner = null;
  }

  // 角落提示
  ctx.save();
  ctx.fillStyle = COLORS.muted;
  ctx.font = "12px " + getComputedStyle(document.documentElement).getPropertyValue("--mono");
  ctx.textAlign = "left";
  const pid = primaryWeaponId();
  const cnt = weaponCount();
  const extra = Math.max(0, cnt - 1);
  const total = WEAPON_POOL.length;
  const st = weaponStack(pid);
  const totalStacks = weaponTotalStacks();
  ctx.fillText(
    `自動攻擊｜${weaponName(pid)} Lv.${weaponLevel(pid)}${st > 1 ? ` x${st}` : ""}${extra ? ` (+${extra})` : ""}｜${cnt}/${total} 種攻擊｜總堆疊 ${totalStacks}｜瞄準 ${state.aimMode === "auto" ? "自動" : "方向"}｜護盾 ${Math.ceil(state.shield.hp)}/${state.shield.max}｜跟班 ${state.pets.length}/5`,
    12,
    GAME.viewH - 14,
  );
  ctx.restore();
}

// ---------- 主迴圈 ----------
let last = now();
let tickStarted = false;
function ensureTick() {
  if (tickStarted) return;
  tickStarted = true;
  // 避免第一次 dt 爆大
  last = now();
  requestAnimationFrame(tick);
}
function tick() {
  const t = now();
  const dt = clamp(t - last, 0, 45);
  last = t;

  update(dt);
  draw();

  requestAnimationFrame(tick);
}

// ---------- 輸入 ----------
window.addEventListener("keydown", async (e) => {
  let k = e.key.toLowerCase();
  // 方向鍵也支援移動（等同 WASD）
  if (k === "arrowup") k = "w";
  if (k === "arrowdown") k = "s";
  if (k === "arrowleft") k = "a";
  if (k === "arrowright") k = "d";
  if (["enter", "f", "p", "w", "a", "s", "d"].includes(k)) e.preventDefault();

  // P：暫停/繼續
  if (k === "p") {
    if (state.phase === "running") setPaused(true);
    else if (state.phase === "paused") setPaused(false);
    return;
  }

  // Enter：開始 / 下一關 / 重開
  if (k === "enter") {
    if (state.phase === "menu") {
      ensureTick();
      await audioUnlock();
      startLevel(1);
    }
    else if (state.phase === "dead") {
      ensureTick();
      await audioUnlock();
      resetRun();
      ui.overlay.querySelector(".title").textContent = "操作";
      ui.overlay.querySelector(".note").textContent =
        "掉落道具：紅十字補血、護盾晶片充能護盾、武器箱升級/解鎖武器（每把 10 級）、寵物核心增加/升級跟班（最多 5 隻、每隻 10 級）。";
      ui.btnStart.textContent = "開始遊戲";
      startLevel(1);
    }
    return;
  }

  // F：切換瞄準模式（自動 / 方向）
  if (k === "f") {
    state.aimMode = state.aimMode === "auto" ? "move" : "auto";
    if (state.phase === "running") {
      setObjective(`第 ${state.level} 關：擊殺 ${state.levelGoal} 隻殭屍過關（${state.aimMode === "auto" ? "自動鎖定" : "移動方向"}）。`);
      state.fx.push({
        kind: "text",
        x: state.player.x,
        y: state.player.y - 24,
        text: `瞄準：${state.aimMode === "auto" ? "自動鎖定" : "移動方向"}`,
        color: "#e7eefc",
        bornAt: state.t,
        ttlMs: 900,
      });
    }
    return;
  }

  input.keys.add(k);
});
window.addEventListener("keyup", (e) => {
  let k = e.key.toLowerCase();
  if (k === "arrowup") k = "w";
  if (k === "arrowdown") k = "s";
  if (k === "arrowleft") k = "a";
  if (k === "arrowright") k = "d";
  input.keys.delete(k);
});

// 不使用滑鼠瞄準/射擊（純鍵盤）

ui.btnStart?.addEventListener("click", async () => {
  ensureTick();
  if (state.phase === "menu") {
    await audioUnlock();
    startLevel(1);
  }
  else if (state.phase === "paused") setPaused(false);
  else if (state.phase === "dead") {
    await audioUnlock();
    resetRun();
    startLevel(1);
  } else if (state.phase === "running") {
    // no-op
  }
});

ui.btnPause?.addEventListener("click", () => {
  if (state.phase === "running") setPaused(true);
  else if (state.phase === "paused") setPaused(false);
});

// ---------- 啟動 ----------
async function boot() {
  // 先啟動主迴圈：素材可以在背景載入，避免「按開始但畫面卡住」
  ensureTick();
  // 預設讀取外部圖庫（assets/*.svg）；若有缺圖則回退內嵌 ASSETS
  // 自動加上 walk sprite frames
  const files = { ...ASSET_FILES };
  const spriteBases = [
    "player",
    "player2",
    "player3",
    "zombie",
    "zombie2",
    "zombie3",
    "zombieFast",
    "zombieFast2",
    "zombieFast3",
    "zombieTank",
    "zombieTank2",
    "zombieTank3",
    "zombieElite",
    "zombieElite2",
    "pet",
    // 新敵人（目前只有 base 圖，若之後補幀可直接生效）
    "bandit",
    "bandit2",
    "bandit3",
    "cultist",
    "cultist2",
    "vampire",
    "vampire2",
    "demon",
    "demon2",
    "beastWolf",
    "beastBoar",
    "ogre",
  ];
  for (const b of spriteBases) {
    const walkFrames = b.startsWith("player") ? 6 : 4;
    for (let i = 0; i < walkFrames; i++) files[spriteKey(b, "walk", i)] = spritePath(b, "walk", i);
    for (let i = 0; i < 2; i++) files[spriteKey(b, "hurt", i)] = spritePath(b, "hurt", i);
    for (let i = 0; i < 3; i++) files[spriteKey(b, "dead", i)] = spritePath(b, "dead", i);
  }
  // 寵物攻擊幀（機器貓咪揮爪）
  for (let i = 0; i < 3; i++) files[spriteKey("pet", "attack", i)] = spritePath("pet", "attack", i);

  images = await loadImages(files);
  const missing = Object.keys(ASSET_FILES).filter((k) => !images?.[k]);
  if (missing.length) {
    console.warn("[assets] missing:", missing);
    const fallback = await loadImages(Object.fromEntries(missing.map((k) => [k, ASSETS[k]])));
    images = { ...images, ...fallback };
  }
  syncHud();
  // 若玩家已經開始（running），不要再把 overlay 強制打開
  setOverlayVisible(state.phase !== "running");
}

boot();


