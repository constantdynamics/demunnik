package nl.demunnik.app;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import java.nio.charset.StandardCharsets;
import org.junit.Test;

public class DocumentsTest {

    // ------------------------------------------------------------ open picker types

    @Test
    public void extensionsShowAllFiles() {
        // Settings.tsx, NewSong.tsx and the dev panel name extensions: never hide a usable file.
        assertArrayEquals(new String[] {"*/*"}, Documents.openTypes(new String[] {"application/json", ".json"}));
        assertArrayEquals(
                new String[] {"*/*"},
                Documents.openTypes(new String[] {".mid,.midi,.musicxml,.xml,.mxl,audio/midi"}));
        assertArrayEquals(new String[] {"*/*"}, Documents.openTypes(new String[] {".wav", "audio/wav"}));
    }

    @Test
    public void mimeTypesNarrowThePicker() {
        assertArrayEquals(new String[] {"audio/*"}, Documents.openTypes(new String[] {"audio/*"}));
        assertArrayEquals(
                new String[] {"audio/wav", "audio/midi"},
                Documents.openTypes(new String[] {" Audio/WAV ", "audio/midi", "audio/wav"}));
    }

    @Test
    public void nothingOrJunkShowsAllFiles() {
        assertArrayEquals(new String[] {"*/*"}, Documents.openTypes(null));
        assertArrayEquals(new String[] {"*/*"}, Documents.openTypes(new String[0]));
        assertArrayEquals(new String[] {"*/*"}, Documents.openTypes(new String[] {""}));
        assertArrayEquals(new String[] {"*/*"}, Documents.openTypes(new String[] {"*/*"}));
        assertArrayEquals(new String[] {"*/*"}, Documents.openTypes(new String[] {"audio"}));
    }

    // ------------------------------------------------------------ save: MIME type

    @Test
    public void mimeForSaving() {
        assertEquals("application/json", Documents.safeMimeType("application/json"));
        assertEquals("application/json", Documents.safeMimeType(" Application/JSON; charset=utf-8"));
        assertEquals("audio/wav", Documents.safeMimeType("audio/wav"));
        assertEquals("application/octet-stream", Documents.safeMimeType(""));
        assertEquals("application/octet-stream", Documents.safeMimeType(null));
        assertEquals("application/octet-stream", Documents.safeMimeType("*/*"));
        assertEquals("application/octet-stream", Documents.safeMimeType("audio/*"));
        assertEquals("application/octet-stream", Documents.safeMimeType("text/html\n<x>"));
        assertEquals("application/octet-stream", Documents.safeMimeType("nope"));
    }

    // ------------------------------------------------------------ save: file name

    @Test
    public void fileNames() {
        assertEquals(
                "demunnik-backup-2026-11-28.json",
                Documents.safeFileName("demunnik-backup-2026-11-28.json"));
        assertEquals("Mijn lied – take 2.wav", Documents.safeFileName("Mijn lied – take 2.wav"));
        assertEquals("passwd", Documents.safeFileName("../../etc/passwd"));
        assertEquals("b.json", Documents.safeFileName("a\\b.json"));
        assertEquals("a_b_c_.json", Documents.safeFileName("a:b*c?.json"));
        assertEquals("x_y.txt", Documents.safeFileName("x\ny.txt"));
        assertEquals("env", Documents.safeFileName(".env"));
        assertEquals(Documents.FALLBACK_NAME, Documents.safeFileName("..."));
        assertEquals(Documents.FALLBACK_NAME, Documents.safeFileName("  "));
        assertEquals(Documents.FALLBACK_NAME, Documents.safeFileName(null));
        assertEquals(Documents.FALLBACK_NAME, Documents.safeFileName("dir/"));
    }

    @Test
    public void longNamesKeepTheirExtension() {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < 300; i++) sb.append('a');
        String name = Documents.safeFileName(sb + ".json");
        assertEquals(Documents.MAX_NAME_LENGTH, name.length());
        assertTrue(name.endsWith(".json"));
    }

    // ------------------------------------------------------------ save: base64

    @Test
    public void base64() {
        byte[] hello = "hallo".getBytes(StandardCharsets.UTF_8);
        assertArrayEquals(hello, Documents.decodeBase64("aGFsbG8="));
        assertArrayEquals(hello, Documents.decodeBase64("data:application/json;base64,aGFsbG8="));
        assertArrayEquals(new byte[0], Documents.decodeBase64(""));
        assertThrows(IllegalArgumentException.class, () -> Documents.decodeBase64(null));
        assertThrows(IllegalArgumentException.class, () -> Documents.decodeBase64("not base64!"));
        assertThrows(IllegalArgumentException.class, () -> Documents.decodeBase64("data:text/plain,hallo"));
    }
}
