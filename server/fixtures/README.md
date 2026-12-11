# Fixtures

Everything in this folder is **fake data**.
It is made up for the emulator (stations, tracks, device names), not read from the firmware, a car or a phone.

| File                 | Content                                                                                      | Used by                          |
| -------------------- | -------------------------------------------------------------------------------------------- | -------------------------------- |
| `fm-stations.json`   | Made-up FM stations for the European grid                                                    | FM tuner, `dbapi/radioPlugin.js` |
| `am-stations.json`   | Made-up AM stations (long and medium wave) for the Auto Memory list                          | AM tuner, `dbapi/radioPlugin.js` |
| `cd-disc.json`       | The fake audio CD: 8 tracks, no CD-Text                                                      | CD player                        |
| `media-library.json` | Tracks, the MP3 CD volume and the two USB sticks (`STICK A`, `STICK B`), with cover art keys | CD data disc, USB audio          |
| `art/`               | Fake cover images                                                                            | `media-library.json`             |
| `index.js`           | The loader                                                                                   |                                  |

- Every `*.json` file has `"_fake": true` at the top level, and `index.js` refuses to load a file without it.
  A test checks every file in the folder.
- A fixture holds data only.
  What the firmware does stays in the code, with its evidence.
- No real station, phone book, device name, VIN or other personal data goes here.
- `art/` holds abstract 256x256 PNG drawings, no text, made by `art/make-art.js`.
  Run `node server/fixtures/art/make-art.js` to redraw them; it needs no packages.
  `media-library.json` refers to them by key, and `ui-server.js` serves them at `/emulator/art/<file>`.

What the user sees of these data is described in [features](../../docs/features.md).
