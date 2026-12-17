package io.openpod.tv;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.provider.Settings;
import android.util.Log;

public class BootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(action) && Prefs.opensRoomOnBoot(context)
                && Settings.canDrawOverlays(context)) {
            context.startActivity(new Intent(context, DisplayActivity.class)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            return;
        }
        if (Intent.ACTION_BOOT_COMPLETED.equals(action) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            if (Prefs.isLaunchOnBoot(context)) {
                Intent svc = new Intent(context, OpenPodService.class);
                svc.setAction(OpenPodService.ACTION_START);
                try {
                    context.startForegroundService(svc);
                } catch (IllegalStateException e) {
                    Log.w("OpenPod", "Android blocked starting the background engine at boot", e);
                }
            }
        }
    }
}
