/**
 * 分支版应用内升级：清单与 APK 放在家里 NAS（跟 CRM 同目录：/share/Web/crm/musicfree/）
 * 清单 latest.json：{ "version": "1.3.0", "file": "musicfree-lan.apk", "notes": ["..."], "sha256": "..." }
 * 流程：取清单 → 版本比对 → 原生下载 APK（校验 sha256）→ 调起系统安装器覆盖安装（同 debug keystore 签名）
 * Android-only；其它平台 check 返回 failed
 */
import axios from 'axios';
import { compareVersions } from 'compare-versions';

import { appVersion } from '@/infra/device';
import { getObject, getOrCreateMMKV, setObject } from '@/infra/storage';
import { lanServer } from '@/native/lanServer';

/** 清单源：优先家里 NAS 局域网地址，备用公网域名（同一份文件） */
export const LAN_UPDATE_BASE_URLS: readonly string[] = [
    'http://192.168.31.88/crm/musicfree/',
    'https://crm.sometime23.top/crm/musicfree/',
];

export interface LanUpdateRelease {
    version: string;
    apkUrl: string;
    notes: string[];
    sha256: string;
}

export type LanUpdateCheckResult =
    | { kind: 'upToDate'; version: string }
    | { kind: 'available'; release: LanUpdateRelease }
    | { kind: 'failed'; error: string };

/** 下载 + 调起安装的结果；code 为原生拒绝码（如 E_NEED_PERMISSION / E_HASH / E_DOWNLOAD） */
export type LanInstallResult =
    | { ok: true }
    | { ok: false; code: string; message: string };

const store = getOrCreateMMKV('Lan.update');
const LAST_CHECK_KEY = 'lastCheckAt';
const SKIP_VERSION_KEY = 'skipVersion';
/** 启动自动检查的最小间隔：1 天 */
const AUTO_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;

function toNotes(value: unknown): string[] {
    if (typeof value === 'string') {
        return value
            .split('\n')
            .map(s => s.trim())
            .filter(s => s.length > 0);
    }
    if (Array.isArray(value)) {
        return value
            .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
            .map(v => v.trim());
    }
    return [];
}

/** 校验清单形状：version / file 必填；file 只能是同目录下的相对文件名（不许带协议 / 路径穿越） */
function parseManifest(
    data: unknown,
): { version: string; file: string; notes: string[]; sha256: string } | null {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
        return null;
    }
    const o = data as Record<string, unknown>;
    const version = typeof o.version === 'string' ? o.version.trim() : '';
    const file = typeof o.file === 'string' ? o.file.trim() : '';
    if (!version || !file || /^[a-z][a-z0-9+.-]*:/i.test(file) || file.includes('..') || file.includes('/')) {
        return null;
    }
    return {
        version,
        file,
        notes: toNotes(o.notes),
        sha256: typeof o.sha256 === 'string' ? o.sha256.trim() : '',
    };
}

function describeError(e: unknown): string {
    if (e instanceof Error && e.message) {
        return e.message;
    }
    if (e && typeof e === 'object' && 'message' in e) {
        const message = (e as { message?: unknown }).message;
        if (typeof message === 'string' && message) {
            return message;
        }
    }
    return String(e);
}

function errorCodeOf(e: unknown): string {
    if (e && typeof e === 'object' && 'code' in e) {
        const code = (e as { code?: unknown }).code;
        if (typeof code === 'string') {
            return code;
        }
    }
    return '';
}

export class LanUpdate {
    getCurrentVersion(): string {
        return appVersion;
    }

    /**
     * 取清单并与当前版本比对：并行? 不，按顺序问（优先局域网，失败才试备用域名）
     * 任一清单合法且更新 → available；不高于当前版本 → upToDate；全部失败 → failed（带各源错误摘要）
     */
    async check(): Promise<LanUpdateCheckResult> {
        if (!lanServer.supported) {
            return { kind: 'failed', error: '仅 Android 支持应用内升级' };
        }
        const errors: string[] = [];
        for (const base of LAN_UPDATE_BASE_URLS) {
            const manifestUrl = `${base}latest.json`;
            try {
                const res = await axios.get<unknown>(manifestUrl, { timeout: 8000 });
                const manifest = parseManifest(res.data);
                if (!manifest) {
                    errors.push(`${base}：清单格式不对`);
                    continue;
                }
                if (compareVersions(manifest.version, appVersion) <= 0) {
                    return { kind: 'upToDate', version: appVersion };
                }
                return {
                    kind: 'available',
                    release: {
                        version: manifest.version,
                        apkUrl: `${base}${encodeURIComponent(manifest.file)}`,
                        notes: manifest.notes,
                        sha256: manifest.sha256,
                    },
                };
            } catch (e) {
                errors.push(`${manifestUrl}：${describeError(e)}`);
            }
        }
        return { kind: 'failed', error: errors.join('；') };
    }

    /** 启动时自动检查（24h 节流；跳过用户标记过的版本）；无更新 / 失败返回 null */
    async autoCheck(): Promise<LanUpdateRelease | null> {
        if (!lanServer.supported) {
            return null;
        }
        try {
            const last = getObject<number>(store, LAST_CHECK_KEY);
            if (typeof last === 'number' && Date.now() - last < AUTO_CHECK_INTERVAL_MS) {
                return null;
            }
            setObject(store, LAST_CHECK_KEY, Date.now());
            const result = await this.check();
            if (result.kind !== 'available') {
                return null;
            }
            if (this.isVersionSkipped(result.release.version)) {
                return null;
            }
            return result.release;
        } catch {
            return null;
        }
    }

    isVersionSkipped(version: string): boolean {
        return getObject<string>(store, SKIP_VERSION_KEY) === version;
    }

    setVersionSkipped(version: string, skipped: boolean): void {
        setObject(store, SKIP_VERSION_KEY, skipped ? version : '');
    }

    /** 原生下载 APK（校验 sha256）并调起系统安装器；返回结果结构 */
    async downloadAndInstall(release: LanUpdateRelease): Promise<LanInstallResult> {
        try {
            const fileName = `musicfree-lan-v${release.version}.apk`;
            const path = await lanServer.downloadUpdate(release.apkUrl, fileName, release.sha256);
            await lanServer.installApk(path);
            return { ok: true };
        } catch (e) {
            return { ok: false, code: errorCodeOf(e), message: describeError(e) };
        }
    }
}

/** 裸对象 live-binding：UX 经此调用；由 app/container 装配 */
export let lanUpdate: LanUpdate;

/** 仅 app/container 调：装配 lanUpdate 单例 */
export function provideLanUpdate(instance: LanUpdate): void {
    lanUpdate = instance;
}
