package jp.machikane.ar;

import android.app.Activity;
import android.graphics.Color;
import android.net.Uri;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebChromeClient;
import android.webkit.ConsoleMessage;
import android.webkit.WebResourceError;
import android.widget.FrameLayout;
import com.unity3d.player.UnityPlayer;
import java.io.ByteArrayInputStream;

/** Screen-space, touch-through overlay. Only the bundled adopted files can load. */
public final class AdoptedStopWaveHud {
    private static final String ROOT = "file:///android_asset/StopWaveHUD/";
    private final Activity activity;
    private final String callback;
    private WebView view;
    private boolean ready, destroyed;
    private boolean occluded, active;
    private String pending = "{\"active\":false,\"elapsed\":0,\"duration\":15}";

    public AdoptedStopWaveHud(Activity activity, String callback) {
        this.activity = activity;
        this.callback = callback;
        activity.runOnUiThread(() -> {
            if (destroyed) return;
            try {
                view = new WebView(activity) {
                    @Override public boolean dispatchTouchEvent(MotionEvent event) { return false; }
                };
                view.setBackgroundColor(Color.TRANSPARENT);
                view.setFocusable(false);
                view.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
                WebSettings settings = view.getSettings();
                settings.setJavaScriptEnabled(true);
                settings.setAllowFileAccess(true);
                settings.setAllowContentAccess(false);
                settings.setAllowFileAccessFromFileURLs(false);
                settings.setAllowUniversalAccessFromFileURLs(false);
                settings.setBlockNetworkLoads(true);
                settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
                view.setWebChromeClient(new WebChromeClient() {
                    @Override public boolean onConsoleMessage(ConsoleMessage message) {
                        if (!destroyed && message.messageLevel() == ConsoleMessage.MessageLevel.ERROR)
                            UnityPlayer.UnitySendMessage(callback, "OnHudError", "script");
                        return true; // Do not forward asset paths or script contents to logs.
                    }
                });
                view.setWebViewClient(new WebViewClient() {
                    @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) { return true; }
                    @Override public boolean shouldOverrideUrlLoading(WebView v, String url) { return true; }
                    @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                        Uri uri = r.getUrl();
                        String path = uri.getPath();
                        if ("file".equals(uri.getScheme()) && path != null && path.startsWith("/android_asset/StopWaveHUD/") && !path.contains("..")) return null;
                        return new WebResourceResponse("text/plain", "UTF-8", new ByteArrayInputStream(new byte[0]));
                    }
                    @Override public void onPageFinished(WebView v, String url) {
                        if (!destroyed && url.equals(ROOT + "index.html")) {
                            ready = true;
                            v.evaluateJavascript("window.updateStopWave(" + pending + ")", null);
                            UnityPlayer.UnitySendMessage(callback, "OnHudReady", "");
                        }
                    }
                    @Override public void onReceivedError(WebView v, int code, String description, String url) {
                        if (!destroyed && url.startsWith(ROOT)) UnityPlayer.UnitySendMessage(callback, "OnHudError", "load");
                    }
                    @Override public void onReceivedError(WebView v, WebResourceRequest request, WebResourceError error) {
                        if (!destroyed && request.getUrl().toString().startsWith(ROOT))
                            UnityPlayer.UnitySendMessage(callback, "OnHudError", "asset");
                    }
                });
                view.setVisibility(View.GONE);
                activity.addContentView(view, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                view.loadUrl(ROOT + "index.html");
            } catch (Exception e) { UnityPlayer.UnitySendMessage(callback, "OnHudError", "create"); }
        });
    }

    public void updateState(String json) {
        activity.runOnUiThread(() -> {
            if (destroyed) return;
            try {
                org.json.JSONObject state = new org.json.JSONObject(json);
                active = state.getBoolean("active");
                double elapsed = state.getDouble("elapsed");
                double duration = state.getDouble("duration");
                if (!Double.isFinite(elapsed) || !Double.isFinite(duration)) return;
                pending = state.toString();
                if (view != null) {
                    view.setVisibility(active && !occluded ? View.VISIBLE : View.GONE);
                    if (ready) view.evaluateJavascript("window.updateStopWave(" + pending + ")", null);
                }
            } catch (Exception e) { UnityPlayer.UnitySendMessage(callback, "OnHudError", "state"); }
        });
    }
    public void hide() { updateState("{\"active\":false,\"elapsed\":0,\"duration\":15}"); }
    public void setOccluded(boolean value) { activity.runOnUiThread(() -> { occluded = value; if (view != null) view.setVisibility(active && !occluded ? View.VISIBLE : View.GONE); }); }
    public void setPaused(boolean paused) { activity.runOnUiThread(() -> { if (view != null) { if (paused) view.onPause(); else view.onResume(); } }); }
    public void destroy() {
        activity.runOnUiThread(() -> {
            destroyed = true;
            if (view != null) {
                view.stopLoading();
                if (view.getParent() instanceof ViewGroup) ((ViewGroup)view.getParent()).removeView(view);
                view.destroy(); view = null;
            }
        });
    }
}
