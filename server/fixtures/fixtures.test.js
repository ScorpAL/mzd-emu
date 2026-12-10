const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { loadFixture, fixtureNames } = require('./index');

describe('fixtures', () => {
    it('every fixture of the folder says "_fake": true, and the README says so too', () => {
        for (const name of fixtureNames()) {
            assert.equal(loadFixture(name)._fake, true, name);
        }
        assert.match(fs.readFileSync(path.join(__dirname, 'README.md'), 'utf8'), /fake data/i);
    });

    describe('loadFixture', () => {
        function folderWith(t, files) {
            const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mzd-fixtures-'));
            t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
            for (const [name, content] of Object.entries(files)) {
                fs.writeFileSync(path.join(dir, name), content);
            }
            return dir;
        }

        it('loads a fixture marked fake', (t) => {
            const dir = folderWith(t, { 'a-b.json': '{"_fake": true, "x": 1}' });
            assert.deepEqual(loadFixture('a-b', dir), { _fake: true, x: 1 });
        });

        it('refuses a file that is not marked fake, or marked any other way', (t) => {
            const dir = folderWith(t, {
                'plain.json': '{"x": 1}',
                'string.json': '{"_fake": "true"}',
                'false.json': '{"_fake": false}',
                'list.json': '[1]',
                'null.json': 'null'
            });
            for (const name of ['plain', 'string', 'false', 'list', 'null']) {
                assert.throws(() => loadFixture(name, dir), /not marked "_fake": true/, name);
            }
        });

        it('refuses a name that could leave the folder', () => {
            for (const name of ['../index', 'a/b', '', 'A', 'a.b']) {
                assert.throws(() => loadFixture(name), /Not a fixture name/, name);
            }
        });

        it('lists only the JSON files, sorted', (t) => {
            const dir = folderWith(t, { 'b.json': '{}', 'a.json': '{}', 'README.md': '' });
            assert.deepEqual(fixtureNames(dir), ['a', 'b']);
        });
    });
});
