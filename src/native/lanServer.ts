/**
 * 局域网遥控台原生桥适配层：包裹裸 codegen spec（`./specs/NativeLanServer`）
 * 纯桥：平台守卫、JSON 头解包；Android-only，缺模块时调用抛错暴露
 */
import { Platform } from 'react-native';

import Native from './specs/NativeLanServer';

export interface LanHttpRequest {
    id: string;
    method: string;
    path: string;
    headers: Record<string, string>;
    body: string;
    remote: string;
}

export interface LanHttpResponse {
    status: number;
    contentType: string;
    headers?: Record<string, string>;
    body: string;
}

export type Unsubscribe = () => void;

const supported = Platform.OS === 'android';

function requireNative(): NonNullable<typeof Native> {
    if (!Native) {
        throw new Error('NativeLanServer 未注册：Android 期望存在此 TurboModule');
    }
    return Native;
}

function parseHeaders(json: string): Record<string, string> {
    if (!json) {
        return {};
    }
    try {
        const parsed: unknown = JSON.parse(json);
        if (parsed && typeof parsed === 'object') {
            const out: Record<string, string> = {};
            for (const [k, v] of Object.entries(parsed)) {
                if (typeof v === 'string') {
                    out[k] = v;
                }
            }
            return out;
        }
    } catch {
        // 非法 JSON 按无头处理
    }
    return {};
}

export const lanServer = {
    supported,
    /** 启动服务并返回实际端口 */
    start: (port: number): Promise<number> =>
        supported ? requireNative().start(port) : Promise.reject(new Error('unsupported')),
    stop: (): Promise<void> =>
        supported ? requireNative().stop() : Promise.resolve(),
    getLocalAddresses: (): Promise<string[]> =>
        supported ? requireNative().getLocalAddresses() : Promise.resolve([]),
    respond: (id: string, response: LanHttpResponse): void => {
        if (!supported) {
            return;
        }
        requireNative().respond(
            id,
            response.status,
            response.contentType,
            JSON.stringify(response.headers ?? {}),
            response.body,
        );
    },
    /** 系统媒体音量（STREAM_MUSIC，0..1） */
    getMediaVolume: (): Promise<number> =>
        supported ? requireNative().getMediaVolume() : Promise.resolve(1),
    /** 设置系统媒体音量（0..1）；非 Android 为 no-op */
    setMediaVolume: (volume: number): Promise<void> =>
        supported ? requireNative().setMediaVolume(volume) : Promise.resolve(),
    /** 写「开机自启」标记到原生 SharedPreferences（开机广播接收器直接读） */
    setBootAutoStart: (enabled: boolean): void => {
        if (supported) {
            requireNative().setBootAutoStart(enabled);
        }
    },
    /** 遥控台保活前台服务（通知栏常驻，防空闲时进程被回收）；原生内部静默失败 */
    setKeepAlive: (enabled: boolean): void => {
        if (supported) {
            requireNative().setKeepAlive(enabled);
        }
    },
    /** 更新保活通知正文（当前遥控台地址）；非 Android / 服务未运行时忽略 */
    setKeepAliveText: (text: string): void => {
        if (supported) {
            try {
                requireNative().setKeepAliveText(text);
            } catch {
                // 旧原生版本没有该方法：忽略
            }
        }
    },
    /** 下载升级 APK 并返回本地路径（sha256 非空时校验） */
    downloadUpdate: (url: string, fileName: string, sha256: string): Promise<string> =>
        supported
            ? requireNative().downloadUpdate(url, fileName, sha256)
            : Promise.reject(new Error('unsupported')),
    /** 是否已允许安装未知应用 */
    canInstallApk: (): Promise<boolean> =>
        supported ? requireNative().canInstallApk() : Promise.resolve(false),
    /** 调起系统安装器（覆盖安装）；未授权时拒绝 E_NEED_PERMISSION 并打开授权页 */
    installApk: (path: string): Promise<void> =>
        supported
            ? requireNative().installApk(path)
            : Promise.reject(new Error('unsupported')),
    /** 流式下载源地址并上传到局域网 NAS；返回 NAS 响应文本 */
    downloadToNas: (sourceUrl: string, headersJson: string, uploadUrl: string): Promise<string> =>
        supported
            ? requireNative().downloadToNas(sourceUrl, headersJson, uploadUrl)
            : Promise.reject(new Error('unsupported')),
    onRequest: (cb: (request: LanHttpRequest) => void): Unsubscribe => {
        if (!supported) {
            return () => {};
        }
        const sub = requireNative().onRequest(event =>
            cb({
                id: event.id,
                method: event.method,
                path: event.path,
                headers: parseHeaders(event.headersJson),
                body: event.body,
                remote: event.remote,
            }),
        );
        return () => sub.remove();
    },
};
