package nl.demunnik.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.annotation.TargetApi;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.res.AssetManager;
import android.graphics.Insets;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.DocumentsContract;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.ServiceWorkerWebSettings;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * The whole app: one WebView that shows the web build from the APK assets at
 * https://appassets.androidplatform.net/. No network (the APK has no INTERNET permission and every
 * other origin is refused here), the microphone only after the user allows it, files only through
 * the system pickers.
 */
public final class MainActivity extends Activity {

    private static final String BRIDGE_NAME = "DeMunnikAndroid";
    private static final int REQUEST_MIC = 1;
    private static final int REQUEST_OPEN_FILE = 2;
    private static final int REQUEST_SAVE_FILE = 3;
    private static final String STATE_PENDING_SAVE = "nl.demunnik.app.pendingSave";

    private FrameLayout root;
    private WebView webView;
    private AssetManager assets;

    /** UI-thread state for the system dialogs that are open right now. */
    private PermissionRequest pendingMic;
    private ValueCallback<Uri[]> pendingOpen;
    /**
     * The decoded file waiting for the "save as" dialog, in the app's cache dir. Only its name is
     * kept in the saved state, so the save survives a recreated activity (dark mode, font size)
     * and a killed process while the dialog is open.
     */
    private File pendingSave;
    private Object backCallback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        assets = getAssets();
        pendingSave = restorePendingSave(savedInstanceState);
        // Volume keys set the media volume, also when nothing is playing yet.
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        // Remote debugging (chrome://inspect) only in a debug build, never in the release.
        WebView.setWebContentsDebuggingEnabled(
                (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0);

        layoutEdgeToEdge();
        root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.app_bg));
        applySystemBarInsets(root);
        webView = new WebView(this);
        webView.setBackgroundColor(getColor(R.color.app_bg));
        root.addView(
                webView,
                new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);

        configure(webView.getSettings());
        refuseServiceWorkers();
        webView.setWebViewClient(new ShellWebViewClient());
        webView.setWebChromeClient(new ShellChromeClient());
        webView.addJavascriptInterface(new Bridge(getApplicationContext()), BRIDGE_NAME);
        registerBackCallback();

        if (savedInstanceState == null || webView.restoreState(savedInstanceState) == null) {
            webView.loadUrl(AssetResolver.START_URL);
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configure(WebSettings s) {
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        // No INTERNET permission, so this is already the case; stated explicitly anyway.
        s.setBlockNetworkLoads(true);
        s.setSafeBrowsingEnabled(false);
        s.setGeolocationEnabled(false);
        s.setSupportMultipleWindows(false);
        s.setJavaScriptCanOpenWindowsAutomatically(false);
        // Pinch zoom stays possible (accessibility), without the old on-screen zoom buttons.
        s.setSupportZoom(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        // Follow the phone's font size, like Chrome does.
        s.setTextZoom(Math.round(100f * getResources().getConfiguration().fontScale));
    }

    /** The APK has no service worker: every service-worker fetch is refused. */
    private void refuseServiceWorkers() {
        ServiceWorkerController controller = ServiceWorkerController.getInstance();
        ServiceWorkerWebSettings sw = controller.getServiceWorkerWebSettings();
        sw.setAllowContentAccess(false);
        sw.setAllowFileAccess(false);
        sw.setBlockNetworkLoads(true);
        controller.setServiceWorkerClient(
                new ServiceWorkerClient() {
                    @Override
                    public WebResourceResponse shouldInterceptRequest(WebResourceRequest request) {
                        return emptyResponse(404, "Not Found");
                    }
                });
    }

    /**
     * Android 11-14: the same edge-to-edge layout that Android 15+ enforces, so the insets below
     * (system bars, notch, keyboard) are handled one way from Android 11 on. Android 8-10 keep the
     * classic layout, where the system itself keeps the page clear of the bars and the keyboard.
     */
    @SuppressWarnings("deprecation") // deprecated in Android 15 only because it is the default there
    private void layoutEdgeToEdge() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                && Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) {
            getWindow().setDecorFitsSystemWindows(false);
        }
    }

    /** Keeps the page out from under the status bar, navigation bar, notch and keyboard. */
    private static void applySystemBarInsets(View view) {
        view.setOnApplyWindowInsetsListener(
                (v, insets) -> {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        Insets i =
                                insets.getInsets(
                                        WindowInsets.Type.systemBars()
                                                | WindowInsets.Type.displayCutout()
                                                | WindowInsets.Type.ime());
                        v.setPadding(i.left, i.top, i.right, i.bottom);
                        return WindowInsets.CONSUMED;
                    }
                    return legacyInsets(v, insets);
                });
    }

    @SuppressWarnings("deprecation")
    private static WindowInsets legacyInsets(View v, WindowInsets insets) {
        v.setPadding(
                insets.getSystemWindowInsetLeft(),
                insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(),
                insets.getSystemWindowInsetBottom());
        return insets.consumeSystemWindowInsets();
    }

    // ---------------------------------------------------------------- lifecycle

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) webView.onResume();
    }

    @Override
    protected void onPause() {
        if (webView != null) webView.onPause();
        super.onPause();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        if (webView != null) webView.saveState(outState);
        if (pendingSave != null) outState.putString(STATE_PENDING_SAVE, pendingSave.getName());
    }

    @Override
    protected void onDestroy() {
        if (pendingMic != null) {
            pendingMic.deny();
            pendingMic = null;
        }
        if (pendingOpen != null) {
            pendingOpen.onReceiveValue(null);
            pendingOpen = null;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && backCallback != null) {
            Api33.unregisterBack(this, backCallback);
            backCallback = null;
        }
        destroyWebView();
        super.onDestroy();
    }

    private void destroyWebView() {
        if (webView == null) return;
        root.removeView(webView);
        webView.destroy();
        webView = null;
    }

    // ---------------------------------------------------------------- back button

    private void registerBackCallback() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            backCallback = Api33.registerBack(this, this::goBackOrFinish);
        }
    }

    /** Android 12 and older (from 13 on the OnBackInvokedCallback handles it). */
    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        goBackOrFinish();
    }

    private void goBackOrFinish() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            finish();
        }
    }

    // ---------------------------------------------------------------- results

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode != REQUEST_MIC) return;
        PermissionRequest request = pendingMic;
        pendingMic = null;
        boolean granted = results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED;
        if (granted) {
            if (request != null) grantMicrophone(request);
            return;
        }
        if (request != null) request.deny();
        // Denied for good ("niet meer vragen", or twice on Android 11+): say where to switch it on.
        if (!shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO)) {
            toast(R.string.mic_blocked, Toast.LENGTH_LONG);
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQUEST_OPEN_FILE) {
            finishOpen(resultCode, data);
        } else if (requestCode == REQUEST_SAVE_FILE) {
            finishSave(resultCode, data);
        }
    }

    // ---------------------------------------------------------------- microphone

    private void onMicrophoneRequest(PermissionRequest request) {
        if (!isAudioOnly(request.getResources())
                || !AssetResolver.isOwnOrigin(String.valueOf(request.getOrigin()))) {
            request.deny();
            return;
        }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED) {
            grantMicrophone(request);
            return;
        }
        boolean alreadyAsking = pendingMic != null;
        if (alreadyAsking) pendingMic.deny();
        pendingMic = request;
        if (alreadyAsking) return; // the dialog that is already open answers this request too
        if (shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO)) {
            new AlertDialog.Builder(this)
                    .setTitle(R.string.mic_rationale_title)
                    .setMessage(R.string.mic_rationale)
                    .setPositiveButton(R.string.mic_continue, (d, w) -> askMicrophone())
                    .setNegativeButton(R.string.mic_not_now, (d, w) -> denyPendingMic())
                    .setOnCancelListener(d -> denyPendingMic())
                    .show();
        } else {
            askMicrophone();
        }
    }

    private void askMicrophone() {
        requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, REQUEST_MIC);
    }

    private void denyPendingMic() {
        if (pendingMic != null) {
            pendingMic.deny();
            pendingMic = null;
        }
    }

    private static boolean isAudioOnly(String[] resources) {
        if (resources == null || resources.length == 0) return false;
        for (String r : resources) {
            if (!PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(r)) return false;
        }
        return true;
    }

    private static void grantMicrophone(PermissionRequest request) {
        request.grant(new String[] {PermissionRequest.RESOURCE_AUDIO_CAPTURE});
    }

    // ---------------------------------------------------------------- open a file

    private boolean openFiles(
            ValueCallback<Uri[]> callback, WebChromeClient.FileChooserParams params) {
        if (pendingOpen != null) pendingOpen.onReceiveValue(null);
        pendingOpen = callback;
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        String[] types = Documents.openTypes(params.getAcceptTypes());
        if (types.length == 1) {
            intent.setType(types[0]);
        } else {
            intent.setType(Documents.ANY_TYPE);
            intent.putExtra(Intent.EXTRA_MIME_TYPES, types);
        }
        if (params.getMode() == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) {
            intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        }
        try {
            startActivityForResult(intent, REQUEST_OPEN_FILE);
        } catch (ActivityNotFoundException e) {
            pendingOpen = null;
            callback.onReceiveValue(null);
            toast(R.string.no_file_app, Toast.LENGTH_LONG);
        }
        return true;
    }

    private void finishOpen(int resultCode, Intent data) {
        ValueCallback<Uri[]> callback = pendingOpen;
        pendingOpen = null;
        if (callback == null) return;
        Uri[] result = null;
        if (resultCode == RESULT_OK && data != null) {
            ClipData clip = data.getClipData();
            if (clip != null && clip.getItemCount() > 0) {
                result = new Uri[clip.getItemCount()];
                for (int i = 0; i < result.length; i++) result[i] = clip.getItemAt(i).getUri();
            } else if (data.getData() != null) {
                result = new Uri[] {data.getData()};
            }
        }
        callback.onReceiveValue(result);
    }

    // ---------------------------------------------------------------- save a file

    /** Where a file to save waits for the "save as" dialog (private, never backed up). */
    private File saveDir() {
        return new File(getCacheDir(), "save");
    }

    /**
     * The file a recreated activity still has to save, if any. Everything else in the save dir is
     * left over from an app that was closed with the dialog open, and is removed.
     */
    private File restorePendingSave(Bundle state) {
        String name = state == null ? null : state.getString(STATE_PENDING_SAVE);
        File keep = null;
        File[] files = saveDir().listFiles();
        if (files != null) {
            for (File f : files) {
                if (name != null && f.getName().equals(name) && f.isFile()) {
                    keep = f;
                } else {
                    discard(f);
                }
            }
        }
        return keep;
    }

    /**
     * Decodes the page's base64 into a new file in the save dir, a piece at a time, so the bytes
     * never sit in memory as a whole. Returns null (and leaves nothing behind) when that fails.
     */
    private File stageSave(String base64Data) {
        File f = null;
        try {
            File dir = saveDir();
            if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("no save dir");
            f = File.createTempFile("save-", ".part", dir);
            try (OutputStream out = new FileOutputStream(f)) {
                Documents.decodeBase64(base64Data, out); // writes 48 KiB pieces
            }
            return f;
        } catch (IOException | IllegalArgumentException | OutOfMemoryError e) {
            discard(f);
            return null;
        }
    }

    private void startSave(String fileName, String mimeType, File staged) {
        if (pendingSave != null || isFinishing() || isDestroyed()) {
            // A "save as" dialog is already open (or the app is closing): say so, never drop it.
            discard(staged);
            toast(R.string.not_saved, Toast.LENGTH_SHORT);
            return;
        }
        pendingSave = staged;
        Intent intent =
                new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType(mimeType)
                        .putExtra(Intent.EXTRA_TITLE, fileName);
        try {
            startActivityForResult(intent, REQUEST_SAVE_FILE);
        } catch (RuntimeException e) { // ActivityNotFoundException, or a refused intent
            pendingSave = null;
            discard(staged);
            toast(R.string.no_file_app, Toast.LENGTH_LONG);
        }
    }

    private void finishSave(int resultCode, Intent data) {
        File staged = pendingSave;
        pendingSave = null;
        Uri uri = resultCode == RESULT_OK && data != null ? data.getData() : null;
        if (uri == null) {
            discard(staged);
            toast(R.string.not_saved, Toast.LENGTH_SHORT);
            return;
        }
        ContentResolver resolver = getContentResolver();
        Context app = getApplicationContext();
        new Thread(
                        () -> {
                            // No staged file (the system cleared the cache, or the saved state
                            // was lost): the dialog has already created an empty document, which
                            // must not stay behind looking like a backup.
                            boolean ok = staged != null && copy(staged, resolver, uri);
                            if (!ok) deleteDocument(resolver, uri);
                            discard(staged);
                            runOnUiThread(
                                    () ->
                                            Toast.makeText(
                                                            app,
                                                            ok ? R.string.saved : R.string.not_saved,
                                                            Toast.LENGTH_SHORT)
                                                    .show());
                        },
                        "demunnik-save")
                .start();
    }

    private static boolean copy(File from, ContentResolver resolver, Uri uri) {
        if (!from.isFile()) return false;
        try (InputStream in = new FileInputStream(from);
                OutputStream out = resolver.openOutputStream(uri, "w")) {
            if (out == null) throw new IOException("no output stream");
            byte[] buffer = new byte[64 * 1024];
            for (int n; (n = in.read(buffer)) > 0; ) out.write(buffer, 0, n);
            return true;
        } catch (IOException | RuntimeException e) {
            return false;
        }
    }

    /** No empty or half-written file left behind. */
    private static void deleteDocument(ContentResolver resolver, Uri uri) {
        try {
            DocumentsContract.deleteDocument(resolver, uri);
        } catch (IOException | RuntimeException ignored) {
            // The provider may not allow it; the toast still says it was not saved.
        }
    }

    /** Removes a staged file. Should that fail, the next fresh start clears the save dir. */
    private static void discard(File staged) {
        if (staged != null) staged.delete();
    }

    // ---------------------------------------------------------------- serving the assets

    private WebResourceResponse serve(WebResourceRequest request) {
        String url = request.getUrl().toString();
        // blob: and data: live in the page's memory (recordings, generated audio): let them through.
        if (AssetResolver.isInMemory(url)) return null;
        if (!AssetResolver.isOwnOrigin(url)) return emptyResponse(403, "Forbidden");
        if (!"GET".equalsIgnoreCase(request.getMethod())) {
            return emptyResponse(405, "Method Not Allowed");
        }
        AssetResolver.Asset asset = AssetResolver.resolve(url);
        if (asset == null) return emptyResponse(404, "Not Found");
        try {
            InputStream in = assets.open(asset.path, AssetManager.ACCESS_STREAMING);
            return new WebResourceResponse(
                    asset.mimeType, asset.encoding, 200, "OK", headers(), in);
        } catch (IOException e) {
            return emptyResponse(404, "Not Found");
        }
    }

    private static WebResourceResponse emptyResponse(int status, String reason) {
        return new WebResourceResponse(
                "text/plain", "utf-8", status, reason, headers(), new ByteArrayInputStream(new byte[0]));
    }

    private static Map<String, String> headers() {
        Map<String, String> h = new HashMap<>();
        h.put("Cache-Control", "no-cache");
        h.put("X-Content-Type-Options", "nosniff");
        return h;
    }

    private void toast(int text, int duration) {
        Toast.makeText(getApplicationContext(), text, duration).show();
    }

    // ---------------------------------------------------------------- WebView clients

    private final class ShellWebViewClient extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            return serve(request);
        }

        /** Navigation stays inside the app; links to anywhere else simply do nothing. */
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return !AssetResolver.isOwnOrigin(request.getUrl().toString());
        }

        /** The page process crashed or was killed for memory: start again instead of crashing. */
        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            if (view == webView) {
                destroyWebView();
                recreate();
            }
            return true;
        }
    }

    private final class ShellChromeClient extends WebChromeClient {
        @Override
        public void onPermissionRequest(PermissionRequest request) {
            onMicrophoneRequest(request);
        }

        @Override
        public void onPermissionRequestCanceled(PermissionRequest request) {
            if (request == pendingMic) pendingMic = null;
        }

        @Override
        public void onGeolocationPermissionsShowPrompt(
                String origin, GeolocationPermissions.Callback callback) {
            callback.invoke(origin, false, false);
        }

        @Override
        public boolean onShowFileChooser(
                WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            return openFiles(callback, params);
        }
    }

    // ---------------------------------------------------------------- JavaScript bridge

    /**
     * window.DeMunnikAndroid. Only these three methods are visible to JavaScript (Android exposes
     * nothing without @JavascriptInterface). They run on a WebView background thread.
     */
    private final class Bridge {
        private final Context app;

        Bridge(Context app) {
            this.app = app;
        }

        @JavascriptInterface
        public void saveFile(String fileName, String mimeType, String base64Data) {
            File staged = stageSave(base64Data);
            if (staged == null) {
                runOnUiThread(
                        () -> Toast.makeText(app, R.string.not_saved, Toast.LENGTH_SHORT).show());
                return;
            }
            String name = Documents.safeFileName(fileName);
            String mime = Documents.safeMimeType(mimeType);
            runOnUiThread(() -> startSave(name, mime, staged));
        }

        @JavascriptInterface
        public void keepScreenOn(boolean on) {
            runOnUiThread(
                    () -> {
                        if (on) {
                            getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                        } else {
                            getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                        }
                    });
        }

        @JavascriptInterface
        public String version() {
            return BuildConfig.VERSION_NAME;
        }
    }

    /** Android 13+ back handling, kept apart so older devices never load these classes. */
    @TargetApi(Build.VERSION_CODES.TIRAMISU)
    private static final class Api33 {
        static Object registerBack(Activity activity, Runnable action) {
            OnBackInvokedCallback callback = action::run;
            activity.getOnBackInvokedDispatcher()
                    .registerOnBackInvokedCallback(
                            OnBackInvokedDispatcher.PRIORITY_DEFAULT, callback);
            return callback;
        }

        static void unregisterBack(Activity activity, Object callback) {
            activity.getOnBackInvokedDispatcher()
                    .unregisterOnBackInvokedCallback((OnBackInvokedCallback) callback);
        }
    }
}
