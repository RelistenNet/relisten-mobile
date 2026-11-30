# Add gapless AAC playback on iOS

Play AAC-LC in standard M4A files through the same iOS engine as MP3. Stream supported tracks, keep completed streams offline when caching is enabled, and support explicit downloads.

## Delivery order

| Step | Commit | Check before moving on |
| --- | --- | --- |
| 1 | Fix successor warmup | A producer buffers distinct PCM and retains short-track EOF. |
| 2 | Unify offline publication | A late completion cannot overwrite or resurrect a removed MP3 download. |
| 3 | Store the offline audio codec | Existing download records still resolve to MP3 files after upgrade. |
| 4 | Add native AAC decode and seek | Write the split-join test first. Preserve transition timing unless the test shows drift. |
| 5 | Connect AAC playback and streaming cache | An M4A URL reaches the iOS decoder as AAC. Offline playback reads the saved codec. |
| 6 | Add explicit AAC downloads | Validate the downloaded file before marking it playable offline. |

## Out of scope

- Catalog and API changes, audio ingestion, and server deployment.
- Provider-specific authentication, URL renewal, and playlist substitution.
- Android streaming and streaming-cache changes.
- AAC selection on web, Cast, and Sonos.
- DRM, fragmented MP4, and codecs other than AAC-LC.

## Open decisions

- Front-index M4A is the initial input. Revisit the decoder choice if representative files require a different layout.

## Native playback

The probe decoded two stereo 44.1 kHz AAC-LC tracks with front indexes. Both matched the platform decoder sample for sample at the opening, near the end, and after fresh-parser seeks. One had 2,048 priming frames and 466 trailing frames. The other had 2,048 and 422. Consume the file's packet table for each track. [Apple AAC timing](https://developer.apple.com/documentation/quicktime-file-format/example_representing_encoder_delay_explicitly)

Read a bounded header through the audio-data offset. Both fixtures needed more than the 256 KiB MP3 prefix. Feed the header to a fresh `AudioFileStream`, supply the magic cookie to `AudioConverter`, and add `DataOffset` to its packet seek offset. Decode the preroll and trim to the requested playable frame.

Pass the codec through the bridge for both network and local sources. Keep the MP3 parser and seek path. Feed trimmed AAC into the existing normalizer, scheduler, and output graph.

Write a synthetic split-join render test before changing the coordinator's timing. Confirm the expected PCM and check for inserted silence, missing samples, and repeated samples. Change transition timing only if the test shows drift.

## Playback and offline storage

Use the existing media URL. A `.m4a` path selects the M4A container check on iOS and Android and AAC-LC decoding on iOS, including URLs with query strings. The iOS player also accepts an explicit codec. Keep source UUIDs and queue occurrence IDs stable.

Offline validation uses bounded reads in JavaScript. For MP3, scan the prefix for a frame header. For M4A, check the outer container box sizes and require file type, movie metadata, and media data. On iOS, the movie index must precede the media data and fit the decoder's header limit. Playback checks the codec and timing metadata.

Media3 gapless AAC playback on Android depends on valid trim metadata in an MP4 edit list or `iTunSMPB`. Gapless joins remain unverified on an Android device. [Media3 edit lists](https://github.com/androidx/media/blob/1.11.1/libraries/extractor/src/main/java/androidx/media3/extractor/mp4/BoxParser.java) · [Media3 gapless metadata](https://github.com/androidx/media/blob/1.11.1/libraries/extractor/src/main/java/androidx/media3/extractor/GaplessInfoHolder.java)

Store the codec on `SourceTrackOfflineInfo` and bump Realm from 29 to 30. Existing records without a codec keep using their MP3 files.

Give both codecs one offline publisher. Native reports a completed cache candidate. The explicit download path reports a validated temporary file. The publisher stages the candidate before installing it and marking the Realm record successful.

Remove invalidates started publication for that UUID. Cancel and late completion can clean up their staging files. An explicit download can keep an already published, matching cached copy. Use `<uuid>.mp3` and `<uuid>.m4a` for the two codecs.

## Verification

Run focused checks after each commit. Run the full test suite, TypeScript, lint, and the iOS React Compiler bundle export at the end. Use one simulator for the render and bridge checks.

Before release, play a real segue on a physical device, verify a cold seek and offline playback, and exercise call interruption and recovery. Ship with the matching native binary and JavaScript runtime.
