package com.arj.taskforge;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.view.View;
import android.widget.RemoteViews;

import java.util.Calendar;
import java.util.Locale;

/**
 * TaskForge home-screen widget © A.R.J.
 *
 * Shows today's open tasks plus overdue count and a quick-add button.
 * The page pushes an exact summary through the native bridge on every
 * save (see MainActivity.NativeBridge.updateWidget); this provider only
 * renders that stored summary. If the summary is missing or from an
 * earlier day it says so instead of presenting stale rows as today.
 * Resource ids are resolved by name because this shell builds without
 * a generated R class.
 */
public class TodayWidgetProvider extends AppWidgetProvider {
    static final String PREFS = "taskforge-widget";
    static final int MAX_ROWS = 5;

    static String todayKey() {
        Calendar c = Calendar.getInstance();
        return String.format(Locale.US, "%04d-%02d-%02d",
                c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1,
                c.get(Calendar.DAY_OF_MONTH));
    }

    private static int id(Context ctx, String name, String type) {
        return ctx.getResources().getIdentifier(name, type, ctx.getPackageName());
    }

    private static PendingIntent openApp(Context ctx, int requestCode,
                                         String action, String taskId) {
        Intent intent = new Intent(ctx, MainActivity.class);
        intent.setAction(action);
        intent.setData(Uri.parse("taskforge://widget/" + requestCode));
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (taskId != null && taskId.matches("[A-Za-z0-9_-]{1,64}"))
            intent.putExtra("taskId", taskId);
        if ("com.arj.taskforge.WIDGET_QUICK_ADD".equals(action))
            intent.putExtra("quickAdd", true);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getActivity(ctx, requestCode, intent, flags);
    }

    static void render(Context ctx, AppWidgetManager manager, int widgetId) {
        int layout = id(ctx, "widget_taskforge", "layout");
        if (layout == 0) return;
        RemoteViews views = new RemoteViews(ctx.getPackageName(), layout);
        SharedPreferences prefs =
                ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String date = prefs.getString("date", "");
        boolean fresh = todayKey().equals(date);
        String subtitle = fresh
                ? prefs.getString("subtitle", "")
                : "Open TaskForge to refresh";
        views.setTextViewText(id(ctx, "widget_title", "id"), "TaskForge · Today");
        views.setTextViewText(id(ctx, "widget_subtitle", "id"),
                subtitle == null ? "" : subtitle);
        String rowsText = fresh ? prefs.getString("rows", "") : "";
        String idsText = fresh ? prefs.getString("ids", "") : "";
        String[] rows = (rowsText == null || rowsText.isEmpty())
                ? new String[0] : rowsText.split("\n", -1);
        String[] ids = (idsText == null || idsText.isEmpty())
                ? new String[0] : idsText.split("\n", -1);
        for (int i = 0; i < MAX_ROWS; i++) {
            int rowId = id(ctx, "widget_row" + (i + 1), "id");
            if (rowId == 0) continue;
            if (i < rows.length && !rows[i].isEmpty()) {
                views.setViewVisibility(rowId, View.VISIBLE);
                views.setTextViewText(rowId, rows[i]);
                String taskId = i < ids.length ? ids[i] : null;
                views.setOnClickPendingIntent(rowId,
                        openApp(ctx, 100 + i, "com.arj.taskforge.WIDGET_TASK", taskId));
            } else {
                views.setViewVisibility(rowId, View.GONE);
            }
        }
        views.setOnClickPendingIntent(id(ctx, "widget_root", "id"),
                openApp(ctx, 90, "com.arj.taskforge.WIDGET_OPEN", null));
        views.setOnClickPendingIntent(id(ctx, "widget_add", "id"),
                openApp(ctx, 91, "com.arj.taskforge.WIDGET_QUICK_ADD", null));
        manager.updateAppWidget(widgetId, views);
    }

    static void renderAll(Context ctx) {
        AppWidgetManager manager = AppWidgetManager.getInstance(ctx);
        if (manager == null) return;
        int[] widgetIds = manager.getAppWidgetIds(
                new ComponentName(ctx, TodayWidgetProvider.class));
        for (int widgetId : widgetIds) render(ctx, manager, widgetId);
    }

    @Override
    public void onUpdate(Context ctx, AppWidgetManager manager, int[] widgetIds) {
        for (int widgetId : widgetIds) render(ctx, manager, widgetId);
    }
}
