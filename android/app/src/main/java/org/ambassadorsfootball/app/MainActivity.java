package org.ambassadorsfootball.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.TextUtils;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.JsResult;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

/**
 * Native Android shell for Ambassadors Football.
 * Provides branded launch/offline screens, deep linking, file uploads,
 * native report downloads, external link routing, and offline-safe session handling.
 */
public class MainActivity extends Activity {

    private static final String APP_URL = BuildConfig.APP_URL;
    private static final Uri APP_URI = Uri.parse(APP_URL);
    private static final String APP_PATH_PREFIX = "/ambassadors";
    private static final String USER_AGENT_SUFFIX = " AmbassadorsFootballAndroid/2.0";
    private static final int PICK_FILE = 1;
    private static final long SLOW_LOAD_MS = 6000L;
    private static final long BACK_EXIT_WINDOW_MS = 2000L;

    private View root;
    private WebView web;
    private View splash;
    private ProgressBar spinner;
    private TextView message;
    private Button retry;

    private boolean firstPageShown = false;
    private boolean mainFrameError = false;
    private String lastRequestedUrl = APP_URL;
    private long lastBackPressMs = 0L;
    private ValueCallback<Uri[]> pendingUpload;
    private OnBackInvokedCallback backInvokedCallback;
    private final Handler handler = new Handler(Looper.getMainLooper());

    private final Runnable slowNotice = () -> {
        if (!firstPageShown && !mainFrameError) {
            message.setText(R.string.status_waking);
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        root = findViewById(R.id.root);
        web = findViewById(R.id.web);
        splash = findViewById(R.id.splash);
        spinner = findViewById(R.id.spinner);
        message = findViewById(R.id.message);
        retry = findViewById(R.id.retry);

        configureSystemBars();
        configureBackNavigation();
        configureWebView();

        retry.setOnClickListener(v -> loadUrl(resolveRetryUrl()));

        if (savedInstanceState != null) {
            web.restoreState(savedInstanceState);
            firstPageShown = true;
            splash.setVisibility(View.GONE);
            String deepLink = extractDeepLink(getIntent());
            if (deepLink != null) {
                loadUrl(deepLink);
            }
        } else {
            String deepLink = extractDeepLink(getIntent());
            loadUrl(deepLink != null ? deepLink : APP_URL);
        }
    }

    private void configureSystemBars() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS
                        | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                controller.setSystemBarsAppearance(0, mask);
            }
        }
        if (Build.VERSION.SDK_INT >= 35) {
            root.setOnApplyWindowInsetsListener((v, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                        WindowInsets.Type.systemBars()
                                | WindowInsets.Type.displayCutout()
                                | WindowInsets.Type.ime()
                );
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsets.CONSUMED;
            });
            root.requestApplyInsets();
        }
    }

    private void configureBackNavigation() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            backInvokedCallback = this::handleBackNavigation;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT,
                    backInvokedCallback
            );
        }
    }

    @SuppressWarnings("deprecation")
    private void configureWebView() {
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setUserAgentString(settings.getUserAgentString() + USER_AGENT_SUFFIX);

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(web, true);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (isInAppUrl(uri)) {
                    return false;
                }
                openOutside(uri);
                return true;
            }

            @Override
            public void onPageStarted(WebView view, String url, Bitmap favicon) {
                mainFrameError = false;
                if (!firstPageShown) {
                    showLoading();
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (mainFrameError || retry.getVisibility() == View.VISIBLE) {
                    return;
                }
                firstPageShown = true;
                handler.removeCallbacks(slowNotice);
                splash.setVisibility(View.GONE);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (!request.isForMainFrame()) {
                    return;
                }
                // Preserve already-loaded offline pages if the user loses connection mid-session.
                if (!firstPageShown) {
                    mainFrameError = true;
                    showOffline();
                }
            }
        });

        web.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) ->
                enqueueDownload(url, userAgent, contentDisposition, mimetype));

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onJsAlert(WebView view, String url, String text, JsResult result) {
                if (isFinishing()) {
                    result.cancel();
                    return true;
                }
                new AlertDialog.Builder(MainActivity.this)
                        .setMessage(text)
                        .setPositiveButton("OK", (d, w) -> result.confirm())
                        .setOnCancelListener(d -> result.cancel())
                        .show();
                return true;
            }

            @Override
            public boolean onJsConfirm(WebView view, String url, String text, JsResult result) {
                if (isFinishing()) {
                    result.cancel();
                    return true;
                }
                new AlertDialog.Builder(MainActivity.this)
                        .setMessage(text)
                        .setPositiveButton("OK", (d, w) -> result.confirm())
                        .setNegativeButton("Cancel", (d, w) -> result.cancel())
                        .setOnCancelListener(d -> result.cancel())
                        .show();
                return true;
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (pendingUpload != null) {
                    pendingUpload.onReceiveValue(null);
                    pendingUpload = null;
                }
                pendingUpload = callback;

                Intent intent;
                try {
                    intent = params.createIntent();
                    if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                        intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    }
                    startActivityForResult(intent, PICK_FILE);
                    return true;
                } catch (ActivityNotFoundException e) {
                    try {
                        Intent fallback = new Intent(Intent.ACTION_GET_CONTENT);
                        fallback.addCategory(Intent.CATEGORY_OPENABLE);
                        fallback.setType("*/*");
                        if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                            fallback.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                        }
                        startActivityForResult(fallback, PICK_FILE);
                        return true;
                    } catch (ActivityNotFoundException ignored) {
                        pendingUpload = null;
                        return false;
                    }
                }
            }
        });
    }

    private void enqueueDownload(String url, String userAgent, String contentDisposition, String mimetype) {
        if (TextUtils.isEmpty(url)) {
            Toast.makeText(this, R.string.toast_download_failed, Toast.LENGTH_SHORT).show();
            return;
        }
        Uri uri = Uri.parse(url);
        String scheme = uri.getScheme();
        if (!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme)) {
            Toast.makeText(this, R.string.toast_download_failed, Toast.LENGTH_SHORT).show();
            return;
        }

        try {
            String filename = URLUtil.guessFileName(url, contentDisposition, mimetype);
            DownloadManager.Request request = new DownloadManager.Request(uri);
            if (!TextUtils.isEmpty(mimetype)) {
                request.setMimeType(mimetype);
            }
            String cookie = CookieManager.getInstance().getCookie(url);
            if (!TextUtils.isEmpty(cookie)) {
                request.addRequestHeader("Cookie", cookie);
            }
            if (!TextUtils.isEmpty(userAgent)) {
                request.addRequestHeader("User-Agent", userAgent);
            }
            request.setTitle(filename);
            request.setDescription(getString(R.string.app_name));
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, filename);

            DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            if (dm != null) {
                dm.enqueue(request);
                Toast.makeText(this, R.string.toast_downloading, Toast.LENGTH_SHORT).show();
            } else {
                Toast.makeText(this, R.string.toast_download_failed, Toast.LENGTH_SHORT).show();
            }
        } catch (Exception e) {
            Toast.makeText(this, R.string.toast_download_failed, Toast.LENGTH_SHORT).show();
        }
    }

    private void loadUrl(String url) {
        lastRequestedUrl = url;
        mainFrameError = false;
        if (!firstPageShown) {
            showLoading();
        }
        web.loadUrl(url);
    }

    private String resolveRetryUrl() {
        String current = web.getUrl();
        if (current != null && isAppPage(Uri.parse(current))) {
            return current;
        }
        if (lastRequestedUrl != null && isAppPage(Uri.parse(lastRequestedUrl))) {
            return lastRequestedUrl;
        }
        return APP_URL;
    }

    private void showLoading() {
        splash.setVisibility(View.VISIBLE);
        spinner.setVisibility(View.VISIBLE);
        retry.setVisibility(View.GONE);
        message.setText(R.string.status_loading);
        handler.removeCallbacks(slowNotice);
        handler.postDelayed(slowNotice, SLOW_LOAD_MS);
    }

    private void showOffline() {
        handler.removeCallbacks(slowNotice);
        splash.setVisibility(View.VISIBLE);
        spinner.setVisibility(View.GONE);
        message.setText(R.string.status_offline);
        retry.setVisibility(View.VISIBLE);
    }

    private static boolean isInAppUrl(Uri uri) {
        return isAppPage(uri) || isAirtableEmbed(uri);
    }

    private static boolean isAppPage(Uri uri) {
        if (uri == null || !"https".equalsIgnoreCase(uri.getScheme())) {
            return false;
        }
        String host = uri.getHost();
        String path = uri.getPath();
        if (host == null || !host.equalsIgnoreCase(APP_URI.getHost()) || path == null) {
            return false;
        }
        return path.equals(APP_PATH_PREFIX) || path.startsWith(APP_PATH_PREFIX + "/");
    }

    private static boolean isAirtableEmbed(Uri uri) {
        if (uri == null || !"https".equalsIgnoreCase(uri.getScheme())) {
            return false;
        }
        String host = uri.getHost();
        String path = uri.getPath();
        if (host == null || path == null) {
            return false;
        }
        boolean airtableHost = host.equalsIgnoreCase("airtable.com")
                || host.equalsIgnoreCase("www.airtable.com");
        return airtableHost && path.startsWith("/embed/");
    }

    private static String extractDeepLink(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) {
            return null;
        }
        Uri data = intent.getData();
        return isAppPage(data) ? data.toString() : null;
    }

    private void openOutside(Uri uri) {
        if (uri == null) {
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            startActivity(intent);
        } catch (ActivityNotFoundException | SecurityException | IllegalArgumentException ignored) {
            // No handler app installed for this URI scheme; avoid crashing.
        }
    }

    private void handleBackNavigation() {
        if (web.canGoBack()) {
            web.goBack();
            return;
        }
        long now = SystemClock.elapsedRealtime();
        if (now - lastBackPressMs <= BACK_EXIT_WINDOW_MS) {
            finish();
        } else {
            lastBackPressMs = now;
            Toast.makeText(this, R.string.toast_back_again, Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        String deepLink = extractDeepLink(intent);
        if (deepLink != null) {
            loadUrl(deepLink);
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != PICK_FILE || pendingUpload == null) {
            return;
        }
        Uri[] results = null;
        if (resultCode == RESULT_OK && data != null) {
            ClipData clipData = data.getClipData();
            if (clipData != null && clipData.getItemCount() > 0) {
                results = new Uri[clipData.getItemCount()];
                for (int i = 0; i < clipData.getItemCount(); i++) {
                    results[i] = clipData.getItemAt(i).getUri();
                }
            } else {
                results = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            }
        }
        pendingUpload.onReceiveValue(results);
        pendingUpload = null;
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        handleBackNavigation();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onPause() {
        CookieManager.getInstance().flush();
        web.onPause();
        super.onPause();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    protected void onDestroy() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && backInvokedCallback != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(backInvokedCallback);
        }
        handler.removeCallbacksAndMessages(null);
        if (pendingUpload != null) {
            pendingUpload.onReceiveValue(null);
            pendingUpload = null;
        }
        web.destroy();
        super.onDestroy();
    }
}
