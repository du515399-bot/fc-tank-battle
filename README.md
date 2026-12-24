# fc坦克大战

红白机原版《Battle City（坦克大战）》的抖音小站互动内容版本。用浏览器里的 `jsnes` 直接跑原版 ROM，不是重制：砖墙、敌人、音效和 STAGE 选关都来自原版。

- 平台：抖音小站（抖音互动内容，Canvas 2D）
- 画幅：竖屏 720×1560
- 原版：Battle City (J)，1985 NAMCO

## 操作

| 按键 | 作用 |
| --- | --- |
| 方向键 | 移动坦克 |
| A | 开火 |
| START | 标题确认 / 选关确认 / 游戏中暂停 |

标题画面按 START → 选关画面（A 切换关卡）→ 再按 START 开打。

## 运行与校验

需要抖音小站 CLI（抖音互动内容 CLI）：

```powershell
douyin-interact-bridge-cli check .
douyin-interact-bridge-cli preview . --no-open
```

工程结构：

- `main.js`：抖音小站生命周期、Canvas 排版、场景切换与安全区
- `scenes/feed.js`：推荐流卡片里的点击小游戏
- `scenes/detail.js`：详情页里的完整 NES 模拟器（方向键、A、START）
- `detail/assets/battle-city.json`：原版 ROM 的字节数组（由 `Battle City (J).nes` 转换）
- `detail/assets/audio/`：离线录制的原版音频（开场曲、开火、砖碎、跳弹、引擎循环）
- `vendor/jsnes.bundle.js`：打包后的 jsnes NES 模拟器

## 音频说明

原版 FC 战场没有贯穿全程的 BGM：只有开场的 Stage Start 短曲、结算/高分曲和各类音效。本版本收录了开场曲、开火、砖块碎裂、弹跳和进关后的低频引擎循环声。音频均为离线录好的 MP3，第一次点按后播放，切到后台自动暂停。

## 版权

Battle City © 1980 1985 NAMCO LTD. 原版 ROM、音乐与美术版权归其权利人所有。本仓库用于个人学习与怀旧，请勿用于商业用途。
