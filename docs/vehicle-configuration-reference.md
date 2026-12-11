# Vehicle configuration: reference

Complete reference for the vehicle profile: the schema, the model codes, the equipment items, the warnings, and how the real car configures the head unit.
The task-oriented guide is [vehicle-configuration.md](vehicle-configuration.md).

The firmware tables themselves are data, not prose.
They are in `server/vehicle/data/*.json` (see the [data README](../server/vehicle/data/README.md)), every row with its address in the firmware library, and `server/vehicle/tables.js` applies them.

Everything about the car describes firmware 74.00.324 (`JCI_SW_VER_PATCH="A"`, flavour `cmu150_EU`).
The facts come from a static analysis of `jci/`.
Confidence tags in the firmware sections:

- **[H]** read from a table or from code.
- **[M]** inferred from strings or partial code.
- **[L]** a guess.

## Contents

- [Profile schema](#profile-schema)
- [Model codes](#model-codes)
- [Equipment items](#equipment-items)
- [Warnings and errors](#warnings-and-errors)
- [Profile selection](#profile-selection)
- [Glossary](#glossary)
- [How the real car configures the head unit](#how-the-real-car-configures-the-head-unit) and the sections after it

## Profile schema

A profile is one JSON object.
Names are camelCase.
Choices use the firmware's own names, spelling must match exactly (the error lists the allowed names), and yes/no fields are `true` or `false`.
No field is required.
A field left out takes its start value, the one the firmware uses before anything reports; it never comes from `default.json`.

Top level keys: `name`, `description`, `car`, `equipment`, `signals`, `headUnit`.
The region (`Region_Europe`, ...) is not a profile field.
It belongs to the firmware image and is read from `jci/settings/configurations/maz_cmu-root.xml` in the `jci/` tree you supply.
If it cannot be read, the emulator does not start.
The region changes the language list, the Clock tab items and the speed limit entry.

### Profile, car and equipment

| Field                                       | Allowed values                                                                                                                                  | If left out                        | What it changes                                                                                    |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------- |
| `name`, `description`                       | text                                                                                                                                            | the file name, empty               | the log only                                                                                       |
| `car.model`                                 | a [model code](#model-codes)                                                                                                                    | `J36`                              | maintenance pictures and lists, Eco screens, the Sound tab of the J03 family, one speed limit rule |
| `car.destination`                           | `JP` Japan, `NA` North America, `EU` Europe, `CT` China and Taiwan, `4A`, `MX` Mexico, `CA` Canada                                              | `EU`                               | few screens; `CA` with `J03G` hides the Stitcher entry                                             |
| `car.steeringWheel`                         | `LHD`, `RHD`                                                                                                                                    | `LHD`                              | nothing visible                                                                                    |
| `car.micType`, `car.dspMic`, `car.roofType` | numbers 0..2, 0..1, 0..3                                                                                                                        | 0                                  | which audio tuning file the firmware picks; no visible effect                                      |
| `car.raw`                                   | raw car numbers: `vehicleType`, `brand`, `vehiclePic`, `cmuType`, `destinationCode`, `canada`, `mexico`, `brazil` (ranges in `raw-inputs.json`) | derived from model and destination | testers only; must agree with the readable names                                                   |
| `equipment`                                 | a list of [equipment items](#equipment-items), each at most once                                                                                | nothing fitted                     | the entries of the Vehicle and Safety tabs                                                         |

### Signals

Values the car's control units report while it runs.

| Field                                                                                                                        | Allowed values                                             | If left out               | What it changes                                                            |
| ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------- | -------------------------------------------------------------------------- |
| `signals.hud.installed`                                                                                                      | `true`, `false`                                            | `false`                   | whether there is a HUD tab                                                 |
| `signals.hud.type`                                                                                                           | `null`, `CHUD_mono`, `CHUD_color`, `WHUD_color`            | `null` (nothing received) | which HUD tab opens; the speed limit entry                                 |
| `signals.tsr.status`                                                                                                         | `TSR_Disabled`, `TSR_Enabled`                              | `TSR_Disabled`            | speed limit entry label and texts                                          |
| `signals.tsr.mode`                                                                                                           | `TSR_Default`, `TSR_New`, `TSR_Euro_NCAP`                  | `TSR_Default`             | speed limit screen and list                                                |
| `signals.cdDvdUnit.dvdConfigStatus`                                                                                          | `DVD_NOT_EQUIPPED`, `DVD_EQUIPPED`, `DEVICE_NOT_CONNECTED` | `DEVICE_NOT_CONNECTED`    | whether the CD item exists; see [CD/DVD unit](#cddvd-unit)                 |
| `signals.newBsm`                                                                                                             | `true`, `false`                                            | `false`                   | with `BSM`: "BSM System" screen instead of the buzzer volume row           |
| `signals.bose`                                                                                                               | `true`, `false`                                            | `false`                   | Sound tab: "Center Point" / "Audio Pilot" with Bose, "Auto Volume" without |
| `signals.units.distanceSelectable`, `.temperatureSelectable`                                                                 | `true`, `false`                                            | `true`                    | whether the km / miles and C / F rows are shown                            |
| `signals.ignition`                                                                                                           | `true`, `false`                                            | `true` (always reported)  | `false` disables the Vehicle, Safety and HUD lists                         |
| `signals.phone.bluetoothConnected`, `.carPlayConnected`, `.carPlaySettings`, `.androidAutoConnected`, `.androidAutoSettings` | `true`, `false`                                            | `false`                   | the connected phone: Bluetooth list, CarPlay and Android Auto rows         |

### Head unit

The head unit itself, not the car.

| Field                         | Allowed values     | If left out | What it changes                                                                                              |
| ----------------------------- | ------------------ | ----------- | ------------------------------------------------------------------------------------------------------------ |
| `headUnit.carPlayAndroidAuto` | `true`, `false`    | `false`     | CarPlay and Android Auto rows of the Devices tab and their entries                                           |
| `headUnit.usbHubScheme`       | `0`, `1`, `2`, `4` | not used    | the raw alternative to the line above (`4` is `true`; `0`, `1`, `2` behave as `false`); write one of the two |
| `headUnit.wirelessCarPlay`    | `true`, `false`    | `false`     | wireless CarPlay row; only with `carPlayAndroidAuto` `true`                                                  |
| `headUnit.navigationCard`     | `true`, `false`    | `false`     | navigation items; part of the speed limit entry rule                                                         |

The shipped profile uses 24 equipment items and `DVD_NOT_EQUIPPED`.

## Model codes

`car.model` is the Mazda project code of the car, not a marketing name and not the head unit model.
On a real car it is the registry value `Vehicle/VehicleModelType`, also in the debug log line `model_type = %d`.

Allowed: `J36`, `J03A`, `J03K`, `J03J`, `J03E`, `J03G`, `J71`, `J53`, `J12A`, `J12F`, `J78A`, `J36IPM`, `J72A`, `Undefined`.

| Your car                             | Code   | Source                                        |
| ------------------------------------ | ------ | --------------------------------------------- |
| Mazda CX-5, 2nd generation (2017 on) | `J72A` | confirmed by the export of a real car         |
| Mazda CX-9, 2nd generation           | `J78A` | unverified: a community list of project codes |
| Mazda MX-5 (ND)                      | `J12A` | unverified: the same list                     |
| Mazda2 / Demio (4th generation)      | `J03A` | unverified: the same list                     |
| Mazda6 / Atenza (3rd generation)     | `J71`  | unverified: the same list (listed as J71E)    |

The list is [User:KA467/Mazda project codes](https://en.wikipedia.org/wiki/User:KA467/Mazda_project_codes); the firmware confirms none of these names.
The full table is `server/vehicle/data/model.json`.
If you do not know the code, leave `car.model` out: the head unit then shows `J36`, what it computes before the car answers.

## Equipment items

A list of item names, each at most once.
A listed item is fitted, any other item is not.
There are 38 items.
The groups follow the tab of the GUI where the entry appears; the names in quotes are GUI texts.

| Group                                   | Items                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Safety tab, i-ACTIVSENSE driving assist | `DRSS` "Distance Recognition Support System", `SBS` "Smart Brake Support", `SCBS` or `SCBS_J36IPM` "Smart City Brake Support" (two variants of one entry, at most one), `FOW` "Forward Obstruction Warning", `RVM` rear vehicle monitoring, `BSM` blind spot monitoring, `LDW` "Lane Departure Warning System", `LDWSSound` warning sound type, `LAS` "Lane-keep Assist System", `MRCC` "Mazda Radar Cruise Control", `DA` "Driver Attention Alert" |
| Safety tab, parking and view            | `ParkingSensor` parking sensors, `TVM` 360-degree view monitor (with `TVM` the car does not report the parking sensor setting)                                                                                                                                                                                                                                                                                                                      |
| Vehicle tab, lighting                   | `AHBC` "Adaptive LED Headlights", `HBC` "High Beam Control", `AFS` adaptive front lighting, `DRL` "Daytime Running Lights", `HeadlightAutoSensitivity`, `HeadlightON` headlight on warning, `HeadOffTimer` "Headlight Off Timer", `CHLT` "Coming Home Light", `LHL` "Leaving Home Light", `ILB` interior light brightness, `LightTimeoutDoorOpen`, `LightTimeoutDoorClosed` "Interior Light Timeout"                                                |
| Vehicle tab, doors, signals and wipers  | `AutoDoorLockAT`, `AutoDoorLockAT6`, `AutoDoorLockMT` auto door lock lists (the GUI shows the first fitted of `AT6`, `AT`, `MT`), `AutoDoorRelock` "Auto Relock Time", `UnlockMode`, `WalkAway` "Walk Away Lock", `BuzzerAnswerback` lock beep, `HandsFreeLiftgate`, `ThreeFlash` "3-Flash Turn Signal", `TurnSignalVolume`, `SpeedAlarm` "Speed Alarm", `AutoWiper` "Rain Sensing Wiper"                                                           |

Not equipment: the HUD, the unit rows, the speed limit entry, Bose and the newer blind spot monitor are in `signals`; CarPlay, Android Auto and the navigation card are in `headUnit`.

Items that the car decides with one shared configuration code (for example `DRSS`, `SBS`, `FOW`) can only be combined as that code allows.
An impossible combination is an error that lists the possible sets.
See [Installed flags](#installed-flags).

## Warnings and errors

A profile with an error does not start; the log lists every error at once and nothing is fixed silently.
Unknown keys and wrong spellings are errors with a message that lists the allowed keys (no case folding).

Warnings do not stop the start:

- a raw destination that reaches the GUI as `UNKNOWN`;
- a HUD type (any type) with `hud.installed` false, because a car without a HUD reports no type;
- a missing audio tuning row (see [Audio tuning file](#audio-tuning-file-dsp));
- `wirelessCarPlay` without hub scheme 4;
- `newBsm` without `BSM`;
- `dvdConfigStatus` `DVD_EQUIPPED`, because the DVD player is not emulated;
- a raw-only model.

## Profile selection

The profile is chosen by `MZD_VEHICLE_PROFILE`, then `vehicleProfile` in `server/config/runtime.json`, then `default`.
The name is the file name in `server/config/profiles/` without `.json`, never a path.
A profile has no version field.
One profile ships: `profiles/default.json`.
The abstract J78A example is a test fixture (`server/testing/vehicle.js`).

## Glossary

| Term | Meaning                                                                                      |
| ---- | -------------------------------------------------------------------------------------------- |
| CMU  | Connectivity Master Unit, the head unit                                                      |
| HUD  | head-up display; `CHUD` is the combiner kind (small glass panel), `WHUD` the windshield kind |
| TSR  | traffic sign recognition, the camera reads speed limit signs                                 |
| SLI  | Speed Limit Information, the screen behind the speed limit entry of the Safety tab           |
| BSM  | blind spot monitoring (warning lamps in the mirrors)                                         |
| DSP  | the audio tuning file chosen for model, amplifier, microphone and roof                       |
| GCC  | the car's configuration blocks that carry vehicle type, destination and driver-assist codes  |
| ECU  | electronic control unit of the car                                                           |
| VBS  | vehicle bus service of the head unit                                                         |
| UIA  | the head unit library that builds the GUI messages of one application                        |

## How the real car configures the head unit

### The chain

```
Control units (ECUs) on CAN
   │  CAN frames
VIP microcontroller          relays the bus to the main CPU; the main CPU never sees raw CAN frames
   │  VIP protocol (internal ids, not CAN ids)
svcjcivbs.so (VBS)           vehicle bus service: libjcimod_can.so decodes, libjcimod_settings.so keeps the last value
   │  D-Bus com.jci.vbs.settings: Get* methods and change signals
svcjciblmsettings.so         settings service: computes derived values, caches many of them in the registry
   │  registry /data/com/jci/cpp/settings/*.bin (+ a few NVRAM copies)
libjciuia*.so (UIA)          syssettings, vehsettings, audiosettings ... build the GUI messages
   │  JSON over the GUI socket
jci/gui                      the HTML GUI; keeps the values for its lifetime
```

[H] for the chain. The GUI receives messages built partly from the settings cache and partly from live bus
values:

- **Cached** (registry default, value of the last drive at boot, replaced when the car answers): model
  inputs, destination, units, TSR mode, the two equipment masks `VehicleStatus` / `VehicleStatus2`.
- **Not cached on the GUI path**: HUD installed and type, TSR status, Bose and ignition. The UIA starts from
  its own initial values (HUD 0 / type 3, TSR status 0, nothing sent) and asks the bus. The registry has a
  `Hud_Type` key, but the UIA does not read it; no UIA reads the Bose registry key.
- **Equipment flags**: at GUI start the UIA replays the cached masks **only when the ignition state it has
  stored is not 4 or 5**. With 4 or 5 it reads the masks without sending them and sends the live answers of
  `VBS_Get_Config` instead. Live notifications of most flags reach the GUI without updating the cached masks
  (`Blm_Get_VehicleStatus` in `libjciuiavehsettings.so`). `CHLT`, `LHL`, `AutoDoorLockAT6` and `DA` are
  never replayed from the cache.

### Five kinds of value

1. **Firmware image**: the `Region`, a root registry key in `jci/settings/configurations/maz_cmu-root.xml`.
   Nothing in the firmware writes it [H]. Not in the profile.
2. **Fixed per car** ("as-built" GCC Config Management blocks `BF01`..`BF11`, `C000`, `C103`): vehicle type,
   brand, vehicle picture, CMU type, destination with its Mexico and Brazil modifiers, steering wheel side,
   microphone and roof codes. Profile section `car`. The Canada modifier is not a GCC value but CMU control
   type 23, from the instrument cluster [H].
3. **Equipment bit masks**: every `*_Installed` flag except `Hud_Installed` and `ParkingSensor_Installed`,
   from answers of the body, cluster, keyless, lighting, parking and camera ECUs or from GCC type codes,
   cached in the two registry masks. Profile section `equipment`.
4. **Live signals**: HUD fitted and type, TSR status and mode, newer blind spot monitor, Bose amplifier,
   whether the unit rows are selectable, ignition. Most are constant for one car. Profile section `signals`.
5. **Head-unit hardware state**: CarPlay / Android Auto availability (USB hub scheme), wireless CarPlay
   (board generation), navigation SD card. Not vehicle configuration. Profile section `headUnit`.

`steeringWheel` is in `car`: GCC type 4 from block `C103`, delivered with the model inputs, not a running
signal [H].

## Derived values

The firmware derives three values from the raw data; the emulator computes them with the same tables.
Each table is scanned in order and the first matching row wins; `"*"` in the data files is the wildcard
(`-1` in the firmware). A raw `-1` is not a wildcard, it matches only a wildcard row.

### Model

`BLM_SETTINGS_ConvertVehicleModelTypeFromVBSToSettings` in `svcjciblmsettings.so` turns vehicle type, brand,
vehicle picture and CMU type into `VehicleModelType` (a 28-row table, a 16-value enum). Data: `model.json`
(`rows`, `enum`, `cmuConfigRule`, `noMatch`). Example: vehicle type 3, brand 7, picture 1, CMU type 3
gives 3 `J03K`. The readable name a profile uses (`car.model`) expands to the first row that produces it,
a wildcard column taking the registry default from `raw-inputs.json`; the validator checks that the
expansion gives the name back.

- `J03F` (6) and `J03W` (8) exist in the enum, in the GUI code and in the DSP table, but no row produces
  them, so a profile cannot ask for them. `J72A` is 15, above the registry maximum of 14; whether the
  settings layer enforces that was not verified [M]. The emulator accepts it because it is computed by the
  firmware's table, not typed.
- No match gives 0 `Undefined`, which the UIA sends as `J36`. The GUI's own 20 s fallback uses the bare
  string `"J36"`, which matches no model check at all. With the registry defaults the result is J36 (row 1),
  so a new head unit shows J36 until the car answers.
- `cmuConfig` is forced to 1 when `cmuType` is above 3 or -1, whatever the row says; with no match it keeps
  its previous value. It is persisted as registry `CMUConfig_OldNew` (the persistence handler was not
  analysed [M]); syssettings sends that key as `VehicleConfigData` (`Old`/`New`; that 1 means `New` is [M]).
  The system application uses it for the vehicle status monitor icon.

### Destination

`BLM_SETTINGS_PrioritizeAndSetDestination` (23 rows and a terminator) combines the destination code with
the Canada, Mexico and Brazil flags and overwrites the stored destination. Data: `destination.json`
(`rows`, `enum` with the GUI strings, `unknownGuiString`). Effective rules: in the NA family (codes 2, 10, 12) Mexico 1 gives MX, else Canada 1 gives CA, else NA, and Brazil is ignored; in the 4A family (9, 11)
Brazil 1 gives BR, else 4A; all other listed codes stay as they are.

- A code that matches no row (0, 13..255, or a modifier other than 0/1 on a row that tests it) is left as
  written: the GCC type-0 handler has already stored the raw code (unless the registry layer enforces
  1..12, not verified [M]).
- The GUI receives only `JP`, `NA`, `EU`, `CT`, `4A`, `MX` and `CA` after `SETTINGS_Destination_`. Values
  4, 5, 6, 7 (UK, AU, RHD, LHD), 11 (BR) and anything outside 1..12 reach it as
  `UNKNOWN UIA_SYSSETTINGS_Destination`, and 8 ChinaTaiwan is sent as `CT`. So `car.destination` accepts
  exactly those seven names; the other values exist only as `car.raw` numbers and give a warning. The GUI
  code compares only `JP`, `NA`, `EU`, `MX` and `CA` [H].
- The function can move a car back: a stored 12 with the Canada flag changed to 0 gives 2, through the
  Canada change notification. At start-up a Canada value other than 1 is not written, so a persisted 1
  stays [H]. The region is not an input of the function.

### Region

Root registry key `com/jci/maz/cmu/Region` (S16): `<Node key="Region" data="S16" value="1"/>`, comment
`Region: 1-EU, 2-NA, 3-4A, 4-ChinaTaiwan, 5-JP` [H]. `libjcisettings_client.so` exports
`SETTINGS_Client_ExtSet_Region`, but nothing in the extracted firmware calls it, so no firmware path changes
the region at run time [H for this tree]. About 30 services and UIAs read it; the GUI gets it as `Region`
and needs it for `InitGui`. A firmware update with another flavour does not keep the settings, so a car's
region is the one of the image it was flashed with. Data: `region.json` (enum and GUI strings).

The emulator reads the `value` of that node from the `jci/` tree the user supplies; there is no profile
field. A missing file or node, or a value outside 0..5, stops the start. The firmware names its flavours
(`cmu150_EU`, `cmu150_NA`, `cmu150_JP`, `cmu150_ADR`, `cmu150_CHN`, ... in `audioconfigupdate.sh`), but no
table links a flavour to a region value; `JCI_SW_FLAVOR` in `jci/version.ini` is read only by shell scripts.
Only `cmu150_EU` with value 1 is confirmed; NA 2 and JP 5 follow from the names [M]; ADR and CHN are
guesses [L].

### Audio tuning file (DSP)

`UpdateSymLinkForDSPConfiguration` picks the file that `/data/dsp.xml` links to from the model, the
amplifier, `dspMic`, `micType` and `roofType` (61 rows, 42 file names under `/jci/dsp/`). Data: `dsp.json`
(`rows`, `files`, `vehiclePicOverride`, `missingFileFallbackIndex`, `noMatch`). Example: `J36`, Bose,
`dspMic` 0, `micType` 1 gives `dsp_hoshiden_J36-Bose.xml`.

- The model must match exactly. After the match the two `J72A` "hoshiden" files are replaced by their
  `J72K` variants when `vehiclePic` is 1. If the chosen file is missing, `dsp_J36A-Bose.xml` is used.
- Meaning of the codes: `dspMic` 1 with `micType` 0 gives the "Array" files, `micType` 1 the "hoshiden"
  files, `micType` 2 with `dspMic` 1 the "Array2" files. `roofType` allows 0..3, but only `J12A` rows test it
  (0 soft top, 1 hard top). `BoseAvailable` carries the raw amplifier byte; the GUI treats 0 as no Bose
  and anything else as Bose, but only 0 and 1 match rows.
- `Undefined` has no row. `J72A` and `J78A` have no row for the registry defaults (dspMic 0, micType 0,
  roofType 0), so a profile for them sets `micType` 1 (or `dspMic` with `micType` for an "Array" row).
- No row matches: the firmware leaves `/data/dsp.xml` as it was. On a new unit that is
  `dsp_J36A-Default.xml`, created by `jci/scripts/dsp-config.sh`; the emulator reports that link and writes
  a warning that names the field to set.

## Installed flags

41 flags from `libjciuiavehsettings.so`, `libjciuiasyssettings.so` and `libjcimod_settings.so` [H]. Data:
`flags.json` has, for each item, the GUI message, the mask and bit (`VehicleStatus` or `VehicleStatus2`),
the VBS type, the criterion, the shared input and whether the cached mask is replayed at GUI start; also the
registry mask defaults (`masks`), `signalFlags` for the flags that are not equipment items, and
`combinationFamilies`. The profile name of an item is the GUI message without `_Installed`. The criteria of
the **query** path (`VBS_SETTINGS_GetVehicleSetting`) are:

- `ecuCustomizeByte`: the ECU's customize-status byte is 1..254. 0 (never received) and 0xFF mean "not
  installed".
- `gccTypeCode`: a type code from a GCC configuration block is in a listed set (for example `HBC` is
  installed for FSC types 2, 3, 5, 8, 9, 12).
- `clusterFlag`: an instrument-cluster control value is anything but 1 (the two unit rows).
- `dedicated`: its own source, see below.

The live notification paths differ: most customize-status notifications send `byte != 0` (so 0xFF counts
as installed there; CHLT, LHL and AutoDoorLockAT6 keep 1..254), and the CMU-control notification for the
unit flags sends 1 only for value 0 (2..254 give 0, 255 is ignored). No `*_Installed` flag depends on the
destination [H].

- **Shared inputs.** Several items are decided by one firmware input: GCC PCS MRCC Types (`DRSS`, `SBS`,
  `FOW`), GCC FSC Types (`LDW`, `HBC`, `AHBC`, `LAS`, `MRCC`), GCC LKA Types (`LAS`, `MRCC`), and one type
  each for `RVM`, `BSM`, `SCBS` and `HandsFreeLiftgate`. The RBCM, SSU, HEC and PSM customize-status
  bytes are independent per item. So the profile accepts any combination of the customize-status items,
  and for the two GCC families only the combinations one code (or one FSC and LKA pair) can give; an
  impossible set is an error that lists the possible sets. Example: `DRSS` and `SBS` without `FOW` is
  PCS/MRCC code 7 or 11; `FOW` alone is 5 or 9. The sets are derived from the criteria in `flags.json`.
- **SCBS** appears twice: the `VehicleStatus` bit 0x400000 is only read, never written; the live value is
  the raw ICA type code (not a boolean), cached as `VehicleStatus2` bits 0x40 / 0x80 (raw 2,3,6..255 and
  4,5; 0 and 1 neither). The profile items are `SCBS` and `SCBS_J36IPM`, named after the GUI entries.
- **TVM** comes from the view-system status (2 means installed) and is never cleared once set.
  **ParkingSensor_Installed** comes only from the backup-camera service: status 1 sends `Installed`, 0 sends
  `NOTInstalled`, others nothing. The registry value `ParkingSensor` (1..2, default 1) is the user's setting
  and goes out as a different message, `GetParkingSensor`, which is not sent while TVM is installed [H].
- **Hud_Installed** comes from CMU control type 13 and is not in the masks.
- **Door locks.** `AutoDoorLockAT`, `AutoDoorLockMT` and `AutoDoorLockAT6` are three independent RBCM bytes.
  The firmware queries MT only after AT answered "not installed" and replays MT from the cache only when the
  AT bit is clear, but the RBCM notification sends each byte on its own, so any combination can reach the
  GUI. The GUI shows one door lock list, by priority AT6, then AT, then MT (`vehsettingsApp.js`).
- **NewBSM_Support** is not an `*_Installed` flag; it is `signals.newBsm`.

## Signals

Data: `signals.json` (HUD type and installed, TSR status and mode, steering wheel: raw values, names, GUI
strings).

- **HUD installed** (CMU control type 13): 0 or 1, values above 1 are ignored; start value 0. **HUD type**
  (CMU control type 26): 0 `CHUD_mono`, 1 `CHUD_color`, 2 `WHUD_color`; other values send nothing. The start
  value is 3 ("not received"): no `HudType` message, and the GUI keeps `Default`. The profile writes it as
  `null`.
- **TSR** has two numberings, the raw CAN value (0x35F) and the UIA enum [H]. Status: 0 `TSR_Disabled`,
  1 `TSR_Enabled`, other raw values send nothing. Mode: raw 1 `TSR_New`, raw 2 `TSR_Euro_NCAP`; raw 0 and
  3..255 are sent as `UNKNOWN UIA_TSR_Mode` on every update, which the GUI turns into `TSR_Default` (a name
  that exists only in the GUI code). Start values: status 0, mode 0. The registry keeps `TSR_Feature_Mode`
  (0..3), so the last mode survives a reboot; raw 3 has no meaning anywhere. No firmware table derives
  TSR from region, destination or model.
- **Units**: the values are user settings shared with the cluster (distance via CMU control type 1,
  temperature via type 3; registry `SystemSettings/UnitsDistance` and `UnitsTemperature`, default 1,
  range 1..2). The profile only says whether the unit rows are selectable.
- **Steering wheel**: GCC type 4 (block `C103`): raw 1 LHD, 2 RHD; registry `Vehicle/LhdRhd` default 1; GUI
  message `SteeringWheelLoc` 0 LHD, 1 RHD. It also selects `/etc/asound.conf.LHD` or `.RHD`. No GUI code
  reads the message [H].
- **Newer blind spot monitor** (`signals.newBsm`) [H]: the GUI message `NewBSM_Support` (0/1) is a
  capability report. Live source: VBS setting 43, a byte of the instrument cluster's (HEC) partial
  customize-status frame, sent as `byte != 0`. Cached source: registry `RVMGroup/BSM_System` (U8 0..2,
  default 0): 0 sends `NewBSM_Support` 0; 1 sends 1 and `BSMSystem_Status` Off; 2 sends 1 and
  `BSMSystem_Status` On. The same key holds the driver's on/off choice. With `BSM_Installed` 1,
  `NewBSM_Support` 1 shows the "BSM System" screen and hides the BSM buzzer volume row; 0, or no message
  yet, shows the volume row. Without `BSM_Installed` neither shows.
- **Ignition**: `IgnitionStatus` is 1 when the raw ignition byte is 4, 5 or 8, else 0 (the names of these
  values are not resolved [M]). The raw byte starts at 0 and nothing is sent before the body control module
  answers. The GUI's `_ignitionStatus` starts at 1, but its `_delayStatus` starts "disabled" and only
  `IgnitionStatus` 1 plus a 2 s timer enables the Vehicle, Safety and HUD lists [H]. The emulated car always
  answers (emulator-only choice): `true` sends 1, `false` sends 0, left out means `true`; with 0 the GUI
  disables the lists.
- **Phone**: Bluetooth audio, CarPlay and Android Auto connection and settings states all start off [H];
  they are On only while a known phone is connected.
- **Navigation**: state 2 is available (On / Available); 0, 1, 3, 4, 5 are not. The state starts at 1 and
  becomes 2 only after the navigation software has accepted an inserted card [H].

## CarPlay and Android Auto hub schemes

The scheme is detected, not configured: `svcjciusbmgr.so` (`InitScheme`) matches the USB hub chips it finds
(vendor, product, class, bus) against a 10-row table and starts at 0 until the first enumeration [H]. The
firmware names the results 0 "undefined", 1 "Desay MY14", 2 "Desay MY15", 4 "Clarion MY15"
(`UsbMgrHubSchemeToString`); **3 is never produced**, it exists only as a branch in the consumers [H].
Which head unit boards carry which chips is not in the firmware. Data: `hardware.json` (`hubSchemes`,
`neverProduced`, `statusMenuVisible`).

- The consumers are `blmjcicarplay.so`, `blmjciaapa.so` and the UIAs. Only scheme 4 makes CarPlay and
  Android Auto available (`StatusMenuVisible` Visible); schemes 0, 1 and 2 behave alike in the GUI (Hidden,
  or no event for Android Auto at 0).
- Every `StatusMenuVisible` event makes syssettings send **both** `AppleCarPlayAvailable` and
  `AndroidAutoAvailable` with the same value, whichever service raised it, so the last event wins for both
  [H; M for the routing of the event, injected to `common`, into the syssettings machine]. The payload is
  `{enable: "On"}` or `{enable: "Off"}`. Scheme 3 would hide Android Auto only and send no wireless
  message.
- Wireless CarPlay needs scheme 4 and the `wcp` service argument (`headUnit.wirelessCarPlay`), which comes
  from `sm_WCP.conf` instead of `sm.conf`. `rootfs/usr/bin/autostart` chooses that file when
  `jci/scripts/get_board_type.sh` reads 1 from the GPIO `DI_TP1056` or `DI_TP1029` ("For WCP, New
  Hardware"); the same file passes `new_hw` to Android Auto. Without those pins the head unit is not a
  wireless one, hence the start value `false`. Scheme 4 without `wcp` sends `AppleWirelessCarPlayAvailable`
  Off.
- The GCC bits `CAR_PLAY`, `SIRI` and `ANDROID_AUTO` are cached by the settings service, but nothing reads
  them for these messages [H for "no importer"].

## What the GUI does with the configuration

The HUD tab, the Speed Limit Information context and the Safety tab entry rules are in
[NATIVE_MAP.md](NATIVE_MAP.md#hud-tab-and-speed-limit-information); they are implemented in
`server/mmui/services/hudRules.js`. Other effects (the model ones are [M]: string comparisons in the GUI
code, not a full trace):

- `car.model`: scheduled maintenance pictures and lists, Eco energy screens, the Sound tab item list (J03
  and J12 families), the speed limit rule and entry (J78A), some warning guide texts. Not the HUD tab.
- `car.destination`: few visible effects; the GUI code mostly compares it with `SETTINGS_Destination_JP`
  [M]. The Stitcher entertainment item is hidden and unavailable for destination 12 `CA` together with model
  value 7 (`libjciuiastitcher.so`, `server/mmui/uia/systemApp.js`).
- Region (`jci/`): languages, Clock tab items, Japanese labels, the speed limit entry (never for `JP`).
- `signals.bose`: Sound tab "Auto Volume" without Bose, "Center Point" / "Audio Pilot" with Bose; the J03
  family always shows the list without Bose (`audiosettingsApp.js`).
- `equipment`: items of the Vehicle and Safety tabs; an entry disappears when none of its items is fitted
  (the turn signal entry without `ThreeFlash` and `TurnSignalVolume`). `signals.units.*`: the unit rows of
  System settings. `headUnit.*`: Devices tab rows and navigation-related items.

## Firmware quirks

All [H] unless marked. The quirks of the model, destination, DSP, door lock and TVM rules are described
with their rules above; the rest:

- **Language by region is dead code.** `BLM_SETTINGS_SetLanguageAccordingToRegionAndDestination` has a
  table but no caller in this build, so the default language does not follow region or destination.
- **SCBS is sent twice at start** on the cached path: 0 or 1 from a `VehicleStatus` bit that nothing
  writes, then 1, 2 or 4 from `VehicleStatus2`. The order of the two is not proven [M].
- **AFS overwrites a LAS byte.** At start the AFS bit is stored into the byte that also holds
  `LAS_Installed`; its effect was not traced [M].
- **`LightTimeoutDoorClose_Installed`** has a message id but no sender.
- TSR mode 0 is sent as `UNKNOWN UIA_TSR_Mode` on every update; CarPlay and Android Auto share one
  availability state; hub scheme 3 is never produced.

## Not yet modelled, and only knowable on a real car

Not modelled by the emulator:

- **Timing.** On the car most values arrive after `InitGui`, some seconds later, and are refreshed whenever
  an ECU reports; the emulator sends everything at once. Probably only a Settings screen opened in the first
  seconds differs [M].
- **Cached versus live values.** The replay of the cached masks depends on the stored ignition state; the
  emulator has no cache. Other "not received yet" states: TSR status "Default" (no message), and the
  reserved HUD types 4..254, with which no HUD context opens.
- **Changing the vehicle while the server runs.** The profile is read once at start; no change reaches a
  connected GUI.
- **Messages not sent at all**: `LAS_No_Rumble`, `LAS_R79_Alert_Set`, `LAS_R79_InterventionTiming_Set`,
  `VoltageStatus`, `CanStatus`, `CmuType`, `StatusMenuVisibleCarPlayWifi`, `StatusMenuCarPlayWifi`, and
  `BSMSystem_Status` with `NewBSM_Support` on the registry path. The generic `StatusMenu` of carplay and
  androidauto always says "Unavailable" (a limitation): only the `StatusMenuVisible` events are
  understood, so the emulator does not choose another value.
- **Speed limit settings keys.** The firmware switches between two sets of settings keys depending on the
  HUD and TSR state. **Ignition paths** and the raw ignition values. **`GuidanceVolOnOff`**: the emulator
  ties it to the SD card; on the car it follows the projection session and audio focus [M].

Only knowable on a real car:

- The raw GCC block bytes (vehicle type, brand, picture, CMU type, destination, ADAS type codes), which ECU
  and CAN id carry them, the meaning of each type code, and which destination code a market's car sends.
- The cached registry values: `VehicleStatus`, `VehicleStatus2`, `Destination`, `CMUType`,
  `CMUConfig_OldNew`, `Hud_Type`.
- Which raw HUD type and TSR mode a given car reports, whether a car without HUD reports any type, and
  what TSR mode 3 means.
- Which head unit boards carry which USB hub chips ("Desay MY14", "Desay MY15", "Clarion MY15" are labels,
  not products) and which have the wireless CarPlay pins set; the region value of images other than
  `cmu150_EU`; whether the settings layer accepts model 15 and destination codes outside 1..12.
- Debug log lines that confirm values, for example `vehicleTypeFromVBS = %d`, `model_type = %d`,
  `Valid destination %d found in table.`, `Hud type is : %d`, `TSR mode is : %d`.

## Design notes

Decisions that still shape the code (`server/vehicle/validate.js`, `tables.js`, `data/start-values.json`).

- **Readable names plus optional raw.** Profile fields use firmware or GUI names (`TSR_Enabled`,
  `WHUD_color`, `LHD`), booleans for yes/no fields and `null` for "not received". One optional `car.raw`
  object holds raw numbers that override the expansion of the readable names; they are cross-checked
  and must lie inside the registry ranges (`raw-inputs.json`). A derived value outside a range (model 15)
  is accepted, because the firmware's own table computes it. `car.micType`, `dspMic` and `roofType` are
  car fields, outside `car.raw`, because they decide only the audio tuning file.
- **Derived values are computed**, never typed: model, destination and the DSP link come from the firmware
  tables. `car.destination` takes only the seven names the GUI receives.
- **Start values are the firmware's.** A field left out takes the value the firmware uses before anything
  reports (`start-values.json`, registry defaults in `raw-inputs.json`), never a value from `default.json`,
  and the start-up log lists every field that did. No field is required; one added later without a start
  value becomes required. `name` and `description` are emulator-only.
- **The emulated car always answers ignition**; left out means `true`.
- **`signals.newBsm` is a signal, not equipment.** `equipment` rejects `NewBSM` with a hint; the item `BSM`
  says whether a blind spot monitor is fitted, `newBsm` only chooses its screen.
- **One DSP rule: no row means the link stays unchanged, with a warning** (`dsp_J36A-Default.xml` on a new
  unit). The warning names the field to set.
- **Hub scheme.** `headUnit.carPlayAndroidAuto` `true` is scheme 4, `false` is 0; `headUnit.usbHubScheme`
  takes the raw values 0, 1, 2, 4 (3 is rejected); the two fields exclude each other.
- **Unknown keys and wrong spellings are rejected**; see [Warnings and errors](#warnings-and-errors) and
  [Profile selection](#profile-selection).
- **The shipped profile.** `profiles/default.json` is a European J72A. Its `description` says which values were
  read from a real car and which are typical start states. `signals.tsr` is `TSR_Enabled` with the start mode,
  what a real car reported [M].
- **Not decided**: per-ECU type codes (later optional `car.raw` fields from which the ADAS items would be
  derived), and whether `signals.phone` moves to a phone simulator once one exists.

## CD/DVD unit

The disc unit is a separate box on the vehicle bus that reports its configuration status to the CMU
(`svcjcicd.so`, `SetConfigStatus`, VBS message `cdDvdConfigStatusResponse`); nothing in the CMU's own configuration, the
region or the model decides it [H]. 0 `DVD_NOT_EQUIPPED` is a CD-only unit, 1 `DVD_EQUIPPED` a
DVD-capable one (both make the CD item available), 2 `DEVICE_NOT_CONNECTED` leaves it hidden. The start value is 2: the
firmware's availability byte starts at 0 until the unit answers. A real car with a CD-only unit reported 0 at every start in
its logs, so the shipped profile uses 0 `DVD_NOT_EQUIPPED`. Whether a disc
is inserted is not part of the profile: it is the state of the drive (the Emulator controls panel). Raw value: `raw.cdDvdConfigStatus`;
derived: `derived.cdDvdUnit` (`cdAvailable`, `dvdCapable`).
