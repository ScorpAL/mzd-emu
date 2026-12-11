const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const usbBrowse = require('./usbBrowse');
const mediaLibrary = require('./mediaLibrary');

const { FILTER, SORT, ITEM, OBJECT_ID_INVALID } = usbBrowse;

function filter(filterEnum, ids = [], sortOrder = SORT.ALPHABETICAL) {
    return {
        filterEnum,
        idLevel1: ids[0] === undefined ? OBJECT_ID_INVALID : ids[0],
        idLevel2: ids[1] === undefined ? OBJECT_ID_INVALID : ids[1],
        idLevel3: ids[2] === undefined ? OBJECT_ID_INVALID : ids[2],
        sortOrder
    };
}

const A = 'usbStickA';
const B = 'usbStickB';

const page = (volume, f, offset = 0, count = 1000) => usbBrowse.browse(volume, f, offset, count);
const names = (reply) => reply.itemList.map((item) => item.itemName);
const id = (volume, entity, name) => usbBrowse.idOfName(volume, entity, name);

describe('usbBrowse', () => {
    beforeEach(() => mediaLibrary.reset());

    describe('the metadata lists', () => {
        it('list the artists, albums and genres of the playable files, sorted, the empty name last', () => {
            assert.deepEqual(names(page(A, filter(FILTER.GENRES))), [
                'Classical',
                'Jazz',
                'Pop',
                'Rock',
                ''
            ]);
            const artists = names(page(A, filter(FILTER.ARTISTS)));
            assert.deepEqual(artists.slice(0, 3), ['Fäke Ärtist', 'Fake Band', 'Fake Choir']);
            assert.equal(artists.at(-1), '');
            assert.equal(artists.length, 8);
            const albums = page(A, filter(FILTER.ALBUMS));
            assert.equal(albums.totalCount, 15);
            assert.ok(albums.itemList.every((item) => item.itemType === ITEM.BROWSABLE));
        });

        it('leave out the files that cannot be played', () => {
            const songs = names(
                page(A, filter(FILTER.ALBUM_SONGS, [id(A, 'album', 'Fake Formats')]))
            );
            assert.equal(songs.includes('Fake Lossless'), false);
            assert.equal(songs.length, 3);
        });

        it('list the artists of an album, the albums of an artist and of a genre', () => {
            const hits = id(A, 'album', 'Fake Greatest Hits');
            assert.deepEqual(names(page(A, filter(FILTER.ALBUM_ARTIST, [hits]))), [
                'Fake Duo',
                'Fake Orchestra'
            ]);
            const band = id(A, 'artist', 'Fake Band');
            assert.deepEqual(names(page(A, filter(FILTER.ARTIST_ALBUMS, [band]))), [
                'Fake Album One',
                'Fake Formats',
                'Fake Live'
            ]);
            const jazz = id(A, 'genre', 'Jazz');
            assert.deepEqual(names(page(A, filter(FILTER.GENRE_ALBUM, [jazz]))), [
                'Fake Formats',
                'Fake Jazz Club',
                'Fake Quartet Live',
                'Fake Quartet Sessions'
            ]);
            assert.deepEqual(names(page(A, filter(FILTER.GENRE_ARTISTS, [jazz]))), [
                'Fake Quartet',
                'Fake Trio'
            ]);
            const quartet = id(A, 'artist', 'Fake Quartet');
            assert.deepEqual(names(page(A, filter(FILTER.GENRE_ARTIST_ALBUM, [jazz, quartet]))), [
                'Fake Quartet Live',
                'Fake Quartet Sessions'
            ]);
        });

        it('list the songs by the entities that the levels name', () => {
            const duo = id(A, 'artist', 'Fake Duo');
            const hits = id(A, 'album', 'Fake Greatest Hits');
            const pop = id(A, 'genre', 'Pop');
            assert.equal(page(A, filter(FILTER.ARTIST_SONGS, [duo])).totalCount, 15);
            assert.equal(page(A, filter(FILTER.ALBUM_SONGS, [hits])).totalCount, 10);
            assert.equal(page(A, filter(FILTER.ALBUM_ARTIST_SONGS, [hits, duo])).totalCount, 5);
            assert.equal(page(A, filter(FILTER.ARTIST_ALBUM_SONGS, [duo, hits])).totalCount, 5);
            assert.equal(page(A, filter(FILTER.GENRE_SONGS, [pop])).totalCount, 15);
            assert.equal(page(A, filter(FILTER.GENRE_ARTIST_SONGS, [pop, duo])).totalCount, 15);
            assert.equal(page(A, filter(FILTER.GENRE_ALBUM_SONGS, [pop, hits])).totalCount, 5);
            assert.equal(
                page(A, filter(FILTER.GENRE_ARTIST_ALBUM_SONGS, [pop, duo, hits])).totalCount,
                5
            );
        });

        it('sort the songs of an album by track number, others by title, a title that is missing last', () => {
            const one = id(A, 'album', 'Fake Album One');
            const byTrack = page(A, filter(FILTER.ALBUM_SONGS, [one], SORT.TRACK_INDEX));
            assert.deepEqual(names(byTrack), ['Fake Opening', 'Fake Ballad', 'Fake Interlude']);
            const byTitle = page(A, filter(FILTER.ALBUM_SONGS, [one], SORT.ALPHABETICAL));
            assert.deepEqual(names(byTitle), ['Fake Ballad', 'Fake Interlude', 'Fake Opening']);
            const all = page(A, filter(FILTER.ALL_SONGS));
            assert.equal(all.totalCount, 62);
            assert.equal(all.itemList.at(-1).itemName, '');
            assert.ok(all.itemList.every((item) => item.itemType === ITEM.PLAYABLE));
        });

        it('give the same ids on every request and keep an id to one name', () => {
            const first = page(A, filter(FILTER.ARTISTS));
            const second = page(A, filter(FILTER.ARTISTS));
            assert.deepEqual(first, second);
            for (const item of first.itemList) {
                assert.equal(usbBrowse.nameOf(A, 'artist', item.itemId), item.itemName);
            }
            assert.equal(usbBrowse.nameOf(A, 'artist', 9999), undefined);
        });

        it('list nothing for an id that names nothing', () => {
            assert.deepEqual(page(A, filter(FILTER.ALBUM_SONGS, [9999])), {
                totalCount: 0,
                itemList: [],
                result: 0
            });
        });

        it('are the lists of the stick in the socket asked for, not another one', () => {
            assert.equal(page(B, filter(FILTER.ALL_SONGS)).totalCount, 4);
            assert.deepEqual(names(page(B, filter(FILTER.GENRES))), ['Jazz', 'Rock', '']);
        });

        it('refuse a filter that the service does not know', () => {
            assert.throws(() => page(A, filter(99)), /no list for filterEnum 99/);
        });
    });

    describe('paging', () => {
        it('cuts a page by offset and count and tells the total', () => {
            const all = names(page(A, filter(FILTER.ALL_SONGS)));
            const second = page(A, filter(FILTER.ALL_SONGS), 20, 20);
            assert.equal(second.totalCount, 62);
            assert.deepEqual(names(second), all.slice(20, 40));
            assert.equal(page(A, filter(FILTER.ALL_SONGS), 60, 30).itemList.length, 2);
            assert.equal(page(A, filter(FILTER.ALL_SONGS), 70, 30).itemList.length, 0);
            assert.equal(page(A, filter(FILTER.ALL_SONGS), 0, 0).itemList.length, 0);
            assert.deepEqual(Object.keys(second.itemList[0]), ['itemName', 'itemId', 'itemType']);
        });
    });

    describe('the alphabet', () => {
        it('lists the letters with the index of the first name, -1 for none', () => {
            const letters = usbBrowse.alphabet(A, filter(FILTER.ALL_SONGS));
            assert.deepEqual(letters[0], { letter: '#', index: -1 });
            assert.equal(letters.length, 27);
            const all = names(page(A, filter(FILTER.ALL_SONGS)));
            const b = letters.find((entry) => entry.letter === 'B');
            assert.equal(all[b.index][0], 'B');
            assert.equal(all[b.index - 1][0], 'A');
            assert.equal(letters.find((entry) => entry.letter === 'X').index, -1);
        });

        it('puts an accented name under its letter and leaves a name that is missing out', () => {
            const artists = usbBrowse.alphabet(A, filter(FILTER.ARTISTS));
            assert.equal(artists.find((entry) => entry.letter === 'F').index, 0);
            assert.equal(artists.filter((entry) => entry.index >= 0).length, 1);
        });
    });

    describe('the playlists', () => {
        it('list the playlists with their names and the files in their order', () => {
            const lists = page(A, filter(FILTER.ALL_PLAYLISTS));
            assert.deepEqual(names(lists), ['Fake Favorites.m3u', 'Fake Long Mix.m3u']);
            const favorites = lists.itemList[0].itemId;
            const entries = page(A, filter(FILTER.PLAYLIST_ENTRIES, [favorites], SORT.NONE));
            assert.deepEqual(names(entries), [
                'Fake Opening',
                'Fake Blues',
                'Fake Unicode Tune',
                'Dancing Alone',
                'Ave Fake'
            ]);
            assert.equal(usbBrowse.nameOf(A, 'playlist', favorites), 'Fake Favorites.m3u');
            const long = lists.itemList[1].itemId;
            assert.equal(
                page(A, filter(FILTER.PLAYLIST_ENTRIES, [long], SORT.NONE)).totalCount,
                25
            );
        });
    });

    describe('the folders', () => {
        it('list the folders first, then the files as on the stick, with their item types', () => {
            const root = page(A, filter(FILTER.ALL_CONTENTS_IN_FOLDER, [1]));
            assert.deepEqual(
                root.itemList.map((item) => [item.itemName, item.itemType]),
                [
                    ['Rock', ITEM.BROWSABLE],
                    ['Jazz', ITEM.BROWSABLE],
                    ['Formats', ITEM.BROWSABLE],
                    ['Albums', ITEM.BROWSABLE],
                    ['fake-unicode.mp3', ITEM.PLAYABLE],
                    ['no tags.mp3', ITEM.PLAYABLE]
                ]
            );
            const formats = root.itemList[2].itemId;
            const inside = page(A, filter(FILTER.ALL_CONTENTS_IN_FOLDER, [formats]));
            assert.deepEqual(
                inside.itemList.map((item) => [item.itemName, item.itemType]),
                [
                    ['Fake Waveform.wav', ITEM.PLAYABLE],
                    ['Fake Vorbis.ogg', ITEM.PLAYABLE],
                    ['Fake Radio Edit.aac', ITEM.PLAYABLE],
                    ['Fake Lossless.flac', ITEM.NON_PLAYABLE]
                ]
            );
        });

        it('know the root as folder 1 and the parent of every folder', () => {
            assert.deepEqual(usbBrowse.folderInfo(A, 1), {
                result: 0,
                parentId: 0,
                parentName: '',
                folderName: ''
            });
            const root = page(A, filter(FILTER.ALL_CONTENTS_IN_FOLDER, [1]));
            const rock = root.itemList[0].itemId;
            const rockItems = page(A, filter(FILTER.ALL_CONTENTS_IN_FOLDER, [rock]));
            const live = rockItems.itemList.find((item) => item.itemName === 'Live');
            assert.deepEqual(usbBrowse.folderInfo(A, live.itemId), {
                result: 0,
                parentId: rock,
                parentName: 'Rock',
                folderName: 'Live'
            });
            assert.deepEqual(usbBrowse.folderInfo(A, rock).parentId, 1);
            assert.equal(usbBrowse.nameOf(A, 'folder', rock), 'Rock');
            assert.throws(() => usbBrowse.folderInfo(A, 9999), /no folder/);
        });

        it('list every file under a folder for the all songs row', () => {
            const all = page(A, filter(FILTER.ALL_SUBFOLDER_ENTRIES_IN_FOLDER, [1]));
            assert.equal(all.totalCount, 63);
            assert.ok(all.itemList.every((item) => item.itemType !== ITEM.BROWSABLE));
            assert.equal(
                all.itemList.filter((item) => item.itemType === ITEM.NON_PLAYABLE).length,
                1
            );
        });
    });

    describe('the playing list of a list', () => {
        it('is the playable songs of the list in its order, with the place of the chosen one', () => {
            const one = id(A, 'album', 'Fake Album One');
            const f = filter(FILTER.ALBUM_SONGS, [one], SORT.TRACK_INDEX);
            const queue = usbBrowse.queueFor(A, f, 1);
            assert.deepEqual(
                queue.files.map((file) => file.tags.title),
                ['Fake Opening', 'Fake Ballad', 'Fake Interlude']
            );
            assert.equal(queue.index, 1);
            assert.equal(usbBrowse.queueFor(A, f, 3), null);
        });

        it('counts the subfolders and the files that cannot be played in a folder, but not in the queue', () => {
            const root = page(A, filter(FILTER.ALL_CONTENTS_IN_FOLDER, [1]));
            const formats = root.itemList[2].itemId;
            const f = filter(FILTER.ALL_CONTENTS_IN_FOLDER, [formats]);
            const queue = usbBrowse.queueFor(A, f, 1);
            assert.deepEqual(
                queue.files.map((file) => file.name),
                ['Fake Waveform.wav', 'Fake Vorbis.ogg', 'Fake Radio Edit.aac']
            );
            assert.equal(queue.index, 1);
            assert.equal(usbBrowse.queueFor(A, f, 3), null, 'the FLAC cannot be played');
            const top = usbBrowse.queueFor(A, filter(FILTER.ALL_CONTENTS_IN_FOLDER, [1]), 4);
            assert.equal(top.files.length, 2);
            assert.equal(top.index, 0);
            assert.equal(
                usbBrowse.queueFor(A, filter(FILTER.ALL_CONTENTS_IN_FOLDER, [1]), 0),
                null
            );
        });

        it('finds the row of a file in a list', () => {
            const songs = mediaLibrary.getVolume(A).files;
            const ballad = songs.find((file) => file.name === '02 Fake Ballad.mp3');
            const all = names(page(A, filter(FILTER.ALL_SONGS)));
            assert.equal(
                usbBrowse.listIndexOf(A, filter(FILTER.ALL_SONGS), ballad),
                all.indexOf('Fake Ballad')
            );
            const flac = songs.find((file) => file.format === 'flac');
            assert.equal(usbBrowse.listIndexOf(A, filter(FILTER.ALL_SONGS), flac), -1);
            assert.deepEqual(usbBrowse.idsOfFile(A, ballad), {
                artist: id(A, 'artist', 'Fake Band'),
                album: id(A, 'album', 'Fake Album One'),
                genre: id(A, 'genre', 'Rock')
            });
        });
    });
});
