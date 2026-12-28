package `fun`.upup.musicfree.lan

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import `fun`.upup.musicfree.MainActivity
import `fun`.upup.musicfree.R

/**
 * 局域网遥控台保活前台服务（specialUse 类型，无时长上限）：
 * 只要遥控台开着就常驻一条低优先级通知，把进程提到前台优先级
 * —— 不播歌、手机息屏放一边时，系统 / 省电策略也不会把 JS 进程回收，局域网随时能连上
 * 启停由 JS 经 NativeLanServer.setKeepAlive 驱动（与 HTTP 服务同生共死）；开机静默拉起时由 MainActivity 先起它
 * 通知文案不用译文：状态栏常驻，语言中立品牌串 + 一句中文说明即可
 */
class LanKeepAliveService : Service() {

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            // 停止命令用 startForegroundService 投递时，系统仍要求先兑现 startForeground（否则判违约崩溃）：
            // 先挂上再立刻撤下；服务本来就未启动时也不会被罚
            try {
                startForeground(NOTIFICATION_ID, buildNotification(this))
            } catch (_: Exception) {
            }
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelfResult(startId)
            return START_NOT_STICKY
        }
        val notification = buildNotification(this)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE,
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        } catch (_: Exception) {
            // 前台类型不被允许（清单/权限被改）等：退化为普通后台服务，不崩
            stopSelf()
            return START_NOT_STICKY
        }
        serviceContext = this
        // 进程被系统回收后服务被重启（START_STICKY）：此时 JS 没跑、HTTP 服务也不在，
        // 尝试静默拉起主界面把 JS 带起来（后台启动被拦则放弃；冷却期内不重复试）
        if (!LanRuntime.jsAlive) {
            val now = android.os.SystemClock.elapsedRealtime()
            if (now - lastReviveAttemptMs > REVIVE_COOLDOWN_MS) {
                lastReviveAttemptMs = now
                try {
                    startActivity(
                        Intent(this, MainActivity::class.java).apply {
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                            putExtra(LanBootReceiver.EXTRA_SILENT_START, true)
                        },
                    )
                } catch (_: Exception) {
                }
            }
        }
        // 进程若被系统回收后重启：只重新挂服务；HTTP 服务由下次打开 App（或自启动）重新拉起
        return START_STICKY
    }

    override fun onDestroy() {
        serviceContext = null
        super.onDestroy()
    }

    companion object {
        private const val CHANNEL_ID = "musicfree_lan"
        private const val NOTIFICATION_ID = 0x4d47 // 'MF' + 1，避开下载服务
        private const val ACTION_STOP = "fun.upup.musicfree.lan.KEEPALIVE_STOP"
        private const val REVIVE_COOLDOWN_MS = 30_000L

        @Volatile private var lastReviveAttemptMs = 0L

        /** 通知正文：默认提示语；JS 起来后会用当前遥控台地址覆盖 */
        @Volatile private var statusText = "后台运行中 · 同一 Wi-Fi 下用浏览器控制播放"

        /** 服务正在运行时持有 Context（用于更新通知）；未运行 / 已销毁为 null */
        @Volatile private var serviceContext: Context? = null

        /** 更新通知正文（如当前遥控台地址）；服务未运行时只记住文案，下次启动生效 */
        fun updateText(text: String) {
            statusText = text.ifBlank { "后台运行中 · 同一 Wi-Fi 下用浏览器控制播放" }
            val ctx = serviceContext ?: return
            try {
                ctx.getSystemService(NotificationManager::class.java)
                    ?.notify(NOTIFICATION_ID, buildNotification(ctx))
            } catch (_: Exception) {
            }
        }

        fun ensureChannel(context: Context) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val nm = context.getSystemService(NotificationManager::class.java) ?: return
                if (nm.getNotificationChannel(CHANNEL_ID) == null) {
                    nm.createNotificationChannel(
                        NotificationChannel(
                            CHANNEL_ID,
                            "MusicFree 局域网遥控台",
                            NotificationManager.IMPORTANCE_LOW,
                        ),
                    )
                }
            }
        }

        /** 启动（幂等）；后台被系统拦截时返回 false，不抛 */
        fun start(context: Context): Boolean {
            return try {
                ensureChannel(context)
                val intent = Intent(context, LanKeepAliveService::class.java)
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(intent)
                } else {
                    context.startService(intent)
                }
                true
            } catch (_: Exception) {
                false
            }
        }

        /** 停止：优先投递停止命令（startForeground 已兑现过，无违约风险）；命令发不出去时退回 stopService */
        fun stop(context: Context) {
            val stopIntent = Intent(context, LanKeepAliveService::class.java).setAction(ACTION_STOP)
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    context.startForegroundService(stopIntent)
                } else {
                    context.startService(stopIntent)
                }
            } catch (_: Exception) {
                try {
                    context.stopService(Intent(context, LanKeepAliveService::class.java))
                } catch (_: Exception) {
                }
            }
        }

        private fun buildNotification(context: Context): Notification {
            val open = PendingIntent.getActivity(
                context,
                0,
                Intent(context, MainActivity::class.java).apply {
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                },
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            return NotificationCompat.Builder(context, CHANNEL_ID)
                .setContentTitle("MusicFree 局域网遥控台")
                .setContentText(statusText)
                .setSmallIcon(R.drawable.ic_notification)
                .setContentIntent(open)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setPriority(NotificationCompat.PRIORITY_LOW)
                .build()
        }
    }
}
