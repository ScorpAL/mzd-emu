# Fixtures

Everything in this folder is **fake data**. It is made up for the emulator (stations, tracks, device
names), not read from the firmware, a car or a phone.

- Every `*.json` file has `"_fake": true` at the top level, and `index.js` refuses to load a file
  without it. A test checks every file in the folder.
- A fixture holds data only. What the firmware does stays in the code, with its evidence.
- No real station, phone book, device name, VIN or other personal data goes here.
- `art/` holds the fake cover images: abstract 256x256 PNG drawings, no text, made by `art/make-art.js`
  (run `node server/fixtures/art/make-art.js` to redraw them; it needs no packages). `media-library.json`
  refers to them by key, and `ui-server.js` serves them at `/emulator/art/<file>`.
