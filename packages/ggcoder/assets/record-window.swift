import AppKit
import AVFoundation
import Foundation
import ScreenCaptureKit

// Record only the chosen window and its application's sound. Never request the microphone.
@available(macOS 15, *)
final class Recorder: NSObject, SCRecordingOutputDelegate, SCStreamDelegate {
    var stream: SCStream?

    @MainActor func start() async throws {
        let args = CommandLine.arguments
        guard args.count == 4, let id = CGWindowID(args[1]), let pid = pid_t(args[2]) else { exit(1) }
        let content = try await SCShareableContent.excludingDesktopWindows(true, onScreenWindowsOnly: true)
        guard let window = content.windows.first(where: {
            $0.windowID == id && $0.owningApplication?.processID == pid
        }) else { exit(1) }
        let filter = SCContentFilter(desktopIndependentWindow: window)
        let config = SCStreamConfiguration()
        let size = window.frame.size
        let scale = min(CGFloat(filter.pointPixelScale), 1280 / max(size.width, size.height))
        config.width = max(2, Int(size.width * scale / 2) * 2)
        config.height = max(2, Int(size.height * scale / 2) * 2)
        config.minimumFrameInterval = CMTime(value: 1, timescale: 30)
        config.ignoreShadowsSingleWindow = true
        config.showsCursor = false
        config.capturesAudio = true
        config.captureMicrophone = false
        let recording = SCRecordingOutputConfiguration()
        recording.outputURL = URL(fileURLWithPath: args[3])
        recording.videoCodecType = .h264
        recording.outputFileType = .mp4
        let stream = SCStream(filter: filter, configuration: config, delegate: self)
        self.stream = stream
        try stream.addRecordingOutput(SCRecordingOutput(configuration: recording, delegate: self))
        try await stream.startCapture()
    }

    func recordingOutputDidStartRecording(_ output: SCRecordingOutput) {
        FileHandle.standardOutput.write(Data("ready\n".utf8))
        // EOF also stops the capture if the sidecar exits unexpectedly.
        DispatchQueue.global().async {
            _ = FileHandle.standardInput.readDataToEndOfFile()
            self.stream?.stopCapture { error in if error != nil { exit(1) } }
        }
    }

    func recordingOutputDidFinishRecording(_ output: SCRecordingOutput) { exit(0) }
    func recordingOutput(_ output: SCRecordingOutput, didFailWithError error: Error) { exit(1) }
    func stream(_ stream: SCStream, didStopWithError error: Error) { exit(1) }
}

if #available(macOS 15, *) {
    let app = NSApplication.shared
    app.setActivationPolicy(.prohibited)
    let recorder = Recorder()
    Task {
        do { try await recorder.start() } catch { exit(1) }
    }
    app.run()
} else {
    exit(1)
}
