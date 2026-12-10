const fs = require('node:fs');
const path = require('node:path');

// Loads a fixture: a JSON file of fake data in this folder (see README.md). Every fixture has to
// say `"_fake": true` at the top level; a file without it is refused, so made-up data cannot be
// mistaken for data from the firmware or the car.
//
//   loadFixture('radio-stations')   -> the parsed server/fixtures/radio-stations.json
function loadFixture(name, dir = __dirname) {
    if (!/^[a-z0-9-]+$/.test(name)) {
        throw new Error(`Not a fixture name: ${name}`);
    }
    const file = path.join(dir, `${name}.json`);
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (data === null || typeof data !== 'object' || data._fake !== true) {
        throw new Error(`${file} is not marked "_fake": true`);
    }
    return data;
}

// The names of the fixtures in the folder.
function fixtureNames(dir = __dirname) {
    return fs
        .readdirSync(dir)
        .filter((file) => file.endsWith('.json'))
        .map((file) => file.slice(0, -'.json'.length))
        .sort();
}

module.exports = { loadFixture, fixtureNames };
