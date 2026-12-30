/**
 * 局域网遥控台：分支版内置的 HTTP 服务（原生 NativeLanServer）+ 路由 + 内嵌网页遥控台
 * 原生只做 ServerSocket 收发，所有路由 / 静态页 / JSON 在这里；依赖 player / pluginManager / config
 * 启动由 bootstrap 在 player.setup 之后调 start()；Android-only，其它平台为 no-op
 */
import { appVersion } from '@/infra/device';
import { onNetworkClassChange } from '@/infra/network';
import { lanServer } from '@/native/lanServer';
import { mediaKey } from '@/utils/media';

import { RepeatMode } from '@/core/player';

import { LAN_WEBUI_HTML } from './webui';
import { lanLog } from './log';
import { clearNasLocal, countNasLocal, setNasLocal } from './nasLocal';

import type { IConfig } from '@/core/config';
import type { IPlayer } from '@/core/player';
import type { IPlaylist } from '@/core/playlist';
import type { IPluginManager, Plugin } from '@/core/plugin';
import type { LanHttpRequest, LanHttpResponse } from '@/native/lanServer';
import type { MediaType, MusicItem, PlaylistItemBase, QualityKey } from '@/types';

const DEFAULT_PORT = 8765;
/** 搜索结果内存缓存上限（曲目 key → 完整 MusicItem）；超出按插入序淘汰最早 */
const ITEM_CACHE_LIMIT = 5000;
/** 状态快照里最多回传多少条队列（遥控台不需要看完 10000 首） */
const STATE_QUEUE_LIMIT = 500;
/**
 * 单插件搜索超时（毫秒）：多个插件并行搜，任一慢插件不能拖死整个请求
 * （以前 20 秒与原生响应超时一样，一个慢插件就会让整次搜索返 504）
 */
const SEARCH_TIMEOUT_MS = 8_000;
/** 导入 / 榜单单次插件调用超时（毫秒） */
const IMPORT_TIMEOUT_MS = 15_000;
const TOPLIST_TIMEOUT_MS = 12_000;
/** 一次榜单列表请求里每个插件最多回传多少个榜单（防爆） */
const TOPLIST_ITEM_LIMIT = 120;
/** 下载到 NAS：上传接口与口令（QNAP /share/Web/crm/musicfree/upload.php） */
const NAS_UPLOAD_URL = 'http://192.168.31.88/crm/musicfree/upload.php';
const NAS_UPLOAD_KEY = 'mfl-8c3f5a1e9d2b';
/** 下载作品在 NAS 上的存放目录（Web 可直接访问） */
const NAS_SONGS_URL = 'http://192.168.31.88/crm/musicfree/songs/';
/** 下载任务表内存上限（保留最近多少条） */
const DOWNLOAD_JOB_LIMIT = 100;
/** 响应附加头 */
const JSON_HEADERS = { 'Cache-Control': 'no-store' };

const QUALITY_KEYS: readonly QualityKey[] = ['low', 'standard', 'high', 'super'];

export interface LanDeps {
    player: IPlayer;
    pluginManager: IPluginManager;
    config: IConfig;
    playlist: IPlaylist;
}

export interface LanStatus {
    supported: boolean;
    running: boolean;
    port: number;
    urls: string[];
    lastError: string;
}

/** 遥控台回传给浏览器的曲目摘要（不含 lyric / source 等大字段；播放时用 key 回查完整对象） */
interface SlimMusic {
    key: string;
    platform: string;
    id: string;
    title: string;
    artist: string;
    album: string;
    artwork: string;
    duration: number;
}

function json(status: number, data: unknown): LanHttpResponse {
    return {
        status,
        contentType: 'application/json; charset=utf-8',
        headers: JSON_HEADERS,
        body: JSON.stringify(data),
    };
}

function ok(data: Record<string, unknown> = {}): LanHttpResponse {
    return json(200, { ok: true, ...data });
}

function fail(status: number, error: string, extra?: Record<string, unknown>): LanHttpResponse {
    return json(status, { ok: false, error, ...(extra ?? {}) });
}

function errorMessage(e: unknown): string {
    if (e instanceof Error && e.message) {
        return e.message;
    }
    return String(e);
}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
    return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('请求超时')), ms);
        p.then(
            value => {
                clearTimeout(timer);
                resolve(value);
            },
            err => {
                clearTimeout(timer);
                reject(err);
            },
        );
    });
}

function clamp(value: number, min: number, max: number): number {
    if (!Number.isFinite(value)) {
        return min;
    }
    return Math.min(max, Math.max(min, value));
}

function isNumber(v: unknown): v is number {
    return typeof v === 'number' && Number.isFinite(v);
}

function slimOf(item: MusicItem): SlimMusic {
    return {
        key: mediaKey(item),
        platform: item.platform,
        id: item.id,
        title: typeof item.title === 'string' ? item.title : '',
        artist: typeof item.artist === 'string' ? item.artist : '',
        album: typeof item.album === 'string' ? item.album : '',
        artwork: typeof item.artwork === 'string' ? item.artwork : '',
        duration: isNumber(item.duration) ? item.duration : 0,
    };
}

function looksLikeMusicItem(v: unknown): v is MusicItem {
    if (!v || typeof v !== 'object') {
        return false;
    }
    const o = v as { platform?: unknown; id?: unknown };
    return typeof o.platform === 'string' && typeof o.id === 'string' && o.platform !== '' && o.id !== '';
}

/** 榜单条目摘要（榜单列表用；不含大字段，点开详情时用 key 回查完整对象） */
interface SlimTopItem {
    key: string;
    platform: string;
    id: string;
    title: string;
    artist: string;
    artwork: string;
    description: string;
}

function slimTopOf(item: PlaylistItemBase): SlimTopItem {
    const artwork =
        typeof item.artwork === 'string' && item.artwork
            ? item.artwork
            : typeof item.coverImg === 'string'
              ? item.coverImg
              : '';
    return {
        key: mediaKey(item),
        platform: item.platform,
        id: item.id,
        title: typeof item.title === 'string' ? item.title : '',
        artist: typeof item.artist === 'string' ? item.artist : '',
        artwork,
        description: typeof item.description === 'string' ? item.description : '',
    };
}

/** 下载到 NAS 的任务（内存态，不持久化） */
interface LanDownloadJob {
    id: number;
    key: string;
    title: string;
    artist: string;
    state: 'pending' | 'running' | 'done' | 'error';
    error: string;
    file: string;
}

const AUDIO_EXT_RE = /\.(mp3|flac|m4a|aac|ogg|opus|wav|ape|wma)(?:$|[?#&])/i;

/** 生成保存到 NAS 的文件名：歌手 - 歌名.扩展名（扩展名取自音源地址，缺省 mp3） */
function buildSongFileName(item: MusicItem, url: string): string {
    let ext = 'mp3';
    const match = AUDIO_EXT_RE.exec(url);
    if (match && match[1]) {
        ext = match[1].toLowerCase();
    }
    const base = `${typeof item.artist === 'string' ? item.artist : ''} - ${
        typeof item.title === 'string' ? item.title : ''
    }`
        .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
        .replace(/\s+/g, ' ')
        .trim();
    return `${(base || 'music').slice(0, 120)}.${ext}`;
}

export class Lan {
    readonly #player: IPlayer;
    readonly #pluginManager: IPluginManager;
    readonly #config: IConfig;
    readonly #playlist: IPlaylist;

    #started = false;
    #running = false;
    #port = 0;
    #urls: string[] = [];
    #lastError = '';
    #unsubRequest: (() => void) | null = null;
    #unsubConfig: (() => void) | null = null;
    #unsubNetwork: (() => void) | null = null;
    readonly #items = new Map<string, MusicItem>();
    /** 榜单条目缓存（key → 完整 PlaylistItemBase）：榜单列表 → 点开详情时取回原对象 */
    readonly #topItems = new Map<string, PlaylistItemBase>();
    /** 「下一首播放」队列（FIFO）：经局域网加入的待插播曲目 key，先加的先播 */
    #nextFifo: string[] = [];
    /** 下载到 NAS 的任务表（内存；不持久化）：最近 DOWNLOAD_JOB_LIMIT 条 */
    readonly #downloads: LanDownloadJob[] = [];
    #dlSeq = 0;
    #dlWorkerRunning = false;
    readonly #listeners = new Set<() => void>();
    /** 串行化 start / stop / 配置变更，避免并发重启打架 */
    #chain: Promise<void> = Promise.resolve();

    constructor(deps: LanDeps) {
        this.#player = deps.player;
        this.#pluginManager = deps.pluginManager;
        this.#config = deps.config;
        this.#playlist = deps.playlist;
    }

    // —— 生命周期 ——

    /** 启动：读配置起服务；订阅 lan.enabled / lan.port 变更自动重启。幂等 */
    start(): Promise<void> {
        if (!lanServer.supported || this.#started) {
            return Promise.resolve();
        }
        this.#started = true;
        this.#unsubConfig = this.#config.subscribe(
            ['lan.enabled', 'lan.port', 'lan.autoStart'],
            () => {
                this.#enqueue(() => this.#applyConfig());
            },
        );
        try {
            // 网络切换（Wi-Fi 重连 / 换 IP）：刷新地址列表并同步到保活通知，避免拿旧地址打不开
            this.#unsubNetwork = onNetworkClassChange(() => {
                this.#enqueue(async () => {
                    if (this.#running) {
                        await this.#refreshUrls();
                        this.#emit();
                    }
                });
            });
        } catch {
            // netinfo 不可用不影响服务
        }
        return this.#enqueue(() => this.#applyConfig());
    }

    /** 停服务并取消订阅（测试 / 退出用） */
    stop(): Promise<void> {
        if (this.#unsubConfig) {
            this.#unsubConfig();
            this.#unsubConfig = null;
        }
        if (this.#unsubNetwork) {
            this.#unsubNetwork();
            this.#unsubNetwork = null;
        }
        this.#started = false;
        return this.#enqueue(() => this.#stopServer());
    }

    getStatus(): LanStatus {
        return {
            supported: lanServer.supported,
            running: this.#running,
            port: this.#port,
            urls: this.#urls,
            lastError: this.#lastError,
        };
    }

    subscribe(cb: () => void): () => void {
        this.#listeners.add(cb);
        return () => {
            this.#listeners.delete(cb);
        };
    }

    #emit(): void {
        for (const cb of [...this.#listeners]) {
            try {
                cb();
            } catch {
                // 监听方异常不影响服务
            }
        }
    }

    #enqueue(task: () => Promise<void>): Promise<void> {
        this.#chain = this.#chain.then(task, task).catch(() => undefined);
        return this.#chain;
    }

    async #applyConfig(): Promise<void> {
        const enabled = this.#config.get('lan.enabled') ?? true;
        const port = this.#config.get('lan.port') ?? DEFAULT_PORT;
        // 开机自启标记同步给原生（开机广播接收器直接读原生 SharedPreferences）
        lanServer.setBootAutoStart(this.#config.get('lan.autoStart') ?? true);
        if (!enabled) {
            await this.#stopServer();
            return;
        }
        if (this.#running && this.#port === port) {
            await this.#refreshUrls();
            this.#emit();
            return;
        }
        await this.#stopServer();
        this.#unsubRequest = lanServer.onRequest(req => {
            this.#handle(req).catch(() => undefined);
        });
        try {
            const actual = await lanServer.start(port);
            this.#running = true;
            this.#port = actual;
            this.#lastError = '';
            // 遥控台活着就挂上保活前台服务（通知栏常驻）：不播歌、息屏闲置时进程也不会被系统回收
            lanServer.setKeepAlive(true);
            lanLog.info('遥控台', `HTTP 服务已启动，端口 ${actual}`);
            await this.#refreshUrls();
        } catch (e) {
            this.#running = false;
            this.#port = 0;
            this.#urls = [];
            this.#lastError = errorMessage(e);
            lanLog.error('遥控台', `HTTP 服务启动失败：${this.#lastError}`);
            lanServer.setKeepAlive(false);
            if (this.#unsubRequest) {
                this.#unsubRequest();
                this.#unsubRequest = null;
            }
        }
        this.#emit();
    }

    async #stopServer(): Promise<void> {
        if (this.#unsubRequest) {
            this.#unsubRequest();
            this.#unsubRequest = null;
        }
        if (this.#running) {
            lanServer.setKeepAlive(false);
            try {
                await lanServer.stop();
            } catch {
                // 停失败也把状态清干净
            }
        }
        const changed = this.#running || this.#port !== 0;
        this.#running = false;
        this.#port = 0;
        this.#urls = [];
        if (changed) {
            this.#emit();
        }
    }

    async #refreshUrls(): Promise<void> {
        try {
            const addrs = await lanServer.getLocalAddresses();
            this.#urls = addrs.map(addr => `http://${addr}:${this.#port}`);
        } catch {
            this.#urls = [];
        }
        this.#syncKeepAliveText();
    }

    /** 把当前地址同步到保活通知正文（通知栏直接能看到遥控台地址，IP 变了不用进 App 查） */
    #syncKeepAliveText(): void {
        try {
            const [first] = this.#urls;
            const text = first
                ? `遥控台地址：${first}`
                : '后台运行中 · 同一 Wi-Fi 下用浏览器控制播放';
            lanServer.setKeepAliveText(text);
        } catch {
            // 忽略：旧原生 / 未运行
        }
    }

    // —— 请求处理 ——

    async #handle(req: LanHttpRequest): Promise<void> {
        const startedAt = Date.now();
        const [reqPath] = splitPath(req.path);
        let res: LanHttpResponse;
        try {
            res = await this.#route(req);
        } catch (e) {
            res = fail(500, errorMessage(e));
        }
        this.#logRequest(req, reqPath, res, Date.now() - startedAt);
        try {
            lanServer.respond(req.id, res);
        } catch {
            // 请求已超时（原生 504 了）或模块失效：忽略
        }
    }

    /** 记一条接口日志：成功的 /api/state、/api/logs 等每秒轮询不记，避免洗屏；失败全记 */
    #logRequest(req: LanHttpRequest, path: string, res: LanHttpResponse, costMs: number): void {
        try {
            const method = req.method.toUpperCase();
            const quiet = method === 'GET' && (path === '/api/state' || path === '/api/logs');
            if (res.status < 400 && quiet) {
                return;
            }
            let detail = '';
            if (res.status >= 400) {
                try {
                    const parsed: unknown = JSON.parse(res.body);
                    if (parsed && typeof parsed === 'object' && 'error' in parsed) {
                        detail = ` · ${String((parsed as { error?: unknown }).error)}`;
                    }
                } catch {
                    // 非 JSON 响应体不取错误文案
                }
            }
            const line = `${method} ${path} → ${res.status}（${costMs}ms）${detail}`;
            if (res.status >= 500) {
                lanLog.error('接口', line);
            } else if (res.status >= 400) {
                lanLog.warn('接口', line);
            } else {
                lanLog.info('接口', line);
            }
        } catch {
            // 日志失败不影响响应
        }
    }

    async #route(req: LanHttpRequest): Promise<LanHttpResponse> {
        const method = req.method.toUpperCase();
        const [path, queryString] = splitPath(req.path);
        const query = parseQuery(queryString);

        if (method === 'OPTIONS') {
            return { status: 204, contentType: '', headers: JSON_HEADERS, body: '' };
        }
        // 遥控台页面本身不需要口令（页面脚本自带口令输入 / 存储）
        if (path === '/' || path === '/index.html') {
            if (method !== 'GET') {
                return fail(405, 'Method Not Allowed');
            }
            return {
                status: 200,
                contentType: 'text/html; charset=utf-8',
                headers: JSON_HEADERS,
                body: LAN_WEBUI_HTML,
            };
        }
        if (!path.startsWith('/api/')) {
            return fail(404, 'Not Found');
        }
        // —— 口令校验（配置了 lan.token 才校验）——
        const token = this.#config.get('lan.token') ?? '';
        if (token) {
            const provided =
                req.headers['x-lan-token'] ?? (typeof query.token === 'string' ? query.token : '');
            if (provided !== token) {
                return fail(401, '需要访问口令', { auth: true });
            }
        }
        const body = parseBody(req.body);

        switch (`${method} ${path}`) {
            case 'GET /api/state':
                return this.#stateResponse();
            case 'GET /api/logs':
                return this.#logsResponse(query);
            case 'POST /api/logs/clear':
                lanLog.clear();
                lanLog.info('日志', '日志已清空');
                return ok();

            // —— 播放控制 ——
            case 'POST /api/toggle':
                await this.#player.togglePlayback();
                return ok();
            case 'POST /api/pause':
                await this.#player.pause();
                return ok();
            case 'POST /api/resume':
                await this.#player.play();
                return ok();
            case 'POST /api/next':
                await this.#player.skipToNext();
                return ok();
            case 'POST /api/prev':
                await this.#player.skipToPrevious();
                return ok();
            case 'POST /api/play':
                return this.#playFromBody(body);
            case 'POST /api/seek':
                return this.#seekFromBody(body);
            case 'POST /api/repeat':
                return this.#repeatFromBody(body);
            case 'POST /api/rate':
                return this.#rateFromBody(body);
            case 'POST /api/volume':
                return this.#volumeFromBody(body);
            case 'POST /api/quality':
                return this.#qualityFromBody(body);
            case 'POST /api/enqueueNext':
                return this.#enqueueNextFromBody(body);
            case 'POST /api/queue/remove':
                return this.#queueRemoveFromBody(body);
            case 'POST /api/queue/clear':
                this.#nextFifo = [];
                await this.#player.clearQueue();
                return ok();

            // —— 搜索 ——
            case 'POST /api/search':
                return this.#searchFromBody(body);

            // —— 导入单曲 / 导入歌单（插件 importMusicItem / importPlaylist）——
            case 'POST /api/import':
                return this.#importFromBody(body);

            // —— 榜单（插件 getTopLists / getTopListDetail）——
            case 'GET /api/toplists':
                return this.#topListsResponse();
            case 'POST /api/toplists/detail':
                return this.#topListDetailFromBody(body);

            // —— 下载到 NAS（歌曲文件存到局域网威联通 NAS 的 crm/musicfree/songs）——
            case 'POST /api/download':
                return this.#downloadFromBody(body);
            case 'GET /api/downloads':
                return this.#downloadsResponse();
            case 'GET /api/naslocals':
                return ok({ count: countNasLocal() });
            case 'POST /api/naslocals/clear':
                return ok({ cleared: clearNasLocal() });

            // —— 歌单（MusicFree 本地歌单）——
            case 'GET /api/playlists':
                return this.#playlistsResponse();
            case 'POST /api/playlists/detail':
                return this.#playlistDetailFromBody(body);
            case 'POST /api/playlists/add':
                return this.#playlistAddFromBody(body);
            case 'POST /api/playlists/remove':
                return this.#playlistRemoveFromBody(body);
            case 'POST /api/playlists/create':
                return this.#playlistCreateFromBody(body);
            case 'POST /api/playlists/update':
                return this.#playlistUpdateFromBody(body);
            case 'POST /api/playlists/delete':
                return this.#playlistDeleteFromBody(body);

            // —— 插件管理 ——
            case 'GET /api/plugins':
                return ok({ plugins: this.#pluginsPayload() });
            case 'POST /api/plugins/install':
                return this.#pluginInstallFromBody(body);
            case 'POST /api/plugins/uninstall':
                return this.#pluginUninstallFromBody(body);
            case 'POST /api/plugins/enable':
                return this.#pluginEnableFromBody(body);
            case 'POST /api/plugins/update':
                return this.#pluginUpdateFromBody(body);
            case 'POST /api/plugins/updateAll':
                return this.#pluginUpdateAll();
            default:
                return fail(404, `没有这个接口：${method} ${path}`);
        }
    }

    // —— 曲目缓存 ——

    #remember(item: MusicItem): void {
        if (!looksLikeMusicItem(item)) {
            return;
        }
        const key = mediaKey(item);
        if (this.#items.has(key)) {
            // 刷新插入序（Map 保持插入序，重新 set 即挪到末尾）
            this.#items.delete(key);
        }
        this.#items.set(key, item);
        while (this.#items.size > ITEM_CACHE_LIMIT) {
            const oldest = this.#items.keys().next();
            if (oldest.done) {
                break;
            }
            this.#items.delete(oldest.value);
        }
    }

    #itemOfKey(key: unknown): MusicItem | undefined {
        if (typeof key !== 'string' || !key) {
            return undefined;
        }
        return this.#items.get(key);
    }

    #slimOf(item: MusicItem): SlimMusic {
        this.#remember(item);
        return slimOf(item);
    }

    // —— 播放控制实现 ——

    async #stateResponse(): Promise<LanHttpResponse> {
        const current = this.#player.getCurrentMusic();
        const progress = this.#player.getProgress();
        const queue = this.#player.getQueue();
        if (current) {
            this.#remember(current);
        }
        const shown = queue.slice(0, STATE_QUEUE_LIMIT);
        for (const item of shown) {
            this.#remember(item);
        }
        // 系统媒体音量（STREAM_MUSIC）：让网页滑块反映真实音量（含用户按硬件键调的）
        let mediaVolume: number | null = null;
        try {
            mediaVolume = await lanServer.getMediaVolume();
        } catch {
            mediaVolume = null;
        }
        return ok({
            version: appVersion,
            playback: this.#player.getPlaybackState(),
            current: current ? slimOf(current) : null,
            position: progress?.position ?? 0,
            duration: progress?.duration ?? 0,
            buffered: progress?.buffered ?? 0,
            queue: shown.map(slimOf),
            queueLength: queue.length,
            index: this.#player.getCurrentIndex(),
            repeat: this.#player.getRepeatMode(),
            rate: this.#player.getPlaybackRate(),
            quality: this.#player.getPreferredQuality(),
            mediaVolume,
        });
    }

    #logsResponse(query: Record<string, string>): LanHttpResponse {
        const afterRaw = Number(query.after ?? '0');
        const after = Number.isFinite(afterRaw) ? afterRaw : 0;
        const logs = lanLog.list().filter(entry => entry.seq > after);
        return ok({ seq: lanLog.seq(), logs });
    }

    async #playFromBody(body: Record<string, unknown>): Promise<LanHttpResponse> {
        const item = this.#itemOfKey(body.key);
        if (!item) {
            lanLog.warn('播放', '点歌失败：曲目缓存里找不到（曲目已过期，可能 App 重启过）');
            return fail(404, '曲目已过期，请重新搜索');
        }
        lanLog.info('播放', `点歌：${item.title} - ${item.artist}（${item.platform}）`);
        const rawQueue = body.queue;
        let queue: MusicItem[] | null = null;
        if (Array.isArray(rawQueue)) {
            queue = rawQueue
                .map(k => this.#itemOfKey(k))
                .filter((v): v is MusicItem => v !== undefined);
        }
        if (queue && queue.length > 0) {
            // 给了队列（歌单内点歌）：整张列表替掉队列并从该曲起播
            await this.#player.replaceQueueAndPlay(item, queue);
            this.#nextFifo = [];
            lanLog.info('播放', `已替换队列并起播（队列 ${queue.length} 首）`);
            return ok({ playing: slimOf(item), replaced: true });
        }
        // 不给队列（搜索结果点歌 / 队列内点歌）：只播这一首——不在队列则插入队列再播，
        // 原有队列其余歌曲不动（play 语义：不替掉队列）
        try {
            await this.#player.play(item);
        } catch (e) {
            lanLog.error('播放', `player.play 抛错：${errorMessage(e)}`);
            throw e;
        }
        return ok({ playing: slimOf(item), replaced: false });
    }

    async #seekFromBody(body: Record<string, unknown>): Promise<LanHttpResponse> {
        if (!isNumber(body.position)) {
            return fail(400, '缺少 position');
        }
        const duration = this.#player.getProgress()?.duration ?? 0;
        const position = duration > 0 ? clamp(body.position, 0, duration) : Math.max(0, body.position);
        await this.#player.seekTo(position);
        return ok({ position });
    }

    async #repeatFromBody(body: Record<string, unknown>): Promise<LanHttpResponse> {
        const mode = body.mode;
        if (typeof mode === 'string' && (Object.values(RepeatMode) as string[]).includes(mode)) {
            await this.#player.setRepeatMode(mode as RepeatMode);
        } else {
            await this.#player.toggleRepeatMode();
        }
        return ok({ repeat: this.#player.getRepeatMode() });
    }

    async #rateFromBody(body: Record<string, unknown>): Promise<LanHttpResponse> {
        if (!isNumber(body.rate)) {
            return fail(400, '缺少 rate');
        }
        const rate = clamp(body.rate, 0.5, 3);
        await this.#player.setPlaybackRate(rate);
        return ok({ rate });
    }

    async #volumeFromBody(body: Record<string, unknown>): Promise<LanHttpResponse> {
        if (!isNumber(body.volume)) {
            return fail(400, '缺少 volume');
        }
        const volume = clamp(body.volume, 0, 1);
        // 改的是系统媒体音量（STREAM_MUSIC），不是 App 内部播放器音量
        await lanServer.setMediaVolume(volume);
        return ok({ volume });
    }

    async #qualityFromBody(body: Record<string, unknown>): Promise<LanHttpResponse> {
        const quality = body.quality;
        if (typeof quality !== 'string' || !(QUALITY_KEYS as readonly string[]).includes(quality)) {
            return fail(400, '未知音质');
        }
        await this.#player.setPreferredQuality(quality as QualityKey);
        return ok({ quality });
    }

    async #enqueueNextFromBody(body: Record<string, unknown>): Promise<LanHttpResponse> {
        const keys = Array.isArray(body.keys) ? body.keys : [body.key];
        const fresh = keys
            .map(k => this.#itemOfKey(k))
            .filter((v): v is MusicItem => v !== undefined);
        if (fresh.length === 0) {
            return fail(404, '曲目已过期，请重新搜索');
        }
        // 先添加的先播（FIFO）：player.enqueueNext 是「插到当前曲之后」，连续调用会变成后加的先播；
        // 所以每次把「上一批还没播到的」按原顺序带上，再跟新加的拼成一个批次一起插到当前曲之后
        const queue = this.#player.getQueue();
        const currentIndex = this.#player.getCurrentIndex();
        const posByKey = new Map<string, number>();
        queue.forEach((it, i) => posByKey.set(mediaKey(it), i));
        const freshKeySet = new Set(fresh.map(mediaKey));
        const pendingKeys: string[] = [];
        const pendingItems: MusicItem[] = [];
        if (currentIndex >= 0) {
            for (const k of this.#nextFifo) {
                const pos = posByKey.get(k);
                if (pos === undefined || pos <= currentIndex) {
                    continue; // 已播过 / 已不在队列
                }
                if (freshKeySet.has(k)) {
                    continue; // 重复点击：按本次点击重新排到末尾
                }
                const item = this.#itemOfKey(k);
                if (!item) {
                    continue;
                }
                pendingKeys.push(k);
                pendingItems.push(item);
            }
        }
        const batch = [...pendingItems, ...fresh];
        await this.#player.enqueueNext(batch);
        this.#nextFifo = [...pendingKeys, ...fresh.map(mediaKey)];
        return ok({ added: fresh.length, pending: this.#nextFifo.length });
    }

    async #queueRemoveFromBody(body: Record<string, unknown>): Promise<LanHttpResponse> {
        const platform = body.platform;
        const id = body.id;
        if (typeof platform !== 'string' || typeof id !== 'string') {
            return fail(400, '缺少 platform / id');
        }
        await this.#player.removeFromQueue({ platform, id });
        return ok();
    }

    // —— 搜索 ——

    async #searchFromBody(body: Record<string, unknown>): Promise<LanHttpResponse> {
        const query = typeof body.query === 'string' ? body.query.trim() : '';
        if (!query) {
            return fail(400, '缺少搜索关键词');
        }
        const type: MediaType = 'music';
        let plugins = this.#pluginManager.getSearchablePlugins('music');
        const wanted = Array.isArray(body.platforms)
            ? body.platforms.filter((v): v is string => typeof v === 'string')
            : [];
        if (wanted.length > 0) {
            plugins = plugins.filter(p => wanted.includes(p.platform));
        }
        if (plugins.length === 0) {
            return fail(400, '没有可搜索的已启用插件（先到「插件」页安装并启用音源插件）');
        }
        const groups = await Promise.all(
            plugins.map(async plugin => {
                try {
                    const result = await withTimeout(
                        plugin.methods.search(query, 1, type),
                        SEARCH_TIMEOUT_MS,
                    );
                    const raw = Array.isArray(result?.data) ? result.data : [];
                    const items: SlimMusic[] = [];
                    for (const item of raw) {
                        if (looksLikeMusicItem(item)) {
                            items.push(this.#slimOf(item));
                        }
                        if (items.length >= 60) {
                            break;
                        }
                    }
                    return { platform: plugin.platform, items };
                } catch (e) {
                    return { platform: plugin.platform, items: [] as SlimMusic[], error: errorMessage(e) };
                }
            }),
        );
        // 每组搜索结果的原因与数量都记一笔，方便排查「搜索没结果 / 播放不了」
        for (const group of groups) {
            const withError = group as { platform: string; items: SlimMusic[]; error?: string };
            if (withError.error) {
                lanLog.warn('搜索', `${withError.platform} 搜索「${query}」失败：${withError.error}`);
            } else {
                lanLog.info('搜索', `${withError.platform} 搜索「${query}」→ ${withError.items.length} 首`);
            }
        }
        return ok({ groups });
    }

    // —— 导入（单曲 / 歌单）——

    async #importFromBody(body: Record<string, unknown>): Promise<LanHttpResponse> {
        const kind = body.kind === 'playlist' ? 'playlist' : 'music';
        const url = typeof body.url === 'string' ? body.url.trim() : '';
        if (!url) {
            return fail(400, '缺少要导入的链接');
        }
        const methodName = kind === 'music' ? 'importMusicItem' : 'importPlaylist';
        const wanted = typeof body.platform === 'string' ? body.platform.trim() : '';
        let plugins = this.#pluginManager
            .getOrder()
            .map(platform => this.#pluginManager.getByPlatform(platform))
            .filter(
                (p): p is Plugin =>
                    p !== undefined &&
                    this.#pluginManager.isEnabled(p.platform) &&
                    p.supportedMethods.has(methodName),
            );
        if (wanted) {
            plugins = plugins.filter(p => p.platform === wanted);
            if (plugins.length === 0) {
                return fail(400, `插件「${wanted}」未启用或不支持该导入`);
            }
        }
        if (plugins.length === 0) {
            return fail(400, '没有支持该导入的已启用插件');
        }
        if (plugins.length > 1 && !wanted) {
            return fail(400, '有多个插件支持导入，请先选择来源插件');
        }
        const plugin = plugins[0];
        if (!plugin) {
            return fail(400, '没有支持该导入的已启用插件');
        }
        try {
            await plugin.load();
        } catch {
            // 加载失败由下面的 state 判定统一拦
        }
        if (plugin.state !== 'ready') {
            return fail(400, `插件「${plugin.platform}」不可用（加载失败）`);
        }
        try {
            if (kind === 'music') {
                const item = await withTimeout(
                    plugin.methods.importMusicItem(url),
                    IMPORT_TIMEOUT_MS,
                );
                if (!item) {
                    return fail(400, '没有解析到单曲（链接不对或插件不支持）');
                }
                return ok({ items: [this.#slimOf(item)] });
            }
            const list = await withTimeout(
                plugin.methods.importPlaylist(url),
                IMPORT_TIMEOUT_MS,
            );
            const items = Array.isArray(list) ? list : [];
            if (items.length === 0) {
                return fail(400, '没有解析到歌单曲目（链接不对或插件不支持）');
            }
            const shown = items.slice(0, STATE_QUEUE_LIMIT);
            const slims = shown.map(item => this.#slimOf(item));
            return ok({ items: slims, total: items.length });
        } catch (e) {
            return fail(400, `导入失败：${errorMessage(e)}`);
        }
    }

    // —— 榜单（插件 getTopLists / getTopListDetail）——

    #rememberTop(item: PlaylistItemBase): void {
        const key = mediaKey(item);
        if (this.#topItems.has(key)) {
            this.#topItems.delete(key);
        }
        this.#topItems.set(key, item);
        while (this.#topItems.size > ITEM_CACHE_LIMIT) {
            const oldest = this.#topItems.keys().next();
            if (oldest.done) {
                break;
            }
            this.#topItems.delete(oldest.value);
        }
    }

    #topListablePlugins(): Plugin[] {
        return this.#pluginManager
            .getOrder()
            .map(platform => this.#pluginManager.getByPlatform(platform))
            .filter(
                (p): p is Plugin =>
                    p !== undefined &&
                    this.#pluginManager.isEnabled(p.platform) &&
                    p.supportedMethods.has('getTopLists') &&
                    p.supportedMethods.has('getTopListDetail'),
            );
    }

    async #topListsResponse(): Promise<LanHttpResponse> {
        const plugins = this.#topListablePlugins();
        if (plugins.length === 0) {
            return fail(400, '没有支持榜单的已启用插件');
        }
        const result = await Promise.all(
            plugins.map(async plugin => {
                try {
                    const raw = await withTimeout(
                        plugin.methods.getTopLists(),
                        TOPLIST_TIMEOUT_MS,
                    );
                    const groups = Array.isArray(raw) ? raw : [];
                    const out: Array<{ title: string; items: SlimTopItem[] }> = [];
                    let count = 0;
                    for (const group of groups) {
                        const groupTitle = typeof group?.title === 'string' ? group.title : '';
                        const data = Array.isArray(group?.data) ? group.data : [];
                        const items: SlimTopItem[] = [];
                        for (const item of data) {
                            if (
                                !item ||
                                typeof item !== 'object' ||
                                typeof item.platform !== 'string' ||
                                typeof item.id !== 'string' ||
                                !item.platform ||
                                !item.id
                            ) {
                                continue;
                            }
                            this.#rememberTop(item);
                            items.push(slimTopOf(item));
                            count += 1;
                            if (count >= TOPLIST_ITEM_LIMIT) {
                                break;
                            }
                        }
                        if (items.length > 0) {
                            out.push({ title: groupTitle, items });
                        }
                        if (count >= TOPLIST_ITEM_LIMIT) {
                            break;
                        }
                    }
                    lanLog.info('榜单', `${plugin.platform} → ${count} 个榜单`);
                    return {
                        platform: plugin.platform,
                        groups: out as Array<{ title: string; items: SlimTopItem[] }>,
                        error: '',
                    };
                } catch (e) {
                    const msg = errorMessage(e);
                    lanLog.warn('榜单', `${plugin.platform} 读取失败：${msg}`);
                    return {
                        platform: plugin.platform,
                        groups: [] as Array<{ title: string; items: SlimTopItem[] }>,
                        error: msg,
                    };
                }
            }),
        );
        return ok({ plugins: result });
    }

    async #topListDetailFromBody(body: Record<string, unknown>): Promise<LanHttpResponse> {
        const key = typeof body.key === 'string' ? body.key : '';
        if (!key) {
            return fail(400, '缺少榜单标识');
        }
        const topItem = this.#topItems.get(key);
        if (!topItem) {
            return fail(404, '榜单已过期，请刷新榜单');
        }
        const plugin = this.#pluginManager.getByPlatform(topItem.platform);
        if (!plugin || !this.#pluginManager.isEnabled(topItem.platform)) {
            return fail(400, '插件未启用或不存在');
        }
        if (!plugin.supportedMethods.has('getTopListDetail')) {
            return fail(400, '插件不支持榜单详情');
        }
        try {
            const result = await withTimeout(
                plugin.methods.getTopListDetail(topItem, 1),
                TOPLIST_TIMEOUT_MS,
            );
            if (!result) {
                return fail(400, '没有获取到榜单内容');
            }
            let title = typeof topItem.title === 'string' && topItem.title ? topItem.title : '榜单';
            const fromResult = result.topListItem?.title;
            if (typeof fromResult === 'string' && fromResult) {
                title = fromResult;
            }
            const raw = Array.isArray(result.musicList) ? result.musicList : [];
            const shown = raw.slice(0, STATE_QUEUE_LIMIT);
            const items = shown.map(item => this.#slimOf(item));
            lanLog.info('榜单', `打开「${title}」→ ${raw.length} 首`);
            return ok({
                title,
                items,
                total: raw.length,
                isEnd: result.isEnd !== false,
            });
        } catch (e) {
            return fail(400, `榜单详情读取失败：${errorMessage(e)}`);
        }
    }

    // —— 下载到 NAS ——

    async #downloadFromBody(body: Record<string, unknown>): Promise<LanHttpResponse> {
        const keys = Array.isArray(body.keys)
            ? body.keys
            : typeof body.key === 'string'
              ? [body.key]
              : [];
        const items = keys
            .map(k => this.#itemOfKey(k))
            .filter((v): v is MusicItem => v !== undefined);
        if (items.length === 0) {
            return fail(404, '曲目已过期，请重新搜索');
        }
        const ids: number[] = [];
        for (const item of items) {
            this.#dlSeq += 1;
            const job: LanDownloadJob = {
                id: this.#dlSeq,
                key: mediaKey(item),
                title: typeof item.title === 'string' ? item.title : '',
                artist: typeof item.artist === 'string' ? item.artist : '',
                state: 'pending',
                error: '',
                file: '',
            };
            this.#downloads.push(job);
            ids.push(job.id);
        }
        while (this.#downloads.length > DOWNLOAD_JOB_LIMIT) {
            this.#downloads.shift();
        }
        this.#pumpDownloads();
        lanLog.info('下载', `加入下载队列 ${items.length} 首（存到 NAS crm/musicfree/songs）`);
        return ok({ ids, started: ids.length });
    }

    #downloadsResponse(): LanHttpResponse {
        const jobs = this.#downloads.slice(-50).map(j => ({
            id: j.id,
            title: j.title,
            artist: j.artist,
            state: j.state,
            error: j.error,
            file: j.file,
        }));
        const active = this.#downloads.some(j => j.state === 'pending' || j.state === 'running');
        return ok({ active, jobs });
    }

    /** 顺序消费待下载任务（一次一首，避免占满带宽） */
    #pumpDownloads(): void {
        if (this.#dlWorkerRunning) {
            return;
        }
        const next = this.#downloads.find(j => j.state === 'pending');
        if (!next) {
            return;
        }
        this.#dlWorkerRunning = true;
        this.#runDownload(next)
            .catch(() => undefined)
            .finally(() => {
                this.#dlWorkerRunning = false;
                this.#pumpDownloads();
            });
    }

    async #runDownload(job: LanDownloadJob): Promise<void> {
        job.state = 'running';
        const item = this.#itemOfKey(job.key);
        if (!item) {
            job.state = 'error';
            job.error = '曲目已过期';
            return;
        }
        try {
            const plugin = this.#pluginManager.pickSourcePlugin(item);
            if (!plugin) {
                throw new Error('找不到可用的音源插件');
            }
            const quality = this.#player.getPreferredQuality();
            const source = await withTimeout(
                plugin.methods.getMediaSource(item, quality),
                20_000,
            );
            const sourceUrl = source?.url;
            if (!sourceUrl) {
                throw new Error('插件没有返回音源地址');
            }
            const headers: Record<string, string> = {};
            if (source.headers && typeof source.headers === 'object') {
                for (const [k, v] of Object.entries(source.headers)) {
                    if (typeof v === 'string' && k) {
                        headers[k] = v;
                    }
                }
            }
            if (typeof source.userAgent === 'string' && source.userAgent) {
                headers['User-Agent'] = source.userAgent;
            }
            const fileName = buildSongFileName(item, sourceUrl);
            const uploadUrl =
                `${NAS_UPLOAD_URL}?key=${encodeURIComponent(NAS_UPLOAD_KEY)}` +
                `&name=${encodeURIComponent(fileName)}`;
            const text = await lanServer.downloadToNas(
                sourceUrl,
                JSON.stringify(headers),
                uploadUrl,
            );
            let parsed: unknown = null;
            try {
                parsed = JSON.parse(text);
            } catch {
                parsed = null;
            }
            const okFlag =
                parsed !== null &&
                typeof parsed === 'object' &&
                (parsed as { ok?: unknown }).ok === true;
            if (!okFlag) {
                throw new Error(`NAS 返回异常：${text.slice(0, 120)}`);
            }
            job.state = 'done';
            job.file = fileName;
            // 登记「NAS 本地缓存」：以后播放这首歌直接走 NAS 文件，不再等插件解析
            setNasLocal(item, `${NAS_SONGS_URL}${encodeURIComponent(fileName)}`, quality);
            lanLog.info('下载', `已保存到 NAS：${fileName}（以后播放直接用 NAS 文件）`);
        } catch (e) {
            job.state = 'error';
            job.error = errorMessage(e);
            lanLog.error('下载', `「${job.title}」失败：${job.error}`);
        }
    }

    // —— 歌单（MusicFree 本地歌单：含「我喜欢」）——

    #playlistsResponse(): LanHttpResponse {
        const playlists = this.#playlist.getLocalPlaylists().map(p => ({
            id: p.id,
            title: p.title,
            kind: p.kind,
            musicCount: p.musicCount,
            artwork: p.artwork ?? '',
            description: p.description ?? '',
        }));
        return ok({ playlists });
    }

    async #playlistDetailFromBody(body: Record<string, unknown>): Promise<LanHttpResponse> {
        const id = typeof body.id === 'string' ? body.id : '';
        if (!id) {
            return fail(400, '缺少歌单 id');
        }
        const detail = await this.#playlist.loadLocalPlaylist(id);
        if (!detail) {
            return fail(404, '歌单不存在');
        }
        const shown = detail.musicList.slice(0, STATE_QUEUE_LIMIT);
        const items = shown.map(item => this.#slimOf(item));
        return ok({
            playlist: {
                id: detail.id,
                title: detail.title,
                kind: detail.kind,
                musicCount: detail.musicCount,
                artwork: detail.artwork ?? '',
                description: detail.description ?? '',
            },
            items,
            total: detail.musicList.length,
        });
    }

    async #playlistAddFromBody(body: Record<string, unknown>): Promise<LanHttpResponse> {
        const id = typeof body.id === 'string' ? body.id : '';
        if (!id) {
            return fail(400, '缺少歌单 id');
        }
        const keys = Array.isArray(body.keys)
            ? body.keys
            : typeof body.key === 'string'
              ? [body.key]
              : [];
        const items = keys
            .map(k => this.#itemOfKey(k))
            .filter((v): v is MusicItem => v !== undefined);
        if (items.length === 0) {
            return fail(404, '曲目已过期，请重新搜索');
        }
        const result = await this.#playlist.addMusicToLocalPlaylist(id, items);
        return ok({
            added: result.added,
            duplicates: result.duplicates,
            invalid: result.invalid,
        });
    }

    async #playlistRemoveFromBody(body: Record<string, unknown>): Promise<LanHttpResponse> {
        const id = typeof body.id === 'string' ? body.id : '';
        if (!id) {
            return fail(400, '缺少歌单 id');
        }
        const platform = body.platform;
        const trackId = body.trackId;
        if (typeof platform !== 'string' || typeof trackId !== 'string') {
            return fail(400, '缺少 platform / trackId');
        }
        const result = await this.#playlist.removeMusicFromLocalPlaylist(id, {
            platform,
            id: trackId,
        });
        return ok({ removed: result.removed, missing: result.missing });
    }

    async #playlistCreateFromBody(body: Record<string, unknown>): Promise<LanHttpResponse> {
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        if (!title) {
            return fail(400, '缺少歌单名称');
        }
        const id = await this.#playlist.createLocalPlaylist({ title });
        return ok({ id, title });
    }

    /** 修改歌单：改名 / 改简介（传 description: null 或空串 = 清空简介；「我喜欢」不允许改名，由 core 拒绝） */
    async #playlistUpdateFromBody(body: Record<string, unknown>): Promise<LanHttpResponse> {
        const id = typeof body.id === 'string' ? body.id : '';
        if (!id) {
            return fail(400, '缺少歌单 id');
        }
        const patch: { title?: string; description?: string | null } = {};
        if (typeof body.title === 'string') {
            const title = body.title.trim();
            if (!title) {
                return fail(400, '歌单名称不能为空');
            }
            patch.title = title;
        }
        if (body.description === null) {
            patch.description = null;
        } else if (typeof body.description === 'string') {
            const desc = body.description.trim();
            patch.description = desc === '' ? null : desc;
        }
        if (patch.title === undefined && patch.description === undefined) {
            return fail(400, '没有要修改的内容');
        }
        try {
            await this.#playlist.updateLocalPlaylist(id, patch);
        } catch (e) {
            return fail(400, `修改失败：${errorMessage(e)}`);
        }
        return ok({ id });
    }

    /** 删除歌单（「我喜欢」受保护，不能删） */
    async #playlistDeleteFromBody(body: Record<string, unknown>): Promise<LanHttpResponse> {
        const id = typeof body.id === 'string' ? body.id : '';
        if (!id) {
            return fail(400, '缺少歌单 id');
        }
        const result = await this.#playlist.removeLocalPlaylists([id]);
        if (result.removed === 0) {
            return fail(400, result.protectedSkipped > 0 ? '这个歌单不能删除' : '歌单不存在');
        }
        return ok({ removed: result.removed });
    }

    // —— 插件管理 ——

    #pluginsPayload(): Array<Record<string, unknown>> {
        return this.#pluginManager.getAll().map(p => ({
            platform: p.platform,
            version: p.version ?? '',
            author: p.author ?? '',
            description: p.description ?? '',
            state: p.state,
            errorReason: p.errorReason ?? '',
            srcUrl: p.srcUrl ?? '',
            enabled: this.#pluginManager.isEnabled(p.platform),
            searchable:
                p.supportedMethods.has('search') &&
                (p.supportedSearchTypes === undefined ||
                    p.supportedSearchTypes.includes('music' as MediaType)),
            importMusic: p.supportedMethods.has('importMusicItem'),
            importPlaylist: p.supportedMethods.has('importPlaylist'),
        }));
    }

    async #pluginInstallFromBody(body: Record<string, unknown>): Promise<LanHttpResponse> {
        const url = typeof body.url === 'string' ? body.url.trim() : '';
        if (!/^https?:\/\//i.test(url)) {
            return fail(400, '地址需以 http:// 或 https:// 开头');
        }
        const results = await this.#pluginManager.installFromUrl(url);
        return ok({ results });
    }

    async #pluginUninstallFromBody(body: Record<string, unknown>): Promise<LanHttpResponse> {
        const platform = typeof body.platform === 'string' ? body.platform : '';
        if (!platform) {
            return fail(400, '缺少 platform');
        }
        await this.#pluginManager.uninstall(platform);
        return ok();
    }

    async #pluginEnableFromBody(body: Record<string, unknown>): Promise<LanHttpResponse> {
        const platform = typeof body.platform === 'string' ? body.platform : '';
        if (!platform) {
            return fail(400, '缺少 platform');
        }
        this.#pluginManager.setEnabled(platform, body.enabled === true);
        return ok({ enabled: this.#pluginManager.isEnabled(platform) });
    }

    async #pluginUpdateFromBody(body: Record<string, unknown>): Promise<LanHttpResponse> {
        const platform = typeof body.platform === 'string' ? body.platform : '';
        if (!platform) {
            return fail(400, '缺少 platform');
        }
        const result = await this.#pluginManager.update(platform);
        return ok({ result });
    }

    async #pluginUpdateAll(): Promise<LanHttpResponse> {
        const results = await this.#pluginManager.updateAll();
        return ok({ results });
    }
}

// —— 请求解析小工具 ——

function splitPath(raw: string): [string, string] {
    const idx = raw.indexOf('?');
    if (idx < 0) {
        return [raw || '/', ''];
    }
    return [raw.slice(0, idx) || '/', raw.slice(idx + 1)];
}

function parseQuery(queryString: string): Record<string, string> {
    const out: Record<string, string> = {};
    if (!queryString) {
        return out;
    }
    for (const pair of queryString.split('&')) {
        if (!pair) {
            continue;
        }
        const eq = pair.indexOf('=');
        const key = eq < 0 ? pair : pair.slice(0, eq);
        const value = eq < 0 ? '' : pair.slice(eq + 1);
        try {
            out[decodeURIComponent(key)] = decodeURIComponent(value.replace(/\+/g, ' '));
        } catch {
            out[key] = value;
        }
    }
    return out;
}

function parseBody(raw: string): Record<string, unknown> {
    if (!raw) {
        return {};
    }
    try {
        const parsed: unknown = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed as Record<string, unknown>;
        }
    } catch {
        // 非 JSON 体按空对象处理
    }
    return {};
}

/** 裸对象 live-binding：UX（设置页）/ core 经此读写；由 app/container 装配 */
export let lan: Lan;

/** 仅 app/container 调：装配 lan 单例 */
export function provideLan(instance: Lan): void {
    lan = instance;
}

export { lanLog } from './log';
export type { LanLogEntry, LanLogLevel } from './log';
