# Architecture

How the emulator is built, for contributors.
Which firmware component each file stands in for is in [NATIVE_MAP.md](NATIVE_MAP.md).

## Overview

The real GUI (`jci/gui`) runs unmodified in the browser.
Two Node.js processes replace everything below it:

| Process     | Entry point                                         | Job                                                                                  |
| ----------- | --------------------------------------------------- | ------------------------------------------------------------------------------------ |
| UI server   | [`server/ui-server.js`](../server/ui-server.js)     | Serves the host page, the GUI and `client/`; injects the polyfills into the GUI page |
| MMUI server | [`server/mmui-server.js`](../server/mmui-server.js) | Stands in for the head unit's native software: answers the GUI's WebSocket requests  |

[`server/launcher/start-all.js`](../server/launcher/start-all.js) (`npm start`) starts both, stops both on Ctrl+C and opens the browser.

The ports come from [`server/config/runtime.json`](../server/config/runtime.json).
`MZD_<NAME>_PORT` (for example `MZD_GUIIFM_PORT`) overrides one of the four WebSocket ports for a single run; `0` means any free port.

| Key                | Default | Used for                                                         |
| ------------------ | ------- | ---------------------------------------------------------------- |
| `uiPort`           | 8080    | HTTP: host page and firmware GUI                                 |
| `guiifmPort`       | 2700    | WebSocket: GUI context and focus (the main MMUI transport)       |
| `appsdkPort`       | 2800    | WebSocket: APPSDK requests                                       |
| `dbapiPort`        | 2766    | WebSocket: DBAPI requests                                        |
| `controlPort`      | 2900    | WebSocket: the emulator controls panel                           |
| `emulatorControls` | `true`  | Whether the MMUI server opens the control socket at all          |
| `vehicleProfile`   | not set | Optional name of the [vehicle profile](vehicle-configuration.md) |

The three GUI ports (2700, 2800, 2766) are fixed by the firmware GUI, so one browser can use one emulator instance at a time.

## Host page and GUI

- The host page (`/`, the same file as `/emulator/host.html`) holds the device frame and the controls panel.
- The firmware GUI runs unmodified in a same-origin iframe of the host page.
  The frame is a fixed 800x480 CSS pixel screen.
  The host can draw it wider or larger with a CSS transform on the frame element, to show the picture as a real panel stretches it (see [display panel](features.md#display-panel)); the GUI inside still sees 800x480.
- The server injects the polyfills and `ui-wayland.js` (boot video layers, `sendEventToMmui` wrapper) into the GUI document only.
- The panel lives only in the host page.
  It talks to the emulator through the control websocket (its port comes from `/emulator/runtime.json`) and never reaches into the frame.
- The host focuses the frame.
  When the head unit restarts (a factory reset) it loads the GUI page again by setting the frame's `src`; it never reads the frame.
- The keyboard reaches the GUI only while the frame has focus: click the screen, click the device frame, or press Escape in the panel.
- With `emulatorControls` off, the control socket is not opened and the panel shows that it is not connected.
- DevTools tip: the GUI's `framework` object lives in the iframe context.
  Switch the console context to the frame or use `frames[0].framework`.

### How patching works

`jci/` is a read-only firmware dump and is never modified on disk.
When `ui-server.js` serves `jci/gui/index.html`, it reads the file, inserts [`client/ui-polyfills.html`](../client/ui-polyfills.html) right before `</head>` and serves the combined HTML.
The polyfills file changes no GUI logic.
It loads `ui-wayland.js` and adds shims for the old browser APIs that the firmware's Presto-era JavaScript relies on, so the unmodified GUI runs in a modern browser.
Nothing from the emulator panel is injected into the GUI document.

`ui-server.js` serves only `jci/` (at `/jci/`), `client/` (at `/emulator/`), the fake cover art (at `/emulator/art/`) and the host page (at `/`).
Every other path, including server code, settings and `.git`, answers 404.

The GUI alone, without panel and frame, is at `/jci/gui/index.html`.
The server logs it as "GUI only (debugging)".

## `server/` layout

| Path                | Content                                                                                                                |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `mmui-server.js`    | MMUI/UIA transport entry point; starts the sockets, does not implement the applications                                |
| `ui-server.js`      | HTTP server (see above)                                                                                                |
| `launcher/`         | `start-all.js` and `open-browser.js`                                                                                   |
| `logger.js`         | One-line log format and levels                                                                                         |
| `config/`           | `runtime.json` and `profiles/` (the vehicle profiles)                                                                  |
| `data/`             | User settings and emulator state, written at run time, not in git                                                      |
| `dbapi/`, `appsdk/` | Answer the GUI's DBAPI and APPSDK requests; `plugins.js` and `services.js` list what they answer                       |
| `fixtures/`         | Fake data and its loader, see [its README](../server/fixtures/README.md)                                               |
| `vehicle/`          | Loads and checks the vehicle profile with the firmware tables, see [its data README](../server/vehicle/data/README.md) |
| `mmui/`             | The stand-in for the head unit's MMUI process (below)                                                                  |
| `testing/`          | Shared test helpers (below)                                                                                            |

`client/` (next to `server/`) holds what runs in the browser:

- `host.html`, `host.css`, `host.js`: the host page, device frame and focus.
- `display.js`: the panels the picture can be shown on and how wide each one draws it.
- `panel/`: the controls panel (HTML fragment, CSS, plain scripts).
- `ui-polyfills.html`: the compatibility shims injected into the GUI.
- `ui-wayland.js`: plays the boot videos.

### `server/mmui/`

- `uia/` has one handler per application, named after the firmware `uiaId` values from `jci/mmui/mmui_config.xml`.
    - System and settings: `system`, `syssettings`, `vehsettings`, `audiosettings`, `btpairing`, `netmgmt`, `sysupdate`, `schedmaint`, `ecoenergy`.
    - Entertainment: `fmradio`, `amradio`, `cd`, `usbaudio`, `auxin`, `aharadio`, `stitcher`.
    - Shared: `commonApp.js` (the `Global.*` events), `phoneApp.js` (Aha and Stitcher), `radioCommon.js` (FM and AM).
    - Each handler exports its `uiaId` and an `events` table.
- `dispatcher.js` builds one table per `uiaId` and looks an event up in the table of its sender.
- `routing.js` lists the events that one application sends and another one answers, or that have nothing behind them.
  An event in no table is logged as a warning and nothing is sent.
- `services/` holds what the firmware does in separate services:
    - Settings, vehicle state and the cold-start clock: `settings.js`, `settingsTable.js`, `vehicleState.js`, `startup.js`, `coldStart.js`, `clockOffset.js`, `unitRestart.js`.
    - Sources and their hardware: `audioSourceManager.js`, `statusMenu.js`, `tuner.js`, `discDrive.js`, `usbPorts.js`, `usbBrowse.js`, `mediaLibrary.js`, `mediaInputs.js`, `phoneLink.js`, `connectedApps.js`.
    - Rules and misc: `hudRules.js`, `temperatureService.js`, `firmwareVersion.js`, `splashVideo.js`.
- `state/` keeps the navigation (go-back) stack.
- `controlPanel.js` is the control socket for the panel.

## Tests

- Tests sit next to the code they test (`systemApp.test.js` beside `systemApp.js`).
- Shared helpers are in [`server/testing/`](../server/testing/):
    - `state.js`: `useCleanState()` puts the MMUI state back after every test.
    - `mockWs.js`: a fake GUI socket and queries on what it received.
    - `wsClient.js`: a real client for the servers.
    - `logs.js`: log lines as data.
    - `timers.js`: mock timers.
    - `vehicle.js`: vehicle profiles for tests, including an abstract J78A.
    - `guiContract.js`: what the GUI reads and sends per application.
      `assertSendMatches(ws.messages)` checks the server's messages against it, and `guiContract.jci.test.js` checks the table against `jci/gui`.
- The servers are tested in process on port 0, so `npm test` runs next to `npm start` and in parallel.
- User settings and emulator state go to a temporary directory in tests.

Some checks need the real firmware in `jci/`:

- The table bytes (`server/vehicle/data.test.js`) and the Region node are skipped without `jci/`, and the report says "SKIPPED: the firmware tree jci/ is not present".
- The tests of the firmware version, splash video, cold start and GUI file server read `jci/` too and fail without it.

Two environment variables exist only for process tests: `MZD_VEHICLE_PROFILES_DIR` (another folder of profiles) and `MZD_JCI_DIR` (another firmware tree).
The tests of `server/vehicle/` pass their folders as options and ignore both variables and `MZD_VEHICLE_PROFILE`.

Run everything with `npm run check` (Prettier, ESLint, tests).

## Logging

Each line is `time LEVEL scope message`.
The default level `info` shows what happens on the screen, not every message on the wire:

```text
19:54:00 INFO  screen        system/Disclaimer
19:54:08 INFO  setting       SetBrightness {"brightnessSetting":5}
19:54:10 OK    settings      saved timeFormat="24h"
19:54:15 INFO  temperature   Display too hot (92 C)
```

| Scope         | Meaning                                                    |
| ------------- | ---------------------------------------------------------- |
| `screen`      | a screen change                                            |
| `setting`     | a change made in the GUI                                   |
| `settings`    | the settings file being saved                              |
| `boot`        | the simulated start-up                                     |
| `temperature` | the display temperature service                            |
| `vehicle`     | the vehicle profile: region, model, start values, warnings |

`MZD_LOG_LEVEL` sets the level:

- `debug` also shows every event received and message sent (identical lines are collapsed into "repeated N more times").
- `warn` shows only warnings and errors.
- `error` shows only errors.

Under `node --test` the default is `warn`.
