/*
 * Copyright (C) 2026 the MDMesh contributors. Licensed under the Apache License, Version 2.0.
 */
package com.hmdm.rest.resource.support;

import com.hmdm.persistence.domain.AgentCommand;
import com.hmdm.persistence.domain.Configuration;
import com.hmdm.persistence.domain.Device;
import com.hmdm.persistence.domain.RequestUpdatesType;
import org.junit.Test;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

/** Lost mode's commands (#268), and when a check-in sends its connectivity and location again. */
public class LostModeTest {

    private static final long NOW = 10_000_000L;

    private static List<String> described(List<AgentCommand> commands) {
        List<String> out = new ArrayList<>();
        for (AgentCommand c : commands) out.add(c.getType() + " " + c.getPayload() + " " + c.getRequiresCapability());
        return out;
    }

    private static Configuration configuration(String connectivity, RequestUpdatesType location) {
        Configuration c = new Configuration();
        c.setConnectivityMode(connectivity);
        c.setRequestUpdates(location);
        return c;
    }

    @Test
    public void foundGoesBackToWhatTheConfigurationSets() {
        assertEquals(Arrays.asList(
                "device.lockscreenMessage {\"message\":\"\"} device.lockscreenMessage",
                "device.powerMode {\"mode\":\"alwaysOn\"} device.powerMode",
                "device.locationMode {\"mode\":\"active\"} device.locationMode"),
                described(LostMode.markFound(configuration("alwaysOn", RequestUpdatesType.GPS))));
        assertEquals(Arrays.asList(
                "device.lockscreenMessage {\"message\":\"\"} device.lockscreenMessage",
                "device.powerMode {\"mode\":\"adaptive\"} device.powerMode",
                "device.locationMode {\"mode\":\"passive\"} device.locationMode"),
                described(LostMode.markFound(configuration(null, RequestUpdatesType.WIFI))));
    }

    @Test
    public void foundWithoutAConfigurationGetsTheAgentsDefaults() {
        List<String> got = described(LostMode.markFound(null));
        assertEquals("device.powerMode {\"mode\":\"adaptive\"} device.powerMode", got.get(1));
        assertEquals("device.locationMode {\"mode\":\"passive\"} device.locationMode", got.get(2));
    }

    @Test
    public void ringIsSentOnlyWhenAsked() {
        assertEquals(4, LostMode.markLost("m", false, null).size());
        assertEquals("device.ring", LostMode.markLost("m", true, null).get(4).getType());
    }

    @Test
    public void thePinIsSetBeforeTheLock() {
        List<String> got = described(LostMode.markLost("m", false, "123456"));
        assertEquals("device.passcodeReset {\"newPassword\":\"123456\"} device.passcodeReset", got.get(0));
        assertEquals("device.lock null device.lock", got.get(1));
        assertEquals(5, got.size());
    }

    @Test
    public void aNewPinIsSixRandomDigits() {
        java.util.Set<String> seen = new java.util.HashSet<>();
        for (int i = 0; i < 50; i++) {
            String pin = LostMode.newPin();
            assertTrue(pin, pin.matches("[0-9]{6}"));
            seen.add(pin);
        }
        assertTrue("not the same PIN every time", seen.size() > 40);
    }

    @Test
    public void removingThePinSendsAnEmptyPasscode() {
        assertEquals(Arrays.asList("device.passcodeReset {\"newPassword\":\"\"} device.passcodeReset"),
                described(Arrays.asList(LostMode.passcode(""))));
        assertTrue(LostMode.isPinChoice("keep") && LostMode.isPinChoice("new") && LostMode.isPinChoice("remove"));
        assertFalse(LostMode.isPinChoice("KEEP") || LostMode.isPinChoice("") || LostMode.isPinChoice(null));
    }

    @Test
    public void onlyWhatTheDeviceAdvertisesIsQueued() {
        List<AgentCommand> found = LostMode.markFound(configuration(null, RequestUpdatesType.DONOTTRACK));
        assertEquals("location off needs device.locationOff, which an agent before protocol 1.4 doesn't advertise",
                Arrays.asList("device.lockscreenMessage", "device.powerMode"),
                LostMode.types(LostMode.supported(found, new java.util.HashSet<>(Arrays.asList(
                        "device.lockscreenMessage", "device.powerMode", "device.locationMode")))));
    }

    private static Device lost() {
        Device d = new Device();
        d.setLostAt(1L);
        return d;
    }

    private static AgentCommand powerMode(String status, long createdAt) {
        AgentCommand c = new AgentCommand();
        c.setStatus(status);
        c.setCreatedAt(createdAt);
        return c;
    }

    @Test
    public void aLostDeviceBackOnBatterySaverIsSentLostModeAgain() {
        assertTrue(LostMode.shouldRequeue(lost(), "adaptive", null, NOW));
        assertTrue(LostMode.shouldRequeue(lost(), "adaptive", powerMode("done", NOW - LostMode.REQUEUE_AFTER_MS), NOW));
    }

    @Test
    public void notWhileItIsOnItsWayOrJustWasSent() {
        assertFalse(LostMode.shouldRequeue(lost(), "adaptive", powerMode("pending", 0), NOW));
        assertFalse(LostMode.shouldRequeue(lost(), "adaptive", powerMode("delivered", 0), NOW));
        assertFalse("a device that can't switch isn't sent one at every check-in",
                LostMode.shouldRequeue(lost(), "adaptive", powerMode("failed", NOW - 60_000L), NOW));
    }

    @Test
    public void notForADeviceThatIsAlwaysOnUnreportedNotLostOrWiped() {
        assertFalse(LostMode.shouldRequeue(lost(), "alwaysOn", null, NOW));
        assertFalse(LostMode.shouldRequeue(lost(), null, null, NOW));
        assertFalse(LostMode.shouldRequeue(new Device(), "adaptive", null, NOW));
        Device wiped = lost();
        wiped.setWipedAt(1L);
        assertFalse(LostMode.shouldRequeue(wiped, "adaptive", null, NOW));
    }
}
