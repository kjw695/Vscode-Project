package com.kjw.deliverytracker;

import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;

// 🔥 1. 최신 Edge-to-Edge 패키지를 추가로 불러옵니다.
import androidx.activity.EdgeToEdge; 
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        
        registerPlugin(DailyInspectionPrintPlugin.class);

        EdgeToEdge.enable(this);

        super.onCreate(savedInstanceState);

        // 2. 상단바 및 하단바 색상 강제 지정 (흰색 띠 방지)
        int myDarkColor = Color.parseColor("#111827");
        getWindow().setStatusBarColor(myDarkColor);
        getWindow().setNavigationBarColor(myDarkColor);

        // 3. 아이콘 색상 (흰색)
        WindowInsetsControllerCompat insetsController = 
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (insetsController != null) {
            insetsController.setAppearanceLightStatusBars(false); 
            insetsController.setAppearanceLightNavigationBars(false); 
        }

        View webView = getBridge().getWebView();
        if (webView != null) {
            ViewCompat.setOnApplyWindowInsetsListener(webView, (v, windowInsets) -> {
                Insets systemBars = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars());
                Insets imeInsets = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                ViewGroup.MarginLayoutParams params = (ViewGroup.MarginLayoutParams) v.getLayoutParams();

                // 상단: 0으로 붙여서 흰색 배경을 가립니다.
                params.topMargin = 0;

                // 하단: 키보드가 올라오면 키보드 높이(ime)만큼, 닫혀 있으면 시스템 내비게이션 바 높이만큼 WebView 아래 여백을 확보합니다.
                params.bottomMargin = Math.max(systemBars.bottom, imeInsets.bottom);

                v.setLayoutParams(params);
                return windowInsets;
            });
        }
    }
}
