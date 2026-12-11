const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const mediaLibrary = require('./mediaLibrary');
const { loadFixture } = require('../../fixtures');

describe('mediaLibrary (fixtures/media-library.json)', () => {
    const library = loadFixture('media-library');

    it('is marked fake, and every file of a volume names a track of the library', () => {
        assert.equal(library._fake, true);
        for (const volume of Object.values(library.volumes)) {
            for (const file of volume.files) {
                assert.ok(library.tracks[file.track], file.track);
            }
        }
    });

    it('carries tag fields only, no audio data and no parser: title, artist, album, genre', () => {
        for (const track of Object.values(library.tracks)) {
            assert.deepEqual(Object.keys(track.tags).sort(), ['album', 'artist', 'genre', 'title']);
            assert.ok(Number.isInteger(track.durationSec));
        }
    });

    it('lists a folder with its folders first, then its files, with absolute indexes', () => {
        const root = mediaLibrary.getVolume('dataCd').root;
        assert.deepEqual(
            mediaLibrary.listOf(root).map((e) => [e.index, e.type, e.name]),
            [
                [0, 'folder', 'Rock'],
                [1, 'folder', 'Jazz'],
                [2, 'file', 'fake-unicode.mp3'],
                [3, 'file', 'no tags.mp3']
            ]
        );
        const rock = mediaLibrary.folderAt('dataCd', ['Rock']);
        assert.deepEqual(
            mediaLibrary.listOf(rock).map((e) => e.name),
            ['Live', '01 Fake Opening.mp3', '02 Fake Ballad.mp3', '03 Fake Interlude.mp3']
        );
        assert.equal(mediaLibrary.folderAt('dataCd', ['Rock', 'Live']).files.length, 2);
        assert.equal(mediaLibrary.folderAt('dataCd', ['Nope']), undefined);
    });

    it('shows no limit: a folder deeper than the fixture is just a path', () => {
        assert.equal(mediaLibrary.folderAt('dataCd', ['Rock', 'Live', 'Deeper']), undefined);
    });

    it('gives a missing title the file name without its extension, and the other tags stay empty', () => {
        const file = mediaLibrary
            .getVolume('dataCd')
            .root.files.find((f) => f.name === 'no tags.mp3');
        assert.deepEqual(file.tags, { title: 'no tags', artist: '', album: '', genre: '' });
    });

    it('keeps non-ASCII tags as they are', () => {
        const file = mediaLibrary
            .getVolume('dataCd')
            .root.files.find((f) => f.name === 'fake-unicode.mp3');
        assert.equal(file.tags.artist, 'Fäke Ärtist');
    });

    it('refuses a volume that the fixture does not have', () => {
        assert.throws(() => mediaLibrary.getVolume('nope'), /no volume/);
    });
});

describe('the fake covers (fixtures/art)', () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const library = loadFixture('media-library');
    const dir = path.join(__dirname, '..', '..', 'fixtures', 'art');

    it('every cover of the table is a small PNG file of the folder', () => {
        for (const file of Object.values(library.art)) {
            const bytes = fs.readFileSync(path.join(dir, file));
            assert.deepEqual(
                [...bytes.subarray(0, 8)],
                [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
            );
            assert.ok(bytes.length < 20000, `${file} is ${bytes.length} bytes`);
        }
    });

    it('every cover of a track is in the table, and a file gets its URL', () => {
        for (const track of Object.values(library.tracks)) {
            assert.ok(!track.art || library.art[track.art], track.art);
        }
        const files = mediaLibrary.folderAt('dataCd', ['Rock']).files;
        assert.equal(files[0].art, '/emulator/art/art-sunset.png');
        const none = mediaLibrary
            .getVolume('dataCd')
            .root.files.find((f) => f.name === 'no tags.mp3');
        assert.equal(none.art, null);
    });
});
