package nl.demunnik.app;

import java.util.ArrayList;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Pure-Java helpers for the system document pickers (open and "save as"), unit-tested on the
 * JVM. Everything that comes from the web page is treated as untrusted input here.
 */
public final class Documents {

    static final String ANY_TYPE = "*/*";
    static final String FALLBACK_MIME = "application/octet-stream";
    static final String FALLBACK_NAME = "demunnik-bestand";
    static final int MAX_NAME_LENGTH = 120;

    private static final Pattern MIME =
            Pattern.compile("[a-z0-9][a-z0-9!#$&^_.+-]{0,63}/[a-z0-9*][a-z0-9!#$&^_.+*-]{0,126}");

    private Documents() {}

    /**
     * MIME types for ACTION_OPEN_DOCUMENT from an input's accept list. Document providers report
     * unreliable types for files like .json, .mid, .musicxml or .mxl, so as soon as the list names a
     * file extension (or nothing at all) the picker shows every file and the web app checks the
     * content itself. Only a list of real MIME types ("audio/*") narrows the picker.
     */
    public static String[] openTypes(String[] accept) {
        List<String> types = new ArrayList<>();
        if (accept != null) {
            for (String raw : accept) {
                if (raw == null) continue;
                for (String part : raw.split(",")) {
                    String t = part.trim().toLowerCase(Locale.ROOT);
                    if (t.isEmpty()) continue;
                    if (t.startsWith(".") || t.equals(ANY_TYPE) || !MIME.matcher(t).matches()) {
                        return new String[] {ANY_TYPE};
                    }
                    if (!types.contains(t)) types.add(t);
                }
            }
        }
        if (types.isEmpty()) return new String[] {ANY_TYPE};
        return types.toArray(new String[0]);
    }

    /** A MIME type for the "save as" dialog; anything malformed becomes application/octet-stream. */
    public static String safeMimeType(String mimeType) {
        if (mimeType == null) return FALLBACK_MIME;
        String t = mimeType.trim().toLowerCase(Locale.ROOT);
        int semicolon = t.indexOf(';');
        if (semicolon >= 0) t = t.substring(0, semicolon).trim();
        if (t.indexOf('*') >= 0 || !MIME.matcher(t).matches()) return FALLBACK_MIME;
        return t;
    }

    /**
     * A suggested file name for the "save as" dialog: no folders, no control or reserved
     * characters, no leading dots, at most {@link #MAX_NAME_LENGTH} characters (the extension is
     * kept when shortening).
     */
    public static String safeFileName(String fileName) {
        if (fileName == null) return FALLBACK_NAME;
        String name = fileName;
        int cut = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
        if (cut >= 0) name = name.substring(cut + 1);
        StringBuilder sb = new StringBuilder(name.length());
        for (int i = 0; i < name.length(); i++) {
            char c = name.charAt(i);
            boolean bad = c < 0x20 || c == 0x7f || "<>:\"|?*".indexOf(c) >= 0;
            sb.append(bad ? '_' : c);
        }
        String out = sb.toString().trim();
        while (out.startsWith(".")) out = out.substring(1);
        out = out.trim();
        if (out.isEmpty()) return FALLBACK_NAME;
        if (out.length() > MAX_NAME_LENGTH) {
            int dot = out.lastIndexOf('.');
            String ext = dot > 0 && out.length() - dot <= 16 ? out.substring(dot) : "";
            out = out.substring(0, MAX_NAME_LENGTH - ext.length()) + ext;
        }
        return out;
    }

    /**
     * Decodes the base64 the web page sends (plain base64, or a data: URL). Throws
     * IllegalArgumentException for anything that is not valid base64.
     */
    public static byte[] decodeBase64(String data) {
        if (data == null) throw new IllegalArgumentException("no data");
        String b64 = data;
        if (b64.startsWith("data:")) {
            int comma = b64.indexOf(',');
            if (comma < 0 || !b64.substring(0, comma).endsWith(";base64")) {
                throw new IllegalArgumentException("not a base64 data URL");
            }
            b64 = b64.substring(comma + 1);
        }
        return Base64.getDecoder().decode(b64);
    }
}
