# Vehicle data tables

The JSON files in this folder are the firmware tables and enums that the vehicle profile uses
(`../tables.js` applies them). They hold data only; no value was chosen for the emulator. Every
table has a `source` object (library, function and table address), and every row has its address in
the library (`flags.json`: the library of the items is in its `source`), so a value can be traced back
to the firmware bytes.
The vehicle profile that uses them is described in the [reference](../../../docs/vehicle-configuration-reference.md).

Firmware: 74.00.324 (`JCI_SW_VER_PATCH="A"`, flavour `cmu150_EU`).

| File                | Content                                                                                                                           | Source                                                                                                                      |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `model.json`        | model table (28 rows, `0xe9bac`), model enum (16 values), cmuConfig rule                                                          | `jci/settings/svcjciblmsettings.so`, `BLM_SETTINGS_ConvertVehicleModelTypeFromVBSToSettings`                                |
| `destination.json`  | destination priority table (23 rows and a terminator, `0xf35e4`), destination enum with the GUI strings                           | `jci/settings/svcjciblmsettings.so`, `BLM_SETTINGS_PrioritizeAndSetDestination`; GUI strings from `libjciuiasyssettings.so` |
| `dsp.json`          | DSP table (61 rows, `0xf5c18`), the 42 file names (`0xf61d0`), the `J72K` override, the missing-file fallback and the no-row link | `jci/settings/svcjciblmsettings.so`, `UpdateSymLinkForDSPConfiguration`                                                     |
| `flags.json`        | installed-flag table: mask, bit, VBS type, criterion and shared input of each item; the registry mask defaults; the item families | `libjciuiavehsettings.so`, `libjciuiasyssettings.so`, `libjcimod_settings.so`                                               |
| `hardware.json`     | USB hub schemes with their firmware labels and what each makes available                                                          | `jci/usbmgr/svcjciusbmgr.so` (`InitScheme`)                                                                                 |
| `signals.json`      | HUD type, TSR status and mode, steering wheel: raw values and names                                                               | the Signals section of the [reference](../../../docs/vehicle-configuration-reference.md#signals)                            |
| `region.json`       | region enum and the registry node that holds the region                                                                           | `jci/settings/configurations/maz_cmu-root.xml`, `libjciuiasyssettings.so`                                                   |
| `raw-inputs.json`   | registry default and range of each `car.raw` key (the only place of the registry defaults)                                        | `jci/settings/configurations/blm_settings-system.xml` ; written by hand                                                     |
| `start-values.json` | the start value of every profile field with the reason                                                                            | registry defaults and firmware code (see `source` of each field); written by hand                                           |

The raw numbers that a readable model or destination name stands for (its "expansion") are not stored:
`../tables.js` takes them from the first table row that produces the name, a wildcard column from
`raw-inputs.json`.

Wildcards are `"*"` in the files (`-1` in the firmware). Hex strings are addresses and bit masks as the
firmware analysis gives them.

## How the files were derived

The first seven files were generated from a static analysis of the firmware libraries.
The generator is not part of this repository, so the generation cannot be repeated from here.
It worked like this:

1. Two independent extractions of the same tables were compared, and the differences were corrected by hand.
2. The table bytes were read from the libraries in `jci/` (a 32-bit little-endian ELF; the virtual address equals the file offset in the first loaded segment), and the run stopped when a row of the extraction differed from the bytes.
3. The result was written as JSON and formatted with Prettier.

The test `../data.test.js` repeats step 2 against the `jci/` tree when it is present (and is skipped otherwise), so a different firmware tree is detected.
It is the one check that the data are the firmware's; the other tests use a few hand-picked cases.

The tables, addresses and enums are specific to firmware 74.00.324.
For another version, the extraction and its verification have to be redone.

## Tests, `jci/` and environment variables

The general test layout is in [architecture](../../../docs/architecture.md#tests).

Two environment variables exist only for the emulator's process tests (the car has nothing like them):
`MZD_VEHICLE_PROFILES_DIR` names another folder of profiles and `MZD_JCI_DIR` another firmware tree;
the test that forks the server uses them for its test profile and a one-file firmware tree. The tests of
this folder pass their folders as options and ignore both variables and `MZD_VEHICLE_PROFILE`.

A few checks need the real firmware in `jci/`: the table bytes (`../data.test.js`) and the Region node. Without `jci/` they are skipped, and the test report says so with the reason
"SKIPPED: the firmware tree jci/ is not present". The firmware version, splash video, cold start (`systemApp.test.js`) and GUI
file server tests outside this folder read `jci/` too and fail without it.
