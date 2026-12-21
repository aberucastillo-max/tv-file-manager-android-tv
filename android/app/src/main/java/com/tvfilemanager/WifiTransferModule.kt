package com.tvfilemanager

import android.os.Environment
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import fi.iki.elonen.NanoHTTPD
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.net.Inet4Address
import java.net.NetworkInterface
import java.util.Locale

class WifiTransferModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), LifecycleEventListener {

    private var server: UploadHttpServer? = null

    init {
        reactContext.addLifecycleEventListener(this)
    }

    override fun getName(): String = "WifiTransfer"

    @ReactMethod
    fun addListener(eventName: String) {}

    @ReactMethod
    fun removeListeners(count: Int) {}

    @ReactMethod
    fun startServer(targetDirPath: String?, port: Int, promise: Promise) {
        Thread {
            try {
                stopServerInternal()
                var dir = if (!targetDirPath.isNullOrBlank()) {
                    File(targetDirPath)
                } else {
                    File(
                        Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS),
                        "TV_Recibidos"
                    )
                }
                if (!dir.exists() && !dir.mkdirs()) {
                    // Fallback to app-specific external downloads dir if public Downloads is restricted
                    val fallback = File(
                        reactContext.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
                            ?: reactContext.filesDir,
                        "TV_Recibidos"
                    )
                    if (!fallback.exists()) fallback.mkdirs()
                    dir = fallback
                }

                val candidatePorts = linkedSetOf(
                    if (port > 0) port else 8899,
                    8899,
                    8088,
                    8765,
                    8080,
                    0
                )

                var startedServer: UploadHttpServer? = null
                var lastError: Exception? = null
                val finalDir = dir

                for (p in candidatePorts) {
                    try {
                        val candidate = UploadHttpServer(p, finalDir) { savedFile ->
                            val payload = Arguments.createMap().apply {
                                putString("name", savedFile.name)
                                putString("path", savedFile.absolutePath)
                                putDouble("size", savedFile.length().toDouble())
                                putString("extension", savedFile.extension.lowercase(Locale.ROOT))
                                putDouble("timestamp", System.currentTimeMillis().toDouble())
                            }
                            if (reactContext.hasActiveReactInstance()) {
                                reactContext
                                    .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                                    .emit("onFileReceived", payload)
                            }
                        }
                        candidate.start(NanoHTTPD.SOCKET_READ_TIMEOUT, false)
                        startedServer = candidate
                        break
                    } catch (ex: Exception) {
                        lastError = ex
                    }
                }

                val activeServer = startedServer
                    ?: throw (lastError ?: RuntimeException("No se pudo abrir ningún puerto Wi-Fi"))

                server = activeServer
                val listeningPort = activeServer.listeningPort
                val ip = resolveLocalIpv4()

                val info = Arguments.createMap().apply {
                    putString("ip", ip)
                    putInt("port", listeningPort)
                    putString("url", "http://$ip:$listeningPort")
                    putString("targetDir", finalDir.absolutePath)
                }
                promise.resolve(info)
            } catch (e: Exception) {
                promise.reject("SERVER_START_ERROR", e.message ?: "Error al iniciar servidor Wi-Fi", e)
            }
        }.start()
    }

    @ReactMethod
    fun stopServer(promise: Promise) {
        stopServerInternal()
        promise.resolve(true)
    }

    private fun stopServerInternal() {
        try {
            server?.stop()
        } catch (_: Exception) {
        }
        server = null
    }

    private fun resolveLocalIpv4(): String {
        var fallbackIp: String? = null
        try {
            val interfaces = NetworkInterface.getNetworkInterfaces()
            while (interfaces.hasMoreElements()) {
                val iface = interfaces.nextElement()
                if (iface.isLoopback || !iface.isUp) continue
                val ifaceName = iface.name.lowercase(Locale.ROOT)
                val addrs = iface.inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (addr is Inet4Address && !addr.isLoopbackAddress) {
                        val host = addr.hostAddress ?: continue
                        if (host.startsWith("169.254.")) continue
                        if (ifaceName.startsWith("wlan") || ifaceName.startsWith("eth") ||
                            host.startsWith("192.168.") || host.startsWith("10.")
                        ) {
                            return host
                        }
                        if (fallbackIp == null) fallbackIp = host
                    }
                }
            }
        } catch (_: Exception) {
        }
        return fallbackIp ?: "127.0.0.1"
    }

    override fun onHostResume() {}
    override fun onHostPause() {}
    override fun onHostDestroy() {
        stopServerInternal()
    }

    private class UploadHttpServer(
        port: Int,
        private val targetDir: File,
        private val onFileSaved: (File) -> Unit
    ) : NanoHTTPD(port) {

        override fun serve(session: IHTTPSession): Response {
            val uri = session.uri
            if (session.method == Method.POST && uri == "/upload") {
                return handleUpload(session)
            }
            return newFixedLengthResponse(Response.Status.OK, "text/html; charset=utf-8", UPLOAD_HTML)
        }

        private fun handleUpload(session: IHTTPSession): Response {
            return try {
                val files = HashMap<String, String>()
                session.parseBody(files)
                val params = session.parameters
                val tempPath = files["file"]
                val originalName = params["file"]?.firstOrNull()?.let { File(it).name }
                    ?: "archivo_${System.currentTimeMillis()}"

                if (tempPath == null) {
                    return newFixedLengthResponse(
                        Response.Status.BAD_REQUEST,
                        "application/json",
                        """{"ok":false,"error":"No file uploaded"}"""
                    )
                }

                if (!targetDir.exists()) targetDir.mkdirs()
                val safeName = originalName.replace(Regex("[\\\\/:*?\"<>|]"), "_")
                var dest = File(targetDir, safeName)
                var idx = 1
                while (dest.exists()) {
                    val dot = safeName.lastIndexOf('.')
                    val base = if (dot > 0) safeName.substring(0, dot) else safeName
                    val ext = if (dot > 0) safeName.substring(dot) else ""
                    dest = File(targetDir, "$base ($idx)$ext")
                    idx++
                }

                FileInputStream(File(tempPath)).use { input ->
                    FileOutputStream(dest).use { output ->
                        val buffer = ByteArray(64 * 1024)
                        var read: Int
                        while (input.read(buffer).also { read = it } != -1) {
                            output.write(buffer, 0, read)
                        }
                    }
                }

                onFileSaved(dest)
                newFixedLengthResponse(
                    Response.Status.OK,
                    "application/json",
                    """{"ok":true,"name":"${dest.name.replace("\"", "\\\"")}","size":${dest.length()}}"""
                )
            } catch (e: Exception) {
                newFixedLengthResponse(
                    Response.Status.INTERNAL_ERROR,
                    "application/json",
                    """{"ok":false,"error":"${(e.message ?: "Error").replace("\"", "\\\"")}"}"""
                )
            }
        }
    }

    companion object {
        private const val UPLOAD_HTML = """<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>TV File Manager - Enviar a la TV</title>
<style>
  body { margin:0; font-family:system-ui,-apple-system,sans-serif; background:#11161F; color:#F8FAFC; display:flex; align-items:center; justify-content:center; min-height:100vh; padding:16px; box-sizing:border-box; }
  .card { width:100%; max-width:440px; background:#1E2634; border:1px solid #334155; border-radius:16px; padding:24px; box-shadow:0 12px 32px rgba(0,0,0,.45); }
  h1 { margin:0 0 6px; font-size:22px; color:#FFA800; }
  p { margin:0 0 20px; color:#94A3B8; font-size:14px; }
  .drop { border:2px dashed #FFA800; border-radius:12px; padding:28px 16px; text-align:center; background:#161C27; cursor:pointer; display:block; margin-bottom:16px; }
  input[type=file] { display:none; }
  button { width:100%; padding:14px; border:none; border-radius:10px; background:#FFA800; color:#11161F; font-weight:700; font-size:16px; cursor:pointer; }
  button:disabled { opacity:.5; }
  .bar-bg { width:100%; height:10px; background:#0F172A; border-radius:8px; overflow:hidden; margin-top:16px; display:none; }
  .bar { height:100%; width:0%; background:#22C55E; transition:width .15s; }
  #log { margin-top:14px; font-size:13px; color:#CBD5E1; line-height:1.5; }
</style>
</head>
<body>
<div class="card">
  <h1>TV File Manager</h1>
  <p>Envía APKs, videos, fotos o archivos desde tu teléfono a la TV por Wi-Fi.</p>
  <label class="drop" for="picker">
    <strong id="label">Toca aquí para elegir archivos</strong>
  </label>
  <input id="picker" type="file" multiple />
  <button id="sendBtn" disabled>Enviar a la TV</button>
  <div class="bar-bg" id="barBg"><div class="bar" id="bar"></div></div>
  <div id="log"></div>
</div>
<script>
const picker = document.getElementById('picker');
const label = document.getElementById('label');
const sendBtn = document.getElementById('sendBtn');
const barBg = document.getElementById('barBg');
const bar = document.getElementById('bar');
const log = document.getElementById('log');
picker.addEventListener('change', () => {
  const n = picker.files.length;
  label.textContent = n > 0 ? n + ' archivo(s) seleccionado(s)' : 'Toca aquí para elegir archivos';
  sendBtn.disabled = n === 0;
});
sendBtn.addEventListener('click', async () => {
  const files = Array.from(picker.files);
  if (!files.length) return;
  sendBtn.disabled = true;
  barBg.style.display = 'block';
  log.innerHTML = '';
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    log.innerHTML += '<div>Subiendo ' + f.name + '...</div>';
    await new Promise((resolve) => {
      const fd = new FormData();
      fd.append('file', f, f.name);
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/upload');
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) {
          const pct = Math.round(((i + e.loaded / e.total) / files.length) * 100);
          bar.style.width = pct + '%';
        }
      };
      xhr.onload = () => {
        log.innerHTML += '<div style="color:#4ADE80">✓ ' + f.name + ' enviado</div>';
        resolve();
      };
      xhr.onerror = () => {
        log.innerHTML += '<div style="color:#F87171">✗ Error con ' + f.name + '</div>';
        resolve();
      };
      xhr.send(fd);
    });
  }
  bar.style.width = '100%';
  sendBtn.disabled = false;
});
</script>
</body>
</html>"""
    }
}
