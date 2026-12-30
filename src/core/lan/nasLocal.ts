/**
 * 「NAS 本地缓存」登记表（分支版）：
 * 经遥控台下载到家里 NAS 的歌曲，记下 曲目身份（platform+id）→ NAS 文件 HTTP 地址；
 * 播放解析（core/player/sourceResolver）在本地文件之后、联网插件之前先查这里，
 * 命中就直接用 NAS 上的文件播，不再等插件解析音源（等价于原版「下载的歌算本地音乐」）
 * 持久化在 MMKV；播不了时由 bootstrap 的播放失败回调移除，回退插件解析
 */
import { getObject, getOrCreateMMKV, setObject } from '@/infra/storage';
import { mediaKey } from '@/utils/media';

import type { MediaRef, QualityKey } from '@/types';

export interface NasLocalEntry {
    /** NAS 上的文件 URL（http://192.168.31.88/crm/musicfree/songs/xxx） */
    url: string;
    /** 下载时的音质档（回显用） */
    quality?: QualityKey;
    /** 登记时间（毫秒） */
    at: number;
}

const store = getOrCreateMMKV('Lan.nasLocal');
const MAP_KEY = 'map';

let cache: Record<string, NasLocalEntry> | null = null;

function load(): Record<string, NasLocalEntry> {
    if (cache) {
        return cache;
    }
    const stored = getObject<Record<string, NasLocalEntry>>(store, MAP_KEY);
    cache = stored && typeof stored === 'object' ? stored : {};
    return cache;
}

function persist(): void {
    if (cache) {
        setObject(store, MAP_KEY, cache);
    }
}

/** 查这首歌有没有 NAS 缓存 */
export function getNasLocal(ref: MediaRef): NasLocalEntry | undefined {
    try {
        const entry = load()[mediaKey(ref)];
        return entry && typeof entry.url === 'string' && entry.url ? entry : undefined;
    } catch {
        return undefined;
    }
}

/** 登记 NAS 缓存（下载成功后调用） */
export function setNasLocal(
    ref: MediaRef,
    url: string,
    quality?: QualityKey,
): void {
    try {
        const map = load();
        map[mediaKey(ref)] = { url, quality, at: Date.now() };
        persist();
    } catch {
        // 存储异常不影响播放
    }
}

/** 移除一条 NAS 缓存（播放失败时回退插件解析）；返回是否确有该条 */
export function removeNasLocal(ref: MediaRef): boolean {
    try {
        const map = load();
        const key = mediaKey(ref);
        if (!(key in map)) {
            return false;
        }
        delete map[key];
        persist();
        return true;
    } catch {
        return false;
    }
}

/** 当前 NAS 缓存条数 */
export function countNasLocal(): number {
    try {
        return Object.keys(load()).length;
    } catch {
        return 0;
    }
}

/** 清空 NAS 缓存登记（文件仍在 NAS 上） */
export function clearNasLocal(): number {
    try {
        const n = countNasLocal();
        cache = {};
        persist();
        return n;
    } catch {
        return 0;
    }
}
