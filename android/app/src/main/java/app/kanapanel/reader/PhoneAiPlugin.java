package app.kanapanel.reader;

import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.common.model.DownloadConditions;
import com.google.mlkit.common.model.RemoteModelManager;
import com.google.mlkit.genai.common.DownloadCallback;
import com.google.mlkit.genai.common.FeatureStatus;
import com.google.mlkit.genai.common.GenAiException;
import com.google.mlkit.genai.prompt.Generation;
import com.google.mlkit.genai.prompt.java.GenerativeModelFutures;
import com.google.mlkit.nl.translate.TranslateLanguage;
import com.google.mlkit.nl.translate.TranslateRemoteModel;
import com.google.mlkit.nl.translate.Translation;
import com.google.mlkit.nl.translate.Translator;
import com.google.mlkit.nl.translate.TranslatorOptions;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/**
 * What the phone can do by itself: ask its built-in AI (Gemini Nano, on some Pixel, Samsung and other
 * phones) and translate with a small offline translator, which works on every phone.
 */
@CapacitorPlugin(
    name = "PhoneAi",
    permissions = @Permission(alias = "localNetwork", strings = { "android.permission.ACCESS_LOCAL_NETWORK" })
)
public class PhoneAiPlugin extends Plugin {

    private interface Work {
        JSObject run() throws Exception;
    }

    private final ExecutorService background = Executors.newCachedThreadPool();
    private GenerativeModelFutures ai;
    private Translator translator;

    private synchronized GenerativeModelFutures ai() {
        if (ai == null) ai = GenerativeModelFutures.from(Generation.INSTANCE.getClient());
        return ai;
    }

    private synchronized Translator translator() {
        if (translator == null) {
            translator = Translation.getClient(
                new TranslatorOptions.Builder()
                    .setSourceLanguage(TranslateLanguage.JAPANESE)
                    .setTargetLanguage(TranslateLanguage.ENGLISH)
                    .build()
            );
        }
        return translator;
    }

    private void inBackground(PluginCall call, Work work) {
        background.execute(() -> {
            try {
                call.resolve(work.run());
            } catch (Exception err) {
                Throwable cause = err.getCause() != null ? err.getCause() : err;
                call.reject(String.valueOf(cause.getMessage()), cause.getClass().getSimpleName());
            }
        });
    }

    private String aiStatus() {
        try {
            int status = ai().checkStatus().get(10, TimeUnit.SECONDS);
            if (status == FeatureStatus.AVAILABLE) return "ready";
            return status == FeatureStatus.UNAVAILABLE ? "none" : "download";
        } catch (Exception | LinkageError err) {
            // Phones without Google's AI service cannot answer
            return "none";
        }
    }

    @PluginMethod
    public void status(PluginCall call) {
        inBackground(call, () -> {
            TranslateRemoteModel japanese = new TranslateRemoteModel.Builder(TranslateLanguage.JAPANESE).build();
            boolean downloaded = Tasks.await(RemoteModelManager.getInstance().isModelDownloaded(japanese), 10, TimeUnit.SECONDS);
            return new JSObject().put("ai", aiStatus()).put("translator", downloaded ? "ready" : "download");
        });
    }

    @PluginMethod
    public void downloadAi(PluginCall call) {
        inBackground(call, () -> {
            ai().download(new DownloadCallback() {
                private long total;

                @Override
                public void onDownloadStarted(long bytesToDownload) {
                    total = bytesToDownload;
                }

                @Override
                public void onDownloadProgress(long bytesDownloaded) {
                    if (total > 0) notifyListeners("progress", new JSObject().put("percent", (100 * bytesDownloaded) / total));
                }

                @Override
                public void onDownloadCompleted() {}

                @Override
                public void onDownloadFailed(GenAiException err) {}
            }).get();
            return new JSObject();
        });
    }

    @PluginMethod
    public void downloadTranslator(PluginCall call) {
        inBackground(call, () -> {
            Tasks.await(translator().downloadModelIfNeeded(new DownloadConditions.Builder().build()));
            return new JSObject();
        });
    }

    @PluginMethod
    public void ask(PluginCall call) {
        String prompt = call.getString("prompt", "");
        inBackground(call, () -> {
            String text = ai().generateContent(prompt).get(60, TimeUnit.SECONDS).getCandidates().get(0).getText();
            return new JSObject().put("text", text);
        });
    }

    @PluginMethod
    public void translate(PluginCall call) {
        String text = call.getString("text", "");
        inBackground(call, () -> new JSObject().put("text", Tasks.await(translator().translate(text), 60, TimeUnit.SECONDS)));
    }

    @PluginMethod
    public void allowLocalNetwork(PluginCall call) {
        if (Build.VERSION.SDK_INT < 37 || getPermissionState("localNetwork") == PermissionState.GRANTED) {
            call.resolve(new JSObject().put("changed", false));
        } else {
            requestPermissionForAlias("localNetwork", call, "localNetworkAnswered");
        }
    }

    @PermissionCallback
    private void localNetworkAnswered(PluginCall call) {
        call.resolve(new JSObject().put("changed", getPermissionState("localNetwork") == PermissionState.GRANTED));
    }

    @Override
    protected void handleOnDestroy() {
        if (translator != null) translator.close();
        background.shutdown();
    }
}
