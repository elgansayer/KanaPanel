import SwiftUI
import Capacitor
import Vision
import ImageIO

private final class LocalOcrPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "LocalOcrPlugin"
    let jsName = "LocalOcr"
    let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "recognize", returnType: CAPPluginReturnPromise)]

    @objc func recognize(_ call: CAPPluginCall) {
        guard let raw = call.getString("image"),
              let comma = raw.firstIndex(of: ","),
              let data = Data(base64Encoded: String(raw[raw.index(after: comma)...]), options: .ignoreUnknownCharacters),
              let source = CGImageSourceCreateWithData(data as CFData, nil),
              let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
            call.reject("Could not read the comic page image.")
            return
        }
        let language = call.getString("language") ?? "en"
        let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
        let rawOrientation = (properties?[kCGImagePropertyOrientation] as? NSNumber)?.uint32Value ?? 1
        let orientation = CGImagePropertyOrientation(rawValue: rawOrientation) ?? .up
        DispatchQueue.global(qos: .userInitiated).async {
            do {
                let request = VNRecognizeTextRequest()
                request.recognitionLevel = .accurate
                request.usesLanguageCorrection = false
                let supported = try request.supportedRecognitionLanguages()
                guard let preferred = Self.languages(for: language).first(where: supported.contains)
                    ?? supported.first(where: { $0.lowercased().hasPrefix(language.lowercased().split(separator: "-").first.map(String.init) ?? "en") }) else {
                    call.reject("Apple Vision does not support this language on this device.")
                    return
                }
                request.recognitionLanguages = [preferred]
                try VNImageRequestHandler(cgImage: image, orientation: orientation).perform([request])
                let observations = request.results ?? []
                let boxes: [[String: Any]] = observations.compactMap { observation in
                    guard let text = observation.topCandidates(1).first?.string else { return nil }
                    let box = observation.boundingBox
                    return ["text": text, "x": box.minX, "y": 1 - box.maxY, "width": box.width, "height": box.height]
                }
                let text = boxes.compactMap { $0["text"] as? String }.joined(separator: "\n")
                call.resolve(["text": text, "boxes": boxes])
            } catch {
                call.reject("Apple Vision could not recognize this page.", nil, error)
            }
        }
    }

    private static func languages(for tag: String) -> [String] {
        let language = tag.lowercased().split(separator: "-").first.map(String.init) ?? "en"
        let candidates: [String: String] = ["ar": "ar-SA", "zh": "zh-Hans", "hi": "hi-IN", "ja": "ja-JP", "ko": "ko-KR", "th": "th-TH", "en": "en-US", "fr": "fr-FR", "de": "de-DE", "es": "es-ES", "pt": "pt-BR", "ru": "ru-RU"]
        return [candidates[language] ?? language]
    }
}

final class KanaPanelBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginType(LocalOcrPlugin.self)
    }
}

public struct CapacitorView: UIViewControllerRepresentable {
    public func makeUIViewController(context: Context) -> CAPBridgeViewController {
        KanaPanelBridgeViewController()
    }

    public func updateUIViewController(_ vc: CAPBridgeViewController, context: Context) {}
}
