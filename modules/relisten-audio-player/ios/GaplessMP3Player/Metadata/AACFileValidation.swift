import AudioToolbox
import Foundation

/// Verifies the complete local asset with the same layout and timing rules as streaming.
enum AACFileValidation {
    static func validate(_ url: URL) throws {
        guard url.isFileURL else {
            throw GaplessMP3PlayerError.unsupportedSourceScheme(url.scheme ?? "")
        }
        let data = try Data(contentsOf: url, options: .mappedIfSafe)
        let headerLength = try AACHeader.prefixLength(in: data)
        guard headerLength < data.count else {
            throw GaplessMP3PlayerError.insufficientData("Missing AAC payload")
        }
        let header = Data(data.prefix(headerLength))
        let decoder = try AudioFrameDecoder(codec: .aac)
        try decoder.feed(header, isDiscontinuous: false)
        let metadata = try decoder.aacMetadata(header: header, fingerprint: .init())
        let rawFrames = metadata.playableFrames + Int64(metadata.primingFrames + metadata.remainderFrames)
        let lastPacket = rawFrames / Int64(metadata.framesPerPacket) - 1
        let lastOffset = try decoder.aacByteOffset(for: lastPacket)
        guard lastOffset < data.count else {
            throw GaplessMP3PlayerError.insufficientData("Missing final AAC packet")
        }

        var file: AudioFileID?
        guard AudioFileOpenURL(url as CFURL, .readPermission, kAudioFileMPEG4Type, &file) == noErr,
              let file else {
            throw GaplessMP3PlayerError.unsupportedFormat("Could not open AAC file")
        }
        defer { AudioFileClose(file) }

        var maximumPacketSize: UInt32 = 0
        var size = UInt32(MemoryLayout.size(ofValue: maximumPacketSize))
        guard AudioFileGetProperty(file, kAudioFilePropertyPacketSizeUpperBound, &size, &maximumPacketSize) == noErr,
              maximumPacketSize > 0, maximumPacketSize <= data.count else {
            throw GaplessMP3PlayerError.insufficientData("Invalid AAC packet size")
        }
        var buffer = Data(count: Int(maximumPacketSize))
        var packetDescription = AudioStreamPacketDescription()
        var byteCount = maximumPacketSize
        var packetCount: UInt32 = 1
        let status = buffer.withUnsafeMutableBytes {
            AudioFileReadPacketData(
                file, false, &byteCount, &packetDescription, lastPacket, &packetCount, $0.baseAddress!
            )
        }
        guard status == noErr, packetCount == 1, byteCount > 0,
              byteCount == packetDescription.mDataByteSize,
              Int64(byteCount) <= Int64(data.count) - lastOffset else {
            throw GaplessMP3PlayerError.insufficientData("Incomplete final AAC packet")
        }
    }
}
