# Vehicle configuration

How to describe the virtual car to the emulator with a **vehicle profile**. How the real car delivers the same
facts, the firmware tables behind every value and the design decisions are in the contributor reference,
[vehicle-configuration-reference.md](vehicle-configuration-reference.md).

The real head unit has no editable configuration file: the car sends its configuration over the bus. A profile
describes what the car would send. You write readable names (`"model": "J72A"`); the emulator turns them into
the raw numbers and computes everything derived with the firmware's own tables.

## Quick start

1. Copy `server/config/profiles/default.json` to `server/config/profiles/my-car.json` and edit the copy. Your own profiles are ignored by git (`server/config/profiles/*.json` except `default.json`), so a personal profile is never committed by accident.
2. Start with it:
    - Linux and macOS: `MZD_VEHICLE_PROFILE=my-car npm start`
    - Windows PowerShell: `$env:MZD_VEHICLE_PROFILE="my-car"; npm start`
    - or permanently: `"vehicleProfile": "my-car"` in `server/config/runtime.json`.
3. Read the start-up log: region, model, destination, audio tuning file and every field that took its start
   value. A profile with an error does not start; every message names the file and the field.

## The profile that ships

`server/config/profiles/default.json` is a real car: a J72A for Europe with a colour windshield HUD and Bose
(its values come from the exported logs of that car, except `headUnit.navigationCard` and
`signals.phone.bluetoothConnected`: those two are typical start states, not log facts; and the equipment items `DRSS` and `SBS`,
which the logs do not contain: they are added so that the Safety tab lists Distance Recognition Support System and
"SBS/SCBS", following the later screens of the same car (PCS/MRCC code 7, SCBS variant `SCBS_J36IPM`); no personal data is in it).

```json
{
    "description": "A real car: J72A, Europe, colour windshield HUD, Bose. Typical start states for the navigation card and the phone.",
    "car": { "model": "J72A", "destination": "EU", "micType": 1 },
    "equipment": ["AHBC", "AutoDoorLockAT6", "AutoDoorRelock", "AutoWiper", "BSM", "..."],
    "signals": {
        "hud": { "installed": true, "type": "WHUD_color" },
        "tsr": { "status": "TSR_Enabled" },
        "newBsm": true,
        "bose": true,
        "phone": { "bluetoothConnected": true }
    },
    "headUnit": { "carPlayAndroidAuto": true, "navigationCard": true }
}
```

- The file name is the profile name. `description` is only for people.
- `car` is the factory-programmed identity; `micType` 1 is needed because a J72A has no audio tuning file for the
  start value of the microphone code.
- `equipment` lists the fitted features; the rest are not fitted.
- `signals` are values the car's control units report while it runs; `headUnit` describes the head unit itself.
- Every field you leave out takes its **start value**, what the firmware uses before anything reports. It does
  not come from `default.json`. `{}` is a valid profile: a bare J36 for Europe, no HUD, no Bose, no equipment.

## Fields

Names are camelCase. Choices use the firmware's own names and spelling must match exactly (the error lists
the allowed names); yes/no fields are `true` or `false`.

| Field                                                                                                                        | Allowed values                                                                                     | If left out                        | What it changes                                                                                                                                    |
| ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`, `description`                                                                                                        | text                                                                                               | the file name, empty               | the log only                                                                                                                                       |
| `car.model`                                                                                                                  | a model code, see [Model codes](#model-codes)                                                      | `J36`                              | maintenance pictures and lists, Eco screens, the Sound tab of the J03 family, one speed limit rule                                                 |
| `car.destination`                                                                                                            | `JP` Japan, `NA` North America, `EU` Europe, `CT` China and Taiwan, `4A`, `MX` Mexico, `CA` Canada | `EU`                               | few screens; `CA` with `J03G` hides the Stitcher entry                                                                                             |
| `car.steeringWheel`                                                                                                          | `LHD`, `RHD`                                                                                       | `LHD`                              | nothing visible                                                                                                                                    |
| `car.micType`, `car.dspMic`, `car.roofType`                                                                                  | numbers 0..2, 0..1, 0..3                                                                           | 0                                  | which audio tuning file the firmware picks; no visible effect                                                                                      |
| `car.raw`                                                                                                                    | raw car numbers, see the reference                                                                 | derived from model and destination | testers only                                                                                                                                       |
| `equipment`                                                                                                                  | a list of items, see [Equipment](#equipment)                                                       | nothing fitted                     | the entries of the Vehicle and Safety tabs                                                                                                         |
| `signals.hud.installed`                                                                                                      | `true`, `false`                                                                                    | `false`                            | whether there is a HUD tab                                                                                                                         |
| `signals.hud.type`                                                                                                           | `null`, `CHUD_mono`, `CHUD_color`, `WHUD_color`                                                    | `null` (nothing received)          | which HUD tab opens; the speed limit entry                                                                                                         |
| `signals.tsr.status`                                                                                                         | `TSR_Disabled`, `TSR_Enabled`                                                                      | `TSR_Disabled`                     | speed limit entry label and texts                                                                                                                  |
| `signals.tsr.mode`                                                                                                           | `TSR_Default`, `TSR_New`, `TSR_Euro_NCAP`                                                          | `TSR_Default`                      | speed limit screen and list                                                                                                                        |
| `signals.cdDvdUnit.dvdConfigStatus`                                                                                          | `DVD_NOT_EQUIPPED`, `DVD_EQUIPPED`, `DEVICE_NOT_CONNECTED`                                         | `DEVICE_NOT_CONNECTED`             | whether the CD item of the Entertainment menu exists (the CD player; `DVD_EQUIPPED` behaves as `DVD_NOT_EQUIPPED`, the DVD player is not emulated) |
| `signals.newBsm`                                                                                                             | `true`, `false`                                                                                    | `false`                            | with `BSM`: "BSM System" screen instead of the buzzer volume row                                                                                   |
| `signals.bose`                                                                                                               | `true`, `false`                                                                                    | `false`                            | Sound tab: "Center Point" / "Audio Pilot" with Bose, "Auto Volume" without                                                                         |
| `signals.units.distanceSelectable`, `.temperatureSelectable`                                                                 | `true`, `false`                                                                                    | `true`                             | whether the km / miles and °C / °F rows are shown                                                                                                  |
| `signals.ignition`                                                                                                           | `true`, `false`                                                                                    | `true` (always reported)           | `false` disables the Vehicle, Safety and HUD lists                                                                                                 |
| `signals.phone.bluetoothConnected`, `.carPlayConnected`, `.carPlaySettings`, `.androidAutoConnected`, `.androidAutoSettings` | `true`, `false`                                                                                    | `false`                            | the connected phone: Bluetooth list, CarPlay and Android Auto rows                                                                                 |
| `headUnit.carPlayAndroidAuto`                                                                                                | `true`, `false`                                                                                    | `false`                            | CarPlay and Android Auto rows of the Devices tab and their entries                                                                                 |
| `headUnit.usbHubScheme`                                                                                                      | `0`, `1`, `2`, `4`                                                                                 | not used                           | the raw alternative to the line above (`4` is `true`; `0`, `1`, `2` behave as `false`); write one                                                  |
| `headUnit.wirelessCarPlay`                                                                                                   | `true`, `false`                                                                                    | `false`                            | wireless CarPlay row; only with `carPlayAndroidAuto` `true`                                                                                        |
| `headUnit.navigationCard`                                                                                                    | `true`, `false`                                                                                    | `false`                            | navigation items; part of the speed limit entry rule                                                                                               |

The region (`Region_Europe`, ...) is not a profile field: it belongs to the firmware image and is read from
`jci/settings/configurations/maz_cmu-root.xml` in the `jci/` tree you supply. If it cannot be read the emulator
does not start. The region changes the language list, Clock tab items and the speed limit entry.

### Model codes

`car.model` is the Mazda project code of the car, not a marketing name and not the head unit model. On a real car
it is the registry value `Vehicle/VehicleModelType`, also in the debug log line `model_type = %d`. Allowed:
`J36`, `J03A`, `J03K`, `J03J`, `J03E`, `J03G`, `J71`, `J53`, `J12A`, `J12F`, `J78A`, `J36IPM`, `J72A`, `Undefined`.

| Your car                             | Code   | Source                                        |
| ------------------------------------ | ------ | --------------------------------------------- |
| Mazda CX-5, 2nd generation (2017 on) | `J72A` | confirmed by the export of a real car         |
| Mazda CX-9, 2nd generation           | `J78A` | unverified: a community list of project codes |
| Mazda MX-5 (ND)                      | `J12A` | unverified: the same list                     |
| Mazda2 / Demio (4th generation)      | `J03A` | unverified: the same list                     |
| Mazda6 / Atenza (3rd generation)     | `J71`  | unverified: the same list (listed as J71E)    |

The list is [User:KA467/Mazda project codes](https://en.wikipedia.org/wiki/User:KA467/Mazda_project_codes);
the firmware confirms none of these names. The full table is `server/vehicle/data/model.json`.

### Equipment

A list of item names, each at most once. A listed item is fitted, any other item is not. The groups below follow
the tab of the GUI where the entry appears; the names in quotes are GUI texts, "(inferred)" means the meaning is
a reading of the name.

| Group                                   | Items                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Safety tab, i-ACTIVSENSE driving assist | `DRSS` "Distance Recognition Support System", `SBS` "Smart Brake Support", `SCBS` or `SCBS_J36IPM` "Smart City Brake Support" (two variants of one entry, at most one), `FOW` "Forward Obstruction Warning", `RVM` rear vehicle monitoring, `BSM` blind spot monitoring, `LDW` "Lane Departure Warning System", `LDWSSound` warning sound type, `LAS` "Lane-keep Assist System", `MRCC` "Mazda Radar Cruise Control", `DA` "Driver Attention Alert" |
| Safety tab, parking and view            | `ParkingSensor` parking sensors, `TVM` 360-degree view monitor (with `TVM` the car does not report the parking sensor setting)                                                                                                                                                                                                                                                                                                                      |
| Vehicle tab, lighting                   | `AHBC` "Adaptive LED Headlights", `HBC` "High Beam Control", `AFS` adaptive front lighting, `DRL` "Daytime Running Lights", `HeadlightAutoSensitivity`, `HeadlightON` headlight on warning, `HeadOffTimer` "Headlight Off Timer", `CHLT` "Coming Home Light", `LHL` "Leaving Home Light", `ILB` interior light brightness, `LightTimeoutDoorOpen`, `LightTimeoutDoorClosed` "Interior Light Timeout"                                                |
| Vehicle tab, doors, signals and wipers  | `AutoDoorLockAT`, `AutoDoorLockAT6`, `AutoDoorLockMT` auto door lock lists (the GUI shows the first fitted of `AT6`, `AT`, `MT`), `AutoDoorRelock` "Auto Relock Time", `UnlockMode`, `WalkAway` "Walk Away Lock", `BuzzerAnswerback` lock beep, `HandsFreeLiftgate`, `ThreeFlash` "3-Flash Turn Signal", `TurnSignalVolume`, `SpeedAlarm` "Speed Alarm", `AutoWiper` "Rain Sensing Wiper"                                                           |

Not equipment: the HUD, the unit rows, the speed limit entry, Bose and the newer blind spot monitor are in
`signals`; CarPlay, Android Auto and the navigation card are in `headUnit`. Items that the car decides with one
shared configuration code (for example `DRSS`, `SBS`, `FOW`) can only be combined as that code allows; an
impossible combination is an error that lists the possible sets. The reference has the details.

## FAQ

**Which model code is my car?** See [Model codes](#model-codes). If you do not know it, leave `car.model` out:
the head unit then shows `J36`, what it computes before the car answers.

**My car has no HUD.** Write `"hud": { "installed": false }` and leave `type` out. If you copy `default.json` and
only switch `installed`, the emulator warns that `type` is still `WHUD_color`: the speed limit rules read the
type even without a HUD. With `type` left out the HUD tab becomes the Display tab and the speed limit entry is
hidden unless TSR mode is `TSR_New` or `TSR_Euro_NCAP`.

**My market is not in the list.** `car.destination` accepts only the names the GUI can receive. `UK`, `AU`, `BR`
and the others exist only as raw codes in `car.raw.destinationCode` and are accepted with a warning, because the
GUI then receives "UNKNOWN". The firmware does not say which of the listed markets they belong to.

**What happens if I leave a field out?** It takes the firmware's start value (the "If left out" column) and the
start-up log lists it. Switching profiles never resets the settings the driver changed in the GUI; those stay in
`server/data/user-settings.json` (not in git, see the README).

## Glossary

| Term | Meaning                                                                                      |
| ---- | -------------------------------------------------------------------------------------------- |
| CMU  | Connectivity Master Unit, the head unit                                                      |
| HUD  | head-up display; `CHUD` is the combiner kind (small glass panel), `WHUD` the windshield kind |
| TSR  | traffic sign recognition, the camera reads speed limit signs                                 |
| SLI  | Speed Limit Information, the screen behind the speed limit entry of the Safety tab           |
| BSM  | blind spot monitoring (warning lamps in the mirrors)                                         |
| DSP  | the audio tuning file chosen for model, amplifier, microphone and roof                       |
