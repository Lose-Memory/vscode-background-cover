/*
 * @Description: 插件自己的数据（单图取景位置、目录扫描结果）固定存放在
 * 扩展的 globalStorage 中。
 */
import * as path from 'path';
import { getContext } from './global';

/** 默认目录：扩展 globalStorage（取不到时返回 undefined，调用方整体降级）。 */
export function dataDir(): string | undefined {
    try {
        const storage = getContext().globalStorageUri;
        return storage && storage.fsPath ? storage.fsPath : undefined;
    } catch {
        return undefined;
    }
}

/** 数据文件的绝对路径；没有可用目录时返回 undefined。 */
export function dataFile(name: string): string | undefined {
    const dir = dataDir();
    return dir ? path.join(dir, name) : undefined;
}