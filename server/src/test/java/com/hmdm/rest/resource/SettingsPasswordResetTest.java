/*
 * Copyright (C) 2026 the MDMesh contributors. Licensed under the Apache License, Version 2.0.
 */
package com.hmdm.rest.resource;

import com.hmdm.persistence.CommonDAO;
import com.hmdm.persistence.domain.Settings;
import com.hmdm.persistence.mapper.CommonMapper;
import com.hmdm.rest.json.Response;
import com.hmdm.security.SecurityContext;
import com.hmdm.testsupport.Fakes;
import com.hmdm.testsupport.Fakes.FakeMapper;
import org.junit.After;
import org.junit.Test;

import javax.ws.rs.BadRequestException;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

/**
 * POST /private/settings/passwordReset (the console's Users & roles toggle) writes settings.passwordReset and nothing
 * else: POST /misc would also overwrite the phone format, custom field names, new-device defaults and the rest.
 */
public class SettingsPasswordResetTest {

    private static final int CUSTOMER = 4;

    private final FakeMapper<CommonMapper> common = new FakeMapper<>(CommonMapper.class);
    private final SettingsResource resource =
            new SettingsResource(new CommonDAO(common.mapper, null, null), null, null);

    @After
    public void tearDown() {
        SecurityContext.release();
    }

    private static Settings body(boolean passwordReset) {
        Settings s = new Settings();
        s.setPasswordReset(passwordReset);
        s.setPhoneNumberFormat("+9 (999) 999-99-99");     // sent along, never written
        s.setCustomerId(99);                              // another customer's row: ignored
        return s;
    }

    @Test
    public void savesOnlyThePolicyForTheCallersCustomer() {
        SecurityContext.init(Fakes.user(5, CUSTOMER, "settings"));

        assertEquals(Response.ResponseStatus.OK, resource.updatePasswordResetSetting(body(true)).getStatus());

        assertEquals(common.calls.toString(), 1, common.calls.size());
        Settings written = (Settings) common.callsTo("savePasswordResetSetting").get(0).args[0];
        assertTrue(written.isPasswordReset());
        assertEquals(CUSTOMER, written.getCustomerId());
        assertNull(written.getPhoneNumberFormat());

        resource.updatePasswordResetSetting(body(false));
        assertFalse(((Settings) common.callsTo("savePasswordResetSetting").get(1).args[0]).isPasswordReset());
    }

    @Test
    public void theStatementSetsNoOtherColumn() {
        String sql = Fakes.sqlOf(CommonMapper.class, "savePasswordResetSetting")
                .replaceAll("\\s+", " ").trim().toLowerCase();
        assertTrue(sql, sql.startsWith("insert into settings (passwordreset, customerid) values"));
        assertTrue(sql, sql.endsWith(" do update set passwordreset = excluded.passwordreset"));
    }

    @Test
    public void needsTheSettingsPermission() {
        SecurityContext.init(Fakes.user(5, CUSTOMER, "edit_devices"));

        assertEquals(Response.PERMISSION_DENIED().getMessage(),
                resource.updatePasswordResetSetting(body(true)).getMessage());
        assertTrue(common.calls.toString(), common.calls.isEmpty());
    }

    @Test(expected = BadRequestException.class)
    public void aMissingBodyIsABadRequest() {
        SecurityContext.init(Fakes.user(5, CUSTOMER, "settings"));
        resource.updatePasswordResetSetting(null);
    }
}
