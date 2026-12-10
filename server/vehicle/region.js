// The region belongs to the firmware image: root registry key Region in
// jci/settings/configurations/maz_cmu-root.xml (docs/vehicle-configuration-reference.md, section Region).

const fs = require('fs');
const path = require('path');
const { regionData } = require('./tables');

const REGION_FILE = 'settings/configurations/maz_cmu-root.xml';
const REGION_ERROR = `jci/${REGION_FILE}: cannot read the Region node; the region belongs to the firmware image in jci/.`;

// The value of <Node key="Region" .../> in the XML text, or null. Comments are skipped.
function parseRegionValue(xml) {
    const text = xml.replace(/<!--[\s\S]*?-->/g, '');
    for (const tag of text.match(/<Node\b[^>]*>/g) || []) {
        if (/\bkey="Region"/.test(tag)) {
            const value = /\bvalue="(\d+)"/.exec(tag);
            return value ? Number(value[1]) : null;
        }
    }
    return null;
}

// { value, name, guiString }. Throws an Error with the message of the user guide when the file or
// the node is missing or the value is not 0..5; there is no fallback region.
function readRegion(jciDir) {
    let xml;
    try {
        xml = fs.readFileSync(path.join(jciDir, REGION_FILE), 'utf8');
    } catch {
        throw new Error(REGION_ERROR);
    }
    const value = parseRegionValue(xml);
    const entry = regionData.enum.find((candidate) => candidate.value === value);
    if (!entry) {
        throw new Error(REGION_ERROR);
    }
    return { value: entry.value, name: entry.name, guiString: entry.guiString };
}

module.exports = { readRegion, parseRegionValue, REGION_ERROR };
