import Foundation

public struct AACTrackMetadata: Sendable {
    public let sampleRate: Int
    public let channelCount: Int
    public let playableFrames: Int64
    public let primingFrames: Int
    public let remainderFrames: Int

    let framesPerPacket: Int
    let header: Data
    let fingerprint: CacheFingerprint
}

public enum PlaybackTrackMetadata: Sendable {
    case mp3(MP3TrackMetadata)
    case aac(AACTrackMetadata)

    public var sampleRate: Int {
        switch self {
        case .mp3(let track): track.sampleRate
        case .aac(let track): track.sampleRate
        }
    }

    public var channelCount: Int {
        switch self {
        case .mp3(let track): track.channelCount
        case .aac(let track): track.channelCount
        }
    }

    var fingerprint: CacheFingerprint {
        switch self {
        case .mp3(let track): track.fingerprint
        case .aac(let track): track.fingerprint
        }
    }
}

/// Finds the first audio bytes without fetching the payload or trusting unbounded box sizes.
enum AACHeader {
    private static let maximumPrefixLength = 8 * 1024 * 1024

    static func prefixLength(in data: Data) throws -> Int {
        let reader = ByteReader(data: data)
        var offset = 0
        var hasMovie = false

        while offset + 8 <= maximumPrefixLength {
            guard let boxSize = reader.readUInt32BE(at: offset),
                  let boxType = reader.readUInt32BE(at: offset + 4) else {
                return offset + 8
            }
            let headerSize = boxSize == 1 ? 16 : 8
            guard offset + headerSize <= maximumPrefixLength else { break }
            guard offset + headerSize <= data.count else { return offset + headerSize }
            if boxType == 0x6D64_6174 { // mdat
                guard hasMovie else {
                    throw GaplessMP3PlayerError.unsupportedFormat("AAC index must precede audio data")
                }
                return offset + headerSize
            }
            let size: UInt64
            if boxSize == 1 {
                size = UInt64(reader.readUInt32BE(at: offset + 8)!) << 32
                    | UInt64(reader.readUInt32BE(at: offset + 12)!)
            } else {
                size = UInt64(boxSize)
            }
            guard size >= UInt64(headerSize),
                  size <= UInt64(maximumPrefixLength - offset) else { break }
            hasMovie = hasMovie || boxType == 0x6D6F_6F76 // moov
            offset += Int(size)
        }
        throw GaplessMP3PlayerError.unsupportedFormat("Invalid or oversized AAC header")
    }
}
