/*
 * Copyright (C) 2026 the MDMesh contributors. Licensed under the Apache License, Version 2.0.
 */
package com.hmdm.rest.json.agent;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.Getter;
import lombok.Setter;

/**
 * Watchdog section of {@link DesiredConfig} (protocol 1.13): after {@code rebootAfterHours} without reaching the
 * server, the agent restarts Wi-Fi, and half an hour later, still without the server, reboots the device (at most once
 * a day). Absent = the watchdog is off.
 */
@Getter
@Setter
@JsonInclude(JsonInclude.Include.NON_NULL)
@JsonIgnoreProperties(ignoreUnknown = true)
public class DesiredWatchdog {
    private Integer rebootAfterHours;
}
