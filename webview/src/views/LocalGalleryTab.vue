<template>
    <div class="local-gallery">
        <el-card v-for="n in playlists" :key="n" class="playlist-card" shadow="never">
            <template #header>
                <div class="playlist-header">
                    <span class="card-title">
                        <el-icon><FolderOpened /></el-icon>
                        {{ t('playlistLabel', { n }) }}
                    </span>
                    <el-tag v-if="isActive(n)" size="small" round>{{ t('playlistActiveTag') }}</el-tag>
                </div>
            </template>

            <div class="folder-row">
                <span class="folder-path" :title="folderFor(n)">{{ shortFolder(folderFor(n)) || t('notSet') }}</span>
                <el-button size="small" @click="onPickFolder(n)">
                    {{ folderFor(n) ? t('changeFolder') : t('chooseFolder') }}
                </el-button>
            </div>

            <div class="playlist-actions">
                <el-button type="primary" size="small" :disabled="isActive(n)" @click="onSelectPlaylist(n)">
                    {{ isActive(n) ? t('playlistSelected') : t('playlistSelect') }}
                </el-button>
                <el-button
                    size="small"
                    :loading="scanning === n"
                    :disabled="!folderFor(n) || (scanning !== null && scanning !== n)"
                    @click="onScan(n)"
                >
                    <el-icon v-if="scanning !== n"><DataAnalysis /></el-icon>
                    {{ scanning === n ? t('scanning') : t('scanFolder') }}
                </el-button>
            </div>

            <div class="scan-status" :title="scanStatus(n)">{{ scanStatus(n) }}</div>

            <div v-if="scanFor(n)" class="scan-block">
                <div class="scan-summary">
                    <span class="scan-summary-text">
                        {{ t('scanTotal', { n: scanFor(n)?.total ?? 0 }) }}
                        <span class="stat-h">{{ t('scanHorizontal', { n: scanFor(n)?.horizontal ?? 0 }) }}</span>
                        <span class="stat-p">{{ t('scanPortrait', { n: scanFor(n)?.portrait ?? 0 }) }}</span>
                    </span>
                    <el-button link type="primary" size="small" class="scan-toggle" @click="toggleScanDetails(n)">
                        {{ isScanOpen(n) ? t('scanDetailsCollapse') : t('scanDetailsExpand') }}
                        <el-icon><component :is="isScanOpen(n) ? ArrowUp : ArrowDown" /></el-icon>
                    </el-button>
                </div>
                <el-collapse-transition>
                    <div v-show="isScanOpen(n)" class="scan-stats">
                        <div class="stat-row">
                            <span>{{ t('scanMeasured', { n: scanFor(n)?.measured ?? 0 }) }}</span>
                            <span v-if="scanFor(n)?.unknown">{{ t('scanUnknown', { n: scanFor(n)?.unknown ?? 0 }) }}</span>
                        </div>
                        <div class="stat-row stat-range">
                            {{ t('scanRatioRange', {
                                median: formatRatio(scanFor(n)?.medianRatio),
                                min: formatRatio(scanFor(n)?.minRatio),
                                max: formatRatio(scanFor(n)?.maxRatio)
                            }) }}
                        </div>
                        <div class="bucket-list">
                            <div v-for="b in scanFor(n)?.buckets ?? []" :key="b.key" class="bucket">
                                <span class="bucket-key">{{ b.key }}</span>
                                <span class="bucket-track"><i :style="{ width: bucketWidth(n, b.count) }"></i></span>
                                <span class="bucket-count">{{ b.count }}</span>
                            </div>
                        </div>
                    </div>
                </el-collapse-transition>
            </div>
        </el-card>
    </div>
</template>

<script setup lang="ts">
import { reactive, ref } from 'vue';
import { ArrowDown, ArrowUp, FolderOpened, DataAnalysis } from '@element-plus/icons-vue';
import { useI18n } from '../composables/useI18n';
import { useBridge } from '../composables/useBridge';
import { config, state, type FolderScanSummary } from '../composables/useStore';

type PlaylistNo = 1 | 2;
type PlaylistKey = '1' | '2';

const { t } = useI18n();
const bridge = useBridge();

const playlists: PlaylistNo[] = [1, 2];
const scanning = ref<PlaylistNo | null>(null);
const scanProgress = ref<{ playlist: PlaylistNo; done: number; total: number } | null>(null);
const scanErrors = reactive<Record<PlaylistKey, string>>({ '1': '', '2': '' });
const scanOpen = reactive<Record<PlaylistKey, boolean>>({ '1': false, '2': false });

function pKey(n: PlaylistNo): PlaylistKey {
    return n === 2 ? '2' : '1';
}

function folderFor(n: PlaylistNo): string {
    return n === 2 ? config.playlist2Folder : config.playlist1Folder;
}

function shortFolder(p: string): string {
    if (!p) { return ''; }
    return p.length > 28 ? '…' + p.slice(-27) : p;
}

function isActive(n: PlaylistNo): boolean {
    return String(n) === config.activePlaylist;
}

function scanFor(n: PlaylistNo): FolderScanSummary | null {
    return state.playlistScans[pKey(n)] ?? null;
}

function isScanOpen(n: PlaylistNo): boolean {
    return !!scanOpen[pKey(n)];
}

function toggleScanDetails(n: PlaylistNo) {
    const key = pKey(n);
    scanOpen[key] = !scanOpen[key];
}

function scanStatus(n: PlaylistNo): string {
    if (scanning.value === n && scanProgress.value) {
        return t('scanProgress', { done: scanProgress.value.done, total: scanProgress.value.total });
    }
    const err = scanErrors[pKey(n)];
    if (err) { return err; }
    const s = scanFor(n);
    return s ? t('scanDone', { n: s.measured }) : t('scanStatusIdle');
}

function formatRatio(v?: number): string {
    return typeof v === 'number' && Number.isFinite(v) ? v.toFixed(2) : '—';
}

function bucketWidth(n: PlaylistNo, count: number): string {
    const buckets = scanFor(n)?.buckets ?? [];
    const max = Math.max(1, ...buckets.map(b => b.count));
    return `${Math.max(2, Math.round((count / max) * 100))}%`;
}

function onPickFolder(n: PlaylistNo) {
    bridge.post({ type: 'pickPlaylistFolder', playlist: n });
}

function onSelectPlaylist(n: PlaylistNo) {
    if (isActive(n)) { return; }
    const next = pKey(n);
    // 先本地切换让界面立刻响应，随后后端回推真实状态。
    config.activePlaylist = next;
    bridge.post({ type: 'setConfig', key: 'activePlaylist', value: next });
}

function onScan(n: PlaylistNo) {
    const key = pKey(n);
    scanErrors[key] = '';
    scanProgress.value = null;
    scanning.value = n;
    bridge.post({ type: 'scanFolder', playlist: n });
}

bridge.on('scanProgress', (msg: any) => {
    const d = msg?.data;
    if (!d) { return; }
    const n: PlaylistNo = d.playlist === 2 ? 2 : 1;
    scanning.value = n;
    scanProgress.value = {
        playlist: n,
        done: Number(d.done) || 0,
        total: Number(d.total) || 0
    };
});

bridge.on('scanResult', (msg: any) => {
    const d = msg?.data ?? {};
    const n: PlaylistNo = d.playlist === 2 ? 2 : 1;
    if (scanning.value === n) { scanning.value = null; }
    scanProgress.value = null;
    if (d.error) {
        scanErrors[pKey(n)] = String(d.error);
    }
});
</script>

<style lang="scss" scoped>
.local-gallery { display: flex; flex-direction: column; gap: 12px; }

.playlist-card :deep(.el-card__header) { padding: 8px 12px; }
.playlist-card :deep(.el-card__body)   { padding: 10px 12px; }

.playlist-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
}

.card-title {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-weight: 600;
    color: var(--vscode-foreground);
    .el-icon { color: var(--studio-accent); }
}

.folder-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}

.folder-path {
    flex: 1 1 auto;
    min-width: 0;
    font-size: 10px;
    color: var(--vscode-descriptionForeground);
    font-family: 'Consolas', 'SFMono-Regular', Menlo, monospace;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    direction: rtl;
    text-align: left;
}

.playlist-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 10px;
}

.scan-status {
    margin-top: 8px;
    font-size: 11px;
    color: var(--vscode-descriptionForeground);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.scan-block { margin-top: 8px; }

.scan-summary {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 10px;
    border-radius: 8px;
    background: var(--studio-input-bg);
    border: 1px solid rgba(120, 140, 200, 0.18);
    font-size: 11px;
}

.scan-summary-text {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    color: var(--vscode-foreground);
}

.scan-toggle { flex: 0 0 auto; font-size: 11px; }

.scan-stats {
    margin-top: 8px;
    padding: 8px 10px;
    border-radius: 8px;
    background: var(--studio-input-bg);
    border: 1px solid rgba(120, 140, 200, 0.18);
    font-size: 11px;
    color: var(--vscode-foreground);
}

.stat-row {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    line-height: 18px;
    color: var(--vscode-descriptionForeground);
}

.stat-h { color: var(--vscode-charts-blue, #6c8cff); }
.stat-p { color: var(--vscode-charts-orange, #d98a2b); }
.stat-range { font-family: 'Consolas', 'SFMono-Regular', Menlo, monospace; }

.bucket-list {
    margin-top: 6px;
    display: flex;
    flex-direction: column;
    gap: 3px;
}

.bucket {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 10px;
}

.bucket-key {
    flex: 0 0 74px;
    font-family: 'Consolas', 'SFMono-Regular', Menlo, monospace;
    color: var(--vscode-descriptionForeground);
}

.bucket-track {
    flex: 1 1 auto;
    height: 6px;
    border-radius: 3px;
    background: rgba(120, 140, 200, 0.16);
    overflow: hidden;
    i {
        display: block;
        height: 100%;
        border-radius: 3px;
        background: var(--studio-btn-grad);
    }
}

.bucket-count {
    flex: 0 0 44px;
    text-align: right;
    font-family: 'Consolas', 'SFMono-Regular', Menlo, monospace;
    color: var(--vscode-foreground);
}
</style>