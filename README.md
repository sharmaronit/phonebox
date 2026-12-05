<h1 align="center">PhoneDock</h1>

<p align="center">
  Turn an old Android phone into a glanceable dashboard for your desk: music, PC stats, your Claude and Codex limits,
  GitHub, and a bedside clock, on liquid-glass cards.
</p>

<p align="center"><img src="docs/phonedock/home.png" width="780" alt="PhoneDock's Home screen: Now Playing, weather, PC stats, Claude and Codex limits, GitHub"></p>

PhoneDock is a new interface for [PhoneBox](https://github.com/ersinkoc/phonebox) by Ersin Koç. It uses PhoneBox's
desktop agent for all of its data, so you install that on your computer and PhoneDock on the phone.
The original PhoneBox README is in [README-PhoneBox.md](README-PhoneBox.md).

## What it shows

| Page | What's on it |
|---|---|
| **Home** | Now Playing (tap the bar to seek), weather, CPU / GPU / memory / network, Claude's 5-hour and weekly limits with running sessions, Codex's limits, and GitHub reviews, PRs and notifications |
| **Agents** | Every coding session (Claude Code, Codex, Cursor and others) with context use, and each provider's usage limits |
| **GitHub** | Your contribution graph with streaks, review requests and your open PRs |
| **System** | CPU, GPU and network history, disk and memory meters |
| **Processes** | Running programs by CPU or memory; tap one to end it |
| **Shortcuts** | The shortcuts set up in PhoneBox, as an app grid with real app icons |
| **Music** | A large player with synced lyrics, or the week's weather when a song has none |

When Claude Code or Codex asks for permission, you can allow or deny it from the phone, and pick an answer when
Claude asks a multiple-choice question (or type one). This needs PhoneBox's hooks: in the PhoneBox settings, install the
Claude Code and Codex hooks under **General**, and turn on answering Claude Code's questions on the phone.

Settings has 17 wallpapers, including minimal abstracts, or a photo from the phone.

The **clock** appears after a few idle minutes (or when you tap the time). It's black, so it keeps the screen dim, and
from 10 pm to 6 am it turns red at the lowest brightness so it works as a bedside clock.

<p align="center">
  <img src="docs/phonedock/music.png" width="390" alt="Music page with synced lyrics">
  <img src="docs/phonedock/github.png" width="390" alt="GitHub page with the contribution graph">
  <img src="docs/phonedock/agents.png" width="390" alt="Agents page with sessions and usage limits">
  <img src="docs/phonedock/clock.png" width="390" alt="Clock mode at night">
</p>

## What you need

- A computer running the **PhoneBox agent** (Windows 10/11, Linux or macOS). Install it as described in
  [PhoneBox's setup guide](README-PhoneBox.md#1-install-the-desktop-agent).
- An **Android 5.0 or later** phone. It's designed for landscape on a stand, and also works in portrait.

## Install

PhoneDock comes in two builds. Pick by how the phone will connect:

| | **PhoneDock** (`dockPublic`) | **PhoneDock for USB** (`dock`) |
|---|---|---|
| App ID | `dev.sharmaronit.phonedock` | `net.oxog.phonebox.deskpanel` (PhoneBox's own) |
| Connects over | Wi-Fi | USB or Wi-Fi |
| Next to PhoneBox | Installs beside the PhoneBox app | Replaces the PhoneBox app |
| Build | `bash tools/build-dock-public.sh` | `bash tools/install-dock.sh` |

The PhoneBox agent recognises the phone app over USB by PhoneBox's app ID, so only the USB build can use a cable.
That build replaces the PhoneBox app on the phone. Its version number is set above every PhoneBox release, so the
agent's automatic phone-app update leaves it alone.

**Wi-Fi build:**

1. Build it: `bash tools/build-dock-public.sh` writes `dist/PhoneDock-<version>.apk`. Copy it to the phone and install it.
2. In the PhoneBox settings on the computer (tray icon, or <http://127.0.0.1:8765>), turn on
   **General → Wi-Fi & Tailscale → Let the phone connect without the USB cable**, save, and restart the agent.
3. Choose **Pair a phone over Wi-Fi**, scan the QR code with the phone's camera, open the link in PhoneDock, and confirm
   the matching check code.

**USB build:** turn on USB debugging on the phone, connect it, and run `bash tools/install-dock.sh`. It builds,
installs and opens PhoneDock. The first time, it uninstalls the PhoneBox app, because the two are signed differently.

Building needs JDK 17 and the Android SDK; see [PhoneBox's development guide](docs/DEVELOPMENT.md).
Without a release keystore (see `android/app/build.gradle.kts`), APKs are signed with the debug key.

## Develop

`python tools/dock-dev-server.py` serves PhoneDock at <http://127.0.0.1:8791/dock/> with live data from the agent on
the same computer, so you can work on it in a desktop browser. The interface is plain HTML, CSS and JavaScript in
[android/app/src/main/assets/www/dock](android/app/src/main/assets/www/dock).

## Privacy

Everything comes from your own computer, except:

- **Weather:** the phone asks [Open-Meteo](https://open-meteo.com) for the forecast at the location set in PhoneBox.
- **Lyrics:** the phone sends the song's title and artist to [LRCLIB](https://lrclib.net). Turn it off in Settings › Lyrics.
- **Contribution graph:** the phone reads your public contributions page on github.com.

## Credits

- [PhoneBox](https://github.com/ersinkoc/phonebox) by Ersin Koç (MIT): the agent and the Android app PhoneDock is built into
- [Phosphor Icons](https://phosphoricons.com) (MIT) and [Simple Icons](https://simpleicons.org) (CC0) for the app logos
- [Geist](https://vercel.com/font) (SIL Open Font License)
- [LRCLIB](https://lrclib.net) for lyrics, [Open-Meteo](https://open-meteo.com) for weather

App names and logos belong to their owners. PhoneDock is not affiliated with Anthropic, OpenAI, GitHub, Spotify or the
PhoneBox project.

## License

MIT, like PhoneBox. See [LICENSE](LICENSE).
