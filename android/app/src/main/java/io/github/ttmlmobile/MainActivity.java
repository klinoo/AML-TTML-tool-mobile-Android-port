package io.github.ttmlmobile;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.content.res.Configuration;
import android.database.Cursor;
import android.graphics.Color;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.activity.ComponentActivity;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Hosts the bundled web app and gives it what a WebView lacks: file dialogs,
 * sharing, the clipboard and Back. The page side is src/mobile/bridge.ts.
 */
public class MainActivity extends ComponentActivity {
    // Never requested from the network: every path on it is answered below.
    private static final String HOST = "appassets.androidplatform.net";
    private static final String HOME = "https://" + HOST + "/index.html";
    private static final String INCOMING = "/__incoming/";

    private static final Map<String, String> MIME = new HashMap<>();
    static {
        MIME.put("html", "text/html");
        MIME.put("js", "text/javascript");
        MIME.put("mjs", "text/javascript");
        MIME.put("css", "text/css");
        MIME.put("json", "application/json");
        MIME.put("wasm", "application/wasm");
        MIME.put("svg", "image/svg+xml");
        MIME.put("png", "image/png");
        MIME.put("ico", "image/x-icon");
        MIME.put("woff2", "font/woff2");
        MIME.put("woff", "font/woff");
    }

    private static final class OutFile {
        final String name;
        final String mime;
        final File file;

        OutFile(String name, String mime, File file) {
            this.name = name;
            this.mime = mime;
            this.file = file;
        }
    }

    private FrameLayout root;
    private WebView web;
    private ValueCallback<Uri[]> pendingPick;
    private int savingId = -1;

    private final AtomicInteger nextId = new AtomicInteger(1);
    private final Map<Integer, OutFile> outFiles = new ConcurrentHashMap<>();
    private final Map<Integer, Uri> incomingUris = new ConcurrentHashMap<>();
    private final List<JSONObject> incoming = Collections.synchronizedList(new ArrayList<>());

    private final ActivityResultLauncher<String[]> pickFiles =
            registerForActivityResult(new ActivityResultContracts.OpenMultipleDocuments(), uris -> {
                ValueCallback<Uri[]> done = pendingPick;
                pendingPick = null;
                if (done != null) done.onReceiveValue(uris.isEmpty() ? null : uris.toArray(new Uri[0]));
            });

    private final ActivityResultLauncher<Intent> createFile =
            registerForActivityResult(new ActivityResultContracts.StartActivityForResult(), result -> {
                int id = savingId;
                savingId = -1;
                Uri target = result.getResultCode() == RESULT_OK && result.getData() != null
                        ? result.getData().getData() : null;
                writeTo(id, target);
            });

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView())
                .setAppearanceLightStatusBars(false);

        fitStatusBar(getResources().getConfiguration());

        root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.background));
        // The page ends above the keyboard and clear of the bars and cutouts.
        ViewCompat.setOnApplyWindowInsetsListener(root, (view, insets) -> {
            Insets i = insets.getInsets(WindowInsetsCompat.Type.systemBars()
                    | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            view.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsetsCompat.CONSUMED;
        });
        setContentView(root);

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                web.evaluateJavascript("!!(window.ttmlMobile && window.ttmlMobile.back())", handled -> {
                    // Stays in the background, so nothing unsaved is lost.
                    if (!"true".equals(handled)) moveTaskToBack(true);
                });
            }
        });

        if (state == null) {
            deleteOldFiles();
            queueIncoming(getIntent());
        }
        openPage();
    }

    @Override
    public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        fitStatusBar(config);
    }

    /** A phone on its side has little height, so the clock and icons make room there. */
    private void fitStatusBar(Configuration config) {
        WindowInsetsControllerCompat bars =
                WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        bars.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        if (config.orientation == Configuration.ORIENTATION_LANDSCAPE)
            bars.hide(WindowInsetsCompat.Type.statusBars());
        else bars.show(WindowInsetsCompat.Type.statusBars());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (queueIncoming(intent)) js("window.ttmlMobile && window.ttmlMobile.incoming()");
    }

    @Override
    protected void onDestroy() {
        if (web != null) {
            root.removeView(web);
            web.destroy();
        }
        super.onDestroy();
    }

    private void openPage() {
        web = new WebView(this);
        web.setBackgroundColor(Color.TRANSPARENT);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        // The layout is built in fixed sizes; a large system font would push controls out.
        settings.setTextZoom(100);
        web.addJavascriptInterface(new Bridge(), "TTMLAndroid");
        web.setWebViewClient(new Client());
        web.setWebChromeClient(new Chrome());
        root.addView(web, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.loadUrl(HOME);
    }

    private void js(String code) {
        runOnUiThread(() -> web.evaluateJavascript(code, null));
    }

    // Files opened from or shared by other apps

    @SuppressWarnings("deprecation")
    private boolean queueIncoming(Intent intent) {
        if (intent == null || intent.getAction() == null) return false;
        List<Uri> uris = new ArrayList<>();
        switch (intent.getAction()) {
            case Intent.ACTION_VIEW:
                if (intent.getData() != null) uris.add(intent.getData());
                break;
            case Intent.ACTION_SEND: {
                Uri uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (uri != null) uris.add(uri);
                break;
            }
            case Intent.ACTION_SEND_MULTIPLE: {
                List<Uri> list = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (list != null) uris.addAll(list);
                break;
            }
            default:
                return false;
        }
        for (Uri uri : uris) {
            // A file:// link could point into this app's own private storage.
            if (uri == null || !"content".equals(uri.getScheme())) continue;
            int id = nextId.getAndIncrement();
            incomingUris.put(id, uri);
            try {
                incoming.add(new JSONObject()
                        .put("url", INCOMING + id)
                        .put("name", displayName(uri)));
            } catch (JSONException ignored) {
                // Only thrown for null keys and non-finite numbers.
            }
        }
        return !incoming.isEmpty();
    }

    private String displayName(Uri uri) {
        try (Cursor cursor = getContentResolver().query(
                uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (cursor != null && cursor.moveToFirst() && cursor.getString(0) != null)
                return cursor.getString(0);
        } catch (RuntimeException ignored) {
            // Some providers don't answer; the link's last part is the next best name.
        }
        String last = uri.getLastPathSegment();
        return last == null ? "file" : last;
    }

    // Files the page saves or shares

    private void deleteOldFiles() {
        File[] dirs = new File(getCacheDir(), "out").listFiles();
        if (dirs == null) return;
        for (File dir : dirs) {
            File[] files = dir.listFiles();
            if (files != null) for (File file : files) file.delete();
            dir.delete();
        }
    }

    private void finish(int id, String savedName) {
        js("window.ttmlMobile.fileDone(" + id + ","
                + (savedName == null ? "null" : JSONObject.quote(savedName)) + ")");
    }

    private void writeTo(int id, Uri target) {
        OutFile out = outFiles.remove(id);
        if (out == null || target == null) {
            finish(id, null);
            return;
        }
        new Thread(() -> {
            String saved = null;
            try (InputStream from = new FileInputStream(out.file);
                 OutputStream to = getContentResolver().openOutputStream(target, "wt")) {
                if (to == null) throw new IOException("No output");
                copy(from, to);
                saved = displayName(target);
            } catch (IOException | RuntimeException e) {
                runOnUiThread(() -> android.widget.Toast.makeText(this,
                        "Couldn't save the file there", android.widget.Toast.LENGTH_LONG).show());
            }
            out.file.delete();
            finish(id, saved);
        }).start();
    }

    private static void copy(InputStream from, OutputStream to) throws IOException {
        byte[] buffer = new byte[64 * 1024];
        int count;
        while ((count = from.read(buffer)) != -1) to.write(buffer, 0, count);
    }

    /** Called by the page on a background thread. Only bundled code is ever loaded. */
    private final class Bridge {
        @JavascriptInterface
        public int beginFile(String name, String mime) {
            int id = nextId.getAndIncrement();
            File dir = new File(getCacheDir(), "out/" + System.currentTimeMillis() + "-" + id);
            dir.mkdirs();
            String safe = name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_");
            if (safe.isEmpty() || safe.startsWith(".")) safe = "lyric" + safe;
            outFiles.put(id, new OutFile(safe, mime, new File(dir, safe)));
            return id;
        }

        @JavascriptInterface
        public void appendFile(int id, String base64) throws IOException {
            OutFile out = outFiles.get(id);
            if (out == null) return;
            try (OutputStream to = new FileOutputStream(out.file, true)) {
                to.write(Base64.decode(base64, Base64.DEFAULT));
            }
        }

        @JavascriptInterface
        public void saveFile(int id) {
            runOnUiThread(() -> {
                OutFile out = outFiles.get(id);
                if (out == null || savingId != -1) {
                    finish(id, null);
                    return;
                }
                savingId = id;
                // Some file managers append an extension to types they know, so
                // the lyric formats go out as plain bytes to keep their names.
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("application/octet-stream")
                        .putExtra(Intent.EXTRA_TITLE, out.name);
                try {
                    createFile.launch(intent);
                } catch (ActivityNotFoundException e) {
                    savingId = -1;
                    finish(id, null);
                }
            });
        }

        @JavascriptInterface
        public void shareFile(int id) {
            runOnUiThread(() -> {
                OutFile out = outFiles.remove(id);
                if (out == null) return;
                Uri uri = FileProvider.getUriForFile(
                        MainActivity.this, getPackageName() + ".files", out.file);
                Intent send = new Intent(Intent.ACTION_SEND)
                        .setType(out.mime)
                        .putExtra(Intent.EXTRA_STREAM, uri)
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                send.setClipData(ClipData.newRawUri(out.name, uri));
                startActivity(Intent.createChooser(send, null));
                finish(id, out.name);
            });
        }

        @JavascriptInterface
        public String readClipboard() {
            ClipData clip = getSystemService(ClipboardManager.class).getPrimaryClip();
            if (clip == null || clip.getItemCount() == 0) return "";
            CharSequence text = clip.getItemAt(0).coerceToText(MainActivity.this);
            return text == null ? "" : text.toString();
        }

        @JavascriptInterface
        public void writeClipboard(String text) {
            getSystemService(ClipboardManager.class)
                    .setPrimaryClip(ClipData.newPlainText("TTML", text));
        }

        @JavascriptInterface
        public void keepScreenOn(boolean on) {
            runOnUiThread(() -> web.setKeepScreenOn(on));
        }

        @JavascriptInterface
        public boolean bluetoothAudio() {
            AudioManager audio = getSystemService(AudioManager.class);
            for (AudioDeviceInfo device : audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
                switch (device.getType()) {
                    case AudioDeviceInfo.TYPE_BLUETOOTH_A2DP:
                    case AudioDeviceInfo.TYPE_HEARING_AID:
                    case AudioDeviceInfo.TYPE_BLE_HEADSET:
                    case AudioDeviceInfo.TYPE_BLE_SPEAKER:
                        return true;
                    default:
                }
            }
            return false;
        }

        @JavascriptInterface
        public void rotate() {
            runOnUiThread(() -> {
                boolean landscape = getResources().getConfiguration().orientation
                        == Configuration.ORIENTATION_LANDSCAPE;
                setRequestedOrientation(landscape
                        ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
                        : ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
            });
        }

        @JavascriptInterface
        public String takeIncoming() {
            synchronized (incoming) {
                String list = new JSONArray(incoming).toString();
                incoming.clear();
                return list;
            }
        }
    }

    private final class Chrome extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(
                WebView view, ValueCallback<Uri[]> done, FileChooserParams params) {
            if (pendingPick != null) pendingPick.onReceiveValue(null);
            pendingPick = done;
            try {
                // Any type: Android has no type for .ttml, .lrc and the rest.
                pickFiles.launch(new String[]{"*/*"});
                return true;
            } catch (ActivityNotFoundException e) {
                pendingPick = null;
                return false;
            }
        }
    }

    private final class Client extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (!HOST.equals(url.getHost())) return null;
            String path = url.getPath() == null ? "/" : url.getPath();
            try {
                if (path.startsWith(INCOMING)) {
                    Uri source = incomingUris.remove(Integer.parseInt(path.substring(INCOMING.length())));
                    InputStream data = source == null ? null : getContentResolver().openInputStream(source);
                    return data == null ? notFound() : ok("application/octet-stream", data);
                }
                String name = path.equals("/") ? "index.html" : path.substring(1);
                String type = MIME.get(name.substring(name.lastIndexOf('.') + 1));
                String asset = name.endsWith(".gz") ? name + ".bin" : name;
                return ok(type == null ? "application/octet-stream" : type,
                        getAssets().open("web/" + asset));
            } catch (IOException | RuntimeException e) {
                return notFound();
            }
        }

        private WebResourceResponse ok(String mime, InputStream data) {
            boolean text = mime.startsWith("text/") || mime.endsWith("json");
            return new WebResourceResponse(mime, text ? "utf-8" : null, 200, "OK",
                    Collections.singletonMap("Cache-Control", "no-store"), data);
        }

        private WebResourceResponse notFound() {
            return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
                    Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (HOST.equals(url.getHost())) return false;
            String scheme = url.getScheme();
            if ("https".equals(scheme) || "http".equals(scheme) || "mailto".equals(scheme)) {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, url));
                } catch (ActivityNotFoundException ignored) {
                    // No browser to open it with.
                }
            }
            return true;
        }

        @Override
        public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
            // Out of memory: start the page again. Its autosave offers the work back.
            root.removeView(view);
            view.destroy();
            openPage();
            return true;
        }
    }
}
