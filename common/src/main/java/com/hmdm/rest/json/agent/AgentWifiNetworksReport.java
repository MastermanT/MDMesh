/*
 * Copyright (C) 2026 the MDMesh contributors. Licensed under the Apache License, Version 2.0.
 */

package com.hmdm.rest.json.agent;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import com.fasterxml.jackson.databind.JsonNode;
import lombok.Getter;
import lombok.Setter;

/**
 * <p>The saved Wi-Fi networks a check-in reports (protocol 1.13): always {@code hash}, the list itself only when the
 * hash changed since the server last took it. {@code locationOff}: Android listed nothing because Location is off, so
 * there is no hash and no list.</p>
 */
@Getter
@Setter
@JsonInclude(JsonInclude.Include.NON_NULL)
@JsonIgnoreProperties(ignoreUnknown = true)
public class AgentWifiNetworksReport {

    /** SHA-256 (hex) of the list, as the agent computes it. */
    private String hash;

    /** The networks, the entries of a wifi.list result (opaque JSON, stored as is). */
    private JsonNode networks;

    private Boolean locationOff;

    public AgentWifiNetworksReport() {
    }
}
