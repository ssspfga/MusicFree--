package `fun`.upup.musicfree.lan

import android.content.Context
import android.media.AudioManager
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.annotations.ReactModule
import `fun`.upup.musicfree.specs.NativeLanServerSpec
import org.json.JSONObject
import java.net.Inet4Address
import java.net.NetworkInterface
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

    private fun audioManager(): AudioManager =
        reactApplicationContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager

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
