# Features

What the emulator does and what it does not do.
The GUI is the real firmware GUI; the emulator answers it like the head unit software would.
Everything that has no hardware behind it (tuner, disc drive, USB sticks) uses made-up data from
[`server/fixtures/`](../server/fixtures/README.md).

| Area                                                               | State                                          |
| ------------------------------------------------------------------ | ---------------------------------------------- |
| [FM radio](#fm-radio)                                              | works with fake stations                       |
| [AM radio](#am-radio)                                              | works, European long and medium wave           |
| [CD player](#cd-player)                                            | audio CD and MP3 CD with fake discs            |
| [USB audio](#usb-audio)                                            | two fake sticks with lists and playback        |
| [AUX](#aux)                                                        | plug and unplug                                |
| [Phone apps](#phone-apps-aha-pandora-stitcher-and-bluetooth-audio) | menu logic only, no content                    |
| [Settings](#user-settings-and-emulator-state)                      | most Settings tabs, saved between runs         |
| [Vehicle configuration](vehicle-configuration.md)                  | a profile decides what the car reports         |
| [Emulator controls](#emulator-controls)                            | a panel beside the screen for what is hardware |
| [Display panel](#display-panel)                                    | the picture as wide as a real panel draws it   |

Not emulated: navigation, phone calls, CarPlay and Android Auto sessions, Pandora, HD radio, DVD video,
voice control, the camera, Apple devices.

## Entertainment sources

Home > Entertainment opens the source that played last (FM the first time).
Its list holds FM, AM, CD, USB A, USB B, AUX and the phone apps.
An item is greyed while its source is not available, for example CD without a disc.

### FM radio

Works:

- Now Playing with seek, scan and the tune dial.
- Station list with genres, and the settings (AF, REG, traffic alert).
- The tuner plays the made-up stations of [`fm-stations.json`](../server/fixtures/fm-stations.json), on the frequency grid of the European firmware.
- The frequency is remembered in `server/data/emulator-state.json`.

Not emulated: presets (favorites), HD radio, other regions, the station-change notification in the status bar.

Seek and scan times, the wrap at the ends of the band, the stations and the start state of AF, REG and TA are choices of the emulator.
The firmware does not give them (the tuner is hardware).

### AM radio

Works:

- The European AM dial has two segments, long wave (153 to 279 kHz) and medium wave (531 to 1602 kHz), both in steps of 9 kHz.
- Seek, scan and the tune dial move from one segment to the other.
- The band has no RDS, so a station has no name.
- The list of the band is the Auto Memory list.
  It is empty until "Update station list" is pressed, then it holds the made-up stations of [`am-stations.json`](../server/fixtures/am-stations.json).
  It is saved in `server/data/emulator-state.json`.
- The traffic alert button is the same setting as in FM.

Not emulated: favorites, HD radio, iTunes tagging, the Japanese lists, the traffic announcement dialog.

### CD player

The vehicle profile says whether the car has the disc unit (`signals.cdDvdUnit.dvdConfigStatus`, see [vehicle configuration](vehicle-configuration.md)).
The shipped profile has a CD-only unit (`DVD_NOT_EQUIPPED`).
Without the unit the CD item is not in the list.

Works:

- The disc is chosen with "CD drive" in the [emulator controls](#emulator-controls): no disc, audio CD, MP3 CD.
- The drive goes through the car's cycle (ejecting, loading, reading, ready) and takes several seconds.
  The choice is kept in `server/data/emulator-state.json`.
- The CD item is greyed until a disc is ready.
  A fresh disc switches the source to the CD by itself.
- Audio CD: the fake disc of [`cd-disc.json`](../server/fixtures/cd-disc.json), 8 tracks, no CD-Text.
  Play, pause, next, previous, rewind, fast forward, scan, repeat, shuffle and the track list work.
- MP3 CD: a data disc with folders and files from [`media-library.json`](../server/fixtures/media-library.json).
  The list shows the folders first, then the files.
  Now Playing shows title, artist, album and folder from tag fields kept in the fixture (a file with no title shows its file name).
  Repeat and shuffle take the folder values.
  There are no audio files and no tag parser.
- When the disc of the playing CD is ejected, the source before it (the radio) takes over at once, with its screen if the CD screen was shown, otherwise in the background.
  With Settings on top the screen stays.
  No dialog opens, as in the firmware.

Not emulated: the DVD, the error dialogs.

The dialogs "Verifying CD to Resume Playback" and "CD was removed. Unable to resume playback." belong to a CD that stops because the drive is not ready or the CD service stops.
The emulator has no control for those causes, so that code is only exercised by tests.

### USB audio

The car has two USB sockets that carry audio (USB A and USB B in the Entertainment list).
Each holds one fixed fake stick, volumes of kind `usb` in [`media-library.json`](../server/fixtures/media-library.json):

| Socket | Stick     | Content                                                                                                                                                        |
| ------ | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| USB A  | "STICK A" | 62 playable files in folders, one FLAC that cannot be played, enough songs for several list pages, two playlists, two albums with the same name by two artists |
| USB B  | "STICK B" | 4 files, one playlist                                                                                                                                          |

Works:

- "USB sockets" in the controls only plugs a stick in or pulls it out.
  The choice is kept in `server/data/emulator-state.json`.
- A socket's item is greyed while the socket is empty and shows the device name while a stick is in it.
- A click plays the stick from its first file (or where it was left) and opens Now Playing.
  It shows title, artist, album, genre, cover, running time, play and pause, next and previous, the scrubber, repeat (none, all, one) and shuffle.
- A track ends into the next one; the end of the list stops the player.
- Pulling the stick that plays shows the "disconnected" notification.
  The source before it takes over at once, with its screen if a screen of the stick is shown, in the background otherwise.
- Pulling the other stick changes nothing on the player.
- Lists work once the stick is indexed (the root menu rows are grey for a moment): Playlist, Artist, Album, Song, Genre and Folder.
  They have the "All ..." rows, the letter strip, pages of 20 to 30 rows, and the left button goes one level up.
- Playing a song from a list makes that list the playing list.
  The song list button of Now Playing returns to it on the row of the track.

The GUI asks for the lists itself from the APPSDK service `usbms`.
[`usbBrowse.js`](../server/mmui/services/usbBrowse.js) builds them from the fixture:

- Names sort with `Intl.Collator`; an empty name or one starting with "Unknown" sorts last.
- The songs of an album go by their `trackNumber`.
- A folder lists its folders first, then its files; a file that cannot be played is greyed.

Not emulated: voice requests (Play...), More Like This, winding a track, the error screens, Apple devices.
The real unit reads the tags with its media scanner, so the emulator has no audio files and no tag parser.

### AUX

Works:

- "AUX plugged in" in the controls makes the AUX item available and shows the "inserted" or "removed" notification.
- The AUX screen is the Now Playing screen with the Source and Settings buttons.
- Pulling the plug while AUX plays returns to the Entertainment list with the "AUX removed" notice.

### Phone apps (Aha, Pandora, Stitcher and Bluetooth audio)

Which items are listed follows the firmware, from the vehicle profile's destination and model:

- Aha: every destination except China and Taiwan (and Canada with `J03G`).
- Pandora: North America only (and Canada unless `J03G`).
- Stitcher: everywhere unless Canada with `J03G`.

Works:

- Each item is enabled while the phone's Bluetooth audio is connected (the phone switch in the controls).
- Without a phone a click opens the "No Device Connected" window.
- An item that the vehicle does not allow shows the firmware's alert.
- Aha and Stitcher show their start screen, then an error dialog with the firmware's text.
  OK or "Audio Sources" returns to the list.
  Losing the phone audio shows the error or a notification.
- The emulator always assumes that the Aha app is not installed on the phone, so Aha ends with "Aha not found".
  The other Aha errors are not emulated.

Not emulated: Pandora and Bluetooth audio (an available item leads nowhere), station lists and streams.

## User settings and emulator state

Everything the driver can change in the GUI is a user setting, not vehicle configuration.
Examples are language, units, door lock behavior, HUD brightness, driving-assist toggles, maintenance distances and audio levels.
It is separate from the [vehicle profile](vehicle-configuration.md), which describes the car.

| Layer            | Where                                                                     | Kept between runs            |
| ---------------- | ------------------------------------------------------------------------- | ---------------------------- |
| Factory defaults | [`settingsTable.js`](../server/mmui/services/settingsTable.js), read-only | part of the code             |
| User settings    | `server/data/user-settings.json`                                          | yes, only values that differ |
| Emulator state   | `server/data/emulator-state.json`                                         | yes, no reset touches it     |

- The table has one row per setting with its allowed values, default and the source of the default.
  A source is a firmware file or function, a choice of the emulator recorded in a code comment, or "unknown" where nothing is known.
- User settings are saved after each change. Both files hold only the values that differ from the table defaults, and a file is written only when its content changes (a clean state writes nothing).
  The emulator state holds what is not a setting: the disc in the drive, the USB sockets, the last audio sources, the radio band and frequencies, the AM station list, and the clock adjustment.
- Neither file is in git.
- A file that cannot be read (broken JSON, not an object) gives one warning and the defaults, and the next save overwrites it.
  An unknown key or a wrong value is ignored.
- `MZD_USER_SETTINGS` names another user file, `MZD_EMU_STATE` another state file (by default the user file with `.state.json`).
- Only the servers (`npm start`, `npm run mmui`) use `server/data`.
  The tests, and a test file run directly with `node`, write to a temporary directory.
- To reset by hand, delete `user-settings.json` (and `emulator-state.json` for the state) and restart the server.

Defaults are those of the European firmware image: Celsius, kilometers, 24 h clock, GPS sync on, UK English.
The display language follows the vehicle's region until you choose one.

### Resets

Resets work as in the car.
The firmware side of each one is in [NATIVE_MAP.md](NATIVE_MAP.md#settings-resets); `server/mmui/resets.test.js` checks all of them.

- **Settings > System > Restore All Factory Settings** shows the progress screen, then a blank screen, then the unit restarts.
  The host page loads the GUI again (boot video, Disclaimer, Home) with every user setting at its default.
  The emulator state is not touched.
  The direct GUI URL has no host page, so the screen stays blank until you reload the page.
  See [the restart](NATIVE_MAP.md#restart-after-a-factory-reset).
- **Reset rows** of Display, HUD, Door Lock, Turn Signal, Lighting, DRSS, SBS, FOW, LDWS/LAS and Speed Limit return only their own settings.
- **The Reset of the maintenance screens** asks the car to start its counter again and changes no setting.
- **The Reset of Communication Settings** is not emulated (there are no phone, phonebook or messaging settings).

## Emulator controls

The panel beside the screen is not part of the head unit.
It sets what the real car or its surroundings would do.
It talks to the server through a separate control socket and never touches the GUI frame.

| Control             | Effect                                                                                |
| ------------------- | ------------------------------------------------------------------------------------- |
| Display temperature | Slider, 20 to 100 C. Over 85 C the over-temperature warning opens; it ends below 80 C |
| Phone               | Connected, signal (0 to 5), battery (0 to 4), charging                                |
| AUX                 | Plugged in or not                                                                     |
| CD drive            | No disc, Audio CD, MP3 CD                                                             |
| USB sockets         | USB A and USB B, each with its fixed stick                                            |

The temperature limits are the emulator's own: the firmware's display-warning trigger is not in the dump.
With `"emulatorControls": false` in [`runtime.json`](../server/config/runtime.json) the control socket is not opened and the panel says it is not connected.

## Display panel

The head unit always renders 800 x 480 pixels, but no panel shows those pixels square.
The factory panels have 800 x 480 pixels that are wider than tall.
The aftermarket widescreen panels have 1920 x 720 pixels and scale the picture up to fill them.
The **Display** choice under the screen shows the picture the way a panel draws it, so the proportions of artwork can be judged as in the car.

| Choice                        | Panel                     | Shown as   | Stretch (width to height) |
| ----------------------------- | ------------------------- | ---------- | ------------------------- |
| Square pixels                 |                           | 800 x 480  | 1.00                      |
| Factory 7-inch                | 154 x 85 mm visible area  | 870 x 480  | 1.09                      |
| Factory 8-inch                | 177 x 100 mm visible area | 850 x 480  | 1.06                      |
| Aftermarket 10.25 / 12.3-inch | 1920 x 720 pixels         | 1920 x 720 | 1.60                      |

The GUI still runs at 800 x 480, as it does behind every one of these panels; only the frame is drawn larger, so text and icons look as stretched as on the panel.
The factory panel sizes are approximate.
The choice is kept in the browser and does not apply to the GUI-only page.
