# sayed212 — football score reels

A local tool for vertical (9:16) football score reels. Upload a video, pick the teams (logo + name), type the scores, and choose when each score appears. Then export an MP4, and optionally send it straight to a WhatsApp group.

Everything runs on your own computer (Windows or Mac) in the browser at http://localhost:3005. Nothing is uploaded anywhere except the logo lookups and, if you use it, WhatsApp.

First, download this repo: green **Code** button → **Download ZIP**, then unzip it. Or `git clone` it.

## Windows

What you need:
1. **Node.js 20 or newer**: https://nodejs.org (the "LTS" installer).
2. **FFmpeg**: open PowerShell and run `winget install Gyan.FFmpeg`, then open a new window.
3. **Google Chrome**: only needed for WhatsApp sending.

Start it:
1. Double-click **`start.bat`**. The first start installs the packages (about a minute), then the page opens.
2. Keep the black window open while you use it. Closing it stops the app.

Exports use an **NVIDIA graphics card** if you have one (h264_nvenc, fast). Otherwise they use libx264, which is slower.

## Mac (MacBook, iMac…)

What you need:
1. **Homebrew**: follow the one-line install on https://brew.sh (it's a Terminal command).
2. In **Terminal**, run `brew install node ffmpeg`.
3. **Google Chrome**: only needed for WhatsApp sending. Install it in Applications.

Start it:
1. Double-click **`start.command`** in the unzipped folder. A Terminal window opens. The first start installs the packages (about a minute), then the page opens.
2. **First time only:** if macOS says it "cannot be opened because it is from an unidentified developer", **right-click `start.command` → Open → Open**. After that a double-click works.
3. Keep the Terminal window open while you use it. Closing it (or Ctrl+C) stops the app.

If double-clicking does nothing, open Terminal in the folder and run `chmod +x start.command && ./start.command`.

Exports use the Mac's built-in hardware encoder (VideoToolbox). 4K at 60 fps is heavy: an Apple Silicon Mac (M1 or newer) handles it well, an older Intel MacBook is slower. You can also pick 1080×1920 in the export menu.

## How to use it

1. **Upload video** (left side), or drop it on the preview.
2. **Matches**: type a team in its box (full name, a code like PSG / MAR / RMA, or a nickname like Barça, Man Utd, Maroc) and pick it. The name goes under the logo. National teams use their flag. Click the ⬆ box to upload your own logo.
3. **Scores**: type them in the score boxes. Every score starts empty and appears at its "show at" second. Drag its diamond on the timeline, type the seconds, or press ⌖ to use the playhead.
4. **Look**: drag a match on the video to move it. The sliders set sizes, font, colors, outline and the score intro animation. **💾 Save** keeps the look as a template.
5. **Export MP4**: 4K 2160×3840, 60 fps (or source size / 1080×1920). Files go to `output/` and are numbered 1021.mp4, 1022.mp4, … **🎬 My videos** shows everything you exported.

Buttons in Matches:
- **⏱ Default timing**: match 1's home score at 6.7% of the video and its away score at 15.3%. Each next match shows both scores together, spread from 38% to 88% of the video. This timing is applied automatically when you upload a video.
- **⟲ Default positions**: puts every match back at its default spot.
- **＋ Add match**: adds a match row.

## WhatsApp (optional)

1. Click **Connect WhatsApp** and scan the QR code once: WhatsApp → Settings → Linked devices → Link a device.
2. In WhatsApp, create a group named **`SAYED212 videos`** (it can be just you).
3. **📤 Export & send** exports the video and sends the MP4 to that group as a document. Videos in 🎬 My videos have a 📤 WhatsApp button too.

The login is kept in `data/wa-session`. **Log out** in the sidebar unlinks it.

## Customising

- `public/leagues.js`: add teams the search doesn't find (`TEAMS`) and nicknames (`ALIASES`).
- Export settings: by default 4K / 60 fps / 48 Mbps on any computer. If a Reels Studio `config.json` sits in the parent folder, its `"export"` block is used instead.

## Where the logos come from

- About 1,000 teams come from ESPN's public team lists: big European leagues and their second divisions, the European and continental cups, Saudi, the Americas and national teams. These are searched instantly.
- Anything else, including Botola clubs, comes from TheSportsDB's free API. That's slow the first time, then cached.

Everything is cached in `data/` (not part of the repo). On a Mac the 📁 button in My videos opens Finder.
