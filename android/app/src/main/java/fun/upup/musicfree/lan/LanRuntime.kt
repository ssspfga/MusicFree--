package `fun`.upup.musicfree.lan

/**
 * 进程内的遥控台运行标记（不持久化）：
 * jsAlive = JS 侧已把 HTTP 服务起起来（NativeLanServerModule.start 成功置 true，stop / invalidate 置 false）
 * 保活服务被系统以 START_STICKY 重启时看它判断要不要把 JS 进程重新带起来
 */
object LanRuntime {
    @Volatile
    var jsAlive: Boolean = false
}
