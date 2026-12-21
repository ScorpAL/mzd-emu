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
   included in the repository, and the emulator does not start without it.

Expected structure:

```text
mzd-emu/
├── jci/          # firmware dump you add — the only thing not in the repo
├── server/
├── ...
```

## Running

```bash
npm start
```

This runs [`server/launcher/start-all.js`](server/launcher/start-all.js): both servers in one terminal, stopped together with Ctrl+C.
The console prints the address of the host page and opens <http://localhost:8080/> in your default browser.

The page shows the head unit screen with the emulator controls panel beside it.
Click the screen (or press Escape in the panel) to give the keyboard back to the GUI.
The **Display** choice under the screen draws the picture like a factory 7-inch or 8-inch panel or an aftermarket 1920x720 widescreen one does; see [display panel](docs/features.md#display-panel).

<http://localhost:8080/jci/gui/index.html> serves the firmware GUI alone, without panel and device frame. It is meant for debugging.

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

The keyboard works only while the GUI has focus: click the screen, or press Escape in the panel.

## Configuration

Three independent layers, each for a different concern.

**Ports.** [`server/config/runtime.json`](server/config/runtime.json) holds the local ports (`uiPort` 8080, `guiifmPort` 2700, `appsdkPort` 2800, `dbapiPort` 2766, `controlPort` 2900), `emulatorControls` and the optional `vehicleProfile`.
Edit it and restart. `MZD_<NAME>_PORT` overrides one WebSocket port for a single run.
Details: [architecture](docs/architecture.md#overview).

**Vehicle profile.** The virtual car is one JSON file in [`server/config/profiles/`](server/config/profiles/).
It is fixed vehicle identity (model, market, equipment, HUD, Bose), not something the driver changes in the GUI.
The shipped [`default.json`](server/config/profiles/default.json) is a European J72A.
To simulate another car, copy it, edit the copy and start with `MZD_VEHICLE_PROFILE=<name> npm start` or set `"vehicleProfile"` in `runtime.json`.
See [vehicle configuration](docs/vehicle-configuration.md).

**User settings.** What you change in the GUI (language, units, brightness, audio levels, ...) is saved in `server/data/user-settings.json` and survives a restart.
Disc and USB sockets, the last audio source and radio stations are kept in `server/data/emulator-state.json`.
Neither file is in git; delete them to reset by hand.
See [user settings](docs/features.md#user-settings-and-emulator-state).

## Documentation

| Document                                                                           | For                                                    |
| ---------------------------------------------------------------------------------- | ------------------------------------------------------ |
| [docs/features.md](docs/features.md)                                               | What works and what does not, user settings, panel     |
| [docs/vehicle-configuration.md](docs/vehicle-configuration.md)                     | Describing your own car in a profile (guide)           |
| [docs/vehicle-configuration-reference.md](docs/vehicle-configuration-reference.md) | Profile schema, model codes, equipment, firmware rules |
| [docs/architecture.md](docs/architecture.md)                                       | How the servers, host page and tests are built         |
| [docs/NATIVE_MAP.md](docs/NATIVE_MAP.md)                                           | Which emulator file replaces which firmware component  |
| [server/fixtures/README.md](server/fixtures/README.md)                             | The fake data (stations, discs, sticks)                |
| [server/vehicle/data/README.md](server/vehicle/data/README.md)                     | The firmware tables behind the vehicle profile         |

## Development

```bash
npm run check   # Prettier, ESLint and the tests
```

Single steps: `npm run format`, `npm run format:check`, `npm run lint`, `npm test`.
Some tests need the `jci/` dump; see [architecture](docs/architecture.md#tests).
Both servers print their logs to the console; see [logging](docs/architecture.md#logging).

## Disclaimer

This is an unofficial, community-developed emulator created for
interoperability, research, and learning purposes. It is not affiliated
with, endorsed by, sponsored by, or in any way associated with Mazda Motor
Corporation, Visteon, or any of their subsidiaries or affiliates. "Mazda",
"Mazda Connect", and any other trademarks mentioned are used only
descriptively, to identify the hardware/software this project is compatible
with — no trademark rights are claimed.

T
