const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { readRegion, parseRegionValue, REGION_ERROR } = require('./region');
const { JCI_DIR } = require('./index');

const ROOT_XML = `<?xml version="1.0"?>
<Registry>
    <!-- Region: 1-EU, 2-NA, 3-4A, 4-ChinaTaiwan, 5-JP -->
    <Node key="Region" data="S16" value="$VALUE"/>
    <Node key="Other" data="S16" value="9"/>
</Registry>
`;

describe('region', () => {
    let dir;

    beforeEach(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mzd-region-'));
        fs.mkdirSync(path.join(dir, 'settings', 'configurations'), { recursive: true });
    });

    afterEach(() => {
        fs.rmSync(dir, { recursive: true, force: true });
    });

    function writeRoot(text) {
        fs.writeFileSync(path.join(dir, 'settings', 'configurations', 'maz_cmu-root.xml'), text);
    }

    it(
        'reads the Region node of the jci tree',
        {
            skip: fs.existsSync(JCI_DIR)
                ? false
                : 'SKIPPED: the firmware tree jci/ is not present, so this check against the real firmware did not run'
        },
        () => {
            assert.deepEqual(readRegion(JCI_DIR), {
                value: 1,
                name: 'EU',
                guiString: 'Region_Europe'
            });
        }
    );

    it('maps every value 0..5 to the string the GUI receives', () => {
        const expected = [
            'Undefined',
            'Region_Europe',
            'Region_NorthAmerica',
            'Region_4A',
            'Region_ChinaTaiwan',
            'Region_Japan'
        ];
        for (const [value, guiString] of expected.entries()) {
            writeRoot(ROOT_XML.replace('$VALUE', String(value)));
            assert.equal(readRegion(dir).guiString, guiString);
            assert.equal(readRegion(dir).value, value);
        }
    });

    it('ignores a Region node inside a comment and an attribute order change', () => {
        writeRoot(
            '<!-- <Node key="Region" value="3"/> -->\n<Node value="5" data="S16" key="Region"/>'
        );
        assert.equal(readRegion(dir).guiString, 'Region_Japan');
    });

    it('does not start without the file, without the node or with a value outside 0..5', () => {
        const message =
            'jci/settings/configurations/maz_cmu-root.xml: cannot read the Region node; the region belongs to the firmware image in jci/.';
        assert.equal(REGION_ERROR, message);
        assert.throws(() => readRegion(dir), { message });
        writeRoot('<Registry><Node key="Other" value="1"/></Registry>');
        assert.throws(() => readRegion(dir), { message });
        writeRoot(ROOT_XML.replace('$VALUE', '6'));
        assert.throws(() => readRegion(dir), { message });
        writeRoot(ROOT_XML.replace('$VALUE', 'x'));
        assert.throws(() => readRegion(dir), { message });
        writeRoot('<Node key="Region" data="S16"/>');
        assert.throws(() => readRegion(dir), { message });
        // 12 is not region 1 or 2, and a key that only ends in Region is not the region.
        writeRoot(ROOT_XML.replace('$VALUE', '12'));
        assert.throws(() => readRegion(dir), { message });
        writeRoot('<Node monkey="Region" value="1"/>');
        assert.throws(() => readRegion(dir), { message });
    });

    it('parses the value of the node only', () => {
        assert.equal(parseRegionValue('<Node key="RegionX" value="2"/>'), null);
        assert.equal(parseRegionValue('<Node key="Region" value="2"/>'), 2);
    });
});
