// 坦克大战 · 详情页（原版 ROM）
// 用 jsnes 在容器里的 Canvas 2D 上直接运行 Battle City (J) 原版 ROM。
// 下半屏是虚拟手柄：左侧十字方向键，右侧 START 和开火键 A。
// 支持多指：一根手指按方向、另一根手指按 A 开火（pointerId 分别跟踪）。

import { NES, Controller } from '../vendor/jsnes.bundle.js';

const SCREEN_W = 256;
const SCREEN_H = 240;
const STEP = 1 / 60;
const AUDIO_BASE = 'detail/assets/audio/';

const KEY = {
  UP: Controller.BUTTON_UP,
  DOWN: Controller.BUTTON_DOWN,
  LEFT: Controller.BUTTON_LEFT,
  RIGHT: Controller.BUTTON_RIGHT,
  A: Controller.BUTTON_A,
  B: Controller.BUTTON_B,
  START: Controller.BUTTON_START,
};

const C = {
  ink: '#f3ecd8',
  dim: '#93a1b8',
  yellow: '#f2c94c',
  orange: '#e4572e',
  plate: '#18233a',
  plateEdge: '#33466a',
  padFace: '#1a2740',
  padEdge: '#3b5278',
  padDark: '#0e1728',
};

let rom = null;

export async function prepareScene() {
  if (rom) return;
  const res = await fetch('detail/assets/battle-city.json');
  if (!res.ok) throw new Error('原版 ROM 读取失败');
  const data = await res.json();
  if (!Array.isArray(data) || data.length < 16) throw new Error('原版 ROM 数据无效');
  rom = new Uint8Array(data);
}

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function arrow(ctx, cx, cy, dir, s, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  if (dir === 'UP') {
    ctx.moveTo(cx, cy - s);
    ctx.lineTo(cx + s * 0.82, cy + s * 0.62);
    ctx.lineTo(cx - s * 0.82, cy + s * 0.62);
  } else if (dir === 'DOWN') {
    ctx.moveTo(cx, cy + s);
    ctx.lineTo(cx + s * 0.82, cy - s * 0.62);
    ctx.lineTo(cx - s * 0.82, cy - s * 0.62);
  } else if (dir === 'LEFT') {
    ctx.moveTo(cx - s, cy);
    ctx.lineTo(cx + s * 0.62, cy - s * 0.82);
    ctx.lineTo(cx + s * 0.62, cy + s * 0.82);
  } else {
    ctx.moveTo(cx + s, cy);
    ctx.lineTo(cx - s * 0.62, cy - s * 0.82);
    ctx.lineTo(cx - s * 0.62, cy + s * 0.82);
  }
  ctx.closePath();
  ctx.fill();
}

export function createScene() {
  let app = null;
  let nes = null;
  let screen = null;
  let screenCtx = null;
  let imageData = null;
  let pixels = null;
  let frameDirty = false;
  let acc = 0;
  let emuError = null;
  let m = null;
  let layoutRef = null;

  // ---- 原版音频：离线录好的 MP3，第一次点按后才允许播放 ----
  let audioEnabled = false;
  let audioPool = null;
  let stageAudio = null;
  let engineAudio = null;
  let engineOn = false;
  let stageOn = false;
  let phase = 'title'; // title -> select -> starting -> playing -> over
  let stageStartFrame = 0;
  let lastStage = -1;
  let lastFireActive = false;
  let lastBrickActive = false;
  let lastRicochetActive = false;
  let lastPowerupActive = false;
  let lastKillActive = false;
  let lastArmorActive = false;
  let shotTurn = 0;
  // 长按 A 连发：按住期间每 6 帧补一次“松开 2 帧再按下”的边沿（游戏只认新按压）
  let autoFireFrames = 0;
  const AUTO_FIRE_PERIOD = 6;
  const AUTO_FIRE_GAP = 2;

  // ---- 触控状态：每个 pointerId 独立，方向与 A/START 可同时按 ----
  const pointers = new Map(); // pointerId -> { role:'move', dir } | { role:'key', key }
  const held = Object.create(null); // 逻辑按键 -> 按住它的手指数
  const down = Object.create(null); // 逻辑按键 -> 是否在模拟器里按下
  const releaseAfter = Object.create(null);
  let frameCount = 0;
  // 极短的点触可能在同一帧间隙里按下又抬起；按下至少跨 3 帧再发 buttonUp
  const MIN_PRESS_FRAMES = 3;
  // PC 端键盘：WASD / 方向键移动，空格开火，Enter = START（手机端触摸仍走 pointer）
  const KEYBOARD = {
    ArrowUp: 'UP',
    ArrowDown: 'DOWN',
    ArrowLeft: 'LEFT',
    ArrowRight: 'RIGHT',
    KeyW: 'UP',
    KeyS: 'DOWN',
    KeyA: 'LEFT',
    KeyD: 'RIGHT',
    Space: 'A',
    Enter: 'START',
  };
  const keysDown = new Set();

  function incKey(k) {
    held[k] = (held[k] || 0) + 1;
    if (held[k] === 1 && !down[k] && nes) {
      nes.buttonDown(1, KEY[k]);
      down[k] = true;
      releaseAfter[k] = frameCount + MIN_PRESS_FRAMES;
      if (k === 'START') onStartKeyDown();
    }
  }

  function decKey(k) {
    if (!held[k]) return;
    held[k] -= 1;
    if (held[k] <= 0) {
      held[k] = 0;
    }
  }

  function flushReleases() {
    for (const k in down) {
      if (!down[k] || held[k]) continue;
      if (frameCount >= releaseAfter[k]) {
        down[k] = false;
        if (nes) nes.buttonUp(1, KEY[k]);
      }
    }
  }

  function stepAutoFire() {
    // 只在战场阶段连发；标题/选关画面里 A 仍是一次一按（选关 A 切关不连跳）
    if (held.A > 0 && (phase === 'playing' || phase === 'starting')) {
      autoFireFrames += 1;
      const wantDown = (autoFireFrames % AUTO_FIRE_PERIOD) >= AUTO_FIRE_GAP;
      if (wantDown !== !!down.A) {
        down.A = wantDown;
        if (wantDown) nes.buttonDown(1, KEY.A);
        else nes.buttonUp(1, KEY.A);
      }
    } else if (autoFireFrames) {
      autoFireFrames = 0;
    }
  }

  function stepSelectA() {
    // 选关画面：按住 A 只切一关，要再切必须松手重按（原版按住 A 会连续跳关）
    if (phase === 'select' && down.A && frameCount >= releaseAfter.A) {
      down.A = false;
      if (nes) nes.buttonUp(1, KEY.A);
    }
  }

  function releaseAll() {
    for (const k in down) {
      if (down[k] && nes) nes.buttonUp(1, KEY[k]);
      down[k] = false;
    }
    for (const k in held) held[k] = 0;
    pointers.clear();
    autoFireFrames = 0;
  }

  function onKeyDown(e) {
    if (!app || e.repeat) return;
    const k = KEYBOARD[e.code];
    if (!k) return;
    e.preventDefault();
    if (keysDown.has(e.code)) return;
    keysDown.add(e.code);
    if (!audioEnabled) {
      audioEnabled = true;
      initAudio();
    }
    incKey(k);
    app.invalidate();
  }

  function onKeyUp(e) {
    const k = KEYBOARD[e.code];
    if (!k) return;
    e.preventDefault();
    if (!keysDown.has(e.code)) return;
    keysDown.delete(e.code);
    decKey(k);
    if (app) app.invalidate();
  }

  function onWindowBlur() {
    keysDown.clear();
    releaseAll();
  }

  function tryPlay(a) {
    try {
      const p = a.play();
      if (p && p.catch) p.catch(function () {});
    } catch (e) {}
  }

  function initAudio() {
    if (audioPool) return;
    try {
      audioPool = {};
      // 预加载交给浏览器按需处理；不要写 preload 属性（SDK 合同里只读）。
      for (const name of ['fire', 'brick', 'ricochet', 'powerup', 'hit-kill', 'hit-armor']) {
        audioPool[name] = [];
        for (let i = 0; i < 2; i++) {
          const a = new Audio(AUDIO_BASE + name + '.mp3');
          audioPool[name].push(a);
        }
      }
      stageAudio = new Audio(AUDIO_BASE + 'stage-start.mp3');
      stageAudio.volume = 0.85;
      stageAudio.addEventListener('ended', function () { stageOn = false; });
      engineAudio = new Audio(AUDIO_BASE + 'engine-loop.mp3');
      engineAudio.loop = true;
      engineAudio.volume = 0.55;
    } catch (e) {
      audioPool = {};
    }
  }

  function playOneShot(name, volume) {
    if (!audioEnabled || !audioPool) return;
    const list = audioPool[name];
    if (!list || !list.length) return;
    const a = list[shotTurn++ % list.length];
    try {
      a.currentTime = 0;
      a.volume = volume;
      tryPlay(a);
    } catch (e) {}
  }

  function startStageAudio() {
    if (!audioEnabled || !stageAudio) return;
    try {
      stageAudio.currentTime = 0;
      stageOn = true;
      tryPlay(stageAudio);
    } catch (e) {}
  }

  function syncEngine() {
    if (!engineAudio) return;
    // 原版 slot 17 只在主角坦克按方向时响（$0311 由 $9B24 CheckPlayerMoving 维护）
    const want = audioEnabled && phase === 'playing' && !document.hidden
      && !!nes && nes.cpu.mem[0x311] > 0;
    if (want === engineOn) return;
    try {
      if (want) tryPlay(engineAudio);
      else engineAudio.pause();
    } catch (e) {}
    engineOn = want;
  }

  function pauseAllAudio() {
    if (stageAudio) stageAudio.pause();
    if (engineAudio) engineAudio.pause();
    engineOn = false;
    if (audioPool) for (const k in audioPool) for (const a of audioPool[k]) a.pause();
  }

  function onVisibility() {
    if (document.hidden) {
      pauseAllAudio();
    } else {
      if (stageOn && stageAudio) tryPlay(stageAudio);
      syncEngine();
    }
  }

  function onStartKeyDown() {
    if (!nes) return;
    if (phase === 'title') {
      phase = 'select';
      return;
    }
    if (phase === 'select') {
      phase = 'starting';
      stageStartFrame = frameCount;
      startStageAudio();
    }
  }

  function pollAudio() {
    const mem = nes.cpu.mem;
    if (mem[0x51] === 255) {
      if (phase !== 'title') {
        phase = 'title';
        stageOn = false;
      }
    } else if (phase === 'starting' && frameCount - stageStartFrame > 265) {
      phase = 'playing';
      lastStage = mem[0x85];
    } else if (phase === 'playing' && mem[0x51] === 0) {
      phase = 'over';
      stageOn = false;
    }
    if (phase === 'playing') {
      const st = mem[0x85];
      if (lastStage >= 0 && st && st !== lastStage) {
        lastStage = st;
        startStageAudio();
      }
    }
    const fireNow = mem[0x30f] > 0 && mem[0x30f] < 128;
    const brickNow = mem[0x30c] > 0 && mem[0x30c] < 128;
    const ricochetNow = mem[0x30d] > 0 && mem[0x30d] < 128;
    const powerupNow = mem[0x306] > 0 && mem[0x306] < 128;
    const killNow = mem[0x30a] > 0 && mem[0x30a] < 128;
    const armorNow = mem[0x30e] > 0 && mem[0x30e] < 128;
    if (phase === 'playing' || phase === 'starting') {
      if (fireNow && !lastFireActive) playOneShot('fire', 0.9);
      if (brickNow && !lastBrickActive) playOneShot('brick', 0.9);
      if (ricochetNow && !lastRicochetActive) playOneShot('ricochet', 0.9);
      if (powerupNow && !lastPowerupActive) playOneShot('powerup', 0.9);
      if (killNow && !lastKillActive) playOneShot('hit-kill', 0.9);
      if (armorNow && !lastArmorActive) playOneShot('hit-armor', 0.9);
    }
    lastFireActive = fireNow;
    lastBrickActive = brickNow;
    lastRicochetActive = ricochetNow;
    lastPowerupActive = powerupNow;
    lastKillActive = killNow;
    lastArmorActive = armorNow;
    syncEngine();
  }

  function createNES() {
    screen = document.createElement('canvas');
    screen.width = SCREEN_W;
    screen.height = SCREEN_H;
    screenCtx = screen.getContext('2d');
    imageData = screenCtx.createImageData(SCREEN_W, SCREEN_H);
    pixels = new Uint32Array(imageData.data.buffer);
    nes = new NES({
      emulateSound: false,
      onFrame: function (buf) {
        for (let i = 0; i < SCREEN_W * SCREEN_H; i++) pixels[i] = 0xff000000 | buf[i];
        frameDirty = true;
      },
    });
    nes.loadROM(rom);
  }

  function computeMetrics() {
    const b = app.box;
    const bw = b.right - b.left;
    const bh = b.bottom - b.top;
    const cx = (b.left + b.right) / 2;
    const k = Math.min(1, bw / 540, bh / 1150);

    const headerH = 100 * k;
    const hintH = 46 * k;

    // 屏幕按 256:240 画；PC 横屏把游戏画面放大到 1.5 倍（手机竖屏保持原样），
    // 剩下高度不够放控制区时再等比缩小
    const wide = window.innerWidth > window.innerHeight;
    let sw = wide ? bw * 1.5 : bw;
    let sh = sw * SCREEN_H / SCREEN_W;
    const controlsMin = 300 * k;
    if (bh - headerH - hintH - sh < controlsMin) {
      sh = Math.max(120, bh - headerH - hintH - controlsMin);
      sw = sh * SCREEN_W / SCREEN_H;
    }
    const sx = cx - sw / 2;
    const sy = b.top + headerH;
    const ctrlTop = sy + sh + hintH;
    const ctrlH = b.bottom - ctrlTop;

    const padSize = Math.min(ctrlH * 0.88, bw * 0.44, 300 * k);
    const padCx = b.left + 6 * k + padSize / 2;
    const padCy = ctrlTop + ctrlH / 2;

    const midY = ctrlTop + ctrlH * 0.52;
    const aR = Math.min(62 * k, ctrlH * 0.16);
    const aCx = b.right - aR - 24 * k;
    const aCy = midY + 16 * k;
    const startW = Math.min(150 * k, bw * 0.3);
    const startH = 62 * k;
    const startCx = aCx;
    const startCy = midY - 148 * k;

    return {
      box: b, bw: bw, bh: bh, cx: cx, k: k,
      headerH: headerH,
      screen: { x: sx, y: sy, w: sw, h: sh },
      hintY: sy + sh + hintH * 0.52,
      ctrlTop: ctrlTop,
      ctrlH: ctrlH,
      pad: { cx: padCx, cy: padCy, size: padSize, arm: padSize * 0.36 },
      a: { cx: aCx, cy: aCy, r: aR },
      start: { cx: startCx, cy: startCy, w: startW, h: startH, x: startCx - startW / 2, y: startCy - startH / 2 },
    };
  }

  function layout() {
    layoutRef = app.box;
    m = computeMetrics();
  }

  function dirFromPoint(p) {
    const pd = m.pad;
    const dx = p.x - pd.cx;
    const dy = p.y - pd.cy;
    if (Math.hypot(dx, dy) < pd.size * 0.1) return null;
    if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'RIGHT' : 'LEFT';
    return dy > 0 ? 'DOWN' : 'UP';
  }

  function inPad(p) {
    const pd = m.pad;
    const h = pd.size / 2 + 10;
    return p.x >= pd.cx - h && p.x <= pd.cx + h && p.y >= pd.cy - h && p.y <= pd.cy + h;
  }

  function hitButton(p) {
    const pad = 10;
    if (Math.hypot(p.x - m.a.cx, p.y - m.a.cy) <= m.a.r + pad) return 'A';
    const s = m.start;
    if (p.x >= s.x - pad && p.x <= s.x + s.w + pad && p.y >= s.y - pad && p.y <= s.y + s.h + pad) return 'START';
    return null;
  }

  function moveDirection(id, p) {
    const rec = pointers.get(id);
    if (!rec || rec.role !== 'move') return;
    const dir = dirFromPoint(p);
    if (dir === rec.dir) return;
    if (rec.dir) decKey(rec.dir);
    rec.dir = dir;
    if (dir) incKey(dir);
  }

  function releasePointer(id) {
    const rec = pointers.get(id);
    if (!rec) return;
    if (rec.role === 'move') {
      if (rec.dir) decKey(rec.dir);
    } else if (rec.key) {
      decKey(rec.key);
    }
    pointers.delete(id);
  }

  // ---------- 绘制 ----------
  function drawHeader(ctx, m) {
    const b = m.box;
    const k = m.k;
    const font = app.font;

    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = C.yellow;
    ctx.font = Math.round(20 * k) + 'px ' + font;
    ctx.fillText('BATTLE CITY  ·  1985  NAMCO', b.left, b.top + 18 * k);

    ctx.fillStyle = C.ink;
    ctx.font = Math.round(52 * k) + 'px ' + font;
    ctx.fillText('坦克大战', b.left, b.top + 62 * k);

  }

  function drawPad(ctx, m) {
    const pd = m.pad;
    const cx = pd.cx;
    const cy = pd.cy;
    const s = pd.size;
    const arm = pd.arm;

    // 外沿 + 十字面
    ctx.fillStyle = C.padEdge;
    roundRect(ctx, cx - arm / 2 - 4, cy - s / 2 - 4, arm + 8, s + 8, arm / 2 + 4);
    ctx.fill();
    roundRect(ctx, cx - s / 2 - 4, cy - arm / 2 - 4, s + 8, arm + 8, arm / 2 + 4);
    ctx.fill();
    ctx.fillStyle = C.padFace;
    roundRect(ctx, cx - arm / 2, cy - s / 2, arm, s, arm / 2);
    ctx.fill();
    roundRect(ctx, cx - s / 2, cy - arm / 2, s, arm, arm / 2);
    ctx.fill();

    // 四个方向箭头：按下时点亮成黄色
    const a = arm * 0.34;
    const off = s * 0.31;
    arrow(ctx, cx, cy - off, 'UP', a, held.UP ? C.yellow : '#6e86ab');
    arrow(ctx, cx, cy + off, 'DOWN', a, held.DOWN ? C.yellow : '#6e86ab');
    arrow(ctx, cx - off, cy, 'LEFT', a, held.LEFT ? C.yellow : '#6e86ab');
    arrow(ctx, cx + off, cy, 'RIGHT', a, held.RIGHT ? C.yellow : '#6e86ab');

    // PC 端在箭头上标注 WASD 键位
    if (window.innerWidth > window.innerHeight) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = C.padDark;
      ctx.font = Math.round(a * 0.95) + 'px ' + app.font;
      ctx.fillText('W', cx, cy - off + a * 0.18);
      ctx.fillText('S', cx, cy + off - a * 0.18);
      ctx.fillText('A', cx - off - a * 0.18, cy);
      ctx.fillText('D', cx + off + a * 0.18, cy);
    }

    // 中心圆
    ctx.fillStyle = C.padDark;
    ctx.beginPath();
    ctx.arc(cx, cy, arm * 0.26, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawRoundButton(ctx, btn, letter, caption, accent, label) {
    const pressed = (held[letter] || 0) > 0;
    const r = btn.r;
    ctx.fillStyle = pressed ? 'rgba(242,201,76,0.22)' : 'rgba(255,255,255,0.06)';
    ctx.beginPath();
    ctx.arc(btn.cx, btn.cy, r + 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pressed ? '#f2c94c' : accent;
    ctx.beginPath();
    ctx.arc(btn.cx, btn.cy, pressed ? r - 3 : r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = pressed ? '#fff3c4' : 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 3;
    ctx.stroke();

    const font = app.font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = pressed ? '#1b1508' : '#1b1206';
    const shown = label || letter;
    ctx.font = Math.round(shown.length > 1 ? r * 0.6 : r * 0.9) + 'px ' + font;
    ctx.fillText(shown, btn.cx, btn.cy - r * 0.05);

    if (caption) {
      ctx.fillStyle = C.dim;
      ctx.font = Math.round(Math.max(17, r * 0.34)) + 'px ' + font;
      ctx.fillText(caption, btn.cx, btn.cy + r + 20);
    }
  }

  function drawStart(ctx, m) {
    const s = m.start;
    const pressed = (held.START || 0) > 0;
    const font = app.font;
    ctx.fillStyle = pressed ? '#fff3c4' : 'rgba(242,201,76,0.16)';
    roundRect(ctx, s.x, s.y, s.w, s.h, s.h / 2);
    ctx.fill();
    ctx.strokeStyle = C.yellow;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = pressed ? '#1b1508' : C.yellow;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = Math.round(s.h * 0.44) + 'px ' + font;
    ctx.fillText('START', s.cx, s.cy);
    ctx.fillStyle = C.dim;
    ctx.font = Math.round(Math.max(17, s.h * 0.3)) + 'px ' + font;
    ctx.fillText('开始 / 暂停', s.cx, s.y + s.h + 20);
  }

  return {
    mount(hostApp) {
      app = hostApp;
      acc = 0;
      emuError = null;
      pointers.clear();
      for (const k in held) held[k] = 0;
      for (const k in down) down[k] = false;
      frameCount = 0;
      autoFireFrames = 0;
      audioEnabled = false;
      phase = 'title';
      stageStartFrame = 0;
      lastStage = -1;
      lastFireActive = false;
      lastBrickActive = false;
      lastRicochetActive = false;
      lastPowerupActive = false;
      lastKillActive = false;
      lastArmorActive = false;
      engineOn = false;
      stageOn = false;
      initAudio();
      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
      window.addEventListener('blur', onWindowBlur);
      try {
        createNES();
      } catch (e) {
        emuError = e;
        console.warn('[nes] 初始化失败', e);
      }
      layout();
    },

    unmount() {
      releaseAll();
      pauseAllAudio();
      audioEnabled = false;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      keysDown.clear();
      nes = null;
      screen = null;
      screenCtx = null;
      imageData = null;
      pixels = null;
      app = null;
      m = null;
    },

    onLayout() {
      if (!app || !app.box) return;
      layout();
    },

    cancelPress() {
      releaseAll();
    },

    update(dt) {
      if (!nes || emuError) return true;
      acc += dt;
      if (acc > 0.25) acc = 0.25;
      let ran = 0;
      while (acc >= STEP && ran < 4) {
        try {
          nes.frame();
        } catch (e) {
          emuError = e;
          console.warn('[nes] 运行出错', e);
          break;
        }
        frameCount += 1;
        pollAudio();
        stepAutoFire();
        stepSelectA();
        acc -= STEP;
        ran += 1;
      }
      if (ran === 4) acc = 0;
      flushReleases();
      return true;
    },

    onPointer(type, p, e) {
      if (!app || !app.box || !m) return;
      const id = e.pointerId;
      if (type === 'pointerdown') {
        if (!app.isPointInteractive(p)) return;
        if (!audioEnabled) {
          audioEnabled = true;
          initAudio();
        }
        const btn = hitButton(p);
        if (btn) {
          pointers.set(id, { role: 'key', key: btn });
          incKey(btn);
          app.invalidate();
          return;
        }
        if (inPad(p)) {
          pointers.set(id, { role: 'move', dir: null });
          moveDirection(id, p);
          app.invalidate();
        }
        return;
      }
      const rec = pointers.get(id);
      if (!rec) return;
      if (type === 'pointermove') {
        if (rec.role === 'move') moveDirection(id, p);
        return;
      }
      releasePointer(id);
      app.invalidate();
    },

    render(ctx) {
      if (!app) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const cw = app.canvas.width;
      const ch = app.canvas.height;
      ctx.fillStyle = '#0b0e15';
      ctx.fillRect(0, 0, cw, ch);
      ctx.fillStyle = '#0e1320';
      ctx.fillRect(0, Math.floor(ch * 0.5), cw, Math.ceil(ch * 0.5));

      if (!app.box) return;
      if (!m || layoutRef !== app.box) layout();
      if (!m) return;

      const font = app.font;
      app.applyDesignTransform(ctx);
      ctx.imageSmoothingEnabled = false;

      drawHeader(ctx, m);

      // 游戏画面
      const s = m.screen;
      ctx.fillStyle = '#000';
      ctx.fillRect(s.x - 4, s.y - 4, s.w + 8, s.h + 8);
      if (frameDirty && imageData) {
        screenCtx.putImageData(imageData, 0, 0);
        frameDirty = false;
      }
      if (screen) ctx.drawImage(screen, s.x, s.y, s.w, s.h);
      ctx.strokeStyle = C.yellow;
      ctx.lineWidth = 3;
      ctx.strokeRect(s.x - 4, s.y - 4, s.w + 8, s.h + 8);

      // 小提示（无变形文字）
      const wide = window.innerWidth > window.innerHeight;
      const hintText = wide
        ? 'WASD / 方向键移动 · 空格开火 · Enter 开始 / 暂停'
        : 'START 开始 · 选关画面 A 切关 · 方向键移动';
      ctx.fillStyle = C.dim;
      app.drawFittedText(ctx, hintText, m.cx, m.hintY, m.bw - 8, 28 * m.k, {
        fontSize: Math.round(19 * m.k),
        minFontSize: 13,
        fontFamily: font,
        lineHeight: 1.2,
        maxLines: 1,
      });

      drawPad(ctx, m);
      drawRoundButton(ctx, m.a, 'A', '开火', '#e4572e', wide ? '空格' : 'A');
      drawStart(ctx, m);

      if (emuError) {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#ff9f7d';
        ctx.font = Math.round(22 * m.k) + 'px ' + font;
        ctx.fillText('模拟器初始化失败，请返回后重试', m.cx, s.y + s.h / 2);
      }

      ctx.imageSmoothingEnabled = true;
    },
  };
}
