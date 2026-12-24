// Feed 首屏：和封面同构的《坦克大战》海报。
// 中部是原版标题菜单截图，底部金色「立即开战」胶囊是唯一的自绘详情入口。
// 点按入口后返回 'enter-detail'，由 main.js 调用 dy.enterDetail() 进入详情页。

const TAP_SLOP = 22;
const TAP_TIME = 750;

const POSTER_SRC = 'assets/cover.png';
const POSTER_W = 1080;
const POSTER_H = 1920;
// 封面里金色胶囊的像素范围（1080×1920 坐标系）
const BTN = { x: 357, y: 1390, w: 366, h: 100 };

let app = null;
let posterReady = false;
let posterFailed = false;
const poster = new Image();
poster.onload = function () {
  posterReady = true;
  if (app) app.invalidate();
};
poster.onerror = function () {
  posterReady = true;
  posterFailed = true;
  if (app) app.invalidate();
};
poster.src = POSTER_SRC;

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

export function createScene() {
  let press = null;
  let boxed = null;
  let clock = 0;

  function layout() {
    if (!app) {
      boxed = null;
      return;
    }
    // 背景海报铺满当前内容视口（容器规范要求 Feed 背景铺满），不再缩在居中安全框里。
    // 海报里的 NES 画面宽度 = 672 * s；Detail 的屏幕宽度按同一公式取，两边 CSS 像素一致。
    const b = app.viewport;
    const bw = b.right - b.left;
    const bh = b.bottom - b.top;
    const s = Math.min(bw / POSTER_W, bh / POSTER_H);
    const x = b.left + (bw - POSTER_W * s) / 2;
    const y = b.top + (bh - POSTER_H * s) / 2;
    const btn = {
      left: x + BTN.x * s,
      top: y + BTN.y * s,
      right: x + (BTN.x + BTN.w) * s,
      bottom: y + (BTN.y + BTN.h) * s,
    };
    const cx = (btn.left + btn.right) / 2;
    const cy = (btn.top + btn.bottom) / 2;
    const hw = Math.max(88, btn.right - btn.left) / 2;
    const hh = Math.max(88, btn.bottom - btn.top) / 2;
    boxed = {
      s: s,
      x: x,
      y: y,
      btn: btn,
      hit: { left: cx - hw, top: cy - hh, right: cx + hw, bottom: cy + hh },
    };
  }

  function inside(point, rect) {
    return point.x >= rect.left && point.x <= rect.right && point.y >= rect.top && point.y <= rect.bottom;
  }

  function hitButton(point) {
    return !!boxed && inside(point, boxed.hit);
  }

  function drawFallback(ctx) {
    const b = app.box;
    const cx = (b.left + b.right) / 2;
    ctx.fillStyle = '#0a1124';
    ctx.fillRect(b.left, b.top, b.right - b.left, b.bottom - b.top);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#e28a4a';
    ctx.font = '600 24px ' + app.font;
    ctx.fillText('BATTLE CITY · 1985 NAMCO', cx, b.top + (b.bottom - b.top) * 0.17);
    ctx.fillStyle = '#f7eed6';
    ctx.font = '700 84px ' + app.font;
    ctx.fillText('坦克大战', cx, b.top + (b.bottom - b.top) * 0.29);
    ctx.fillStyle = '#b9c8e0';
    ctx.font = '400 27px ' + app.font;
    ctx.fillText('红白机原版 · 手机触屏开打', cx, b.top + (b.bottom - b.top) * 0.42);

    const bx = (b.left + b.right) / 2 - 150;
    const by = b.top + (b.bottom - b.top) * 0.8;
    ctx.fillStyle = '#f2c14e';
    roundRectPath(ctx, bx, by, 300, 88, 44);
    ctx.fill();
    ctx.fillStyle = '#1c1408';
    ctx.font = '700 44px ' + app.font;
    ctx.fillText('立即开战', cx, by + 46);
  }

  function render(ctx) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#070c1a';
    ctx.fillRect(0, 0, app.canvas.width, app.canvas.height);
    if (!boxed) return;
    app.applyDesignTransform(ctx);

    if (posterReady && !posterFailed) {
      ctx.drawImage(poster, boxed.x, boxed.y, POSTER_W * boxed.s, POSTER_H * boxed.s);
    } else if (posterFailed) {
      drawFallback(ctx);
    }

    // 自绘入口的呼吸描边（不改变封面元素的位置和尺寸）
    if (posterReady && !posterFailed) {
      const grow = 3 + 4 * Math.sin(clock * 3.1);
      ctx.save();
      ctx.globalAlpha = 0.32 + 0.22 * Math.sin(clock * 3.1);
      ctx.strokeStyle = '#ffe08a';
      ctx.lineWidth = 5;
      roundRectPath(ctx, boxed.btn.left - grow, boxed.btn.top - grow,
        boxed.btn.right - boxed.btn.left + grow * 2, boxed.btn.bottom - boxed.btn.top + grow * 2,
        (boxed.btn.bottom - boxed.btn.top) / 2 + grow);
      ctx.stroke();
      ctx.restore();
    }

    // 按下反馈：入口上盖一层淡淡的高光
    if (press) {
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = '#ffffff';
      roundRectPath(ctx, boxed.btn.left, boxed.btn.top,
        boxed.btn.right - boxed.btn.left, boxed.btn.bottom - boxed.btn.top,
        (boxed.btn.bottom - boxed.btn.top) / 2);
      ctx.fill();
      ctx.restore();
    }
  }

  return {
    name: 'feed',
    isReady: function () {
      return posterReady;
    },
    mount: function (host) {
      app = host;
      press = null;
      clock = 0;
      layout();
    },
    unmount: function () {
      press = null;
    },
    onLayout: function () {
      layout();
    },
    cancelPress: function () {
      press = null;
    },
    update: function (dt) {
      clock += dt;
      return true;
    },
    onPointer: function (type, point, e) {
      const id = e && e.pointerId;
      if (type === 'pointerdown') {
        if (hitButton(point)) {
          press = { id: id, x: point.x, y: point.y, time: performance.now(), moved: false };
        }
        return;
      }
      if (!press || id !== press.id) return;
      if (type === 'pointermove') {
        if (Math.hypot(point.x - press.x, point.y - press.y) > TAP_SLOP) press.moved = true;
      } else if (type === 'pointerup') {
        const ok = !press.moved && performance.now() - press.time <= TAP_TIME && hitButton(point);
        press = null;
        if (ok) return 'enter-detail';
      } else if (type === 'pointercancel') {
        press = null;
      }
    },
    render: render,
  };
}
