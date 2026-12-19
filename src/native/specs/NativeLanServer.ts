import {
    TurboModuleRegistry,
    type CodegenTypes,
    type TurboModule,
} from 'react-native';

/** 一条待处理的 HTTP 请求：原生解析完（请求行 / 头 / body）再发到 JS 路由 */
export interface LanHttpRequestEvent {
    /** 请求 id（响应时原样带回） */
    id: string;
    /** 大写方法名：GET / POST / OPTIONS … */
    method: string;
    /** 含 query 的路径，如 /api/state?x=1 */
    path: string;
    /** 请求头：已压平成 JSON 串（名小写） */
    headersJson: string;
    /** 请求体（UTF-8 文本；二进制请求按 UTF-8 尽力解码，遥控台只收 JSON） */
    body: string;
    /** 对端 IP:port（日志 / 脱敏用） */
    remote: string;
}

/**
 * 局域网遥控台 HTTP 服务（Android-only）：
 * 原生起一个极简 HTTP/1.1 服务（ServerSocket，一连接一线程），把每条请求 emit 到 JS；
 * JS 路由完调 respond(id, …) 回写。静态页 + JSON API 都在 JS 侧，原生只做收发。
 * 仅用于家庭局域网：不解析 keep-alive / 压缩 / 分块响应，响应写完即关连接。
 */
export interface Spec extends TurboModule {
    /** 启动服务：port=0 由系统分配；返回实际监听端口；已在跑则先停再起 */
    start(port: number): Promise<number>;
    /** 停止服务（幂等） */
    stop(): Promise<void>;
    /** 本机可用的局域网 IPv4 地址（排除 loopback / 未启用网卡） */
    getLocalAddresses(): Promise<string[]>;
    /** 回写响应；id 不存在 / 已超时则忽略。headersJson 为附加响应头的 JSON 串 */
    respond(
        id: string,
        status: number,
        contentType: string,
        headersJson: string,
        body: string,
    ): void;
    /** 收到请求；JS 必须在超时（原生 20 秒）前 respond */
    readonly onRequest: CodegenTypes.EventEmitter<LanHttpRequestEvent>;
}

// Android-only：用 get（iOS 无此模块，getEnforcing 在 import 期即抛）
export default TurboModuleRegistry.get<Spec>('NativeLanServer');
