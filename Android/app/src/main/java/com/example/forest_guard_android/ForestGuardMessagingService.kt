package com.example.forest_guard_android

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.RingtoneManager
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import org.json.JSONObject

class ForestGuardMessagingService : FirebaseMessagingService() {

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        Log.d(TAG, "FCM token refreshed — re-subscribing to $TOPIC_FOREST_ALERTS")
        FirebaseMessaging.getInstance()
            .subscribeToTopic(TOPIC_FOREST_ALERTS)
            .addOnCompleteListener { task ->
                if (task.isSuccessful) {
                    Log.d(TAG, "Re-subscribed to $TOPIC_FOREST_ALERTS")
                } else {
                    Log.w(TAG, "Re-subscribe failed", task.exception)
                }
            }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)
        ensureAlertChannel(this)

        val data = message.data
        val rawReasons = data["reasons"]
            ?: data["reason"]
            ?: data["alert"]
            ?: data["type"]
            ?: message.notification?.title
            ?: "SMOKE"
        val temp = data["temp"] ?: data["temperature"] ?: ""
        val hum = data["hum"] ?: data["humidity"] ?: ""
        val status = (data["status"] ?: data["severity"] ?: inferStatus(rawReasons)).uppercase()
        val sensorId = (data["sensorId"] ?: data["sensor_id"] ?: data["id"] ?: "S-07").uppercase()
        val smoke = data["smoke"] ?: data["smk"] ?: ""
        val wind = data["wind"] ?: ""
        val alertMessage = data["message"] ?: ""
        val updatedAt = data["updatedAt"] ?: ""

        val payload = JSONObject().apply {
            put("source", "FCM")
            put("sensorId", sensorId)
            put("reasons", rawReasons)
            put("type", primaryTypeFromReasons(rawReasons))
            put("status", status)
            put("severity", if (isWarningOnly(status, rawReasons)) "WARN" else "CRITICAL")
            temp.toDoubleOrNull()?.let { put("temp", it) }
            hum.toDoubleOrNull()?.let { put("hum", it.toInt()) }
            smoke.toDoubleOrNull()?.let { put("smoke", it.toInt()) }
            if (wind.isNotBlank()) put("wind", wind)
            if (alertMessage.isNotBlank()) put("message", alertMessage)
            if (updatedAt.isNotBlank()) put("updatedAt", updatedAt)
        }
        val payloadJson = payload.toString()

        // Forward immediately to MainActivity when app is in foreground
        sendBroadcast(
            Intent(ACTION_FCM_ALERT).apply {
                setPackage(packageName)
                putExtra(EXTRA_ALERT_JSON, payloadJson)
            }
        )

        // Show high-importance notification for SMOKE, HIGH_TEMP, SOS alerts
        val title = message.notification?.title
            ?: "Forest Guard · ${formatReasonsTitle(rawReasons)}"
        val body = message.notification?.body
            ?: alertMessage.takeIf { it.isNotBlank() }
            ?: buildBody(rawReasons, temp, hum, status, sensorId)
        showHighImportanceNotification(title, body, payloadJson)
    }

    private fun showHighImportanceNotification(title: String, body: String, payloadJson: String) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return
        }

        val tapIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            putExtra(EXTRA_ALERT_JSON, payloadJson)
        }
        val pendingIntent = PendingIntent.getActivity(
            this,
            payloadJson.hashCode(),
            tapIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
        val notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setAutoCancel(true)
            .setSound(soundUri)
            .setVibrate(longArrayOf(0, 220, 100, 220, 100, 320))
            .setContentIntent(pendingIntent)
            .build()

        NotificationManagerCompat.from(this).notify(
            (System.currentTimeMillis() and 0x7FFFFFFF).toInt(),
            notification
        )
    }

    private fun inferStatus(reasons: String): String {
        val up = reasons.uppercase()
        return when {
            up.contains("SOS") -> "SOS"
            up.contains("SMOKE") || up.contains("FIRE") -> "CRITICAL"
            up.contains("HIGH_TEMP") -> "HIGH_TEMP"
            else -> "ALERT"
        }
    }

    private fun isWarningOnly(status: String, reasons: String): Boolean {
        val st = status.uppercase()
        val rs = reasons.uppercase()
        if (rs.contains("SOS") || rs.contains("SMOKE") || rs.contains("FIRE")) return false
        return st.contains("WARN")
    }

    private fun primaryTypeFromReasons(reasons: String): String {
        val up = reasons.uppercase()
        return when {
            up.contains("SOS") -> "SOS"
            up.contains("SMOKE") -> "SMOKE"
            up.contains("HIGH_TEMP") || up.contains("HEAT") -> "HIGH_TEMP"
            up.contains("FIRE") -> "FIRE"
            up.contains("WIND") -> "WIND"
            else -> "SMOKE"
        }
    }

    private fun formatReasonsTitle(reasons: String): String {
        return reasons
            .split(",", "|", ";")
            .map { it.trim().uppercase() }
            .filter { it.isNotEmpty() }
            .joinToString(" / ")
            .ifEmpty { "ALERT" }
    }

    private fun buildBody(
        reasons: String,
        temp: String,
        hum: String,
        status: String,
        sensorId: String
    ): String {
        val parts = mutableListOf<String>()
        if (reasons.isNotBlank()) parts.add("Reasons: $reasons")
        if (temp.isNotBlank()) parts.add("Temp: ${temp}°C")
        if (hum.isNotBlank()) parts.add("Hum: ${hum}%")
        if (status.isNotBlank()) parts.add("Status: $status")
        if (sensorId.isNotBlank()) parts.add("Node: $sensorId")
        return parts.joinToString(" · ")
    }

    companion object {
        const val TAG = "ForestGuardFCM"
        const val TOPIC_FOREST_ALERTS = "forest_alerts"
        const val CHANNEL_ID = "forest_alerts_high"
        const val CHANNEL_NAME = "Forest Alerts (SMOKE, HIGH_TEMP, SOS)"
        const val ACTION_FCM_ALERT = "com.example.forest_guard_android.ACTION_FCM_ALERT"
        const val EXTRA_ALERT_JSON = "extra_fcm_alert_json"

        fun ensureAlertChannel(context: Context) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                ?: return
            val existing = manager.getNotificationChannel(CHANNEL_ID)
            if (existing != null) return

            val channel = NotificationChannel(
                CHANNEL_ID,
                CHANNEL_NAME,
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "High-priority alerts for SMOKE, HIGH_TEMP, and SOS emergencies"
                enableVibration(true)
                enableLights(true)
                vibrationPattern = longArrayOf(0, 220, 100, 220, 100, 320)
            }
            manager.createNotificationChannel(channel)
        }
    }
}
