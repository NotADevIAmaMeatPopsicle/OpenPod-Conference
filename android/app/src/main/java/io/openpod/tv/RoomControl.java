package io.openpod.tv;

import android.net.Uri;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;

final class RoomControl {
    private static final String ORIGIN = "http://127.0.0.1:8080";

    private RoomControl() {}

    static boolean intercept(WebView view, WebResourceRequest request, SettingsOverlay settings) {
        if (!request.isForMainFrame()) return false;
        Uri target = request.getUrl();
        if (!target.toString().startsWith(ORIGIN + "/room-control/")) return false;
        String page = view.getUrl();
        if (settings == null || (!(ORIGIN + "/?display=1").equals(page)
                && !(ORIGIN + "/?display=2").equals(page))) return true;

        String action = target.getLastPathSegment();
        switch (action == null ? "" : action) {
            case "settings":
                settings.open();
                break;
            case "moderator":
            case "backgrounds":
            case "clear":
            case "stage-clear":
                SettingsPin.authorize(view.getContext(), () -> {
                    if (page.equals(view.getUrl()) && view.isAttachedToWindow()) {
                        view.evaluateJavascript("window.openRoomControl('" + action + "')", null);
                    }
                });
                break;
            default:
                break;
        }
        return true;
    }
}
