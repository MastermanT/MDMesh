/*
 * Copyright (C) 2026 the MDMesh contributors. Licensed under the Apache License, Version 2.0.
 */
package com.hmdm.persistence;

import com.hmdm.persistence.mapper.AgentDeviceMapper;
import com.hmdm.persistence.mapper.DeviceMapper;
import com.hmdm.testsupport.Fakes;
import org.junit.Test;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Scanner;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

/**
 * devices.lostAt and devices.lostBy (Lost mode, #268): set and cleared by the console's two actions, read with the
 * device by the check-in and the device page, and listed for the Devices page.
 */
public class LostSqlTest {

    private static String squash(String sql) {
        return sql.replaceAll("\\s+", " ");
    }

    @Test
    public void markingAndClearingTouchOnlyTheLostColumns() {
        assertTrue(squash(Fakes.sqlOf(AgentDeviceMapper.class, "markLost")).contains(
                "UPDATE devices SET lostAt = #{ts}, lostBy = #{by} WHERE number = #{deviceNumber}"));
        assertTrue(squash(Fakes.sqlOf(AgentDeviceMapper.class, "clearLost")).contains(
                "UPDATE devices SET lostAt = NULL, lostBy = NULL WHERE number = #{deviceNumber}"));
    }

    @Test
    public void theDeviceAndTheListReadTheMark() throws Exception {
        String xml;
        try (InputStream in = DeviceMapper.class.getResourceAsStream("DeviceMapper.xml")) {
            assertNotNull("DeviceMapper.xml on the classpath", in);
            xml = squash(new Scanner(in, "UTF-8").useDelimiter("\\A").next());
        }
        String one = xml.substring(xml.indexOf("<sql id=\"deviceWithGroupsSelect\">"));
        one = one.substring(0, one.indexOf(" FROM devices"));
        assertTrue(one, one.contains("devices.lostAt, devices.lostBy"));
        String list = xml.substring(xml.indexOf("<select id=\"getAllDevices\""));
        list = list.substring(0, list.indexOf(" FROM devices"));
        assertTrue(list, list.contains("devices.lostAt, devices.lostBy"));
        String map = xml.substring(xml.indexOf("<resultMap id=\"deviceResult\""));
        map = map.substring(0, map.indexOf("</resultMap>"));
        assertTrue(map, map.contains("<result property=\"lostAt\" column=\"lostAt\"/>"));
        assertTrue(map, map.contains("<result property=\"lostBy\" column=\"lostBy\"/>"));
    }

    @Test
    public void theColumnsAreAddedWithARollback() throws Exception {
        Path p = Paths.get("src/main/resources/liquibase/db.changelog.xml");
        if (!Files.exists(p)) p = Paths.get("server").resolve(p);
        String xml = squash(new String(Files.readAllBytes(p), StandardCharsets.UTF_8));
        int at = xml.indexOf("<changeSet id=\"26.11.29-devices-lost\" author=\"MastermanT\" context=\"common\">");
        assertTrue("changeset", at >= 0);
        String cs = xml.substring(at, xml.indexOf("</changeSet>", at));
        assertTrue(cs, cs.contains("ALTER TABLE devices ADD COLUMN lostAt BIGINT; ALTER TABLE devices ADD COLUMN lostBy VARCHAR(100);"));
        assertTrue(cs, cs.contains("<rollback>ALTER TABLE devices DROP COLUMN lostBy; ALTER TABLE devices DROP COLUMN lostAt;</rollback>"));
        at = xml.indexOf("<changeSet id=\"26.11.29-devices-lostPin\" author=\"MastermanT\" context=\"common\">");
        assertTrue("lostPin changeset", at >= 0);
        cs = xml.substring(at, xml.indexOf("</changeSet>", at));
        assertTrue(cs, cs.contains("<sql>ALTER TABLE devices ADD COLUMN lostPin VARCHAR(12);</sql>"));
        assertTrue(cs, cs.contains("<rollback>ALTER TABLE devices DROP COLUMN lostPin;</rollback>"));
    }

    @Test
    public void thePinIsReadOnlyToRevealIt() throws Exception {
        assertTrue(squash(Fakes.sqlOf(AgentDeviceMapper.class, "setLostPin")).contains(
                "UPDATE devices SET lostPin = #{pin} WHERE number = #{deviceNumber}"));
        assertTrue(squash(Fakes.sqlOf(AgentDeviceMapper.class, "getLostPin")).contains(
                "SELECT lostPin FROM devices WHERE number = #{deviceNumber}"));
        String xml;
        try (InputStream in = DeviceMapper.class.getResourceAsStream("DeviceMapper.xml")) {
            xml = squash(new Scanner(in, "UTF-8").useDelimiter("\\A").next());
        }
        // The device and the list only say whether there is one: the PIN never rides along with a device.
        assertEquals(2, xml.split("\\(devices\\.lostPin IS NOT NULL\\) AS lostPinSet", -1).length - 1);
        assertEquals(2, xml.split("devices\\.lostPin", -1).length - 1);
        assertTrue(xml.contains("<result property=\"lostPinSet\" column=\"lostPinSet\"/>"));
    }
}
