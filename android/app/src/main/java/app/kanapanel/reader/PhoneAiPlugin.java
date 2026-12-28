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
import java.util.HashMap;
import java.util.Map;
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
    private final Map<String, Translator> translators = new HashMap<>();

    private synchronized GenerativeModelFutures ai() {
        if (ai == null) ai = GenerativeModelFutures.from(Generation.INSTANCE.getClient());
        return ai;
    }

    /** The code that ML Kit uses for a language of the app, or null if it cannot translate it. */
    private static String language(PluginCall call, String name) {
        String tag = call.getString(name, "");
        if (tag.equals("fil")) return TranslateLanguage.TAGALOG;
        return TranslateLanguage.fromLanguageTag(tag.split("-")[0]);
    }

    /** The translator between the two languages of a call, or null if ML Kit does not have it. */
    private synchronized Translator translator(PluginCall call) {
        String source = language(call, "source");
        String target = language(call, "target");
        if (source == null || target == null || source.equals(target)) return null;
        return translators.computeIfAbsent(
            source + ">" + target,
            (pair) ->
                Translation.getClient(new TranslatorOptions.Builder().setSourceLanguage(source).setTargetLanguage(target).build())
        );
    }

    private boolean isDownloaded(String language) throws Exception {
        // English comes with every other language
        if (language.equals(TranslateLanguage.ENGLISH)) return true;
        TranslateRemoteModel model = new TranslateRemoteModel.Builder(language).build();
        return Tasks.await(RemoteModelManager.getInstance().isModelDownloaded(model), 10, TimeUnit.SECONDS);
    }

    private String translatorStatus(PluginCall call) throws Exception {
        if (translator(call) == null) return "none";
        return isDownloaded(language(call, "source")) && isDownloaded(language(call, "target")) ? "ready" : "download";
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
            String translator = translatorStatus(call);
            return new JSObject().put("ai", aiStatus()).put("translator", translator);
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
            Translator translator = translator(call);
            if (translator == null) throw new IllegalArgumentException("The offline translator does not have this language.");
            Tasks.await(translator.downloadModelIfNeeded(new DownloadConditions.Builder().build()));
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
        inBackground(call, () -> {
            Translator translator = translator(call);
            if (translator == null) throw new IllegalArgumentException("The offline translator does not have this language.");
            return new JSObject().put("text", Tasks.await(translator.translate(text), 60, TimeUnit.SECONDS));
        });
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
        translators.values().forEach(Translator::close);
        background.shutdown();
    }
}
