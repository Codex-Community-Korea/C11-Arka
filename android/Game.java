package uk.ai_ve.sulgame;

import android.app.Activity;
import android.app.AlertDialog;
import android.net.Uri;
import android.provider.Settings;
import java.util.ArrayDeque;
import java.util.LinkedHashSet;
import static android.Manifest.permission.CAMERA;
import static android.Manifest.permission.RECORD_AUDIO;
import static android.content.pm.PackageManager.PERMISSION_GRANTED;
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
        if (!starting) game.loadUrl(entry);
    }
    private AlertDialog offline;

    private static boolean allowed(Uri uri) {
        return uri != null && "https".equals(uri.getScheme()) && uri.getUserInfo() == null
            && ("sulgame.ai-ve.uk".equals(uri.getEncodedAuthority())
                || "sulgame.ai-ve.uk:443".equals(uri.getEncodedAuthority()));
    }

    private final ArrayDeque<PermissionRequest> captures = new ArrayDeque<>();
    private PermissionRequest pending;
    private static final int SETUP = 41, CAPTURE = 42;
    private boolean asking, starting;

    private boolean trusted(PermissionRequest request) {
        return !isFinishing() && !isDestroyed() && allowed(request.getOrigin())
            && game.getUrl() != null && allowed(Uri.parse(game.getUrl()));
    }
    private String permission(String resource) {
        if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) return CAMERA;
        if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) return RECORD_AUDIO;
        return null;
    }

    // Android only presents one runtime permission sheet at a time.
    private void nextCapture() {
        while (!asking && !captures.isEmpty()) {
            PermissionRequest request = captures.removeFirst();
            String[] resources = request.getResources();
            boolean valid = trusted(request) && resources.length > 0;
            LinkedHashSet<String> missing = new LinkedHashSet<>();
            for (String res : resources) {
                String name = permission(res);
                if (name == null) valid = false;
                else if (checkSelfPermission(name) != PERMISSION_GRANTED) missing.add(name);
            }
            if (!valid) request.deny();
            else if (missing.isEmpty()) request.grant(resources);
            else {
                pending = request;
                asking = true;
                requestPermissions(missing.toArray(new String[0]), CAPTURE);
            }
        }
    }
    private void appSettings() {
        startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
            Uri.parse("package:" + getPackageName())));
    }
    private void explainPermissions() {
        if (isFinishing() || isDestroyed()) return;
        new AlertDialog.Builder(this)
            .setTitle("실감 모드 권한 확인")
            .setMessage("앱 설정에서 권한을 열고 카메라와 마이크 중 사용할 장치를 허용해 주세요. 돌아와 실감 모드에서 다시 켤 수 있어요.")
            .setPositiveButton("앱 설정 열기", (d,w) -> appSettings())
            .setNegativeButton("터치로 계속", null).show();
    }
    // Ask Android before loading WebView, including after upgrades and revocation.
    private void startGame() {
        LinkedHashSet<String> missing = new LinkedHashSet<>();
        for (String name : new String[]{CAMERA, RECORD_AUDIO}) {
            if (checkSelfPermission(name) != PERMISSION_GRANTED) missing.add(name);
        }
        if (missing.isEmpty()) {
            game.loadUrl(entry);
            return;
        }
        starting = asking = true;
        requestPermissions(missing.toArray(new String[0]), SETUP);
    }
    @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
        super.onRequestPermissionsResult(code, names, results);
        if (code != SETUP && code != CAPTURE) return;
        asking = false;
        if (code == SETUP) {
            if (!starting || isFinishing() || isDestroyed()) return;
            starting = false;
            game.loadUrl(entry);
            if (checkSelfPermission(CAMERA) != PERMISSION_GRANTED
                    || checkSelfPermission(RECORD_AUDIO) != PERMISSION_GRANTED) explainPermissions();
            return;
        }
        PermissionRequest request = pending;
        pending = null;
        boolean ok = results.length > 0;
        for (int result : results) ok &= result == PERMISSION_GRANTED;
        if (request != null) {
            for (String res : request.getResources()) ok &= checkSelfPermission(permission(res)) == PERMISSION_GRANTED;
            if (ok && trusted(request)) request.grant(request.getResources());
            else request.deny();
        }
        nextCapture();
        if (!ok && !asking && request != null) explainPermissions();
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
        settings.setUserAgentString(settings.getUserAgentString() + " SulgameApp/1.6");
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        game.setWebChromeClient(new WebChromeClient(){
            @Override public void onPermissionRequest(PermissionRequest request) {
                captures.addLast(request);
                nextCapture();
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest request) {
                captures.remove(request);
                if (pending == request) pending = null;
            }
        });
        game.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (request.hasGesture() && request.isForMainFrame()
                    && "sulgame:permissions".equals(request.getUrl().toString())
                    && view.getUrl() != null && allowed(Uri.parse(view.getUrl()))) appSettings();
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
        startGame();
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
        while (!captures.isEmpty()) captures.removeFirst().deny();
        game.destroy();
        super.onDestroy();
    }
}
