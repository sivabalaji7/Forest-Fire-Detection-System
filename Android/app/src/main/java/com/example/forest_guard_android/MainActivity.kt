package com.example.forest_guard_android

import android.Manifest
import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.graphics.Color
import android.location.Location
import android.location.LocationManager
import android.os.Build
import android.os.Bundle
import android.provider.Telephony
import android.util.Log
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color as ComposeColor
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import com.google.firebase.database.DataSnapshot
import com.google.firebase.database.DatabaseError
import com.google.firebase.database.DatabaseReference
import com.google.firebase.database.FirebaseDatabase
import com.google.firebase.database.ValueEventListener
import com.google.firebase.messaging.FirebaseMessaging
import org.json.JSONArray
import org.json.JSONObject

class MainActivity : ComponentActivity() {

    private var webView: WebView? = null
    private var pageReady = false
    private var pendingAlerts = ArrayDeque<String>()
    private var pendingTelemetryJson: String? = null
    private var pendingLatestAlertJson: String? = null
    private var pendingLostStatusJson: String? = null
    private var nodeRef: DatabaseReference? = null
    private var nodeListener: ValueEventListener? = null
    private var latestAlertRef: DatabaseReference? = null
    private var latestAlertListener: ValueEventListener? = null
    private var lostRef: DatabaseReference? = null
    private var lostListener: ValueEventListener? = null
    private var lastLatestAlertUpdatedAt: String? = null

    private val permissionsLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { _ ->
            // App works in offline demo mode even if permissions are declined.
        }

    private val smsReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
            val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent)
            if (messages.isNullOrEmpty()) return

            val fullBody = messages.joinToString(separator = "") { it.messageBody ?: "" }.trim()
            if (fullBody.contains("FG|", ignoreCase = true)) {
                dispatchAlertToWebView(fullBody, isJsonObject = false)
            }
        }
    }

    private val fcmAlertReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action != ForestGuardMessagingService.ACTION_FCM_ALERT) return
            val json = intent.getStringExtra(ForestGuardMessagingService.EXTRA_ALERT_JSON) ?: return
            dispatchAlertToWebView(json, isJsonObject = true)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.dark(Color.parseColor("#060B08")),
            navigationBarStyle = SystemBarStyle.dark(Color.parseColor("#060B08"))
        )

        ForestGuardMessagingService.ensureAlertChannel(this)
        requestRequiredPermissions()
        subscribeToForestAlertsTopic()
        attachRealtimeNodeListener()
        attachLatestAlertListener()
        attachLostRequestListener()
        handleAlertIntent(intent)

        setContent {
            ForestGuardWebScreen(
                onWebViewReady = { view ->
                    webView = view
                    view.addJavascriptInterface(AndroidBridge(), "AndroidBridge")
                },
                onPageFinished = {
                    pageReady = true
                    flushPendingAlerts()
                }
            )
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleAlertIntent(intent)
    }

    override fun onStart() {
        super.onStart()
        val smsFilter = IntentFilter(Telephony.Sms.Intents.SMS_RECEIVED_ACTION)
        val fcmFilter = IntentFilter(ForestGuardMessagingService.ACTION_FCM_ALERT)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(smsReceiver, smsFilter, Context.RECEIVER_EXPORTED)
            registerReceiver(fcmAlertReceiver, fcmFilter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            @Suppress("UnspecifiedRegisterReceiverFlag")
            registerReceiver(smsReceiver, smsFilter)
            @Suppress("UnspecifiedRegisterReceiverFlag")
            registerReceiver(fcmAlertReceiver, fcmFilter)
        }
    }

    override fun onStop() {
        super.onStop()
        try {
            unregisterReceiver(smsReceiver)
        } catch (_: IllegalArgumentException) {
            // Already unregistered
        }
        try {
            unregisterReceiver(fcmAlertReceiver)
        } catch (_: IllegalArgumentException) {
            // Already unregistered
        }
    }

    override fun onDestroy() {
        nodeListener?.let { listener ->
            nodeRef?.removeEventListener(listener)
        }
        nodeListener = null
        nodeRef = null
        latestAlertListener?.let { listener ->
            latestAlertRef?.removeEventListener(listener)
        }
        latestAlertListener = null
        latestAlertRef = null
        lostListener?.let { listener ->
            lostRef?.removeEventListener(listener)
        }
        lostListener = null
        lostRef = null
        webView?.destroy()
        webView = null
        super.onDestroy()
    }

    private fun requestRequiredPermissions() {
        val needed = mutableListOf<String>()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) != PackageManager.PERMISSION_GRANTED
        ) {
            needed.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        if (ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.RECEIVE_SMS
            ) != PackageManager.PERMISSION_GRANTED
        ) {
            needed.add(Manifest.permission.RECEIVE_SMS)
        }
        if (ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.ACCESS_FINE_LOCATION
            ) != PackageManager.PERMISSION_GRANTED &&
            ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.ACCESS_COARSE_LOCATION
            ) != PackageManager.PERMISSION_GRANTED
        ) {
            needed.add(Manifest.permission.ACCESS_FINE_LOCATION)
            needed.add(Manifest.permission.ACCESS_COARSE_LOCATION)
        }
        if (needed.isNotEmpty()) {
            permissionsLauncher.launch(needed.toTypedArray())
        }
    }

    private fun subscribeToForestAlertsTopic() {
        try {
            FirebaseMessaging.getInstance()
                .subscribeToTopic(ForestGuardMessagingService.TOPIC_FOREST_ALERTS)
                .addOnCompleteListener { task ->
                    if (task.isSuccessful) {
                        Log.d(ForestGuardMessagingService.TAG, "Subscribed to forest_alerts")
                    } else {
                        Log.w(ForestGuardMessagingService.TAG, "Topic subscribe failed", task.exception)
                    }
                }
        } catch (e: Exception) {
            // Keep app working even if google-services.json isn't configured yet
            Log.w(ForestGuardMessagingService.TAG, "FirebaseMessaging unavailable", e)
        }
    }

    private fun attachRealtimeNodeListener() {
        try {
            val ref = FirebaseDatabase.getInstance().getReference("nodes/S-07")
            val listener = object : ValueEventListener {
                override fun onDataChange(snapshot: DataSnapshot) {
                    if (!snapshot.exists()) return
                    val payload = JSONObject().apply {
                        put("sensorId", "S-07")
                        snapshot.child("temp").value?.toString()?.toDoubleOrNull()?.let { put("temp", it) }
                        snapshot.child("hum").value?.toString()?.toDoubleOrNull()?.let { put("hum", it) }
                        snapshot.child("smoke").value?.toString()?.toDoubleOrNull()?.let { put("smoke", it) }
                        snapshot.child("smokeAlert").value?.let { put("smokeAlert", it) }
                        snapshot.child("status").value?.toString()?.let { put("status", it) }
                        val reasonsNode = snapshot.child("reasons")
                        if (reasonsNode.exists()) {
                            if (reasonsNode.childrenCount > 0) {
                                val arr = JSONArray()
                                reasonsNode.children.forEach { child ->
                                    child.value?.toString()?.let { arr.put(it) }
                                }
                                put("reasons", arr)
                            } else {
                                reasonsNode.value?.toString()?.let { put("reasons", it) }
                            }
                        }
                        snapshot.child("sos").value?.let { put("sos", it) }
                        snapshot.child("updatedAt").value?.let { put("updatedAt", it.toString()) }
                    }
                    Log.d(TAG_RTDB, "S-07 live update: $payload")
                    dispatchTelemetryToWebView(payload.toString())
                }

                override fun onCancelled(error: DatabaseError) {
                    Log.w(TAG_RTDB, "RTDB listener cancelled: ${error.message}")
                }
            }
            ref.addValueEventListener(listener)
            nodeRef = ref
            nodeListener = listener
        } catch (e: Exception) {
            Log.w(TAG_RTDB, "FirebaseDatabase unavailable", e)
        }
    }

    private fun attachLatestAlertListener() {
        try {
            val ref = FirebaseDatabase.getInstance().getReference("alerts/latest")
            val listener = object : ValueEventListener {
                override fun onDataChange(snapshot: DataSnapshot) {
                    if (!snapshot.exists()) return
                    val activeRaw = snapshot.child("active").value
                    val active = when (activeRaw) {
                        is Boolean -> activeRaw
                        is Number -> activeRaw.toInt() != 0
                        else -> activeRaw?.toString()?.equals("true", ignoreCase = true) == true
                    }
                    val updatedAt = snapshot.child("updatedAt").value?.toString() ?: ""
                    val updatedChanged = updatedAt.isNotEmpty() && updatedAt != lastLatestAlertUpdatedAt
                    if (!active && !updatedChanged) return
                    if (updatedAt.isNotEmpty()) lastLatestAlertUpdatedAt = updatedAt

                    val payload = JSONObject().apply {
                        put("active", active)
                        put("sensorId", snapshot.child("sensorId").value?.toString()?.uppercase() ?: "S-07")
                        snapshot.child("message").value?.toString()?.let { put("message", it) }
                        snapshot.child("status").value?.toString()?.let { put("status", it) }
                        snapshot.child("temp").value?.toString()?.toDoubleOrNull()?.let { put("temp", it) }
                        snapshot.child("hum").value?.toString()?.toDoubleOrNull()?.let { put("hum", it) }
                        snapshot.child("smoke").value?.toString()?.toDoubleOrNull()?.let { put("smoke", it) }
                        if (updatedAt.isNotEmpty()) put("updatedAt", updatedAt)
                        val reasonsNode = snapshot.child("reasons")
                        if (reasonsNode.exists()) {
                            if (reasonsNode.childrenCount > 0) {
                                val arr = JSONArray()
                                reasonsNode.children.forEach { child ->
                                    child.value?.toString()?.let { arr.put(it) }
                                }
                                put("reasons", arr)
                            } else {
                                reasonsNode.value?.toString()?.let { put("reasons", it) }
                            }
                        }
                    }
                    Log.d(TAG_RTDB, "alerts/latest update: $payload")
                    dispatchLatestAlertToWebView(payload.toString())
                }

                override fun onCancelled(error: DatabaseError) {
                    Log.w(TAG_RTDB, "alerts/latest listener cancelled: ${error.message}")
                }
            }
            ref.addValueEventListener(listener)
            latestAlertRef = ref
            latestAlertListener = listener
        } catch (e: Exception) {
            Log.w(TAG_RTDB, "FirebaseDatabase alerts/latest unavailable", e)
        }
    }

    private fun getBestLastLocation(): Location? {
        val hasFine = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.ACCESS_FINE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        val hasCoarse = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.ACCESS_COARSE_LOCATION
        ) == PackageManager.PERMISSION_GRANTED
        if (!hasFine && !hasCoarse) return null

        val lm = getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return null
        val providers = buildList {
            if (hasFine) add(LocationManager.GPS_PROVIDER)
            add(LocationManager.NETWORK_PROVIDER)
            add(LocationManager.PASSIVE_PROVIDER)
        }
        var best: Location? = null
        for (provider in providers) {
            try {
                val loc = lm.getLastKnownLocation(provider) ?: continue
                if (best == null || loc.time > best.time ||
                    (loc.time == best.time && loc.accuracy < best.accuracy)
                ) {
                    best = loc
                }
            } catch (_: SecurityException) {
                // Permission denied for this provider
            }
        }
        return best
    }

    private fun attachLostRequestListener() {
        try {
            val ref = FirebaseDatabase.getInstance().getReference("lost_requests/latest")
            val listener = object : ValueEventListener {
                override fun onDataChange(snapshot: DataSnapshot) {
                    if (!snapshot.exists()) return
                    val activeRaw = snapshot.child("active").value
                    val active = when (activeRaw) {
                        is Boolean -> activeRaw
                        is Number -> activeRaw.toInt() != 0
                        else -> activeRaw?.toString()?.equals("true", ignoreCase = true) == true
                    }
                    val payload = JSONObject().apply {
                        put("active", active)
                        put("status", snapshot.child("status").value?.toString() ?: if (active) "LOST" else "FOUND")
                        val latVal = snapshot.child("lat").value?.toString()?.toDoubleOrNull()
                        val lngVal = snapshot.child("lng").value?.toString()?.toDoubleOrNull()
                        val accVal = snapshot.child("accuracyM").value?.toString()?.toDoubleOrNull()
                        put("lat", latVal ?: JSONObject.NULL)
                        put("lng", lngVal ?: JSONObject.NULL)
                        put("accuracyM", accVal ?: JSONObject.NULL)
                        snapshot.child("updatedAt").value?.let { put("updatedAt", it.toString()) }
                    }
                    Log.d(TAG_RTDB, "lost_requests/latest update: $payload")
                    dispatchLostStatusToWebView(payload.toString())
                }

                override fun onCancelled(error: DatabaseError) {
                    Log.w(TAG_RTDB, "lost_requests/latest listener cancelled: ${error.message}")
                }
            }
            ref.addValueEventListener(listener)
            lostRef = ref
            lostListener = listener
        } catch (e: Exception) {
            Log.w(TAG_RTDB, "FirebaseDatabase lost_requests/latest unavailable", e)
        }
    }

    private fun dispatchLostStatusToWebView(jsonObject: String) {
        if (!pageReady || webView == null) {
            pendingLostStatusJson = jsonObject
            return
        }
        webView?.post {
            webView?.evaluateJavascript(
                "window.ForestGuard && window.ForestGuard.updateLostStatus($jsonObject);",
                null
            )
        }
    }

    private inner class AndroidBridge {
        @JavascriptInterface
        fun reportLost() {
            val loc = getBestLastLocation()
            val updatedAt = System.currentTimeMillis()
            val entry = hashMapOf<String, Any?>(
                "active" to true,
                "status" to "LOST",
                "source" to "TOURIST_APP",
                "lat" to loc?.latitude,
                "lng" to loc?.longitude,
                "accuracyM" to loc?.accuracy?.toDouble(),
                "updatedAt" to updatedAt
            )
            try {
                val db = FirebaseDatabase.getInstance()
                db.getReference("lost_requests/latest").setValue(entry)
                db.getReference("lost_requests/history").push().setValue(entry)
                Log.d(TAG_RTDB, "Reported lost request: $entry")
            } catch (e: Exception) {
                Log.w(TAG_RTDB, "Failed to write lost request", e)
            }
            val uiJson = JSONObject().apply {
                put("active", true)
                put("status", "LOST")
                put("lat", loc?.latitude ?: JSONObject.NULL)
                put("lng", loc?.longitude ?: JSONObject.NULL)
                put("accuracyM", loc?.accuracy?.toDouble() ?: JSONObject.NULL)
                put("updatedAt", updatedAt.toString())
            }.toString()
            dispatchLostStatusToWebView(uiJson)
        }

        @JavascriptInterface
        fun clearLost() {
            val updatedAt = System.currentTimeMillis()
            val entry = hashMapOf<String, Any?>(
                "active" to false,
                "status" to "FOUND",
                "source" to "TOURIST_APP",
                "updatedAt" to updatedAt
            )
            try {
                val db = FirebaseDatabase.getInstance()
                db.getReference("lost_requests/latest").setValue(entry)
                db.getReference("lost_requests/history").push().setValue(entry)
                Log.d(TAG_RTDB, "Cleared lost request")
            } catch (e: Exception) {
                Log.w(TAG_RTDB, "Failed to clear lost request", e)
            }
            val uiJson = JSONObject().apply {
                put("active", false)
                put("status", "FOUND")
                put("lat", JSONObject.NULL)
                put("lng", JSONObject.NULL)
                put("accuracyM", JSONObject.NULL)
                put("updatedAt", updatedAt.toString())
            }.toString()
            dispatchLostStatusToWebView(uiJson)
        }
    }

    private fun dispatchLatestAlertToWebView(jsonObject: String) {
        if (!pageReady || webView == null) {
            pendingLatestAlertJson = jsonObject
            return
        }
        webView?.post {
            webView?.evaluateJavascript(
                "window.ForestGuard && window.ForestGuard.updateLatestAlert($jsonObject);",
                null
            )
        }
    }

    private fun dispatchTelemetryToWebView(jsonObject: String) {
        if (!pageReady || webView == null) {
            pendingTelemetryJson = jsonObject
            return
        }
        webView?.post {
            webView?.evaluateJavascript(
                "window.ForestGuard && window.ForestGuard.updateTelemetry($jsonObject);",
                null
            )
        }
    }

    private fun handleAlertIntent(intent: Intent?) {
        val json = intent?.getStringExtra(ForestGuardMessagingService.EXTRA_ALERT_JSON) ?: return
        dispatchAlertToWebView(json, isJsonObject = true)
    }

    private fun dispatchAlertToWebView(rawPayload: String, isJsonObject: Boolean) {
        val jsExpr = if (isJsonObject) rawPayload else JSONObject.quote(rawPayload)
        if (!pageReady || webView == null) {
            pendingAlerts.addLast(jsExpr)
            return
        }
        webView?.post {
            webView?.evaluateJavascript("window.ForestGuard && window.ForestGuard.receiveAlert($jsExpr);", null)
        }
    }

    private fun flushPendingAlerts() {
        pendingTelemetryJson?.let { json ->
            pendingTelemetryJson = null
            dispatchTelemetryToWebView(json)
        }
        pendingLatestAlertJson?.let { json ->
            pendingLatestAlertJson = null
            dispatchLatestAlertToWebView(json)
        }
        pendingLostStatusJson?.let { json ->
            pendingLostStatusJson = null
            dispatchLostStatusToWebView(json)
        }
        while (pendingAlerts.isNotEmpty()) {
            val jsExpr = pendingAlerts.removeFirst()
            webView?.post {
                webView?.evaluateJavascript("window.ForestGuard && window.ForestGuard.receiveAlert($jsExpr);", null)
            }
        }
    }

    companion object {
        private const val TAG_RTDB = "ForestGuardRTDB"
    }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun ForestGuardWebScreen(
    onWebViewReady: (WebView) -> Unit,
    onPageFinished: () -> Unit
) {
    AndroidView(
        modifier = Modifier
            .fillMaxSize()
            .background(ComposeColor(0xFF060B08))
            .safeDrawingPadding(),
        factory = { context ->
            WebView(context).apply {
                layoutParams = ViewGroup.LayoutParams(
                    ViewGroup.LayoutParams.MATCH_PARENT,
                    ViewGroup.LayoutParams.MATCH_PARENT
                )
                setBackgroundColor(Color.parseColor("#132D24"))
                setLayerType(android.view.View.LAYER_TYPE_HARDWARE, null)
                isVerticalScrollBarEnabled = false
                isHorizontalScrollBarEnabled = false

                settings.apply {
                    javaScriptEnabled = true
                    domStorageEnabled = true
                    allowFileAccess = true
                    allowContentAccess = true
                    cacheMode = WebSettings.LOAD_NO_CACHE
                    mediaPlaybackRequiresUserGesture = false
                    builtInZoomControls = false
                    displayZoomControls = false
                }

                webChromeClient = WebChromeClient()
                webViewClient = object : WebViewClient() {
                    override fun onPageFinished(view: WebView?, url: String?) {
                        super.onPageFinished(view, url)
                        onPageFinished()
                    }
                }

                loadUrl("file:///android_asset/index.html")
                onWebViewReady(this)
            }
        }
    )
}
