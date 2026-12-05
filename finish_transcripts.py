import os
import av

# Monkey-patch av.open to ignore the legacy metadata_errors argument used by faster-whisper
_orig_av_open = av.open
def _patched_av_open(*args, **kwargs):
    kwargs.pop("metadata_errors", None)
    return _orig_av_open(*args, **kwargs)
av.open = _patched_av_open

from faster_whisper import WhisperModel

os.environ["HF_HUB_DISABLE_SYMLINKS_WARNING"] = "1"

FILES_TO_PROCESS = [
    {
        "audio": "temp_fb_audio.m4a",
        "output": "transcript_video_1_1612390603153747.txt",
        "url": "https://facebook.com"
    },
    {
        "audio": "temp_fb_audio_2.m4a",
        "output": "transcript_video_2_1274175121464493.txt",
        "url": "https://facebook.com"
    }
]

def secure_gitignore():
    ignore_entries = ["cookies.txt", "*.m4a"]
    existing = ""
    if os.path.exists(".gitignore"):
        with open(".gitignore", "r", encoding="utf-8") as f:
            existing = f.read()
    with open(".gitignore", "a", encoding="utf-8") as f:
        for entry in ignore_entries:
            if entry not in existing:
                f.write(f"\n{entry}")

def process_all():
    print("Loading Whisper model...")
    model = WhisperModel("base", device="cpu", compute_type="int8")

    for item in FILES_TO_PROCESS:
        audio_path = item["audio"]
        txt_path = item["output"]

        if not os.path.exists(audio_path):
            print(f"Skipping {audio_path} (file not found).")
            continue

        print(f"\nTranscribing {audio_path}...")
        segments, _ = model.transcribe(audio_path, beam_size=5)

        lines = []
        for segment in segments:
            text = segment.text.strip()
            print(f"  [{segment.start:.1f}s -> {segment.end:.1f}s] {text}")
            lines.append(text)

        with open(txt_path, "w", encoding="utf-8") as f:
            f.write(f"SOURCE: {item['url']}\n")
            f.write("=" * 50 + "\n\n")
            f.write(" ".join(lines) + "\n")

        print(f"Saved transcript: {os.path.abspath(txt_path)}")
        os.remove(audio_path)
        print(f"Removed temporary file: {audio_path}")

if __name__ == "__main__":
    secure_gitignore()
    process_all()
    print("\nAll done! Check your folder for the two .txt transcript files.")
