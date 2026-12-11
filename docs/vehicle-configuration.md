# Vehicle configuration

How to describe the virtual car to the emulator with a **vehicle profile**.
Every field, value list, model code and equipment item is in the [reference](vehicle-configuration-reference.md).

The real head unit has no editable configuration file: the car sends its configuration over the bus.
A profile says what the car would send.
You write readable names (`"model": "J72A"`); the emulator turns them into the raw numbers and computes everything derived with the firmware's own tables.

## Quick start

1. Copy `server/config/profiles/default.json` to `server/config/profiles/my-car.json` and edit the copy.
   Your own profiles are ignored by git, so a personal profile is never committed by accident.
2. Start with it:
    - Linux and macOS: `MZD_VEHICLE_PROFILE=my-car npm start`
    - Windows PowerShell: `$env:MZD_VEHICLE_PROFILE="my-car"; npm start`
    - or permanently: `"vehicleProfile": "my-car"` in `server/config/runtime.json`.
3. Read the start-up log (see [Check the result](#check-the-result)).

The profile is read once at start, so restart after each edit.
The variable wins over `runtime.json`; without either, `default` is used.

## The fields that matter

Everything is optional.
The full list is in the [schema](vehicle-configuration-reference.md#profile-schema).

| Field                         | What it changes                                                                                                                                                                                          |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `car.model`                   | Maintenance pictures, Eco screens, Sound tab of the J03 family. Your car's code: see [model codes](vehicle-configuration-reference.md#model-codes); if unknown, leave it out (the unit then shows `J36`) |
| `car.destination`             | The market: `JP`, `NA`, `EU`, `CT`, `4A`, `MX`, `CA`. Few screens; the phone app items                                                                                                                   |
| `equipment`                   | The entries of the Vehicle and Safety tabs. See [equipment items](vehicle-configuration-reference.md#equipment-items)                                                                                    |
| `signals.hud`                 | Whether there is a HUD tab, and which one                                                                                                                                                                |
| `signals.bose`                | Sound tab: Bose entries or "Auto Volume"                                                                                                                                                                 |
| `signals.tsr`                 | The speed limit entry of the Safety tab                                                                                                                                                                  |
| `signals.cdDvdUnit`           | Whether the CD item exists in Entertainment                                                                                                                                                              |
| `headUnit.carPlayAndroidAuto` | CarPlay and Android Auto rows of the Devices tab                                                                                                                                                         |

The region (language list, Clock tab) is not in the profile: it comes from the `jci/` tree.

## Recipes

**No HUD.**
Write `"hud": { "installed": false }` and leave `type` out.
The HUD tab becomes the Display tab.
If you only switch `installed` in a copy of `default.json`, the emulator warns that `type` is still `WHUD_color`, because the speed limit rules read the type even without a HUD.

**No Bose.**
Write `"bose": false`. The Sound tab then shows "Auto Volume".

**CD player or not.**
`"cdDvdUnit": { "dvdConfigStatus": "DVD_NOT_EQUIPPED" }` is a CD-only unit; the CD item exists.
`"DEVICE_NOT_CONNECTED"` (or leaving the field out) hides the CD item.
`DVD_EQUIPPED` works like `DVD_NOT_EQUIPPED` with a warning: the DVD player is not emulated.

**CarPlay and Android Auto.**
`"headUnit": { "carPlayAndroidAuto": true }` shows their rows in the Devices tab.
Connected-phone states are in `signals.phone`.

**Another market.**
`car.destination` takes only the seven names above.
Other codes (UK, AU, BR, ...) exist only as `car.raw.destinationCode` and are accepted with a warning, because the GUI then receives "UNKNOWN".

**Fewer fields.**
A field you leave out takes the firmware's start value, not the value from `default.json`.
`{}` is a valid profile: a bare J36 for Europe, no HUD, no Bose, no equipment.

## Check the result

The start-up log of the MMUI server names the profile, region, model, destination, audio tuning file and every field that took its start value:

```text
INFO  vehicle  vehicle profile "my-car" (selected by MZD_VEHICLE_PROFILE)
INFO  vehicle  model: J72A
```

- A `WARN` line is not fatal; it says that a value has no or an odd effect (for example `hud.type` without a HUD).
- A profile with an error does not start.
  The log lists every error with the file and the field, and the allowed values.

Then open Settings in the GUI:

| Tab                | What shows your choice                              |
| ------------------ | --------------------------------------------------- |
| Vehicle and Safety | the fitted `equipment` items; the speed limit entry |
| HUD (or Display)   | `signals.hud`                                       |
| Sound              | `signals.bose`, `car.model`                         |
| Devices            | CarPlay and Android Auto rows, `signals.phone`      |

Home > Entertainment shows the CD item according to `signals.cdDvdUnit`.

## The profile that ships

`default.json` is a European J72A with a colour windshield HUD, Bose and a CD-only disc unit, equipped as the Safety tab of a real car shows it (24 equipment items including `DRSS` and `SBS`).
Its file `description` says which values come from a real car and which are typical start states.
It contains no personal data.

```json
{
    "car": { "model": "J72A", "destination": "EU", "micType": 1 },
    "equipment": ["AHBC", "AutoDoorLockAT6", "AutoDoorRelock", "AutoWiper", "BSM", "..."],
    "signals": {
        "hud": { "installed": true, "type": "WHUD_color" },
        "tsr": { "status": "TSR_Enabled" },
        "cdDvdUnit": { "dvdConfigStatus": "DVD_NOT_EQUIPPED" },
        "newBsm": true,
        "bose": true,
        "phone": { "bluetoothConnected": true }
    },
    "headUnit": { "carPlayAndroidAuto": true, "navigationCard": true }
}
```

`micType` 1 is there because a J72A has no audio tuning file for the start value of the microphone code.

Switching profiles never resets what the driver changed in the GUI: those [user settings](features.md#user-settings-and-emulator-state) are separate.
