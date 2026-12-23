package com.arj.taskforge;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;

/** Posts a TaskForge task reminder notification. By A.R.J. */
public class ReminderReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context ctx, Intent intent) {
        if (intent == null) return;
        String title = intent.getStringExtra("title");
        if (title == null || title.isEmpty()) title = "Task reminder";
        String taskId = intent.getStringExtra("taskId");
        MainActivity.ensureChannel(ctx);

        Intent open = new Intent(ctx, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        /* Carry the task id so the tap opens that task (H7); the data
           URI keeps each task's PendingIntent distinct. */
        if (taskId != null) {
            open.putExtra("taskId", taskId);
            open.setData(Uri.parse("taskforge://task/" + Uri.encode(taskId)));
        }
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= 23) flags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent content = PendingIntent.getActivity(ctx,
                taskId == null ? 0 : taskId.hashCode(), open, flags);

        Notification.Builder builder = Build.VERSION.SDK_INT >= 26
                ? new Notification.Builder(ctx, MainActivity.CHANNEL_ID)
                : new Notification.Builder(ctx);
        Notification n = builder
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle("TaskForge reminder")
                .setContentText(title)
                .setStyle(new Notification.BigTextStyle().bigText(title))
                .setContentIntent(content)
                .setAutoCancel(true)
                .build();
        NotificationManager nm =
                (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (taskId != null) MainActivity.removePersistedReminder(ctx, taskId);
        if (nm != null) {
            /* Tag = task id: hashCode collisions cannot replace another
               task's notification. */
            nm.notify(taskId == null ? "taskforge" : taskId, 1, n);
        }
    }
}
