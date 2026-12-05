#!/usr/bin/env bash
set -euo pipefail

: "${PKG:?PKG is required}"
: "${CLEAN_VER:?CLEAN_VER is required}"
: "${BUILD_NUM:=1}"
: "${KS_PASS:=journaltravail2025}"
: "${K_ALIAS:=journal}"
: "${K_PASS:=journaltravail2025}"

PKG_DIR="${PKG//./\/}"

mkdir -p "android/app/src/main/java/$PKG_DIR" \
         android/app/src/main/assets/www/icons \
         android/app/src/main/res/mipmap-xxxhdpi \
         android/app/src/main/res/mipmap-xxhdpi \
         android/app/src/main/res/mipmap-xhdpi \
         android/app/src/main/res/mipmap-hdpi \
         android/app/src/main/res/values \
         android/app/src/main/res/values-night \
         android/app/src/main/res/xml

cp index.html config.js manifest.webmanifest version.json oauth.html android/app/src/main/assets/www/
[ -f firebase-applet-config.json ] && cp firebase-applet-config.json android/app/src/main/assets/www/ || true
cp -r icons/* android/app/src/main/assets/www/icons/

cp icons/icon-512.png android/app/src/main/res/mipmap-xxxhdpi/ic_launcher.png
cp icons/icon-192.png android/app/src/main/res/mipmap-xxhdpi/ic_launcher.png
cp icons/icon-192.png android/app/src/main/res/mipmap-xhdpi/ic_launcher.png
cp icons/icon-192.png android/app/src/main/res/mipmap-hdpi/ic_launcher.png

cat > android/app/src/main/res/values/colors.xml <<EOF
<?xml version="1.0" encoding="utf-8"?>
<resources>
  <color name="bg">#f6f7f9</color>
</resources>
EOF

cat > android/app/src/main/res/values-night/colors.xml <<EOF
<?xml version="1.0" encoding="utf-8"?>
<resources>
  <color name="bg">#111418</color>
</resources>
EOF

cat > android/app/src/main/res/values/styles.xml <<EOF
<?xml version="1.0" encoding="utf-8"?>
<resources>
  <style name="AppTheme" parent="@android:style/Theme.Material.Light.NoActionBar">
    <item name="android:windowBackground">@color/bg</item>
  </style>
</resources>
EOF

cat > android/app/src/main/res/values-night/styles.xml <<EOF
<?xml version="1.0" encoding="utf-8"?>
<resources>
  <style name="AppTheme" parent="@android:style/Theme.Material.NoActionBar">
    <item name="android:windowBackground">@color/bg</item>
  </style>
</resources>
EOF

cat > android/app/src/main/res/xml/filepaths.xml <<EOF
<?xml version="1.0" encoding="utf-8"?>
<paths>
  <cache-path name="camera" path="." />
  <files-path name="ota" path="ota/" />
</paths>
EOF

cat > android/settings.gradle <<EOF
pluginManagement {
  repositories { google(); mavenCentral(); gradlePluginPortal() }
}
dependencyResolutionManagement {
  repositories { google(); mavenCentral() }
}
rootProject.name = "Journal"
include ':app'
EOF

cat > android/build.gradle <<EOF
plugins {
  id 'com.android.application' version '9.5.0' apply false
}
EOF

cat > android/gradle.properties <<EOF
android.useAndroidX=true
org.gradle.jvmargs=-Xmx2g
EOF

cat > android/app/build.gradle <<EOF
plugins {
  id 'com.android.application'
}
android {
  namespace = '$PKG'
  compileSdk = 35
  defaultConfig {
    applicationId = '$PKG'
    minSdk = 24
    targetSdk = 35
    versionCode = Integer.parseInt((project.findProperty('vCode') ?: '1').toString())
    versionName = '$CLEAN_VER'
  }
  signingConfigs {
    release {
      storeFile = file('release.keystore')
      storePassword = '$KS_PASS'
      keyAlias = '$K_ALIAS'
      keyPassword = '$K_PASS'
    }
  }
  buildTypes {
    release {
      signingConfig = signingConfigs.release
      minifyEnabled = false
    }
  }
  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
  }
}
dependencies {
  implementation 'androidx.core:core:1.13.1'
  implementation 'androidx.webkit:webkit:1.12.1'
  implementation 'androidx.browser:browser:1.8.0'
}
EOF

cat > android/app/src/main/AndroidManifest.xml <<EOF
<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <uses-permission android:name="android.permission.INTERNET" />
  <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
  <application
    android:allowBackup="true"
    android:icon="@mipmap/ic_launcher"
    android:label="Journal de travail"
    android:supportsRtl="true"
    android:resizeableActivity="true"
    android:theme="@style/AppTheme">
    <provider
      android:name="androidx.core.content.FileProvider"
      android:authorities="$PKG.fileprovider"
      android:exported="false"
      android:grantUriPermissions="true">
      <meta-data
        android:name="android.support.FILE_PROVIDER_PATHS"
        android:resource="@xml/filepaths" />
    </provider>
    <activity
      android:name=".MainActivity"
      android:exported="true"
      android:launchMode="singleTask"
      android:windowSoftInputMode="adjustResize"
      android:configChanges="orientation|screenSize|screenLayout|smallestScreenSize|keyboardHidden|uiMode">
      <intent-filter>
        <action android:name="android.intent.action.MAIN" />
        <category android:name="android.intent.category.LAUNCHER" />
      </intent-filter>
      <intent-filter>
        <action android:name="android.intent.action.VIEW" />
        <category android:name="android.intent.category.DEFAULT" />
        <category android:name="android.intent.category.BROWSABLE" />
        <data android:scheme="journaltravail" android:host="oauth" />
      </intent-filter>
    </activity>
  </application>
</manifest>
EOF

cat > "android/app/src/main/java/$PKG_DIR/MainActivity.java" <<EOF
package $PKG;

import android.app.Activity;
import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.view.ViewGroup;
import android.webkit.*;
import android.widget.FrameLayout;
import androidx.browser.customtabs.CustomTabsIntent;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.WebViewAssetLoader;
import org.json.JSONObject;
import java.io.*;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity {
  private static final int FILE_CHOOSER_REQ = 1001;
  private WebView webView;
  private FrameLayout rootLayout;
  private File otaDir;
  private ValueCallback<Uri[]> fileCallback;
  private Uri cameraUri;
  private ServerSocket authServer;
  private volatile boolean awaitingExternalAuth = false;
  private volatile boolean authDelivered = false;
  private final Handler mainHandler = new Handler(Looper.getMainLooper());

  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    WindowCompat.setDecorFitsSystemWindows(getWindow(), false);

    otaDir = new File(getFilesDir(), "ota");
    if (!otaDir.exists()) otaDir.mkdirs();
    int apkBuild = $BUILD_NUM;
    android.content.SharedPreferences otaPrefs = getSharedPreferences("ota_meta", MODE_PRIVATE);
    boolean buildChanged = otaPrefs.getInt("apk_build", 0) != apkBuild;
    if (buildChanged) {
      clearDir(otaDir);
      otaPrefs.edit().putInt("apk_build", apkBuild).apply();
    }
    cleanTempPhotos();

    rootLayout = new FrameLayout(this);
    boolean night = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    applySystemBarStyle(night);

    ViewCompat.setOnApplyWindowInsetsListener(rootLayout, (v, insets) -> {
      Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
      v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
      return WindowInsetsCompat.CONSUMED;
    });

    webView = new WebView(this);
    webView.setLayoutParams(new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    WebSettings s = webView.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setDatabaseEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setUseWideViewPort(true);
    s.setLoadWithOverviewMode(true);
    s.setAllowFileAccess(false);
    s.setSupportMultipleWindows(false);

    WebViewAssetLoader assetLoader = new WebViewAssetLoader.Builder()
      .setDomain("appassets.androidplatform.net")
      .addPathHandler("/app/", path -> {
        String clean = path.replace("..", "");
        int q = clean.indexOf('?');
        if (q >= 0) clean = clean.substring(0, q);
        if (clean.isEmpty() || clean.equals("/")) clean = "index.html";
        if (clean.startsWith("/")) clean = clean.substring(1);
        String mime = guessMime(clean);
        File otaFile = new File(otaDir, clean);
        java.util.Map<String, String> headers = new java.util.HashMap<>();
        headers.put("Cache-Control", "no-store, no-cache, must-revalidate");
        try {
          if (otaFile.exists() && otaFile.isFile()) {
            return new WebResourceResponse(mime, "UTF-8", 200, "OK", headers, new FileInputStream(otaFile));
          }
          InputStream is = getAssets().open("www/" + clean);
          return new WebResourceResponse(mime, "UTF-8", 200, "OK", headers, is);
        } catch (Exception e) {
          return null;
        }
      })
      .build();

    webView.setWebViewClient(new WebViewClient() {
      @Override
      public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        return assetLoader.shouldInterceptRequest(request.getUrl());
      }

      @Override
      public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        Uri uri = request.getUrl();
        String host = uri.getHost();
        if ("appassets.androidplatform.net".equals(host)) {
          return false;
        }
        if ("journaltravail".equals(uri.getScheme())) {
          deliverAuthRedirect(uri);
          return true;
        }
        try {
          new CustomTabsIntent.Builder().build().launchUrl(MainActivity.this, uri);
        } catch (Exception e) {
          try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
          } catch (Exception ignored) {}
        }
        return true;
      }
    });

    webView.setWebChromeClient(new WebChromeClient() {
      @Override
      public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> cb, FileChooserParams params) {
        if (fileCallback != null) fileCallback.onReceiveValue(null);
        fileCallback = cb;

        String[] acceptTypes = (params != null) ? params.getAcceptTypes() : null;
        boolean wantsImageOnly = true;
        boolean allowsImage = false;
        java.util.ArrayList<String> mimes = new java.util.ArrayList<>();
        if (acceptTypes != null && acceptTypes.length > 0) {
          for (String t : acceptTypes) {
            if (t == null) continue;
            String s = t.trim().toLowerCase();
            if (s.isEmpty()) continue;
            if (s.startsWith("image/")) {
              allowsImage = true;
              if (!mimes.contains(s)) mimes.add(s);
            } else {
              wantsImageOnly = false;
              if (s.equals(".pdf") || s.equals("application/pdf")) {
                if (!mimes.contains("application/pdf")) mimes.add("application/pdf");
              } else if (s.equals(".json") || s.equals("application/json")) {
                if (!mimes.contains("application/json")) mimes.add("application/json");
              } else if (s.equals(".csv") || s.equals("text/csv")) {
                if (!mimes.contains("text/csv")) mimes.add("text/csv");
                if (!mimes.contains("text/comma-separated-values")) mimes.add("text/comma-separated-values");
              } else if (s.contains("/")) {
                if (!mimes.contains(s)) mimes.add(s);
              } else {
                if (!mimes.contains("*/*")) mimes.add("*/*");
              }
            }
          }
        } else {
          /* Aucun attribut accept : tout autoriser (sinon les PDF sont grisés dans le sélecteur). */
          allowsImage = true;
          wantsImageOnly = false;
        }

        Intent camIntent = null;
        cameraUri = null;
        if (allowsImage) {
          camIntent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
          try {
            cleanTempPhotos();
            File img = File.createTempFile("photo_", ".jpg", getCacheDir());
            cameraUri = FileProvider.getUriForFile(MainActivity.this, getPackageName() + ".fileprovider", img);
            camIntent.putExtra(MediaStore.EXTRA_OUTPUT, cameraUri);
            camIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
          } catch (Exception e) {
            camIntent = null;
          }
        }

        Intent pickIntent = new Intent(Intent.ACTION_GET_CONTENT);
        pickIntent.addCategory(Intent.CATEGORY_OPENABLE);
        pickIntent.setType(wantsImageOnly ? "image/*" : "*/*");
        if (!wantsImageOnly && !mimes.isEmpty() && !mimes.contains("*/*")) {
          pickIntent.putExtra(Intent.EXTRA_MIME_TYPES, mimes.toArray(new String[0]));
        }
        if (params != null && params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
          pickIntent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        }

        Intent chooser = Intent.createChooser(pickIntent, wantsImageOnly ? "Sélectionner une image" : "Sélectionner un document ou une image");
        if (camIntent != null) {
          chooser.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{camIntent});
        }
        try {
          startActivityForResult(chooser, FILE_CHOOSER_REQ);
        } catch (Exception e) {
          fileCallback = null;
          return false;
        }
        return true;
      }
    });

    webView.addJavascriptInterface(new OtaBridge(), "AndroidOTA");
    rootLayout.addView(webView);
    setContentView(rootLayout);

    webView.loadUrl("https://appassets.androidplatform.net/app/index.html");
    if (getIntent() != null) handleIntent(getIntent());
  }

  @Override
  protected void onNewIntent(Intent intent) {
    super.onNewIntent(intent);
    handleIntent(intent);
  }

  @Override
  protected void onResume() {
    super.onResume();
    if (awaitingExternalAuth && !authDelivered) {
      mainHandler.postDelayed(() -> {
        if (awaitingExternalAuth && !authDelivered) {
          deliverAuthPayload("error=cancelled");
        }
      }, 800);
    }
  }

  @Override
  protected void onPause() {
    if (webView != null) {
      webView.evaluateJavascript("window.__flushSync && window.__flushSync()", null);
    }
    super.onPause();
  }

  @Override
  protected void onDestroy() {
    stopAuthServer();
    super.onDestroy();
  }

  private void handleIntent(Intent intent) {
    Uri data = intent.getData();
    if (data != null && "journaltravail".equals(data.getScheme())) {
      deliverAuthRedirect(data);
    }
  }

  private void deliverAuthRedirect(Uri uri) {
    String frag = uri.getFragment();
    String query = uri.getQuery();
    String payload = frag != null && !frag.isEmpty() ? frag : (query != null ? query : "");
    deliverAuthPayload(payload);
  }

  private synchronized void deliverAuthPayload(String payload) {
    if (authDelivered && payload != null && payload.contains("error=cancelled")) return;
    if (payload != null && !payload.isEmpty() && !payload.contains("error=cancelled")) {
      authDelivered = true;
    }
    awaitingExternalAuth = false;
    stopAuthServer();
    final String safePayload = payload != null ? payload : "";
    runOnUiThread(() -> {
      if (webView != null) {
        webView.evaluateJavascript("window.__onGoogleToken && window.__onGoogleToken(" + JSONObject.quote(safePayload) + ")", null);
      }
    });
  }

  private void stopAuthServer() {
    try {
      if (authServer != null && !authServer.isClosed()) authServer.close();
    } catch (Exception ignored) {}
    authServer = null;
  }

  private String buildAuthHtml(String fbConfigJson, String scopesSpace, String loginHint) {
    String cfg = (fbConfigJson != null && !fbConfigJson.isEmpty()) ? fbConfigJson : "{}";
    String scp = scopesSpace != null ? scopesSpace : "";
    String hint = loginHint != null ? loginHint.trim() : "";
    return "<!DOCTYPE html><html lang='fr'><head><meta charset='utf-8'>"
      + "<meta name='viewport' content='width=device-width,initial-scale=1'>"
      + "<title>Connexion Google — Journal de travail</title>"
      + "<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:system-ui,-apple-system,sans-serif;background:#f6f7f9;color:#1b1f24;padding:24px;text-align:center}"
      + ".card{background:#fff;border:1px solid #e3e6ea;border-radius:16px;padding:24px;max-width:360px;width:100%;box-shadow:0 4px 16px rgba(0,0,0,.06)}"
      + "h2{margin:0 0 8px;font-size:20px}p{margin:0 0 18px;font-size:14px;color:#57606a}"
      + "button,a.btn{display:inline-flex;align-items:center;justify-content:center;gap:10px;width:100%;box-sizing:border-box;border-radius:10px;padding:12px 16px;font-size:15px;font-weight:600;cursor:pointer;text-decoration:none}"
      + "#go{background:#fff;color:#1f1f1f;border:1px solid #747775}"
      + "#ret{background:#2563eb;color:#fff;border:0;margin-top:12px}"
      + ".hide{display:none!important}</style></head><body>"
      + "<div class='card'><h2>Journal de travail</h2>"
      + "<p id='msg'>Appuie sur le bouton ci-dessous pour connecter ton compte Google Drive.</p>"
      + "<button id='go' type='button'>Continuer avec Google</button>"
      + "<a id='ret' class='btn hide' href='journaltravail://oauth'>Retourner à l’application</a></div>"
      + "<script type='module'>"
      + "import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js';"
      + "import { getAuth, GoogleAuthProvider, signInWithPopup } from 'https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js';"
      + "const cfg = " + cfg + ";"
      + "const scopes = " + JSONObject.quote(scp) + ".split(/\\\\s+/).filter(Boolean);"
      + "const hint = " + JSONObject.quote(hint) + ";"
      + "const app = initializeApp(cfg);"
      + "const auth = getAuth(app);"
      + "const provider = new GoogleAuthProvider();"
      + "scopes.forEach(function(s){ provider.addScope(s); });"
      + "if (hint) provider.setCustomParameters({ login_hint: hint });"
      + "const btn = document.getElementById('go'), msg = document.getElementById('msg'), ret = document.getElementById('ret');"
      + "btn.addEventListener('click', async function(){"
      + "  btn.disabled = true;"
      + "  msg.textContent = 'Ouverture de Google…';"
      + "  try {"
      + "    const result = await signInWithPopup(auth, provider);"
      + "    const cred = GoogleAuthProvider.credentialFromResult(result);"
      + "    if (!cred || !cred.accessToken) throw new Error('Jeton Google Drive introuvable');"
      + "    const u = result.user || {};"
      + "    const payload = 'access_token=' + encodeURIComponent(cred.accessToken)"
      + "      + '&expires_in=3500'"
      + "      + '&email=' + encodeURIComponent(u.email || '')"
      + "      + '&name=' + encodeURIComponent(u.displayName || '')"
      + "      + '&pic=' + encodeURIComponent(u.photoURL || '');"
      + "    msg.textContent = 'Connexion réussie ! Retour vers l’application…';"
      + "    try { await fetch('/token', { method: 'POST', body: payload }); } catch (e) {}"
      + "    const deep = 'journaltravail://oauth#' + payload;"
      + "    ret.removeAttribute('target');"
      + "    ret.textContent = 'Retourner à l’application';"
      + "    ret.href = deep;"
      + "    ret.classList.remove('hide');"
      + "    location.replace(deep);"
      + "  } catch (err) {"
      + "    btn.disabled = false;"
      + "    const code = (err && err.code) || '';"
      + "    if (code === 'auth/unauthorized-domain') {"
      + "      msg.innerHTML = 'Domaine <b>localhost</b> non autorisé sur Firebase. Ajoute <b>localhost</b> dans Firebase Console → Authentication → Settings → Domaines autorisés, puis réessaie.';"
      + "      ret.href = 'https://console.firebase.google.com/project/' + encodeURIComponent(cfg.projectId || '') + '/authentication/settings';"
      + "      ret.textContent = 'Ouvrir Firebase Console';"
      + "      ret.target = '_blank';"
      + "      ret.classList.remove('hide');"
      + "    } else {"
      + "      msg.textContent = 'Erreur : ' + ((err && (err.message || code)) || 'connexion annulée');"
      + "    }"
      + "  }"
      + "});"
      + "</script></body></html>";
  }

  private void serveLoopbackClient(Socket sock, String html) {
    try (Socket s = sock) {
      if (s.getInetAddress() == null || !s.getInetAddress().isLoopbackAddress()) return;
      s.setSoTimeout(5000);
      InputStream in = s.getInputStream();
      ByteArrayOutputStream hdrBuf = new ByteArrayOutputStream();
      int b, match = 0;
      while ((b = in.read()) != -1) {
        hdrBuf.write(b);
        if ((match == 0 && b == '\r') || (match == 1 && b == '\n') || (match == 2 && b == '\r') || (match == 3 && b == '\n')) {
          match++;
          if (match == 4) break;
        } else {
          match = (b == '\r') ? 1 : 0;
        }
        if (hdrBuf.size() > 16384) return;
      }
      String headers = new String(hdrBuf.toByteArray(), StandardCharsets.UTF_8);
      String[] lines = headers.split("\r\n");
      String reqLine = lines.length > 0 ? lines[0] : "";
      int contentLen = 0;
      for (String ln : lines) {
        if (ln.toLowerCase().startsWith("content-length:")) {
          try { contentLen = Integer.parseInt(ln.substring(15).trim()); } catch (Exception ignored) {}
        }
      }
      String body = "";
      if (contentLen > 0 && contentLen < 65536) {
        byte[] buf = new byte[contentLen];
        int read = 0;
        while (read < contentLen) {
          int n = in.read(buf, read, contentLen - read);
          if (n < 0) break;
          read += n;
        }
        body = new String(buf, 0, read, StandardCharsets.UTF_8);
      }
      OutputStream out = s.getOutputStream();
      if (reqLine.startsWith("POST /token")) {
        byte[] ok = "ok".getBytes(StandardCharsets.UTF_8);
        String resp = "HTTP/1.1 200 OK\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: " + ok.length + "\r\nConnection: close\r\n\r\n";
        out.write(resp.getBytes(StandardCharsets.UTF_8));
        out.write(ok);
        out.flush();
        deliverAuthPayload(body);
      } else if (reqLine.startsWith("GET /auth")) {
        byte[] page = html.getBytes(StandardCharsets.UTF_8);
        String resp = "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nContent-Length: " + page.length + "\r\nConnection: close\r\n\r\n";
        out.write(resp.getBytes(StandardCharsets.UTF_8));
        out.write(page);
        out.flush();
      } else {
        String resp = "HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n";
        out.write(resp.getBytes(StandardCharsets.UTF_8));
        out.flush();
      }
    } catch (Exception ignored) {}
  }

  @Override
  protected void onActivityResult(int requestCode, int resultCode, Intent data) {
    super.onActivityResult(requestCode, resultCode, data);
    if (requestCode != FILE_CHOOSER_REQ || fileCallback == null) return;
    Uri[] results = null;
    if (resultCode == RESULT_OK) {
      if (data != null && data.getClipData() != null) {
        int count = data.getClipData().getItemCount();
        results = new Uri[count];
        for (int i = 0; i < count; i++) results[i] = data.getClipData().getItemAt(i).getUri();
      } else if (data != null && data.getData() != null) {
        results = new Uri[]{data.getData()};
      } else if (cameraUri != null) {
        results = new Uri[]{cameraUri};
      }
    }
    fileCallback.onReceiveValue(results);
    fileCallback = null;
  }

  @Override
  public void onBackPressed() {
    if (webView == null) { super.onBackPressed(); return; }
    webView.evaluateJavascript("window.__onAndroidBack ? window.__onAndroidBack() : 'exit'", value -> {
      if (value != null && value.contains("handled")) return;
      if (webView.canGoBack()) webView.goBack();
      else finish();
    });
  }

  private void applySystemBarStyle(boolean isDark) {
    int bgColor = Color.parseColor(isDark ? "#111418" : "#f6f7f9");
    int navColor = Color.parseColor(isDark ? "#1b2026" : "#ffffff");
    rootLayout.setBackgroundColor(bgColor);
    getWindow().setStatusBarColor(bgColor);
    getWindow().setNavigationBarColor(navColor);
    WindowInsetsControllerCompat ctrl = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
    if (ctrl != null) {
      ctrl.setAppearanceLightStatusBars(!isDark);
      ctrl.setAppearanceLightNavigationBars(!isDark);
    }
  }

  private String guessMime(String path) {
    if (path.endsWith(".html")) return "text/html";
    if (path.endsWith(".js")) return "application/javascript";
    if (path.endsWith(".json")) return "application/json";
    if (path.endsWith(".webmanifest")) return "application/manifest+json";
    if (path.endsWith(".png")) return "image/png";
    if (path.endsWith(".svg")) return "image/svg+xml";
    return "application/octet-stream";
  }

  /* Les photos prises avec l'appareil sont copiées dans l'appli : on supprime les fichiers temporaires pour ne pas gaspiller d'espace. */
  private void cleanTempPhotos() {
    try {
      File[] list = getCacheDir().listFiles();
      if (list == null) return;
      for (File f : list) {
        if (f.isFile() && f.getName().startsWith("photo_")) f.delete();
      }
    } catch (Exception e) { }
  }

  private void clearDir(File dir) {
    if (dir == null || !dir.exists()) return;
    File[] list = dir.listFiles();
    if (list == null) return;
    for (File f : list) {
      if (f.isDirectory()) clearDir(f);
      f.delete();
    }
  }

  class OtaBridge {
    @JavascriptInterface
    public String getAppVersion() {
      return "$CLEAN_VER";
    }

    @JavascriptInterface
    public int getAppBuild() {
      return $BUILD_NUM;
    }

    @JavascriptInterface
    public boolean saveFile(String name, String content) {
      if (name == null || content == null || name.contains("..")) return false;
      String clean = name.startsWith("/") ? name.substring(1) : name;
      File target = new File(otaDir, clean);
      if (target.getParentFile() != null) target.getParentFile().mkdirs();
      try (FileOutputStream fos = new FileOutputStream(target)) {
        fos.write(content.getBytes(StandardCharsets.UTF_8));
        return true;
      } catch (Exception e) {
        return false;
      }
    }

    @JavascriptInterface
    public void reloadApp() {
      runOnUiThread(() -> {
        if (webView != null) {
          webView.loadUrl("https://appassets.androidplatform.net/app/index.html?ota=" + System.currentTimeMillis());
        }
      });
    }

    @JavascriptInterface
    public void saveAuth(String json) {
      getSharedPreferences("jt_auth", MODE_PRIVATE).edit().putString("state", json != null ? json : "").apply();
    }

    @JavascriptInterface
    public String getSavedAuth() {
      return getSharedPreferences("jt_auth", MODE_PRIVATE).getString("state", "");
    }

    @JavascriptInterface
    public void clearSavedAuth() {
      getSharedPreferences("jt_auth", MODE_PRIVATE).edit().remove("state").apply();
    }

    @JavascriptInterface
    public void startGoogleAuth(String fbConfigJson, String scopesSpace) {
      startGoogleAuth(fbConfigJson, scopesSpace, "");
    }

    @JavascriptInterface
    public void startGoogleAuth(String fbConfigJson, String scopesSpace, String loginHint) {
      stopAuthServer();
      authDelivered = false;
      awaitingExternalAuth = true;
      final String html = buildAuthHtml(fbConfigJson, scopesSpace, loginHint);
      new Thread(() -> {
        try {
          ServerSocket ss;
          try {
            ss = new ServerSocket(49215);
          } catch (Exception busy) {
            ss = new ServerSocket(0);
          }
          ss.setSoTimeout(300000);
          authServer = ss;
          int port = ss.getLocalPort();
          String url = "http://localhost:" + port + "/auth";
          runOnUiThread(() -> {
            Uri u = Uri.parse(url);
            try {
              Intent i = new Intent(Intent.ACTION_VIEW, u);
              i.setPackage("com.android.chrome");
              startActivity(i);
            } catch (Exception e) {
              try {
                startActivity(new Intent(Intent.ACTION_VIEW, u));
              } catch (Exception ignored) {
                deliverAuthPayload("error=browser");
              }
            }
          });
          while (!ss.isClosed()) {
            Socket sock = ss.accept();
            new Thread(() -> serveLoopbackClient(sock, html)).start();
          }
        } catch (Exception e) {
          if (!authDelivered && awaitingExternalAuth) {
            deliverAuthPayload("error=auth_server");
          }
        }
      }).start();
    }

    @JavascriptInterface
    public void openExternalAuth(String url) {
      runOnUiThread(() -> {
        try {
          new CustomTabsIntent.Builder().build().launchUrl(MainActivity.this, Uri.parse(url));
        } catch (Exception e) {
          try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
          } catch (Exception ignored) {}
        }
      });
    }

    @JavascriptInterface
    public void setSystemBars(boolean isDark) {
      runOnUiThread(() -> applySystemBarStyle(isDark));
    }
  }
}
EOF
