const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const tables = require('./tables');
const { JCI_DIR } = require('./index');

const SETTINGS_LIB = path.join(JCI_DIR, 'settings', 'svcjciblmsettings.so');
const hasFirmware = fs.existsSync(SETTINGS_LIB);

// Reads little-endian int32 values at a virtual address of a 32-bit ELF file.
function elfReader(file) {
    const bytes = fs.readFileSync(file);
    assert.equal(bytes.toString('latin1', 0, 4), '\x7fELF');
    const phoff = bytes.readUInt32LE(28);
    const phentsize = bytes.readUInt16LE(42);
    const phnum = bytes.readUInt16LE(44);
    const loads = [];
    for (let i = 0; i < phnum; i++) {
        const at = phoff + i * phentsize;
        if (bytes.readUInt32LE(at) === 1) {
            loads.push({
                offset: bytes.readUInt32LE(at + 4),
                vaddr: bytes.readUInt32LE(at + 8),
                filesz: bytes.readUInt32LE(at + 16)
            });
        }
    }
    function offsetOf(address, length) {
        const load = loads.find(
            (l) => address >= l.vaddr && address + length <= l.vaddr + l.filesz
        );
        assert.ok(load, `address 0x${address.toString(16)} is not in a loaded segment`);
        return load.offset + (address - load.vaddr);
    }
    return {
        ints(address, count) {
            const base = offsetOf(address, count * 4);
            return Array.from({ length: count }, (_, i) => bytes.readInt32LE(base + i * 4));
        },
        text(address, length) {
            const base = offsetOf(address, length);
            const raw = bytes.toString('latin1', base, base + length);
            return raw.slice(0, raw.indexOf('\0'));
        }
    };
}

const wild = (value) => (value === tables.model.wildcard ? -1 : value);

describe('vehicle data files', () => {
    it('records a source for every table', () => {
        for (const data of [
            tables.model,
            tables.destination,
            tables.dsp,
            tables.flags,
            tables.hardware,
            tables.signals,
            tables.regionData,
            tables.rawInputs,
            tables.startValues
        ]) {
            assert.ok(data.source && Object.keys(data.source).length > 0);
        }
        for (const table of [tables.model, tables.destination, tables.dsp]) {
            assert.match(table.source.library, /^jci\/settings\/svcjciblmsettings\.so$/);
            assert.match(table.source.table, /^0x[0-9a-f]+$/);
            for (const row of table.rows) {
                assert.match(row.address, /^0x[0-9a-f]+$/);
            }
        }
        assert.match(tables.flags.source.itemsLibrary, /^jci\/mmui\/uia\/libjciuia\w+\.so$/);
        for (const flag of tables.flags.items) {
            assert.match(flag.address, /^0x[0-9a-f]+$/);
        }
        for (const flag of tables.flags.signalFlags) {
            assert.match(flag.source.library, /^jci\/mmui\/uia\/libjciuia\w+\.so$/);
            assert.match(flag.source.address, /^0x[0-9a-f]+$/);
        }
    });

    it('has one start value, with its reason, for each profile field', () => {
        const paths = tables.startValues.fields.map((f) => f.path);
        assert.equal(new Set(paths).size, paths.length);
        for (const field of tables.startValues.fields) {
            assert.ok(field.source, field.path);
        }
    });

    describe(
        'against the firmware libraries in jci/',
        {
            skip: hasFirmware
                ? false
                : 'SKIPPED: the firmware tree jci/ is not present, so this check against the real firmware did not run'
        },
        () => {
            const elf = hasFirmware ? elfReader(SETTINGS_LIB) : null;

            it('matches the model table bytes', () => {
                const source = tables.model.source;
                assert.equal(source.rowSize, 24);
                for (const row of tables.model.rows) {
                    const address = parseInt(row.address, 16);
                    assert.equal(address, parseInt(source.table, 16) + row.row * 24);
                    assert.deepEqual(elf.ints(address, 6), [
                        row.vehicleType,
                        wild(row.brand),
                        wild(row.vehiclePic),
                        wild(row.cmuType),
                        row.modelValue,
                        row.cmuConfig
                    ]);
                }
            });

            it('matches the destination priority table bytes and its terminator', () => {
                const base = parseInt(tables.destination.source.table, 16);
                for (const row of tables.destination.rows) {
                    assert.deepEqual(elf.ints(parseInt(row.address, 16), 5), [
                        row.destinationCode,
                        wild(row.canada),
                        wild(row.mexico),
                        wild(row.brazil),
                        row.result
                    ]);
                }
                assert.deepEqual(elf.ints(base + 23 * 20, 5), [0, -1, -1, -1, 0]);
            });

            it('matches the DSP table bytes and the file name table', () => {
                for (const row of tables.dsp.rows) {
                    const model = tables.model.enum.find((entry) => entry.name === row.model);
                    assert.deepEqual(elf.ints(parseInt(row.address, 16), 6), [
                        model.value,
                        row.bose,
                        wild(row.dspMic),
                        wild(row.micType),
                        row.fileIndex,
                        wild(row.roofType)
                    ]);
                    assert.equal(tables.dsp.files[row.fileIndex].file, row.file);
                }
                for (const entry of tables.dsp.files) {
                    const at = 0xf61d0 + entry.index * 0x84;
                    assert.equal(elf.ints(at, 1)[0], entry.index);
                    assert.equal(elf.text(at + 4, 128), `/jci/dsp/${entry.file}`);
                }
            });

            it('has a file in jci/dsp/ for every file the table can choose', () => {
                for (const entry of tables.dsp.files) {
                    assert.ok(
                        fs.existsSync(path.join(JCI_DIR, 'dsp', entry.file)),
                        `${entry.file} is missing in jci/dsp/`
                    );
                }
            });

            it('has the registry defaults of the raw inputs in blm_settings-system.xml', () => {
                const xml = fs.readFileSync(
                    path.join(JCI_DIR, 'settings', 'configurations', 'blm_settings-system.xml'),
                    'utf8'
                );
                for (const key of [
                    'VehicleType',
                    'Brand',
                    'VehiclePic',
                    'CMUType',
                    'VehicleStatus'
                ]) {
                    assert.match(xml, new RegExp(`key="${key}"`), key);
                }
                const node = (name) => new RegExp(`<Node[^>]*key="${name}"[^>]*>`).exec(xml)[0];
                assert.match(node('VehicleStatus'), /value="50331648"/);
                assert.match(node('VehicleType'), /value="54"/);
                assert.match(node('Brand'), /value="7"/);
                assert.match(node('CMUType'), /value="-1"/);
            });

            it('logs the three states of the CD/DVD unit configuration status in svcjcicd.so', () => {
                const library = fs.readFileSync(path.join(JCI_DIR, 'cd', 'svcjcicd.so'), 'latin1');
                const logged = (name) => `Received configuration status from VBS: ${name}`;
                assert.ok(library.includes(logged('DEVICE_NOT_CONNECTED')));
                for (const entry of tables.signals.cdDvdConfigStatus.values.slice(0, 2)) {
                    assert.ok(library.includes(logged(entry.label)), entry.label);
                }
            });
        }
    );
});
