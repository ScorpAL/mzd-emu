const fs = require('fs');
const path = require('path');
const logger = require('../../logger');
const vehicleState = require('./vehicleState');
const { TABLE, GROUPS, check, languageFor } = require('./settingsTable');

const SCOPE = 'settings';

function deepFreeze(value) {
    if (value && typeof value === 'object') {
        Object.values(value).forEach(deepFreeze);
        Object.freeze(value);
    }
    return value;
}

const defaultOf = (row) => structuredClone(row.default);

function buildDefaults() {
    return deepFreeze(Object.fromEntries(TABLE.map((row) => [row.key, defaultOf(row)])));
}

const sameValue = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// The language of the region and destination of the current vehicle (the firmware applies it while
// the user has chosen none); the European row before a vehicle is loaded.
function languageOfVehicle() {
    try {
        const { derived } = vehicleState.current();
        return languageFor(derived.region.value, derived.destination.value);
    } catch {
        return languageFor(1, 3);
    }
}

// The plain object in a JSON file, or null: no file is silent, anything else that is not usable
// (broken JSON, not an object) logs one warning. The next save overwrites it.
function readObjectFile(file) {
    let value;
    try {
        value = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
        if (error.code !== 'ENOENT') {
            logger.warn(SCOPE, '%s is not usable (%s), using the defaults', file, error.message);
        }
        return null;
    }
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        logger.warn(SCOPE, '%s is not usable (not a JSON object), using the defaults', file);
        return null;
    }
    return value;
}

// Settings with their own files. `options`:
//   userFile, stateFile  where the two files are (the directory is made on the first write)
//   beforeWrite          called with the directory before every write (tests make their own)
function createSettings(options) {
    const { userFile, stateFile } = options;
    const DEFAULT_SETTINGS = buildDefaults();
    const currentSettings = Object.fromEntries(
        TABLE.filter((row) => !row.fromVehicle).map((row) => [row.key, defaultOf(row)])
    );

    // Takes the values of the table's keys from a file (the file's own keys are never iterated, so
    // an unknown key or __proto__ is ignored); a wrong value keeps the default.
    function load(file, scope) {
        const raw = readObjectFile(file);
        for (const row of TABLE) {
            if (raw && row.scope === scope && Object.hasOwn(raw, row.key)) {
                const value = check(row, raw[row.key]);
                if (value !== undefined) {
                    currentSettings[row.key] = value;
                }
            }
        }
    }

    // Both files hold only what differs from the defaults (a language the user chose included): a key
    // at its default is not stored, a restart reads the default again. A file is written only when
    // its content changes, so a save that changes nothing leaves the disk alone and no file appears
    // before there is something to keep.
    function textOnDisk(file) {
        try {
            return fs.readFileSync(file, 'utf8');
        } catch {
            return null;
        }
    }

    function write(file, scope) {
        const part = {};
        for (const row of TABLE) {
            const value = currentSettings[row.key];
            if (
                row.scope === scope &&
                value !== undefined &&
                (row.fromVehicle || !sameValue(value, row.default))
            ) {
                // A value the row does not allow would be dropped by the next start: not written.
                if (check(row, value) === undefined) {
                    logger.warn(SCOPE, '%s holds a value that is not allowed, not saved', row.key);
                } else {
                    part[row.key] = value;
                }
            }
        }
        const text = JSON.stringify(part, null, 2);
        const onDisk = textOnDisk(file);
        if (onDisk === text || (onDisk === null && text === '{}')) {
            return;
        }
        try {
            options.beforeWrite?.(path.dirname(file));
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(file, text);
        } catch (error) {
            logger.error(SCOPE, 'Could not save %s: %s', file, error.message);
        }
    }

    function saveUserSettings() {
        write(userFile, 'user');
        write(stateFile, 'state');
        logger.debug(SCOPE, 'saved');
    }

    // Returns the keys of the user setting group `name` to their defaults (in memory; the caller
    // saves). `variant` selects the other value a row names for it (row.reset). Returns the keys.
    function resetGroup(name, { variant } = {}) {
        if (!Object.hasOwn(GROUPS, name)) {
            throw new Error(`Unknown settings reset group: ${name}`);
        }
        const rows = TABLE.filter((row) => row.scope === 'user' && row.groups.includes(name));
        for (const row of rows) {
            currentSettings[row.key] = structuredClone(
                variant && row.reset && Object.hasOwn(row.reset, variant)
                    ? row.reset[variant]
                    : row.default
            );
        }
        return rows.map((row) => row.key);
    }

    // The factory reset: every user setting returns to its default, the emulator state stays. The
    // language of a key that depends on the vehicle is left out again, so the vehicle decides.
    function resetAll() {
        const rows = TABLE.filter((row) => row.scope === 'user');
        for (const row of rows) {
            if (row.fromVehicle) {
                delete currentSettings[row.key];
            } else {
                currentSettings[row.key] = defaultOf(row);
            }
        }
        return rows.map((row) => row.key);
    }

    load(userFile, 'user');
    load(stateFile, 'state');

    const settings = {
        DEFAULT_SETTINGS,
        USER_SETTINGS_FILE: userFile,
        STATE_FILE: stateFile,
        currentSettings,
        saveUserSettings,
        resetGroup,
        resetAll
    };
    // The language the GUI shows: the user's choice, else the one of the vehicle's region.
    Object.defineProperty(settings, 'currentLanguageId', {
        enumerable: true,
        get: () => currentSettings.languageId ?? languageOfVehicle(),
        set: (value) => {
            currentSettings.languageId = value;
        }
    });
    return settings;
}

module.exports = { createSettings };
