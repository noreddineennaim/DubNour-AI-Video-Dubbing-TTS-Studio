# DubNour – AI Video Dubbing & TTS Studio

[![TypeScript](https://img.shields.io/badge/TypeScript-5.4-blue.svg)](https://www.typescriptlang.org/)
[![Electron](https://img.shields.io/badge/Electron-30.0-47848F.svg)](https://www.electronjs.org/)
[![React](https://img.shields.io/badge/React-18.2-61DAFB.svg)](https://reactjs.org/)
[![Vite](https://img.shields.io/badge/Vite-5.2-646CFF.svg)](https://vitejs.dev/)
[![FFmpeg](https://img.shields.io/badge/FFmpeg-5.2-007800.svg)](https://ffmpeg.org/)
[![Google Gemini](https://img.shields.io/badge/Google%20Gemini-TTS-4285F4.svg)](https://ai.google.dev/)
[![ElevenLabs](https://img.shields.io/badge/ElevenLabs-TTS-000000.svg)](https://elevenlabs.io/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

> **AI-powered video dubbing studio for anime recaps, movie recaps, manhwa recaps, storytelling, and YouTube narration using Google Gemini TTS, ElevenLabs, and FFmpeg.**

---

![DubNour AI Video Dubbing & TTS Studio Banner](docs/images/dubnour-hero-banner.png)

---

## 🌟 Overview

**DubNour** is a desktop application designed for content creators, video editors, and voiceover artists who produce recap videos, audiobooks, and documentary narrations.

By combining precision **FFmpeg video splitting**, structured **JSON timing scripts**, and AI **Text-to-Speech (TTS)** providers (**Google Gemini** & **ElevenLabs**), DubNour automates the video dubbing process into a streamlined pipeline.

---

## ✨ Features

- 🎙️ **Dual AI TTS Engines**: Switch seamlessly between **Google Gemini TTS** and **ElevenLabs TTS**.
- 🎬 **FFmpeg Video Processing**: Segment long videos into timing-aligned clips with **Accurate** (frame-precise re-encoding) or **Fast** (stream copy keyframe) splitting.
- 📜 **JSON Script Synchronization**: Import timed narration scripts with custom prompts and emotional tones.
- ⚡ **Sequential Audio Generation**: Generate speech audio segment by segment with real-time status and waveform visualization.
- 🔄 **Resilience & Fault Tolerance**: Pause, Resume/Continue interrupted generations, cancel tasks, or retry specific failed segments.
- 📽️ **Automated Video Muxing**: Automatically combine generated voiceovers with split video segments into a polished final **MP4** export.
- 🔐 **Secure Key Storage**: Protect API keys using OS native Keychain via `keytar` alongside `.env` fallback support.

---

## 🔄 How It Works

The complete DubNour workflow follows a 6-step automated pipeline:

```mermaid
flowchart LR
    A[MP4 Video] --> B[JSON Timings + Script]
    B --> C[FFmpeg Split]
    C --> D[TTS Engine]
    D --> E[Generate Audio]
    E --> F[Merge Audio + Video]
    F --> G[Final Dubbed MP4]
    
    D --> H[Google Gemini TTS]
    D --> I[ElevenLabs TTS]
```

1. **Import MP4 Video**: Load your raw video file into DubNour.
2. **Import JSON Script**: Load timestamps and text narration script.
3. **Split Video**: FFmpeg cuts the video into synchronized clips based on JSON timings.
4. **Choose TTS Engine**: Select Google Gemini or ElevenLabs and configure voice/model settings.
5. **Generate Audio**: Synthesize high-fidelity voiceover files for each segment sequentially.
6. **Export Final Video**: Mux generated audio and video clips into a single dubbed **MP4** video.

---

## 📜 JSON Script Format

DubNour connects narration text to video timing using a simple JSON format.

### Example JSON Script

```json
{
  "segments": [
    {
      "index": 1,
      "start": 0,
      "end": 30,
      "text": "في عالم الأنمي ده، البطل بيصحى يلاقي نفسه قدام مصير عمره ما كان متوقعه...",
      "extraPrompt": "Emotion: excitement and curiosity, medium-fast pace"
    },
    {
      "index": 2,
      "start": 30,
      "end": 60,
      "text": "بس الصدمة الحقيقية لما يكتشف إن القوة اللي جواه مش نعمة، دي لعنة...",
      "extraPrompt": "Emotion: tension and seriousness, slightly slower pace"
    },
    {
      "index": 3,
      "start": 60,
      "end": 85,
      "text": "ومن هنا تبدأ الرحلة، معارك، خيانة، وقرارات صعبة...",
      "extraPrompt": "Emotion: dramatic and epic, strong confident tone"
    }
  ]
}
```

### Schema Breakdown

| Field | Type | Description |
| :--- | :--- | :--- |
| `segments` | `Array` | List of all narration segments for the video. |
| `index` | `Number` | Sequential segment identifier (1-indexed). |
| `start` | `Number` | Segment start timestamp in seconds. |
| `end` | `Number` | Segment end timestamp in seconds. |
| `text` | `String` | Narration text sent to the selected TTS engine. |
| `extraPrompt` | `String` *(Optional)* | Tone, emotion, or speed guidelines for AI speech synthesis. |

---

## 🎙️ TTS Engines

DubNour supports two industry-leading Text-to-Speech platforms:

### 1. Google Gemini TTS
- **API Configuration**: Securely stored in native OS keychain or `.env` (`GEMINI_API_KEY`).
- **Models**: `gemini-2.5-flash-tts`, `gemini-2.5-pro-preview-tts`.
- **Voices**: Supports built-in Google neural voices (`Puck`, `Charon`, `Kore`, `Fenrir`, `Aoede`, etc.).
- **Features**: Direct audio prompt synthesis with natural emotional prosody and contextual prompt awareness.

### 2. ElevenLabs TTS
- **API Configuration**: Managed securely via keychain or `.env` (`ELEVENLABS_API_KEY`).
- **Models**: `eleven_multilingual_v2`, `eleven_turbo_v2_5`.
- **Voices**: Dynamic voice fetching (preset voices and custom voice clones).
- **Control**: Speech speed customization (`0.5x` - `2.0x`), stability, and clarity parameters.

---

## 🎬 FFmpeg Integration

DubNour uses FFmpeg for video manipulation:

- **Video Splitting**: Cut original MP4 into timing-matched segments based on JSON `start` and `end` times.
  - **Accurate Mode**: Frame-accurate cuts using re-encoding.
  - **Fast Mode**: Keyframe-aligned splitting using stream copying (`-c copy`).
- **Audio/Video Muxing**: Combines generated audio tracks back with video segments into a unified final MP4 video.
- **Bundled Binaries**: Uses `ffmpeg-static` and `ffprobe-static` out of the box.

Verify system FFmpeg installation:
```bash
ffmpeg -version
```

---

## 🚀 Getting Started

### Prerequisites

- **Node.js**: v18.0.0 or higher
- **npm**: v9.0.0 or higher
- **FFmpeg**: Bundled automatically via `ffmpeg-static`

### Installation

1. **Clone the repository**:
   ```bash
   git clone https://github.com/noreddineennaim/DubNour-AI-Video-Dubbing-TTS-Studio.git
   cd DubNour-AI-Video-Dubbing-TTS-Studio
   ```

2. **Install dependencies**:
   ```bash
   npm install
   ```

3. **Configure Environment Variables (Optional)**:
   Copy `.env.example` to `.env` and set your API keys:
   ```bash
   cp .env.example .env
   ```
   *(API keys can also be configured directly inside the application UI Settings)*.

---

## 🛠️ Usage Guide

1. **Step 1 – Select MP4 Video**: Click **Select Video** to load your raw video file.
2. **Step 2 – Import JSON Script**: Click **Import JSON** to load your segment timings and script.
3. **Step 3 – Choose Video Splitting Mode**: Select **Accurate** (precise) or **Fast** (quick) mode and click **Split**.
4. **Step 4 – Choose TTS Provider**: Open settings or provider toggle and pick **Google Gemini** or **ElevenLabs**.
5. **Step 5 – Select Voice & Model**: Configure voice, speech rate, and model preferences.
6. **Step 6 – Generate Audio Segments**: Click **Generate Audios (All)** to initiate sequential generation.
7. **Step 7 – Monitor & Resume**: Track progress in real time. Use **Resume / Continue** if paused or interrupted.
8. **Step 8 – Merge Video & Audio**: Click **Generate Final Video** to combine audio tracks with video segments.
9. **Step 9 – Export Final MP4**: Download and preview your dubbed video export.

---

## 🎯 Main Use Cases

DubNour is designed for:

```
Anime Episode  -->  Recap Script  -->  JSON Timings  -->  DubNour Studio  -->  AI Voiceover  -->  Final Dubbed MP4
```

- **Anime Recap Videos**: Fast dubbing for weekly episode summaries.
- **Movie & Series Recaps**: Professional narration for film reviews and highlights.
- **Manhwa & Manga Recaps**: Voiceover creation for digital comics.
- **YouTube Narration & Documentaries**: Automated multi-language content creation.
- **Storytelling & Audiobooks**: High-fidelity narration with emotional depth.

---

## 📁 Project Structure

```
DubNour-AI-Video-Dubbing-TTS-Studio/
├── docs/
│   ├── images/
│   │   └── dubnour-hero-banner.png       # Hero README banner
│   └── screenshots/
│       ├── main-interface.png            # Main workflow dashboard
│       ├── tts-engine.png                # TTS provider configuration
│       ├── audio-generation.png          # Audio generation table
│       └── final-export.png              # Final video export screen
├── electron/
│   ├── main.ts                           # Electron main process & IPC handlers
│   ├── preload.ts                        # Context bridge & secure API bindings
│   ├── tsconfig.json                     # TypeScript configuration for main process
│   └── types.d.ts                        # Process type definitions
├── src/
│   └── renderer/
│       ├── components/
│       │   ├── Header.tsx                # Application header component
│       │   └── Sidebar.tsx               # Navigation sidebar component
│       ├── pages/
│       │   ├── MainPage.tsx              # Main studio workflow page
│       │   └── SettingsPage.tsx          # Provider & API configuration page
│       ├── types/
│       │   └── global.d.ts               # Renderer IPC type declarations
│       ├── App.tsx                       # Root React router/view component
│       ├── main.tsx                      # Vite React entry point
│       └── styles.css                    # Theme stylesheet & design system
├── .env.example                          # Environment variable template
├── .gitignore                            # Git exclusion rules
├── index.html                            # HTML entry point
├── package.json                          # Dependencies & npm scripts
├── test.json                             # Sample JSON script file
├── tsconfig.json                         # TypeScript configuration for renderer
└── vite.config.ts                        # Vite bundler configuration
```

---

## 📜 NPM Scripts

| Script | Command | Description |
| :--- | :--- | :--- |
| `npm run dev` | `concurrently ...` | Runs Vite dev server and launches Electron in development mode. |
| `npm run dev:renderer` | `vite --port 5173` | Starts the Vite renderer dev server on port 5173. |
| `npm run dev:electron` | `concurrently ...` | Compiles Electron main process and watches for changes. |
| `npm run build` | `vite build && tsc -p electron/tsconfig.json` | Builds production renderer bundle and compiles Electron main process. |

---

## 🖼️ Application Screenshots

<div align="center">

### Main Workflow Dashboard
![Main Interface](docs/screenshots/main-interface.png)

### TTS Engine Configuration
![TTS Engine Settings](docs/screenshots/tts-engine.png)

### Real-Time Audio Generation
![Audio Generation](docs/screenshots/audio-generation.png)

### Final Video Export
![Final Export](docs/screenshots/final-export.png)

</div>

---

## 🔒 Security

- **API Keys**: Never commit `.env` files or API credentials to version control.
- **Keychain Storage**: API keys are securely stored using OS native credentials (`keytar`).
- **Context Isolation**: Electron preload script uses `contextBridge` to expose only sanitized IPC endpoints to the renderer.

---

## ❓ Troubleshooting

| Issue | Cause | Solution |
| :--- | :--- | :--- |
| **FFmpeg execution error** | Missing or corrupted binary | Ensure `ffmpeg-static` is installed via `npm install`. |
| **Missing API Key** | Key not set in UI or `.env` | Add key in Settings tab or configure `GEMINI_API_KEY` / `ELEVENLABS_API_KEY` in `.env`. |
| **Invalid JSON Script** | Syntax error or missing fields | Verify JSON contains `segments` array with `index`, `start`, `end`, and `text`. |
| **TTS Generation Failure** | Rate limit or invalid model name | Check provider quota, internet connection, or try a different voice model. |
| **Audio/Video Out of Sync** | Keyframe alignment drift in Fast mode | Switch splitting mode from **Fast** to **Accurate** for frame-precise cuts. |

---

## 📄 License

This project is open-source. See the repository or contact the owner for specific license permissions.
