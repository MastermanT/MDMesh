/*
 * Copyright (C) 2026 the MDMesh contributors. Licensed under the Apache License, Version 2.0.
 */
package com.hmdm.rest.resource.support;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hmdm.persistence.domain.AgentCommand;
import com.hmdm.persistence.domain.Configuration;
import com.hmdm.persistence.domain.Device;
import com.hmdm.util.AgentCapabilityTokens;
import com.hmdm.util.DesiredConfigBuilder;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Set;

/**
 * Lost mode (#268): the commands that mark a device lost, the ones that undo it, and when a check-in sends the lost
 * device's connectivity and location again. Each command carries its capability token, and only the ones the device
 * advertises are queued ({@link #supported}).
 */
public final class LostMode {

    public static final String POWER_MODE = "device.powerMode";
    static final String LOCATION_MODE = "device.locationMode";
    static final String LOCK_SCREEN_MESSAGE = "device.lockscreenMessage";
    /** A check-in sends the lost device's connectivity and location again at most this often. */
    static final long REQUEUE_AFTER_MS = 10L * 60L * 1000L;
    /** As the console's Ring. */
    private static final int RING_MS = 30_000;

    private static final ObjectMapper MAPPER = new ObjectMapper();

    private LostMode() {
    }

    /** Mark as lost: lock, show {@code message} on the lock screen, always-on, accurate location, and ring if asked. */
    public static List<AgentCommand> markLost(String message, boolean ring) {
        List<AgentCommand> out = new ArrayList<>();
        out.add(command("device.lock", null, "device.lock"));
        out.add(command(LOCK_SCREEN_MESSAGE, payload("message", message), LOCK_SCREEN_MESSAGE));
        out.addAll(keepLost());
        if (ring) out.add(command("device.ring", "{\"durationMs\":" + RING_MS + "}", "device.ring"));
        return out;
    }

    /** The lost device's connectivity and location: always-on, so commands arrive at once, and accurate. */
    public static List<AgentCommand> keepLost() {
        return Arrays.asList(power(DesiredConfigBuilder.CONNECTIVITY_ALWAYS_ON), location("active"));
    }

    /**
     * Mark as found: clear the lock-screen message, and connectivity and location back to what {@code cfg} sets. A
     * configuration that doesn't manage connectivity, and a device without a configuration, get battery-saver; a
     * device without a configuration gets the agent's default location, passive.
     */
    public static List<AgentCommand> markFound(Configuration cfg) {
        String power = cfg == null ? null : DesiredConfigBuilder.connectivityMode(cfg.getConnectivityMode());
        String location = cfg == null ? "passive" : DesiredConfigBuilder.locationMode(cfg.getRequestUpdates());
        return Arrays.asList(
                command(LOCK_SCREEN_MESSAGE, payload("message", ""), LOCK_SCREEN_MESSAGE),
                power(power == null ? DesiredConfigBuilder.CONNECTIVITY_ADAPTIVE : power),
                location(location));
    }

    /** The commands of {@code commands} whose capability the device advertises. */
    public static List<AgentCommand> supported(List<AgentCommand> commands, Set<String> tokens) {
        List<AgentCommand> out = new ArrayList<>();
        for (AgentCommand c : commands) {
            if (AgentCapabilityTokens.isAllowed(c.getRequiresCapability(), tokens)) out.add(c);
        }
        return out;
    }

    /**
     * Whether a check-in sends {@link #keepLost} again: the device is lost (not wiped) and reports a connectivity
     * other than always-on, which is what a restart or a configuration change does (the agent applies its
     * configuration's connectivity and location again then; it doesn't report its location mode, so this goes by
     * connectivity). Not while the last {@code device.powerMode} is still open or younger than
     * {@link #REQUEUE_AFTER_MS}, so a device that can't switch isn't sent one at every check-in.
     */
    public static boolean shouldRequeue(Device device, String reportedPowerMode, AgentCommand lastPowerMode, long now) {
        if (device.getLostAt() == null || device.getWipedAt() != null || reportedPowerMode == null
                || DesiredConfigBuilder.CONNECTIVITY_ALWAYS_ON.equals(reportedPowerMode)) {
            return false;
        }
        if (lastPowerMode == null) return true;
        String status = lastPowerMode.getStatus();
        if ("pending".equals(status) || "delivered".equals(status)) return false;
        Long created = lastPowerMode.getCreatedAt();
        return created == null || now - created >= REQUEUE_AFTER_MS;
    }

    /** The types of {@code commands}, in order (what the console is told was sent). */
    public static List<String> types(List<AgentCommand> commands) {
        List<String> out = new ArrayList<>();
        for (AgentCommand c : commands) out.add(c.getType());
        return out;
    }

    private static AgentCommand power(String mode) {
        return command(POWER_MODE, payload("mode", mode), POWER_MODE);
    }

    /** {@code off} is gated on its own token (protocol 1.4): an older agent would read it as passive. */
    private static AgentCommand location(String mode) {
        return command(LOCATION_MODE, payload("mode", mode), "off".equals(mode) ? "device.locationOff" : LOCATION_MODE);
    }

    private static AgentCommand command(String type, String payload, String requiresCapability) {
        AgentCommand c = new AgentCommand();
        c.setType(type);
        c.setPayload(payload);
        c.setRequiresCapability(requiresCapability);
        return c;
    }

    private static String payload(String key, String value) {
        return MAPPER.createObjectNode().put(key, value).toString();
    }
}
