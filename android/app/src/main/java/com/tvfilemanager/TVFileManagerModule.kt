package com.tvfilemanager

import android.Manifest
import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.hardware.usb.UsbManager
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.StatFs
import android.os.storage.StorageManager
import android.provider.DocumentsContract
import android.provider.Settings
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import android.util.Base64
import android.util.LruCache
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import com.facebook.react.bridge.*
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.*
import java.util.Locale
import java.util.concurrent.Executors
import java.util.zip.ZipInputStream
import org.json.JSONObject

class TVFileManagerModule(private val reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), LifecycleEventListener, ActivityEventListener {

    // Separate pools so a long disk scan (videos/APKs) never blocks opening a folder
    // or reading the disk info. Before, everything shared 2 threads and the Explorer
    // had to wait until the Video Library / APK scan of a whole USB drive finished.
    private val listExecutor = Executors.newFixedThreadPool(2)
    private val scanExecutor = Executors.newSingleThreadExecutor()
    private val ioExecutor = Executors.newFixedThreadPool(2)
    // Single background thread for thumbnails so budget TV CPUs never lag D-Pad navigation
    private val thumbExecutor = Executors.newSingleThreadExecutor()

    // Lightweight 4 MB in-memory LRU cache for budget TVs (1-2 GB RAM).
    // Never persisted to disk — cleared on USB eject, video playback, or app destroy.
    private val thumbnailMemoryCache = object : LruCache<String, String>(4 * 1024 * 1024) {
        override fun sizeOf(key: String, value: String): Int = value.length * 2
    }

    private var storageReceiverRegistered = false

    private val storageReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val action = intent?.action ?: return
            if (action == Intent.ACTION_MEDIA_UNMOUNTED ||
                action == Intent.ACTION_MEDIA_EJECT ||
                action == Intent.ACTION_MEDIA_REMOVED ||
                action == UsbManager.ACTION_USB_DEVICE_DETACHED
            ) {
                thumbnailMemoryCache.evictAll()
            }
            val payload = Arguments.createMap().apply {
                putString("action", action)
                putString("path", intent.data?.path ?: "")
                putDouble("timestamp", System.currentTimeMillis().toDouble())
            }
            sendEvent("onStorageChanged", payload)
        }
    }

    init {
        reactContext.addLifecycleEventListener(this)
        reactContext.addActivityEventListener(this)
        registerStorageReceiver()
    }

    override fun getName(): String = "TVFileManager"

    private fun registerStorageReceiver() {
        if (storageReceiverRegistered) return
        try {
            val mediaFilter = IntentFilter().apply {
                addAction(Intent.ACTION_MEDIA_MOUNTED)
                addAction(Intent.ACTION_MEDIA_UNMOUNTED)
                addAction(Intent.ACTION_MEDIA_EJECT)
                addAction(Intent.ACTION_MEDIA_REMOVED)
                addDataScheme("file")
            }
            val usbFilter = IntentFilter().apply {
                addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED)
                addAction(UsbManager.ACTION_USB_DEVICE_DETACHED)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                reactContext.registerReceiver(storageReceiver, mediaFilter, Context.RECEIVER_EXPORTED)
                reactContext.registerReceiver(storageReceiver, usbFilter, Context.RECEIVER_EXPORTED)
            } else {
                reactContext.registerReceiver(storageReceiver, mediaFilter)
                reactContext.registerReceiver(storageReceiver, usbFilter)
            }
            storageReceiverRegistered = true
        } catch (_: Exception) {
        }
    }

    private fun sendEvent(eventName: String, params: WritableMap) {
        if (reactContext.hasActiveReactInstance()) {
            reactContext
                .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                .emit(eventName, params)
        }
    }

    @ReactMethod
    fun addListener(eventName: String) {
        // Required for NativeEventEmitter
    }

    @ReactMethod
    fun removeListeners(count: Int) {
        // Required for NativeEventEmitter
    }

    @ReactMethod
    fun hasStoragePermission(promise: Promise) {
        val hasAllFiles = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            Environment.isExternalStorageManager()
        } else {
            ContextCompat.checkSelfPermission(
                reactContext,
                Manifest.permission.READ_EXTERNAL_STORAGE
            ) == PackageManager.PERMISSION_GRANTED
        }
        promise.resolve(hasAllFiles)
    }

    /**
     * Exactly which kind of storage access Android gave the app, so the UI can explain
     * why a folder looks empty. On Android 11+ without "All files access" (or legacy
     * mode), Android shows folders but hides every non-media file inside them, and
     * hidden folders (.name) look completely empty.
     */
    @ReactMethod
    fun getStorageAccessInfo(promise: Promise) {
        try {
            val sdk = Build.VERSION.SDK_INT
            val allFiles = sdk >= Build.VERSION_CODES.R && Environment.isExternalStorageManager()
            val readGranted = ContextCompat.checkSelfPermission(
                reactContext, Manifest.permission.READ_EXTERNAL_STORAGE
            ) == PackageManager.PERMISSION_GRANTED
            val legacy = if (sdk >= Build.VERSION_CODES.Q) {
                try { Environment.isExternalStorageLegacy() } catch (_: Exception) { false }
            } else true
            val pm = reactContext.packageManager
            val screenAvailable = sdk >= Build.VERSION_CODES.R && (
                Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION)
                    .setData(Uri.parse("package:${reactContext.packageName}"))
                    .resolveActivity(pm) != null ||
                    Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION).resolveActivity(pm) != null
                )
            // Legacy mode + read permission also bypasses the Android 11+ filtering
            val fullAccess = allFiles || (legacy && readGranted)
            promise.resolve(Arguments.createMap().apply {
                putInt("sdkInt", sdk)
                putString("androidVersion", Build.VERSION.RELEASE ?: "")
                putString("packageName", reactContext.packageName)
                putBoolean("allFilesAccess", allFiles)
                putBoolean("readGranted", readGranted)
                putBoolean("legacyMode", legacy)
                putBoolean("allFilesScreenAvailable", screenAvailable)
                putBoolean("fullAccess", fullAccess)
            })
        } catch (e: Exception) {
            promise.reject("ACCESS_INFO_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun requestRuntimeMediaPermissions(promise: Promise) {
        try {
            val activity = currentActivity
            if (activity != null) {
                val perms = mutableListOf(
                    Manifest.permission.READ_EXTERNAL_STORAGE,
                    Manifest.permission.WRITE_EXTERNAL_STORAGE
                )
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    perms.add(Manifest.permission.READ_MEDIA_VIDEO)
                    perms.add(Manifest.permission.READ_MEDIA_IMAGES)
                    perms.add(Manifest.permission.READ_MEDIA_AUDIO)
                }
                val missing = perms.filter {
                    ContextCompat.checkSelfPermission(reactContext, it) != PackageManager.PERMISSION_GRANTED
                }
                if (missing.isNotEmpty()) {
                    ActivityCompat.requestPermissions(activity, missing.toTypedArray(), 1001)
                }
            }
            promise.resolve(true)
        } catch (_: Exception) {
            promise.resolve(false)
        }
    }

    @ReactMethod
    fun openAppPermissionSettings(promise: Promise) {
        try {
            val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                data = Uri.parse("package:${reactContext.packageName}")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            reactContext.startActivity(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("SETTINGS_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun requestStoragePermission(promise: Promise) {
        try {
            // Always request standard runtime read/write permissions first
            val activity = currentActivity
            if (activity != null) {
                val perms = mutableListOf(
                    Manifest.permission.READ_EXTERNAL_STORAGE,
                    Manifest.permission.WRITE_EXTERNAL_STORAGE
                )
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                    perms.add(Manifest.permission.READ_MEDIA_VIDEO)
                    perms.add(Manifest.permission.READ_MEDIA_IMAGES)
                    perms.add(Manifest.permission.READ_MEDIA_AUDIO)
                }
                ActivityCompat.requestPermissions(activity, perms.toTypedArray(), 1001)
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                if (Environment.isExternalStorageManager()) {
                    promise.resolve(true)
                    return
                }
                try {
                    val intent = Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION).apply {
                        data = Uri.parse("package:${reactContext.packageName}")
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    reactContext.startActivity(intent)
                } catch (_: Exception) {
                    try {
                        val fallback = Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION).apply {
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        reactContext.startActivity(fallback)
                    } catch (_: Exception) {
                        val appDetails = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                            data = Uri.parse("package:${reactContext.packageName}")
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        reactContext.startActivity(appDetails)
                    }
                }
                promise.resolve(false)
            } else {
                promise.resolve(true)
            }
        } catch (e: Exception) {
            promise.reject("PERM_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun getStorageVolumes(promise: Promise) {
        listExecutor.execute {
            try {
                val result = Arguments.createArray()
                val seenPaths = HashSet<String>()

                val sm = reactContext.getSystemService(Context.STORAGE_SERVICE) as StorageManager
                for (vol in sm.storageVolumes) {
                    val dir: File? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        vol.directory
                    } else {
                        try {
                            val method = vol.javaClass.getMethod("getPathFile")
                            method.invoke(vol) as? File
                        } catch (_: Exception) {
                            if (vol.isPrimary) Environment.getExternalStorageDirectory() else null
                        }
                    }

                    if (dir != null && dir.exists() && dir.canRead()) {
                        val path = dir.absolutePath
                        if (seenPaths.add(path)) {
                            val label = vol.getDescription(reactContext)
                                ?: if (vol.isPrimary) "Almacenamiento interno" else dir.name
                            result.pushMap(buildVolumeMap(path, label, vol.isRemovable, vol.isPrimary))
                        }
                    }
                }

                // Fallback scan for Android TV USB mounts under /storage and /mnt/media_rw
                // (/mnt/media_rw is root-only, so it is not probed.)
                val mountParents = listOf(File("/storage"), File("/mnt/usb_storage"))
                for (parent in mountParents) {
                    val children = parent.listFiles() ?: continue
                    for (child in children) {
                        val name = child.name
                        if (name == "emulated" || name == "self" || name == "enc_emulated") continue
                        val path = child.absolutePath
                        if (path in seenPaths) continue
                        if (!child.isDirectory || !child.canRead()) continue
                        if (seenPaths.add(path)) {
                            result.pushMap(buildVolumeMap(path, "Disco USB ($name)", true, false))
                        }
                    }
                }

                // Ensure internal storage is always present
                val internal = Environment.getExternalStorageDirectory()
                if (internal.exists() && seenPaths.add(internal.absolutePath)) {
                    result.pushMap(
                        buildVolumeMap(internal.absolutePath, "Almacenamiento interno", false, true)
                    )
                }

                promise.resolve(result)
            } catch (e: Exception) {
                promise.reject("STORAGE_ERROR", e.message, e)
            }
        }
    }

    private fun buildVolumeMap(
        path: String,
        label: String,
        isRemovable: Boolean,
        isPrimary: Boolean
    ): WritableMap {
        var totalBytes = 0L
        var freeBytes = 0L
        try {
            val stat = StatFs(path)
            totalBytes = stat.totalBytes
            freeBytes = stat.availableBytes
        } catch (_: Exception) {
        }
        return Arguments.createMap().apply {
            putString("id", path)
            putString("label", label)
            putString("path", path)
            putBoolean("isRemovable", isRemovable)
            putBoolean("isPrimary", isPrimary)
            putDouble("totalBytes", totalBytes.toDouble())
            putDouble("freeBytes", freeBytes.toDouble())
            putDouble("usedBytes", (totalBytes - freeBytes).coerceAtLeast(0L).toDouble())
        }
    }

    // ---------------------------------------------------------------------------------
    // USB access through Android's folder picker (Storage Access Framework).
    // On Android 11+ without "All files access", Android filters what an app sees on a
    // drive: hidden folders look empty. If the user grants the drive once in the system
    // picker, the system provider lists it for us with nothing hidden.
    // ---------------------------------------------------------------------------------

    private val safPrefs by lazy {
        reactContext.getSharedPreferences("usb_tree_access", Context.MODE_PRIVATE)
    }
    private var pendingAccessPromise: Promise? = null
    private var pendingAccessVolumePath: String? = null

    /** Filesystem path -> tree URI the user granted. */
    private fun loadGrants(): Map<String, Uri> {
        val raw = safPrefs.getString("grants", null) ?: return emptyMap()
        val stillPersisted = reactContext.contentResolver.persistedUriPermissions
            .filter { it.isReadPermission }.map { it.uri.toString() }.toSet()
        return try {
            val json = JSONObject(raw)
            val out = HashMap<String, Uri>()
            for (key in json.keys()) {
                val uri = json.getString(key)
                if (uri in stillPersisted) out[key] = Uri.parse(uri)
            }
            out
        } catch (_: Exception) {
            emptyMap()
        }
    }

    private fun saveGrant(fsPath: String, treeUri: Uri) {
        val json = try {
            JSONObject(safPrefs.getString("grants", null) ?: "{}")
        } catch (_: Exception) {
            JSONObject()
        }
        json.put(fsPath.trimEnd('/'), treeUri.toString())
        safPrefs.edit().putString("grants", json.toString()).apply()
    }

    /** The granted tree that contains [path] (longest match), or null. */
    private fun findGrant(path: String): Pair<String, Uri>? {
        val clean = path.trimEnd('/')
        return loadGrants().entries
            .filter { clean == it.key || clean.startsWith(it.key + "/") }
            .maxByOrNull { it.key.length }
            ?.let { it.key to it.value }
    }

    private fun hasFullFileAccess(): Boolean {
        val sdk = Build.VERSION.SDK_INT
        if (sdk >= Build.VERSION_CODES.R && Environment.isExternalStorageManager()) return true
        val readGranted = ContextCompat.checkSelfPermission(
            reactContext, Manifest.permission.READ_EXTERNAL_STORAGE
        ) == PackageManager.PERMISSION_GRANTED
        if (sdk < Build.VERSION_CODES.Q) return readGranted
        val legacy = try { Environment.isExternalStorageLegacy() } catch (_: Exception) { false }
        return legacy && readGranted
    }

    private fun findVolumeForPath(path: String): Pair<android.os.storage.StorageVolume, String>? {
        val sm = reactContext.getSystemService(Context.STORAGE_SERVICE) as StorageManager
        for (vol in sm.storageVolumes) {
            val dir: File? = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) vol.directory else {
                try { vol.javaClass.getMethod("getPathFile").invoke(vol) as? File } catch (_: Exception) { null }
            }
            val root = dir?.absolutePath ?: vol.uuid?.let { "/storage/$it" } ?: continue
            if (path == root || path.startsWith("$root/")) return vol to root
        }
        return null
    }

    private fun buildTreeAccessIntent(vol: android.os.storage.StorageVolume): Intent? {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            vol.createOpenDocumentTreeIntent()
        } else {
            @Suppress("DEPRECATION")
            vol.createAccessIntent(null)
        }
    }

    /** What the Explorer needs to offer the "Dar acceso a este disco" button. */
    @ReactMethod
    fun getVolumeAccessState(path: String, promise: Promise) {
        listExecutor.execute {
            try {
                val found = findVolumeForPath(path)
                val vol = found?.first
                val pickerAvailable = vol != null && !vol.isPrimary &&
                    buildTreeAccessIntent(vol)?.resolveActivity(reactContext.packageManager) != null
                promise.resolve(Arguments.createMap().apply {
                    putBoolean("fullAccess", hasFullFileAccess())
                    putBoolean("granted", findGrant(path) != null)
                    putBoolean("isRemovable", vol != null && !vol.isPrimary)
                    putBoolean("pickerAvailable", pickerAvailable)
                    putString("volumePath", found?.second ?: "")
                })
            } catch (e: Exception) {
                promise.reject("ACCESS_STATE_ERROR", e.message, e)
            }
        }
    }

    /** Opens Android's picker so the user grants this whole drive once (persists across reboots). */
    @ReactMethod
    fun requestVolumeAccess(path: String, promise: Promise) {
        val activity = currentActivity
        if (activity == null) {
            promise.reject("NO_ACTIVITY", "La app no está en primer plano")
            return
        }
        val found = findVolumeForPath(path)
        if (found == null || found.first.isPrimary) {
            promise.reject("NOT_REMOVABLE", "Esta ruta no está en un disco USB")
            return
        }
        val intent = buildTreeAccessIntent(found.first)
        if (intent == null || intent.resolveActivity(reactContext.packageManager) == null) {
            promise.reject("NO_PICKER", "Esta TV no tiene el selector de carpetas de Android")
            return
        }
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION or
                Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
        )
        pendingAccessPromise?.resolve(false)
        pendingAccessPromise = promise
        pendingAccessVolumePath = found.second
        try {
            activity.startActivityForResult(intent, REQUEST_TREE_ACCESS)
        } catch (e: Exception) {
            pendingAccessPromise = null
            promise.reject("NO_PICKER", e.message, e)
        }
    }

    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode != REQUEST_TREE_ACCESS) return
        val promise = pendingAccessPromise ?: return
        val volumePath = pendingAccessVolumePath ?: ""
        pendingAccessPromise = null
        pendingAccessVolumePath = null
        val treeUri = data?.data
        if (resultCode != Activity.RESULT_OK || treeUri == null) {
            promise.resolve(false)
            return
        }
        try {
            try {
                reactContext.contentResolver.takePersistableUriPermission(
                    treeUri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
                )
            } catch (_: SecurityException) {
                reactContext.contentResolver.takePersistableUriPermission(
                    treeUri, Intent.FLAG_GRANT_READ_URI_PERMISSION
                )
            }
            // Tree document id looks like "1234-ABCD:" (whole drive) or "1234-ABCD:Some/Folder"
            val docId = DocumentsContract.getTreeDocumentId(treeUri)
            val rootId = docId.substringBefore(':')
            val rel = docId.substringAfter(':', "").trim('/')
            val base = if (volumePath.endsWith("/$rootId")) volumePath else "/storage/$rootId"
            val fsPath = if (rel.isEmpty()) base else "$base/$rel"
            saveGrant(fsPath, treeUri)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("GRANT_ERROR", e.message, e)
        }
    }

    override fun onNewIntent(intent: Intent) {}

    /** Lists [dirPath] through a granted tree; null if not possible. */
    private fun listViaTree(dirPath: String, showHidden: Boolean): WritableArray? {
        val (fsRoot, treeUri) = findGrant(dirPath) ?: return null
        val baseDocId = DocumentsContract.getTreeDocumentId(treeUri)
        val rel = dirPath.trimEnd('/').removePrefix(fsRoot).trim('/')
        val docId = when {
            rel.isEmpty() -> baseDocId
            baseDocId.endsWith(":") -> baseDocId + rel
            else -> "$baseDocId/$rel"
        }
        val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, docId)
        val projection = arrayOf(
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_SIZE,
            DocumentsContract.Document.COLUMN_LAST_MODIFIED
        )
        val cursor = try {
            reactContext.contentResolver.query(childrenUri, projection, null, null, null)
        } catch (_: Exception) {
            null
        } ?: return null
        val arr = Arguments.createArray()
        val base = dirPath.trimEnd('/')
        cursor.use { c ->
            while (c.moveToNext()) {
                val childId = c.getString(0) ?: continue
                val name = c.getString(1) ?: childId.substringAfterLast('/')
                if (!showHidden && name.startsWith(".")) continue
                val isDir = c.getString(2) == DocumentsContract.Document.MIME_TYPE_DIR
                val size = if (c.isNull(3)) 0L else c.getLong(3)
                val modified = if (c.isNull(4)) 0L else c.getLong(4)
                val map = buildFileMap(File("$base/$name"), isDir, size, modified)
                if (!isDir) {
                    map.putString(
                        "uri",
                        DocumentsContract.buildDocumentUriUsingTree(treeUri, childId).toString()
                    )
                }
                arr.pushMap(map)
            }
        }
        return arr
    }

    @ReactMethod
    fun listDirectory(dirPath: String, showHidden: Boolean, promise: Promise) {
        listExecutor.execute {
            try {
                // Drive granted through Android's picker and no full file access:
                // the picker grant sees everything (hidden files included)
                if (!hasFullFileAccess()) {
                    val viaTree = listViaTree(dirPath, showHidden)
                    if (viaTree != null) {
                        promise.resolve(viaTree)
                        return@execute
                    }
                }
                val dir = File(dirPath)
                // dir.list() only reads names (one readdir). Metadata is then read with a
                // single stat() per entry instead of 4-5 separate java.io.File calls,
                // which is what made big folders slow on FUSE storage (Android 11+).
                val names: Array<String>? = dir.list()
                if (names == null) {
                    val st = statOrNull(dir)
                    when {
                        st == null -> promise.reject("NOT_FOUND", "La carpeta no existe: $dirPath")
                        !OsConstants.S_ISDIR(st.mode) -> promise.reject("NOT_FOUND", "No es una carpeta: $dirPath")
                        isRestrictedAppDataPath(dirPath) -> promise.reject(
                            "ANDROID_DATA_RESTRICTED",
                            "Android ${Build.VERSION.RELEASE} bloquea Android/data y Android/obb para todas las apps de archivos."
                        )
                        else -> promise.reject(
                            "PERMISSION_DENIED",
                            "Sin permiso para leer '$dirPath'. Activa 'Acceso a todos los archivos'."
                        )
                    }
                    return@execute
                }

                val arr = Arguments.createArray()
                for (name in names) {
                    if (!showHidden && name.startsWith(".")) continue
                    arr.pushMap(fileToMap(File(dir, name)))
                }
                promise.resolve(arr)
            } catch (e: Exception) {
                promise.reject("LIST_ERROR", e.message, e)
            }
        }
    }

    private fun isRestrictedAppDataPath(path: String): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return false
        val p = path.trimEnd('/')
        return p.endsWith("/Android/data") || p.endsWith("/Android/obb") ||
            p.contains("/Android/data/") || p.contains("/Android/obb/")
    }

    @ReactMethod
    fun scanVideosInPath(rootPath: String, includeHidden: Boolean, promise: Promise) {
        scanExecutor.execute {
            try {
                val root = File(rootPath)
                if (!root.exists()) {
                    promise.resolve(Arguments.createArray())
                    return@execute
                }
                val videos = ArrayList<FoundFile>()
                collectMatchingFiles(root, VIDEO_EXTENSIONS, videos, maxDepth = 10, includeHidden = includeHidden)
                videos.sortWith(compareBy({ it.file.parent?.lowercase(Locale.ROOT) ?: "" }, { it.file.name.lowercase(Locale.ROOT) }))

                val arr = Arguments.createArray()
                for (v in videos) {
                    val map = buildFileMap(v.file, false, v.size, v.lastModified)
                    map.putString("folderName", v.file.parentFile?.name ?: "")
                    map.putString("folderPath", v.file.parent ?: "")
                    arr.pushMap(map)
                }
                promise.resolve(arr)
            } catch (e: Exception) {
                promise.reject("SCAN_VIDEO_ERROR", e.message, e)
            }
        }
    }

    /** Finds every image / audio / document / archive file of a volume (Categories panel). */
    @ReactMethod
    fun scanCategoryInPath(rootPath: String, category: String, includeHidden: Boolean, promise: Promise) {
        scanExecutor.execute {
            try {
                val extensions = when (category) {
                    "image" -> IMAGE_EXTENSIONS
                    "audio" -> AUDIO_EXTENSIONS
                    "document" -> DOCUMENT_EXTENSIONS
                    "archive" -> ARCHIVE_EXTENSIONS
                    "video" -> VIDEO_EXTENSIONS
                    "apk" -> setOf("apk")
                    else -> {
                        promise.reject("BAD_CATEGORY", "Categoría desconocida: $category")
                        return@execute
                    }
                }
                val root = File(rootPath)
                if (!root.exists()) {
                    promise.resolve(Arguments.createArray())
                    return@execute
                }
                val found = ArrayList<FoundFile>()
                collectMatchingFiles(root, extensions, found, maxDepth = 10, includeHidden = includeHidden)
                found.sortByDescending { it.lastModified }

                val arr = Arguments.createArray()
                for (f in found.take(MAX_CATEGORY_RESULTS)) {
                    val map = buildFileMap(f.file, false, f.size, f.lastModified)
                    map.putString("folderName", f.file.parentFile?.name ?: "")
                    map.putString("folderPath", f.file.parent ?: "")
                    arr.pushMap(map)
                }
                promise.resolve(arr)
            } catch (e: Exception) {
                promise.reject("SCAN_CATEGORY_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun scanApksInPath(rootPath: String, promise: Promise) {
        scanExecutor.execute {
            try {
                val root = File(rootPath)
                if (!root.exists()) {
                    promise.resolve(Arguments.createArray())
                    return@execute
                }
                val found = ArrayList<FoundFile>()
                collectMatchingFiles(root, setOf("apk"), found, maxDepth = 6, includeHidden = true)
                found.sortByDescending { it.lastModified }

                val pm = reactContext.packageManager
                val arr = Arguments.createArray()
                for (entry in found) {
                    val apk = entry.file
                    val map = buildFileMap(apk, false, entry.size, entry.lastModified)
                    try {
                        @Suppress("DEPRECATION")
                        val info = pm.getPackageArchiveInfo(apk.absolutePath, 0)
                        if (info != null) {
                            map.putString("packageName", info.packageName ?: "")
                            map.putString("versionName", info.versionName ?: "")
                        }
                    } catch (_: Exception) {
                    }
                    arr.pushMap(map)
                }
                promise.resolve(arr)
            } catch (e: Exception) {
                promise.reject("SCAN_APK_ERROR", e.message, e)
            }
        }
    }

    private class FoundFile(val file: File, val size: Long, val lastModified: Long)

    /**
     * Walks [dir] looking for files whose extension is in [extensions].
     * Uses one stat() per entry at most, and none at all for entries whose name
     * clearly marks them as an ordinary file (subtitles, images, music, ...),
     * which avoids thousands of slow FUSE round-trips on large USB drives.
     */
    private fun collectMatchingFiles(
        dir: File,
        extensions: Set<String>,
        out: MutableList<FoundFile>,
        maxDepth: Int,
        depth: Int = 0,
        includeHidden: Boolean = true
    ) {
        if (depth > maxDepth) return
        val names = dir.list() ?: return
        for (name in names) {
            if (!includeHidden && name.startsWith(".")) continue
            // Android/data & Android/obb of the internal storage are unreadable on 11+ anyway
            if (depth == 0 && name == "Android" && dir.absolutePath.startsWith("/storage/emulated")) continue
            val ext = extensionOf(name)
            if (ext.isNotEmpty() && ext !in extensions && ext in KNOWN_FILE_EXTENSIONS) continue

            val child = File(dir, name)
            val st = statOrNull(child) ?: continue
            if (OsConstants.S_ISDIR(st.mode)) {
                collectMatchingFiles(child, extensions, out, maxDepth, depth + 1, includeHidden)
            } else if (ext in extensions) {
                out.add(FoundFile(child, st.size, st.mtimeMs))
            }
        }
    }

    private class LiteStat(val mode: Int, val size: Long, val mtimeMs: Long)

    /** One syscall for type + size + date (follows symlinks; falls back to lstat for broken links). */
    private fun statOrNull(file: File): LiteStat? {
        return try {
            val st = Os.stat(file.path)
            LiteStat(st.st_mode, st.st_size, st.st_mtime * 1000L)
        } catch (_: ErrnoException) {
            try {
                val st = Os.lstat(file.path)
                LiteStat(st.st_mode, st.st_size, st.st_mtime * 1000L)
            } catch (_: ErrnoException) {
                null
            }
        } catch (_: Exception) {
            null
        }
    }

    private fun extensionOf(name: String): String {
        val dot = name.lastIndexOf('.')
        return if (dot > 0 && dot < name.length - 1) name.substring(dot + 1).lowercase(Locale.ROOT) else ""
    }

    /**
     * Generates a lightweight thumbnail purely in RAM (base64 data URI).
     * Never saves any thumbnail or video data to disk.
     */
    @ReactMethod
    fun getMediaThumbnail(
        filePath: String,
        isVideo: Boolean,
        maxWidth: Int,
        maxHeight: Int,
        promise: Promise
    ) {
        val cacheKey = "$filePath|${maxWidth}x$maxHeight"
        thumbnailMemoryCache.get(cacheKey)?.let { cached ->
            promise.resolve(cached)
            return
        }

        thumbExecutor.execute {
            var bitmap: Bitmap? = null
            try {
                val isContent = filePath.startsWith("content://")
                if (!isContent) {
                    val file = File(filePath)
                    if (!file.exists() || !file.canRead()) {
                        promise.resolve(null)
                        return@execute
                    }
                }

                val targetW = maxWidth.coerceIn(96, 200)
                val targetH = maxHeight.coerceIn(64, 120)

                bitmap = if (isVideo) {
                    extractVideoFrameInMemory(filePath, targetW, targetH)
                } else {
                    decodeSampledImageInMemory(filePath, targetW, targetH)
                }

                if (bitmap == null) {
                    promise.resolve(null)
                    return@execute
                }

                val baos = ByteArrayOutputStream()
                bitmap.compress(Bitmap.CompressFormat.JPEG, 55, baos)
                val base64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)
                val dataUri = "data:image/jpeg;base64,$base64"
                thumbnailMemoryCache.put(cacheKey, dataUri)
                promise.resolve(dataUri)
            } catch (_: Exception) {
                promise.resolve(null)
            } finally {
                bitmap?.recycle()
            }
        }
    }

    private fun extractVideoFrameInMemory(filePath: String, maxWidth: Int, maxHeight: Int): Bitmap? {
        val retriever = MediaMetadataRetriever()
        return try {
            if (filePath.startsWith("content://")) {
                retriever.setDataSource(reactContext, Uri.parse(filePath))
            } else {
                retriever.setDataSource(filePath)
            }
            val durationMs = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)
                ?.toLongOrNull() ?: 0L
            // Seek to ~10% of duration (or 2 seconds) for a meaningful preview frame
            val timeUs = when {
                durationMs > 20_000L -> (durationMs * 100L).coerceAtMost(15_000_000L)
                durationMs > 2_000L -> 1_500_000L
                else -> 0L
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                retriever.getScaledFrameAtTime(
                    timeUs,
                    MediaMetadataRetriever.OPTION_CLOSEST_SYNC,
                    maxWidth,
                    maxHeight
                )
            } else {
                val raw = retriever.getFrameAtTime(timeUs, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
                raw?.let { scaleBitmapKeepingAspect(it, maxWidth, maxHeight) }
            }
        } catch (_: Exception) {
            null
        } finally {
            try {
                retriever.release()
            } catch (_: Exception) {
            }
        }
    }

    private fun decodeImage(filePath: String, opts: BitmapFactory.Options): Bitmap? {
        if (!filePath.startsWith("content://")) return BitmapFactory.decodeFile(filePath, opts)
        return reactContext.contentResolver.openInputStream(Uri.parse(filePath))?.use {
            BitmapFactory.decodeStream(it, null, opts)
        }
    }

    private fun decodeSampledImageInMemory(filePath: String, reqWidth: Int, reqHeight: Int): Bitmap? {
        val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        decodeImage(filePath, opts)
        if (opts.outWidth <= 0 || opts.outHeight <= 0) return null

        var inSampleSize = 1
        val halfH = opts.outHeight / 2
        val halfW = opts.outWidth / 2
        while (halfH / inSampleSize >= reqHeight && halfW / inSampleSize >= reqWidth) {
            inSampleSize *= 2
        }

        val decodeOpts = BitmapFactory.Options().apply {
            this.inSampleSize = inSampleSize
            inPreferredConfig = Bitmap.Config.RGB_565
        }
        val decoded = decodeImage(filePath, decodeOpts) ?: return null
        return scaleBitmapKeepingAspect(decoded, reqWidth, reqHeight)
    }

    private fun scaleBitmapKeepingAspect(src: Bitmap, maxW: Int, maxH: Int): Bitmap {
        if (src.width <= maxW && src.height <= maxH) return src
        val ratio = minOf(maxW.toFloat() / src.width, maxH.toFloat() / src.height)
        val w = (src.width * ratio).toInt().coerceAtLeast(1)
        val h = (src.height * ratio).toInt().coerceAtLeast(1)
        val scaled = Bitmap.createScaledBitmap(src, w, h, true)
        if (scaled != src) src.recycle()
        return scaled
    }

    @ReactMethod
    fun clearMemoryCache(promise: Promise) {
        thumbnailMemoryCache.evictAll()
        promise.resolve(true)
    }

    @ReactMethod
    fun copyFile(sourcePath: String, destDirPath: String, promise: Promise) {
        ioExecutor.execute {
            try {
                val src = File(sourcePath)
                val destDir = File(destDirPath)
                if (!src.exists()) {
                    promise.reject("SRC_MISSING", "Source not found: $sourcePath")
                    return@execute
                }
                if (!destDir.exists()) destDir.mkdirs()
                val target = resolveUniqueTarget(destDir, src.name)
                copyRecursive(src, target)
                promise.resolve(target.absolutePath)
            } catch (e: Exception) {
                promise.reject("COPY_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun moveFile(sourcePath: String, destDirPath: String, promise: Promise) {
        ioExecutor.execute {
            try {
                val src = File(sourcePath)
                val destDir = File(destDirPath)
                if (!src.exists()) {
                    promise.reject("SRC_MISSING", "Source not found: $sourcePath")
                    return@execute
                }
                if (!destDir.exists()) destDir.mkdirs()
                val target = resolveUniqueTarget(destDir, src.name)
                if (src.renameTo(target)) {
                    promise.resolve(target.absolutePath)
                } else {
                    // Cross-volume move (e.g. Internal <-> USB)
                    copyRecursive(src, target)
                    src.deleteRecursively()
                    promise.resolve(target.absolutePath)
                }
            } catch (e: Exception) {
                promise.reject("MOVE_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun deleteFile(targetPath: String, promise: Promise) {
        ioExecutor.execute {
            try {
                val target = File(targetPath)
                if (!target.exists()) {
                    promise.resolve(true)
                    return@execute
                }
                val deleted = target.deleteRecursively()
                promise.resolve(deleted)
            } catch (e: Exception) {
                promise.reject("DELETE_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun renameFile(targetPath: String, newName: String, promise: Promise) {
        ioExecutor.execute {
            try {
                val src = File(targetPath)
                val parent = src.parentFile
                if (!src.exists() || parent == null) {
                    promise.reject("NOT_FOUND", "File not found: $targetPath")
                    return@execute
                }
                val dst = File(parent, newName.trim())
                if (dst.exists()) {
                    promise.reject("EXISTS", "Target name already exists")
                    return@execute
                }
                if (src.renameTo(dst)) {
                    promise.resolve(dst.absolutePath)
                } else {
                    promise.reject("RENAME_ERROR", "Could not rename file")
                }
            } catch (e: Exception) {
                promise.reject("RENAME_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun createFolder(parentPath: String, folderName: String, promise: Promise) {
        ioExecutor.execute {
            try {
                val folder = File(parentPath, folderName.trim())
                if (folder.exists()) {
                    promise.reject("EXISTS", "Folder already exists")
                    return@execute
                }
                if (folder.mkdirs()) {
                    promise.resolve(folder.absolutePath)
                } else {
                    promise.reject("MKDIR_ERROR", "Failed to create folder")
                }
            } catch (e: Exception) {
                promise.reject("MKDIR_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun extractZip(zipPath: String, destDirPath: String, promise: Promise) {
        ioExecutor.execute {
            try {
                val zipFile = File(zipPath)
                val destDir = File(destDirPath, zipFile.nameWithoutExtension)
                if (!destDir.exists()) destDir.mkdirs()
                val destCanonical = destDir.canonicalPath

                ZipInputStream(BufferedInputStream(FileInputStream(zipFile))).use { zis ->
                    val buffer = ByteArray(8192)
                    var entry = zis.nextEntry
                    while (entry != null) {
                        val outFile = File(destDir, entry.name)
                        // Prevent Zip Slip
                        if (!outFile.canonicalPath.startsWith(destCanonical + File.separator)) {
                            throw SecurityException("Invalid ZIP entry: ${entry.name}")
                        }
                        if (entry.isDirectory) {
                            outFile.mkdirs()
                        } else {
                            outFile.parentFile?.mkdirs()
                            FileOutputStream(outFile).use { fos ->
                                var count: Int
                                while (zis.read(buffer).also { count = it } != -1) {
                                    fos.write(buffer, 0, count)
                                }
                            }
                        }
                        zis.closeEntry()
                        entry = zis.nextEntry
                    }
                }
                promise.resolve(destDir.absolutePath)
            } catch (e: Exception) {
                promise.reject("ZIP_ERROR", e.message, e)
            }
        }
    }

    @ReactMethod
    fun installApk(apkPath: String, promise: Promise) {
        try {
            val file = File(apkPath)
            if (!file.exists()) {
                promise.reject("APK_NOT_FOUND", "APK file not found: $apkPath")
                return
            }

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                !reactContext.packageManager.canRequestPackageInstalls()
            ) {
                val settingsIntent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES).apply {
                    data = Uri.parse("package:${reactContext.packageName}")
                    addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                reactContext.startActivity(settingsIntent)
                promise.resolve("PERMISSION_REQUIRED")
                return
            }

            val apkUri = FileProvider.getUriForFile(
                reactContext,
                "${reactContext.packageName}.fileprovider",
                file
            )
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(apkUri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            reactContext.startActivity(intent)
            promise.resolve("INSTALLING")
        } catch (e: Exception) {
            promise.reject("APK_INSTALL_ERROR", e.message, e)
        }
    }

    @ReactMethod
    fun openWithExternalPlayer(filePath: String, promise: Promise) {
        try {
            val uri = if (filePath.startsWith("content://")) {
                Uri.parse(filePath)
            } else {
                val file = File(filePath)
                if (!file.exists()) {
                    promise.reject("FILE_NOT_FOUND", "Video file not found: $filePath")
                    return
                }
                FileProvider.getUriForFile(
                    reactContext,
                    "${reactContext.packageName}.fileprovider",
                    file
                )
            }
            val intent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "video/*")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            reactContext.startActivity(intent)
            promise.resolve(true)
        } catch (e: Exception) {
            promise.reject("EXTERNAL_PLAYER_ERROR", e.message, e)
        }
    }

    private fun copyRecursive(src: File, dst: File) {
        if (src.isDirectory) {
            if (!dst.exists()) dst.mkdirs()
            src.listFiles()?.forEach { child ->
                copyRecursive(child, File(dst, child.name))
            }
        } else {
            FileInputStream(src).use { input ->
                FileOutputStream(dst).use { output ->
                    val buf = ByteArray(64 * 1024)
                    var len: Int
                    while (input.read(buf).also { len = it } > 0) {
                        output.write(buf, 0, len)
                    }
                }
            }
        }
    }

    private fun resolveUniqueTarget(destDir: File, originalName: String): File {
        var candidate = File(destDir, originalName)
        if (!candidate.exists()) return candidate
        val dot = originalName.lastIndexOf('.')
        val base = if (dot > 0) originalName.substring(0, dot) else originalName
        val ext = if (dot > 0) originalName.substring(dot) else ""
        var index = 1
        while (candidate.exists()) {
            candidate = File(destDir, "$base ($index)$ext")
            index++
        }
        return candidate
    }

    private fun fileToMap(file: File): WritableMap {
        val st = statOrNull(file)
        if (st == null) {
            // Entry visible in the listing but not stat-able (rare FUSE restriction): still show it
            return buildFileMap(file, file.isDirectory, file.length(), file.lastModified())
        }
        val isDir = OsConstants.S_ISDIR(st.mode)
        return buildFileMap(file, isDir, if (isDir) 0L else st.size, st.mtimeMs)
    }

    private fun buildFileMap(file: File, isDir: Boolean, size: Long, lastModified: Long): WritableMap {
        val name = file.name
        val ext = if (isDir) "" else extensionOf(name)
        val category = when {
            isDir -> "folder"
            ext in VIDEO_EXTENSIONS -> "video"
            ext in IMAGE_EXTENSIONS -> "image"
            ext in AUDIO_EXTENSIONS -> "audio"
            ext == "apk" -> "apk"
            ext in ARCHIVE_EXTENSIONS -> "archive"
            ext in DOCUMENT_EXTENSIONS -> "document"
            else -> "other"
        }
        return Arguments.createMap().apply {
            putString("name", name)
            putString("path", file.absolutePath)
            putBoolean("isDirectory", isDir)
            putDouble("size", if (isDir) 0.0 else size.toDouble())
            putDouble("lastModified", lastModified.toDouble())
            putString("extension", ext)
            putString("category", category)
        }
    }

    override fun onHostResume() {}
    override fun onHostPause() {}

    override fun onHostDestroy() {
        thumbnailMemoryCache.evictAll()
        if (storageReceiverRegistered) {
            try {
                reactContext.unregisterReceiver(storageReceiver)
            } catch (_: Exception) {
            }
            storageReceiverRegistered = false
        }
    }

    companion object {
        val VIDEO_EXTENSIONS = setOf(
            "mp4", "mkv", "avi", "mpg", "mpeg", "mpe", "mpv", "m2v",
            "mov", "wmv", "flv", "f4v", "webm", "m4v", "ts", "mts",
            "m2ts", "vob", "3gp", "3g2", "ogv", "asf", "divx", "xvid",
            "rm", "rmvb", "dat", "wtv"
        )
        val IMAGE_EXTENSIONS = setOf("jpg", "jpeg", "png", "webp", "gif", "bmp", "heic", "heif", "avif")
        val AUDIO_EXTENSIONS = setOf("mp3", "flac", "wav", "aac", "ogg", "m4a", "wma", "opus")
        val ARCHIVE_EXTENSIONS = setOf("zip", "rar", "7z", "tar", "gz")
        val DOCUMENT_EXTENSIONS = setOf("pdf", "txt", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "json", "xml", "md")

        const val MAX_CATEGORY_RESULTS = 3000
        const val REQUEST_TREE_ACCESS = 4217

        // Names ending in these are treated as plain files during scans (no stat needed).
        val KNOWN_FILE_EXTENSIONS: Set<String> = IMAGE_EXTENSIONS + AUDIO_EXTENSIONS +
            ARCHIVE_EXTENSIONS + DOCUMENT_EXTENSIONS + VIDEO_EXTENSIONS + setOf(
                "apk", "srt", "sub", "ass", "ssa", "idx", "vtt", "nfo", "jpg", "log",
                "db", "ini", "dll", "exe", "bin", "iso", "img", "html", "htm", "csv", "lrc", "cue", "m3u"
            )
    }
}
