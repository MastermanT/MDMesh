/*
 * Copyright (C) 2026 the MDMesh contributors. Licensed under the Apache License, Version 2.0.
 */
package com.hmdm.rest.json;

import java.io.Serializable;

/**
 * Request body for POST /private/agent/v1/devices/{deviceId}/found: what happens to the PIN Lost mode set, keep (the
 * default), new or remove (LostMode.PIN_*), and for new, the PIN the editor typed. That PIN is sent to the device and
 * never stored (the audit log masks {@code newPin}).
 */
public class LostFoundRequest implements Serializable {
    private static final long serialVersionUID = 1L;

    private String pinChoice;
    private String newPin;

    public String getPinChoice() { return pinChoice; }
    public void setPinChoice(String pinChoice) { this.pinChoice = pinChoice; }

    public String getNewPin() { return newPin; }
    public void setNewPin(String newPin) { this.newPin = newPin; }
}
