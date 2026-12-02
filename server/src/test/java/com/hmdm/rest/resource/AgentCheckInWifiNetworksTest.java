/*
 * Copyright (C) 2026 the MDMesh contributors. Licensed under the Apache License, Version 2.0.
 */
package com.hmdm.rest.resource;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.hmdm.persistence.AgentCommandDAO;
import com.hmdm.persistence.UnsecureDAO;
import com.hmdm.persistence.domain.AgentCommand;
import com.hmdm.persistence.domain.Device;
import com.hmdm.persistence.domain.DeviceState;
import com.hmdm.rest.json.Response;
import com.hmdm.rest.json.agent.AgentCheckInRequest;
import com.hmdm.rest.json.agent.AgentCheckInResponse;
import com.hmdm.rest.json.agent.AgentWifiNetworksReport;
import com.hmdm.rest.resource.support.ApkHashResolver;
import com.hmdm.rest.resource.support.AppReconciler;
import com.hmdm.rest.resource.support.ConfigReconciler;
import com.hmdm.rest.resource.support.InstallHashes;
import com.hmdm.rest.resource.support.KioskLockoutAlert;
import com.hmdm.rest.resource.support.RolloutRequeuer;
import com.hmdm.testsupport.Fakes;
import com.hmdm.util.CryptoUtil;
import org.junit.Before;
import org.junit.Test;

import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Set;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

/**
 * The saved Wi-Fi networks a check-in reports (protocol 1.13): device_state is written only when something changed,
 * and the server asks for the list (wifiNetworksWanted) when it has none for the reported hash.
 */
public class AgentCheckInWifiNetworksTest {

    private static final String SECRET = "s3cret";
    private static final String DEVICE = "dev-1";
    private static final String HASH_A = String.join("", Collections.nCopies(64, "a"));
    private static final String HASH_B = String.join("", Collections.nCopies(64, "b"));
    private static final String LIST = "[{\"networkId\":1,\"ssid\":\"Office\",\"security\":\"wpa\"}]";

    /** The device's state row: null when it has none. */
    private DeviceState stored;
    private final List<String> writes = new ArrayList<>();
    private AgentResource resource;

    @Before
    public void setUp() throws Exception {
        UnsecureDAO unsecureDAO = new UnsecureDAO(null, null, null, null, null, null, null, null, null, null, null,
                null, null, null, "unused", 0, null) {
            @Override public Device getDeviceByNumber(String number) {
                if (!DEVICE.equals(number)) return null;
                Device d = new Device();
                d.setNumber(DEVICE);
                d.setCustomerId(1);
                return d;
            }
        };
        AgentCommandDAO commands = new AgentCommandDAO(null, null, null, null) {
            @Override public String getDeviceSecretHash(String n) { return CryptoUtil.getSHA256String(SECRET); }
            @Override public void touchLastUpdate(String n) { }
            @Override public void expireStale(String n, long a, long b) { }
            @Override public void updateDeviceCapabilities(String n, String json) { }
            @Override public String getDeviceCapabilities(String n) { return null; }
            @Override public List<AgentCommand> listPending(String n) { return Collections.emptyList(); }
            @Override public DeviceState getWifiNetworksHash(String n) { return stored; }
            @Override public void storeWifiNetworks(String n, String networks, String hash, long at) {
                writes.add("store:" + networks + ":" + hash.charAt(0));
                if (stored == null) stored = new DeviceState();
                stored.setWifiNetworksHash(hash);
                stored.setWifiLocationOff(false);
            }
            @Override public void setWifiLocationOff(String n, boolean off) {
                writes.add("locationOff:" + off);
                stored.setWifiLocationOff(off);
            }
        };
        ConfigReconciler reconciler = new ConfigReconciler(null, null, Fakes.noExtensionPoints()) {
            @Override public boolean reconcile(Device d, Set<String> t, String rev, String agentVersion,
                                               String configAgentVersion, long now, long receivedAt) { return false; }
        };
        RolloutRequeuer requeuer = new RolloutRequeuer(null) {
            @Override public boolean requeue(Device d, long now) { return false; }
        };
        String files = Files.createTempDirectory("files").toString();
        InstallHashes hashes = new InstallHashes(new ApkHashResolver(files, "https://mdm.example.com"), unsecureDAO);
        resource = new AgentResource(unsecureDAO, null, commands,
                reconciler, new AppReconciler(null, null, null, null),
                requeuer, hashes, new KioskLockoutAlert(null, null, null), null);
    }

    private Boolean checkIn(AgentWifiNetworksReport report) {
        AgentCheckInRequest req = new AgentCheckInRequest();
        req.setDeviceId(DEVICE);
        req.setWifiNetworks(report);
        Response r = resource.checkin("Bearer " + SECRET, null, req);
        assertEquals(Response.ResponseStatus.OK, r.getStatus());
        return ((AgentCheckInResponse) r.getData()).getWifiNetworksWanted();
    }

    private static AgentWifiNetworksReport report(String hash, String networksJson) throws Exception {
        AgentWifiNetworksReport report = new AgentWifiNetworksReport();
        report.setHash(hash);
        if (networksJson != null) report.setNetworks(new ObjectMapper().readTree(networksJson));
        return report;
    }

    private static AgentWifiNetworksReport locationOff() {
        AgentWifiNetworksReport report = new AgentWifiNetworksReport();
        report.setLocationOff(true);
        return report;
    }

    @Test
    public void aListIsStoredWithItsHash() throws Exception {
        assertNull(checkIn(report(HASH_A, LIST)));
        assertEquals(Collections.singletonList("store:" + LIST + ":a"), writes);
    }

    @Test
    public void aMatchingHashWritesNothing() throws Exception {
        checkIn(report(HASH_A, LIST));
        writes.clear();
        assertNull(checkIn(report(HASH_A, null)));
        assertTrue(writes.toString(), writes.isEmpty());
    }

    @Test
    public void aHashWithoutAListTheServerDoesNotHaveAsksForTheList() throws Exception {
        assertEquals(Boolean.TRUE, checkIn(report(HASH_A, null)));
        checkIn(report(HASH_A, LIST));
        assertEquals(Boolean.TRUE, checkIn(report(HASH_B, null)));
        assertEquals(1, writes.size());
    }

    @Test
    public void locationOffKeepsTheListAndAMatchingHashClearsIt() throws Exception {
        checkIn(report(HASH_A, LIST));
        assertNull(checkIn(locationOff()));
        assertNull(checkIn(locationOff()));
        assertNull(checkIn(report(HASH_A, null)));
        assertNull(checkIn(report(HASH_A, null)));
        assertEquals(Arrays.asList("store:" + LIST + ":a", "locationOff:true", "locationOff:false"), writes);
        assertFalse(stored.getWifiLocationOff());
    }

    @Test
    public void anOversizedOrMalformedReportIsDroppedWithoutAskingAgain() throws Exception {
        StringBuilder big = new StringBuilder("[");
        for (int i = 0; i < 2000; i++) {
            big.append(i == 0 ? "" : ",").append("{\"networkId\":").append(i).append(",\"ssid\":\"Network number ")
                    .append(i).append("\",\"security\":\"wpa\"}");
        }
        assertNull(checkIn(report(HASH_A, big.append(']').toString())));
        assertNull(checkIn(report(HASH_A, "{\"networkId\":1}")));
        assertNull(checkIn(report("not-a-hash", LIST)));
        assertTrue(writes.toString(), writes.isEmpty());
    }

    @Test
    public void anAgentWithoutAReportGetsNoFlag() {
        assertNull(checkIn(null));
        assertTrue(writes.isEmpty());
    }
}
