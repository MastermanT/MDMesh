/*
 * Copyright (C) 2026 the MDMesh contributors. Licensed under the Apache License, Version 2.0.
 */
package com.hmdm.rest.json;

import java.io.Serializable;

/**
 * Request body for POST /private/agent/v1/devices/{deviceId}/found: what happens to the PIN Lost mode set, keep (the
 * default), new or remove (LostMode.PIN_*).
 */
public class LostFoundRequest implements Serializable {
    private static final long serialVersionUID = 1L;

    private String pin;

    public String getPin() { return pin; }
    public void setPin(String pin) { this.pin = pin; }
}
