import os
import yt_dlp
from faster_whisper import WhisperModel

VIDEO_URL = "https://www.facebook.com/reel/1274175121464493"
AUDIO_FILE = "temp_fb_audio_2.m4a"
OUTPUT_TXT = "facebook_video_transcript_1274175121464493.txt"

os.environ["HF_HUB_DISABLE_SYMLINKS_WARNING"] = "1"

def download_audio(url, output_path):
    if os.path.exists(output_path):
        os.remove(output_path)
    
    ydl_opts = {
        'format': 'bestaudio/best',
        'outtmpl': output_path,
        'quiet': True,
        'no_warnings': True,
    }
    if os.path.exists("cookies.txt"):
        ydl_opts['cookiefile'] = 'cookies.txt'

    print(f"Downloading audio from: {url}")
    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            ydl.download([url])
        return True
    except Exception as e:
        print(f"\nDownload failed: {e}")
        return False

def transcribe_audio(audio_path, txt_path):
    print("Loading cached Whisper model...")
    model = WhisperModel("base", device="cpu", compute_type="int8")
    
    print("Transcribing audio...")
    segments, info = model.transcribe(audio_path, beam_size=5)
    
    full_text = [segment.text.strip() for segment in segments]
    transcript = " ".join(full_text)
    
    with open(txt_path, "w", encoding="utf-8") as f:
        f.write(f"VIDEO TRANSCRIPT ({VIDEO_URL})\n")
        f.write("=" * 40 + "\n\n")
        f.write(transcript + "\n")
        
    print(f"\nSuccess! Transcript saved to: {os.path.abspath(txt_path)}")

if __name__ == "__main__":
    if download_audio(VIDEO_URL, AUDIO_FILE):
        transcribe_audio(AUDIO_FILE, OUTPUT_TXT)
        if os.path.exists(AUDIO_FILE):
            os.remove(AUDIO_FILE)
