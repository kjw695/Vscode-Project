package com.kjw.deliverytracker;

import android.app.Activity;
import android.os.Build;
import android.view.View;

import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "WindowInsets")
public class WindowInsetsPlugin extends Plugin {
    @PluginMethod
    public void getWindowInsets(PluginCall call) {
        Activity activity = getActivity();
        if (activity == null) {
            call.reject("화면 안전 영역 정보를 가져올 수 없습니다.");
            return;
        }

        activity.runOnUiThread(() -> {
            int topInsetPx = 0;
            View decorView = activity.getWindow().getDecorView();
            WindowInsetsCompat windowInsets = ViewCompat.getRootWindowInsets(decorView);

            if (windowInsets != null) {
                Insets safeTopInsets = windowInsets.getInsets(
                    WindowInsetsCompat.Type.statusBars() | WindowInsetsCompat.Type.displayCutout()
                );
                topInsetPx = safeTopInsets.top;
            }

            // Root insets may not be attached during the first activity frame.
            // Use Android's status-bar dimension as a fallback.
            if (topInsetPx <= 0) {
                int resourceId = activity.getResources().getIdentifier(
                    "status_bar_height",
                    "dimen",
                    "android"
                );
                if (resourceId > 0) {
                    topInsetPx = activity.getResources().getDimensionPixelSize(resourceId);
                }
            }

            float density = activity.getResources().getDisplayMetrics().density;
            double statusBarTop = density > 0 ? (double) topInsetPx / density : topInsetPx;

            JSObject result = new JSObject();
            result.put("statusBarTop", statusBarTop);
            // AdMob 7.2.0 applies the native top inset itself on Android 15+.
            // Earlier Android versions need this inset passed as the banner margin.
            result.put("bannerTopMargin", Build.VERSION.SDK_INT >= 35 ? 0.0 : statusBarTop);
            result.put("apiLevel", Build.VERSION.SDK_INT);
            call.resolve(result);
        });
    }
}
