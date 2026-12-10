// Which profile to load: MZD_VEHICLE_PROFILE, then vehicleProfile in server/config/runtime.json,
// then "default" (docs/vehicle-configuration.md, quick start).

const DEFAULT_PROFILE = 'default';

// Emulator-only: a profile name is a file name in server/config/profiles/, never a path.
const PLAIN_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/;

// { name, source } where source is "MZD_VEHICLE_PROFILE", "runtime.json" or "default".
function selectProfileName({ env = process.env, runtime = {} } = {}) {
    let selected = { name: DEFAULT_PROFILE, source: 'default' };
    if (typeof env.MZD_VEHICLE_PROFILE === 'string' && env.MZD_VEHICLE_PROFILE !== '') {
        selected = { name: env.MZD_VEHICLE_PROFILE, source: 'MZD_VEHICLE_PROFILE' };
    } else if (runtime.vehicleProfile !== undefined) {
        selected = { name: runtime.vehicleProfile, source: 'runtime.json' };
    }
    if (typeof selected.name !== 'string' || !PLAIN_NAME.test(selected.name)) {
        throw new Error(
            `vehicle profile ${JSON.stringify(selected.name)} (from ${selected.source}) is not a plain profile name: use the file name in server/config/profiles/ without ".json".`
        );
    }
    return selected;
}

module.exports = { selectProfileName };
