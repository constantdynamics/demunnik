package nl.demunnik.app;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Base64;
import java.util.Random;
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

    private static byte[] decode(String b64) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        long n = Documents.decodeBase64(b64, out);
        assertEquals(out.size(), n);
        return out.toByteArray();
    }

    private static byte[] decode(String b64, int chunkChars) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        Documents.decodeBase64(b64, out, chunkChars);
        return out.toByteArray();
    }

    @Test
    public void base64() throws IOException {
        byte[] hello = "hallo".getBytes(StandardCharsets.UTF_8);
        assertArrayEquals(hello, decode("aGFsbG8="));
        assertArrayEquals(hello, decode("data:application/json;base64,aGFsbG8="));
        assertArrayEquals(new byte[0], decode(""));
        assertThrows(IllegalArgumentException.class, () -> decode(null));
        assertThrows(IllegalArgumentException.class, () -> decode("not base64!"));
        assertThrows(IllegalArgumentException.class, () -> decode("data:text/plain,hallo"));
    }

    @Test
    public void base64InPiecesMatchesTheWholeDecode() throws IOException {
        Random random = new Random(7);
        for (int length : new int[] {0, 1, 2, 3, 4, 5, 47, 48, 49, 50, 1000, 200_000}) {
            byte[] data = new byte[length];
            random.nextBytes(data);
            String b64 = Base64.getEncoder().encodeToString(data);
            String unpadded = Base64.getEncoder().withoutPadding().encodeToString(data);
            for (int chunk : new int[] {4, 8, 64, 1024, Documents.DECODE_CHUNK_CHARS}) {
                assertArrayEquals("length " + length + ", chunk " + chunk, data, decode(b64, chunk));
                assertArrayEquals(data, decode(unpadded, chunk));
                assertArrayEquals(data, decode("data:application/json;base64," + b64, chunk));
            }
            assertArrayEquals(data, decode(b64));
        }
    }

    @Test
    public void base64InPiecesRejectsWhatTheWholeDecodeRejects() {
        // Padding in the middle would decode piece by piece, but is not valid base64.
        assertThrows(IllegalArgumentException.class, () -> decode("QQ==QQ==", 4));
        assertThrows(IllegalArgumentException.class, () -> decode("QUJD" + "QQ==" + "QUJD", 4));
        // A bad character or a dangling last character anywhere, also after many good pieces.
        assertThrows(IllegalArgumentException.class, () -> decode("QUJDQUJD!UJD", 4));
        assertThrows(IllegalArgumentException.class, () -> decode("QUJDQUJDQ", 4));
        // Chunk sizes that would split a 4-character group are refused.
        assertThrows(IllegalArgumentException.class, () -> decode("QUJD", 6));
        assertThrows(IllegalArgumentException.class, () -> decode("QUJD", 0));
    }
}
