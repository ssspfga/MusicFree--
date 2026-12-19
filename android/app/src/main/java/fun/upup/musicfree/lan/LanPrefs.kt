package `fun`.upup.musicfree.lan

import android.content.Context

/**
 * 局域网遥控台的原生侧小配置（SharedPreferences）
 * 开关真相源在 JS 的 config（lan.autoStart）；JS 变更时写入这里，开机广播接收器直接读（那时 JS 还没跑）
 */
object LanPrefs {
    private const val PREFS = "musicfree_lan"
    private const val KEY_AUTO_START = "auto_start"

    fun isAutoStartEnabled(context: Context): Boolean =
        try {
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(KEY_AUTO_START, true)
        } catch (_: Exception) {
            true
        }

    fun setAutoStartEnabled(context: Context, enabled: Boolean) {
        try {
            context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                .edit()
                .putBoolean(KEY_AUTO_START, enabled)
                .apply()
        } catch (_: Exception) {
        }
    }
}
