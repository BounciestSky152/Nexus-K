<div align="center">

<img src="assets/icon.png" width="96" alt="Nexus K" />

# ANYONE ON A VERSION OLDER THAN 0.0.49.82 MUST GRAB THE LATEST VERSION OF NEXUS K TO UPDATE THEIR INSTALLATION



# Nexus K

**A console-style launcher for your Microsoft Store and Game Pass PC games on Linux, with more freedom and tweaks.**

[![CI](https://github.com/BounciestSky152/Nexus-K/actions/workflows/ci.yml/badge.svg)](https://github.com/BounciestSky152/Nexus-K/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

![Nexus K Home](docs/screenshots/home.jpg)

*Preview with sample account data and placeholder artwork.*

</div>

Nexus K is my personal fork of [Xodus Nexus](https://github.com/domsvoboda/nexus-launcher),
which is built on [Xodus](https://github.com/xodus-gaming/xodus). It keeps everything
Nexus does (sign in with your Microsoft account, browse the Store, install the games
you own or get through Game Pass, and play them with one shared Proton-based runtime)
and adds the changes below.

> [!NOTE]
> This is an unofficial fork. It is not made by, or supported by, the Xodus or
> Xodus Nexus developers, and it is not affiliated with Microsoft or Xbox.
> Please report problems [here](https://github.com/BounciestSky152/Nexus-K/issues),
> not upstream.
>
> Nexus K used to be called Xodus Nexus K. The installer file, the install folder and
> the `xodus-nexus-k` command keep the old name, so existing installs keep working.
> Version 0.0.49.81 and older stopped finding updates when this repository was renamed:
> install a newer release once from the [releases page](https://github.com/BounciestSky152/Nexus-K/releases),
> and updates work in the app again.

## What Nexus K adds

### An Install Queue that tells you everything

The game that's installing gets its own panel: box art, a big percentage, the step
it's on (Preparing, Reading the package, Downloading and extracting, Finalizing) and
live tiles for:

- **Downloaded** so far, out of the total size
- **Speed**, with the average and the peak
- **Time left**, and the clock time it should be done
- **Running for**, and when it started
- **Install drive**: free space now and after this install, with a warning when it won't fit
- **Connections**: parallel streams and your speed limit

A graph shows the speed over the last 3 minutes. Queued games say where they are in
line, finished ones say how long they took and their average speed, and Home shows the
running install at a glance. Pause, cancel, the install log and the install folder are
one click away. Set a speed limit in **Settings → Downloads**.

![Install Queue](docs/screenshots/install-queue.jpg)

### A new Home and new game pages

- **Home** opens on a big stage for the game you played last, with **Play**,
  **Game details** and your recent games as tiles. Under it, cards show what's
  installing, your library (updates, and games that still need setup) and Remote
  Play, then a row of recently installed games and what's new in Game Pass.
- **Game pages** match it: the game's artwork as a backdrop, the box art, **Play**
  and **Manage**, Xbox play time and last played, achievements, screenshots and details.
- Games without Store artwork get a cover in their own color with the title on it.

![A game page](docs/screenshots/game-card.jpg)

### Kilohertz overlay

While a game runs, press **Shift+Tab** to open an overlay on top of it. Change the key
in **Settings → Kilohertz overlay**, which also has an Open overlay now button.

- Play time, achievements, downloads, and buttons to resume, open Nexus K or quit the game.
- **Friends**: who's online, search for players and add them, and a pop-up when a
  friend comes online (**Settings → Kilohertz overlay → Pop-ups**).
- **Messages**: chat with friends, send photos, and select and delete messages, with
  dated timestamps.
- **Party**: Xbox voice parties. Start one, join or dismiss invites, mute, invite,
  kick, choose who can join, play sounds from a soundboard (with its own volume, and
  your own sounds), and pick the microphone and speaker or headset under **Audio
  devices**. A ring around each member's picture, yours included, moves when they talk.
- **Game**: invite friends to the game you're playing and accept their invites.

It works with a controller once open (B resumes). On KDE Plasma and other Wayland
desktops, use **Ask the system again** or **Open … shortcuts** in that card if the key
doesn't respond; in any window manager you can also bind a key to
`xodus-nexus-k --toggle-overlay`. The **Party** button in Nexus K itself shows your
party and can start one without opening the overlay.

### Remote Play

Stream games from your Xbox console right inside Nexus K, with a controller or the
on-screen touch controls. Press View and Menu together to get back to Nexus K. On the
console, turn on **Settings › Devices & connections › Remote features**, and choose
**Sleep** in **Settings › General › Power options** so Remote Play can turn it on.

### Handheld mode

**Settings → Appearance → Layout → Handheld** is built for controllers and touch
screens: page tabs along the top that LB and RB switch, a button guide along the
bottom, everything sized for a small screen, and an on-screen keyboard for text fields.
**Auto** uses it on a Steam Deck, ROG Ally, Legion Go or other handheld, and in Steam's
Gaming Mode. Mouse and keyboard still work.

### Game tweaks

- **FSR upscaling (any game)**, in a game's **Game settings**: runs the game in
  gamescope at a lower internal resolution (a preset or your own percentage) and
  upscales it to your display with AMD FSR 1 and adjustable sharpening. Works on every
  game, even ones without their own upscaler, and on any GPU. The Kilohertz overlay
  stays at your display's size. Needs gamescope.
- **Experimental UWP Mode.** Off by default. Turning it on in Settings asks you to
  confirm the risks first, then downloads [wine-pogue](https://github.com/geoffwoollams/wine-pogue),
  a patched Wine for older UWP and Windows 8 games, and checks it against the release's
  SHA-256. Each game then opts in from its settings (**Use Experimental UWP Mode**) and
  runs in its own prefix. Store games marked Unsupported (UWP) that your account owns
  can then be installed from the Store page: Nexus K downloads them from Microsoft and
  unpacks them with wine-pogue (encrypted packages can't be used). It is untested with
  Nexus K, and because wine-pogue answers Xbox Live and Store checks locally, online
  games could ban the account. wine-pogue needs `python3` and Vulkan.

### Store and library

- **A Store that feels like a store.** A spotlight banner, more categories to browse,
  its own search bar, and price and Game Pass tags on every game.
- **Game Pass tier sorting.** Sort My Library or Store results by the cheapest
  Game Pass plan that includes a game on PC (Essential, Premium, PC, Ultimate).
  Store cards name the tier.
- **Xbox-style library filters.** Access and play state are clickable rows
  instead of dropdowns.

### Look and feel

- **Themes.** A real light mode, dark mode or match your system, six accent colors
  plus a custom color picker, with button text that stays readable on any accent. In
  **Settings → Appearance** or from the sun/moon button at the top.
- **Dynamic backgrounds.** Animated Aurora, Waves, Nebula or Grid backgrounds, or your
  own video (with its sound, if you like), with dim and panel-opacity sliders and a
  motion switch.SIZE
- **Xbox-style controls.** Rounded pill buttons throughout, quick page transitions,
  card hover effects and status animations, with reduced-motion support.
- **Scales with your screen.** The interface grows with the window resolution, so it
  stays readable on 1440p, 4K and TVs.

### Updates and sign-in, your way

- **Update channel** in Settings: **Stable** (the default) offers a new version once it
  has been out for 6 hours, so a broken release can be pulled before it reaches you.
  **Chaos** offers every release the moment it's on GitHub.
- **Runtime channel**: the **Stable** Nexus runtime, or **Experimental** with the newest
  Wine, DXVK and other tools.
- **Sign-in storage**: the **System keyring**, or a **Portable folder** that never asks
  to be unlocked.
- **Its own app identity.** Installs next to the original Xodus Nexus instead of
  replacing it, and updates itself from this repository's releases.

## Install

Download `Xodus-Nexus-K-<version>-x86_64.sh` from the
[releases page](https://github.com/BounciestSky152/Nexus-K/releases) and run it:

```sh
sh Xodus-Nexus-K-*-x86_64.sh
```

It installs to `~/.local/opt/xodus-nexus-k`, adds itself to your app menu and creates
the `xodus-nexus-k` command. No AppImage or FUSE needed, and no root.

Or let the install script find the latest release, verify it and install it:

```sh
curl -fsSL https://raw.githubusercontent.com/BounciestSky152/Nexus-K/main/scripts/install.sh | bash
```

### Updates

Open **Settings** and choose **Check for updates**. Nexus K downloads the next
installer (showing how far along it is), verifies its checksum, installs it and asks
you to restart. The previous version is kept, so you can roll back from Settings. The
**Update channel** decides which releases you're offered.

Every version bump on `main` publishes a release automatically.

### Build from source

You need x86_64 Linux, Git, xz and Node.js 24.

```sh
git clone https://github.com/BounciestSky152/Nexus-K.git
cd Nexus-K
npm ci
npm run dist        # writes release/Xodus-Nexus-K-<version>-x86_64.sh
```

## First start

1. Open **Settings** and install the **Nexus runtime** and the **Xodus backend**.
2. Sign in with your Microsoft account. You need a purchase or a Game Pass
   subscription for the games you want to play.
3. Find a game in **Store** or **My Library** and install it. Follow it in the
   **Install Queue**.

Your sign-in is kept in the system keyring (KDE Wallet, GNOME Keyring or KeePassXC),
which must be enabled and unlocked. The first-run wizard can check it for you. If you'd
rather not use a keyring, choose **Portable folder** under **Sign-in storage** in
Settings: your sign-in is then kept in a private folder in `~/.local/state/xodus`, so
nothing asks to unlock it, but nothing locks it either.

## Also included

Everything from Xodus Nexus is still here:

- **My Library** shows owned, Game Pass and installed games, with filters, search
  and sorting.
- **Manage content** installs add-ons and extra packages you own.
- **Add to Steam** creates a Non-Steam shortcut with artwork. Works in Game Mode
  with native Linux Steam.
- **Controller navigation**: D-pad or left stick to move, A to select, B to go
  back, X for a game's menu, LB/RB to switch pages.
- **DualSense compatibility mode** per game, for controllers that are not detected
  normally.
- Launcher, backend and runtime updates from **Settings**.

## Troubleshooting

- **Sign-in asks for a passkey (face, fingerprint, PIN or security key).** That is
  Microsoft's own sign-in. Choose another sign-in option on that page, or use
  **Continue in browser** in the sign-in window. That option currently needs
  Google Chrome (native or Flatpak).
- **Account, library or install errors.** Open **Settings → Xodus backend → Open
  backend diagnostic log**. It contains error codes and results, not passwords.
  Review it before sharing it in an issue.
- **Keyring problems on KDE.** Enable the wallet in **System Settings → KDE
  Wallet** and unlock it in Desktop Mode before using Steam Game Mode, or switch
  **Sign-in storage** to **Portable folder**.
- **Remote Play can't find or wake your console.** Sign in with the Microsoft account
  the console uses, and turn on remote features and Sleep on the console (see
  [Remote Play](#remote-play)).

## How it works

| Part | What it does |
| --- | --- |
| Nexus K | This app: Home, Store, library, Install Queue, Kilohertz overlay, Remote Play and launching. |
| Xodus backend | A patched build of [Xodus](https://github.com/xodus-gaming/xodus) that handles sign-in, licenses, downloads and launch preparation. |
| Nexus runtime | Built on [Xodus Proton](https://github.com/xodus-gaming/Proton) and [Xodus XGameRuntime](https://github.com/xodus-gaming/xgameruntime). Every game shares it. |

The backend is built and published from this repository (`backend-v*` releases):
the original Xodus Nexus backend recipe plus Nexus K's own patches (party
visibility, kicking from a party, photos in messages). Stable and experimental
runtimes are published here too, with the original Xodus Nexus releases as a fallback.
[scripts/BACKEND.md](scripts/BACKEND.md) explains how to build the backend.

## Credits and license

Thanks to the [Xodus](https://github.com/xodus-gaming) developers and to
[Xodus Nexus](https://github.com/domsvoboda/nexus-launcher), which this fork is based on.

The launcher is under the [MIT license](LICENSE). The Xodus backend keeps its
upstream GPLv3 license and ships with its source. The Nexus runtime includes
[FFmpeg](https://ffmpeg.org/) libraries under LGPL 2.1 or later. A valid game
license is required to play. See [CONTRIBUTING.md](CONTRIBUTING.md) to help out.
