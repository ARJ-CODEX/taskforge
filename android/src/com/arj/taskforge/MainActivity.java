package com.arj.taskforge;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.ViewGroup;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebBackForwardList;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.OutputStream;
import java.util.Map;
import java.nio.charset.StandardCharsets;

/**
 * TaskForge Android shell © A.R.J.
 *
 * Hardened shell (2026-12-16 lessons): predictive back, WebView lifecycle
 * teardown, file-chooser callback closed exactly once, state-restore
 * fallback, runtime-only assets. Fully offline: no INTERNET permission.
 *
 * Native reminder bridge: the page schedules task reminders here;
 * AlarmManager (inexact, no exact-alarm permission) wakes
 * ReminderReceiver, which posts a system notification even when the
 * app is closed. The scheduled set is also persisted natively so
 * BootReceiver can re-arm alarms after a reboot (H5); the page still
 * re-syncs on every launch and save, so the store cannot drift.
 */
public class MainActivity extends Activity {
    static final String CHANNEL_ID = "taskforge-reminders";
    private WebView web;
    private ValueCallback<Uri[]> fileCb;
    private OnBackInvokedCallback backCb;
    private String pendingExport;
    private boolean askedNotificationPermission;
    private String pendingTaskId;
    private boolean pendingQuickAdd;
    private boolean pageReady;
    private int backGeneration;

    private void closeFileCb(Uri[] value) {
        if (fileCb != null) {
            ValueCallback<Uri[]> cb = fileCb;
            fileCb = null;
            cb.onReceiveValue(value);
        }
    }

    private boolean backPending;

    /* Back law (2026-12-17): ask the page first. It shows Stay/Exit at
       the root and Discard/Keep editing for a dirty form, and only
       returns "back" for an ordinary internal history step. If the page
       cannot answer, never exit silently: confirm natively. */
    private void handleBack() {
        if (web == null) { finish(); return; }
        if (backPending) return;
        backPending = true;
        /* If the page never answers, do not wedge Back forever (L2). */
        final int generation = ++backGeneration;
        new Handler(Looper.getMainLooper()).postDelayed(new Runnable() {
            @Override public void run() {
                if (generation == backGeneration) backPending = false;
            }
        }, 2000);
        web.evaluateJavascript(
            "window.__arjBack ? window.__arjBack() : null",
            new ValueCallback<String>() {
                @Override public void onReceiveValue(String value) {
                    backPending = false;
                    if (web == null) return;
                    if ("\"handled\"".equals(value)) return;
                    if (web.canGoBack()) { web.goBack(); return; }
                    if ("\"back\"".equals(value)) {
                        web.evaluateJavascript(
                            "window.__arjRootExit && window.__arjRootExit()", null);
                    } else {
                        showExitDialog();
                    }
                }
            });
    }

    private void showExitDialog() {
        new AlertDialog.Builder(this)
            .setTitle("Exit TaskForge?")
            .setMessage("Exit TaskForge?")
            .setNegativeButton("Stay", null)
            .setPositiveButton("Exit", new DialogInterface.OnClickListener() {
                @Override public void onClick(DialogInterface d, int w) { finish(); }
            })
            .show();
    }

    static void ensureChannel(Context ctx) {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm =
                    (NotificationManager) ctx.getSystemService(NOTIFICATION_SERVICE);
            if (nm != null && nm.getNotificationChannel(CHANNEL_ID) == null) {
                NotificationChannel ch = new NotificationChannel(
                        CHANNEL_ID, "Task reminders",
                        NotificationManager.IMPORTANCE_HIGH);
                ch.setDescription("Reminders for tasks you scheduled in TaskForge");
                nm.createNotificationChannel(ch);
            }
        }
    }

    static PendingIntent reminderIntent(Context ctx, String id, String title) {
        Intent intent = new Intent(ctx, ReminderReceiver.class);
        intent.setAction("com.arj.taskforge.REMINDER");
        /* Identity includes the data URI, so two ids with the same
           hashCode can never overwrite or cancel each other's alarm. */
        intent.setData(Uri.parse("taskforge://reminder/" + Uri.encode(id)));
        intent.putExtra("taskId", id);
        intent.putExtra("title", title == null ? "Task reminder" : title);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getBroadcast(ctx, id.hashCode(), intent, flags);
    }

    static final String PREFS = "taskforge-reminders";

    static void persistReminder(Context ctx, String id, long atMillis, String title) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putString(id, atMillis + "\n" + (title == null ? "" : title))
                .apply();
    }

    static void removePersistedReminder(Context ctx, String id) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .remove(id).apply();
    }

    /* Re-arm every persisted future reminder; drop elapsed entries.
       Called by BootReceiver after BOOT_COMPLETED / package replace. */
    static void reschedulePersistedReminders(Context ctx) {
        ensureChannel(ctx);
        AlarmManager am = (AlarmManager) ctx.getSystemService(ALARM_SERVICE);
        if (am == null) return;
        SharedPreferences prefs =
                ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        long now = System.currentTimeMillis();
        SharedPreferences.Editor editor = prefs.edit();
        for (Map.Entry<String, ?> entry : prefs.getAll().entrySet()) {
            String id = entry.getKey();
            String value = String.valueOf(entry.getValue());
            int split = value.indexOf('\n');
            long at = -1;
            String title = "";
            try {
                at = Long.parseLong(split < 0 ? value : value.substring(0, split));
                if (split >= 0) title = value.substring(split + 1);
            } catch (NumberFormatException e) { at = -1; }
            if (id == null || id.isEmpty() || id.length() > 64 || at <= now) {
                editor.remove(id);
                continue;
            }
            PendingIntent pi = reminderIntent(ctx, id, title);
            if (Build.VERSION.SDK_INT >= 23) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, pi);
            } else {
                am.set(AlarmManager.RTC_WAKEUP, at, pi);
            }
        }
        editor.apply();
    }

    /* Notification-tap navigation (H7): deliver the task id to the page
       once it is ready; queue it across cold start / page reload. */
    private void deliverPendingTask() {
        if (!pageReady || web == null) return;
        if (pendingQuickAdd) {
            pendingQuickAdd = false;
            web.evaluateJavascript(
                    "window.__taskforgeQuickAdd && window.__taskforgeQuickAdd()",
                    null);
        }
        if (pendingTaskId == null) return;
        String id = pendingTaskId;
        pendingTaskId = null;
        if (!id.matches("[A-Za-z0-9_-]{1,64}")) return;
        web.evaluateJavascript(
                "window.__taskforgeOpenTask && window.__taskforgeOpenTask('"
                        + id + "')", null);
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent != null) {
            if (intent.getStringExtra("taskId") != null)
                pendingTaskId = intent.getStringExtra("taskId");
            if (intent.getBooleanExtra("quickAdd", false))
                pendingQuickAdd = true;
            deliverPendingTask();
        }
    }

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        ensureChannel(this);
        if (getIntent() != null) {
            pendingTaskId = getIntent().getStringExtra("taskId");
            pendingQuickAdd = getIntent().getBooleanExtra("quickAdd", false);
        }
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(11, 11, 15));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        /* Assets under file:///android_asset/ stay reachable with file
           access off; arbitrary file:// paths do not. Content access stays
           on for the backup-import file picker. */
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        if (Build.VERSION.SDK_INT >= 26) s.setSafeBrowsingEnabled(true);
        web.addJavascriptInterface(new NativeBridge(), "TaskForgeNative");
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView v, String url) {
                pageReady = true;
                deliverPendingTask();
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                String u = r.getUrl().toString();
                if (u.startsWith("file:///android_asset/")) return false;
                /* Only web links leave the app. intent://, file://, data:
                   and other schemes are blocked, never dispatched. */
                if (u.startsWith("https://") || u.startsWith("http://")) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(u))); }
                    catch (Exception e) { /* no handler; stay in app */ }
                }
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb,
                                                       FileChooserParams p) {
                closeFileCb(null);
                fileCb = cb;
                try {
                    startActivityForResult(p.createIntent(), 42);
                } catch (Exception e) {
                    closeFileCb(null);
                    return false;
                }
                return true;
            }
        });
        setContentView(web);
        if (Build.VERSION.SDK_INT >= 33) {
            backCb = new OnBackInvokedCallback() {
                @Override public void onBackInvoked() { handleBack(); }
            };
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, backCb);
        }
        WebBackForwardList restored = (b != null) ? web.restoreState(b) : null;
        if (restored == null || web.getUrl() == null) {
            web.loadUrl("file:///android_asset/index.html");
        }
    }

    @Override protected void onActivityResult(int req, int res, Intent data) {
        super.onActivityResult(req, res, data);
        if (req == 42) {
            closeFileCb(WebChromeClient.FileChooserParams.parseResult(res, data));
        } else if (req == 43) {
            boolean ok = false;
            String content = pendingExport;
            pendingExport = null;
            if (res == RESULT_OK && data != null && data.getData() != null
                    && content != null) {
                try (OutputStream out =
                        getContentResolver().openOutputStream(data.getData())) {
                    if (out != null) {
                        out.write(content.getBytes(StandardCharsets.UTF_8));
                        ok = true;
                    }
                } catch (Exception e) { ok = false; }
            }
            if (web != null) {
                web.evaluateJavascript(
                        "window.TaskForgeExportResult && TaskForgeExportResult("
                                + ok + ")", null);
            }
        }
    }

    @Override public boolean onKeyDown(int code, KeyEvent e) {
        if (code == KeyEvent.KEYCODE_BACK && Build.VERSION.SDK_INT < 33) {
            handleBack();
            return true;
        }
        return super.onKeyDown(code, e);
    }

    @Override protected void onSaveInstanceState(Bundle b) {
        super.onSaveInstanceState(b);
        if (web != null) web.saveState(b);
    }

    @Override protected void onPause() {
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override protected void onDestroy() {
        closeFileCb(null);
        pendingExport = null;
        if (backCb != null && Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(backCb);
            backCb = null;
        }
        if (web != null) {
            ViewGroup parent = (ViewGroup) web.getParent();
            if (parent != null) parent.removeView(web);
            web.stopLoading();
            web.removeJavascriptInterface("TaskForgeNative");
            web.setWebChromeClient(null);
            web.setWebViewClient(null);
            web.clearHistory();
            web.loadUrl("about:blank");
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    /* ---------------- Native reminder bridge ---------------- */

    public class NativeBridge {
        @JavascriptInterface
        public void exitApp() {
            runOnUiThread(new Runnable() {
                @Override public void run() { finish(); }
            });
        }
        /* Returns whether the alarm was really set, so the page only
           caches confirmed reminders (M5). */
        @JavascriptInterface
        public boolean schedule(String id, long atMillis, String title) {
            long now = System.currentTimeMillis();
            /* Bound bridge inputs: sane id/title sizes and a reminder no
               more than ~10 years out (re-synced on every launch anyway). */
            if (id == null || id.isEmpty() || id.length() > 64
                    || atMillis <= now
                    || atMillis > now + 3660L * 24 * 3600 * 1000) return false;
            if (title != null && title.length() > 300)
                title = title.substring(0, 300);
            if (Build.VERSION.SDK_INT >= 33 && !askedNotificationPermission
                    && checkSelfPermission(
                            "android.permission.POST_NOTIFICATIONS")
                            != PackageManager.PERMISSION_GRANTED) {
                askedNotificationPermission = true;
                runOnUiThread(new Runnable() {
                    @Override public void run() {
                        requestPermissions(new String[] {
                                "android.permission.POST_NOTIFICATIONS" }, 7);
                    }
                });
            }
            AlarmManager am = (AlarmManager) getSystemService(ALARM_SERVICE);
            if (am == null) return false;
            try {
                PendingIntent pi = reminderIntent(MainActivity.this, id, title);
                if (Build.VERSION.SDK_INT >= 23) {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, atMillis, pi);
                } else {
                    am.set(AlarmManager.RTC_WAKEUP, atMillis, pi);
                }
            } catch (Exception e) {
                return false;
            }
            persistReminder(MainActivity.this, id, atMillis, title);
            return true;
        }

        @JavascriptInterface
        public boolean cancel(String id) {
            if (id == null || id.isEmpty() || id.length() > 64) return false;
            AlarmManager am = (AlarmManager) getSystemService(ALARM_SERVICE);
            if (am != null) {
                PendingIntent pi = reminderIntent(MainActivity.this, id, "");
                am.cancel(pi);
                pi.cancel();
            }
            /* Also dismiss an already-posted notification for this task,
               so deleting/completing never leaves a ghost (M4). */
            NotificationManager nm = (NotificationManager)
                    getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(id, 1);
            removePersistedReminder(MainActivity.this, id);
            return true;
        }

        /* Home-screen widget summary from the page. Every field is
           validated and capped here; the widget renders only this
           stored summary and marks it stale after the day changes.
           Returns true only when it was stored and widgets updated. */
        @JavascriptInterface
        public boolean updateWidget(String json) {
            if (json == null || json.length() > 8192) return false;
            try {
                JSONObject root = new JSONObject(json);
                String date = root.optString("date", "");
                if (!date.matches("\\d{4}-\\d{2}-\\d{2}")) return false;
                int total = Math.max(0, Math.min(5000, root.optInt("total", 0)));
                int overdue = Math.max(0, Math.min(total, root.optInt("overdue", 0)));
                int dueToday = Math.max(0, Math.min(total, root.optInt("dueToday", 0)));
                JSONArray items = root.optJSONArray("items");
                StringBuilder rows = new StringBuilder();
                StringBuilder ids = new StringBuilder();
                int count = items == null ? 0
                        : Math.min(TodayWidgetProvider.MAX_ROWS, items.length());
                for (int i = 0; i < count; i++) {
                    JSONObject item = items.optJSONObject(i);
                    if (item == null) continue;
                    String title = item.optString("title", "")
                            .replaceAll("[\\r\\n]+", " ").trim();
                    if (title.isEmpty()) continue;
                    if (title.length() > 80) title = title.substring(0, 80);
                    String time = item.optString("time", "");
                    String row = (item.optBoolean("overdue", false) ? "⚠ " : "• ")
                            + (time.matches("\\d{2}:\\d{2}") ? time + "  " : "")
                            + title;
                    if (rows.length() > 0) { rows.append('\n'); ids.append('\n'); }
                    rows.append(row);
                    String taskId = item.optString("id", "");
                    ids.append(taskId.matches("[A-Za-z0-9_-]{1,64}") ? taskId : "");
                }
                String subtitle = total == 0
                        ? "Nothing due today. Well done."
                        : dueToday + " due today"
                                + (overdue > 0 ? " · " + overdue + " overdue" : "")
                                + (total > count ? " · showing " + count + " of " + total : "");
                getSharedPreferences(TodayWidgetProvider.PREFS, Context.MODE_PRIVATE)
                        .edit()
                        .putString("date", date)
                        .putString("subtitle", subtitle)
                        .putString("rows", rows.toString())
                        .putString("ids", ids.toString())
                        .apply();
                runOnUiThread(new Runnable() {
                    @Override public void run() {
                        TodayWidgetProvider.renderAll(MainActivity.this);
                    }
                });
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        /* Backup export through the system save picker. WebView cannot
           download blob: URLs, so the page hands the JSON text here and
           the user chooses where it goes (Storage Access Framework). */
        @JavascriptInterface
        public void exportBackup(String name, String content) {
            /* Same 20 MB backup limit as import/export in the page (M14). */
            if (content == null || content.length() > 20 * 1024 * 1024) {
                /* Report the refusal: a silent return left the page
                   waiting forever with no outcome at all. */
                runOnUiThread(new Runnable() {
                    @Override public void run() {
                        if (web != null) web.evaluateJavascript(
                                "window.TaskForgeExportResult && "
                                        + "TaskForgeExportResult(false)", null);
                    }
                });
                return;
            }
            String safe = (name == null ? "taskforge-backup.json" : name)
                    .replaceAll("[^A-Za-z0-9._-]", "_");
            if (safe.isEmpty() || safe.startsWith(".")) safe = "taskforge-backup.json";
            pendingExport = content;
            final String fileName = safe;
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("application/json");
                    intent.putExtra(Intent.EXTRA_TITLE, fileName);
                    try {
                        startActivityForResult(intent, 43);
                    } catch (Exception e) {
                        pendingExport = null;
                        if (web != null) web.evaluateJavascript(
                                "window.TaskForgeExportResult && "
                                        + "TaskForgeExportResult(false)", null);
                    }
                }
            });
        }
    }
}
