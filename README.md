# Edition GPT

A local multitrack video editor for 64-bit Windows. Arrange gameplay and music, mark beats, review captions and render a finished cut. No account, hosted model, watermark or publishing service is required.

## Start here

1. Download **Edition-GPT-Windows-x64.zip** from [Releases](https://github.com/thatOPdude/edition-gpt/releases). The automatic source archives omit the launcher.
2. Check the prerequisites below. This preview uses software already on your PC. It does not install dependencies.
3. Extract the complete ZIP to a writable folder with plenty of free space. Keep the Source folder next to **Edition GPT.exe**. Double-click **Edition GPT.exe**. The launcher is unsigned. Verify the release checksum and only run files you trust.
4. Choose **New project**, keep Auto and Source for a first cut or set your duration, resolution and frame rate. Pick the destination tracks in Media on the right and import a clip and music. Use the tools on the left. Drag clips and their edges to move or trim. Ctrl + wheel zooms the timeline. Hold Alt while scrubbing to bypass snapping.
5. Choose **Sync → Lyrics** to review estimated words before adding lines, or **Beat markers** to play and tap B. Lyric generation needs the optional files below. Manual captions and beat taps work independently.
6. Save a named project or resume a draft from Projects. Wait for drafts and renders to finish before closing. Look in **Exports** next to the launcher.

## Prerequisites

- Windows 11 x64 with .NET Framework 4.8 and Google Chrome or Microsoft Edge installed in a standard location. The launcher uses a separate browser app window and a private application profile. An optional native host is selected if you supply a compatible Microsoft x64 WebView2Loader.dll beside the launcher and have WebView2 Runtime installed. The browser window uses standard system borders.
- [64-bit Python](https://www.python.org/downloads/windows/) 3.11 or newer with NumPy for signal analysis and motion tracking. Use a real python.exe on PATH, not a Store execution alias.
- A current full [FFmpeg](https://ffmpeg.org/download.html) build with ffmpeg.exe and ffprobe.exe on PATH, including libx264 and AAC. Codec, filter and capture availability depends on your installation and devices. Restart the launcher after changing PATH.
- To build from source on Windows, run Source/Build.ps1 with PowerShell and the .NET Framework x64 compiler installed. It builds the icon and GUI launcher in place. No command prompt launcher is needed.

## Optional local English lyrics

Create Tools/Speech next to the executable. Put the x64 CPU **whisper-cli.exe** and its matching whisper and ggml DLLs from [whisper.cpp](https://github.com/ggml-org/whisper.cpp/releases) directly in that folder, along with [ggml-base.en-q5_1.bin](https://huggingface.co/ggerganov/whisper.cpp/blob/main/ggml-base.en-q5_1.bin). Keep their license files. No automatic download. Generation uses two CPU threads and up to 60 seconds per section. Select a work area or advance with Next. Singing and busy mixes can produce incorrect text and times. Check by ear, correct or deselect lines, then add the selected lines. Finish or discard the review to switch modes.

## Data and limitations

The Python service listens only on loopback and exits with the app in normal use. The editor stores local media copies, previews, drafts and saves under Projects, window state and browser data under Data, and temporary work under Temp or Work. Back up the whole project folder including Media before upgrades. Never post these folders or logs publicly. Use trusted project files and media. Preview quality and timing can differ from final renders, especially with high frame rates, layered effects or unsupported codecs. Edited sections can require re-encoding. Test a short range before a long export.

## Rights

This is a public preview for end users. No open-source license has been selected. Publication does not grant a general license to redistribute or modify the source, artwork or builds. Third-party programs, runtimes and models are separately obtained and subject to their own licenses. None are bundled in the Windows package.
