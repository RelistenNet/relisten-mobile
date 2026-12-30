import ExpoModulesCore

@Record
struct RelistenAudioAdjustmentConfiguration {
    var specVersion: Int = AudioAdjustmentConfiguration.specVersion

    var enabled: Bool = false

    var bandGainsDb: [Double] = []

    var extraVolumeReductionDb: Double = 0

    func validatedConfiguration() throws -> AudioAdjustmentConfiguration {
        try AudioAdjustmentConfiguration.validated(
            specVersion: specVersion,
            enabled: enabled,
            bandGainsDb: bandGainsDb,
            extraVolumeReductionDb: extraVolumeReductionDb
        )
    }
}
