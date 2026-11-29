/**
 * 终端面板的背景是一块 xterm.js 的 WebGL canvas：底色由主题色
 * `terminal.background` 的 JS 值直接画进像素，CSS 变量和注入样式都改不到它
 * （问题/输出/端口/调试控制台是 DOM 渲染的面板，所以只有终端留黑底）。
 *
 * xterm 只在主题背景带透明度时才画透明底，因此这里把
 * `workbench.colorCustomizations.terminal.background` 合并成 `#00000000`，
 * 关闭背景 / 卸载补丁时再还原成用户原来的值。
 */
import { ConfigurationTarget, workspace } from 'vscode';
import { getContext } from './global';

const TRANSPARENT_TERMINAL_BACKGROUND = '#00000000';
const TERMINAL_BACKGROUND_KEY = 'terminal.background';
const PREVIOUS_STATE_KEY = 'ext_backgroundCover_terminal_bg';

interface PreviousTerminalBackground {
    hadValue: boolean;
    value?: string;
}

type ColorCustomizations = Record<string, unknown>;

/**
 * 读取用户级（Global）的 colorCustomizations。工作区级的不动：那是用户针对
 * 某个项目的显式设置，工作区值本来也会覆盖全局值。
 * 旧版可能把 colorCustomizations 存成字符串，这种形态无法安全合并，返回 undefined。
 */
function readGlobalColorCustomizations(): ColorCustomizations | undefined {
    const inspected = workspace.getConfiguration('workbench').inspect<unknown>('colorCustomizations');
    const globalValue = inspected?.globalValue;
    if (globalValue === undefined || globalValue === null) {
        return {};
    }
    if (typeof globalValue !== 'object' || Array.isArray(globalValue)) {
        return undefined;
    }
    return { ...(globalValue as ColorCustomizations) };
}

/** 应用背景后调用：确保终端主题背景为全透明。 */
export async function ensureTransparentTerminalBackground(): Promise<boolean> {
    try {
        const customizations = readGlobalColorCustomizations();
        if (!customizations) {
            return false;
        }
        if (customizations[TERMINAL_BACKGROUND_KEY] === TRANSPARENT_TERMINAL_BACKGROUND) {
            return false;
        }

        const context = getContext();
        if (!context.globalState.get(PREVIOUS_STATE_KEY)) {
            const previous = customizations[TERMINAL_BACKGROUND_KEY];
            await context.globalState.update(PREVIOUS_STATE_KEY, {
                hadValue: Object.prototype.hasOwnProperty.call(customizations, TERMINAL_BACKGROUND_KEY),
                value: typeof previous === 'string' ? previous : undefined
            });
        }

        customizations[TERMINAL_BACKGROUND_KEY] = TRANSPARENT_TERMINAL_BACKGROUND;
        await workspace.getConfiguration('workbench').update(
            'colorCustomizations',
            customizations,
            ConfigurationTarget.Global
        );
        return true;
    } catch (error) {
        console.warn('[BackgroundCover] Failed to make terminal background transparent:', error);
        return false;
    }
}

/** 关闭背景 / 卸载补丁后调用：还原终端背景色。用户后来自己改过就不动。 */
export async function restoreTerminalBackground(): Promise<void> {
    try {
        const context = getContext();
        const state: PreviousTerminalBackground | undefined = context.globalState.get(PREVIOUS_STATE_KEY);
        if (!state) {
            return;
        }
        await context.globalState.update(PREVIOUS_STATE_KEY, undefined);

        const customizations = readGlobalColorCustomizations();
        if (!customizations) {
            return;
        }
        if (customizations[TERMINAL_BACKGROUND_KEY] !== TRANSPARENT_TERMINAL_BACKGROUND) {
            return;
        }

        if (state.hadValue && state.value !== undefined) {
            customizations[TERMINAL_BACKGROUND_KEY] = state.value;
        } else {
            delete customizations[TERMINAL_BACKGROUND_KEY];
        }
        await workspace.getConfiguration('workbench').update(
            'colorCustomizations',
            customizations,
            ConfigurationTarget.Global
        );
    } catch (error) {
        console.warn('[BackgroundCover] Failed to restore terminal background:', error);
    }
}