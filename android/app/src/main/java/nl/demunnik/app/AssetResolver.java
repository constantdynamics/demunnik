package nl.demunnik.app;

import java.net.URI;
import java.net.URISyntaxException;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Decides which request URL maps to which file in the APK assets (assets/www/...).
 *
 * <p>Pure Java (no Android classes) so it is covered by JVM unit tests. The app has exactly one
 * origin, {@link #ORIGIN}; everything else is refused. Inside that origin only plain paths are
 * served: no "..", no hidden files, no percent-escapes, and only the file types in the MIME map.
 * Anything that does not resolve is a 404 for the caller.
 */
public final class AssetResolver {

    /** Reserved by Android for app-local content; never a real host on the internet. */
    public static final String HOST = "appassets.androidplatform.net";

    public static final String ORIGIN = "https://" + HOST;

    public static final String START_URL = ORIGIN + "/index.html";

    /** Folder inside the APK assets that holds the web build (dist-apk/). */
    public static final String ASSET_DIR = "www";

    private static final int MAX_SEGMENTS = 16;
    private static final int MAX_SEGMENT_LENGTH = 128;

    private static final Map<String, String> MIME_TYPES;
    private static final Set<String> TEXT_TYPES;

    static {
        Map<String, String> m = new HashMap<>();
        m.put("html", "text/html");
        m.put("js", "text/javascript");
        m.put("mjs", "text/javascript");
        m.put("css", "text/css");
        m.put("json", "application/json");
        m.put("webmanifest", "application/manifest+json");
        m.put("svg", "image/svg+xml");
        m.put("png", "image/png");
        m.put("ico", "image/x-icon");
        m.put("woff2", "font/woff2");
        m.put("wav", "audio/wav");
        m.put("txt", "text/plain");
        MIME_TYPES = Collections.unmodifiableMap(m);

        Set<String> t = new HashSet<>();
        Collections.addAll(t, "html", "js", "mjs", "css", "json", "webmanifest", "svg", "txt");
        TEXT_TYPES = Collections.unmodifiableSet(t);
    }

    private AssetResolver() {}

    /** A file to serve: its path inside the APK assets, MIME type and text encoding (or null). */
    public static final class Asset {
        public final String path;
        public final String mimeType;
        /** "utf-8" for text types, null for binary ones. */
        public final String encoding;

        Asset(String path, String mimeType, String encoding) {
            this.path = path;
            this.mimeType = mimeType;
            this.encoding = encoding;
        }
    }

    /**
     * True only for https://appassets.androidplatform.net (optionally :443), with any path.
     * No user info, no other scheme, host or port.
     */
    public static boolean isOwnOrigin(String url) {
        URI uri = parse(url);
        return uri != null && isOwn(uri);
    }

    /**
     * True for blob: and data: URLs: they are made by the page itself and never touch the network
     * or the APK, so the shell leaves them to the WebView.
     */
    public static boolean isInMemory(String url) {
        if (url == null) return false;
        int colon = url.indexOf(':');
        if (colon <= 0) return false;
        String scheme = url.substring(0, colon).toLowerCase(Locale.ROOT);
        return scheme.equals("blob") || scheme.equals("data");
    }

    /** The asset for a request URL, or null (not ours, not a plain path, or not a served type). */
    public static Asset resolve(String url) {
        URI uri = parse(url);
        if (uri == null || !isOwn(uri)) return null;
        String relative = relativePath(uri.getRawPath());
        if (relative == null) return null;
        String ext = extension(relative);
        String mime = ext == null ? null : MIME_TYPES.get(ext);
        if (mime == null) return null;
        return new Asset(ASSET_DIR + "/" + relative, mime, TEXT_TYPES.contains(ext) ? "utf-8" : null);
    }

    /** The MIME type for a file name, or null when the shell does not serve that type. */
    public static String mimeTypeFor(String fileName) {
        String ext = extension(fileName);
        return ext == null ? null : MIME_TYPES.get(ext);
    }

    /**
     * Turns a raw URL path into a path relative to {@link #ASSET_DIR}. "/" and "" become
     * "index.html", "dir/" becomes "dir/index.html". Returns null for anything that is not a
     * plain, safe path: empty segments ("//"), segments that start with a dot (".", "..",
     * ".hidden"), percent-escapes, or characters outside [A-Za-z0-9._-].
     */
    static String relativePath(String rawPath) {
        if (rawPath == null) return null;
        String path = rawPath.isEmpty() ? "/" : rawPath;
        if (path.charAt(0) != '/') return null;
        if (path.endsWith("/")) path = path + "index.html";
        String[] segments = path.substring(1).split("/", -1);
        if (segments.length > MAX_SEGMENTS) return null;
        for (String segment : segments) {
            if (!isSafeSegment(segment)) return null;
        }
        return String.join("/", segments);
    }

    static boolean isSafeSegment(String segment) {
        int n = segment.length();
        if (n == 0 || n > MAX_SEGMENT_LENGTH || segment.charAt(0) == '.') return false;
        for (int i = 0; i < n; i++) {
            char c = segment.charAt(i);
            boolean ok =
                    (c >= 'a' && c <= 'z')
                            || (c >= 'A' && c <= 'Z')
                            || (c >= '0' && c <= '9')
                            || c == '.'
                            || c == '_'
                            || c == '-';
            if (!ok) return false;
        }
        return true;
    }

    private static String extension(String fileName) {
        if (fileName == null) return null;
        int slash = fileName.lastIndexOf('/');
        int dot = fileName.lastIndexOf('.');
        if (dot <= slash + 1 || dot == fileName.length() - 1) return null;
        return fileName.substring(dot + 1).toLowerCase(Locale.ROOT);
    }

    private static boolean isOwn(URI uri) {
        return "https".equalsIgnoreCase(uri.getScheme())
                && uri.getRawUserInfo() == null
                && HOST.equalsIgnoreCase(uri.getHost())
                && (uri.getPort() == -1 || uri.getPort() == 443);
    }

    private static URI parse(String url) {
        if (url == null) return null;
        try {
            URI uri = new URI(url);
            return uri.isOpaque() ? null : uri;
        } catch (URISyntaxException e) {
            return null;
        }
    }
}
