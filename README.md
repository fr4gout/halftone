<div align="center">

<img src="docs/icon.png" width="112" alt="Halftone icon">

# Halftone

**A dot-matrix music player for Windows that follows whatever is playing.**

Spotify, YouTube Music or any browser tab: the cover, the lyrics and the controls keep up by themselves.

[![Release](https://img.shields.io/github/v/release/fr4gout/halftone?style=flat-square&color=f0ad6b&labelColor=0b0d0e)](https://github.com/fr4gout/halftone/releases/latest)
[![Downloads](https://img.shields.io/github/downloads/fr4gout/halftone/total?style=flat-square&color=f0ad6b&labelColor=0b0d0e)](https://github.com/fr4gout/halftone/releases)
![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-f0ad6b?style=flat-square&labelColor=0b0d0e)
![Rust](https://img.shields.io/badge/Rust-Tauri%202-f0ad6b?style=flat-square&labelColor=0b0d0e)

[**Download**](https://github.com/fr4gout/halftone/releases/latest) · [Features](#features) · [Set up Spotify](#set-up-spotify) · [Build it yourself](#build-it-yourself)

<img src="docs/home.png" alt="Halftone's home page: the song playing now, with a row of dotted album covers">

</div>

## Features

- **Follows your music.** Start a song in Spotify, YouTube Music or a browser tab and Halftone picks it up. No account needed.
- **Live lyrics.** Timed line by line. Letters fly in and land as each line comes up, and sung lines break into dots. Click a line to jump to it.
- **Covers made of dots.** Album art is redrawn as thousands of dots that react to the sound. When the song changes, the dots of the old cover fly off and build the new one. Choose classic, round, square, ring or ink dots.
- **Record, cassette or CD.** Show the cover as something that plays: it turns with the song and slows to a stop when you pause.
- **Live wallpaper.** Your own wallpaper in dots that move with the music, or the big cover, behind your desktop icons. With lyrics, and buttons you can click. Every screen shows its own, and it stays when you close Halftone.
- **Song Prints.** Every song draws its own picture from how it sounds, in the colours of its cover. Choose groove, poster, horizon, weave or world, and collect them on a wall.
- **Share cards.** Save a print or up to four lines of lyrics as a picture for an Instagram story or post, or as a silent video of up to 30 seconds with moving lyrics.
- **Monthly recap.** Your month as one record: a ring for each of your top songs, with your time listened and top five. Save it as a picture or a short silent video.
- **A Home that moves.** Turn through your recent albums, each with its record spinning. Your top songs, the queue with the time until each song starts, your playlists and your artists are below it.
- **Your listening.** Top songs, top artists and time listened, counted on your PC and kept there.
- **Desktop widget.** Minimize Halftone and the song, its current lyric line and its progress stay on your desktop. It can start with Windows too.
- **Discord status.** Friends see the song, the cover and the line being sung.
- **Spotify built in.** Search, play and queue songs, and open your playlists, recent albums and top songs. With Premium, music plays inside Halftone.
- **Suggestions.** Songs that fit what is playing, one click away. When a song ends, Spotify's own picks follow, or similar songs if Spotify has none.
- **Focus mode.** Only the cover and the lyrics, full screen.
- **Less motion.** One setting for a calmer picture that is also lighter on slower PCs.

| Cover and lyrics | Lyrics only |
| :---: | :---: |
| <img src="docs/lyrics.png" alt="Dotted cover on the left, lyrics on the right"> | <img src="docs/focus.png" alt="Large lyrics across the whole window"> |
| **Record, cassette or CD** | **First start** |
| <img src="docs/0.5.0/looks.webp" alt="A sunset cover in dots, first as a spinning record, then as a cassette, then as a shining CD"> | <img src="docs/0.5.0/first-start.png" alt="The question Where do you listen? next to the Halftone logo in dots"> |
| **Live wallpaper** | **Monthly recap** |
| <img src="docs/0.7.0/wallpaper.webp" alt="Two screens with their own wallpapers in dots, one of them with a lyric line and player buttons"> | <img src="docs/0.4.0/recap.png" alt="The monthly recap window: a record of coloured rings above the time listened and the top five songs"> |
| **Song Prints** | **Share cards** |
| <img src="docs/0.3.0/wall.png" alt="A wall of round dotted prints, one for each song"> | <img src="docs/0.3.0/share.png" alt="The share window with a lyrics card and a list of lines to pick from"> |
| **Settings** | **Desktop widget** |
| <img src="docs/settings.png" alt="The settings panel"> | <img src="docs/widget.png" alt="The desktop widget with cover, song and lyric line"> |

<sub>The songs and artwork in these pictures are made up.</sub>

## Install

1. Download the `x64-setup.exe` file from the [latest release](https://github.com/fr4gout/halftone/releases/latest).
2. Run it. It installs for your user only, so it does not ask for administrator rights.
3. Say where you listen, and play something.

After that Halftone keeps itself up to date: it looks for new releases here on GitHub and installs them when you close it. You can turn that off in **Settings**.

Windows may say **"Windows protected your PC"** because the installer is not code-signed. Choose **More info**, then **Run anyway**. Each release lists the installer's SHA-256 so you can check your download.

Halftone needs Microsoft's WebView2, which Windows 11 already has. The installer fetches it if it is missing.

## Set up Spotify

You only need this to search and play Spotify from inside Halftone. Following the Spotify app works without it.

Spotify limits how many people can use one shared sign-in, so everyone makes their own free Spotify app entry, once. It takes about two minutes and needs a Premium account. Choose **Connect Spotify** and Halftone walks you through it:

1. Open the [Spotify dashboard](https://developer.spotify.com/dashboard). Halftone copies the address you need next.
2. Create an app, add `http://127.0.0.1:8898/callback` under **Redirect URIs**, tick **Web API** and **Web Playback SDK**, and save.
3. Copy the app's **Client ID**. Halftone picks it up, and you choose **Connect**.

Spotify ends every sign-in after six months. Halftone then asks you to connect again, which takes one click.

## Set up Discord

Open **Settings** and choose **Connect** under Discord status, with the Discord desktop app running. If nothing shows on your profile, turn on activity sharing in Discord under **User Settings, Activity Privacy**.

## Keys

| Key | Does | Key | Does |
| --- | --- | --- | --- |
| `/` | Search | `v` | Change view |
| `Space` | Play or pause | `z` | Focus mode |
| `n` `p` | Next, previous | `f` | Full screen |
| `s` `r` | Shuffle, repeat | `[` `]` | Lyric timing |
| `←` `→` | Skip 5 seconds | `m` | Mute |
| `↑` `↓` | Volume | `,` | Settings |

## Privacy

Halftone has no server and no tracking. Your Spotify sign-in is kept in the Windows Credential Manager. While the Spotify setup is open, Halftone looks for a copied Client ID and ignores anything else you copy. Song Prints, listening counts and the monthly recap stay on your PC, and so does your wallpaper, and you can turn them off or delete them in Settings. Share cards are only saved to your Pictures folder; Halftone never posts anything. To find lyrics, covers and suggestions, it sends song and artist names to [LRCLIB](https://lrclib.net), Apple's iTunes Search, [MusicBrainz](https://musicbrainz.org) and [ListenBrainz](https://listenbrainz.org). To find updates, it asks GitHub for the latest release.

## Build it yourself

You need [Rust](https://rustup.rs) on Windows. The interface is plain HTML, CSS and JavaScript, so there is nothing to bundle.

```sh
git clone https://github.com/fr4gout/halftone
cd halftone
cargo run --release
```

To make the installer:

```sh
cargo install tauri-cli --version "^2"
cargo tauri build
```

Tests: `cargo test` and `node ui/core.test.mjs`.

| Folder | What is in it |
| --- | --- |
| `src/` | Rust: media sessions, sound analysis, volume, Discord, sign-in |
| `ui/` | The interface, and the WebGL stage in `stage.js` |

---

<sub>Halftone is not affiliated with Spotify, YouTube or Discord.</sub>
