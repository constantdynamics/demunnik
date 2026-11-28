package nl.demunnik.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;
import org.junit.Assume;
import org.junit.Test;

public class AssetResolverTest {

    private static final String O = AssetResolver.ORIGIN;

    private static String path(String url) {
        AssetResolver.Asset a = AssetResolver.resolve(url);
        return a == null ? null : a.path;
    }

    // ------------------------------------------------------------ origin

    @Test
    public void ownOriginOnly() {
        assertTrue(AssetResolver.isOwnOrigin(O));
        assertTrue(AssetResolver.isOwnOrigin(O + "/"));
        assertTrue(AssetResolver.isOwnOrigin(O + "/index.html#/oefen"));
        assertTrue(AssetResolver.isOwnOrigin("https://APPASSETS.androidplatform.net/x.js"));
        assertTrue(AssetResolver.isOwnOrigin("https://appassets.androidplatform.net:443/"));

        assertFalse(AssetResolver.isOwnOrigin("http://appassets.androidplatform.net/"));
        assertFalse(AssetResolver.isOwnOrigin("https://appassets.androidplatform.net:8443/"));
        assertFalse(AssetResolver.isOwnOrigin("https://appassets.androidplatform.net.evil.example/"));
        assertFalse(AssetResolver.isOwnOrigin("https://evil.example/?u=https://appassets.androidplatform.net/"));
        assertFalse(AssetResolver.isOwnOrigin("https://user@appassets.androidplatform.net/"));
        assertFalse(AssetResolver.isOwnOrigin("https://evil.example@appassets.androidplatform.net/"));
        assertFalse(AssetResolver.isOwnOrigin("https://androidplatform.net/"));
        assertFalse(AssetResolver.isOwnOrigin("file:///android_asset/www/index.html"));
        assertFalse(AssetResolver.isOwnOrigin("content://nl.demunnik.app/x"));
        assertFalse(AssetResolver.isOwnOrigin("javascript:alert(1)"));
        assertFalse(AssetResolver.isOwnOrigin("data:text/html,hi"));
        assertFalse(AssetResolver.isOwnOrigin("blob:https://appassets.androidplatform.net/1234"));
        assertFalse(AssetResolver.isOwnOrigin("intent://x#Intent;end"));
        assertFalse(AssetResolver.isOwnOrigin("mailto:a@b.c"));
        assertFalse(AssetResolver.isOwnOrigin("null"));
        assertFalse(AssetResolver.isOwnOrigin(""));
        assertFalse(AssetResolver.isOwnOrigin(null));
        assertFalse(AssetResolver.isOwnOrigin("https://appassets.androidplatform.net/a b"));
    }

    @Test
    public void inMemoryUrls() {
        assertTrue(AssetResolver.isInMemory("blob:https://appassets.androidplatform.net/1b2c"));
        assertTrue(AssetResolver.isInMemory("BLOB:https://appassets.androidplatform.net/1b2c"));
        assertTrue(AssetResolver.isInMemory("data:audio/wav;base64,UklGRg=="));
        assertFalse(AssetResolver.isInMemory(O + "/index.html"));
        assertFalse(AssetResolver.isInMemory("https://example.com/blob:x"));
        assertFalse(AssetResolver.isInMemory("file:///data/data/x"));
        assertFalse(AssetResolver.isInMemory("javascript:alert(1)"));
        assertFalse(AssetResolver.isInMemory(":blob"));
        assertFalse(AssetResolver.isInMemory("blob"));
        assertFalse(AssetResolver.isInMemory(null));
    }

    @Test
    public void otherOriginsNeverResolve() {
        assertNull(AssetResolver.resolve("https://example.com/index.html"));
        assertNull(AssetResolver.resolve("http://appassets.androidplatform.net/index.html"));
        assertNull(AssetResolver.resolve("file:///android_asset/www/index.html"));
    }

    // ------------------------------------------------------------ paths

    @Test
    public void rootAndIndex() {
        assertEquals("www/index.html", path(O));
        assertEquals("www/index.html", path(O + "/"));
        assertEquals("www/index.html", path(O + "/index.html"));
        assertEquals("www/index.html", path(O + "/index.html?x=1#/lied/3"));
        assertEquals("www/assets/index.html", path(O + "/assets/"));
    }

    @Test
    public void viteBuildFiles() {
        assertEquals("www/assets/index-B1x_9-aZ.js", path(O + "/assets/index-B1x_9-aZ.js"));
        assertEquals("www/assets/pitch.worker-Ab12.js", path(O + "/assets/pitch.worker-Ab12.js"));
        assertEquals(
                "www/assets/capture.worklet-Cd34.js", path(O + "/assets/capture.worklet-Cd34.js"));
        assertEquals("www/assets/index-x.css", path(O + "/assets/index-x.css?v=2"));
        assertEquals("www/favicon.svg", path(O + "/favicon.svg"));
    }

    @Test
    public void noTraversalOrHiddenFiles() {
        assertNull(path(O + "/../index.html"));
        assertNull(path(O + "/assets/../index.html"));
        assertNull(path(O + "/assets/./index.js"));
        assertNull(path(O + "/./index.html"));
        assertNull(path(O + "/.."));
        assertNull(path(O + "/.hidden.js"));
        assertNull(path(O + "/assets/.env.json"));
        assertNull(AssetResolver.relativePath("/../x.js"));
        assertNull(AssetResolver.relativePath("/a/../../x.js"));
        assertNull(AssetResolver.relativePath("/a/.."));
        assertNull(AssetResolver.relativePath("x.js"));
        assertNull(AssetResolver.relativePath(null));
    }

    @Test
    public void noEscapesOrOddCharacters() {
        assertNull(path(O + "/%2e%2e/index.html"));
        assertNull(path(O + "/assets/%2E%2E/index.html"));
        assertNull(path(O + "/assets%2Findex.js"));
        assertNull(path(O + "/assets%5Cindex.js"));
        assertNull(path(O + "/index.html%00.js"));
        assertNull(path(O + "/a%20b.js"));
        assertNull(path(O + "/caf%C3%A9.js"));
        assertNull(AssetResolver.relativePath("/a\\b.js"));
        assertNull(AssetResolver.relativePath("/a:b.js"));
        assertNull(AssetResolver.relativePath("/ä.js"));
    }

    @Test
    public void noEmptySegments() {
        assertNull(path(O + "//index.html"));
        assertNull(path(O + "/assets//index.js"));
        assertNull(AssetResolver.relativePath("//"));
    }

    @Test
    public void limits() {
        StringBuilder deep = new StringBuilder();
        for (int i = 0; i < 17; i++) deep.append("/d");
        assertNull(AssetResolver.relativePath(deep + ".js"));
        StringBuilder longName = new StringBuilder("/");
        for (int i = 0; i < 130; i++) longName.append('a');
        assertNull(AssetResolver.relativePath(longName + ".js"));
    }

    // ------------------------------------------------------------ MIME types and 404

    @Test
    public void mimeTypes() {
        assertEquals("text/html", AssetResolver.mimeTypeFor("index.html"));
        assertEquals("text/javascript", AssetResolver.mimeTypeFor("a.js"));
        assertEquals("text/javascript", AssetResolver.mimeTypeFor("a.mjs"));
        assertEquals("text/css", AssetResolver.mimeTypeFor("a.css"));
        assertEquals("application/json", AssetResolver.mimeTypeFor("a.json"));
        assertEquals("application/manifest+json", AssetResolver.mimeTypeFor("manifest.webmanifest"));
        assertEquals("image/svg+xml", AssetResolver.mimeTypeFor("favicon.svg"));
        assertEquals("image/png", AssetResolver.mimeTypeFor("icon-192.png"));
        assertEquals("image/x-icon", AssetResolver.mimeTypeFor("favicon.ico"));
        assertEquals("font/woff2", AssetResolver.mimeTypeFor("font.woff2"));
        assertEquals("audio/wav", AssetResolver.mimeTypeFor("a.wav"));
        assertEquals("text/plain", AssetResolver.mimeTypeFor("robots.txt"));
        assertEquals("text/javascript", AssetResolver.mimeTypeFor("A.JS"));
    }

    @Test
    public void encodings() {
        assertEquals("utf-8", AssetResolver.resolve(O + "/index.html").encoding);
        assertEquals("utf-8", AssetResolver.resolve(O + "/a.js").encoding);
        assertEquals("utf-8", AssetResolver.resolve(O + "/a.svg").encoding);
        assertNull(AssetResolver.resolve(O + "/a.png").encoding);
        assertNull(AssetResolver.resolve(O + "/a.woff2").encoding);
        assertNull(AssetResolver.resolve(O + "/a.wav").encoding);
    }

    @Test
    public void unknownTypesAre404() {
        assertNull(AssetResolver.mimeTypeFor("a.exe"));
        assertNull(AssetResolver.mimeTypeFor("a.map"));
        assertNull(AssetResolver.mimeTypeFor("README"));
        assertNull(AssetResolver.mimeTypeFor("a."));
        assertNull(AssetResolver.mimeTypeFor("dir.d/file"));
        assertNull(AssetResolver.mimeTypeFor(null));
        assertNull(path(O + "/assets/a.exe"));
        assertNull(path(O + "/assets/a.js.map"));
        assertNull(path(O + "/assets/noext"));
        assertNull(path(O + "/apk.apk"));
    }

    // ------------------------------------------------------------ the real web build

    /**
     * Every file in the copied web build (app/src/main/assets/www, from `npm run apk:assets`) must
     * be servable, or the app would get a 404 for it. Skipped when the assets are not copied yet.
     */
    @Test
    public void everyFileOfTheWebBuildIsServed() throws IOException {
        Path www = new File("src/main/assets/www").toPath();
        Assume.assumeTrue("web assets not copied yet", Files.isRegularFile(www.resolve("index.html")));
        List<String> problems = new ArrayList<>();
        int count = 0;
        try (Stream<Path> files = Files.walk(www)) {
            for (Path p : (Iterable<Path>) files.filter(Files::isRegularFile)::iterator) {
                count++;
                String rel = www.relativize(p).toString().replace(File.separatorChar, '/');
                AssetResolver.Asset a = AssetResolver.resolve(O + "/" + rel);
                if (a == null) {
                    problems.add(rel);
                } else {
                    assertEquals(AssetResolver.ASSET_DIR + "/" + rel, a.path);
                }
            }
        }
        assertTrue("no files found", count > 0);
        assertTrue("not servable: " + problems, problems.isEmpty());
        assertNotNull(AssetResolver.resolve(AssetResolver.START_URL));
    }
}
