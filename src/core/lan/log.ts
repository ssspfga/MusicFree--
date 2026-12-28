/**
 * 遥控台日志环（进程内、不落盘）：
 * 记录接口调用（排除每秒轮询的 /api/state 成功）、播放失败事件、搜索/插件错误、服务启停等，
 * 供网页「日志」页查看，排查「播放不了」之类的问题
 * 任何写入失败都吞掉：日志本身不能影响业务
 */
export type LanLogLevel = 'info' | 'warn' | 'error';

export interface LanLogEntry {
    /** 单调递增序号（网页增量拉取用） */
    seq: number;
    /** 毫秒时间戳 */
    at: number;
    level: LanLogLevel;
    /** 分类：接口 / 播放 / 搜索 / 遥控台 / 系统 / 插件 … */
    tag: string;
    msg: string;
}

/** 环上限：够看最近几百条，又不至于把响应撑大 */
const MAX_ENTRIES = 400;
/** 单条消息上限 */
const MAX_MESSAGE = 800;

let seq = 0;
const entries: LanLogEntry[] = [];

function truncate(text: string): string {
    return text.length > MAX_MESSAGE ? `${text.slice(0, MAX_MESSAGE)}…` : text;
}

function push(level: LanLogLevel, tag: string, msg: string): void {
    try {
        seq += 1;
        entries.push({
            seq,
            at: Date.now(),
            level,
            tag,
            msg: truncate(msg),
        });
        while (entries.length > MAX_ENTRIES) {
            entries.shift();
        }
    } catch {
        // 忽略
    }
}

export const lanLog = {
    info: (tag: string, msg: string): void => push('info', tag, msg),
    warn: (tag: string, msg: string): void => push('warn', tag, msg),
    error: (tag: string, msg: string): void => push('error', tag, msg),
    /** 快照（按时间正序） */
    list: (): LanLogEntry[] => entries.slice(),
    clear: (): void => {
        entries.length = 0;
    },
    /** 当前最新序号 */
    seq: (): number => seq,
};
