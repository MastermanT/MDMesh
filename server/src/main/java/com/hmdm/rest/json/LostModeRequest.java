/*
 * Copyright (C) 2026 the MDMesh contributors. Licensed under the Apache License, Version 2.0.
 */
package com.hmdm.rest.json;

import java.io.Serializable;

/** Request body for POST /private/agent/v1/devices/{deviceId}/lost: the lock-screen message, and whether to ring. */
public class LostModeRequest implements Serializable {
    private static final long serialVersionUID = 1L;

    private String message;
    private boolean ring;

    public String getMessage() { return message; }
    public void setMessage(String message) { this.message = message; }

    public boolean isRing() { return ring; }
    public void setRing(boolean ring) { this.ring = ring; }
}
