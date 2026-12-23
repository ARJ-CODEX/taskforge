package com.arj.taskforge;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Re-arms persisted TaskForge reminders after a reboot or app update,
 * so reminders survive without opening the app first (H5). By A.R.J.
 * Note: Android does not deliver BOOT_COMPLETED to force-stopped apps;
 * opening TaskForge once re-syncs everything from the task list.
 */
public class BootReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context ctx, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(action)
                || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            MainActivity.reschedulePersistedReminders(ctx);
        }
    }
}
