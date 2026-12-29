package `fun`.upup.musicfree.lan

import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.UUID
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** 解析好的一条请求（body 原始字节，JS 侧按 UTF-8 解） */
data class LanHttpRequest(
    val id: String,
    val method: String,
    val path: String,
    val headers: Map<String, String>,
    val body: ByteArray,
    val remote: String,
)

/** JS 回写的响应 */
data class LanHttpResponse(
    val status: Int,
    val contentType: String,
    val headers: Map<String, String>,
    val body: ByteArray,
)

/**
 * 极简 HTTP/1.1 服务（仅局域网遥控台用）：
 * - 一连接一线程（线程池），不做 keep-alive：响应带 Connection: close，写完即关
 * - 只解析请求行 / 请求头 / Content-Length 或 chunked 请求体；不支持 gzip 等编码
 * - 请求交给 bridge 异步处理，JS 在 RESPONSE_TIMEOUT_MS 内回写；超时回 504 并通知 bridge 清理
 * - 请求 / 响应体上限均为 4 MB（遥控台都是小 JSON）
 */
class LanHttpServer(
    private val port: Int,
    private val bridge: Bridge,
) {
    interface Bridge {
        /** 受理一次请求；responder 可在任意线程被调一次（多次调用只认第一次） */
        fun dispatch(request: LanHttpRequest, responder: (LanHttpResponse) -> Unit)

        /** 该请求已超时结束：可清理挂起表 */
        fun onExpired(id: String)
    }

    @Volatile private var serverSocket: ServerSocket? = null
    @Volatile private var running = false
    private val pool = Executors.newCachedThreadPool()

    /** 绑定并开始 accept；返回实际监听端口（port=0 时由系统分配） */
    fun start(): Int {
        val ss = ServerSocket()
        ss.reuseAddress = true
        ss.bind(InetSocketAddress(port), 64)
        serverSocket = ss
        running = true
        Thread({ acceptLoop(ss) }, "lan-http-accept").apply {
            isDaemon = true
            start()
        }
        return ss.localPort
    }

    fun stop() {
        running = false
        val ss = serverSocket
        serverSocket = null
        try {
            ss?.close()
        } catch (_: Exception) {
        }
        pool.shutdownNow()
    }

    private fun acceptLoop(ss: ServerSocket) {
        while (running) {
            val socket = try {
                ss.accept()
            } catch (_: Exception) {
                break // close() 让 accept 抛错：退出循环
            }
            try {
                pool.execute { handle(socket) }
            } catch (_: Exception) {
                closeQuietly(socket)
            }
        }
    }

    private fun handle(socket: Socket) {
        try {
            socket.soTimeout = SOCKET_TIMEOUT_MS
            val input = BufferedInputStream(socket.getInputStream())
            val requestLine = readLine(input, MAX_LINE) ?: return
            val parts = requestLine.split(' ')
            if (parts.size < 3) {
                writeResponse(socket, simple(400, "bad request"))
                return
            }
            val method = parts[0].uppercase()
            val target = parts[1]
            val headers = LinkedHashMap<String, String>()
            var totalHeader = 0
            while (true) {
                val line = readLine(input, MAX_LINE) ?: break
                if (line.isEmpty()) break
                totalHeader += line.length
                if (totalHeader > MAX_HEADERS) {
                    writeResponse(socket, simple(431, "headers too large"))
                    return
                }
                val idx = line.indexOf(':')
                if (idx > 0) {
                    headers[line.substring(0, idx).trim().lowercase()] =
                        line.substring(idx + 1).trim()
                }
            }
            val body = try {
                readBody(input, headers)
            } catch (e: TooLargeException) {
                writeResponse(socket, simple(413, "payload too large"))
                return
            }
            val id = UUID.randomUUID().toString()
            val request = LanHttpRequest(id, method, target, headers, body, remoteOf(socket))
            val latch = CountDownLatch(1)
            val holder = arrayOfNulls<LanHttpResponse>(1)
            bridge.dispatch(request) { resp ->
                synchronized(holder) {
                    if (holder[0] == null) {
                        holder[0] = resp
                        latch.countDown()
                    }
                }
            }
            val answered = latch.await(RESPONSE_TIMEOUT_MS, TimeUnit.MILLISECONDS)
            val resp = synchronized(holder) { holder[0] }
            if (answered && resp != null) {
                writeResponse(socket, resp)
            } else {
                bridge.onExpired(id)
                writeResponse(socket, simple(504, "timeout"))
            }
        } catch (_: Exception) {
            // 断开 / 超时 / 畸形请求：主动断连即可
        } finally {
            closeQuietly(socket)
        }
    }

    private fun readBody(input: InputStream, headers: Map<String, String>): ByteArray {
        val chunked = headers["transfer-encoding"]?.contains("chunked", ignoreCase = true) == true
        if (chunked) {
            val out = ByteArrayOutputStream()
            while (true) {
                val sizeLine = readLine(input, MAX_LINE)?.trim() ?: break
                if (sizeLine.isEmpty()) continue
                val size = sizeLine.substringBefore(';').trim().toIntOrNull(16) ?: throw TooLargeException()
                if (size <= 0) {
                    // 吞掉 trailer 到空行
                    while (true) {
                        val t = readLine(input, MAX_LINE)
                        if (t == null || t.isEmpty()) break
                    }
                    break
                }
                if (out.size() + size > MAX_BODY) throw TooLargeException()
                out.write(readExact(input, size))
                readLine(input, MAX_LINE) // 块尾 CRLF
            }
            return out.toByteArray()
        }
        val length = headers["content-length"]?.toLongOrNull() ?: 0L
        if (length <= 0) return ByteArray(0)
        if (length > MAX_BODY) throw TooLargeException()
        return readExact(input, length.toInt())
    }

    private fun readExact(input: InputStream, n: Int): ByteArray {
        val buf = ByteArray(n)
        var off = 0
        while (off < n) {
            val read = input.read(buf, off, n - off)
            if (read < 0) throw TooLargeException()
            off += read
        }
        return buf
    }

    /** 读一行（读到 \n，去掉尾部 \r）；流结束且无内容返回 null；超长抛 TooLargeException */
    private fun readLine(input: InputStream, max: Int): String? {
        val out = ByteArrayOutputStream()
        while (true) {
            val b = input.read()
            if (b < 0) {
                return if (out.size() == 0) null else out.toString("UTF-8")
            }
            if (b == '\n'.code) break
            if (b != '\r'.code) out.write(b)
            if (out.size() > max) throw TooLargeException()
        }
        return out.toString("UTF-8")
    }

    private fun writeResponse(socket: Socket, response: LanHttpResponse) {
        val out = BufferedOutputStream(socket.getOutputStream())
        val head = StringBuilder()
        head.append("HTTP/1.1 ").append(response.status).append(' ').append(reasonOf(response.status)).append("\r\n")
        if (response.contentType.isNotEmpty()) {
            head.append("Content-Type: ").append(response.contentType).append("\r\n")
        }
        head.append("Content-Length: ").append(response.body.size).append("\r\n")
        head.append("Connection: close\r\n")
        head.append("Cache-Control: no-store\r\n")
        // 遥控台页面自身与 API 同源，这几个 CORS 头只是给「局域网里别的网页」留余地
        head.append("Access-Control-Allow-Origin: *\r\n")
        head.append("Access-Control-Allow-Headers: Content-Type, X-Lan-Token\r\n")
        head.append("Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n")
        for ((k, v) in response.headers) {
            if (k.contains('\n') || k.contains('\r') || v.contains('\n') || v.contains('\r')) continue
            head.append(k).append(": ").append(v).append("\r\n")
        }
        head.append("\r\n")
        out.write(head.toString().toByteArray(Charsets.ISO_8859_1))
        if (response.body.isNotEmpty()) {
            out.write(response.body)
        }
        out.flush()
    }

    private fun simple(status: Int, message: String): LanHttpResponse =
        LanHttpResponse(
            status,
            "text/plain; charset=utf-8",
            emptyMap(),
            message.toByteArray(Charsets.UTF_8),
        )

    private fun remoteOf(socket: Socket): String =
        try {
            val inet = socket.inetAddress
            if (inet == null) "" else (inet.hostAddress ?: "") + ":" + socket.port
        } catch (_: Exception) {
            ""
        }

    private fun closeQuietly(socket: Socket) {
        try {
            socket.close()
        } catch (_: Exception) {
        }
    }

    private fun reasonOf(status: Int): String = when (status) {
        200 -> "OK"
        204 -> "No Content"
        400 -> "Bad Request"
        401 -> "Unauthorized"
        404 -> "Not Found"
        405 -> "Method Not Allowed"
        413 -> "Payload Too Large"
        431 -> "Request Header Fields Too Large"
        500 -> "Internal Server Error"
        504 -> "Gateway Timeout"
        else -> "Status"
    }

    private class TooLargeException : RuntimeException()

    companion object {
        /** 读请求头 / 写的 socket 超时 */
        private const val SOCKET_TIMEOUT_MS = 15_000

        /** 等 JS 回写响应的上限（多次多插件搜索 / 导入 / 榜单都在这之内完成） */
        private const val RESPONSE_TIMEOUT_MS = 35_000L
        private const val MAX_LINE = 8 * 1024
        private const val MAX_HEADERS = 64 * 1024
        private const val MAX_BODY = 4 * 1024 * 1024
    }
}
