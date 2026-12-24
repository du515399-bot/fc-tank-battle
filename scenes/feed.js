// 坦克大战 · Feed 页
// Feed 只允许独立单击：点中敌方坦克立刻开炮得分；不拖动、不长按。
// 下方「进入详情」按钮由宿主绘制（customDetailEntryButton=false），本页不画入口。

const TAP_SLOP = 22;
const TAP_TIME = 750;

// 敌方坦克的落点（相对战场画框的归一化坐标），避开砖墙
const SPOTS = [
  [0.50, 0.19],
  [0.34, 0.55],
  [0.66, 0.55],
  [0.50, 0.70],
  [0.30, 0.33],
  [0.70, 0.33],
];

// 砖墙块（相对战场画框）
const BLOCKS = [
  [0.06, 0.07, 0.24, 0.15],
  [0.70, 0.07, 0.24, 0.15],
  [0.41, 0.35, 0.18, 0.13],
  [0.08, 0.66, 0.22, 0.15],
  [0.70, 0.66, 0.22, 0.15],
];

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

function drawBrick(ctx, x, y, w, h, k) {
  ctx.fillStyle = '#7d3116';
  ctx.fillRect(x, y, w, h);
  const rows = Math.max(2, Math.round(h / (30 * k)));
  const bh = h / rows;
  const bw = w / 3;
  ctx.strokeStyle = 'rgba(10, 8, 6, 0.72)';
  ctx.lineWidth = Math.max(1, 2 * k);
  for (let r = 0; r < rows; r++) {
    const yy = y + r * bh;
    ctx.beginPath();
    ctx.moveTo(x, yy);
    ctx.lineTo(x + w, yy);
    ctx.stroke();
    const off = (r % 2) * bw * 0.5;
    for (let c = -1; c < 4; c++) {
      const xx = x + c * bw + off;
      if (xx > x + 1 && xx < x + w - 1) {
        ctx.beginPath();
        ctx.moveTo(xx, yy);
        ctx.lineTo(xx, yy + bh);
        ctx.stroke();
      }
    }
  }
  ctx.fillStyle = 'rgba(255, 170, 110, 0.16)';
  ctx.fillRect(x, y, w, Math.max(1, 2 * k));
}

// 俯视小坦克：两条履带 + 车身 + 炮塔 + 朝上的炮管
function drawTank(ctx, cx, cy, s, main, dark, light) {
  const hw = s / 2;
  ctx.fillStyle = dark;
  ctx.fillRect(cx - hw, cy - hw, s * 0.2, s);
  ctx.fillRect(cx + hw - s * 0.2, cy - hw, s * 0.2, s);
  ctx.fillStyle = 'rgba(235, 240, 255, 0.22)';
  for (let i = 0; i < 4; i++) {
    const yy = cy - hw + s * (0.12 + i * 0.24);
    ctx.fillRect(cx - hw, yy, s * 0.2, s * 0.035);
    ctx.fillRect(cx + hw - s * 0.2, yy, s * 0.2, s * 0.035);
  }
  ctx.fillStyle = main;
  ctx.fillRect(cx - s * 0.25, cy - s * 0.3, s * 0.5, s * 0.6);
  ctx.fillStyle = light;
  ctx.fillRect(cx - s * 0.25, cy - s * 0.3, s * 0.5, s * 0.08);
  ctx.fillRect(cx - s * 0.055, cy - s * 0.56, s * 0.11, s * 0.34);
  ctx.beginPath();
  ctx.arc(cx, cy - s * 0.04, s * 0.17, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath();
  ctx.arc(cx, cy - s * 0.04, s * 0.07, 0, Math.PI * 2);
  ctx.fill();
}

export function createScene() {
  let app = null;
  let press = null; // { id, x, y, time, moved }
  let m = null;
  let cachedBox = null;
  let targetIdx = 0;
  let fx = null; // { t, x, y } 爆炸
  let shot = null; // { t, x1, y1, x2, y2 }
  let misses = []; // { t, x, y }
  let hitCount = 0;
  let t = 0;
  let pulse = 0;

  function layout() {
    const b = app.box;
    if (!b) { m = null; return; }
    const bw = b.right - b.left;
    const bh = b.bottom - b.top;
    const k = Math.max(0.72, Math.min(1.25, bw / 520));
    const headerH = 118 * k;
    const footerH = 72 * k;
    const avail = bh - headerH - footerH - 16 * k;
    const arena = {
      x: b.left,
      y: 0,
      w: bw,
      h: Math.max(180, Math.min(avail, bw * 1.1)),
    };
    const contentH = headerH + arena.h + footerH;
    const top = b.top + Math.max(0, (bh - contentH) * 0.3);
    arena.y = top + headerH;
    m = {
      k: k, bw: bw, bh: bh, top: top, headerH: headerH, footerH: footerH,
      box: b, arena: arena,
      titleY: top + 56 * k,
      subY: top + 98 * k,
      footY: arena.y + arena.h + 30 * k,
    };
  }

  function spot() {
    const sp = SPOTS[targetIdx % SPOTS.length];
    return { x: m.arena.x + m.arena.w * sp[0], y: m.arena.y + m.arena.h * sp[1] };
  }

  function targetSize() {
    return Math.min(m.arena.w * 0.2, m.arena.h * 0.2, 92 * m.k);
  }

  function nextTarget() {
    let n = Math.floor(Math.random() * SPOTS.length);
    if (n === targetIdx) n = (n + 1) % SPOTS.length;
    targetIdx = n;
  }

  function hitRadius() {
    return targetSize() * 0.62 + 12;
  }

  function onTarget(p) {
    if (fx) return false;
    const s = spot();
    return Math.hypot(p.x - s.x, p.y - s.y) <= hitRadius();
  }

  return {
    mount(hostApp) {
      app = hostApp;
      press = null;
      fx = null;
      shot = null;
      misses = [];
      hitCount = 0;
      t = 0;
      pulse = 0;
      cachedBox = null;
      m = null;
      if (app.box) layout();
    },

    unmount() {
      press = null;
      fx = null;
      shot = null;
      misses = [];
      app = null;
      m = null;
      cachedBox = null;
    },

    onLayout(sizeChanged) {
      if (sizeChanged) press = null;
      layout();
    },

    cancelPress() {
      press = null;
    },

    update(dt) {
      t += dt;
      if (pulse > 0) pulse = Math.max(0, pulse - dt * 3.2);
      if (shot) {
        shot.t += dt;
        if (shot.t >= 0.16) shot = null;
      }
      if (fx) {
        fx.t += dt;
        if (fx.t >= 0.52) {
          fx = null;
          nextTarget();
        }
      }
      for (let i = misses.length - 1; i >= 0; i--) {
        misses[i].t += dt;
        if (misses[i].t >= 0.32) misses.splice(i, 1);
      }
      return true;
    },

    onPointer(type, p, e) {
      if (!app || !app.box || !m) return;
      if (type === 'pointerdown') {
        if (press) return;
        press = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp, moved: false };
        if (!onTarget(p) && p.x >= m.arena.x && p.x <= m.arena.x + m.arena.w &&
            p.y >= m.arena.y && p.y <= m.arena.y + m.arena.h) {
          misses.push({ t: 0, x: p.x, y: p.y });
          if (misses.length > 8) misses.shift();
        }
        app.invalidate();
        return;
      }
      if (!press || e.pointerId !== press.id) return;
      if (!press.moved && Math.hypot(e.clientX - press.x, e.clientY - press.y) > TAP_SLOP) {
        press.moved = true;
      }
      if (type === 'pointerup' && !press.moved && e.timeStamp - press.time <= TAP_TIME && onTarget(p)) {
        const s = spot();
        const ps = { x: m.arena.x + m.arena.w * 0.5, y: m.arena.y + m.arena.h * 0.93 };
        shot = { t: 0, x1: ps.x, y1: ps.y - targetSize() * 0.35, x2: s.x, y2: s.y };
        fx = { t: 0, x: s.x, y: s.y };
        hitCount += 1;
        pulse = 1;
        app.store.addScore(1);
        app.vibrate();
      }
      if (type === 'pointerup' || type === 'pointercancel') {
        press = null;
        app.invalidate();
      }
    },

    render(ctx) {
      if (!app) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const cw = app.canvas.width;
      const ch = app.canvas.height;
      ctx.fillStyle = '#0b0e15';
      ctx.fillRect(0, 0, cw, ch);
      ctx.fillStyle = '#101726';
      ctx.fillRect(0, Math.floor(ch * 0.55), cw, Math.ceil(ch * 0.45));

      if (!app.box) return;
      if (!m || cachedBox !== app.box) { cachedBox = app.box; layout(); }
      if (!m) return;

      const font = app.font;
      const a = m.arena;
      const k = m.k;
      app.applyDesignTransform(ctx);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      // ---- 头部 ----
      ctx.fillStyle = '#e4572e';
      ctx.font = Math.round(18 * k) + 'px ' + font;
      ctx.fillText('BATTLE CITY · 1985 NAMCO', m.box.left + m.bw / 2, m.top + 14 * k);

      ctx.fillStyle = '#f3ecd8';
      ctx.font = Math.round(56 * k) + 'px ' + font;
      ctx.fillText('坦克大战', m.box.left + m.bw / 2, m.titleY - 4 * k);

      ctx.fillStyle = '#93a1b8';
      ctx.font = Math.round(23 * k) + 'px ' + font;
      ctx.fillText('点中敌方坦克，立刻开炮 +1', m.box.left + m.bw / 2, m.subY - 2 * k);

      // ---- 战场 ----
      ctx.fillStyle = '#07090e';
      ctx.fillRect(a.x, a.y, a.w, a.h);
      // 淡淡的格线
      ctx.strokeStyle = 'rgba(120, 150, 200, 0.07)';
      ctx.lineWidth = 1;
      const gs = Math.max(24, a.w / 10);
      for (let gx = a.x + gs; gx < a.x + a.w; gx += gs) {
        ctx.beginPath(); ctx.moveTo(gx, a.y); ctx.lineTo(gx, a.y + a.h); ctx.stroke();
      }
      for (let gy = a.y + gs; gy < a.y + a.h; gy += gs) {
        ctx.beginPath(); ctx.moveTo(a.x, gy); ctx.lineTo(a.x + a.w, gy); ctx.stroke();
      }

      for (let i = 0; i < BLOCKS.length; i++) {
        const b = BLOCKS[i];
        drawBrick(ctx, a.x + a.w * b[0], a.y + a.h * b[1], a.w * b[2], a.h * b[3], k);
      }

      // 玩家坦克（下方中间，略微呼吸）
      const ts = targetSize();
      const px = a.x + a.w * 0.5;
      const py = a.y + a.h * 0.9;
      drawTank(ctx, px, py, ts * 0.98, '#e8c14a', '#2b3347', '#fff2b8');

      // 敌方坦克或爆炸
      if (fx) {
        const prog = Math.min(1, fx.t / 0.52);
        const er = ts * (0.25 + prog * 0.75);
        ctx.globalAlpha = Math.max(0, 1 - prog);
        ctx.strokeStyle = '#ffb347';
        ctx.lineWidth = 6 * k;
        ctx.beginPath(); ctx.arc(fx.x, fx.y, er, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = '#fff2b8';
        ctx.lineWidth = 3 * k;
        ctx.beginPath(); ctx.arc(fx.x, fx.y, er * 0.55, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#ffd166';
        ctx.beginPath(); ctx.arc(fx.x, fx.y, er * 0.3, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
      } else {
        const sp = spot();
        const bob = Math.sin(t * 2.6) * 3 * k;
        const isPressed = press && !press.moved && !fx;
        const ring = hitRadius();
        const glow = 0.28 + 0.16 * Math.sin(t * 3.1);
        ctx.strokeStyle = 'rgba(228, 87, 46, ' + glow.toFixed(2) + ')';
        ctx.lineWidth = 3 * k;
        ctx.beginPath(); ctx.arc(sp.x, sp.y + bob, ring, 0, Math.PI * 2); ctx.stroke();
        // 四角准星
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.lineWidth = 3 * k;
        for (let q = 0; q < 4; q++) {
          const ang = q * Math.PI / 2 + Math.PI / 4;
          const cx0 = sp.x + Math.cos(ang) * ring * 1.05;
          const cy0 = sp.y + bob + Math.sin(ang) * ring * 1.05;
          const s2 = ring * 0.16;
          ctx.beginPath();
          ctx.moveTo(cx0 - Math.cos(ang - Math.PI / 4) * s2, cy0 - Math.sin(ang - Math.PI / 4) * s2);
          ctx.lineTo(cx0, cy0);
          ctx.lineTo(cx0 + Math.cos(ang + Math.PI / 4) * s2, cy0 + Math.sin(ang + Math.PI / 4) * s2);
          ctx.stroke();
        }
        drawTank(ctx, sp.x, sp.y + bob, ts, '#e4572e', '#3a2630', '#ffb08a');
        if (isPressed) {
          ctx.strokeStyle = '#f2c94c';
          ctx.lineWidth = 6 * k;
          ctx.beginPath(); ctx.arc(sp.x, sp.y + bob, ring * 0.86, 0, Math.PI * 2); ctx.stroke();
        }
      }

      // 炮弹轨迹
      if (shot) {
        const p = Math.min(1, shot.t / 0.16);
        ctx.strokeStyle = '#fff2b8';
        ctx.lineWidth = 5 * k;
        ctx.beginPath();
        ctx.moveTo(shot.x1, shot.y1);
        ctx.lineTo(shot.x1 + (shot.x2 - shot.x1) * p, shot.y1 + (shot.y2 - shot.y1) * p);
        ctx.stroke();
      }

      // 打空的小叉
      for (let i = 0; i < misses.length; i++) {
        const ms = misses[i];
        const r = 12 * k + ms.t * 80 * k;
        ctx.globalAlpha = Math.max(0, 1 - ms.t / 0.32);
        ctx.strokeStyle = '#9fb2cc';
        ctx.lineWidth = 3 * k;
        ctx.beginPath();
        ctx.moveTo(ms.x - r, ms.y - r); ctx.lineTo(ms.x + r, ms.y + r);
        ctx.moveTo(ms.x + r, ms.y - r); ctx.lineTo(ms.x - r, ms.y + r);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }

      // 战场边框
      ctx.strokeStyle = '#f2c94c';
      ctx.lineWidth = 3 * k;
      ctx.strokeRect(a.x + 1.5 * k, a.y + 1.5 * k, a.w - 3 * k, a.h - 3 * k);
      ctx.fillStyle = 'rgba(242, 201, 76, 0.12)';
      ctx.fillRect(a.x, a.y, a.w, 5 * k);

      // ---- 底部：战绩 ----
      ctx.textAlign = 'left';
      ctx.fillStyle = '#f3ecd8';
      ctx.font = Math.round(25 * k) + 'px ' + font;
      ctx.fillText('击毁 ' + hitCount + ' 辆', a.x + 2 * k, m.footY);
      ctx.textAlign = 'right';
      ctx.fillStyle = '#93a1b8';
      ctx.font = Math.round(23 * k) + 'px ' + font;
      ctx.fillText('最高 ' + app.store.best + ' 分', a.x + a.w - 2 * k, m.footY);
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(147, 161, 184, 0.72)';
      ctx.font = Math.round(20 * k) + 'px ' + font;
      ctx.fillText('点一下开炮 · 原版关卡在下方入口', a.x + a.w / 2, m.footY + 34 * k);
    },
  };
}
