/*
 * Copyright (C) 2026 the MDMesh contributors. Licensed under the Apache License, Version 2.0.
 */
package com.hmdm.persistence;

import com.hmdm.persistence.mapper.UserMapper;
import com.hmdm.security.SecurityContext;
import com.hmdm.testsupport.PgDatabase;
import org.junit.After;
import org.junit.ClassRule;
import org.junit.Test;

import static org.junit.Assert.assertEquals;

/**
 * The password reset policy on real PostgreSQL: saving it changes settings.passwordReset of the caller's customer and
 * leaves every other setting as it was, and a customer without a settings row gets one.
 *
 * <p>Runs when MDMESH_TEST_PG_URL is set ({@link PgDatabase}).</p>
 */
public class SettingsPasswordResetPgTest {

    private static final String OTHERS = "SELECT createNewDevices || '|' || phoneNumberFormat || '|' || "
            + "customPropertyName1 || '|' || passwordLength || '|' || passwordStrength || '|' || idleLogout || '|' || "
            + "language FROM settings WHERE customerId = ";

    @ClassRule
    public static final PgDatabase DB = new PgDatabase("pwreset_it_");

    @After
    public void tearDown() {
        SecurityContext.release();
    }

    private static String reset(int customer) throws Exception {
        return DB.text("SELECT passwordReset::text FROM settings WHERE customerId = " + customer);
    }

    private static void signInAsAdminOf(int customer) throws Exception {
        int admin = DB.user(customer, PgDatabase.ORG_ADMIN, true);
        SecurityContext.init(DB.get(UserMapper.class).findById(admin));
    }

    @Test
    public void savingThePolicyKeepsTheOtherSettings() throws Exception {
        int customer = DB.customer();
        int neighbour = DB.customer();
        for (int c : new int[]{customer, neighbour}) {
            DB.sql("INSERT INTO settings (customerId, createNewDevices, phoneNumberFormat, customPropertyName1, "
                    + "passwordLength, passwordStrength, idleLogout, language) VALUES (" + c + ", true, "
                    + "'+9 (999) 999-99-99', 'Asset tag', 12, 2, 900, 'de')");
        }
        String before = DB.text(OTHERS + customer);
        signInAsAdminOf(customer);

        DB.get(CommonDAO.class).savePasswordResetSetting(true);

        assertEquals("true", reset(customer));
        assertEquals(before, DB.text(OTHERS + customer));
        assertEquals("false", reset(neighbour));

        DB.get(CommonDAO.class).savePasswordResetSetting(false);

        assertEquals("false", reset(customer));
        assertEquals(before, DB.text(OTHERS + customer));
    }

    @Test
    public void aCustomerWithoutSettingsGetsARow() throws Exception {
        int customer = DB.customer();
        signInAsAdminOf(customer);

        DB.get(CommonDAO.class).savePasswordResetSetting(true);

        assertEquals("true", reset(customer));
    }
}
