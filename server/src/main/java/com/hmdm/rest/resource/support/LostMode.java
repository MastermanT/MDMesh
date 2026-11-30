/*
 * Copyright (C) 2026 the MDMesh contributors. Licensed under the Apache License, Version 2.0.
 */
package com.hmdm.rest.resource.support;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hmdm.persistence.domain.AgentCommand;
import com.hmdm.persistence.domain.Configuration;
import com.hmdm.persistence.domain.Device;
import com.hmdm.rest.json.agent.DesiredConfig;
import com.hmdm.rest.json.agent.DesiredConnectivity;
import com.hmdm.rest.json.agent.DesiredLocation;
import com.hmdm.util.AgentCapabilityTokens;
import com.hmdm.util.DesiredConfigBuilder;

import java.security.SecureRandom;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/**
 * Lost mode (#268): the commands that mark a device lost, the ones that undo it, and when a check-in sends the lost
 * device's connectivity and location again. Each command carries its capability token, and only the ones the device
 * advertises are queued ({@link #supported}).
 */
public final class LostMode {

    public static final String POWER_MODE = "device.powerMode";
    static final String LOCATION_MODE = "device.locationMode";
    static final String LOCK_SCREEN_MESSAGE = "device.lockscreenMessage";
    /** The configuration policy that turns Android's Location services on or off (Android 11+). */
    static final String LOCATION_SERVICES_POLICY = "locationServices";
    public static final String PASSCODE_RESET = "device.passcodeReset";
    /** Mark as found's choices for the Lost mode PIN: keep it (and its reveal), set a new one, or remove it. */
    public static final String PIN_KEEP = "keep";
    public static final String PIN_NEW = "new";
    public static final String PIN_REMOVE = "remove";
    /** Six digits, as the kiosk exit PIN's minimum: the lock screen's own lockouts make it slow to guess. */
    static final int PIN_DIGITS = 6;
    /** A PIN an editor types for Mark as found's new PIN: 4 to 16 digits, as Android's own PIN screen takes. */
    private static final java.util.regex.Pattern TYPED_PIN = java.util.regex.Pattern.compile("[0-9]{4,16}");
    /** A check-in sends the lost device's connectivity and location again at most this often. */
    static final long REQUEUE_AFTER_MS = 10L * 60L * 1000L;
    /** As the console's Ring. */
    private static final int RING_MS = 30_000;

    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final SecureRandom RANDOM = new SecureRandom();

    private LostMode() {
    }

    /**
     * Mark as lost: set {@code pin} as the screen lock (replacing the device's own; none when null), lock, show
     * {@code message} on the lock screen, always-on, accurate location, and ring if asked. The PIN goes first, so the
     * lock that follows needs it.
     */
    public static List<AgentCommand> markLost(String message, boolean ring, String pin) {
        List<AgentCommand> out = new ArrayList<>();
        if (pin != null) out.add(passcode(pin));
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
     * A lost device's configuration document: accurate location, always-on and Location services on, whatever its
     * configuration says, under its own revision. So every config.apply, and the agent's re-apply after a restart, keeps
     * Lost mode instead of undoing it; Mark as found brings the configuration's own document back. {@code doc} is left
     * as it was.
     */
    public static DesiredConfig lostDocument(DesiredConfig doc) {
        DesiredConfig lost = new DesiredConfig();
        lost.setConfigurationId(doc.getConfigurationId());
        Map<String, Boolean> policies = new TreeMap<>();
        if (doc.getPolicies() != null) policies.putAll(doc.getPolicies());
        policies.put(LOCATION_SERVICES_POLICY, true);
        lost.setPolicies(policies);
        lost.setKiosk(doc.getKiosk());
        DesiredLocation location = new DesiredLocation();
        location.setMode("active");
        lost.setLocation(location);
        DesiredConnectivity connectivity = new DesiredConnectivity();
        connectivity.setMode(DesiredConfigBuilder.CONNECTIVITY_ALWAYS_ON);
        lost.setConnectivity(connectivity);
        lost.setAppPermissions(doc.getAppPermissions());
        lost.setRevision(DesiredConfigBuilder.revision(lost));
        return lost;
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

    /** A random {@value #PIN_DIGITS}-digit PIN. */
    public static String newPin() {
        StringBuilder pin = new StringBuilder(PIN_DIGITS);
        for (int i = 0; i < PIN_DIGITS; i++) pin.append(RANDOM.nextInt(10));
        return pin.toString();
    }

    /** Sets {@code pin} as the device's screen lock; the empty string removes the screen lock. */
    public static AgentCommand passcode(String pin) {
        return command(PASSCODE_RESET, payload("newPassword", pin), PASSCODE_RESET);
    }

    /** Whether {@code pin} is a PIN an editor may type: 4 to 16 digits. */
    public static boolean isTypedPin(String pin) {
        return pin != null && TYPED_PIN.matcher(pin).matches();
    }

    /** Whether {@code choice} is one of Mark as found's PIN choices. */
    public static boolean isPinChoice(String choice) {
        return PIN_KEEP.equals(choice) || PIN_NEW.equals(choice) || PIN_REMOVE.equals(choice);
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
