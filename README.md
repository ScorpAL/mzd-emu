# mzd-emu — Mazda Connect (JCI-IHU) Emulator

This project lets you run the Mazda Connect (JCI-IHU) head unit's UI on your
own computer, in a regular modern browser such as Chrome — no head unit or
special hardware required. It is based on firmware version **74.00.324 EU N**.

<p align="center">
  <img src="docs/home.png" alt="mzd-emu running the Mazda Connect home screen in a browser">
</p>

> [!WARNING]
> This is an emulator, not the real head unit software: not every function
> is implemented, and some behavior may be incomplete or inaccurate compared
> to a real vehicle.

It works by running two small local servers:

- `server/ui-server.js` — serves the original head unit GUI in your browser
  and patches it so it works outside the real hardware.
- `server/mmui-server.js` — stands in for the head unit's internal software,
  answering the GUI's requests (screen navigation, status bar, settings,
  etc.) so the interface behaves like it does in the car.

https://github.com/user-attachments/assets/ef45d208-f471-477d-8029-747deec10643

## Installation

1. Install [Node.js](https://nodejs.org) 20.19 or newer.
2. Clone this repository, or download and extract the ZIP from the
   [latest release](https://github.com/ScorpAL/mzd-emu/releases/latest).
3. Install dependencies from the project root:

    ```bash
    npm install
    ```

4. Add an extracted `jci/` firmware dump to the project root. It is not
   included in the repository.

Expected structure:

```text
mzd-emu/
├── jci/          # firmware dump you add — the only thing not in the repo
├── server/
├── ...
```

## Running

Both servers must be running at the same time. From the project root:

```bash
npm start
```

This runs [`server/launcher/start-all.js`](server/launcher/start-all.js), which starts both
servers together in one terminal and stops both together on Ctrl+C.

After the servers start, the console prints the address of the host page and your default
browser opens <http://localhost:8080/> automatically. If it doesn't open, use the printed address.
The page shows the head unit screen with the emulator controls panel beside it (display
temperature, phone, AUX, CD drive and USB sockets).
Click the screen (or press Escape in the panel) to give the keyboard back to the GUI.

### Direct GUI URL for debugging

<http://localhost:8080/jci/gui/index.html> serves the firmware GUI alone: the compatibility
polyfills are injected, but there is no panel and no device frame. The server logs
this address as "GUI only (debugging)".

You can also run them separately (e.g. in two terminals, to see each one's
logs on its own):

```bash
npm run mmui   # WebSocket MMUI/UIA transport
npm run ui     # firmware GUI HTTP server
```

## Controls

The real head unit is operated with a rotary controller you tilt in 4
directions, push, and rotate, plus a separate Back button. The keyboard maps
to that same controller, matching the firmware's own input handling in
`jci/gui/common/js/Multicontroller.js`.

| Key(s)          | Emulates                                                       |
| --------------- | -------------------------------------------------------------- |
| `←` `→` `↑` `↓` | Tilting the rotary knob in that direction                      |
| `Enter`         | Pushing (clicking) the rotary knob                             |
| `N`             | Rotating the knob counter-clockwise                            |
| `M`             | Rotating the knob clockwise                                    |
| `Backspace`     | Pressing the dedicated **Back** button next to the rotary knob |

**Home button:** there is no keyboard shortcut for it — click the on-screen
Home icon in the status bar instead.

## Configuration

The emulator has three separate, independent configuration layers. Each one
covers a different concern, and none of them overlap.

### Runtime ports

[`server/config/runtime.json`](server/config/runtime.json) controls which
local ports the servers listen on. Edit it and restart the servers to
change a port.

| Key          | Default | Used for                                |
| ------------ | ------- | --------------------------------------- |
| `uiPort`     | `8080`  | HTTP server serving the firmware GUI    |
| `guiifmPort` | `2700`  | WebSocket transport — GUI context/focus |
| `appsdkPort` | `2800`  | WebSocket transport — App SDK           |
| `dbapiPort`  | `2766`  | WebSocket transport — DB API            |

### Vehicle profile

The virtual car is one JSON file in
[`server/config/profiles/`](server/config/profiles/); it is fixed vehicle
identity, not something the driver changes in the UI. The shipped
[`default.json`](server/config/profiles/default.json) is a J72A for Europe taken from a real car, plus `DRSS` and `SBS` items added from the car's later screens (see the description in the file).
To simulate another car, copy it, edit the copy and select it with
`MZD_VEHICLE_PROFILE=<name> npm start` or `"vehicleProfile": "<name>"` in
[`runtime.json`](server/config/runtime.json). The server reads the profile once
at start; a profile with an error stops the start and the log lists every error.
Fields you leave out take the firmware's start values. The region is not in the
profile: it comes from the `jci/` tree.

- Writing a profile: [`docs/vehicle-configuration.md`](docs/vehicle-configuration.md).
- How the car delivers the values and which firmware tables are used:
  [`docs/vehicle-configuration-reference.md`](docs/vehicle-configuration-reference.md).
- Code: [`server/vehicle/`](server/vehicle/) loads and checks the profile;
  [`vehicleState.js`](server/mmui/services/vehicleState.js) gives the current
  values to the MMUI.

### User settings

Everything the driver can actually change from the GUI (language, units,
door lock behavior, HUD brightness, driving-assist toggles, maintenance
distances, audio levels, etc.) is user settings, not vehicle configuration.
They follow the firmware's model:

- **Factory defaults** are read-only data in
  [`server/mmui/services/settingsTable.js`](server/mmui/services/settingsTable.js):
  one row per setting with its allowed values, default and the source of the
  default (a firmware file or function, an emulator choice "EC n", or
  "unknown" where nothing is known).
- **User settings** (what you set in the car UI) are saved automatically to
  `server/data/user-settings.json` after a change and survive a restart. Only
  the values that differ from the defaults are written. The file is not in git.
- **Emulator state** (the disc in the drive, the USB sockets, the last audio
  source, the radio station and AM memory, the clock adjustment) is not a
  user setting: it is kept in `server/data/emulator-state.json`, which no
  reset touches. It is not in git either.
- **Resets** work as in the car. Settings > System > "Restore All Factory
  Settings" shows the progress screen, then a blank screen, then the unit restarts
  (the host page loads the GUI again: boot video, Disclaimer, Home) with every user setting at
  its default; the emulator state is not touched. In the direct GUI URL there is no host page:
  the screen stays blank until you reload the page. The Reset rows of Display, HUD, Door
  Lock, Turn Signal, Lighting, DRSS, SBS, FOW, LDWS/LAS and Speed Limit return only their own
  settings. The Reset of the maintenance screens asks the car to start its counter again and
  changes no setting; the Reset of Communication Settings is not emulated (there are no phone,
  phonebook or messaging settings). The defaults are those of the European firmware image
  (Celsius, kilometers, 24 h clock, GPS sync on, UK English); the display language follows the
  vehicle's region until you choose one. Every reset is checked by `server/mmui/resets.test.js`.
- To reset by hand, delete `user-settings.json` (and `emulator-state.json` for
  the state) and restart the server. A file that cannot be read (broken JSON,
  not an object) gives one warning and the defaults, and the next save
  overwrites it; an unknown key or a wrong value is ignored.
- `MZD_USER_SETTINGS` names another user file, `MZD_EMU_STATE` another state
  file (by default the user file with `.state.json`). Only the server
  (`npm start`, `npm run mmui`) uses `server/data`; the tests, and a test file
  run directly with `node`, write to a temporary directory.

## Reading the terminal log

Each line is `time LEVEL scope message`. By default (`info`) you see what happens
on the screen, not every message on the wire:

```
19:54:00 INFO  screen        system/Disclaimer
19:54:08 INFO  setting       SetBrightness {"brightnessSetting":5}
19:54:10 OK    settings      saved timeFormat="24h"
19:54:15 INFO  temperature   Display too hot (92 C)
```

- `screen` is a screen change, `setting` a change made in the GUI, `settings`
  the file being saved, `boot` the simulated start-up, `temperature` the
  display temperature service.
- `MZD_LOG_LEVEL=debug npm start` also shows every event received and message
  sent (identical lines are collapsed into "repeated N more times").
  `MZD_LOG_LEVEL=warn` shows only warnings and errors.

## FM radio

Home > Entertainment opens the source that played last (FM the first time); the FM item of the
Entertainment list opens it too. FM has the now-playing screen with seek, scan and the tune dial, the
station list with genres, and the settings (AF, REG, traffic alert). The tuner is fake: it plays the made-up
stations of [`server/fixtures/fm-stations.json`](server/fixtures/fm-stations.json), on the frequency grid of
the European firmware, and remembers the frequency in `server/data/emulator-state.json`. Presets (favorites),
HD radio and the other regions are not emulated.

## AM radio

The Aha, Pandora, Stitcher and Bluetooth items follow the firmware: Aha is listed for every destination
except China/Taiwan (and Canada with J03G), Pandora only for North America (and Canada unless J03G), Stitcher
unless Canada with J03G (the vehicle profile's destination and model). Each is enabled while the phone's Bluetooth
audio is connected (the phone switch of the controls panel). Without a phone a click opens the "No Device
Connected" window; an item that the vehicle does not allow shows the firmware's alert. Pandora and
Bluetooth audio are not emulated, so an available item leads nowhere. Aha and Stitcher are partly emulated as the
firmware does it (analysis 29): the start screen, then an error dialog with the firmware's text (no station lists or
streams); the emulator always assumes that the Aha app is not installed on the phone, so Aha ends with the
"Aha not found" error and the other Aha errors are not emulated. OK or "Audio Sources" returns to the list; losing the phone audio shows the error or a notification.

The AM item of the Entertainment list opens the AM application. The European AM dial has two segments,
long wave (153 to 279 kHz) and medium wave (531 to 1602 kHz), both in steps of 9 kHz; seek, scan and the tune
dial move from one to the other. The band has no RDS, so a station has no name. The list of the band is the Auto
Memory list: it is empty until "Update station list" is pressed, and then holds the made-up stations of
[`server/fixtures/am-stations.json`](server/fixtures/am-stations.json); the list is saved in
`server/data/emulator-state.json`. The traffic alert button is the same setting as in FM.

## CD player

The vehicle profile says whether the car has the disc unit (`signals.cdDvdUnit.dvdConfigStatus`, see
[`docs/vehicle-configuration.md`](docs/vehicle-configuration.md)). With the unit, the CD item is in the
Entertainment list; it is greyed until a disc is in the drive and then plays the fake audio CD of
[`server/fixtures/cd-disc.json`](server/fixtures/cd-disc.json) (8 tracks, no CD-Text, like a typical audio disc).
The disc is inserted and ejected with "CD drive" in the Emulator controls; the drive goes through the same
cycle as the car's (ejecting, loading, reading, ready: several seconds) and the choice is kept in
`server/data/emulator-state.json`. A fresh disc switches the source to the CD by itself. Play, pause, next,
previous, rewind, fast forward, scan, repeat, shuffle and the track list work. "MP3 CD" is a data disc with folders
and files from [`server/fixtures/media-library.json`](server/fixtures/media-library.json): the list shows the folders
first, then the files; the Now Playing screen shows the title, artist, album and folder from tag fields kept in the
fixture (the real unit reads the tags, so there are no audio files and no tag parser; a file with no title shows its
file name). Repeat and shuffle take the folder values. The DVD and the error dialogs are not emulated.

When the disc of the playing CD is ejected, the screen follows the firmware: at the start of the eject the CD
leaves its screens and the source before it (the radio) takes over at once, with its screen when the CD screen
was shown, otherwise in the background (with Settings on top the screen stays). No dialog opens. The dialogs
"Verifying CD to Resume Playback" (30 second wait for the CD to come back) and "CD was removed. Unable to resume
playback." belong to a CD that stops because the drive is not ready or the CD service stops; the emulator has no
control for those causes, so the code stays only for tests.

## USB audio

The car has two USB sockets that carry audio (USB A and USB B in the Entertainment list). Each holds one fixed
fake stick: USB A the big "STICK A" (62 playable files in folders, one FLAC that cannot be played, enough songs for
several pages of a list, two playlists, two albums with the same name by different artists) and USB B the small
"STICK B" (4 files, one playlist). "USB sockets" in the Emulator controls only plugs a stick in or pulls it out (the
choice is kept in `server/data/emulator-state.json`). The sticks are volumes of kind `usb` in
[`server/fixtures/media-library.json`](server/fixtures/media-library.json). A socket's Entertainment item is greyed while the
socket is empty and shows the device's name while a stick is in it. Clicking it plays the stick from its first file
(or where it was left) and opens the Now Playing screen with the title, artist, album, genre, cover, the running time,
play and pause, next and previous, the scrubber, repeat (none, all, one) and shuffle. A track ends into the next
one and the end of the list stops the player. Pulling the stick that plays shows the "disconnected" notification and
the source before it takes over at once: with its screen when a screen of the stick is shown (every GUI window gets
it), in the background when another screen is on top (going back from that screen then shows the source that plays).
Pulling the other stick changes nothing on the player. The real unit reads the tags in the RACE scanner, so there are no audio files and
no tag parser.

The lists work as on the car once the stick is indexed (the rows of the root menu are grey for a moment): Playlist,
Artist, Album, Song, Genre and Folder, with the "All ..." rows, the letter strip, pages of 20 to 30 rows and the left
button going one level up. The GUI asks the lists itself from the APPSDK service `usbms`
([`server/mmui/services/usbBrowse.js`](server/mmui/services/usbBrowse.js) builds them from the fixture: names sort
with `Intl.Collator`, an empty name or one starting with "Unknown" sorts last, the songs of an album go by their
`trackNumber`, a folder lists its folders first and then its files, a file that cannot be played is greyed). Playing
a song from a list makes that list the playing list (the song list button of Now Playing returns to it on the row
of the track). The voice requests (Play...), More Like This, winding a track, the error screens and the Apple devices
are not emulated.

## `server/` structure

- `mmui-server.js` is the native MMUI/UIA transport entry point.
- `ui-server.js` serves the host page (`/`), the GUI and `client/`, and injects the polyfills into the GUI.
- `launcher/` starts both servers and stops them together (`start-all.js`) and
  opens the browser (`open-browser.js`).
- `dbapi/` and `appsdk/` answer the GUI's DBAPI and APPSDK requests (`plugins.js`
  and `services.js` list what they answer; the radio plugin gives the FM station list and
  metadata); `fixtures/` holds fake data and its loader.
- `client/` (next to `server/`) holds the files that run in the browser, not on the server:
  the host page (`host.html`, `host.css`, `host.js`: device frame and focus), the
  controls panel (`panel/`: HTML fragment, CSS and plain scripts), the compatibility shims
  injected into the GUI (`ui-polyfills.html`) and the script that plays the boot videos
  (`ui-wayland.js`).
- `mmui/` is the stand-in for the head unit's MMUI process:
    - `uia/` has one handler per application, named after the firmware `uiaId`
      values from `jci/mmui/mmui_config.xml` (`system`, `syssettings`,
      `vehsettings`, `audiosettings`, `btpairing`, `netmgmt`, `sysupdate`,
      `schedmaint`, `ecoenergy`, `stitcher`, `fmradio`), plus `commonApp.js` for the shared
      `Global.*` events. Each exports its `uiaId` and an `events` table; `dispatcher.js`
      builds one table per `uiaId` and looks an event up in the table of its sender.
      `routing.js` lists the events that one application sends and another one
      answers, or that have nothing behind them yet; an event in no table is logged
      as a warning and nothing is sent.
    - `services/` holds what the firmware does in separate services: settings,
      vehicle configuration, temperature, the cold-start clock, the availability of
      the Entertainment sources, the last audio source and the FM tuner (`tuner.js`:
      fake stations from `fixtures/fm-stations.json`, seek, scan and tune timings in
      `tuner.config`).
    - `state/` keeps the navigation (go-back) stack.
- Tests sit next to the code they test (`systemApp.test.js` beside `systemApp.js`);
  shared test helpers are in `testing/`: `state.js` (`useCleanState()` puts the
  MMUI state back after every test), `mockWs.js` (a fake GUI socket and queries on
  what it received), `wsClient.js` (a real client for the servers), `logs.js`
  (log lines as data), `timers.js` (mock timers) and `guiContract.js` (what the GUI
  reads and sends per application; `assertSendMatches(ws.messages)` checks the
  server's messages against it, and `guiContract.jci.test.js` checks the table
  against `jci/gui`). The servers are tested in
  process on port 0, so `npm test` runs next to `npm start` and in parallel.
  Some checks need the firmware in `jci/`; see
  [`server/vehicle/data/README.md`](server/vehicle/data/README.md).
- See [`docs/NATIVE_MAP.md`](docs/NATIVE_MAP.md) for which firmware component
  each file stands in for.
- `config/` and `data/` hold the configuration described above.

### How patching works

`jci/` is a read-only firmware dump and is never modified on disk. Instead,
when `ui-server.js` serves `jci/gui/index.html`, it reads the file, inserts
the contents of `client/ui-polyfills.html` right before `</head>`, and serves that
combined HTML in the HTTP response — the original file on disk is untouched.
`client/ui-polyfills.html` does not change any GUI logic; it loads `ui-wayland.js` and adds
polyfills (shims) for old browser APIs the firmware's Presto-era JavaScript relies on,
so that unmodified GUI code can run in a modern browser like Chrome. Nothing from the
emulator panel is injected into the GUI document.

`ui-server.js` serves only `jci/` (at `/jci/`), `client/` (at `/emulator/`) and the host page
(at `/`); every other path, including the server code, settings and `.git`, answers 404.

### Architecture: host page and GUI

- The host page (`/`, same file as `/emulator/host.html`) holds the device frame and the
  controls panel.
- The firmware GUI runs unmodified in a same-origin iframe inside the host page. The frame is a
  fixed 800x480 CSS pixel screen.
- The server injects the polyfills and `ui-wayland.js` (boot video layers, `sendEventToMmui`
  wrapper) into the GUI document only.
- The panel lives only in the host page. It talks to the emulator only through the control
  websocket (its port comes from `/emulator/runtime.json`) and never reaches into the frame.
- The host focuses the frame and, when the head unit restarts (a factory reset), loads the GUI
  page into it again (it sets the frame's `src`; it never reads the frame).
  The keyboard reaches the GUI only while the frame has focus: click the screen, click the
  device frame, or press Escape in the panel.
- `emulatorControls` in `server/config/runtime.json` now only controls whether the mmui
  server opens the control socket. With it off, the panel shows that it is not connected.
- The three GUI websocket ports (2700, 2800, 2766) are fixed by the firmware GUI, so only
  one emulator instance can serve a browser at a time.
- DevTools tip: the GUI's `framework` object lives in the iframe context; switch the console
  context to the frame or use `frames[0].framework`.

## Checks and formatting

Run all project checks with:

```bash
npm run check
```

This runs Prettier, ESLint, and the Node.js test suite. Individual commands
are also available:

```bash
npm run format
npm run format:check
npm run lint
npm run test
```

Both servers print their logs to the console while running.

## Disclaimer

This is an unofficial, community-developed emulator created for
interoperability, research, and learning purposes. It is not affiliated
with, endorsed by, sponsored by, or in any way associated with Mazda Motor
Corporation, Visteon, or any of their subsidiaries or affiliates. "Mazda",
"Mazda Connect", and any other trademarks mentioned are used only
descriptively, to identify the hardware/software this project is compatible
with — no trademark rights are claimed.

This repository does not contain or distribute any Mazda/JCI-IHU firmware.
Use this project at your own risk; it is provided "as is", without warranty
of any kind, under the [MIT License](LICENSE).
