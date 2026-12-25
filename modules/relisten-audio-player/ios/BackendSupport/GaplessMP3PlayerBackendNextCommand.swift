import Foundation

enum NextCommandAction: Equatable {
    case noOp
    case stopCurrentTrack(invalidatedGeneration: UInt64)
    case playQueuedNext
}

struct NextCommandState {
    let hasCurrentTrack: Bool
    let desiredNextIdentifier: String?
    private(set) var activeGeneration: UInt64

    mutating func resolve() -> NextCommandAction {
        guard hasCurrentTrack else { return .noOp }
        // The prepared track can still be buffered after a queue removal.
        guard desiredNextIdentifier != nil else {
            activeGeneration += 1
            return .stopCurrentTrack(invalidatedGeneration: activeGeneration)
        }
        return .playQueuedNext
    }
}
