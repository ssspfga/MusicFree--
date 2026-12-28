package `fun`.upup.musicfree.lan

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import `fun`.upup.musicfree.MainActivity

/**
 * 开机自启接收器（需要系统「自启动」权限 + RECEIVE_BOOT_COMPLETED）：
 * 开机后静默拉起主界面 —— 主界面随即启动保活前台服务并把自己退回后台，用户不需要手动点开 App
 * 还监听 MY_PACKAGE_REPLACED：覆盖安装新版本后系统会杀掉旧进程，装完自动静默拉起，不用手动开一次
 * 是否启用由「设置 → 局域网遥控 → 开机自动启动」决定（LanPrefs.autoStart，缺省开）
 * 注：Android 10+ 限制后台启动 Activity；MIUI 等给「自启动」权限、或已授权悬浮窗权限时可放行，否则系统会静默拦截（捕获忽略）
 */
class LanBootReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action ?: return
        if (
            action != Intent.ACTION_BOOT_COMPLETED &&
            action != ACTION_QUICKBOOT_POWERON &&
            action != Intent.ACTION_MY_PACKAGE_REPLACED
        ) {
            return
        }
        if (!LanPrefs.isAutoStartEnabled(context)) {
            return
        }
        try {
            val launch = Intent(context, MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                putExtra(EXTRA_SILENT_START, true)
            }
            context.startActivity(launch)
        } catch (_: Exception) {
            // 后台启动被系统拦截：只能等用户手动打开 App
        }
    }

    companion object {
        /** MainActivity 收到这个 extra 即静默启动（起保活服务后退后台） */
        const val EXTRA_SILENT_START = "lan_silent_start"
        /** 部分厂商（HTC/老 MIUI 等）用的快启广播 */
        const val ACTION_QUICKBOOT_POWERON = "android.intent.action.QUICKBOOT_POWERON"
    }
}
