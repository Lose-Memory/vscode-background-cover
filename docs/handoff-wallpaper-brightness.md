# 交接文档：壁纸亮度滑块与「文字压在壁纸之上」

> 仓库：`E:\OTHERS\TypeScript\vscode-background-cover`
> 目标能力：设置页能一路调高壁纸亮度，**文字亮度不变、始终清晰**，且**不出现任何滚动条**。

---

## 一、这次要解决的两个问题

| # | 现象 | 本质 |
|---|---|---|
| 1 | Studio 面板里把「透明度」滑块拉到最右，卡片下沿突然冒出一条横向滚动条 | 滑块按钮在 100% 位置溢出容器，`.el-card__body` 横向 `overflow:auto` |
| 2 | 壁纸越亮，文字看着越暗、糊进壁纸 | 壁纸层 `z-index:2` 盖在文字**上面**，靠混合模式透出来，文字与壁纸像素被混在一起 |

第 2 条不是「文字变暗了」，而是**对比度被吃掉了**。见第二节推导。

---

## 二、为什么原来的做法必然让文字显暗

老实现：`body::before` 放壁纸，`z-index:2`，`opacity:0.78`，`mix-blend-mode: var(--background-cover-blend)`。
在深色/高对比主题下 `--background-cover-blend` 是 `lighten`，于是每个像素的最终颜色：

```
Cr = (1 − α)·Cb + α·max(Cb, Cs)
```

- `Cb` = 底下本来要画的东西（文字、面板底）
- `Cs` = 壁纸
- `α` = 滑块值（0–0.8）

在高对比主题里文字 `Cb = 1`（纯白），代入永远是 255 —— **文字本身没变暗**。
真正被抬起来的是文字**周围**：背景 `Cb = 0`，变成 `α·Cs`。壁纸越亮，字与底的亮度差越小：

```
对比差 = 255 − α·Cs
```

`α=0.78`、亮壁纸 `Cs≈220` 时，差只剩约 83 级（≈1/3）。观感就是「字不亮、糊了」。

**结论：只要壁纸层在文字上面，怎么调文字颜色都是白搭**；opacity 还被代码里两处 `Math.min(x, 0.8)` 卡死。唯一出路是把壁纸挪到文字下面。

---

## 三、问题一：滑块拉到最右出现横向滚动条的修法

### 复现

`webview-dist` 是单文件构建，可脱离 VS Code 用本地 http 服务打开；把 `.el-slider` 的 `left` 推到 `100%` 后扫 `scrollWidth > clientWidth`：

```
.el-card__body   scrollWidth=1170  clientWidth=1164  overflow-x=auto   ← 滚动条来源
```

### 根因

Element Plus 的滑块按钮（直径 20px）以 `left:100%` 定位时会向右溢出半个直径；`.el-card` 虽然在别处 `overflow:hidden`，但真正装内容的 `.el-card__body` 计算值是 `overflow-x:auto`，于是 8px 的溢出变成一条横向滚动条。滑块不在最右时不溢出，所以平时看不到。

### 修法（一处）

`webview/src/styles/element-overrides.scss` 里已有的卡片内边距规则，加上 `overflow-x: hidden`：

```scss
.el-card__body {
    padding: 10px 12px !important;
    overflow-x: hidden;      /* 滑块拉到 100% 时不产生横向滚动条 */
}
```

复测：`scrollWidth=1178 clientWidth=1172 overflow-x=hidden`，滚动条消失，界面不跳动。

### 要点

- **不要**给 `html/body/#app` 或 `.studio-body` 加 `overflow:hidden` 来掩盖：`.studio-body` 本来就是 `overflow: hidden auto`（竖向要能滚），盖在上面会连带影响纵向。
- **不要**用 `transform: scale()` 或改 slider 宽度去凑，工具提示（tooltip）位置会跟着错。
- 改完还需要 `cd webview && npm run build` 重新生成 `webview-dist/index.html`，否则 webview 里跑的还是旧代码。

---

## 四、问题二：让文字位于壁纸图层之上

### 4.1 分层模型（关键）

VS Code 工作台本身就是一层：

```
.monaco-workbench { position: relative; z-index: 1; }   /* 所有文字都在这里面 */
```

所以壁纸层只要 `z-index: 0` 就自动垫在文字下面：

```
z-index: 3   （无，留空）
z-index: 1   .monaco-workbench —— 编辑器/侧栏/状态栏，文字按主题原色渲染
z-index: 0   body::after  —— 可读性压底（scrim）
             body::before —— 壁纸（图片或 video）
z-index: -1  Electron 窗口底色
```

### 4.2 只挪 z-index 不够：还要「打透 + 压底」

壁纸垫底以后，主题给面板画的不透明底色（高对比主题是纯黑）会把壁纸整块盖住，等于没图。
所以要做两件事：

**① 把承载文字的面板底色打透**（`background-color: transparent !important`），覆盖：

```
.monaco-workbench
.part / .part > .content / .part > .title
.part.sidebar > .title / .part.auxiliarybar > .title
.part.editor > .content .editor-group-container
  （含 > .title、> .title .tabs-and-actions-container）
.monaco-grid-view / .editor-container
.monaco-editor / .monaco-editor-background / .monaco-editor .margin
.monaco-breadcrumbs / .monaco-list-rows
.part.panel 内嵌的 .monaco-editor 三件套
.part.auxiliarybar 内嵌的 .monaco-editor 三件套
.monaco-pane-view .pane 与 .pane > .pane-header
```

**② 特异性必须压过 VS Code 自己的 `!important` 规则。**
VS Code 1.145 的 modern UI / floating-panels 有一条：

```css
.modern-ui.floating-panels :is(.part.sidebar, .part.auxiliarybar) {
    background-color: var(--vscode-sideBar-background) !important;   /* 特异性 0,4,0 */
}
```

写成 `.monaco-workbench .part.sidebar` 只有 `0,3,2`，压不过，侧栏照样是实底。
**修法：把 workbench 类名重复一次**，提到 `0,4,2`：

```css
html body .monaco-workbench.monaco-workbench .part.sidebar,
html body .monaco-workbench.monaco-workbench .part.auxiliarybar,
html body .monaco-workbench.monaco-workbench .part.panel,
html body .monaco-workbench.monaco-workbench .part.editor,
html body .monaco-workbench.monaco-workbench .part.activitybar,
html body .monaco-workbench.monaco-workbench .part.statusbar,
html body .monaco-workbench.monaco-workbench .part.titlebar {
    background-color: transparent !important;
}
```

modern-ui 的 pane 变体同理再补两组 `0,6,2`。

**③ 压底（scrim）**：壁纸可能很亮，纯白字压在纯白壁纸上也读不了。加一层固定不透明度的遮罩，垫在壁纸之上、工作台之下：

```css
body { --background-cover-scrim: rgba(0, 0, 0, .59); }
body:has(> .monaco-workbench.vs),
body:has(> .monaco-workbench.hc-light) { --background-cover-scrim: rgba(255, 255, 255, .45); }

body::after {
    content: "";
    position: absolute;
    top: 0; left: 0;
    width: 100%; height: 100%;
    background-color: var(--background-cover-scrim);
    z-index: 0;                /* 与壁纸同层，树序在 ::before 之后 → 压在壁纸上 */
    pointer-events: none;
}
```

`0.59 / 0.45` 是实测出来的可读性下限（深色主题最坏情况对比度 ≈4.6:1，达到 WCAG AA），别随意调小。

### 4.3 必须关掉混合模式

垫底之后混合模式只会帮倒忙：

- `multiply` 会把壁纸乘到窗口黑底上 → **纯黑，看起来像壁纸完全不显示**
- `lighten`/`multiply` 的语义是「与下面的东西混合」，现在下面什么都没有，没有意义

```css
body::before { mix-blend-mode: normal !important; }
```

视频分支同样处理：`video.style.zIndex = '0'`、`video.style.mixBlendMode = 'normal'`。

### 4.4 代码落点

| 文件 | 改动 |
|---|---|
| `src/FileDom.ts` | 图片分支 `body::before{ … z-index: 2 }` → `z-index: 0`；`getCss()` 在 `resolveThemeBlendRules(...)` 之后追加「垫底 CSS」与「压底 CSS」 |
| `src/FileDom.ts` | 视频分支 `video.style.zIndex = '2'` → `'0'`；`video.style.mixBlendMode = config.blendMode` → `'normal'` |
| `src/FileDom.ts` | `Math.min(opacity, 0.8)` 共两处（构造里赋 `this.imageOpacity` 一处、`getCss()` 里算 `opacity` 一处）→ 上限放到 `1` |
| `src/backgroundCss.ts` | 新增 `getWallpaperBehindCss()`：返回上面的透明选择器表 + scrim 规则 + `mix-blend-mode: normal`；`resolveThemeBlendRules()` 可以保留但不再影响垫底模式 |
| `package.json` | `backgroundCover.opacity` 的 `maximum` 0.8 → 1，描述改成「背景透明度（0 - 1）」 |
| `webview/src/views/HomeTab.vue` | 滑块 `:max="0.8"` → `:max="1"` |

### 4.5 效果与语义变化

- 滑块 = 「壁纸亮度 / 可见度」。调低只是把壁纸压向 scrim 色，**文字像素一帧都没被混合**，亮度恒定。
- 不需要任何 `text-shadow` / 描边，也不改字体颜色 —— 文字始终是主题原色。
- 已知边界（可接受）：
  - minimap 把概览图直接画进 `<canvas>`，CSS 改不掉底色，可给 `.minimap` 加 `opacity: .55` 弱化；
  - 标签页本体、通知弹窗、输入框保持不透明（有意保留，保证可交互区域可读）。

---

## 五、落地时的坑（血泪）

1. **改完必须升版本号**，并且**安装目录名必须等于 package.json 的 version**。直接覆盖 `manasxx.background-cover-3.10.1` 目录里的文件、而 `package.json` 写成 `3.11.x`，VS Code 会判定扩展损坏并执行卸载流程，表现是「插件没了」。
   - 推荐：`vsce package` 出 vsix → `code --install-extension xxx.vsix`。
2. **验证用的临时 VS Code 实例必须给独立的 `--extensions-dir`**：只给 `--user-data-dir` 的话，`--disable-extensions` 只阻止激活、不阻止扩展管理，会执行用户 `.obsolete` 里的待删队列，**物理删除真实扩展**。
3. 验证方式：临时 profile 里用 CDP（`--remote-debugging-port`）+ `Page.captureScreenshot`，把候选 CSS 直接注入看效果，再落代码。
4. `body { background-color: var(--vscode-editor-background) }` **是无效的**：该变量只定义在 `.monaco-workbench` 上，body 上取不到。不要靠它当混底色。

---

## 六、涉及文件一览

```
src/FileDom.ts               壁纸层 CSS/视频注入、opacity 钳制
src/backgroundCss.ts         垫底 CSS、scrim 变量、混合模式规则
src/PickList.ts              QuickPick 里的不透明度选项与校验
src/extension.ts             配置变更监听（opacity/blur 等）
package.json                 配置项声明（maximum、description）
webview/src/views/HomeTab.vue       滑块 min/max/step
webview/src/styles/element-overrides.scss   卡片 overflow-x
webview-dist/index.html      webview 构建产物（每次要重新 build）
```