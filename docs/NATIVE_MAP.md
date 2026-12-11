# Emulator files and their counterparts in the firmware

The emulator replaces the native part of the head unit and runs the real GUI from `jci/gui` unchanged.
This page maps each emulator file to the firmware component it stands in for, so you can find the native behavior to compare against.
Names refer to the 74.00.324 dump in `jci/`.
Nothing under `jci/` is ever modified by the emulator.

Where the firmware gives no answer (for example the timing of a fake tuner), the emulator makes its own choice and says so in a code comment.
This page calls those "emulator choices".
How the code is laid out is in [architecture.md](architecture.md); what the user sees is in [features.md](features.md).

## How the firmware is put together

```text
Opera (jci/opera)  ── runs jci/gui, the HTML/JS GUI
   │  WebSocket (ctxtChg, transition, focusStack, msg …)
svcjcimmui.so      ── MMUI service; loads one libjciuia<name>.so per application
   ├─ libjciuiacommon.so   routes the Global.* events to the applications
   ├─ libjciuiasystem.so   system application: Home, boot, Disclaimer, warnings
   └─ libjciuia<other>.so  syssettings, vehsettings, audiosettings, …
Services started by the service manager (jci/sm/sm.conf)
   ├─ svcjciblmsystem.so   system state machine, ignition, display, temperature
   ├─ svcjciblmsettings.so persistent user settings
   ├─ svcjcivbs.so         vehicle bus
   └─ nativeguictrl + splashplayer + waylandmanager.so   video layers and boot logos
```

Each `libjciuia*.so` contains a generated decision table: rows are events, columns are contexts, and each cell holds the rules and the target context.
This table is the authoritative answer to "what happens when event X arrives in context Y".

## Emulator processes and ports

| Port (`server/config/runtime.json`) | Emulator                                              | Firmware counterpart                          |
| ----------------------------------- | ----------------------------------------------------- | --------------------------------------------- |
| `uiPort` 8080                       | `ui-server.js` serves `jci/gui` and the browser shims | Opera loading `/jci/gui/index.html`           |
| `guiifmPort` 2700                   | `mmui-server.js` GUI socket                           | GUI interface of `svcjcimmui.so` (`GUIIFM_*`) |
| `appsdkPort` 2800                   | `appsdk/appsdkServer.js`, answers requests            | `svcjciappsdk.so`                             |
| `dbapiPort` 2766                    | `dbapi/dbapiServer.js`, answers requests              | `svcjcidbapi.so`                              |
| `controlPort` 2900                  | `mmui/controlPanel.js`                                | none, emulator only                           |

## File map

Files in `server/mmui` that stand in for an application keep the application's `uiaId` (the name in `jci/mmui/mmui_config.xml`), so `uia/<name>App.js` is `libjciuia<name>.so`.
Longer notes on the entertainment files are in [Behaviour notes](#behaviour-notes) below.

### Transport and routing

| Emulator file                                  | Firmware counterpart                                                                                    | Notes                                                                             |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `mmui-server.js`                               | `svcjcimmui.so`                                                                                         | Starts the sockets; does not implement the applications itself                    |
| `mmui/protocol.js`                             | `GUIIFM_*` in the uia libraries                                                                         | Frames sent to the GUI: `transition`, `ctxtChg`, `focusStack`, `msg`              |
| `mmui/dispatcher.js`                           | `svcjcimmui.so` event routing                                                                           | One table per application; see [Event lookup](#event-lookup)                      |
| `mmui/routing.js`                              | rows of `libjciuiasystem.so` (and a few others) that send an event to another application               | Data only; see [Event lookup](#event-lookup)                                      |
| `dbapi/dbapiServer.js`, `dbapi/plugins.js`     | `svcjcidbapi.so` and its `libdbapi<name>.so` plugins                                                    | Replies in the `msgContent` envelope; plugins answer the requests                 |
| `dbapi/radioPlugin.js`                         | `libdbapiradio.so`: `FmStationList`, `FmNowPlayingMetadata`, `AmAutoMemoryList`, `AmNowPlayingMetadata` | Lists and metadata from the fixtures                                              |
| `appsdk/appsdkServer.js`, `appsdk/services.js` | `svcjciappsdk.so` services `msg`, `fav`, `navifav`, `usbms`, `cd`                                       | Flat replies; `usbms` and `cd` answer with the lists of the plugged stick or disc |

### Applications (`mmui/uia/`)

| Emulator file                     | Firmware counterpart             | Notes                                                                                                       |
| --------------------------------- | -------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `commonApp.js`                    | `libjciuiacommon.so` (uiaid 0)   | The shared `Global.*` events: `Yes/No/Cancel/GoBack`, `Timeout`, `SelectReset`, `SelectSettings`            |
| `systemApp.js`                    | `libjciuiasystem.so` (1)         | Also holds the cold-start sequence, which the firmware splits between this library and `svcjciblmsystem.so` |
| `syssettingsApp.js`               | `libjciuiasyssettings.so` (21)   |                                                                                                             |
| `vehsettingsApp.js`               | `libjciuiavehsettings.so` (22)   |                                                                                                             |
| `audiosettingsApp.js`             | `libjciuiaaudiosettings.so` (17) |                                                                                                             |
| `btpairingApp.js`                 | `libjciuiabtpairing.so` (5)      |                                                                                                             |
| `netmgmtApp.js`                   | `libjciuianetmgmt.so` (6)        |                                                                                                             |
| `sysupdateApp.js`                 | `libjciuiasysupdate.so` (14)     |                                                                                                             |
| `ecoenergyApp.js`                 | `libjciuiaecoenergy.so` (33)     |                                                                                                             |
| `schedmaintApp.js`                | `libjciuiaschedmaint.so` (34)    |                                                                                                             |
| `fmradioApp.js`, `radioCommon.js` | `libjciuiafmradio.so` (13)       | See [FM and AM radio](#fm-and-am-radio)                                                                     |
| `amradioApp.js`                   | `libjciuiaamradio.so` (18)       | See [FM and AM radio](#fm-and-am-radio)                                                                     |
| `cdApp.js`                        | `libjciuiacd.so` (26)            | See [CD](#cd)                                                                                               |
| `usbaudioApp.js`                  | `libjciuiausbaudio.so`           | See [USB audio](#usb-audio)                                                                                 |
| `auxinApp.js`                     | `libjciuiaauxin.so`              | One context (the Now Playing screen) and the plug notification                                              |
| `aharadioApp.js`, `phoneApp.js`   | `libjciuiaaharadio.so`           | See [Aha, Stitcher and phone items](#aha-stitcher-and-phone-items)                                          |
| `stitcherApp.js`                  | `libjciuiastitcher.so` (29)      | See [Aha, Stitcher and phone items](#aha-stitcher-and-phone-items)                                          |

### Services (`mmui/services/`)

| Emulator file                                         | Firmware counterpart                                                                                                                             | Notes                                                                                                                                |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| `settings.js`, `settingsStore.js`, `settingsTable.js` | `svcjciblmsettings.so` (`SETTINGS_Reset_SettingsGroup_svc`, registry restore), defaults of `jci/settings/configurations/*.xml`                   | User settings and emulator state; see [Settings](#settings)                                                                          |
| `startup.js`                                          | `UIA_SYSTEM_GetStartUpSettings` and the startup messages of `libjciuiasyssettings.so`                                                            | Region, units, language, clock                                                                                                       |
| `coldStart.js`                                        | the boot clock of `svcjcimmui.so` and `tranlogo`                                                                                                 | Timing of the simulated cold start; `uia/systemApp.js` decides what happens at each step                                             |
| `clockOffset.js`                                      | none                                                                                                                                             | The clock adjustment kept in the emulator state                                                                                      |
| `unitRestart.js`                                      | `SYSTEM_HSRM_BoardReset` (`svcjciblmsystem.so`)                                                                                                  | Announces the restart of the unit; see [Restart after a factory reset](#restart-after-a-factory-reset)                               |
| `temperatureService.js`                               | `svcjciblmsystem.so` (`system_hsrm_CheckTemp`, 5 s timer), message `DisplayOverTemperature`                                                      | Thresholds are assumptions, see [Temperature warning](#temperature-warning)                                                          |
| `vehicleState.js`, `config/profiles/*.json`           | The configuration the car sends: `*_Installed` flags, HUD, TSR, Bose, USB hub, navigation                                                        | Holds the loaded vehicle profile and its derived values; read once at start. See the [reference](vehicle-configuration-reference.md) |
| `hudRules.js`                                         | `libjciuiavehsettings.so`: `IsHudTab*`, `IsOtherHUD`, `IsWHUD` in `UIA_VEHSETTINGS_ContextMachine`                                               | Which HUD tab and Speed Limit Information screen open; see [HUD tab](#hud-tab-and-speed-limit-information)                           |
| `statusMenu.js`                                       | `UIA_SYSTEM_OnStatusMenuUpdate*` of `libjciuiasystem.so` (`StatusMenu`, `StatusMenuBTAudio`, `StatusMenuUSBAudio`)                               | Availability of the Entertainment items; see [Entertainment sources](#entertainment-sources)                                         |
| `audioSourceManager.js`                               | `UIA_SYSTEM_AudioSourceManager_*`, `UIA_SYSTEM_VBS_AM_GetLastMode/SetLastMode`, `SelectEntertainment@HomeScreen`                                 | Last audio sources and source loss; see [Entertainment sources](#entertainment-sources)                                              |
| `connectedApps.js`                                    | `aharadio_dbus_InformAbout*`, `stitcher_dbus_InformAbout*`, `pandora_dbus_is_pandora_available_for_this_destination`, `UIA_SYSTEM_PopulateAlert` | Visibility and availability of the four phone items                                                                                  |
| `phoneLink.js`                                        | `UIA_SYSTEM_IsAudioNotConnected` -> `UIA_SYSTEM_JumpToNoDevice`                                                                                  | Phone connected = Bluetooth setting On and the phone link up                                                                         |
| `mediaInputs.js`                                      | none (the physical inputs: phone link and AUX socket)                                                                                            | Two booleans set from the control panel; the phone starts from `signals.phone.bluetoothConnected`                                    |
| `tuner.js`                                            | `svcjciradio.so` (D-Bus `com.jci.radio`) and `libjcimod_radio.so`                                                                                | Fake tuner; see [FM and AM radio](#fm-and-am-radio)                                                                                  |
| `discDrive.js`, `mediaLibrary.js`                     | the disc unit (`svcjcicd.so`)                                                                                                                    | Fake drive and the fixture library; see [CD](#cd)                                                                                    |
| `usbPorts.js`                                         | `svcjciusbmgr.so` (the two sockets), `usbms` and the RACE engine (the player), `StatusMenuUSBAudio`                                              | The two sockets, the fake sticks and the player                                                                                      |
| `usbBrowse.js`                                        | `usbms` (`BrowseContext`, `GetAlphabet`, `GetBrowseFolderInfo`) and the RACE database                                                            | The browse lists of a fixture volume                                                                                                 |
| `firmwareVersion.js`                                  | `/jci/version.ini`                                                                                                                               |                                                                                                                                      |
| `splashVideo.js`                                      | length of the boot video played by `splashplayer`                                                                                                | Reads the IVF file in `jci/resources`                                                                                                |
| `mmui/state/navigationState.js`                       | go-back stack in `libjciuiasystem.so` (`PushGoBackStack`)                                                                                        |                                                                                                                                      |

### Other

| Emulator file                                                    | Firmware counterpart                                                                     | Notes                                                                                                                       |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `vehicle/` (`tables.js`, `data/*.json`)                          | The tables of `svcjciblmsettings.so` and the `*_Installed` criteria of the UIA libraries | Profile loader and firmware tables, used through `vehicleState.js`; see its [data README](../server/vehicle/data/README.md) |
| `fixtures/`                                                      | none                                                                                     | Fake data (`_fake: true`) and its loader; see its [README](../server/fixtures/README.md)                                    |
| `mmui/controlPanel.js`, `client/host.*`, `client/panel/*`        | none                                                                                     | Emulator-only controls; the host page reloads the GUI frame when the control socket reports a restart                       |
| `client/ui-wayland.js`                                           | `waylandmanager.so`, `nativeguictrl`, `splashplayer`                                     | Boot and loop videos drawn in the browser                                                                                   |
| `client/ui-polyfills.html`                                       | Opera 12 environment                                                                     | Shims so the GUI runs in a current browser; the touch-screen cursor                                                         |
| `launcher/start-all.js`, `launcher/open-browser.js`, `logger.js` | the service manager (`sm`)                                                               | Launch and logging only                                                                                                     |
| `server/testing/`                                                | none                                                                                     | Test helpers; see [architecture](architecture.md#tests)                                                                     |

## Behaviour notes

### Event lookup

- `dispatcher.js` keeps one decision table per application: `uiaId` plus an `events` table, like the one table each `libjciuia<name>.so` has.
- The `Global.*` events of all modules are in the `common` table (`libjciuiacommon.so`).
  They are shared by all senders because the firmware picks the row by the focused context.
- Lookup order: the table of the sender, then `Global.*` in the common table, then `routing.js`.
  An unknown event is a warning and sends nothing.
- There is no rule "SelectXyz opens context Xyz".
- `routing.js` is data only, keyed by sender:
    - `handledBy`: another application's table answers the event.
    - `opensContext`: a cell of the sender's own table that opens a context the GUI has.
    - `notEmulated`: a user action without an application behind it, logged at info.
    - `ignored`: a report of the GUI that changes nothing, logged at debug.
- Each application declares its own dialogs (`dialogs`, `dialogAnswers`); `commonApp.js` finds the open one.

### Entertainment sources

- **Availability** (`statusMenu.js`):
    - FM is Available once its application exists and the tuner is ready.
    - AM and AUX are Available once their applications exist.
    - Aha, Pandora, Stitcher and Bluetooth audio follow the phone's audio profile and the destination and model (`connectedApps.js`).
      As in the firmware, the GUI is told Available at start.
    - CD is Available while a disc is ready (`discDrive.isAvailable()`) and gets `StatusMenuVisible` once the unit is configured.
- **Audio source manager** (`audioSourceManager.js`):
    - It keeps three slots (active, previous, broadcast) as `lastAudioSources` in the emulator state.
    - `activate` and `resume` need a registered source application.
      With none, Home > Entertainment still opens the list.
    - The boot `ctxtChg <app>/Idle` is sent for the applications the emulator has.
    - `sourceLost` is `notifyAppStatusUpdated` for a source that stopped.
      Reason User (a pulled stick, an ejected disc) activates the source before it (`activatePrevious`), with its screen when the lost application's screen is shown (`takeFocus`), else in the background.
    - Reason System (drive not ready, CD service stopped) starts a 30 s wait (`waitForReconnect`) with the dialogs `SourceReconnect` and `SourceReconnectFailed`.
      The emulator has no control that causes this; only the API and tests do.
    - Another source activated during the wait raises `SourceReconnectFailure` in `activate`; the same source is `SourceReconnectSuccess`.

### FM and AM radio

- `fmradioApp.js` (European first pass): NowPlaying, Tune, StationList, GenreList, Settings.
  Messages: `RadioTunerStatus`, `RegionInformation`, `SettingStatus`, `ScanStatus`, `MetaDataInformation`, `StationListStatusInfo`, `PtyStatus`.
  `radioCommon.js` builds the messages that FM and AM share.
- `amradioApp.js` (European first pass): NowPlaying, Tune, AutoMemory.
  Long wave plus medium wave grid, seek, scan, forced seek, TA button, Auto Memory update.
  Messages: `RadioTunerStatus` (no PI code), `RegionInformation`, `TAStatusInfo`, `ScanStatus`, `AutoMStatusInfo`.
  Over DBAPI it answers `AmAutoMemoryList` and `AmNowPlayingMetadata`.
- Not emulated, with a row in `routing.js` stating the reason: presets (favorites), HD, iTunes tagging, the Japanese lists and the traffic announcement dialogs.
- `tuner.js` keeps band, frequency, station, operation mode (the GUI's strings), scan flag and AF/REG/TA.
    - Seek and scan timings are in `tuner.config` (emulator choices).
    - The EU grid is the one of `Tuner4Ctrl.js`.
    - Band and frequencies (`radioBand`, `fmFreq`, `amFreq`) are emulator state, not user settings.
- `dbapi/radioPlugin.js` serves the fake stations of `fixtures/fm-stations.json`, paged by `index` and `limit` and filtered by genre, with the radio text and genre of the station received.
  Its error texts are the plugin's own (its error codes are not known).
  `FmAutoMemoryList` and the Japanese area presets are not answered.
- `dbapi/dbapiServer.js` replies in the `msgContent` envelope; a request that no plugin answers gets the `eCode`/`eStr` error reply.

### CD

- `cdApp.js`: the CD events and the messages `DiscType`, `OperationStatus`, `CurrentTrackPlayStatus`, `TotalTrackNumber`, `RepeatSetting`, `ShuffleSetting`, `UserSelection`, `ClearMetadata`, `TimedSbn_Notification`.
  The APPSDK `cd.GetFolderContents_Req` is in `appsdk/services.js`.
- `services/discDrive.js` is the disc unit: insert and eject cycle, playback clock, wind, scan, repeat, shuffle.
- A fresh disc switches the source (focus or background).
- An eject of the CD source (`EjectingDisc`) reports `StatusUpdateAudio(stopped, takeFocus, User)`: the previous source takes over at once, no dialog.
- The data disc (MP3 files in folders, `services/mediaLibrary.js` over `fixtures/media-library.json`) has the folder list, the tags on the Now Playing screen and the folder repeat and shuffle.
- Not emulated: the error dialogs and the DVD.

### USB audio

- `usbaudioApp.js`: the sources `usba` and `usbb`, the connection of the sticks, the Now Playing screen over `services/usbPorts.js`, and the list screens.
  List screens: root menu, songs, artists, albums, genres, playlists, folders.
  The native table rows covered are MenuUp, Browse\*, PlaySongIndex, SongList and SelectRootFolder.
- Messages: `TimedSbn_ConnectionStatus`, `DeviceSelected`, `FolderBrowsingPossible`, `MetadataBrowsingPossible`, `NowPlayingData`, `ObjectInfo`, `PlaybackStatus`, `PlayerState`, `CoverArt`, `RepeatShuffleStatus`, `ClearTrackMetadata`, `SendScreenTitle`, `SetSongsListIndex`, `BrowseArtistAlbumsInfo`.
- `usbPorts.js` keeps the two sockets and the fixed fake stick of each (the controls panel plugs it in or pulls it out; the `usbSockets` emulator state).
  Its player does play, pause, next, previous, seek, repeat, shuffle, the clock and the end of the list.
- `usbBrowse.js` builds the artist, album, genre, song, playlist and folder lists of a fixture volume: filters by `filterEnum` and ids, paging, the letter strip, the folder tree with its ids, and the playing list of a list.
- Not emulated: voice requests, More Like This, winding, the Apple devices.

### Aha, Stitcher and phone items

- `aharadioApp.js` and `phoneApp.js` (the shared factory, which also drives Stitcher):
    - SplashScreen on activation, then ErrorCondition (`{errorReason}`) after the connect times out.
    - When Aha is not in focus, the `TimedSbn_Error*` messages (ids 1802, 1804, 1822, 1828).
    - Reason User on source loss.
    - The emulator always answers "Aha not installed" (reason `AhaNotFound`).
    - Player and list events are `notEmulated`.
- `stitcherApp.js`: phone connected (Bluetooth On): Loading, then "Stitcher Not Found"; no phone: the system window "No Device Connected".
- `connectedApps.js` decides what a click does (activate, No Device window, alert).

### Settings

- User settings and emulator state are two files; one table gives defaults, sources, allowed values and reset groups.
- Resets are listed under [Settings resets](#settings-resets).
- Not modelled:
    - the registry itself and the NVRAM `nv-config`;
    - the car's ECUs (their defaults are unknown, so the reset values are the earlier emulator values);
    - the wipe of `/data` (paired phones, contacts, presets: the emulator has none);
    - the wipe and reboot of the unit, which are a restart of the GUI (see [Restart after a factory reset](#restart-after-a-factory-reset)).

## Cold start

| Step | Firmware                                                                                                                       | Emulator                                                                                                    |
| ---- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- |
| 1    | The base OS loops `LoopLogo.ivf` while the unit boots                                                                          | `client/ui-wayland.js` loops it; `GetStartupSettings` is answered after `coldStart.bootDelayMs`             |
| 2    | `GetStartupSettings`: MMUI starts the `tranlogo` service (`TranLogo.ivf`, 5 s), context `IntroAnimation`                       | `systemApp.js` sends `IntroAnimation`; the browser plays `TranLogo.ivf`; `TranLogoEnd.ivf` starts 1 s later |
| 3    | The service exits: `FinishIntroAnimation`, "HMI ready", state INIT → NORMAL, `NotifySystemStateChange`, event `ShowDisclaimer` | One timer with the length of `TranLogo.ivf`, then context `Disclaimer`                                      |
| 4    | Disclaimer: `DisposeIntroVideo`; Agree sends `Global.Yes` (rule A240), the 3.5 s timeout sends `Timeout` (A239)                | Both go to `HomeScreen`; `DisposeIntroVideo` hides `TranLogoEnd` in the browser                             |
| 5    | Leaving the context runs `ExitDisclaimer` and the GUI sends `NotifyDisclaimerEnd`                                              | Ignored by the server                                                                                       |

## Restart after a factory reset

Settings > System > Restore All Factory Settings (`SetAllToFactoryDefaults`). The durations are emulator choices:

| Step | Firmware                                                                                                                                                                                                                                                                   | Emulator                                                                                                                                                 |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Yes: `FactoryResetProgress` ("Restoring all settings", indeterminate meter, no counter: the message `SendFactoryResetProgress` is declared but nothing sends it); `svcjciblmsettings` resets the car's modules, creates `/data/perform_factory_reset`, asks for the reboot | `syssettingsApp.js` shows the progress screen for a fixed time; no counter                                                                               |
| 2    | `svcjciblmsystem.so` `FactoryReset`: emergency, audio off, board-reset thread, `NotifyShutdown` signal; the system application takes `IdleStandby` (priority 80, blank screen) and clears the back stack                                                                   | `system/IdleStandby` for a fixed time                                                                                                                    |
| 3    | Save, shutdown acknowledgements, `SM_Stop`, `NVRAM_Block_clear`, board reset; `init_cmu` wipes `/data`; the unit boots (the cold start above)                                                                                                                              | The user settings return to the defaults and are saved, `unitRestart.js` announces the restart on the control socket, `client/host.js` reloads the frame |

The GUI cannot be restarted from the server: on the car `_restartCMU` ends the GUI process through the
Opera plugin `guiManager`, which a browser does not have, and a closed GUI socket only makes the GUI
reconnect. So the host page sets the `src` of its GUI frame again (it never reads the frame), and the GUI
page loads and boots as on first open. Without a host page (the direct GUI URL) or without the control
socket the screen stays blank until the page is reloaded by hand.

## Settings resets

| GUI reset                                                | Firmware                                                                                      | Emulator                                                                                     |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| System > Restore All Factory Settings                    | group 1020, `FactoryResetTAU`, reboot, `rm -rf /data/*`                                       | `settings.resetAll()` after the restart screens; the user file becomes `{}`; the state stays |
| Display > Reset                                          | group 1000 (`RestoreRegistry` of the display nodes)                                           | `resetGroup('display')`                                                                      |
| Communication Settings > Reset                           | `BTHF`, `PB`, `BTECA`, `MSG` reset                                                            | not emulated (no such settings)                                                              |
| Vehicle: HUD, display information, Speed Limit/TSR       | groups 1006, 1025: registry restore, values pushed to the car                                 | `resetGroup('hud' / 'hudDisplayInfo' / 'sli')`                                               |
| Vehicle: Turn, Lighting, Door Lock, DRSS, SBS, FOW, LDWS | groups 1018, 1017, 1019, 1013, 1014, 1015, 1016: a "reset customize" request, the ECU answers | `resetGroup(...)` to the earlier emulator values (the car's own defaults are unknown)        |
| Maintenance screens > Reset                              | `VWM_SchMntResetRq`: the car's counter starts again                                           | no setting is written; the reported remaining values are the intervals                       |
| Eco Energy > Reset                                       | resets the fuel economy figures of the car                                                    | success message; the figures are fixed, nothing is stored                                    |

`server/mmui/resets.test.js` drives each of them through the dispatcher.

## Temperature warning

`temperatureService.js` polls every 5000 ms, the default of `--temperature_poll_interval` in
`svcjciblmsystem.so` (`sm.conf` does not override it). It sends `DisplayOverTemperature` and
opens the `SystemWarning` context. In the firmware this context closes only on OK
(`Global.Yes`, rule A245: Home) or on navigation events, never when the temperature drops.

The firmware polling reads `/sys/devices/virtual/thermal/thermal_zone0/temp` (SoC) and
compares it with `trip_point_0_temp - 3`; that path leads to a protective shutdown, not to
the dialog. The source of the display warning was not found in the dump, so the 85 °C and
80 °C thresholds and the 20–100 °C range are the emulator's own.

## Known differences from the firmware

- The Disclaimer ends at Home. The firmware returns to the last application (navigation,
  entertainment source, CarPlay and so on) by the rules of the `Timeout`/`Yes` cells.
- Only the cold start is simulated. `ShowQuickStartLoop`, ignition cycles and the other
  state-machine transitions are not.
- Entertainment: Home > Entertainment opens the source that played last, as the firmware does
  (`audioSourceManager.resume`). FM, AM, CD, USB A, USB B, AUX, Aha and Stitcher have applications; with the
  last source BT audio, which has no application, it opens the source before it, and with none the list of sources.
- FM radio: the tuner is fake. Seek, scan and tune times, the wrap at the ends of the band, the stations,
  their radio text and the start state of AF, REG and TA are the emulator's choice. The status-bar notification of a station change
  (`TimedSbn_StatusBarStationInfoAnalog`) is not sent.
- Priorities from `mmui_config.xml` (an incoming call or the camera covering the Disclaimer)
  are not modeled.
- Server timers and the browser video start independently, so they can differ by less than a
  second.

## HUD tab and Speed Limit Information

Both are decided by `libjciuiavehsettings.so` and implemented in `mmui/services/hudRules.js`
(read the values from the vehicle profile, see `docs/vehicle-configuration-reference.md`).
The firmware's "HUD type not received" (raw 3, profile `null`) behaves like `CHUD_mono` and sends
no `HudType` message.

HUD tab (`IsHudTab*`). The vehicle model is not used, despite the "J36" and "J78" in the names.

- No HUD installed: every HUD type lands on `syssettings/DisplayTab`, and the tab bar has 7 tabs instead of 8.
- HUD installed: `CHUD_mono` and `null` open `vehsettings/HUDTab`, `CHUD_color` opens `HUDTabJ36`,
  `WHUD_color` opens `HUDTabJ78`.
- Items: `HUDTab` has height, brightness control, brightness, navigation, open/close, reset. `HUDTabJ36`
  has height, brightness control, brightness, display information (navigation screen, reset),
  open/close, reset. `HUDTabJ78` adds rotation and shows display information as navigation signal,
  street information, reset.
- `IsHudTabJ36` and `IsHudTabJ78` ignore the tab number, so an intent for another tab (for example 5 or 14) with a colour HUD would open the J36 or J78 context.

Speed Limit Information context opened from the Safety tab (`IsOtherHUD`, `IsWHUD`). The rule reads the
HUD type without checking that a HUD is fitted:

- `TSR_New` and `TSR_Euro_NCAP` open `SLI_WHUD` for every HUD type.
- With `TSR_Default`: `CHUD_color` and `WHUD_color` open `SLI_WHUD`; `CHUD_mono` and `null` open nothing.
- Exception, and the only HUD rule that reads the model: `WHUD_color` in a `J78A` with `TSR_Disabled`
  and `TSR_Default` opens `SLI`.

Whether the Safety tab shows the entry is decided in the GUI (`getTrueCountsSafetyTab`). It is shown when
any of these holds:

1. HUD installed, navigation SD card on, region not `JP`, model `J78A` and type `WHUD_color`;
2. HUD installed, navigation SD card on, region not `JP`, a colour type and `TSR_Disabled`;
3. a colour type and `TSR_Enabled` (no HUD, SD card or region condition);
4. mode `TSR_New` or `TSR_Euro_NCAP`.

When the context is "none", none of the four holds, so the entry is hidden. The label is `TSR_System`
("Traffic Sign Recognition System") with mode `TSR_New` / `TSR_Euro_NCAP` (enabled only with
`TSR_Enabled`) or with `TSR_Enabled`, otherwise `SpeedLimitInformation` ("Speed Limit Warning"). Euro NCAP
has no sign on/off item. Trap: a no-HUD `J78A` with `WHUD_color` and TSR disabled selects `SLI`, but the
entry is hidden, so it cannot be opened.

## Reading the native decision tables

The libraries in `jci/mmui/uia` are ARM32 and not stripped. Each has the symbols
`UIA_<APP>_ContextMachine`, `_ColumnHeaders` (contexts), `_RowHeaders` (events),
`_UniqueCells` and `_CellLookupIndices`; context names come from `UIA_<APP>_ContextIdToStr`
and event names from `UIA_<APP>_StrToEventId`. Conditions and actions in a cell are function
names such as `UIA_SYSTEM_WasNavi`. Use them to check a behavior before changing the
emulator, and note the source (library, symbol) in the code comment, as `systemApp.js` and
`temperatureService.js` do.
