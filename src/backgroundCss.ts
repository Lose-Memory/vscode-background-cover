/**
 * 背景 CSS 片段生成（借鉴 shalldie/vscode-background 的 ChecksumsPatchGenerator /
 * ThemePatchGenerator）：
 * - getCorruptionWarningCss：用 CSS `:has()` 屏蔽 VS Code 的"安装损坏"校验和提示
 *   （16 种语言全覆盖，用户完全无感）；
 * - resolveBlendModeDeclaration / resolveThemeBlendRules：auto 混合模式改为 CSS 变量 +
 *   `:has()` 主题感知，主题切换由 CSS 即时生效，不再需要扩展侧监听/重打补丁；
 * - getTransitionCss：背景切换的淡入淡出过渡（尊重系统的"减少动态效果"设置）。
 *
 * 纯逻辑模块，不依赖 vscode API，方便单元测试。
 */

// ---- 校验和"安装损坏"提示 -----------------------------------------------------
// 文案来自 VS Code integrityService 的多语言翻译，与参考项目 shalldie/vscode-background
// 的 ChecksumsPatchGenerator 保持一致。除完整句外，保留两条短匹配兜底
// （aria-label 子串匹配，长句能覆盖短句，多保留两条无害）。
export const CORRUPTION_TRANSLATIONS: string[] = [
    // en, default
    'installation appears to be corrupt. Please reinstall.',
    // cs
    'je pravděpodobně poškozená. Proveďte prosím přeinstalaci.',
    // de
    'Installation ist offenbar beschädigt. Führen Sie eine Neuinstallation durch.',
    // es
    'parece estar dañada. Vuelva a instalar.',
    // fr
    'semble être endommagée. Effectuez une réinstallation.',
    // it
    'sembra danneggiata. Reinstallare.',
    // ja
    'インストールが壊れている可能性があります。再インストールしてください。',
    // ko
    '설치가 손상된 것 같습니다. 다시 설치하세요.',
    // pl
    'prawdopodobnie jest uszkodzona. Spróbuj zainstalować ponownie.',
    // pt-BR
    'parece estar corrompida. Reinstale-o.',
    // qps-ploc
    'ïñstællætïøñ æppëærs tø þë çørrµpt. Plëæsë rëïñstæll.',
    // ru
    'повреждена. Повторите установку.',
    // tr
    'yüklemeniz bozuk gibi görünüyor. Lütfen yeniden yükleyin.',
    // zh-hans
    '安装似乎损坏。请重新安装。',
    // zh-hant
    '安裝似乎已損毀。請重新安裝。',
    // 短匹配兜底（兼容只包含片段的通知文本）
    'installation appears to be corrupt',
    '安装似乎损坏'
];

/**
 * 生成屏蔽"安装损坏"通知的 CSS。选择器中的单引号会转义，避免破坏属性选择器。
 */
export function getCorruptionWarningCss(): string {
    return CORRUPTION_TRANSLATIONS.map((trans) => {
        const escaped = trans.replace(/'/g, "\\'");
        return `
        .notification-toast-container:has([aria-label*='${escaped}']) {
            display: none;
        }
        `;
    }).join('');
}

// ---- 混合模式 ----------------------------------------------------------------
/**
 * 主题感知混合模式的 CSS 变量名。auto 模式下背景层使用该变量，
 * 深浅主题的取值由下面的 :has() 规则即时切换。
 */
export const BLEND_CSS_VAR = '--background-cover-blend';

/**
 * 解析混合模式的声明片段：
 * - auto（或空）：`mix-blend-mode: var(--background-cover-blend);`
 * - multiply / lighten：直接写死。
 */
export function resolveBlendModeDeclaration(mode: string): string {
    const normalized = (mode || '').toLowerCase();
    if (normalized === 'multiply' || normalized === 'lighten') {
        return `mix-blend-mode: ${normalized};`;
    }
    return `mix-blend-mode: var(${BLEND_CSS_VAR});`;
}

/** auto 模式下背景层应使用的 mix-blend-mode 值（注入视频 config 用）。 */
export function resolveBlendModeValue(mode: string): string {
    const normalized = (mode || '').toLowerCase();
    if (normalized === 'multiply' || normalized === 'lighten') {
        return normalized;
    }
    return `var(${BLEND_CSS_VAR})`;
}

/**
 * auto 模式的主题感知规则。语义与旧 BlendHelper.autoBlendModel() 完全一致：
 * 浅色 → multiply；深色（vs-dark）→ lighten；高对比黑（hc-black）→ lighten；
 * 高对比白（hc-light）→ multiply（走默认值）。
 * 非 auto 模式返回空串。
 */
export function resolveThemeBlendRules(mode: string): string {
    const normalized = (mode || '').toLowerCase();
    if (normalized !== 'auto' && normalized !== '') {
        return '';
    }
    return `
        body { ${BLEND_CSS_VAR}: multiply; }
        body:has(> .monaco-workbench.vs-dark) { ${BLEND_CSS_VAR}: lighten; }
        body:has(> .monaco-workbench.hc-black) { ${BLEND_CSS_VAR}: lighten; }
    `;
}

// ---- 壁纸垫底 + 可读性压底 ------------------------------------------------------
/**
 * 壁纸垫底方案（思路来自 DSH 桌面端的 wallpaper-engine）：
 * - 壁纸层放到 `.monaco-workbench` 下方（壁纸 z-index 0，工作台自身 z-index 1）；
 * - 面板底色打透，壁纸从面板下面透出来；
 * - 壁纸与工作台之间再铺一层统一的压底（body::after），把壁纸整体压到固定的
 *   可读性下限。压底强度取 DSH 实测值：深色 0.59、浅色 0.45 —— 壁纸拉满时，
 *   底色亮度只有 41% / 55%，文字对比度不会低于约 4.6:1。
 * - 压底强度随透明度等比缩放：透明度调低时壁纸本来就淡，压底也跟着减弱，
 *   否则界面会被一层固定的暗膜整体压暗（透明度 0 时应当恢复主题原样）。
 * 文字本身的颜色、阴影、字号一律不动。
 *
 * 为什么能压过主题色：主题背景色是运行时注入的样式表（非 !important），
 * 任何 !important 声明都赢它；只有 modern-ui / floating-panels 的少量
 * `!important` 规则需要靠特异性压过（最高到 0,5,0），所以 pane 的两组规则
 * 显式带上 `.part.sidebar` / `.part.auxiliarybar`，`.part` 本身的规则则
 * 重复一次 `.monaco-workbench` 抬高特异性。
 *
 * 刻意保留不透明的：标签页、输入框、下拉、通知、终端 —— 需要实底才可读。
 */
export const SCRIM_CSS_VAR = '--background-cover-scrim';

/** 压底强度（等效不透明度），与 DSH wallpaper-engine 的 READABILITY_FLOOR 对齐。 */
const SCRIM_DARK = 0.59;
const SCRIM_LIGHT = 0.45;

export function getWallpaperBehindCss(opacity = 1): string {
    // 压底强度按壁纸不透明度等比缩放，透明度为 0 时不压底（恢复主题原样）。
    const scale = Math.min(Math.max(opacity, 0), 1);
    const darkScrim = Number((SCRIM_DARK * scale).toFixed(3));
    const lightScrim = Number((SCRIM_LIGHT * scale).toFixed(3));
    return `
        body { ${SCRIM_CSS_VAR}: rgba(0, 0, 0, ${darkScrim}); }
        body:has(> .monaco-workbench.vs),
        body:has(> .monaco-workbench.hc-light) { ${SCRIM_CSS_VAR}: rgba(255, 255, 255, ${lightScrim}); }
        body::after {
            content: "";
            position: absolute;
            top: 0;
            left: 0;
            width: 100%;
            height: 100%;
            background-color: var(${SCRIM_CSS_VAR});
            z-index: 0;
            pointer-events: none;
        }
        /* 壁纸层已经垫在工作台下面，混合模式在这一层没有意义：
           主题类名既不是 vs-dark 也不是 hc-black 时，auto 会退回 multiply，
           与窗口黑底相乘就是纯黑（看起来＝壁纸完全不显示）。这里强制 normal。 */
        body::before { mix-blend-mode: normal !important; }
        html body .monaco-workbench,
        html body .monaco-workbench .part,
        html body .monaco-workbench .part > .content,
        html body .monaco-workbench .part > .title,
        html body .monaco-workbench .part.sidebar > .title,
        html body .monaco-workbench .part.auxiliarybar > .title,
        html body .monaco-workbench .part.editor > .content .editor-group-container,
        html body .monaco-workbench .part.editor > .content .editor-group-container > .title,
        html body .monaco-workbench .part.editor > .content .editor-group-container > .title .tabs-and-actions-container,
        html body .monaco-workbench .monaco-editor,
        html body .monaco-workbench .monaco-grid-view,
        html body .monaco-workbench .editor-container,
        html body .monaco-workbench .monaco-editor .monaco-editor-background,
        html body .monaco-workbench .monaco-editor .margin,
        html body .monaco-workbench .monaco-breadcrumbs,
        html body .monaco-workbench .monaco-list-rows,
        /* 缩略图是一块画布，底色由 Monaco 画进 canvas，CSS 改不掉；
           半透明后它才不会在壁纸上糊成一条黑带。 */
        html body .monaco-workbench .minimap,
        html body .monaco-workbench .part.panel > .content .monaco-editor,
        html body .monaco-workbench .part.panel > .content .monaco-editor .monaco-editor-background,
        html body .monaco-workbench .part.panel > .content .monaco-editor .margin,
        html body .monaco-workbench .part.auxiliarybar > .content .monaco-editor,
        html body .monaco-workbench .part.auxiliarybar > .content .monaco-editor .monaco-editor-background,
        html body .monaco-workbench .part.auxiliarybar > .content .monaco-editor .margin,
        /* 侧栏 / 辅助栏 / 面板自身的底色由 modern-ui 的 0,4,0 !important 规则上色，
           普通 html body .monaco-workbench .part.sidebar 只有 0,3,2，压不住；
           多带一个 .monaco-workbench 提到 0,4,2 才生效。 */
        html body .monaco-workbench.monaco-workbench .part.sidebar,
        html body .monaco-workbench.monaco-workbench .part.auxiliarybar,
        html body .monaco-workbench.monaco-workbench .part.panel,
        html body .monaco-workbench.monaco-workbench .part.editor,
        html body .monaco-workbench.monaco-workbench .part.activitybar,
        html body .monaco-workbench.monaco-workbench .part.statusbar,
        html body .monaco-workbench.monaco-workbench .part.titlebar,
        html body .monaco-workbench .monaco-pane-view .pane,
        html body .monaco-workbench .monaco-pane-view .pane > .pane-header,
        html body .monaco-workbench.modern-ui .part.sidebar .monaco-pane-view .pane,
        html body .monaco-workbench.modern-ui .part.auxiliarybar .monaco-pane-view .pane,
        html body .monaco-workbench.modern-ui .part.sidebar .monaco-pane-view .pane > .pane-header,
        html body .monaco-workbench.modern-ui .part.auxiliarybar .monaco-pane-view .pane > .pane-header {
            background-color: transparent !important;
        }
        html body .monaco-workbench .minimap {
            opacity: .55 !important;
        }
        /* 高对比度黑主题把标签页、输入框、按钮整块填成 #000，垫上壁纸之后
           就是一块块纯黑方块。这里不把控件打透（打透会丢 hover、校验态和
           边框），只把它引用的主题色换成「同色的半透明版本」——边框、hover、
           校验仍然按主题规则走，只是底色不再是不透明的黑。
           自定义属性不能自引用成环（--x: color-mix(..., var(--x)) 会失效），
           所以先把主题值抄到一组 --bc-* 变量上，再在控件元素上覆写 --vscode-*。 */
        html body .monaco-workbench {
            --bc-input-bg: var(--vscode-input-background, transparent);
            --bc-button-bg: var(--vscode-button-background, transparent);
            --bc-button2-bg: var(--vscode-button-secondaryBackground, transparent);
            --bc-tab-active-bg: var(--vscode-tab-activeBackground, transparent);
            --bc-tab-inactive-bg: var(--vscode-tab-inactiveBackground, transparent);
        }
        html body .monaco-workbench .monaco-inputbox,
        html body .monaco-workbench .scm-view .scm-editor {
            --vscode-input-background: color-mix(in srgb, var(--bc-input-bg) 50%, transparent);
        }
        html body .monaco-workbench .monaco-button {
            --vscode-button-background: color-mix(in srgb, var(--bc-button-bg) 65%, transparent);
            --vscode-button-secondaryBackground: color-mix(in srgb, var(--bc-button2-bg) 65%, transparent);
        }
        html body .monaco-workbench .part.editor > .content .editor-group-container > .title .tabs-container > .tab {
            --vscode-tab-inactiveBackground: color-mix(in srgb, var(--bc-tab-inactive-bg) 25%, transparent);
            --vscode-tab-unfocusedInactiveBackground: color-mix(in srgb, var(--bc-tab-inactive-bg) 25%, transparent);
        }
        html body .monaco-workbench .part.editor > .content .editor-group-container > .title .tabs-container > .tab.active {
            --vscode-tab-activeBackground: color-mix(in srgb, var(--bc-tab-active-bg) 40%, transparent);
            --vscode-tab-unfocusedActiveBackground: color-mix(in srgb, var(--bc-tab-active-bg) 40%, transparent);
        }
    `;
}

// ---- 过渡动画 ----------------------------------------------------------------
/**
 * 背景层过渡动画声明（放在 body::before 规则内部）。开关关闭时不输出。
 */
export function getTransitionDeclaration(enabled: boolean): string {
    return enabled ? 'transition: opacity .25s ease, filter .25s ease;' : '';
}

/**
 * 过渡动画的"减少动态效果"兜底规则（顶层 @media，尊重系统减少动效偏好）。
 */
export function getTransitionReducedMotionCss(enabled: boolean): string {
    if (!enabled) {
        return '';
    }
    return `
        @media (prefers-reduced-motion: reduce) {
            body::before { transition: none; }
        }
    `;
}
