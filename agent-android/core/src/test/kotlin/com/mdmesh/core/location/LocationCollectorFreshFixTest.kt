package com.mdmesh.core.location

import android.Manifest
import android.app.Application
import android.app.admin.DevicePolicyManager
import android.content.ComponentName
import android.content.Context
import android.location.Location
import android.location.LocationManager
import android.os.Looper
import android.os.UserManager
import androidx.test.core.app.ApplicationProvider
import com.mdmesh.policy.wifi.DpmHandle
import com.mdmesh.proto.DeviceAction
import com.mdmesh.proto.LocationDto
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.util.concurrent.atomic.AtomicReference
import kotlin.concurrent.thread

/**
 * "GPS (fresh fix)" asks for a fix on Android 10 too: there, last-known alone stays empty on a locked phone that
 * nothing else asks a location of, such as a lost one.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [29])
class LocationCollectorFreshFixTest {

    private val app: Application = ApplicationProvider.getApplicationContext()
    private val lm = app.getSystemService(Context.LOCATION_SERVICE) as LocationManager

    @Test
    @Suppress("DEPRECATION") // getRequestLocationUpdateListeners: how the Android 10 request shows in Robolectric
    fun `active mode takes a fresh fix before Android 11 too`() {
        shadowOf(app).grantPermissions(
            Manifest.permission.ACCESS_FINE_LOCATION,
            Manifest.permission.ACCESS_COARSE_LOCATION,
            Manifest.permission.ACCESS_BACKGROUND_LOCATION,
        )
        shadowOf(lm).setProviderEnabled(LocationManager.GPS_PROVIDER, true)
        val modes = LocationModeStore(app).apply { set(DeviceAction.LOCATION_ACTIVE) }
        val dpm = app.getSystemService(Context.DEVICE_POLICY_SERVICE) as DevicePolicyManager
        val users = app.getSystemService(UserManager::class.java)
        val collector = LocationCollector(
            app, modes, LocationPermissionAccess(app, DpmHandle(dpm, ComponentName(app, "Admin"), users)),
        )

        val result = AtomicReference<LocationDto?>()
        val check = thread { result.set(collector.collect()) }
        // No cached fix: the location reported can only be the one the agent asked for.
        val deadline = System.currentTimeMillis() + 10_000
        while (shadowOf(lm).requestLocationUpdateListeners.isEmpty() && System.currentTimeMillis() < deadline) {
            Thread.sleep(20)
        }
        shadowOf(lm).simulateLocation(
            Location(LocationManager.GPS_PROVIDER).apply {
                latitude = 52.09
                longitude = 5.12
                accuracy = 4f
                time = System.currentTimeMillis()
            },
        )
        while (check.isAlive && System.currentTimeMillis() < deadline) {
            shadowOf(Looper.getMainLooper()).idle()
            Thread.sleep(20)
        }
        check.join(1_000)

        assertEquals(52.09, result.get()?.lat ?: 0.0, 0.0)
        assertEquals(LocationManager.GPS_PROVIDER, result.get()?.provider)
    }
}
