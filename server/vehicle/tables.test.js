const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const tables = require('./tables');

// The firmware tables, by hand-picked cases. That the data files are the bytes of the firmware is
// the job of data.test.js.
describe('vehicle tables', () => {
    describe('model table', () => {
        const model = (vehicleType, brand, vehiclePic, cmuType) =>
            tables.convertModel({ vehicleType, brand, vehiclePic, cmuType });

        it('gives the model of each family', () => {
            for (const [raw, name] of [
                [[54, 7, 0, -1], 'J36'],
                [[3, 7, 0, 3], 'J03A'],
                [[3, 9, 2, 3], 'J03G'],
                [[113, 7, 0, 3], 'J71'],
                [[83, 8, 2, 3], 'J53'],
                [[18, 7, 2, 3], 'J12A'],
                [[120, 8, 2, 3], 'J78A'],
                [[114, 8, 2, 3], 'J72A']
            ]) {
                assert.equal(model(...raw).name, name, raw.join());
            }
        });

        it('takes a wildcard column for any value, and the first matching row wins', () => {
            // Row 0 (cmuType 3) comes before row 1 (cmuType any) for the same vehicle type.
            assert.equal(model(54, 8, 2, 3).name, 'J36IPM');
            assert.equal(model(54, 8, 2, 0).name, 'J36');
        });

        it('forces cmuConfig to 1 for cmuType above 3 or -1', () => {
            assert.equal(model(54, 7, 0, -1).cmuConfig, 1);
            assert.equal(model(54, 8, 2, 0).cmuConfig, 0);
            assert.equal(model(18, 7, 2, 1).cmuConfig, 0);
            assert.equal(model(3, 7, 0, 9).cmuConfig, 1);
        });

        it('gives Undefined, shown as J36 to the GUI, when no row matches; -1 is no wildcard input', () => {
            for (const raw of [
                [-1, -1, -1, -1],
                [3, 8, 0, 3]
            ]) {
                const result = model(...raw);
                assert.equal(result.name, 'Undefined', raw.join());
                assert.equal(result.guiString, 'SETTINGS_VehicleModelType_J36');
                assert.equal(result.row, null);
            }
        });

        it('has no row for J03F and J03W; every other name expands to a raw set that gives it back', () => {
            assert.deepEqual(
                tables.model.enum.filter((e) => !e.reachable).map((e) => e.name),
                ['Undefined', 'J03F', 'J03W']
            );
            for (const entry of tables.model.enum.filter((e) => e.reachable)) {
                const expansion = tables.modelExpansions[entry.name];
                assert.equal(tables.convertModel(expansion).name, entry.name, entry.name);
            }
            assert.equal(tables.modelExpansions.J03F, null);
            assert.equal(tables.modelExpansions.J03W, null);
        });

        it('fills the wildcard columns of an expansion with the registry defaults', () => {
            assert.deepEqual(tables.modelExpansions.J36, {
                row: 1,
                vehicleType: 54,
                brand: 7,
                vehiclePic: 0,
                cmuType: -1
            });
        });
    });

    describe('destination priority table', () => {
        const resolve = (destinationCode, canada, mexico, brazil) =>
            tables.prioritizeDestination({ destinationCode, canada, mexico, brazil });

        it('moves code 2 to MX or CA by the flags, and code 9 to BR with Brazil', () => {
            assert.equal(resolve(2, 0, 0, 0).name, 'NA');
            assert.equal(resolve(2, 0, 1, 0).name, 'MX');
            assert.equal(resolve(2, 1, 0, 0).name, 'CA');
            assert.equal(resolve(2, 1, 1, 0).value, 10, 'Mexico is tested before Canada');
            assert.equal(resolve(9, 0, 0, 1).value, 11);
            assert.equal(resolve(10, 1, 0, 0).value, 12);
            assert.equal(resolve(12, 0, 0, 0).value, 2);
        });

        it('leaves a code that matches no row as written, and sends UNKNOWN', () => {
            const result = resolve(0, 0, 0, 0);
            assert.equal(result.value, 0);
            assert.equal(result.row, null);
            assert.equal(result.guiString, 'UNKNOWN UIA_SYSSETTINGS_Destination');
        });

        it('sends UNKNOWN for the names the GUI does not know, and CT by its name', () => {
            const unknown = tables.destination.enum
                .filter((e) => e.guiString.startsWith('UNKNOWN'))
                .map((e) => e.registryName);
            assert.deepEqual(unknown, ['UK', 'AU', 'RHD', 'LHD', 'BR']);
            assert.equal(resolve(8, 0, 0, 0).guiString, 'SETTINGS_Destination_CT');
        });

        it('expands every profile name to a raw set that gives the name back', () => {
            const names = Object.keys(tables.destinationExpansions);
            assert.deepEqual(names, ['JP', 'NA', 'EU', 'CT', '4A', 'MX', 'CA']);
            for (const name of names) {
                assert.equal(
                    tables.prioritizeDestination(tables.destinationExpansions[name]).name,
                    name
                );
            }
        });
    });

    describe('DSP table', () => {
        const modelValue = (name) => tables.model.enum.find((entry) => entry.name === name).value;
        const select = ([modelName, bose, dspMic, micType, roofType, vehiclePic]) =>
            tables.selectDsp({
                modelValue: modelValue(modelName),
                bose,
                dspMic,
                micType,
                roofType,
                vehiclePic
            });

        it('selects the file of a row', () => {
            assert.equal(select(['J78A', 1, 0, 1, 0, 0]).file, 'dsp_hoshiden_J78-Bose.xml');
            assert.equal(select(['J72A', 0, 0, 1, 0, 0]).file, 'dsp_hoshiden_J72-NoBose.xml');
        });

        it('tests the roof type only for J12A', () => {
            assert.equal(select(['J12A', 1, 0, 0, 0, 0]).file, 'dsp_J12_Soft-Bose.xml');
            assert.equal(select(['J12A', 1, 0, 0, 1, 0]).file, 'dsp_J12_Hard-Bose.xml');
            assert.equal(select(['J12A', 1, 0, 0, 2, 0]).matched, false);
        });

        it('uses the J72K file for vehiclePic 1, but only for the J72A rows that list it', () => {
            assert.equal(select(['J72A', 1, 0, 1, 0, 1]).file, 'dsp_hoshiden_J72K-Bose.xml');
            assert.equal(select(['J72A', 0, 0, 1, 0, 1]).file, 'dsp_hoshiden_J72K-NoBose.xml');
            const array = select(['J72A', 1, 1, 2, 0, 1]);
            assert.equal(array.file, 'dsp_J72Array2-Bose.xml');
            assert.equal(array.vehiclePicOverride, false);
        });

        it('keeps the link unchanged, and names the new unit link, when no row matches', () => {
            assert.deepEqual(select(['J78A', 1, 0, 0, 0, 0]), {
                matched: false,
                row: null,
                file: 'dsp_J36A-Default.xml',
                linkChanged: false,
                vehiclePicOverride: false,
                missingFile: null
            });
            assert.equal(select(['Undefined', 1, 0, 1, 0, 0]).matched, false);
        });

        it('falls back to dsp_J36A-Bose.xml when the chosen file is missing', () => {
            const result = tables.selectDsp(
                {
                    modelValue: modelValue('J78A'),
                    bose: 1,
                    dspMic: 0,
                    micType: 1,
                    roofType: 0,
                    vehiclePic: 0
                },
                (name) => name !== 'dsp_hoshiden_J78-Bose.xml'
            );
            assert.equal(result.file, 'dsp_J36A-Bose.xml');
            assert.equal(result.missingFile, 'dsp_hoshiden_J78-Bose.xml');
        });
    });

    describe('installed flags', () => {
        const none = { distanceSelectable: false, temperatureSelectable: false };

        it('starts from VehicleStatus 0x03000000, whose two bits are the unit flags', () => {
            const both = { distanceSelectable: true, temperatureSelectable: true };
            assert.deepEqual(tables.installedMasks([], both), {
                VehicleStatus: 0x03000000,
                VehicleStatus2: 0
            });
            assert.equal(
                tables.installedMasks([], { ...both, distanceSelectable: false }).VehicleStatus,
                0x02000000
            );
        });

        it('sets one bit per item, as unsigned numbers; ParkingSensor has no bit', () => {
            assert.deepEqual(tables.installedMasks(['WalkAway', 'DA', 'AHBC', 'SCBS'], none), {
                VehicleStatus: 0x80000001,
                VehicleStatus2: 0x41
            });
            assert.equal(tables.installedMasks(['SCBS_J36IPM'], none).VehicleStatus2, 0x80);
            assert.equal(tables.installedMasks(['ParkingSensor'], none).VehicleStatus, 0);
        });
    });

    describe('equipment combinations', () => {
        const setsOf = (name) =>
            tables.FAMILIES.find((family) => family.name === name).sets.map((set) => set.join());

        it('one radar code decides DRSS, SBS and FOW; FOW and SBS never come together without DRSS', () => {
            const sets = setsOf('PCS/MRCC');
            assert.ok(sets.includes('DRSS,FOW,SBS'));
            assert.ok(sets.includes('FOW'));
            assert.ok(!sets.includes('FOW,SBS'));
        });

        it('one camera code pair decides LDW, HBC, AHBC, LAS and MRCC; MRCC needs LAS', () => {
            const sets = setsOf('FSC/LKA');
            assert.ok(sets.includes('AHBC,LAS,MRCC'));
            assert.ok(sets.includes('LAS,MRCC'));
            assert.ok(!sets.includes('MRCC'));
            assert.ok(!sets.includes('AHBC,HBC'));
        });
    });
});
