package app.kanapanel.reader;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions;
import com.google.mlkit.vision.text.devanagari.DevanagariTextRecognizerOptions;
import com.google.mlkit.vision.text.japanese.JapaneseTextRecognizerOptions;
import com.google.mlkit.vision.text.korean.KoreanTextRecognizerOptions;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

/** On-device ML Kit OCR. Images and recognized text stay in the app process. */
@CapacitorPlugin(name = "LocalOcr")
public class LocalOcrPlugin extends Plugin {
    private final ExecutorService background = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void recognize(PluginCall call) {
        String data = call.getString("image", "");
        String language = call.getString("language", "").toLowerCase();
        if (data.isEmpty()) {
            call.reject("A page image is required.");
            return;
        }
        background.execute(() -> {
            TextRecognizer recognizer = null;
            try {
                String base64 = data.contains(",") ? data.substring(data.indexOf(',') + 1) : data;
                byte[] bytes = Base64.decode(base64, Base64.DEFAULT);
                Bitmap bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                if (bitmap == null) throw new IllegalArgumentException("Could not decode the page image.");
                String code = language.split("-")[0];
                if (code.equals("ja")) recognizer = TextRecognition.getJapaneseClient(JapaneseTextRecognizerOptions.DEFAULT_OPTIONS);
                else if (code.equals("ko")) recognizer = TextRecognition.getKoreanClient(KoreanTextRecognizerOptions.DEFAULT_OPTIONS);
                else if (code.equals("zh")) recognizer = TextRecognition.getChineseClient(ChineseTextRecognizerOptions.DEFAULT_OPTIONS);
                else if (code.equals("hi") || code.equals("mr") || code.equals("ne")) recognizer = TextRecognition.getDevanagariClient(DevanagariTextRecognizerOptions.DEFAULT_OPTIONS);
                else if (code.matches("[a-z]{2,3}")) recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
                else throw new IllegalArgumentException("This language is not available in Android's local OCR yet.");

                Text result = Tasks.await(recognizer.process(InputImage.fromBitmap(bitmap, 0)), 60, TimeUnit.SECONDS);
                JSArray boxes = new JSArray();
                for (Text.TextBlock block : result.getTextBlocks()) {
                    android.graphics.Rect box = block.getBoundingBox();
                    if (box == null) continue;
                    boxes.put(new JSObject()
                        .put("text", block.getText())
                        .put("x", Math.max(0, Math.min(1, (double) box.left / bitmap.getWidth())))
                        .put("y", Math.max(0, Math.min(1, (double) box.top / bitmap.getHeight())))
                        .put("width", Math.max(0, Math.min(1, (double) box.width() / bitmap.getWidth())))
                        .put("height", Math.max(0, Math.min(1, (double) box.height() / bitmap.getHeight()))));
                }
                call.resolve(new JSObject().put("text", result.getText()).put("boxes", boxes));
                bitmap.recycle();
            } catch (Exception err) {
                Throwable cause = err.getCause() != null ? err.getCause() : err;
                call.reject(cause.getMessage() == null ? "Local OCR failed." : cause.getMessage());
            } finally {
                if (recognizer != null) recognizer.close();
            }
        });
    }
}
