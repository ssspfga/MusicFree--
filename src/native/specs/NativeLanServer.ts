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
    /** 系统媒体音量（STREAM_MUSIC 当前值 / 最大值，0..1） */
    getMediaVolume(): Promise<number>;
    /** 设置系统媒体音量（0..1，直接改 STREAM_MUSIC，无需运行时权限） */
    setMediaVolume(volume: number): Promise<void>;
    /** 写入「开机自启」标记（SharedPreferences；LanBootReceiver 开机时读，缺省 true） */
    setBootAutoStart(enabled: boolean): void;
    /** 启动 / 停止保活前台服务（通知栏常驻，避免空闲时进程被系统回收）；后台被拦截时静默失败 */
    setKeepAlive(enabled: boolean): void;
    /** 更新保活通知的正文（如当前遥控台地址）；服务未运行时静默忽略 */
    setKeepAliveText(text: string): void;
    /** 下载升级 APK 到 App 专属目录（外部 files/Download）；sha256 非空时校验完整性；返回本地绝对路径 */
    downloadUpdate(url: string, fileName: string, sha256: string): Promise<string>;
    /** 是否已允许「安装未知应用」（Android 8+；低版本恒 true） */
    canInstallApk(): Promise<boolean>;
    /** 用系统安装器安装指定路径 APK（同签名 → 覆盖安装）；未授权时拒绝 E_NEED_PERMISSION 并打开授权页 */
    installApk(path: string): Promise<void>;
    /**
     * 流式下载源地址并上传到局域网 NAS（原生 HttpURLConnection：GET 源 → POST 到 uploadUrl）
     * headersJson：源请求头（User-Agent / Referer / Cookie 等，可为 '{}'）；uploadUrl 已含文件名与口令参数
     * 返回 NAS 响应文本（JSON）；源拉不到 / 上传失败拒 E_NAS_UPLOAD
     */
    downloadToNas(sourceUrl: string, headersJson: string, uploadUrl: string): Promise<string>;
    /** 收到请求；JS 必须在超时（原生 20 秒）前 respond */
    readonly onRequest: CodegenTypes.EventEmitter<LanHttpRequestEvent>;
}

// Android-only：用 get（iOS 无此模块，getEnforcing 在 import 期即抛）
export default TurboModuleRegistry.get<Spec>('NativeLanServer');
