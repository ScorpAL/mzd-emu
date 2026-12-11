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

    describe('the USB sticks', () => {
        it('are volumes of kind usb with a fake device name and the type UMASS', () => {
            assert.deepEqual(mediaLibrary.volumeNames('usb'), ['usbStickA', 'usbStickB']);
            assert.deepEqual(mediaLibrary.volumeNames('dataCd'), ['dataCd']);
            for (const name of mediaLibrary.volumeNames('usb')) {
                const volume = mediaLibrary.getVolume(name);
                assert.match(volume.deviceName, /^STICK [AB]$/);
                assert.equal(volume.deviceType, 'UMASS');
            }
        });

        it('keep the order of the fixture as the playing list, without the files that cannot be played', () => {
            const all = mediaLibrary.getVolume('usbStickA').files.map((f) => f.name);
            assert.equal(all[0], '01 Fake Opening.mp3');
            assert.ok(all.includes('Fake Lossless.flac'));
            const playing = mediaLibrary.playlistOf('usbStickA').map((f) => f.name);
            assert.equal(playing.includes('Fake Lossless.flac'), false);
            assert.equal(playing.length, all.length - 1);
            assert.deepEqual(
                mediaLibrary
                    .playlistOf('usbStickA')
                    .slice(0, 12)
                    .map((f) => f.format),
                ['mp3', 'mp3', 'mp3', 'mp3', 'mp3', 'wma', 'mp3', 'wav', 'ogg', 'aac', 'mp3', 'mp3']
            );
        });

        it('keep the track number of a song outside its tags, and 0 when it has none', () => {
            const files = mediaLibrary.getVolume('usbStickA').files;
            assert.equal(files.find((f) => f.name === '02 Fake Ballad.mp3').trackNumber, 2);
            assert.equal(files.find((f) => f.name === 'no tags.mp3').trackNumber, 0);
            assert.deepEqual(Object.keys(files[0].tags).sort(), [
                'album',
                'artist',
                'genre',
                'title'
            ]);
        });

        it('hold the playlists of a stick as files of the stick, in order', () => {
            const [favorites, long] = mediaLibrary.getVolume('usbStickA').playlists;
            assert.equal(favorites.name, 'Fake Favorites.m3u');
            assert.equal(favorites.files[0].name, '01 Fake Opening.mp3');
            assert.equal(long.files.length, 25);
            assert.deepEqual(mediaLibrary.getVolume('usbStickB').playlists.length, 1);
            assert.deepEqual(mediaLibrary.getVolume('dataCd').playlists, []);
        });

        it('give the big stick more songs than a page of a list holds and the small one few', () => {
            assert.ok(mediaLibrary.playlistOf('usbStickA').length > 45);
            assert.equal(mediaLibrary.playlistOf('usbStickB').length, 4);
        });

        it('pass an empty title on as it is (a data disc shows the file name)', () => {
            const stick = mediaLibrary
                .getVolume('usbStickA')
                .files.find((f) => f.name === 'no tags.mp3');
            assert.deepEqual(stick.tags, { title: '', artist: '', album: '', genre: '' });
            assert.equal(
                mediaLibrary.getVolume('dataCd').files.find((f) => f.name === 'no tags.mp3').tags
                    .title,
                'no tags'
            );
        });

        it('know which formats the scanner plays', () => {
            assert.deepEqual(mediaLibrary.PLAYABLE_FORMATS, [
                'mp3',
                'wma',
                'wav',
                'aac',
                'm4a',
                'mp4',
                'ogg',
                'oga'
            ]);
            const flac = mediaLibrary.getVolume('usbStickA').files.find((f) => f.format === 'flac');
            assert.equal(flac.playable, false);
        });

        it('give a file without a cover no art', () => {
            const aac = mediaLibrary.getVolume('usbStickA').files.find((f) => f.format === 'aac');
            assert.equal(aac.art, null);
        });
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
