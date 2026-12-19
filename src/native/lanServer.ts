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
