package `fun`.upup.musicfree.lan

import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.Settings
import androidx.core.content.FileProvider
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.annotations.ReactModule
import `fun`.upup.musicfree.specs.NativeLanServerSpec
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.URL
import java.security.MessageDigest
import java.util.concurrent.ConcurrentHashMap

/**
 * 局域网遥控台 HTTP 服务 TurboModule：
 * 原生只负责起 ServerSocket、解析 HTTP 请求并 emit onRequest；路由 / 静态页 / JSON 都在 JS 侧，
 * JS 处理完调 respond 回写。NativeLanServerSpec 由 codegen 生成，首次 build 后才存在
 */
@ReactModule(name = NativeLanServerModule.NAME)
class NativeLanServerModule(reactContext: ReactApplicationContext) : NativeLanServerSpec(reactContext) {

    @Volatile
    private var server: LanHttpServer? = null

    /** 等待 JS 回写的请求：id → responder */
    private val pending = ConcurrentHashMap<String, (LanHttpResponse) -> Unit>()

    override fun start(port: Double, promise: Promise) {
        try {
            stopServer()
            val s = LanHttpServer(port.toInt(), object : LanHttpServer.Bridge {
                override fun dispatch(request: LanHttpRequest, responder: (LanHttpResponse) -> Unit) {
                    pending[request.id] = responder
                    val payload = Arguments.createMap()
                    payload.putString("id", request.id)
                    payload.putString("method", request.method)
                    payload.putString("path", request.path)
                    payload.putString("headersJson", headersToJson(request.headers))
                    payload.putString("body", String(request.body, Charsets.UTF_8))
                    payload.putString("remote", request.remote)
                    emitOnRequest(payload)
                }

                override fun onExpired(id: String) {
                    pending.remove(id)
                }
            })
            val actualPort = s.start()
            server = s
            LanRuntime.jsAlive = true
            promise.resolve(actualPort)
        } catch (e: Exception) {
            promise.reject("E_LAN_START", e.message ?: "failed to start lan server", e)
        }
    }

    override fun stop(promise: Promise) {
        try {
            stopServer()
            promise.resolve(null)
        } catch (e: Exception) {
            promise.reject("E_LAN_STOP", e.message ?: "failed to stop lan server", e)
        }
    }

    override fun getLocalAddresses(promise: Promise) {
        try {
            val list = Arguments.createArray()
            for (address in localIpv4Addresses()) {
                list.pushString(address)
            }
            promise.resolve(list)
        } catch (e: Exception) {
            promise.reject("E_LAN_ADDR", e.message ?: "failed to read addresses", e)
        }
    }

    override fun respond(
        id: String,
        status: Double,
        contentType: String,
        headersJson: String,
        body: String,
    ) {
        val responder = pending.remove(id) ?: return
        responder(
            LanHttpResponse(
                status = status.toInt().coerceIn(100, 599),
                contentType = contentType,
                headers = parseHeaders(headersJson),
                body = body.toByteArray(Charsets.UTF_8),
            ),
        )
    }

    /** 系统媒体音量（STREAM_MUSIC）：当前值 / 最大值 → 0..1 */
    override fun getMediaVolume(promise: Promise) {
        try {
            val am = audioManager()
            val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
            val cur = am.getStreamVolume(AudioManager.STREAM_MUSIC)
            promise.resolve(if (max > 0) cur.toDouble() / max else 0.0)
        } catch (e: Exception) {
            promise.reject("E_LAN_VOLUME", e.message ?: "failed to read media volume", e)
        }
    }

    /** 设置系统媒体音量（STREAM_MUSIC，无需运行时权限）；音量档位按系统最大值取整 */
    override fun setMediaVolume(volume: Double, promise: Promise) {
        try {
            val am = audioManager()
            val max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
            if (max <= 0) {
                promise.reject("E_LAN_VOLUME", "music stream unavailable")
                return
            }
            val target = Math.round(volume.coerceIn(0.0, 1.0) * max).toInt().coerceIn(0, max)
            am.setStreamVolume(AudioManager.STREAM_MUSIC, target, 0)
            promise.resolve(null)
        } catch (e: Exception) {
            promise.reject("E_LAN_VOLUME", e.message ?: "failed to set media volume", e)
        }
    }

    override fun setBootAutoStart(enabled: Boolean) {
        LanPrefs.setAutoStartEnabled(reactApplicationContext, enabled)
    }

    override fun setKeepAlive(enabled: Boolean) {
        if (enabled) {
            LanKeepAliveService.start(reactApplicationContext)
        } else {
            LanKeepAliveService.stop(reactApplicationContext)
        }
    }

    override fun setKeepAliveText(text: String) {
        LanKeepAliveService.updateText(text)
    }

    private fun audioManager(): AudioManager =
        reactApplicationContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager

    /** 下载升级 APK：跟随重定向，边下边算 SHA-256，先写 .part 再改名；返回本地绝对路径 */
    override fun downloadUpdate(url: String, fileName: String, sha256: String, promise: Promise) {
        Thread {
            try {
                val dir = apkDir()
                if (!dir.exists() && !dir.mkdirs()) throw IOException("无法创建下载目录")
                val safeName = fileName.replace(Regex("[^A-Za-z0-9._-]"), "_").ifEmpty { "musicfree-lan.apk" }
                val target = File(dir, safeName)
                val tmp = File(dir, safeName + ".part")
                if (tmp.exists()) tmp.delete()
                val digest = MessageDigest.getInstance("SHA-256")
                val (conn, input) = openWithRedirects(url)
                try {
                    tmp.outputStream().use { out ->
                        input.use { ins ->
                            val buf = ByteArray(64 * 1024)
                            while (true) {
                                val n = ins.read(buf)
                                if (n < 0) break
                                out.write(buf, 0, n)
                                digest.update(buf, 0, n)
                            }
                        }
                    }
                } finally {
                    try {
                        conn.disconnect()
                    } catch (_: Exception) {
                    }
                }
                val actual = digest.digest().joinToString("") { b -> "%02x".format(b) }
                if (sha256.isNotEmpty() && !actual.equals(sha256, ignoreCase = true)) {
                    tmp.delete()
                    promise.reject("E_HASH", "安装包校验失败（sha256 不一致）")
                    return@Thread
                }
                if (target.exists()) target.delete()
                if (!tmp.renameTo(target)) throw IOException("重命名安装包失败")
                promise.resolve(target.absolutePath)
            } catch (e: Exception) {
                promise.reject("E_DOWNLOAD", e.message ?: "下载失败", e)
            }
        }.start()
    }

    /** 是否已允许「安装未知应用」（Android 8+ 需用户在系统设置里授权） */
    override fun canInstallApk(promise: Promise) {
        try {
            val ok = Build.VERSION.SDK_INT < Build.VERSION_CODES.O ||
                reactApplicationContext.packageManager.canRequestPackageInstalls()
            promise.resolve(ok)
        } catch (e: Exception) {
            promise.reject("E_INSTALL", e.message ?: "无法读取安装权限", e)
        }
    }

    /** 用系统安装器安装 APK（同签名 → 覆盖安装）；未授权时打开授权页并拒绝 E_NEED_PERMISSION */
    override fun installApk(path: String, promise: Promise) {
        try {
            val ctx = reactApplicationContext
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                !ctx.packageManager.canRequestPackageInstalls()
            ) {
                try {
                    val settings = Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + ctx.packageName),
                    )
                    settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    ctx.startActivity(settings)
                } catch (_: Exception) {
                }
                promise.reject("E_NEED_PERMISSION", "需要允许「安装未知应用」")
                return
            }
            val file = File(path)
            if (!file.exists()) {
                promise.reject("E_INSTALL", "安装包不存在")
                return
            }
            val uri = FileProvider.getUriForFile(ctx, ctx.packageName + ".lanfileprovider", file)
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            ctx.startActivity(intent)
            promise.resolve(null)
        } catch (e: Exception) {
            promise.reject("E_INSTALL", e.message ?: "调起安装失败", e)
        }
    }

    /** 升级包存放目录：外部 files/Download（FileProvider 已导出）；外部存储不可用时退内部 files/lan_apk */
    private fun apkDir(): File {
        val ctx = reactApplicationContext
        return ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: File(ctx.filesDir, "lan_apk")
    }

    /** 打开下载连接，手动跟随 3xx 重定向（含 http↔https 跳转）；返回连接与响应流 */
    private fun openWithRedirects(rawUrl: String): Pair<HttpURLConnection, InputStream> {
        var current = URL(rawUrl)
        for (hop in 0 until 5) {
            val conn = current.openConnection() as HttpURLConnection
            conn.connectTimeout = 15_000
            conn.readTimeout = 60_000
            conn.instanceFollowRedirects = false
            conn.setRequestProperty("User-Agent", "MusicFree-Lan")
            val code = conn.responseCode
            if (code == 200) {
                val stream = conn.inputStream ?: throw IOException("empty response")
                return conn to stream
            }
            if (code in 300..399) {
                val loc = conn.getHeaderField("Location")
                try {
                    conn.disconnect()
                } catch (_: Exception) {
                }
                if (loc.isNullOrEmpty()) throw IOException("HTTP $code 重定向缺少地址")
                current = URL(current, loc)
                continue
            }
            try {
                conn.disconnect()
            } catch (_: Exception) {
            }
            throw IOException("HTTP $code")
        }
        throw IOException("重定向次数过多")
    }

    /** 流式下载源地址并上传到局域网 NAS：GET 源（带自定义头）→ POST 到 uploadUrl；返回 NAS 响应文本 */
    override fun downloadToNas(sourceUrl: String, headersJson: String, uploadUrl: String, promise: Promise) {
        Thread {
            var srcConn: HttpURLConnection? = null
            var dstConn: HttpURLConnection? = null
            val tmp = File(reactApplicationContext.cacheDir, "lan_upload.tmp")
            try {
                val headers = parseHeaders(headersJson)
                val opened = openWithHeaders(sourceUrl, headers)
                srcConn = opened.first
                val input = opened.second
                // QNAP 的 Apache 对 chunked POST 直接回 411 Length Required（php://input 拿不到），
                // 所以先把源文件落到临时文件拿到确切字节数，再用固定 Content-Length 上传
                if (tmp.exists()) tmp.delete()
                var total = 0L
                try {
                    input.use { ins ->
                        tmp.outputStream().use { out ->
                            val buf = ByteArray(64 * 1024)
                            while (true) {
                                val n = ins.read(buf)
                                if (n < 0) break
                                out.write(buf, 0, n)
                                total += n
                            }
                        }
                    }
                } finally {
                    try {
                        srcConn?.disconnect()
                    } catch (_: Exception) {
                    }
                    srcConn = null
                }
                if (total <= 0L) throw IOException("源文件为空")
                val dst = URL(uploadUrl).openConnection() as HttpURLConnection
                dstConn = dst
                dst.requestMethod = "POST"
                dst.doOutput = true
                dst.connectTimeout = 15_000
                dst.readTimeout = 120_000
                dst.setFixedLengthStreamingMode(total)
                dst.setRequestProperty("Content-Type", "application/octet-stream")
                dst.setRequestProperty("User-Agent", "MusicFree-Lan")
                tmp.inputStream().use { ins ->
                    dst.outputStream.use { out ->
                        val buf = ByteArray(64 * 1024)
                        while (true) {
                            val n = ins.read(buf)
                            if (n < 0) break
                            out.write(buf, 0, n)
                        }
                        out.flush()
                    }
                }
                val code = dst.responseCode
                val stream = if (code in 200..299) dst.inputStream else dst.errorStream
                val text = try {
                    stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() } ?: ""
                } catch (_: Exception) {
                    ""
                }
                if (code !in 200..299) {
                    promise.reject("E_NAS_UPLOAD", "NAS 返回 HTTP $code ${text.take(200)}")
                    return@Thread
                }
                promise.resolve(text)
            } catch (e: Exception) {
                promise.reject("E_NAS_UPLOAD", e.message ?: "下载到 NAS 失败", e)
            } finally {
                try {
                    srcConn?.disconnect()
                } catch (_: Exception) {
                }
                try {
                    dstConn?.disconnect()
                } catch (_: Exception) {
                }
                try {
                    tmp.delete()
                } catch (_: Exception) {
                }
            }
        }.start()
    }

    /** 打开源连接（带自定义请求头），手动跟随 3xx 重定向；返回连接与响应流 */
    private fun openWithHeaders(
        rawUrl: String,
        headers: Map<String, String>,
    ): Pair<HttpURLConnection, InputStream> {
        var current = URL(rawUrl)
        for (hop in 0 until 5) {
            val conn = current.openConnection() as HttpURLConnection
            conn.connectTimeout = 15_000
            conn.readTimeout = 60_000
            conn.instanceFollowRedirects = false
            var hasUa = false
            for ((k, v) in headers) {
                if (k.equals("user-agent", ignoreCase = true)) hasUa = true
                if (k.isNotEmpty()) conn.setRequestProperty(k, v)
            }
            if (!hasUa) conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android) MusicFree-Lan")
            val code = conn.responseCode
            if (code == 200) {
                val stream = conn.inputStream ?: throw IOException("empty response")
                return conn to stream
            }
            if (code in 300..399) {
                val loc = conn.getHeaderField("Location")
                try {
                    conn.disconnect()
                } catch (_: Exception) {
                }
                if (loc.isNullOrEmpty()) throw IOException("HTTP $code 重定向缺少地址")
                current = URL(current, loc)
                continue
            }
            try {
                conn.disconnect()
            } catch (_: Exception) {
            }
            throw IOException("HTTP $code")
        }
        throw IOException("重定向次数过多")
    }

    override fun invalidate() {
        stopServer()
        super.invalidate()
    }

    private fun stopServer() {
        val current = server
        server = null
        LanRuntime.jsAlive = false
        try {
            current?.stop()
        } catch (_: Exception) {
        }
        pending.clear()
    }

    private fun headersToJson(headers: Map<String, String>): String {
        val obj = JSONObject()
        for ((k, v) in headers) {
            obj.put(k, v)
        }
        return obj.toString()
    }

    private fun parseHeaders(json: String): Map<String, String> {
        if (json.isBlank()) return emptyMap()
        return try {
            val obj = JSONObject(json)
            val map = LinkedHashMap<String, String>()
            val keys = obj.keys()
            while (keys.hasNext()) {
                val key = keys.next()
                map[key] = obj.optString(key)
            }
            map
        } catch (_: Exception) {
            emptyMap()
        }
    }

    private fun localIpv4Addresses(): List<String> {
        val result = LinkedHashSet<String>()
        try {
            val interfaces = NetworkInterface.getNetworkInterfaces() ?: return emptyList()
            for (nic in interfaces) {
                if (!nic.isUp || nic.isLoopback) continue
                for (addr in nic.inetAddresses) {
                    if (addr is Inet4Address && !addr.isLoopbackAddress) {
                        val host = addr.hostAddress ?: continue
                        if (host.isNotEmpty()) result.add(host)
                    }
                }
            }
        } catch (_: Exception) {
        }
        // Wi-Fi / 热点通常是 192.168.x.x、10.x；把这两个段排前面，蜂窝 / 其它虚拟网卡靠后
        return result.sortedWith(compareBy({ privateRank(it) }, { it }))
    }

    private fun privateRank(host: String): Int = when {
        host.startsWith("192.168.") -> 0
        host.startsWith("10.") -> 1
        host.startsWith("172.") -> 2
        else -> 3
    }

    companion object {
        const val NAME = "NativeLanServer"
    }
}
