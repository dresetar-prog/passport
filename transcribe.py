import os
import sys
import re
import av

# Compatibility patch for newer PyAV (av >= 14) with faster-whisper
_orig_av_open = av.open
def _patched_av_open(*args, **kwargs):
    kwargs.pop("metadata_errors", None)
    return _orig_av_open(*args, **kwargs)
av.open = _patched_av_open

import yt_dlp
from faster_whisper import WhisperModel

os.environ["HF_HUB_DISABLE_SYMLINKS_WARNING"] = "1"

def get_video_id(url):
    match = re.search(r'(?:reel|videos|v)[=/](\d+)', url)
    return match.group(1) if match else "video"

def transcribe_url(url):
    vid_id = get_video_id(url)
    audio_file = f"temp_{vid_id}.m4a"
    output_txt = f"transcript_{vid_id}.txt"

    if os.path.exists(audio_file):
        os.remove(audio_file)

    ydl_opts = {
        'format': 'bestaudio/best',
        'outtmpl': audio_file,
        'quiet': True,
        'no_warnings': True,
    }
    if os.path.exists("cookies.txt"):
        ydl_opts['cookiefile'] = 'cookies.txt'

    print(f"Downloading audio from: {url}")
    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            ydl.download([url])
    except Exception as e:
        print(f"\nDownload failed: {e}")
        return

    print("Loading Whisper model...")
    model = WhisperModel("base", device="cpu", compute_type="int8")

    print("Transcribing...")
    segments, _ = model.transcribe(audio_file, beam_size=5)

    lines = []
    for segment in segments:
        text = segment.text.strip()
        print(f"  [{segment.start:.1f}s -> {segment.end:.1f}s] {text}")
        lines.append(text)

    with open(output_txt, "w", encoding="utf-8") as f:
        f.write(f"SOURCE: {url}\n")
        f.write("=" * 50 + "\n\n")
        f.write(" ".join(lines) + "\n")

    if os.path.exists(audio_file):
        os.remove(audio_file)

    print(f"\nSuccess! Saved transcript to: {output_txt}")

if __name__ == "__main__":
    if len(sys.argv) < 2:
        print('Usage: python transcribe.py "https://facebook.com"')
    else:
        transcribe_url(sys.argv[1])
