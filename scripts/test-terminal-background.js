/**
 * 终端透明背景的回归测试：
 *
 *     npm run test:unit   (包含本脚本)
 *     node scripts/test-terminal-background.js
 *
 * 覆盖 terminalBackground 模块对 workbench.colorCustomizations 的合并与还原：
 * - 应用背景时写入 terminal.background = #00000000，保留其它自定义色；
 * - 关闭背景/卸载时只撤销自己写的那一项，用户原来的值要还原；
 * - 用户后来自己改过就不要再动；旧版字符串形态不碰。
 */
'use strict';

const assert = require('assert').strict;
const Module = require('module');

let settings = {};
let rejectWrites = false;
const globalState = new Map();

class MockEventEmitter {
    constructor() { this.event = () => ({ dispose() {} }); }
    fire() {}
    dispose() {}
}

const mockVscode = {
    ConfigurationTarget: { Global: 1 },
    EventEmitter: MockEventEmitter,
    workspace: {
        getConfiguration: () => ({
            inspect: (key) => ({ globalValue: settings[key] }),
            update: async (key, value) => {
                if (rejectWrites) { throw new Error('settings write failed'); }
                settings[key] = value === undefined ? undefined : JSON.parse(JSON.stringify(value));
            }
        })
    }
};

const originalLoad = Module._load;
Module._load = function (request) {
    if (request === 'vscode') { return mockVscode; }
    return originalLoad.apply(this, arguments);
};

let setContext, ensureTransparentTerminalBackground, restoreTerminalBackground;
try {
    ({ setContext } = require('../out/global'));
    ({ ensureTransparentTerminalBackground, restoreTerminalBackground } = require('../out/terminalBackground'));
} finally {
    Module._load = originalLoad;
}

const context = {
    globalState: {
        get: (key, fallback) => (globalState.has(key) ? globalState.get(key) : fallback),
        update: async (key, value) => {
            if (value === undefined) { globalState.delete(key); } else { globalState.set(key, value); }
        }
    }
};
setContext(context);

let failures = 0;
async function test(name, run) {
    settings = {};
    globalState.clear();
    rejectWrites = false;
    try {
        await run();
        console.log(`PASS ${name}`);
    } catch (error) {
        failures++;
        console.error(`FAIL ${name}: ${error.message}`);
    }
}

async function main() {
    await test('ensure adds transparent terminal background and keeps other keys', async () => {
        settings.colorCustomizations = { 'editor.background': '#101010', '[Dark]': { 'terminal.background': '#222222' } };
        assert.equal(await ensureTransparentTerminalBackground(), true);
        assert.deepEqual(settings.colorCustomizations, {
            'editor.background': '#101010',
            '[Dark]': { 'terminal.background': '#222222' },
            'terminal.background': '#00000000'
        });
    });

    await test('ensure is idempotent', async () => {
        settings.colorCustomizations = { 'terminal.background': '#00000000' };
        assert.equal(await ensureTransparentTerminalBackground(), false);
        assert.equal(globalState.size, 0);
    });

    await test('restore removes only the injected key', async () => {
        settings.colorCustomizations = { 'editor.background': '#101010' };
        await ensureTransparentTerminalBackground();
        await restoreTerminalBackground();
        assert.deepEqual(settings.colorCustomizations, { 'editor.background': '#101010' });
        assert.equal(globalState.size, 0);
    });

    await test('restore brings back the previous terminal background', async () => {
        settings.colorCustomizations = { 'terminal.background': '#123456' };
        await ensureTransparentTerminalBackground();
        await restoreTerminalBackground();
        assert.deepEqual(settings.colorCustomizations, { 'terminal.background': '#123456' });
    });

    await test('restore leaves a later user change alone', async () => {
        settings.colorCustomizations = {};
        await ensureTransparentTerminalBackground();
        settings.colorCustomizations['terminal.background'] = '#abcdef';
        await restoreTerminalBackground();
        assert.equal(settings.colorCustomizations['terminal.background'], '#abcdef');
        assert.equal(globalState.size, 0);
    });

    await test('restore without a recorded state is a no-op', async () => {
        settings.colorCustomizations = { 'terminal.background': '#00000000' };
        await restoreTerminalBackground();
        assert.deepEqual(settings.colorCustomizations, { 'terminal.background': '#00000000' });
    });

    await test('settings write failure is swallowed', async () => {
        rejectWrites = true;
        assert.equal(await ensureTransparentTerminalBackground(), false);
        await restoreTerminalBackground();
    });

    await test('legacy string colorCustomizations is left untouched', async () => {
        settings.colorCustomizations = '#101010';
        assert.equal(await ensureTransparentTerminalBackground(), false);
        assert.equal(settings.colorCustomizations, '#101010');
    });

    console.log(`\n${failures ? 'FAIL' : 'PASS'} terminal background regression tests (${failures} failures)`);
    if (failures) { process.exitCode = 1; }
}

main().catch(error => { console.error(error); process.exitCode = 1; });