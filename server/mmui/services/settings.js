const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createSettings } = require('./settingsStore');

// The settings of the head unit, as the rest of the server sees them. The rows (keys, values,
// defaults, sources, reset groups) are in settingsTable.js and the logic in settingsStore.js; this
// module only decides where the two files are and hands out the one instance.
//
//   settings.currentSettings     every key, user settings and emulator state together
//   settings.DEFAULT_SETTINGS    the factory defaults, frozen
//   settings.saveUserSettings()  writes both files
//   settings.resetGroup(name)    the GUI resets, settings.resetAll() the factory reset
//   settings.currentLanguageId   the language of the GUI (the user's, else the vehicle's region)
//
// Two files, both ignored by git, read once at start:
//   user-settings.json     what the user set, only the values that differ from the defaults
//   emulator-state.json    what the emulator remembers (disc, sockets, radio, last source, clock);
//                          no reset touches it
// MZD_USER_SETTINGS names the user file; MZD_EMU_STATE the state file (default: the user file with
// `.state.json` instead of `.json`, or `emulator-state.json` beside it).
//
// Only the server (server/mmui-server.js, also when the launcher started it) uses the files of
// server/data. Anything else that loads this module, the test runner and a test file run directly
// with `node x.test.js` included, gets its own directory in the temp folder, made on the first
// write and removed when the process exits, unless the two variables name other files.

const DATA_DIR = path.join(__dirname, '..', '..', 'data');

const isServer =
    !process.env.NODE_TEST_CONTEXT &&
    Boolean(require.main) &&
    path.basename(require.main.filename) === 'mmui-server.js';

const tempDir = isServer
    ? null
    : path.join(os.tmpdir(), `mzd-emu-settings-${process.pid}-${crypto.randomUUID()}`);

function resolveFiles() {
    const dir = tempDir || DATA_DIR;
    const userFile = process.env.MZD_USER_SETTINGS || path.join(dir, 'user-settings.json');
    let stateFile = process.env.MZD_EMU_STATE;
    if (!stateFile) {
        stateFile = process.env.MZD_USER_SETTINGS
            ? userFile.replace(/(\.json)?$/, '.state.json')
            : path.join(dir, 'emulator-state.json');
    }
    return { userFile, stateFile };
}

// The temporary directory exists from the first write on (most test processes never write).
function ensureTempDir(dir) {
    if (tempDir && dir === tempDir && !fs.existsSync(tempDir)) {
        // Not recursive: the name is new, so an existing directory means someone else made it.
        fs.mkdirSync(tempDir, { mode: 0o700 });
        process.on('exit', () => fs.rmSync(tempDir, { recursive: true, force: true }));
    }
}

const { userFile, stateFile } = resolveFiles();

module.exports = createSettings({
    userFile,
    stateFile,
    beforeWrite: ensureTempDir
});
