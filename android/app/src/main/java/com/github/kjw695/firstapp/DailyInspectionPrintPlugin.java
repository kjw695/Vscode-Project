package com.kjw.deliverytracker;

import android.Manifest;
import android.content.ContentValues;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Canvas;
import android.graphics.pdf.PdfDocument;
import android.net.Uri;
import android.media.MediaScannerConnection;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

@CapacitorPlugin(
    name = "DailyInspectionPrint",
    permissions = {
        @Permission(
            alias = "legacyStorage",
            strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE }
        )
    }
)
public class DailyInspectionPrintPlugin extends Plugin {
    private final List<WebView> activePrintViews = new ArrayList<>();

    @PluginMethod
    public void printHtml(PluginCall call) {
        final String html = call.getString("html");
        final String jobName = safeName(call.getString("name"));
        if (html == null || html.trim().isEmpty()) {
            call.reject("인쇄할 점검표 내용이 없습니다.");
            return;
        }

        getActivity().runOnUiThread(() -> {
            final WebView printWebView = createPrintWebView();
            printWebView.setWebViewClient(new WebViewClient() {
                private boolean printStarted = false;

                @Override
                public void onPageFinished(WebView view, String url) {
                    if (printStarted) return;
                    printStarted = true;
                    try {
                        PrintManager printManager = (PrintManager) getActivity()
                            .getSystemService(Context.PRINT_SERVICE);
                        if (printManager == null) {
                            releasePrintView(view);
                            call.reject("이 기기에서 인쇄 서비스를 사용할 수 없습니다.");
                            return;
                        }

                        PrintDocumentAdapter delegate = view.createPrintDocumentAdapter(jobName);
                        PrintDocumentAdapter retainedAdapter = new PrintDocumentAdapter() {
                            @Override public void onStart() { delegate.onStart(); }
                            @Override
                            public void onLayout(PrintAttributes oldAttributes, PrintAttributes newAttributes,
                                CancellationSignal cancellationSignal, LayoutResultCallback callback, Bundle extras) {
                                delegate.onLayout(oldAttributes, newAttributes, cancellationSignal, callback, extras);
                            }
                            @Override
                            public void onWrite(PageRange[] pages, ParcelFileDescriptor destination,
                                CancellationSignal cancellationSignal, WriteResultCallback callback) {
                                delegate.onWrite(pages, destination, cancellationSignal, callback);
                            }
                            @Override
                            public void onFinish() {
                                try { delegate.onFinish(); }
                                finally { releasePrintView(view); }
                            }
                        };

                        printManager.print(jobName, retainedAdapter, createPrintAttributes());
                        call.resolve();
                    } catch (Exception error) {
                        releasePrintView(view);
                        call.reject("PDF 인쇄 화면을 열지 못했습니다: " + error.getMessage());
                    }
                }
            });
            printWebView.loadDataWithBaseURL("https://localhost/", html, "text/html", "UTF-8", null);
        });
    }

    @PluginMethod
    public void exportPdf(PluginCall call) {
        if (requiresLegacyDownloadsPermission(call)
            && getPermissionState("legacyStorage") != PermissionState.GRANTED) {
            requestPermissionForAlias("legacyStorage", call, "legacyStoragePermissionCallback");
            return;
        }
        exportPdfAfterPermission(call);
    }

    @PermissionCallback
    private void legacyStoragePermissionCallback(PluginCall call) {
        if (getPermissionState("legacyStorage") != PermissionState.GRANTED) {
            call.reject("PDF를 다운로드 폴더에 저장하려면 저장 권한이 필요합니다.");
            return;
        }
        exportPdfAfterPermission(call);
    }

    private boolean requiresLegacyDownloadsPermission(PluginCall call) {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.Q
            && "save".equals(call.getString("action", "save"));
    }

    private void exportPdfAfterPermission(PluginCall call) {
        final String html = call.getString("html");
        final String jobName = safeName(call.getString("name"));
        final String action = call.getString("action", "save");
        if (html == null || html.trim().isEmpty()) {
            call.reject("저장하거나 공유할 점검표 내용이 없습니다.");
            return;
        }

        renderPdf(html, jobName, call, pdfFile -> {
            try {
                if ("save".equals(action)) {
                    Uri savedUri = savePdfToDownloads(pdfFile, jobName + ".pdf");
                    JSObject result = new JSObject();
                    result.put("uri", savedUri.toString());
                    result.put("fileName", jobName + ".pdf");
                    call.resolve(result);
                } else if ("kakao".equals(action) || "share".equals(action) || "sms".equals(action)) {
                    sharePdf(pdfFile, jobName + ".pdf", action);
                    call.resolve();
                } else {
                    call.reject("지원하지 않는 PDF 작업입니다.");
                }
            } catch (Exception error) {
                call.reject("PDF 파일 처리에 실패했습니다: " + error.getMessage());
            }
        });
    }

    @PluginMethod
    public void openPdf(PluginCall call) {
        String uriValue = call.getString("uri");
        if (uriValue == null || uriValue.trim().isEmpty()) {
            call.reject("열 PDF 파일을 찾을 수 없습니다.");
            return;
        }
        try {
            Uri uri = Uri.parse(uriValue);
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(uri, "application/pdf");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            getActivity().startActivity(Intent.createChooser(intent, "PDF 열기"));
            call.resolve();
        } catch (Exception error) {
            call.reject("PDF를 열 수 있는 앱을 찾지 못했습니다: " + error.getMessage());
        }
    }

    private void renderPdf(String html, String jobName, PluginCall call, PdfReadyCallback callback) {
        getActivity().runOnUiThread(() -> {
            final WebView webView = createPrintWebView(true);
            // WebView는 Activity의 View 계층에 붙인 상태에서 전체 문서를 캡처합니다.
            final ViewGroup contentRoot = getActivity().findViewById(android.R.id.content);
            if (contentRoot == null) {
                releasePrintView(webView);
                call.reject("PDF 렌더링 화면을 준비하지 못했습니다.");
                return;
            }

            // FrameLayout.LayoutParams를 사용해야 Activity contentRoot에 정상 배치됩니다.
            contentRoot.addView(webView, 0, new FrameLayout.LayoutParams(1123, 794));
            webView.setFocusable(false);
            webView.setFocusableInTouchMode(false);
            webView.setLayerType(View.LAYER_TYPE_SOFTWARE, null);
            webView.setHorizontalScrollBarEnabled(false);
            webView.setVerticalScrollBarEnabled(false);

            webView.addJavascriptInterface(new Object() {
                @JavascriptInterface
                public void onReady(String metrics) {
                    getActivity().runOnUiThread(() -> {
                        try {
                            if ("timeout".equals(metrics)) {
                                releasePrintView(webView);
                                call.reject("서명 이미지 준비가 완료되지 않아 PDF를 만들지 못했습니다. 다시 시도해주세요.");
                                return;
                            }

                            String[] parts = metrics.split("\\\\|", 3);
                            if (parts.length < 2) {
                                releasePrintView(webView);
                                call.reject("PDF 페이지 정보를 읽지 못했습니다.");
                                return;
                            }

                            int contentHeight = Integer.parseInt(parts[0]);
                            int detailTop = Integer.parseInt(parts[1]);
                            List<Integer> detailRowEnds = parseBreakPoints(
                                parts.length > 2 ? parts[2] : "");

                            if (contentHeight <= 0 || detailTop <= 0 || contentHeight <= detailTop) {
                                releasePrintView(webView);
                                call.reject("불량 점검 및 조치 기록 영역을 PDF 원본에서 찾지 못했습니다.");
                                return;
                            }

                            writePdfFromWebView(webView, jobName, contentHeight, detailTop,
                                detailRowEnds, call, callback);
                        } catch (Exception error) {
                            releasePrintView(webView);
                            call.reject("PDF 페이지 정보를 읽지 못했습니다: " + error.getMessage());
                        }
                    });
                }
            }, "PdfBridge");

            webView.setWebViewClient(new WebViewClient() {
                private boolean started = false;

                @Override
                public void onPageFinished(WebView view, String url) {
                    if (started) return;
                    started = true;

                    String readyScript =
                        "(function(){" +
                        "var attempts=0;" +
                        "function waitForReady(){" +
                        "if(!window.__dailyInspectionPrintReady){if(attempts++<200){setTimeout(waitForReady,50);return;}window.PdfBridge.onReady('timeout');return;}" +
                        "var images=Array.prototype.slice.call(document.images||[]);" +
                        "Promise.all(images.map(function(img){return img.complete?Promise.resolve():new Promise(function(resolve){img.addEventListener('load',resolve,{once:true});img.addEventListener('error',resolve,{once:true});});}))" +
                        ".then(function(){" +
                        "requestAnimationFrame(function(){requestAnimationFrame(function(){" +
                        "var detail=document.querySelector('.detail');" +
                        "var detailTop=detail?Math.round(detail.getBoundingClientRect().top+window.scrollY):0;" +
                        "var detailBottom=detail?Math.round(detail.getBoundingClientRect().bottom+window.scrollY):0;" +
                        "var rows=Array.prototype.slice.call(document.querySelectorAll('.detail-table tbody tr'));" +
                        "var rowEnds=rows.map(function(row){return Math.round(row.getBoundingClientRect().bottom+window.scrollY);}).filter(function(v){return v>detailTop;});" +
                        "var height=Math.max(document.documentElement.scrollHeight,document.body?document.body.scrollHeight:0,detailBottom);" +
                        "window.PdfBridge.onReady(String(height)+'|'+String(detailTop)+'|'+rowEnds.join(','));" +
                        "});});" +
                        "});" +
                        "}" +
                        "waitForReady();" +
                        "})();";
                    view.evaluateJavascript(readyScript, null);
                }
            });

            // WebView viewport를 A4 가로 기준으로 고정합니다.
            String pdfHtml = html
                .replace("width=device-width", "width=1123")
                .replace("</style>",
                    ".toolbar{display:none!important}" +
                    "#preview-content{zoom:1!important;height:auto!important}" +
                    "html,body{height:auto!important;overflow:visible!important;margin:0!important}" +
                    ".detail{border:0!important;margin:0!important;padding:0!important}" +
                    "</style>");
            webView.loadDataWithBaseURL("https://localhost/", pdfHtml, "text/html", "UTF-8", null);
        });
    }

    private void writePdfFromWebView(WebView webView, String jobName, int contentHeight,
        int detailTop, List<Integer> detailRowEnds, PluginCall call, PdfReadyCallback callback) {
        final int pageWidthPx = 1123;
        final int pageHeightPx = 794;
        final int pdfPageWidth = 842;
        final int pdfPageHeight = 595;
        final float scale = (float) pdfPageWidth / (float) pageWidthPx;
        final File output = new File(getContext().getCacheDir(),
            "daily-inspection-" + System.currentTimeMillis() + ".pdf");
        final PdfDocument document = new PdfDocument();

        try {
            // 첫 페이지는 불량 점검 기록(.detail)이 시작되는 지점까지 전체를 담습니다.
            int firstPageHeight = detailTop;
            if (firstPageHeight <= 0) {
                throw new IOException("일상점검표의 첫 페이지 높이를 확인하지 못했습니다.");
            }

            // 11월 23일 방식: WebView를 문서 전체 높이로 확장하고 Canvas 좌표로 페이지를 나눕니다.
            int fullViewHeight = Math.max(pageHeightPx, Math.min(contentHeight, 16000));
            webView.setLayoutParams(new FrameLayout.LayoutParams(pageWidthPx, fullViewHeight));
            webView.measure(
                View.MeasureSpec.makeMeasureSpec(pageWidthPx, View.MeasureSpec.EXACTLY),
                View.MeasureSpec.makeMeasureSpec(fullViewHeight, View.MeasureSpec.EXACTLY)
            );
            webView.layout(0, 0, pageWidthPx, fullViewHeight);
            webView.requestLayout();
            webView.invalidate();

            drawPdfPage(webView, document, output, contentHeight, detailRowEnds,
                0, firstPageHeight, 1, pageWidthPx, pageHeightPx,
                pdfPageWidth, pdfPageHeight, scale, call, callback);
        } catch (Exception error) {
            try { document.close(); } catch (Exception ignored) { }
            output.delete();
            releasePrintView(webView);
            call.reject("PDF 페이지를 준비하지 못했습니다: " + error.getMessage());
        }
    }

    private void drawPdfPage(WebView webView, PdfDocument document, File output,
        int contentHeight, List<Integer> detailRowEnds, int offset, int pageContentHeight,
        int pageNumber, int pageWidthPx, int pageHeightPx, int pdfPageWidth,
        int pdfPageHeight, float scale, PluginCall call, PdfReadyCallback callback) {

        if (offset >= contentHeight) {
            try {
                try (FileOutputStream stream = new FileOutputStream(output)) {
                    document.writeTo(stream);
                }
                document.close();
                releasePrintView(webView);

                if (!output.exists() || output.length() < 500) {
                    output.delete();
                    call.reject("PDF 파일이 비어 있습니다. 다시 시도해주세요.");
                    return;
                }
                callback.onReady(output);
            } catch (Exception error) {
                try { document.close(); } catch (Exception ignored) { }
                output.delete();
                releasePrintView(webView);
                call.reject("PDF 파일을 완성하지 못했습니다: " + error.getMessage());
            }
            return;
        }

        if (pageNumber > 100) {
            try { document.close(); } catch (Exception ignored) { }
            output.delete();
            releasePrintView(webView);
            call.reject("점검표가 너무 길어 PDF 페이지를 모두 만들지 못했습니다.");
            return;
        }

        int nextOffset;
        if (pageNumber == 1) {
            nextOffset = pageContentHeight;
        } else {
            nextOffset = Math.min(offset + pageHeightPx, contentHeight);

            // 조치기록 표의 행이 페이지 중간에서 잘리지 않도록 마지막 행 끝으로 경계를 조정합니다.
            int lastSafeRowEnd = -1;
            for (Integer rowEnd : detailRowEnds) {
                if (rowEnd == null || rowEnd <= offset) continue;
                if (rowEnd <= nextOffset) {
                    lastSafeRowEnd = rowEnd;
                } else {
                    break;
                }
            }
            if (lastSafeRowEnd > offset + 160 && lastSafeRowEnd < nextOffset) {
                nextOffset = lastSafeRowEnd;
            }
        }

        if (nextOffset <= offset) {
            nextOffset = Math.min(offset + pageHeightPx, contentHeight);
        }

        final int pageEndOffset = nextOffset;
        final int clipHeight = pageNumber == 1
            ? pageContentHeight
            : Math.min(pageHeightPx, pageEndOffset - offset);

        webView.postVisualStateCallback(pageNumber, new WebView.VisualStateCallback() {
            @Override
            public void onComplete(long requestId) {
                try {
                    PdfDocument.PageInfo pageInfo = new PdfDocument.PageInfo.Builder(
                        pdfPageWidth, pdfPageHeight, pageNumber).create();
                    PdfDocument.Page page = document.startPage(pageInfo);
                    Canvas canvas = page.getCanvas();
                    canvas.drawColor(Color.WHITE);
                    canvas.save();

                    // 첫 페이지 전체는 A4 한 장에 맞추고, 상세기록 페이지는 기존 배율을 유지합니다.
                    float pageScale = pageNumber == 1
                        ? Math.min(scale, (float) pdfPageHeight / (float) clipHeight)
                        : scale;
                    float pageLeft = (pdfPageWidth - (pageWidthPx * pageScale)) / 2.0f;
                    canvas.translate(pageLeft, 0);
                    canvas.scale(pageScale, pageScale);
                    canvas.clipRect(0, 0, pageWidthPx, clipHeight);
                    canvas.translate(0, -offset);
                    webView.draw(canvas);
                    canvas.restore();
                    document.finishPage(page);

                    drawPdfPage(webView, document, output, contentHeight, detailRowEnds,
                        pageEndOffset, pageHeightPx, pageNumber + 1,
                        pageWidthPx, pageHeightPx, pdfPageWidth, pdfPageHeight,
                        scale, call, callback);
                } catch (Exception error) {
                    try { document.close(); } catch (Exception ignored) { }
                    output.delete();
                    releasePrintView(webView);
                    call.reject("PDF 페이지 " + pageNumber + "를 생성하지 못했습니다: " + error.getMessage());
                }
            }
        });
    }

    private List<Integer> parseBreakPoints(String values) {
        List<Integer> points = new ArrayList<>();
        if (values == null || values.trim().isEmpty()) return points;
        for (String value : values.split(",")) {
            try {
                int point = Integer.parseInt(value.trim());
                if (point > 0 && !points.contains(point)) points.add(point);
            } catch (NumberFormatException ignored) { }
        }
        return points;
    }

    private WebView createPrintWebView() {
        return createPrintWebView(false);
    }

    private WebView createPrintWebView(boolean enableJavascript) {
        WebView webView = new WebView(getActivity());
        webView.setBackgroundColor(Color.WHITE);
        webView.getSettings().setJavaScriptEnabled(enableJavascript);
        webView.getSettings().setLoadWithOverviewMode(false);
        webView.getSettings().setUseWideViewPort(true);
        webView.setInitialScale(100);
        activePrintViews.add(webView);
        return webView;
    }

    private PrintAttributes createPrintAttributes() {
        return new PrintAttributes.Builder()
            .setMediaSize(PrintAttributes.MediaSize.ISO_A4.asLandscape())
            .setResolution(new PrintAttributes.Resolution(
                "daily-inspection-300dpi", "일상점검표 300dpi", 300, 300))
            .setColorMode(PrintAttributes.COLOR_MODE_COLOR)
            .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
            .build();
    }

    private Uri savePdfToDownloads(File source, String fileName) throws IOException {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ContentValues values = new ContentValues();
            values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
            values.put(MediaStore.Downloads.MIME_TYPE, "application/pdf");
            values.put(MediaStore.Downloads.RELATIVE_PATH,
                Environment.DIRECTORY_DOWNLOADS + "/택배메이트");
            values.put(MediaStore.Downloads.IS_PENDING, 1);

            Uri uri = getContext().getContentResolver().insert(
                MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
            if (uri == null) throw new IOException("다운로드 폴더에 파일을 만들지 못했습니다.");

            try (InputStream input = new FileInputStream(source);
                 OutputStream output = getContext().getContentResolver().openOutputStream(uri)) {
                if (output == null) throw new IOException("저장 파일을 열지 못했습니다.");
                copy(input, output);
            } catch (IOException error) {
                getContext().getContentResolver().delete(uri, null, null);
                throw error;
            }

            ContentValues completed = new ContentValues();
            completed.put(MediaStore.Downloads.IS_PENDING, 0);
            getContext().getContentResolver().update(uri, completed, null, null);
            return uri;
        }

        File downloadsRoot = Environment.getExternalStoragePublicDirectory(
            Environment.DIRECTORY_DOWNLOADS);
        if (downloadsRoot == null) {
            throw new IOException("공용 다운로드 폴더를 찾지 못했습니다.");
        }
        File downloads = new File(downloadsRoot, "택배메이트");
        if ((!downloadsRoot.exists() && !downloadsRoot.mkdirs())
            || (!downloads.exists() && !downloads.mkdirs())) {
            throw new IOException("다운로드 폴더를 만들지 못했습니다.");
        }
        File destination = new File(downloads, fileName);
        try (InputStream input = new FileInputStream(source);
             OutputStream output = new FileOutputStream(destination)) {
            copy(input, output);
        }
        MediaScannerConnection.scanFile(
            getContext(),
            new String[] { destination.getAbsolutePath() },
            new String[] { "application/pdf" },
            null
        );
        return FileProvider.getUriForFile(getContext(),
            getContext().getPackageName() + ".fileprovider", destination);
    }

    private void sharePdf(File pdfFile, String fileName, String action) throws Exception {
        Uri uri = FileProvider.getUriForFile(getContext(),
            getContext().getPackageName() + ".fileprovider", pdfFile);
        Intent intent = new Intent(Intent.ACTION_SEND);
        intent.setType("application/pdf");
        intent.putExtra(Intent.EXTRA_STREAM, uri);
        intent.putExtra(Intent.EXTRA_SUBJECT, fileName);
        intent.setClipData(ClipData.newUri(getContext().getContentResolver(), fileName, uri));
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

        if ("kakao".equals(action)) {
            try {
                getContext().getPackageManager().getPackageInfo("com.kakao.talk", PackageManager.GET_ACTIVITIES);
            } catch (PackageManager.NameNotFoundException notInstalled) {
                throw new Exception("카카오톡이 설치되어 있지 않거나 앱 정보를 확인할 수 없습니다. 카카오톡 설치 후 다시 시도해주세요.");
            }
            intent.setPackage("com.kakao.talk");
            getActivity().startActivity(intent);
            return;
        }

        String chooserTitle = "sms".equals(action) ? "PDF를 첨부할 문자 앱 선택" : "PDF 공유";
        getActivity().startActivity(Intent.createChooser(intent, chooserTitle));
    }

    private String safeName(String requestedName) {
        String name = requestedName == null || requestedName.trim().isEmpty()
            ? "일상점검표"
            : requestedName.trim();
        return name.replaceAll("[\\/:*?\"<>|]", "_");
    }

    private void copy(InputStream input, OutputStream output) throws IOException {
        byte[] buffer = new byte[8192];
        int length;
        while ((length = input.read(buffer)) != -1) output.write(buffer, 0, length);
        output.flush();
    }

    private void closeQuietly(ParcelFileDescriptor descriptor) {
        if (descriptor == null) return;
        try { descriptor.close(); } catch (IOException ignored) { }
    }

    private void releasePrintView(WebView view) {
        if (view == null) return;
        activePrintViews.remove(view);
        view.post(() -> {
            try {
                if (view.getParent() instanceof ViewGroup) {
                    ((ViewGroup) view.getParent()).removeView(view);
                }
                view.stopLoading();
                view.destroy();
            } catch (Exception ignored) {
                // 인쇄 또는 PDF 생성 완료 후 WebView 정리 중 발생하는 예외는 무시합니다.
            }
        });
    }

    private interface PdfReadyCallback {
        void onReady(File file);
    }
}