package uk.ai_ve.sulgame;

import android.app.Activity;
import android.app.AlertDialog;
import android.net.Uri;
import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.*;
import android.widget.FrameLayout;

public final class Game extends Activity {
    private static final String HOME = "https://sulgame.ai-ve.uk/";
    private String entry = HOME;
    private WebView game;

    private static String invitation(Intent intent) {
        Uri link = intent.getData();
        if (!Intent.ACTION_VIEW.equals(intent.getAction()) || link == null
                || (!"https".equals(link.getScheme()) && !"http".equals(link.getScheme()))
                || !"sulgame.ai-ve.uk".equals(link.getEncodedAuthority())
                || !"/".equals(link.getEncodedPath())) return HOME;
        String code = link.getQueryParameter("room");
        String level = link.getQueryParameter("level");
        if (code == null || !code.matches("[A-HJ-NP-Z2-9]{4}")) return HOME;
        if (level == null || !level.matches("[012]")) level = "1";
        return HOME + "?room=" + code + "&level=" + level;
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String next = invitation(intent);
        if (HOME.equals(next)) return;
        if (offline != null) offline.dismiss();
        setIntent(intent);
        entry = next;
        game.loadUrl(entry);
    }
    private AlertDialog offline;

    private static boolean allowed(Uri uri) {
        return "https".equals(uri.getScheme()) && "sulgame.ai-ve.uk".equals(uri.getAuthority());
    }

    private PermissionRequest pending;
    private int requestId;

    private void requestCapture(PermissionRequest request) {
        String[] resources = request.getResources();
        if (pending != null || resources.length != 1 || !allowed(request.getOrigin())
                || game.getUrl() == null || !allowed(Uri.parse(game.getUrl()))) {
            request.deny();
            return;
        }
        String permission;
        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resources[0]))
            permission = android.Manifest.permission.CAMERA;
        else if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resources[0]))
            permission = android.Manifest.permission.RECORD_AUDIO;
        else {
            request.deny();
            return;
        }
        if (checkSelfPermission(permission) == android.content.pm.PackageManager.PERMISSION_GRANTED) {
            request.grant(resources);
        } else {
            pending = request;
            requestPermissions(new String[]{permission}, ++requestId);
        }
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        super.onRequestPermissionsResult(code, names, results);
        if (pending == null || code != requestId) return;
        PermissionRequest request = pending;
        pending = null;
        if (results.length == 1 && results[0] == android.content.pm.PackageManager.PERMISSION_GRANTED
                && game.getUrl() != null && allowed(Uri.parse(game.getUrl())) && !isFinishing())
            request.grant(request.getResources());
        else request.deny();
    }

    private void failed() {
        if (isFinishing() || isDestroyed() || offline != null) return;
        offline = new AlertDialog.Builder(this)
            .setTitle("게임에 연결할 수 없어요")
            .setMessage("인터넷 연결을 확인한 뒤 다시 시도해 주세요.")
            .setPositiveButton("다시 연결", (d,w) -> game.loadUrl(entry))
            .setNegativeButton("닫기", (d,w) -> finish())
            .setOnDismissListener(d -> offline = null).setCancelable(false).show();
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        game = new WebView(this);
        game.setBackgroundColor(0xff120e0c);
        FrameLayout surface = new FrameLayout(this);
        surface.addView(game, -1, -1);
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            surface.setOnApplyWindowInsetsListener((v, insets) -> {
                android.graphics.Insets pad = insets.getInsets(android.view.WindowInsets.Type.systemBars()
                    | android.view.WindowInsets.Type.displayCutout() | android.view.WindowInsets.Type.ime());
                v.setPadding(pad.left, pad.top, pad.right, pad.bottom);
                return insets;
            });
        }
        WebSettings settings = game.getSettings();
        settings.setUserAgentString(settings.getUserAgentString() + " SulgameApp/1.3");
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        game.setWebChromeClient(new WebChromeClient(){
            @Override public void onPermissionRequest(PermissionRequest request) {
                requestCapture(request);
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                if (pending == request) pending = null;
            }
        });
        game.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !allowed(request.getUrl());
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) failed();
            }
            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                if (request.isForMainFrame()) failed();
            }
        });
        setContentView(surface);
        entry = invitation(getIntent());
        game.loadUrl(entry);
    }

    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (!focused) return;
        if (android.os.Build.VERSION.SDK_INT >= 30) {
            android.view.WindowInsetsController controller = getWindow().getInsetsController();
            if (controller != null) {
                controller.setSystemBarsBehavior(android.view.WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
                controller.hide(android.view.WindowInsets.Type.systemBars());
            }
        } else {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }
    }

    @Override public void onBackPressed() {
        new AlertDialog.Builder(this).setTitle("술자리를 떠날까요?")
            .setMessage("방장이 나가면 방이 닫혀요.")
            .setPositiveButton("나가기",(d,w) -> finish())
            .setNegativeButton("계속하기",null).show();
    }
    @Override protected void onPause() { game.onPause(); super.onPause(); }
    @Override protected void onResume() { super.onResume(); game.onResume(); }
    @Override protected void onDestroy() {
        if (offline != null) offline.dismiss();
        setContentView(new View(this));
        if (pending != null) pending.deny();
        pending = null;
        game.destroy();
        super.onDestroy();
    }
}
