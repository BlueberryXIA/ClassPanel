package classpanel.blueberrycloud.xyz;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.text.TextUtils;
import android.util.Base64;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.JavascriptInterface;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebChromeClient.FileChooserParams;
import android.widget.Button;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.Locale;

public class MainActivity extends Activity {
    private static final int REQ_SERVER = 2001;
    private static final int REQ_FILE = 2002;

    private WebView webView;
    private View errorPanel;
    private TextView errorText;
    private ProgressBar pageProgress;
    private ValueCallback<Uri[]> fileChooserCallback;
    private String server = "";
    private String serverHost = "";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        webView = findViewById(R.id.webView);
        errorPanel = findViewById(R.id.errorPanel);
        errorText = findViewById(R.id.errorText);
        pageProgress = findViewById(R.id.pageProgress);
        Button retryButton = findViewById(R.id.retryButton);
        Button changeServerButton = findViewById(R.id.changeServerButton);

        retryButton.setOnClickListener(v -> loadServer());
        changeServerButton.setOnClickListener(v -> openServerSetup());

        configureWebView();

        server = ServerConfig.read(this);
        if (TextUtils.isEmpty(server)) {
            openServerSetup();
        } else {
            loadServer();
        }
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(true);
        settings.setLoadsImagesAutomatically(true);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setUserAgentString(settings.getUserAgentString() + " ClassNestAndroidPhone/1.0");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            settings.setForceDark(WebSettings.FORCE_DARK_OFF);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            settings.setSafeBrowsingEnabled(true);
        }
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }

        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, true);
        cookieManager.flush();

        webView.setBackgroundColor(0xFFFFF8EF);
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.addJavascriptInterface(new AndroidBridge(), "AndroidBridge");
        webView.setWebViewClient(new ClassNestWebViewClient());
        webView.setWebChromeClient(new ClassNestChromeClient());
        webView.setDownloadListener(new ClassNestDownloadListener());
    }

    private void loadServer() {
        server = ServerConfig.read(this);
        if (TextUtils.isEmpty(server)) {
            openServerSetup();
            return;
        }
        serverHost = ServerConfig.host(server);
        hideError();
        pageProgress.setVisibility(View.VISIBLE);
        pageProgress.setProgress(0);
        webView.loadUrl(server + "/");
    }

    private void openServerSetup() {
        startActivityForResult(new Intent(this, ServerSetupActivity.class), REQ_SERVER);
    }

    private void showError(String detail) {
        pageProgress.setVisibility(View.GONE);
        errorPanel.setVisibility(View.VISIBLE);
        errorText.setText(TextUtils.isEmpty(detail)
                ? "请检查手机与服务器是否在同一局域网，以及服务器地址是否正确。"
                : detail + "\n\n请检查手机与服务器是否在同一局域网，以及服务器地址是否正确。");
    }

    private void hideError() {
        errorPanel.setVisibility(View.GONE);
    }

    private void clearWebSession() {
        try {
            CookieManager.getInstance().removeAllCookies(null);
            CookieManager.getInstance().flush();
            WebStorage.getInstance().deleteAllData();
            webView.clearCache(true);
            webView.clearHistory();
        } catch (Exception ignored) {
        }
    }

    private boolean handleExternalUrl(String url) {
        if (TextUtils.isEmpty(url)) return false;
        if (url.startsWith("blob:") || url.startsWith("data:")) return false;
        Uri uri = Uri.parse(url);
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if ("http".equals(scheme) || "https".equals(scheme)) {
            String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT);
            if (!TextUtils.isEmpty(serverHost) && serverHost.equals(host)) {
                return false;
            }
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
            } catch (Exception ignored) {
            }
            return true;
        }
        if ("mailto".equals(scheme) || "tel".equals(scheme) || "intent".equals(scheme)) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
            } catch (Exception ignored) {
            }
            return true;
        }
        return false;
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
            return;
        }
        showAppMenu();
    }

    private void showAppMenu() {
        new AlertDialog.Builder(this)
                .setTitle(R.string.dialog_title)
                .setItems(new String[]{
                        getString(R.string.dialog_refresh),
                        getString(R.string.dialog_server),
                        getString(R.string.dialog_exit)
                }, (dialog, which) -> {
                    if (which == 0) loadServer();
                    else if (which == 1) openServerSetup();
                    else finish();
                })
                .show();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);

        if (requestCode == REQ_FILE) {
            Uri[] results = null;
            if (resultCode == RESULT_OK && data != null) {
                ClipData clip = data.getClipData();
                if (clip != null && clip.getItemCount() > 0) {
                    results = new Uri[clip.getItemCount()];
                    for (int i = 0; i < clip.getItemCount(); i++) {
                        results[i] = clip.getItemAt(i).getUri();
                    }
                } else if (data.getData() != null) {
                    results = new Uri[]{data.getData()};
                }
            }
            if (fileChooserCallback != null) {
                fileChooserCallback.onReceiveValue(results);
                fileChooserCallback = null;
            }
            return;
        }

        if (requestCode == REQ_SERVER) {
            if (resultCode == RESULT_OK) {
                String nextServer = ServerConfig.read(this);
                if (!TextUtils.isEmpty(server) && !server.equals(nextServer)) {
                    clearWebSession();
                }
                loadServer();
            } else if (TextUtils.isEmpty(server)) {
                finish();
            }
        }
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.removeJavascriptInterface("AndroidBridge");
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private void injectMobileHooks() {
        String js = "(function(){" +
                "var styleId='classnest-android-style';" +
                "if(!document.getElementById(styleId)){var s=document.createElement('style');s.id=styleId;" +
                "s.type='text/css';s.appendChild(document.createTextNode('.display-mode-btn{display:none!important;}'));" +
                "document.head.appendChild(s);}" +
                "var hide=function(){var list=document.querySelectorAll('.display-mode-btn');" +
                "for(var i=0;i<list.length;i++){list[i].style.display='none';list[i].setAttribute('aria-hidden','true');}};" +
                "hide();" +
                "if(!window.__classNestHideObserver){window.__classNestHideObserver=new MutationObserver(hide);" +
                "window.__classNestHideObserver.observe(document.documentElement,{childList:true,subtree:true});}" +
                "if(window.__classNestDownloadHook)return;window.__classNestDownloadHook=true;" +
                "document.addEventListener('click',function(ev){var el=ev.target;" +
                "while(el&&el!==document&&!(el.tagName==='A'&&el.hasAttribute('download'))){el=el.parentElement;}" +
                "if(!el||el===document)return;var href=el.href||'';if(!href)return;ev.preventDefault();" +
                "if(href.indexOf('blob:')===0||href.indexOf('data:')===0){" +
                "fetch(href).then(function(r){return r.blob();}).then(function(blob){" +
                "var reader=new FileReader();reader.onloadend=function(){var raw=String(reader.result||'');" +
                "var comma=raw.indexOf(',');AndroidBridge.saveFile(el.getAttribute('download')||'classnest-file'," +
                "blob.type||'application/octet-stream',comma>=0?raw.slice(comma+1):'');};" +
                "reader.readAsDataURL(blob);}).catch(function(){AndroidBridge.openExternal(href);});" +
                "}else{AndroidBridge.openExternal(href);}},true);" +
                "})();";
        webView.evaluateJavascript(js, null);
    }

    private void downloadBlob(String url) {
        String escaped = url.replace("\\", "\\\\").replace("'", "\\'");
        String js = "(function(){fetch('" + escaped + "').then(function(r){return r.blob();}).then(function(b){" +
                "var f=new FileReader();f.onloadend=function(){var s=String(f.result||'');var i=s.indexOf(',');" +
                "AndroidBridge.saveFile('classnest-file',b.type||'application/octet-stream',i>=0?s.slice(i+1):'');};" +
                "f.readAsDataURL(b);}).catch(function(){});})();";
        webView.evaluateJavascript(js, null);
    }

    private void saveDataUri(String url) {
        try {
            int comma = url.indexOf(',');
            if (comma < 0) return;
            String meta = url.substring(5, comma);
            String data = url.substring(comma + 1);
            String mime = meta.split(";")[0];
            if (TextUtils.isEmpty(mime)) mime = "application/octet-stream";
            if (meta.contains(";base64")) {
                saveBase64("classnest-file", mime, data);
            } else {
                String decoded = Uri.decode(data);
                saveBase64("classnest-file", mime, Base64.encodeToString(decoded.getBytes(), Base64.NO_WRAP));
            }
        } catch (Exception ignored) {
        }
    }

    private String safeFileName(String name) {
        String safe = TextUtils.isEmpty(name) ? "classnest-file" : name;
        safe = safe.replaceAll("[\\\\/:*?\"<>|\\r\\n]", "_").trim();
        if (safe.isEmpty()) safe = "classnest-file";
        if (safe.length() > 120) safe = safe.substring(0, 120);
        return safe;
    }

    private void saveBase64(String name, String mime, String base64) {
        String safe = safeFileName(name);
        String type = TextUtils.isEmpty(mime) ? "application/octet-stream" : mime;
        final String savedName = safe;
        new Thread(() -> {
            try {
                byte[] data = Base64.decode(base64, Base64.DEFAULT);
                String location;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safe);
                    values.put(MediaStore.Downloads.MIME_TYPE, type);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/班级小窝");
                    Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) throw new IllegalStateException("无法创建下载文件");
                    try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                        if (out == null) throw new IllegalStateException("无法写入下载文件");
                        out.write(data);
                    }
                    location = "下载/班级小窝/" + safe;
                } else {
                    File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (dir == null) dir = getFilesDir();
                    if (!dir.exists()) dir.mkdirs();
                    File outFile = new File(dir, safe);
                    try (FileOutputStream out = new FileOutputStream(outFile)) {
                        out.write(data);
                    }
                    location = outFile.getAbsolutePath();
                }
                final String message = "已保存：" + location;
                runOnUiThread(() -> Toast.makeText(this, message, Toast.LENGTH_LONG).show());
            } catch (Exception e) {
                runOnUiThread(() -> Toast.makeText(this, "保存文件失败：" + e.getMessage(), Toast.LENGTH_LONG).show());
            }
        }).start();
    }

    public class AndroidBridge {
        @JavascriptInterface
        public void saveFile(String name, String mime, String base64) {
            saveBase64(name, mime, base64);
        }

        @JavascriptInterface
        public void openExternal(String url) {
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Exception ignored) {
                }
            });
        }
    }

    private class ClassNestWebViewClient extends WebViewClient {
        @Override
        public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
            pageProgress.setVisibility(View.VISIBLE);
            pageProgress.setProgress(0);
            hideError();
        }

        @Override
        public void onPageFinished(WebView view, String url) {
            pageProgress.setVisibility(View.GONE);
            injectMobileHooks();
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            return handleExternalUrl(url);
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            return handleExternalUrl(request.getUrl().toString());
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) {
                showError(error.getDescription() != null ? error.getDescription().toString() : "");
            }
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (request.isForMainFrame() && response.getStatusCode() >= 400) {
                showError("网页返回 HTTP " + response.getStatusCode());
            }
        }

        @Override
        public void onReceivedSslError(WebView view, SslErrorHandler handler, android.net.http.SslError error) {
            handler.cancel();
            showError("HTTPS 证书校验失败。局域网内请优先使用 http:// 地址。");
        }
    }

    private class ClassNestChromeClient extends WebChromeClient {
        @Override
        public void onProgressChanged(WebView view, int newProgress) {
            pageProgress.setVisibility(newProgress >= 100 ? View.GONE : View.VISIBLE);
            pageProgress.setProgress(newProgress);
        }

        @Override
        public boolean onShowFileChooser(WebView webView, ValueCallback<Uri[]> filePathCallback, FileChooserParams fileChooserParams) {
            if (MainActivity.this.fileChooserCallback != null) {
                MainActivity.this.fileChooserCallback.onReceiveValue(null);
            }
            MainActivity.this.fileChooserCallback = filePathCallback;
            Intent intent;
            try {
                intent = fileChooserParams.createIntent();
            } catch (Exception e) {
                intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
            }
            try {
                startActivityForResult(intent, REQ_FILE);
            } catch (Exception e) {
                MainActivity.this.fileChooserCallback = null;
                Toast.makeText(MainActivity.this, "无法打开文件选择器", Toast.LENGTH_SHORT).show();
                return false;
            }
            return true;
        }
    }

    private class ClassNestDownloadListener implements DownloadListener {
        @Override
        public void onDownloadStart(String url, String userAgent, String contentDisposition, String mimetype, long contentLength) {
            if (url.startsWith("data:")) {
                saveDataUri(url);
            } else if (url.startsWith("blob:")) {
                downloadBlob(url);
            } else {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Exception ignored) {
                }
            }
        }
    }
}
