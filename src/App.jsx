import React, { useState, useEffect, useRef } from "react";

/*
  FLY THE ECONOMY
  A real time balloon flight game for the careers fair stall. One iPad, one
  player, one lever. Fly the economy as far as you can.

  HOW THE ECONOMICS BECOMES THE PHYSICS
  · ALTITUDE is inflation. The glowing green lane in the sky is the 2%
    target corridor. The red ceiling is hyperinflation: linger up there and
    the balloon POPS. The frozen ground is deflation: drag along it and the
    economy stalls and CRASHES.
  · THE LEVER is Bank Rate. Cutting the rate adds hot air and the balloon
    climbs. Raising the rate cools it and the balloon sinks. The lever works
    with a genuine LAG of about a second, because that is how monetary
    policy works: you feel the delay in your hands.
  · SPEED is economic growth, and DISTANCE is your score. Cutting rates
    gives a burst of speed, but the biggest speed bonus comes from staying
    inside the corridor. The game mechanically proves the Bank's core idea:
    stable prices are how an economy travels furthest.
  · GUSTS are economic shocks: booms, supply shocks, crashes, deflation
    scares. They arrive with a warning, and they escalate until the run
    ends. The MONEY PRINTER (QE) is a smooth ramping blast of lift with
    three charges, ready at any moment: fire it wisely, because a boost
    while already hot pushes you towards the pop. Milestone flags mark each
    year flown, and the dotted 2% line pays a bullseye speed bonus.

  Physics constants were tuned so that: corridor cruising at a neutral rate
  is the fastest sustainable flight, max heat outside the corridor is
  slower than corridor cruising, a slammed lever can pop or crash you in
  roughly six seconds (with a two second grace warning either way), and
  escalating gusts end every flight eventually. Distance in miles to one
  decimal place makes tied scores practically impossible.

  Leaderboard is held in memory for the session. For a permanent stall
  leaderboard, wire the top scores to simple storage on deployment.

  LifeSmart Education. British English. No minus signs ever shown on screen.
*/

/* ============================== DESIGN TOKENS ============================== */
const NAVY = "#081527";
const NAVY_2 = "#0F2440";
const NAVY_3 = "#1A3A63";
const GREEN = "#17C37B";
const WHITE = "#FFFFFF";
const MIST = "#A9BCD8";
const AMBER = "#F2B33D";
const ROSE = "#F05A73";
const SKY = "#4FB3FF";

/* ============================== GAME CONSTANTS ============================== */
const RATE_MIN = 0.25;
const RATE_MAX = 8.0;
const NEUTRAL = 3.0;
const INFL_MIN = -1.2;
const INFL_MAX = 11.5;
const CORRIDOR_LO = 1.0;
const CORRIDOR_HI = 3.0;
const POP_LINE = 9.0;
const CRASH_LINE = -0.5;
const GRACE = 3.0;             // seconds of warning before pop or crash
const RATE_LAG = 0.4;          // seconds for the lever to bite: quick, but not instant
const LIFT_K = 0.52;           // climb per second per point of rate gap: pronounced, visible movement
const PULL_K = 0.12;           // gentle pull of expectations towards 2
const SPEED_BASE = 30;
const SPEED_RATE_K = 6;
const CORRIDOR_BONUS = 22;
const BULLSEYE_BONUS = 8;
const BULL_BAND = 0.4;
const SPEED_MIN = 6;
const MILE_PER_YEAR = 25;

const SHOCK_TYPES = [
  { key: "supply", label: "SUPPLY SHOCK", emoji: "🚢", gi: 1.15, gs: -6,
    phrase: "Prices up, speed down", caption: "prices up, speed down" },
  { key: "crash", label: "GLOBAL CRASH", emoji: "🚨", gi: -1.25, gs: -9,
    phrase: "Spending stops. Prices will FALL", caption: "spending has stopped!" },
  { key: "confidence", label: "GOOD MOOD WAVE", emoji: "🎉", gi: 0.35, gs: 12,
    phrase: "Free speed, then heat", caption: "free speed, heat building" },
  { key: "deflation", label: "DEFLATION SCARE", emoji: "🥶", gi: -1.05, gs: -4,
    phrase: "Prices about to FALL", caption: "prices falling!" },
];
const SHOCK_WARN = 5.0;
const SHOCK_LEN = 6.5;
/* The first event lands at 8 seconds so nobody is left waiting, then events
   arrive every 13 seconds shrinking slowly to 9.5. Each lasts 6.5 seconds and
   ramps in and out over 1.6, so impacts feel like weather, not teleports. */
const HIT_TIMES = (() => { const a = [8, 20, 33]; let g = 13, t = 33; for (let i = 0; i < 80; i++) { t += g; a.push(t); g = Math.max(9.5, g - 0.35); } return a; })();
const hitTimeFor = (n) => HIT_TIMES[Math.min(n, HIT_TIMES.length - 1)];
const magFor = (n, hitTime) => (n === 0 ? 0.7 : n === 1 ? 0.9 : 1 + Math.max(0, hitTime - 33) / 34);
const typeFor = (n) => (n === 0 ? OPENING_SHOCK : SHOCK_TYPES[(n - 1) % SHOCK_TYPES.length]);
const OPENING_SHOCK = { key: "first", label: "SHOPPING SPREE", emoji: "🛍️", gi: 0.95, gs: 4,
  phrase: "Everyone spending. Prices about to RISE", caption: "prices rising fast!" };

const QE_CHARGES = 3;
const QE_LIFT = 1.1;           // the printer is always ready: three charges, fire whenever
const QE_TAIL = 3.0;           // seconds of tailwind after firing

const TITLES = [
  { min: 90, title: "The Steady Hand", line: "A legendary flight. The Bank of England would like a word about your availability." },
  { min: 58, title: "A Safe Pair of Hands", line: "Calm through the gusts. The economy travelled in style." },
  { min: 32, title: "The Promising Deputy", line: "A respectable journey with the odd heart stopping wobble." },
  { min: 14, title: "The Committee Trainee", line: "The economy survived you. Briefly." },
  { min: 0, title: "The Wrecking Ball", line: "The pound would like to speak to the manager." },
];

/* Piecewise screen mapping: gives the 2% lane a fat band in the middle of the
   sky and compresses the extremes, so the safe zone sits high and movements
   read clearly. Returns fraction from the top of the sky for an inflation. */
const SKY_POINTS = [[-1.2, 1.0], [1.0, 0.72], [3.0, 0.40], [9.0, 0.10], [11.5, 0.0]];
function skyFrac(v) {
  const c = Math.max(-1.2, Math.min(11.5, v));
  for (let i = 0; i < SKY_POINTS.length - 1; i++) {
    const [a, fa] = SKY_POINTS[i];
    const [b, fb] = SKY_POINTS[i + 1];
    if (c >= a && c <= b) return fa + ((c - a) / (b - a)) * (fb - fa);
  }
  return 0;
}

/* ============================== HELPERS ============================== */
function fmtInfl(v) { return v < 0 ? `${Math.abs(v).toFixed(1)}% deflation` : `${v.toFixed(1)}%`; }
function fmtRate(v) { return `${v.toFixed(2)}%`; }
function fmtGrowth(speed) {
  const g = (speed - SPEED_BASE) / 11;
  return g >= 0 ? `▲ ${g.toFixed(1)}%` : `▼ ${Math.abs(g).toFixed(1)}%`;
}
function fmt1(v) { return (Math.round(v * 10) / 10).toFixed(1); }

const FONT_CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,400..800&family=Schibsted+Grotesk:wght@400..900&family=Hanken+Grotesk:wght@300..800&display=swap');
  * { box-sizing: border-box; margin: 0; padding: 0; }
  @keyframes flFadeUp { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: translateY(0); } }
  @keyframes flPop { 0% { transform: scale(0.82); opacity: 0; } 70% { transform: scale(1.05); } 100% { transform: scale(1); opacity: 1; } }
  @keyframes flPulse { 0%,100% { transform: scale(1); } 50% { transform: scale(1.05); } }
  @keyframes flBob { 0%,100% { transform: translateY(0); } 50% { transform: translateY(10px); } }
  @keyframes flBlink { 0%,100% { opacity: 1; } 50% { opacity: 0.3; } }
  @keyframes flStamp { 0% { transform: scale(2.2) rotate(7deg); opacity: 0; } 60% { transform: scale(0.96) rotate(358deg); opacity: 1; } 100% { transform: scale(1) rotate(359deg); opacity: 1; } }
  @keyframes flRain { 0% { transform: translate3d(0, 0, 0) rotate(0deg); opacity: 0; } 8% { opacity: 1; } 100% { transform: translate3d(46px, 108vh, 0) rotate(328deg); opacity: 0.85; } }
  @keyframes flConfetti { 0% { transform: translateY(0) rotate(0deg); opacity: 1; } 100% { transform: translateY(105vh) rotate(320deg); opacity: 0.9; } }
  @keyframes flBurst { 0% { transform: scale(0.3); opacity: 1; } 100% { transform: scale(2.6); opacity: 0; } }
  @keyframes flToast { 0% { transform: translateY(18px); opacity: 0; } 12% { transform: translateY(0); opacity: 1; } 85% { opacity: 1; } 100% { opacity: 0; } }
  @keyframes flWobbleSprite { 0%,100% { transform: rotate(355deg); } 50% { transform: rotate(5deg); } }
  @keyframes flTwinkle { 0%,100% { opacity: 0.2; transform: scale(0.7); } 50% { opacity: 1; transform: scale(1.15); } }
  @keyframes flFlame { 0%,100% { transform: scaleY(1); opacity: 0.85; } 50% { transform: scaleY(1.5); opacity: 1; } }
  .fl-fade { animation: flFadeUp 0.45s ease both; }
  .fl-pop { animation: flPop 0.4s ease both; }
  .fl-btn { cursor: pointer; border: none; font-family: 'Schibsted Grotesk', sans-serif; transition: transform 0.1s ease, filter 0.1s ease; -webkit-tap-highlight-color: transparent; user-select: none; }
  .fl-btn:active:not(:disabled) { transform: scale(0.93); }
  @media (prefers-reduced-motion: reduce) { .fl-fade, .fl-pop { animation: none; } }
`;

/* ============================== BALLOON SPRITE ============================== */
function BalloonSprite({ infl, wobble, size = 92 }) {
  /* Wobble runs as a CSS animation so it stays smooth regardless of React render rate */
  const hot = infl > 6.5;
  const warm = infl > CORRIDOR_HI && infl <= 6.5;
  const cold = infl < CORRIDOR_LO;
  const frozen = infl < 0;
  const body = frozen ? SKY : cold ? "#8FD3FF" : infl <= CORRIDOR_HI ? GREEN : warm ? AMBER : ROSE;
  const mouth = hot ? "M 74 122 Q 100 148 126 122" :
    infl >= CORRIDOR_LO && infl <= CORRIDOR_HI ? "M 74 124 Q 100 146 126 124" :
    cold ? "M 78 132 L 122 132" :
    "M 76 130 Q 100 120 124 130";
  const eyeR = hot ? 11 : 8;
  return (
    <div style={{
      width: size, height: size * 1.28,
      animation: wobble ? "flWobbleSprite 0.6s ease-in-out infinite" : "none",
    }}>
      <svg viewBox="0 0 200 285" width={size} height={size * 1.28} role="img" aria-label={`Balloon at ${fmtInfl(infl)}`}>
        <ellipse cx="100" cy="114" rx="90" ry="108" fill={body} />
        <ellipse cx="70" cy="70" rx="23" ry="32" fill={WHITE} opacity="0.28" />
        <circle cx="72" cy="98" r={eyeR} fill={NAVY} />
        <circle cx="128" cy="98" r={eyeR} fill={NAVY} />
        {hot && <circle cx="158" cy="64" r="7" fill={SKY} opacity="0.9" />}
        {frozen && <text x="144" y="58" fontSize="26">❄️</text>}
        <path d={mouth} stroke={NAVY} strokeWidth="7" fill="none" strokeLinecap="round" />
        <path d="M 76 216 L 84 244 L 116 244 L 124 216" stroke={body} strokeWidth="4" fill="none" opacity="0.75" />
        <rect x="82" y="242" width="36" height="26" rx="6" fill="#B07B3E" stroke="#7A5227" strokeWidth="3" />
      </svg>
    </div>
  );
}

/* ============================== PARTICLES ============================== */
function Particles({ kind, count = 24 }) {
  const glyphs = kind === "money" ? ["💷", "💷", "🪙"] : ["🎉", "🎊", "⭐", "🟩", "🟨"];
  return (
    <div aria-hidden style={{ position: "fixed", inset: 0, pointerEvents: "none", overflow: "hidden", zIndex: 60 }}>
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} style={{
          position: "absolute", top: "0vh", left: `${(i * 37) % 100}%`, fontSize: 18 + ((i * 13) % 16),
          animation: kind === "money"
            ? `flRain ${2.0 + ((i * 7) % 12) / 9}s cubic-bezier(0.45, 0.05, 0.85, 0.5) ${(i % 11) * 0.09}s both`
            : `flConfetti ${1.7 + ((i * 7) % 10) / 8}s linear ${(i % 9) * 0.12}s both`,
        }}>{glyphs[i % glyphs.length]}</div>
      ))}
    </div>
  );
}

/* ============================== MAIN COMPONENT ============================== */
export default function FlyTheEconomy() {
  const [screen, setScreen] = useState("attract"); // attract | tutorial | fly | results | initials | board
  const [, setFrame] = useState(0);                 // render tick
  const [initials, setInitials] = useState("");
  const [board, setBoard] = useState([
    { name: "MPC", score: 89.9 }, { name: "BOE", score: 52.6 }, { name: "LSE", score: 25.3 },
  ]);
  const h = useRef(null); // hangar practice physics
  const [qeFlash, setQeFlash] = useState(false);

  /* All live physics lives in a ref so the loop never fights React state.
     Fast moving visuals (balloon, wind, scenery, ruler) are driven by direct
     DOM writes at full frame rate; React re-renders are throttled to ~8fps
     for text and banners, so the flight stays butter smooth. */
  const g = useRef(null);
  const rafRef = useRef(null);
  const lastRef = useRef(0);
  const renderAcc = useRef(0);
  const flyBalloon = useRef(null);
  const flyWind = useRef(null);
  const flyScenery = useRef(null);
  const flyRuler = useRef(null);
  const flyLabels = useRef(null);
  const hgBalloon = useRef(null);
  const hgWind = useRef(null);
  const SKY_H = Math.max(470, (typeof window !== "undefined" ? window.innerHeight : 900) - 310);
  const MINI_H = Math.max(300, (typeof window !== "undefined" ? window.innerHeight : 900) - 470);

  function freshGame() {
    return {
      t: 0, infl: 2.2, rate: NEUTRAL, effRate: NEUTRAL,
      speed: SPEED_BASE, dist: 0, windX: 0,
      popT: 0, crashT: 0, over: null, // over: {cause, dist, years}
      qeCharges: QE_CHARGES, qeTail: 0, qeLiftT: 0,
      shockIx: 0, shock: null, // {type, until, mag}
      warning: null,           // {type, at, mag}
      peakInfl: 2.2, minInfl: 2.2, corridorTime: 0, laneT: 0, bestLane: 0, celebrateUntil: 0,
      lastYear: 0, toast: null, // {text, until}
      paused: false, lesson: null, lessonSeen: { spree: false, fall: false, qe: false, danger: false },
    };
  }

  /* The flight loop */
  useEffect(() => {
    if (screen !== "fly") return undefined;
    lastRef.current = performance.now();
    const tick = (now) => {
      const st = g.current;
      if (!st || st.over) { setFrame((f) => f + 1); return; }
      let dt = Math.min(0.05, (now - lastRef.current) / 1000);
      lastRef.current = now;

      /* Teaching pop ups: the game pauses, the lesson lands, the flight resumes */
      if (st.paused) { setFrame((f) => f + 1); rafRef.current = requestAnimationFrame(tick); return; }
      st.t += dt;

      /* Shock scheduling */
      const nextHit = hitTimeFor(st.shockIx);
      if (!st.shock && !st.warning && st.t >= nextHit - SHOCK_WARN) {
        st.warning = { type: typeFor(st.shockIx), at: nextHit, mag: magFor(st.shockIx, nextHit) };
        if (st.shockIx === 0 && !st.lessonSeen.spree) { st.paused = true; st.lesson = "spree"; }
        else if (st.warning.type.gi < 0 && !st.lessonSeen.fall) { st.paused = true; st.lesson = "fall"; }
      }
      if (st.warning && st.t >= st.warning.at) {
        st.shock = { type: st.warning.type, until: st.warning.at + SHOCK_LEN, mag: st.warning.mag, start: st.warning.at };
        st.warning = null;
        st.shockIx += 1;
      }
      if (st.shock && st.t >= st.shock.until) st.shock = null;

      /* Gusts, damped by the microphone */
      let gi = 0, gs = 0;
      if (st.shock) {
        const env = Math.min(1, (st.t - st.shock.start) / 1.6) * Math.min(1, (st.shock.until - st.t) / 1.6);
        gi = st.shock.type.gi * st.shock.mag * env;
        gs = st.shock.type.gs * (0.6 + 0.4 * st.shock.mag) * env;
      }
      if (st.qeTail > 0) { gs += 10; st.qeTail -= dt; }

      /* The lever bites with a lag: monetary policy in your hands */
      st.effRate += (st.rate - st.effRate) * Math.min(1, dt / RATE_LAG);

      /* Altitude is inflation */
      let dInfl = (NEUTRAL - st.effRate) * LIFT_K + PULL_K * (2 - st.infl) + gi;
      if (st.infl < 0.8) dInfl += 0.45 * (0.8 - st.infl); // cold air cushion near the ground
      if (st.infl > 7.5) dInfl -= 0.15 * (st.infl - 7.5); // thin air braking near the ceiling
      if (st.qeLiftT > 0) { dInfl += QE_LIFT / 1.2; st.qeLiftT -= dt; } // the money printer boost, smoothly
      st.infl = Math.max(INFL_MIN, Math.min(INFL_MAX, st.infl + dInfl * dt));
      if (st.dispInfl === undefined) st.dispInfl = st.infl;
      st.dispInfl += (st.infl - st.dispInfl) * Math.min(1, dt / 0.14);
      st.peakInfl = Math.max(st.peakInfl, st.infl);
      st.minInfl = Math.min(st.minInfl, st.infl);

      /* Speed is growth; the corridor is where economies travel fastest */
      const inCorridor = st.infl >= CORRIDOR_LO && st.infl <= CORRIDOR_HI;
      if (inCorridor) { st.corridorTime += dt; st.laneT += dt; st.bestLane = Math.max(st.bestLane, st.laneT); } else st.laneT = 0;
      const bull = Math.abs(st.infl - 2) <= BULL_BAND ? BULLSEYE_BONUS : 0;
      st.speed = Math.max(SPEED_MIN, SPEED_BASE + (NEUTRAL - st.effRate) * SPEED_RATE_K + (inCorridor ? CORRIDOR_BONUS : 0) + bull + gs);
      st.dist += st.speed * dt / 60;
      st.windX += st.speed * dt;

      /* Milestone years */
      const year = Math.floor(st.dist / MILE_PER_YEAR);
      if (year > st.lastYear) {
        st.lastYear = year;
        st.toast = { text: `🏁 YEAR ${year} COMPLETE · ${Math.round(st.dist)} miles flown`, until: st.t + 2.6 };
        st.celebrateUntil = st.t + 1.6;
      }
      if (st.toast && st.t > st.toast.until) st.toast = null;

      /* Pop and crash, each with a grace window */
      if (st.infl >= POP_LINE) st.popT += dt; else st.popT = 0;
      if (st.infl <= CRASH_LINE) st.crashT += dt; else st.crashT = 0;
      if (st.popT >= GRACE && !st.over) { st.over = { cause: "pop", dist: st.dist, years: st.lastYear }; setTimeout(() => setScreen("results"), 1100); }
      if (st.crashT >= GRACE && !st.over) { st.over = { cause: "crash", dist: st.dist, years: st.lastYear }; setTimeout(() => setScreen("results"), 1100); }
      const dangerNow = st.popT > 0 || st.crashT > 0;
      if (dangerNow && !st.lessonSeen.danger && !st.over) { st.paused = true; st.lesson = "danger"; }
      if (st.prevDanger && !dangerNow && !st.over) { st.toast = { text: "😅 SAVED IT! Nice flying, Governor", until: st.t + 2.2 }; st.celebrateUntil = st.t + 1.2; }
      st.prevDanger = dangerNow;

      /* Full frame rate imperative updates for everything that moves.
         Transforms only: no layout or repaint thrash. */
      if (flyBalloon.current) flyBalloon.current.style.transform = `translate3d(0, ${(skyFrac(st.dispInfl) * SKY_H - 66).toFixed(1)}px, 0)`;
      if (flyWind.current) flyWind.current.style.backgroundPositionX = `${-st.windX * 2.2}px`;
      if (flyScenery.current) flyScenery.current.style.backgroundPositionX = `${-(st.dist * 60) % 620}px`;
      if (flyRuler.current) flyRuler.current.style.backgroundPositionX = `calc(26% + ${-((st.dist % 1) * 60)}px)`;
      if (flyLabels.current) flyLabels.current.style.transform = `translateX(${-st.dist * 60}px)`;

      /* Throttled React renders for text, banners and buttons */
      renderAcc.current += dt;
      if (renderAcc.current >= 0.12 || st.over) { renderAcc.current = 0; setFrame((f) => f + 1); }
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [screen]);

  /* Hangar practice loop: same physics, no shocks, no death */
  useEffect(() => {
    if (screen !== "hangar") return undefined;
    h.current = { t: 0, infl: 2.2, rate: NEUTRAL, effRate: NEUTRAL, windX: 0, speed: SPEED_BASE, triedCut: false, triedRaise: false, zoneT: 0, zoneDone: false, qeDone: false, qeCoolUntil: 0, qeLiftT: 0 };
    lastRef.current = performance.now();
    let raf;
    const tick = (now) => {
      const st = h.current;
      let dt = Math.min(0.05, (now - lastRef.current) / 1000);
      lastRef.current = now;
      st.t += dt;
      st.effRate += (st.rate - st.effRate) * Math.min(1, dt / RATE_LAG);
      let gi = 0;

      /* The drill is only complete once they CATCH it: back above the lane's lower edge */
      /* Sandbox pull is extra weak so the balloon holds where you put it */
      let dInfl = (NEUTRAL - st.effRate) * LIFT_K + 0.05 * (2 - st.infl) + gi;
      if (st.qeLiftT > 0) { dInfl += QE_LIFT / 1.2; st.qeLiftT -= dt; }
      st.infl = Math.max(0.1, Math.min(8.9, st.infl + dInfl * dt));
      if (st.dispInfl === undefined) st.dispInfl = st.infl;
      st.dispInfl += (st.infl - st.dispInfl) * Math.min(1, dt / 0.14);
      const inC = st.infl >= CORRIDOR_LO && st.infl <= CORRIDOR_HI;
      const bull = Math.abs(st.infl - 2) <= BULL_BAND ? BULLSEYE_BONUS : 0;
      st.speed = Math.max(SPEED_MIN, SPEED_BASE + (NEUTRAL - st.effRate) * SPEED_RATE_K + (inC ? CORRIDOR_BONUS : 0) + bull);
      st.windX += st.speed * dt;
      if (st.rate <= 2.0) st.triedCut = true;
      if (st.triedCut && st.rate >= 4.0) st.triedRaise = true;
      if (st.triedCut && st.triedRaise && !st.zoneDone) {
        if (inC) st.zoneT += dt; else st.zoneT = Math.max(0, st.zoneT - dt * 0.5);
        if (st.zoneT >= 1.0) st.zoneDone = true;
      }
      if (hgBalloon.current) hgBalloon.current.style.transform = `translate3d(0, ${(skyFrac(st.dispInfl) * MINI_H - 52).toFixed(1)}px, 0)`;
      if (hgWind.current) hgWind.current.style.backgroundPositionX = `${-st.windX * 2.2}px`;
      renderAcc.current += dt;
      if (renderAcc.current >= 0.12) { renderAcc.current = 0; setFrame((f) => f + 1); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [screen]);

  const hangarNudge = (delta) => {
    const st = h.current;
    if (!st) return;
    st.rate = Math.max(RATE_MIN, Math.min(RATE_MAX, Math.round((st.rate + delta) * 4) / 4));
  };
  const hangarSkip = () => {
    const st = h.current;
    if (!st) return;
    st.triedCut = true; st.triedRaise = true; st.zoneDone = true; st.qeDone = true;
  };
  const hangarQE = () => {
    const st = h.current;
    if (!st || (st.qeCoolUntil && st.t < st.qeCoolUntil)) return;
    st.qeLiftT = 1.4; // ramps up smoothly, a lift not a jolt
    st.qeDone = true;
    st.qeCoolUntil = st.t + 1.8;
    setQeFlash(true);
    setTimeout(() => setQeFlash(false), 2000);
  };

  const launch = () => {
    g.current = freshGame();
    setInitials("");
    setScreen("fly");
  };
  const nudgeRate = (delta) => {
    const st = g.current;
    if (!st || st.over) return;
    st.rate = Math.max(RATE_MIN, Math.min(RATE_MAX, Math.round((st.rate + delta) * 4) / 4));
  };
  const setRateFromLever = (v) => {
    const st = g.current;
    if (!st || st.over) return;
    st.rate = Math.max(RATE_MIN, Math.min(RATE_MAX, Math.round(v * 4) / 4));
  };
  const fireQE = () => {
    /* First press pauses for the QE lesson, right after the boost begins */
    const st = g.current;
    if (!st || st.over || st.qeCharges <= 0) return;
    st.qeCharges -= 1;
    st.qeLiftT = 1.2; // the boost ramps in over 1.2 seconds: a lift, not a jolt
    st.qeTail = QE_TAIL;
    st.toast = { text: "🖨️ BRRRR! The balloon SURGES!", until: st.t + 2.6 };
    if (!st.lessonSeen.qe) { st.paused = true; st.lesson = "qe"; }
    setQeFlash(true);
    setTimeout(() => setQeFlash(false), 2200);
  };
  const submitInitials = () => {
    const name = (initials || "GOV").padEnd(3, "·").slice(0, 3);
    const score = Math.round(g.current.over.dist * 10) / 10;
    setBoard((b) => [...b, { name, score }].sort((x, y) => y.score - x.score).slice(0, 8));
    setScreen("board");
  };

  const shell = (children) => (
    <div style={{
      minHeight: "100vh", color: WHITE, fontFamily: "'Hanken Grotesk', sans-serif",
      background: `radial-gradient(1100px 620px at 70% 0%, ${NAVY_2} 0%, ${NAVY} 60%)`,
      padding: "clamp(10px, 2.2vw, 26px)", display: "flex", flexDirection: "column",
    }}>
      <style>{FONT_CSS}</style>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div style={{ width: 34, height: 34, borderRadius: 9, background: GREEN, color: NAVY, display: "flex", alignItems: "center", justifyContent: "center", fontFamily: "'Bricolage Grotesque', sans-serif", fontWeight: 800, fontSize: 17 }}>£</div>
          <div>
            <div style={{ fontFamily: "'Schibsted Grotesk', sans-serif", fontWeight: 800, fontSize: 14.5, letterSpacing: 2 }}>FLY THE ECONOMY</div>
            <div style={{ fontSize: 10.5, color: MIST }}>LifeSmart × Bank of England Museum · fair stall demo</div>
          </div>
        </div>
        {["results", "initials", "board", "hangar"].includes(screen) && (
          <button className="fl-btn" onClick={() => setScreen("attract")} style={{ background: "transparent", color: MIST, border: `1px solid ${NAVY_3}`, borderRadius: 10, padding: "6px 12px", fontSize: 12.5 }}>Reset</button>
        )}
      </div>
      <div style={{ flex: 1, display: "flex", flexDirection: "column", width: "100%", maxWidth: 950, margin: "0 auto" }}>{children}</div>
    </div>
  );

  /* ------------------------------ ATTRACT ------------------------------ */
  if (screen === "attract") {
    return shell(
      <div className="fl-fade" style={{ margin: "auto", textAlign: "center", width: "100%" }}>
        <h1 style={{ fontFamily: "'Bricolage Grotesque', sans-serif", fontWeight: 800, fontSize: "clamp(38px, 8vw, 70px)", lineHeight: 0.96, marginBottom: 6 }}>
          FLY the<br /><span style={{ color: GREEN }}>economy</span>
        </h1>
        <div style={{ animation: "flBob 2.6s ease-in-out infinite", display: "inline-block", margin: "6px 0" }}>
          <BalloonSprite infl={2} size={120} />
        </div>
        <p style={{ color: MIST, fontSize: 17.5, maxWidth: 460, margin: "4px auto 20px", lineHeight: 1.55 }}>
          Keep the balloon in the <b style={{ color: GREEN }}>green lane</b>.<br />Fly further than <b style={{ color: AMBER }}>{fmt1(board[0].score)} miles</b>!
        </p>
        <button className="fl-btn" onClick={() => { h.current = null; setScreen("hangar"); }} style={{
          background: GREEN, color: NAVY, borderRadius: 20, padding: "22px 52px",
          fontSize: 26, fontWeight: 800, animation: "flPulse 1.7s infinite", boxShadow: `0 0 40px ${GREEN}66`,
        }}>TAP TO FLY</button>
        <div style={{ marginTop: 20 }}>
          <div style={{ fontSize: 12, color: MIST, letterSpacing: 2, textTransform: "uppercase", marginBottom: 8 }}>Today's longest flights</div>
          <div style={{ display: "flex", gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
            {board.slice(0, 3).map((b, i) => (
              <div key={i} style={{ background: NAVY_2, border: `1px solid ${i === 0 ? AMBER : NAVY_3}`, borderRadius: 12, padding: "8px 15px", fontFamily: "'Schibsted Grotesk', sans-serif", fontWeight: 800, fontSize: 14.5 }}>
                <span style={{ marginRight: 6 }}>{["🥇", "🥈", "🥉"][i]}</span>{b.name} · {fmt1(b.score)} mi
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  /* ------------------------------ FLIGHT SCHOOL (guided, one instruction at a time) ------------------------------ */
  if (screen === "hangar") {
    const st = h.current || { infl: 2.2, rate: NEUTRAL, effRate: NEUTRAL, windX: 0, speed: SPEED_BASE, triedCut: false, triedRaise: false, zoneT: 0, zoneDone: false, qeDone: false };
    const miniH = MINI_H;
    const yFor = (v) => skyFrac(v) * miniH;
    const inC = st.infl >= CORRIDOR_LO && st.infl <= CORRIDOR_HI;
    const step = !st.triedCut ? 1 : !st.zoneDone ? 2 : !st.qeDone ? 3 : 4;
    const ready = step === 4;
    const STEPS = {
      1: { big: "Tap ⬆ UP a few times", sub: "The interest rate is the price of borrowing. CUT it: loans get cheap, people spend, prices heat up, the balloon rises. (The balloon takes a second to feel it: the famous lag.)" },
      2: { big: "Now tap ⬇ DOWN until the balloon really sinks", sub: "RAISE the rate: loans get dear, people save instead of spending, prices cool, the balloon sinks. Ride it down and park in the green lane." },
      3: { big: "Tap the 🖨️ MONEY PRINTER", sub: "QE: the Bank creates brand new money and pushes it in. Emergency fuel for when rate cuts are not enough. Three charges out there." },
      4: { big: "That is everything. Fly!", sub: "Distance is your score. Events arrive with a warning telling you which button to press." },
    };
    const stepInfo = STEPS[step];
    const hiClimb = step === 1;
    const hiDescend = step === 2 && !inC;
    const hiQE = step === 3;
    return shell(
      <div className="fl-fade" style={{ margin: "auto", width: "100%", maxWidth: 760 }}>
        {qeFlash && <Particles kind="money" count={26} />}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6, flexWrap: "wrap", gap: 6 }}>
          <h2 style={{ fontFamily: "'Bricolage Grotesque', sans-serif", fontWeight: 800, fontSize: "clamp(22px, 4.2vw, 32px)" }}>🎈 Flight school</h2>
          <button className="fl-btn" onClick={hangarSkip} style={{ background: "transparent", color: MIST, border: `1px solid ${NAVY_3}`, borderRadius: 10, padding: "7px 13px", fontSize: 12.5, fontWeight: 700 }}>
            Skip · I have flown before
          </button>
        </div>
        {/* ONE instruction at a time */}
        <div className="fl-pop" key={step} style={{ background: NAVY_2, border: `2px solid ${ready ? GREEN : AMBER}`, borderRadius: 15, padding: "11px 15px", marginBottom: 9 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            {!ready && <span style={{ background: AMBER, color: NAVY, fontFamily: "'Schibsted Grotesk', sans-serif", fontWeight: 800, fontSize: 11.5, letterSpacing: 1.5, borderRadius: 8, padding: "4px 9px", whiteSpace: "nowrap" }}>STEP {step} OF 3</span>}
            {ready && <span style={{ background: GREEN, color: NAVY, fontFamily: "'Schibsted Grotesk', sans-serif", fontWeight: 800, fontSize: 11.5, letterSpacing: 1.5, borderRadius: 8, padding: "4px 9px" }}>✓ TRAINED</span>}
            <span style={{ fontFamily: "'Schibsted Grotesk', sans-serif", fontWeight: 800, fontSize: "clamp(15px, 2.6vw, 19px)" }}>{stepInfo.big}</span>
          </div>
          <div style={{ color: MIST, fontSize: 13, lineHeight: 1.5, marginTop: 3 }}>{stepInfo.sub}</div>
          <div style={{ display: "flex", gap: 5, marginTop: 7 }} aria-hidden>
            {[1, 2, 3].map((n) => (
              <div key={n} style={{ width: 24, height: 6, borderRadius: 4, background: step > n || ready ? GREEN : n === step ? AMBER : NAVY_3, transition: "background 0.3s" }} />
            ))}
          </div>
        </div>
        <div style={{ display: "flex", gap: 10 }}>
          <div style={{ position: "relative", flex: 1, height: miniH, borderRadius: 16, overflow: "hidden", background: `linear-gradient(180deg, #2A1030 0%, #14294A 45%, #0E1B31 100%)`, border: `1px solid ${NAVY_3}` }}>
            <div aria-hidden ref={hgWind} style={{
              position: "absolute", inset: 0, opacity: 0.5,
              backgroundImage: `repeating-linear-gradient(90deg, transparent 0 34px, rgba(255,255,255,0.35) 34px 52px, transparent 52px 90px)`,
              backgroundSize: "90px 3px", backgroundRepeat: "repeat",
              backgroundPositionX: `${-st.windX * 2.2}px`,
              maskImage: "repeating-linear-gradient(180deg, transparent 0 34px, black 34px 37px, transparent 37px 78px)",
              WebkitMaskImage: "repeating-linear-gradient(180deg, transparent 0 34px, black 34px 37px, transparent 37px 78px)",
            }} />
            <div style={{ position: "absolute", left: 0, right: 0, top: yFor(CORRIDOR_HI), height: yFor(CORRIDOR_LO) - yFor(CORRIDOR_HI), background: "rgba(23,195,123,0.22)", borderTop: `2.5px dashed ${GREEN}`, borderBottom: `2.5px dashed ${GREEN}`, boxShadow: step === 3 ? `inset 0 0 40px rgba(23,195,123,0.45)` : `inset 0 0 30px rgba(23,195,123,0.25)`, animation: step === 3 ? "flBlink 1.4s infinite" : "none" }}>
              <div style={{ position: "absolute", right: 8, top: 4, fontSize: 13, fontWeight: 800, letterSpacing: 2, color: GREEN }}>THE GREEN LANE · park the balloon here</div>
            </div>
            <div aria-hidden style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 52, pointerEvents: "none", zIndex: 2 }}>
              <div style={{ position: "absolute", top: 6, left: 8, fontSize: 10.5, fontWeight: 800, letterSpacing: 2, color: MIST }}>INFLATION</div>
              {[5, 2, 0].map((v) => (
                <div key={v} style={{ position: "absolute", top: yFor(v) - 9, left: 0, display: "flex", alignItems: "center", gap: 4 }}>
                  <span style={{ fontFamily: "'Schibsted Grotesk', sans-serif", fontWeight: 800, fontSize: v === 2 ? 14 : 12.5, color: v === 2 ? GREEN : MIST, paddingLeft: 8, whiteSpace: "nowrap" }}>{v === 2 ? "🎯 2%" : v + "%"}</span>
                  <span style={{ width: 10, borderTop: `2px solid ${v === 2 ? GREEN : NAVY_3}` }} />
                </div>
              ))}
            </div>
            <div ref={hgBalloon} style={{ position: "absolute", left: "30%", top: 0, transform: `translate3d(0, ${yFor(st.infl) - 52}px, 0)`, willChange: "transform" }}>
              <div style={{ filter: st.qeLiftT > 0 ? `drop-shadow(0 0 18px ${AMBER})` : "none" }}>
                <BalloonSprite infl={st.infl} size={80} />
              </div>
              <div style={{ textAlign: "center", marginTop: 2 }}>
                <span style={{ background: "rgba(8,21,39,0.85)", border: `1.5px solid ${NAVY_3}`, color: WHITE, fontFamily: "'Schibsted Grotesk', sans-serif", fontWeight: 800, fontSize: 12, borderRadius: 8, padding: "2px 8px", whiteSpace: "nowrap" }}>
                  prices {st.infl < 0 ? "FALLING" : "+" + st.infl.toFixed(1) + "%/yr"}
                </span>
              </div>
              {st.qeLiftT > 0 && (
<div aria-hidden style={{ position: "absolute", left: "50%", bottom: 0, transform: "translateX(-50%)", pointerEvents: "none" }}>
                  <div style={{ position: "absolute", left: "50%", bottom: 2, transform: "translateX(-50%)", width: 52, height: 84, borderRadius: "50%", background: `radial-gradient(closest-side at 50% 92%, rgba(242,179,61,0.75) 0%, rgba(242,179,61,0.28) 55%, transparent 78%)`, filter: "blur(2px)" }} />
                  <div style={{ display: "flex", alignItems: "flex-end", gap: 1, position: "relative" }}>
                    <span style={{ fontSize: 17, transformOrigin: "bottom", animation: "flFlame 0.24s infinite" }}>🔥</span>
                    <span style={{ fontSize: 30, transformOrigin: "bottom", animation: "flFlame 0.17s infinite" }}>🔥</span>
                    <span style={{ fontSize: 17, transformOrigin: "bottom", animation: "flFlame 0.28s infinite" }}>🔥</span>
                  </div>
                </div>
              )}
            </div>
            <div style={{ position: "absolute", left: 10, bottom: 8, fontSize: 13, fontWeight: 800, color: WHITE, background: "rgba(8,21,39,0.7)", borderRadius: 8, padding: "5px 10px" }}>
              💨 Speed: <span style={{ color: inC ? GREEN : AMBER }}>{fmtGrowth(st.speed)}</span>
            </div>
            <div style={{ position: "absolute", right: 10, bottom: 8, fontSize: 13, fontWeight: 800, color: WHITE, background: "rgba(8,21,39,0.7)", borderRadius: 8, padding: "5px 10px" }}>
              🎈 Inflation: <span style={{ color: inC ? GREEN : ROSE }}>{fmtInfl(st.infl)}</span>
            </div>
          </div>
          {/* the controls, identical to the flight controls */}
          <div style={{ width: 130, display: "flex", flexDirection: "column", alignItems: "center", gap: 6, background: NAVY_2, border: `1px solid ${NAVY_3}`, borderRadius: 16, padding: "10px 8px" }}>
            <div style={{ fontSize: 10.5, color: MIST, letterSpacing: 1, textTransform: "uppercase", fontWeight: 800, textAlign: "center" }}>Balloon controls</div>
            <button className="fl-btn" aria-label="Cut the rate" onClick={() => hangarNudge(-0.5)} style={{
              width: "100%", padding: "13px 0", borderRadius: 12, fontSize: 16, fontWeight: 800, background: AMBER, color: NAVY,
              boxShadow: hiClimb ? `0 0 20px ${AMBER}` : "none", animation: hiClimb ? "flPulse 0.9s infinite" : "none",
            }}>{hiClimb ? "👉 " : ""}⬆ UP 🔥<div style={{ fontSize: 15.5, fontWeight: 800, marginTop: 3, letterSpacing: 0.5 }}>CUT RATES</div></button>
            <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
              <div aria-hidden style={{ width: 22, height: 84, borderRadius: 8, background: NAVY, border: `1px solid ${NAVY_3}`, position: "relative", overflow: "hidden" }}>
                <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: `${(st.rate / RATE_MAX) * 100}%`, background: `linear-gradient(180deg, ${SKY}, ${AMBER} 55%, ${ROSE})`, transition: "height 0.15s" }} />
                <div style={{ position: "absolute", left: 0, right: 0, bottom: `${(NEUTRAL / RATE_MAX) * 100}%`, borderTop: `2px dashed ${WHITE}`, opacity: 0.6 }} />
              </div>
              <div style={{ textAlign: "left" }}>
                <div style={{ fontSize: 11.5, color: MIST, letterSpacing: 1, textTransform: "uppercase", fontWeight: 800 }}>Bank<br />Rate</div>
                <div style={{ fontFamily: "'Bricolage Grotesque', sans-serif", fontWeight: 800, fontSize: 26 }}>{fmtRate(st.rate)}</div>
                {Math.abs(st.rate - st.effRate) > 0.2 && <div style={{ fontSize: 11.5, color: AMBER, fontWeight: 800, whiteSpace: "nowrap" }}>⏳ reaching balloon…</div>}
              </div>
            </div>
            <button className="fl-btn" aria-label="Raise the rate" onClick={() => hangarNudge(0.5)} style={{
              width: "100%", padding: "13px 0", borderRadius: 12, fontSize: 16, fontWeight: 800, background: SKY, color: NAVY,
              boxShadow: hiDescend ? `0 0 20px ${SKY}` : "none", animation: hiDescend ? "flPulse 0.9s infinite" : "none",
            }}>{hiDescend ? "👉 " : ""}⬇ DOWN ❄️<div style={{ fontSize: 15.5, fontWeight: 800, marginTop: 3, letterSpacing: 0.5 }}>RAISE RATES</div></button>
            <button className="fl-btn" onClick={hangarQE} style={{
              width: "100%", padding: "10px 0", borderRadius: 11, fontSize: 12.5, fontWeight: 800,
              background: AMBER, color: NAVY,
              border: `2.5px solid ${st.qeDone ? GREEN : AMBER}`,
              boxShadow: hiQE ? `0 0 20px ${AMBER}` : `0 0 12px ${AMBER}44`,
              animation: hiQE ? "flPulse 0.9s infinite" : "none",
            }}>{hiQE ? "👉 " : ""}🖨️ MONEY PRINTER<div style={{ fontSize: 12, fontWeight: 800, marginTop: 2 }}>{st.qeDone ? "BRRRR! That is QE" : "tap for a BOOST"}</div></button>
          </div>
        </div>
        <div style={{ textAlign: "center", marginTop: 10 }}>
          <button className="fl-btn" onClick={launch} disabled={!ready} style={{
            background: GREEN, color: NAVY, borderRadius: 18, padding: "17px 46px", fontSize: 21, fontWeight: 800,
            opacity: ready ? 1 : 0.35, animation: ready ? "flPulse 1.6s infinite" : "none",
          }}>{ready ? "🎈 LAUNCH · shocks await" : "Follow the steps to launch"}</button>
        </div>
      </div>
    );
  }

  /* ------------------------------ FLIGHT ------------------------------ */
  if (screen === "fly") {
    const st = g.current;
    const skyH = SKY_H;
    const yFor = (v) => skyFrac(v) * skyH;
    const balloonY = yFor(st.infl) - 66;
    const inCorridor = st.infl >= CORRIDOR_LO && st.infl <= CORRIDOR_HI;
    const bullseye = Math.abs(st.infl - 2) <= BULL_BAND;
    const danger = st.popT > 0 || st.crashT > 0;
    const graceLeft = Math.max(0, GRACE - Math.max(st.popT, st.crashT));
    const printerMoment = !st.over && st.qeCharges > 0 && st.rate <= 0.75 && st.infl < 1.5;
    const scroll = st.dist * 60; // px scrolled for parallax
    return shell(
      <div className="fl-fade" style={{ width: "100%", display: "flex", flexDirection: "column", gap: 8 }}>
        {qeFlash && <Particles kind="money" count={30} />}
        {st.t < st.celebrateUntil && <Particles key={`year${st.lastYear}`} kind="confetti" count={14} />}
        {/* HUD */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8 }}>
          <div style={{ background: NAVY_2, borderRadius: 12, padding: "7px 12px", textAlign: "center" }}>
            <div style={{ fontSize: 12.5, color: MIST, letterSpacing: 1, textTransform: "uppercase" }}>🏁 Distance</div>
            <div style={{ fontFamily: "'Bricolage Grotesque', sans-serif", fontWeight: 800, fontSize: 22, color: AMBER }}>{fmt1(st.dist)} mi</div>
          </div>
          <div style={{ background: NAVY_2, borderRadius: 12, padding: "7px 12px", textAlign: "center", border: `1px solid ${inCorridor ? GREEN : NAVY_3}` }}>
            <div style={{ fontSize: 12.5, color: MIST, letterSpacing: 1, textTransform: "uppercase" }}>🌡️ Inflation</div>
            <div style={{ fontFamily: "'Bricolage Grotesque', sans-serif", fontWeight: 800, fontSize: 22, color: inCorridor ? GREEN : ROSE }}>{fmtInfl(st.infl)}</div>
          </div>
          <div style={{ background: NAVY_2, borderRadius: 12, padding: "7px 12px", textAlign: "center" }}>
            <div style={{ fontSize: 12.5, color: MIST, letterSpacing: 1, textTransform: "uppercase" }}>💨 Growth · your speed</div>
            <div style={{ fontFamily: "'Bricolage Grotesque', sans-serif", fontWeight: 800, fontSize: 22 }}>{fmtGrowth(st.speed)}</div>
          </div>
        </div>

        {/* SKY */}
        <div style={{ display: "flex", gap: 10 }}>
          <div style={{
            position: "relative", flex: 1, height: skyH, borderRadius: 22, overflow: "hidden",
            background: `linear-gradient(180deg, #4A1438 0%, #23305C 32%, #14264A 60%, #0E1B31 100%)`,
            border: `1px solid ${NAVY_3}`,
            boxShadow: "0 18px 50px rgba(0,0,0,0.45)",
          }}>
            {/* starfield in the upper sky */}
            <div aria-hidden style={{
              position: "absolute", inset: 0, opacity: 0.8,
              backgroundImage: `radial-gradient(1.6px 1.6px at 42px 34px, rgba(255,255,255,0.85) 50%, transparent 51%), radial-gradient(1.1px 1.1px at 168px 78px, rgba(255,255,255,0.6) 50%, transparent 51%), radial-gradient(1.3px 1.3px at 258px 22px, rgba(255,255,255,0.7) 50%, transparent 51%), radial-gradient(1px 1px at 348px 96px, rgba(255,255,255,0.5) 50%, transparent 51%)`,
              backgroundSize: "420px 150px",
              maskImage: "linear-gradient(180deg, black 0%, black 22%, transparent 50%)",
              WebkitMaskImage: "linear-gradient(180deg, black 0%, black 22%, transparent 50%)",
            }} />
            {/* the hyperinflation sun */}
            <div aria-hidden style={{
              position: "absolute", top: -46, right: -30, width: 190, height: 190, borderRadius: "50%",
              background: `radial-gradient(circle, ${ROSE} 0%, rgba(240,90,115,0.35) 42%, transparent 70%)`,
              animation: "flPulse 3.2s ease-in-out infinite",
            }} />
            {/* hyperinflation ceiling */}
            <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: yFor(POP_LINE), background: `repeating-linear-gradient(135deg, rgba(240,90,115,0.22) 0 14px, rgba(240,90,115,0.1) 14px 28px)` }}>
              <div style={{ position: "absolute", bottom: 4, left: 60, fontSize: 13, fontWeight: 800, letterSpacing: 2, color: ROSE }}>☀️ TOO HOT · prices racing · POP!</div>
            </div>
            {/* era tint: the sky shifts slightly with every year flown */}
            <div aria-hidden style={{ position: "absolute", inset: 0, pointerEvents: "none", background: ["transparent", "rgba(180,140,255,0.06)", "rgba(79,179,255,0.07)", "rgba(242,179,61,0.06)"][st.lastYear % 4] }} />
            {/* target corridor */}
            <div style={{ position: "absolute", left: 0, right: 0, top: yFor(CORRIDOR_HI), height: yFor(CORRIDOR_LO) - yFor(CORRIDOR_HI), background: "rgba(23,195,123,0.16)", borderTop: `2px dashed ${GREEN}`, borderBottom: `2px dashed ${GREEN}` }}>
              <div style={{ position: "absolute", right: 10, top: 4, fontSize: 13, fontWeight: 800, letterSpacing: 2, color: GREEN }}>THE 2% LANE · prices just right</div>
            </div>
            {/* the bullseye line: ride the dots for extra speed */}
            <div style={{ position: "absolute", left: 0, right: 0, top: yFor(2), borderTop: `3px dotted ${AMBER}`, opacity: 0.95 }}>
              <div style={{ position: "absolute", right: 10, top: 3, fontSize: 11, fontWeight: 800, letterSpacing: 1.5, color: AMBER }}>🎯 2% TARGET · ride the dots for BONUS speed</div>
            </div>
            {/* deflation ground */}
            <div style={{ position: "absolute", left: 0, right: 0, top: yFor(CRASH_LINE), bottom: 0, background: `repeating-linear-gradient(135deg, rgba(79,179,255,0.25) 0 14px, rgba(79,179,255,0.12) 14px 28px)` }}>
              <div style={{ position: "absolute", top: 4, left: 60, fontSize: 13, fontWeight: 800, letterSpacing: 2, color: SKY }}>🧊 FREEZING · prices falling · stall</div>
            </div>
            {/* wind streaks: speed = growth, visibly faster in the lane */}
            <div aria-hidden ref={flyWind} style={{
              position: "absolute", inset: 0, opacity: 0.45,
              backgroundImage: `repeating-linear-gradient(90deg, transparent 0 34px, rgba(255,255,255,0.35) 34px 52px, transparent 52px 90px)`,
              backgroundSize: "90px 3px", backgroundRepeat: "repeat",
              backgroundPositionX: `${-st.windX * 2.2}px`,
              maskImage: "repeating-linear-gradient(180deg, transparent 0 44px, black 44px 47px, transparent 47px 96px)",
              WebkitMaskImage: "repeating-linear-gradient(180deg, transparent 0 44px, black 44px 47px, transparent 47px 96px)",
            }} />
            {/* parallax scenery */}
            <div aria-hidden ref={flyScenery} style={{
              position: "absolute", left: 0, right: 0, bottom: 30, height: 52, opacity: 0.5,
              backgroundImage: `radial-gradient(60px 40px at 60px 60px, ${NAVY_3} 98%, transparent), radial-gradient(90px 52px at 210px 62px, #14304F 98%, transparent), radial-gradient(70px 44px at 360px 60px, ${NAVY_3} 98%, transparent), radial-gradient(80px 50px at 520px 62px, #14304F 98%, transparent)`,
              backgroundRepeat: "repeat-x", backgroundSize: "620px 60px",
              backgroundPositionX: `${-scroll % 620}px`,
            }} />
            <div aria-hidden style={{ position: "absolute", left: `${100 - ((scroll * 0.4) % 130)}%`, top: 40, fontSize: 26, opacity: 0.5 }}>☁️</div>
            <div aria-hidden style={{ position: "absolute", left: `${100 - ((scroll * 0.6 + 320) % 160)}%`, top: 120, fontSize: 34, opacity: 0.4 }}>☁️</div>
            {/* lane streak: how long you have held the lane */}
            {st.laneT > 3 && !st.over && (
              <div style={{ position: "absolute", right: 10, bottom: 38, fontSize: 13.5, fontWeight: 800, color: AMBER, background: "rgba(8,21,39,0.75)", border: `1px solid ${NAVY_3}`, borderRadius: 9, padding: "6px 11px" }}>
                🔥 Lane streak: {Math.floor(st.laneT)}s
              </div>
            )}
            {/* live growth readout: the wind speed as a number */}
            <div style={{ position: "absolute", left: 10, bottom: 38, fontSize: 14, fontWeight: 800, color: WHITE, background: "rgba(8,21,39,0.75)", borderRadius: 9, padding: "6px 11px", border: `1px solid ${NAVY_3}` }}>
              💨 Growth: <span style={{ color: inCorridor ? GREEN : AMBER }}>{fmtGrowth(st.speed)}</span>
            </div>
            {/* distance ruler: the horizontal axis of the flight */}
            <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 30, background: "rgba(8,21,39,0.78)", borderTop: `1px solid ${NAVY_3}` }}>
              <div aria-hidden ref={flyRuler} style={{
                position: "absolute", inset: 0, opacity: 0.6,
                backgroundImage: `repeating-linear-gradient(90deg, ${MIST} 0 2px, transparent 2px 60px)`,
                backgroundPositionX: `calc(26% + ${-((st.dist % 1) * 60)}px)`,
              }} />
              <div style={{ position: "absolute", inset: 0, left: "26%", overflow: "visible" }}>
                <div ref={flyLabels} style={{ position: "absolute", inset: 0, transform: `translateX(${-st.dist * 60}px)`, willChange: "transform" }}>
                  {Array.from({ length: 16 }).map((_, k) => {
                    const m = (Math.floor(st.dist / 5) - 1 + k) * 5;
                    if (m < 0) return null;
                    return (
                      <div key={m} style={{ position: "absolute", bottom: 3, left: m * 60, transform: "translateX(-50%)", fontSize: 11.5, fontWeight: 800, color: m % 25 === 0 ? AMBER : MIST, whiteSpace: "nowrap" }}>
                        {m % 25 === 0 && m > 0 ? `🏁 ${m} mi · Year ${m / 25}` : `${m} mi`}
                      </div>
                    );
                  })}
                </div>
              </div>
              <div style={{ position: "absolute", bottom: 16, left: "26%", transform: "translateX(-50%)", fontSize: 12, color: GREEN }}>▼</div>
            </div>
            <div aria-hidden style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: 52, pointerEvents: "none", zIndex: 2 }}>
              <div style={{ position: "absolute", top: 6, left: 8, fontSize: 10.5, fontWeight: 800, letterSpacing: 2, color: MIST }}>INFLATION</div>
              {[8, 5, 2, 0].map((v) => (
                <div key={v} style={{ position: "absolute", top: yFor(v) - 9, left: 0, display: "flex", alignItems: "center", gap: 4 }}>
                  <span style={{ fontFamily: "'Schibsted Grotesk', sans-serif", fontWeight: 800, fontSize: v === 2 ? 14 : 12.5, color: v === 2 ? GREEN : MIST, paddingLeft: 8, whiteSpace: "nowrap" }}>{v === 2 ? "🎯 2%" : v + "%"}</span>
                  <span style={{ width: 10, borderTop: `2px solid ${v === 2 ? GREEN : NAVY_3}` }} />
                </div>
              ))}
            </div>
            {/* the balloon: position driven imperatively at full frame rate via transform */}
            <div ref={flyBalloon} style={{ position: "absolute", left: "26%", top: 0, transform: `translate3d(0, ${balloonY}px, 0)`, willChange: "transform" }}>
              <div style={{ filter: st.qeLiftT > 0 ? `drop-shadow(0 0 22px ${AMBER})` : bullseye ? `drop-shadow(0 0 14px ${AMBER})` : "none" }}>
                <BalloonSprite infl={st.infl} wobble={st.infl > 7 || st.infl < 0} size={104} />
              </div>
              <div style={{ textAlign: "center", marginTop: 2 }}>
                <span style={{ background: "rgba(8,21,39,0.85)", border: `1.5px solid ${NAVY_3}`, color: WHITE, fontFamily: "'Schibsted Grotesk', sans-serif", fontWeight: 800, fontSize: 13, borderRadius: 8, padding: "3px 9px", whiteSpace: "nowrap" }}>
                  prices {st.infl < 0 ? "FALLING" : "+" + st.infl.toFixed(1) + "%/yr"}
                </span>
              </div>
              {st.qeLiftT > 0 && (
<div aria-hidden style={{ position: "absolute", left: "50%", bottom: 0, transform: "translateX(-50%)", pointerEvents: "none" }}>
                  <div style={{ position: "absolute", left: "50%", bottom: 2, transform: "translateX(-50%)", width: 52, height: 84, borderRadius: "50%", background: `radial-gradient(closest-side at 50% 92%, rgba(242,179,61,0.75) 0%, rgba(242,179,61,0.28) 55%, transparent 78%)`, filter: "blur(2px)" }} />
                  <div style={{ display: "flex", alignItems: "flex-end", gap: 1, position: "relative" }}>
                    <span style={{ fontSize: 17, transformOrigin: "bottom", animation: "flFlame 0.24s infinite" }}>🔥</span>
                    <span style={{ fontSize: 30, transformOrigin: "bottom", animation: "flFlame 0.17s infinite" }}>🔥</span>
                    <span style={{ fontSize: 17, transformOrigin: "bottom", animation: "flFlame 0.28s infinite" }}>🔥</span>
                  </div>
                </div>
              )}
              {bullseye && [0, 1, 2].map((i) => (
                <div key={i} aria-hidden style={{ position: "absolute", left: (i + 1) * -26, top: 40 + (i % 2) * 22, fontSize: 15 + i * 2, animation: `flTwinkle ${0.5 + i * 0.15}s ease-in-out infinite` }}>✨</div>
              ))}
            </div>
            {/* next weather chip: what is coming and roughly when */}
            {!st.shock && !st.over && (() => {
              const eta = hitTimeFor(st.shockIx) - st.t;
              if (eta > 20 || st.warning) return null;
              const nt = typeFor(st.shockIx);
              return (
                <div style={{ position: "absolute", top: 10, right: 10, fontSize: 14, fontWeight: 800, color: WHITE, background: "rgba(8,21,39,0.78)", border: `1px solid ${NAVY_3}`, borderRadius: 9, padding: "6px 11px" }}>
                  🌦️ Next weather: {nt.emoji} {nt.label} in ~{Math.max(1, Math.ceil(eta))}s
                </div>
              );
            })()}
            {/* shock warning and hit banners */}
            {st.warning && (
              <div className="fl-pop" style={{ position: "absolute", top: 12, left: 0, right: 0, textAlign: "center", padding: "0 12px" }}>
                <div style={{ display: "inline-block", background: AMBER, color: NAVY, borderRadius: 13, padding: "9px 18px", maxWidth: 560 }}>
                  <div style={{ fontFamily: "'Schibsted Grotesk', sans-serif", fontWeight: 800, fontSize: 19, animation: "flBlink 0.7s infinite" }}>
                    ⚠ {st.warning.type.emoji} {st.warning.type.label} IN {Math.max(0, st.warning.at - st.t).toFixed(0)}s
                  </div>
                  <div style={{ fontSize: 14.5, fontWeight: 800 }}>{st.warning.type.phrase}</div>
                  <div style={{ display: "inline-block", marginTop: 5, background: NAVY, color: WHITE, fontFamily: "'Schibsted Grotesk', sans-serif", fontWeight: 800, fontSize: 16, borderRadius: 10, padding: "5px 14px" }}>
                    YOUR MOVE, GOVERNOR
                  </div>
                </div>
              </div>
            )}
            {st.shock && (
              <div style={{ position: "absolute", top: 12, left: 0, right: 0, textAlign: "center" }}>
                <span style={{ background: ROSE, color: WHITE, fontFamily: "'Schibsted Grotesk', sans-serif", fontWeight: 800, fontSize: 17, padding: "8px 18px", borderRadius: 10, animation: "flStamp 0.4s ease both" }}>
                  {st.shock.type.emoji} {st.shock.type.label} · {st.shock.type.caption}
                </span>
              </div>
            )}
            {danger && !st.over && (
              <div style={{ position: "absolute", top: "44%", left: 0, right: 0, textAlign: "center" }}>
                <span style={{ background: ROSE, color: WHITE, fontFamily: "'Bricolage Grotesque', sans-serif", fontWeight: 800, fontSize: 26, padding: "9px 22px", borderRadius: 12, animation: "flBlink 0.5s infinite" }}>
                  {st.popT > 0 ? `🔥 TOO HOT! TAP ⬇ DOWN! ${graceLeft.toFixed(1)}s` : printerMoment ? `🧊 FREEZING! 🖨️ PRINT MONEY NOW! ${graceLeft.toFixed(1)}s` : `🧊 FREEZING! TAP ⬆ UP! ${graceLeft.toFixed(1)}s`}
                </span>
              </div>
            )}
            {!st.over && danger && (() => {
              const dir = st.popT > 0 ? "⬇" : "⬆";
              const concept = dir === "⬇" ? "cools prices ❄️" : "heats prices 🔥";
              return (
                <div aria-hidden style={{ position: "absolute", right: 14, top: "34%", textAlign: "center", pointerEvents: "none" }}>
                  <div style={{ fontSize: 62, lineHeight: 1, animation: "flPulse 0.7s infinite", filter: "drop-shadow(0 4px 10px rgba(0,0,0,0.55))" }}>{dir}</div>
                  <div style={{ fontSize: 13, fontWeight: 800, color: WHITE, background: "rgba(8,21,39,0.8)", borderRadius: 8, padding: "3px 9px", marginTop: 2 }}>{concept}</div>
                </div>
              );
            })()}
            {st.paused && st.lesson && !st.over && (() => {
              const L = {
                spree: { emoji: "🛍️", title: "A SHOPPING SPREE is coming!", btn: "MY CALL →", lines: ["Everyone is about to spend. Prices will RISE.", "The interest rate is the price of borrowing.", "⬇ DOWN makes borrowing dear: spending slows, prices cool.", "⬆ UP makes it cheap: even more heat.", "Your call, Governor."] },
                fall: { emoji: "📉", title: "Spending is dying", btn: "MY CALL →", lines: ["Prices are about to FALL, and falling prices freeze an economy.", "This is why central banks CUT rates in a slump:", "cheap borrowing tempts people to spend again.", "Your call, Governor."] },
                qe: { emoji: "🖨️", title: "You just printed money", btn: "GOT IT →", lines: ["Its real name is Quantitative Easing.", "The Bank creates brand new money and pushes it into the economy,", "for when cutting rates is not enough. Powerful. Risky if overdone."] },
                danger: { emoji: "🚨", title: "Danger zone!", btn: "GOT IT →", lines: ["Leave the safe sky too long and the flight ends.", "Tap the big arrow, fast!"] },
              }[st.lesson];
              return (
                <div style={{ position: "absolute", inset: 0, background: "rgba(8,21,39,0.82)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 30, padding: 16 }}>
                  <div className="fl-pop" style={{ background: NAVY_2, border: `3px solid ${AMBER}`, borderRadius: 20, padding: "22px 26px", textAlign: "center", maxWidth: 500 }}>
                    <div style={{ fontSize: 46 }}>{L.emoji}</div>
                    <div style={{ fontFamily: "'Bricolage Grotesque', sans-serif", fontWeight: 800, fontSize: 25, margin: "6px 0 8px" }}>{L.title}</div>
                    {L.lines.map((ln, i) => (
                      <div key={i} style={{ fontSize: 17.5, fontWeight: 700, lineHeight: 1.55 }}>{ln}</div>
                    ))}
                    <button className="fl-btn" onClick={() => { const st2 = g.current; st2.lessonSeen[st2.lesson] = true; st2.lesson = null; st2.paused = false; }} style={{ marginTop: 14, background: GREEN, color: NAVY, borderRadius: 14, padding: "13px 34px", fontSize: 18, fontWeight: 800, animation: "flPulse 1.4s infinite" }}>
                      {L.btn}
                    </button>
                  </div>
                </div>
              );
            })()}
            {st.over && (
              <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(8,21,39,0.55)" }}>
                <div style={{ fontSize: 96, animation: "flBurst 0.8s ease both" }}>{st.over.cause === "pop" ? "💥" : "🧊"}</div>
              </div>
            )}
            {printerMoment && !danger && !st.over && (
              <div className="fl-pop" style={{ position: "absolute", top: 56, left: 0, right: 0, textAlign: "center" }}>
                <span style={{ background: AMBER, color: NAVY, fontFamily: "'Schibsted Grotesk', sans-serif", fontWeight: 800, fontSize: 14.5, padding: "7px 15px", borderRadius: 10, animation: "flBlink 0.6s infinite" }}>
                  🖨️ Rates at rock bottom! PRINT MONEY to boost the balloon
                </span>
              </div>
            )}
            {st.toast && !st.over && (
              <div style={{ position: "absolute", bottom: 92, left: 0, right: 0, textAlign: "center", animation: "flToast 2.6s ease both" }}>
                <span style={{ background: NAVY_2, border: `1px solid ${GREEN}`, color: WHITE, fontWeight: 700, fontSize: 14, padding: "7px 16px", borderRadius: 10 }}>{st.toast.text}</span>
              </div>
            )}
          </div>

          {/* THE LEVER */}
          <div style={{ width: 152, display: "flex", flexDirection: "column", alignItems: "center", gap: 8, background: NAVY_2, border: `1px solid ${NAVY_3}`, borderRadius: 16, padding: "10px 8px" }}>
            <div style={{ fontSize: 10.5, color: MIST, letterSpacing: 1, textTransform: "uppercase", fontWeight: 800, textAlign: "center" }}>Balloon controls</div>
            <button className="fl-btn" aria-label="Cut the rate" onClick={() => nudgeRate(-0.5)} style={{ width: "100%", padding: "18px 0", borderRadius: 13, fontSize: 22, fontWeight: 800, background: AMBER, color: NAVY }}>⬆ UP 🔥<div style={{ fontSize: 15.5, fontWeight: 800, marginTop: 3, letterSpacing: 0.5 }}>CUT RATES</div></button>
            <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
              <div aria-hidden style={{ width: 22, height: 96, borderRadius: 8, background: NAVY, border: `1px solid ${NAVY_3}`, position: "relative", overflow: "hidden" }}>
                <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: `${(st.rate / RATE_MAX) * 100}%`, background: `linear-gradient(180deg, ${SKY}, ${AMBER} 55%, ${ROSE})`, transition: "height 0.15s" }} />
                <div style={{ position: "absolute", left: 0, right: 0, bottom: `${(NEUTRAL / RATE_MAX) * 100}%`, borderTop: `2px dashed ${WHITE}`, opacity: 0.6 }} />
              </div>
              <div style={{ textAlign: "left" }}>
                <div style={{ fontSize: 11.5, color: MIST, letterSpacing: 1, textTransform: "uppercase", fontWeight: 800 }}>Bank<br />Rate</div>
                <div style={{ fontFamily: "'Bricolage Grotesque', sans-serif", fontWeight: 800, fontSize: 26 }}>{fmtRate(st.rate)}</div>
                {Math.abs(st.rate - st.effRate) > 0.2 && <div style={{ fontSize: 11.5, color: AMBER, fontWeight: 800, whiteSpace: "nowrap" }}>⏳ reaching balloon…</div>}
              </div>
            </div>
            <button className="fl-btn" aria-label="Raise the rate" onClick={() => nudgeRate(0.5)} style={{ width: "100%", padding: "18px 0", borderRadius: 13, fontSize: 22, fontWeight: 800, background: SKY, color: NAVY }}>⬇ DOWN ❄️<div style={{ fontSize: 15.5, fontWeight: 800, marginTop: 3, letterSpacing: 0.5 }}>RAISE RATES</div></button>
            <button className="fl-btn" aria-label="Fire QE" onClick={fireQE} disabled={st.qeCharges <= 0} style={{
              width: "100%", padding: "10px 0", borderRadius: 11, fontSize: 13, fontWeight: 800,
              background: st.qeCharges > 0 ? AMBER : "transparent",
              color: st.qeCharges > 0 ? NAVY : MIST,
              border: `2.5px solid ${printerMoment ? ROSE : st.qeCharges > 0 ? AMBER : NAVY_3}`,
              boxShadow: printerMoment ? `0 0 26px ${AMBER}` : st.qeCharges > 0 ? `0 0 16px ${AMBER}55` : "none",
              animation: printerMoment ? "flPulse 0.55s infinite" : st.qeCharges > 0 ? "flPulse 1.5s infinite" : "none",
            }}>{printerMoment ? "👉 " : ""}🖨️ MONEY PRINTER ×{st.qeCharges}<div style={{ fontSize: 9.5, fontWeight: 700 }}>{printerMoment ? "PRINT NOW · BOOST the balloon!" : st.qeCharges > 0 ? "tap any time · instant BOOST up" : "all charges spent"}</div></button>
          </div>
        </div>
        <div style={{ textAlign: "center", fontSize: 12.5, color: MIST }}>
          Stay in the lane for top speed. The weather gets wilder!
        </div>
      </div>
    );
  }

  /* ------------------------------ RESULTS ------------------------------ */
  if (screen === "results") {
    const st = g.current;
    const o = st.over;
    const dist = Math.round(o.dist * 10) / 10;
    const t = TITLES.find((x) => dist >= x.min) || TITLES[TITLES.length - 1];
    const gdp = (dist * 1.2).toFixed(0);
    const corridorPct = Math.round((st.corridorTime / Math.max(1, st.t)) * 100);
    const confetti = dist >= 75;
    return shell(
      <div className="fl-fade" style={{ margin: "auto", textAlign: "center", width: "100%", maxWidth: 620 }}>
        {confetti && <Particles kind="confetti" count={30} />}
        <div style={{ fontSize: 52 }}>{o.cause === "pop" ? "💥" : "🧊"}</div>
        <div style={{ fontSize: 12.5, color: MIST, letterSpacing: 2, textTransform: "uppercase", margin: "4px 0 8px" }}>
          {o.cause === "pop" ? "Popped by hyperinflation" : "Crashed into deflation"}
        </div>
        <div style={{ fontFamily: "'Bricolage Grotesque', sans-serif", fontWeight: 800, fontSize: "clamp(48px, 9vw, 76px)", lineHeight: 1 }}>
          <span style={{ color: AMBER }}>{fmt1(dist)}</span> <span style={{ fontSize: 26, color: MIST }}>miles</span>
        </div>
        <h2 style={{ fontFamily: "'Bricolage Grotesque', sans-serif", fontWeight: 800, fontSize: "clamp(24px, 4.6vw, 36px)", margin: "8px 0 4px" }}>{t.title}</h2>
        <p style={{ color: MIST, fontSize: 15.5, maxWidth: 440, margin: "0 auto 14px", lineHeight: 1.5 }}>{t.line}</p>
        <div className="fl-pop" style={{ background: "rgba(23,195,123,0.1)", border: `2px solid ${GREEN}`, borderRadius: 14, padding: "12px 16px", marginBottom: 10, textAlign: "left" }}>
          <div style={{ fontSize: 11.5, color: GREEN, letterSpacing: 2, fontWeight: 800, marginBottom: 5 }}>🎓 THREE THINGS TO REMEMBER</div>
          <div style={{ fontSize: 15.5, fontWeight: 800, lineHeight: 1.55 }}>
            1. The interest rate is the price of borrowing: cut it and spending heats prices, raise it and they cool.
          </div>
          <div style={{ fontSize: 15.5, fontWeight: 800, lineHeight: 1.55, marginTop: 4 }}>
            2. The sweet spot is 2%: slow, steady price rises are when an economy travels fastest.
          </div>
          <div style={{ fontSize: 15.5, fontWeight: 800, lineHeight: 1.55, marginTop: 4 }}>
            3. Printing money (QE) is the Bank's emergency boost, for when cutting rates is not enough.
          </div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", gap: 7, marginBottom: 16, textAlign: "left" }}>
          <div className="fl-pop" style={{ background: NAVY_2, border: `1px solid ${NAVY_3}`, borderRadius: 12, padding: "10px 14px", fontSize: 14.5 }}>
            🏦 Your economy grew <b>£{gdp} billion</b> across <b>{o.years}</b> {o.years === 1 ? "year" : "years"} of flight.
          </div>
          <div className="fl-pop" style={{ background: NAVY_2, border: `1px solid ${NAVY_3}`, borderRadius: 12, padding: "10px 14px", fontSize: 14.5 }}>
            🎯 <b>{corridorPct}%</b> of your flight was inside the 2% lane, longest streak <b>{Math.floor(st.bestLane)}s</b>. The lane is where the speed lives.
          </div>
          <div className="fl-pop" style={{ background: NAVY_2, border: `1px solid ${NAVY_3}`, borderRadius: 12, padding: "10px 14px", fontSize: 14.5 }}>
            {o.cause === "pop"
              ? <span>🔥 Peak inflation: <b>{fmtInfl(st.peakInfl)}</b>. When prices race, the journey ends. Ask the 1970s.</span>
              : <span>🥶 You touched <b>{fmtInfl(st.minInfl)}</b>. Falling prices sound nice, until nobody spends and it all stalls.</span>}
          </div>
        </div>
        <p style={{ color: MIST, fontSize: 12.5, maxWidth: 470, margin: "0 auto 14px", lineHeight: 1.5 }}>
          The real Monetary Policy Committee flies this balloon for all of us, eight meetings a year.
        </p>
        <button className="fl-btn" onClick={() => setScreen("initials")} style={{ background: GREEN, color: NAVY, borderRadius: 16, padding: "16px 42px", fontSize: 20, fontWeight: 800, animation: "flPulse 1.7s infinite" }}>
          CLAIM MY PLACE
        </button>
      </div>
    );
  }

  /* ------------------------------ INITIALS ------------------------------ */
  if (screen === "initials") {
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
    const dist = Math.round(g.current.over.dist * 10) / 10;
    return shell(
      <div className="fl-fade" style={{ margin: "auto", textAlign: "center", width: "100%", maxWidth: 580 }}>
        <h2 style={{ fontFamily: "'Bricolage Grotesque', sans-serif", fontWeight: 800, fontSize: 36, marginBottom: 4 }}>Sign the flight log, Governor</h2>
        <p style={{ color: MIST, fontSize: 15, marginBottom: 12 }}>Three initials next to your {fmt1(dist)} miles.</p>
        <div style={{ display: "flex", gap: 12, justifyContent: "center", marginBottom: 14 }}>
          {[0, 1, 2].map((i) => (
            <div key={i} style={{
              width: 68, height: 78, borderRadius: 14, background: NAVY_2, border: `2px solid ${initials.length === i ? GREEN : NAVY_3}`,
              display: "flex", alignItems: "center", justifyContent: "center",
              fontFamily: "'Bricolage Grotesque', sans-serif", fontWeight: 800, fontSize: 40,
            }}>{initials[i] || ""}</div>
          ))}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 6, marginBottom: 13 }}>
          {letters.map((L) => (
            <button key={L} className="fl-btn" onClick={() => setInitials((v) => (v.length < 3 ? v + L : v))} style={{
              padding: "11px 0", borderRadius: 10, fontSize: 17, fontWeight: 800, background: NAVY_3, color: WHITE,
            }}>{L}</button>
          ))}
          <button className="fl-btn" onClick={() => setInitials((v) => v.slice(0, -1))} style={{ gridColumn: "span 2", padding: "11px 0", borderRadius: 10, fontSize: 15, fontWeight: 800, background: NAVY_2, color: ROSE, border: `1px solid ${ROSE}` }}>⌫ Undo</button>
        </div>
        <button className="fl-btn" onClick={submitInitials} disabled={initials.length === 0} style={{
          background: GREEN, color: NAVY, borderRadius: 16, padding: "14px 40px", fontSize: 18, fontWeight: 800, opacity: initials.length === 0 ? 0.35 : 1,
        }}>Enter the leaderboard</button>
      </div>
    );
  }

  /* ------------------------------ LEADERBOARD ------------------------------ */
  if (screen === "board") {
    const myName = (initials || "GOV").padEnd(3, "·").slice(0, 3);
    const myScore = Math.round(g.current.over.dist * 10) / 10;
    return shell(
      <div className="fl-fade" style={{ margin: "auto", textAlign: "center", width: "100%", maxWidth: 520 }}>
        <div style={{ fontSize: 40, marginBottom: 2 }}>🏆</div>
        <h2 style={{ fontFamily: "'Bricolage Grotesque', sans-serif", fontWeight: 800, fontSize: 38, marginBottom: 14 }}>Today's longest flights</h2>
        <div style={{ display: "flex", flexDirection: "column", gap: 7, marginBottom: 22 }}>
          {board.map((b, i) => {
            const mine = b.name === myName && b.score === myScore;
            return (
              <div key={i} className="fl-pop" style={{
                display: "flex", alignItems: "center", gap: 12, background: NAVY_2, borderRadius: 12, padding: "10px 15px",
                border: `2px solid ${i === 0 ? AMBER : mine ? GREEN : NAVY_3}`,
              }}>
                <div style={{ fontFamily: "'Bricolage Grotesque', sans-serif", fontWeight: 800, fontSize: 19, width: 30 }}>{i < 3 ? ["🥇", "🥈", "🥉"][i] : i + 1}</div>
                <div style={{ flex: 1, textAlign: "left", fontFamily: "'Schibsted Grotesk', sans-serif", fontWeight: 800, fontSize: 18, letterSpacing: 4 }}>{b.name}{mine ? " ← you" : ""}</div>
                <div style={{ fontFamily: "'Bricolage Grotesque', sans-serif", fontWeight: 800, fontSize: 20 }}>{fmt1(b.score)} mi</div>
              </div>
            );
          })}
        </div>
        <button className="fl-btn" onClick={() => setScreen("attract")} style={{ background: GREEN, color: NAVY, borderRadius: 16, padding: "16px 42px", fontSize: 19, fontWeight: 800, animation: "flPulse 1.7s infinite" }}>
          NEXT PILOT, STEP UP
        </button>
      </div>
    );
  }

  return shell(<div />);
}
