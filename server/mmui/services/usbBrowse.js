const mediaLibrary = require('./mediaLibrary');

// The lists of a USB stick, as the media service (usbms) answers the GUI: artists, albums, genres, songs,
// playlists and the folders, built from the files of a fake volume (analysis 23b, sections 2.3, 3.2
// and 4). The service is pure data: a volume name and a filter in, items out; the APPSDK replies
// (appsdk/services.js) and the USB audio application (uia/usbaudioApp.js) are its clients.
//
// A filter is what the GUI sends, { filterEnum, idLevel1, idLevel2, idLevel3, sortOrder }; the ids that a
// filterEnum reads are listed in LEVELS below (the GUI's _browsingTable, usbaudioApp.js:958). The ids
// are the emulator's own, stable integers counted from 1 in the order of the files of the fixture (EC 71);
// 2147483647 (OBJECT_ID_INVALID) means "no id". Only the playable files are in the metadata lists; the
// folder lists show every file, a file that cannot be played as non-playable.

const FILTER = {
    ALBUMS: 0,
    ALBUM_ARTIST: 1,
    ALBUM_ARTIST_SONGS: 2,
    ALBUM_SONGS: 3,
    ALL_CONTENTS_IN_FOLDER: 4,
    ALL_PLAYLISTS: 5,
    ALL_SONGS: 6,
    ALL_SUBFOLDER_ENTRIES_IN_FOLDER: 7,
    ARTISTS: 8,
    ARTIST_ALBUMS: 9,
    ARTIST_ALBUM_SONGS: 10,
    ARTIST_SONGS: 11,
    GENRES: 14,
    GENRE_ALBUM: 15,
    GENRE_ALBUM_SONGS: 16,
    GENRE_ARTISTS: 17,
    GENRE_ARTIST_ALBUM: 18,
    GENRE_ARTIST_ALBUM_SONGS: 19,
    GENRE_ARTIST_SONGS: 20,
    GENRE_SONGS: 21,
    PLAYLIST_ENTRIES: 22
};
const SORT = { NONE: 0, ALPHABETICAL: 1, TRACK_INDEX: 2 };
const ITEM = { BROWSABLE: 1, PLAYABLE: 2, NON_PLAYABLE: 3 };
const OBJECT_ID_INVALID = 2147483647;
const ROOT_FOLDER_ID = 1;

// What each filterEnum selects: `list` is what the reply lists (an entity, or songs), `levels` are the
// entities that idLevel1..3 name.
const LEVELS = {
    [FILTER.ALBUMS]: { list: 'album', levels: [] },
    [FILTER.ALBUM_ARTIST]: { list: 'artist', levels: ['album'] },
    [FILTER.ALBUM_ARTIST_SONGS]: { list: 'song', levels: ['album', 'artist'] },
    [FILTER.ALBUM_SONGS]: { list: 'song', levels: ['album'] },
    [FILTER.ALL_PLAYLISTS]: { list: 'playlist', levels: [] },
    [FILTER.ALL_SONGS]: { list: 'song', levels: [] },
    [FILTER.ARTISTS]: { list: 'artist', levels: [] },
    [FILTER.ARTIST_ALBUMS]: { list: 'album', levels: ['artist'] },
    [FILTER.ARTIST_ALBUM_SONGS]: { list: 'song', levels: ['artist', 'album'] },
    [FILTER.ARTIST_SONGS]: { list: 'song', levels: ['artist'] },
    [FILTER.GENRES]: { list: 'genre', levels: [] },
    [FILTER.GENRE_ALBUM]: { list: 'album', levels: ['genre'] },
    [FILTER.GENRE_ALBUM_SONGS]: { list: 'song', levels: ['genre', 'album'] },
    [FILTER.GENRE_ARTISTS]: { list: 'artist', levels: ['genre'] },
    [FILTER.GENRE_ARTIST_ALBUM]: { list: 'album', levels: ['genre', 'artist'] },
    [FILTER.GENRE_ARTIST_ALBUM_SONGS]: { list: 'song', levels: ['genre', 'artist', 'album'] },
    [FILTER.GENRE_ARTIST_SONGS]: { list: 'song', levels: ['genre', 'artist'] },
    [FILTER.GENRE_SONGS]: { list: 'song', levels: ['genre'] },
    [FILTER.PLAYLIST_ENTRIES]: { list: 'song', levels: ['playlist'] }
};

// The collation of the lists (the unit sorts with COLLATE UCA, 23b section 3.2).
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

// A name that is empty (the GUI shows "Unknown Artist" and the like for it) or starts with "Unknown" sorts
// after all the others (ORDER BY TITLE LIKE 'Unknown%', 23b section 3.2; the empty name with them is EC 71).
function isUnknown(name) {
    return name === '' || /^unknown/i.test(name);
}

function compareNames(a, b) {
    const unknown = Number(isUnknown(a)) - Number(isUnknown(b));
    return unknown !== 0 ? unknown : collator.compare(a, b);
}

// ---- the catalog of a volume ----

const catalogs = new WeakMap();

// A table of the names of one entity, with the ids in the order of first appearance.
function nameTable() {
    const ids = new Map();
    return {
        idOf(name) {
            if (!ids.has(name)) {
                ids.set(name, ids.size + 1);
            }
            return ids.get(name);
        },
        has: (id) => id >= 1 && id <= ids.size,
        nameOf: (id) => [...ids.keys()][id - 1],
        entries: () => [...ids.entries()].map(([name, id]) => ({ name, id }))
    };
}

function walkFolders(node, catalog, parentId) {
    const id = catalog.folders.length + 1;
    catalog.folders.push({ id, node, parentId });
    catalog.folderIds.set(node, id);
    node.folders.forEach((child) => walkFolders(child, catalog, id));
}

function catalogOf(volumeName) {
    const volume = mediaLibrary.getVolume(volumeName);
    if (!catalogs.has(volume)) {
        const catalog = {
            volume,
            tables: { artist: nameTable(), album: nameTable(), genre: nameTable() },
            songs: [],
            fileIds: new Map(),
            folders: [],
            folderIds: new Map()
        };
        volume.files.forEach((file, index) => {
            catalog.fileIds.set(file, index + 1);
            if (file.playable) {
                catalog.songs.push({
                    file,
                    id: index + 1,
                    artist: catalog.tables.artist.idOf(file.tags.artist),
                    album: catalog.tables.album.idOf(file.tags.album),
                    genre: catalog.tables.genre.idOf(file.tags.genre)
                });
            }
        });
        walkFolders(volume.root, catalog, 0);
        catalogs.set(volume, catalog);
    }
    return catalogs.get(volume);
}

// ---- the lists ----

function playlistTable(catalog) {
    return catalog.volume.playlists.map((playlist, index) => ({ ...playlist, id: index + 1 }));
}

// The songs that the entities of a filter select, in the order of the files of the volume.
function selectSongs(catalog, filter, levelNames) {
    const ids = [filter.idLevel1, filter.idLevel2, filter.idLevel3];
    if (levelNames.includes('playlist')) {
        const playlist = playlistTable(catalog).find((entry) => entry.id === ids[0]);
        return playlist
            ? playlist.files
                  .map((file) => catalog.songs.find((song) => song.file === file))
                  .filter(Boolean)
            : [];
    }
    return catalog.songs.filter((song) => levelNames.every((name, i) => song[name] === ids[i]));
}

function songItem(song) {
    return { itemName: song.file.tags.title, itemId: song.id, itemType: ITEM.PLAYABLE, song };
}

function sortSongs(songs, sortOrder) {
    const sorted = [...songs];
    if (sortOrder === SORT.ALPHABETICAL) {
        sorted.sort((a, b) => compareNames(a.file.tags.title, b.file.tags.title));
    } else if (sortOrder === SORT.TRACK_INDEX) {
        // Track numbers go up, a song without one comes last (the order inside the same number: title).
        const key = (song) => song.file.trackNumber || Number.MAX_SAFE_INTEGER;
        sorted.sort(
            (a, b) =>
                key(a) - key(b) || compareNames(a.file.tags.title, b.file.tags.title) || a.id - b.id
        );
    }
    return sorted;
}

// The entities (artist, album, genre) of the songs that a filter selects, as list items, sorted by name.
function entityItems(catalog, entity, songs) {
    const used = new Set(songs.map((song) => song[entity]));
    return catalog.tables[entity]
        .entries()
        .filter((entry) => used.has(entry.id))
        .sort((a, b) => compareNames(a.name, b.name) || a.id - b.id)
        .map((entry) => ({ itemName: entry.name, itemId: entry.id, itemType: ITEM.BROWSABLE }));
}

function fileItem(catalog, file) {
    return {
        itemName: file.name,
        itemId: catalog.fileIds.get(file),
        itemType: file.playable ? ITEM.PLAYABLE : ITEM.NON_PLAYABLE,
        file
    };
}

function folderById(catalog, id) {
    return catalog.folders[id - 1];
}

// All the files under a folder: the files of its subfolders first (each in the same order), then its own.
function filesUnder(node) {
    return [...node.folders.flatMap(filesUnder), ...node.files];
}

// The list of a folder: the folders first, then the files (the order of the disc, 23a).
function folderItems(catalog, filter) {
    const folder = folderById(catalog, filter.idLevel1);
    if (!folder) {
        return [];
    }
    if (filter.filterEnum === FILTER.ALL_SUBFOLDER_ENTRIES_IN_FOLDER) {
        return filesUnder(folder.node).map((file) => fileItem(catalog, file));
    }
    return [
        ...folder.node.folders.map((child) => ({
            itemName: child.name,
            itemId: catalog.folderIds.get(child),
            itemType: ITEM.BROWSABLE
        })),
        ...folder.node.files.map((file) => fileItem(catalog, file))
    ];
}

function isFolderFilter(filter) {
    return (
        filter.filterEnum === FILTER.ALL_CONTENTS_IN_FOLDER ||
        filter.filterEnum === FILTER.ALL_SUBFOLDER_ENTRIES_IN_FOLDER
    );
}

// The items of a filter in list order: { itemName, itemId, itemType } (and the song or file behind it).
// An unknown filterEnum is an error (the service has no such list).
function itemsOf(volumeName, filter) {
    const catalog = catalogOf(volumeName);
    if (isFolderFilter(filter)) {
        return folderItems(catalog, filter);
    }
    const spec = LEVELS[filter.filterEnum];
    if (!spec) {
        throw new Error(`usbBrowse: no list for filterEnum ${filter.filterEnum}`);
    }
    if (spec.list === 'playlist') {
        return playlistTable(catalog)
            .sort((a, b) => compareNames(a.name, b.name) || a.id - b.id)
            .map((entry) => ({ itemName: entry.name, itemId: entry.id, itemType: ITEM.BROWSABLE }));
    }
    const songs = selectSongs(catalog, filter, spec.levels);
    if (spec.list === 'song') {
        // A playlist keeps its own order (the filter says so too: sort order NONE).
        return sortSongs(songs, filter.sortOrder).map(songItem);
    }
    return entityItems(catalog, spec.list, songs);
}

// One page of a list: { totalCount, itemList: [{ itemName, itemId, itemType }], result: 0 }.
function browse(volumeName, filter, offset, count) {
    const items = itemsOf(volumeName, filter);
    const start = Math.max(0, Number(offset) || 0);
    const size = Math.max(0, Number(count) || 0);
    return {
        totalCount: items.length,
        itemList: items
            .slice(start, start + size)
            .map(({ itemName, itemId, itemType }) => ({ itemName, itemId, itemType })),
        result: 0
    };
}

// The letter of a name in the alphabet strip: a Latin letter without its accent, '#' for a digit, or
// null (the name is not in the strip, EC 72).
function letterOf(name) {
    const first = name.normalize('NFD').replace(/[̀-ͯ]/g, '').charAt(0).toUpperCase();
    if (/[A-Z]/.test(first)) {
        return first;
    }
    return /[0-9]/.test(first) ? '#' : null;
}

const LETTERS = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];

// The letters of the strip and the index in the list of the first name under each, -1 for none (EC 72).
function alphabet(volumeName, filter) {
    const items = itemsOf(volumeName, filter);
    return LETTERS.map((letter) => ({
        letter,
        index: items.findIndex((item) => letterOf(item.itemName) === letter)
    }));
}

// The folder of an itemId: { result: 0, parentId, parentName, folderName }. The root folder is 1 and has
// no parent (parentId 0, EC 73). An id that is no folder is an error.
function folderInfo(volumeName, itemId) {
    const catalog = catalogOf(volumeName);
    const folder = folderById(catalog, itemId === 0 || itemId === OBJECT_ID_INVALID ? 1 : itemId);
    if (!folder) {
        throw new Error(`usbBrowse: no folder ${itemId}`);
    }
    const parent = folder.parentId ? folderById(catalog, folder.parentId) : null;
    return {
        result: 0,
        parentId: folder.parentId,
        parentName: parent ? parent.node.name : '',
        folderName: folder.node.name
    };
}

// ---- playing from a list ----

// What the player gets when a song of a list is played: the playable files of the list in its order, and
// the position of the chosen one among them, or null when the item is no playable file. objectId is the
// index of the item in the list the GUI shows; in a folder it counts the subfolders and the files that
// cannot be played too (EC 74).
function queueFor(volumeName, filter, objectId) {
    const items = itemsOf(volumeName, filter);
    const item = items[objectId];
    if (!item || item.itemType !== ITEM.PLAYABLE) {
        return null;
    }
    const playable = items.filter((entry) => entry.itemType === ITEM.PLAYABLE);
    const files = playable.map((entry) => (entry.file ? entry.file : entry.song.file));
    return { files, index: playable.indexOf(item) };
}

// The index in the list of a filter of the item that holds the file (the song list focuses it), or -1.
function listIndexOf(volumeName, filter, file) {
    return itemsOf(volumeName, filter).findIndex(
        (item) => (item.file ? item.file : item.song && item.song.file) === file
    );
}

// The name of the entity behind an id ('genre', 'artist', 'album', 'playlist', 'folder'), or undefined.
function nameOf(volumeName, entity, id) {
    const catalog = catalogOf(volumeName);
    if (entity === 'playlist') {
        const playlist = playlistTable(catalog).find((entry) => entry.id === id);
        return playlist ? playlist.name : undefined;
    }
    if (entity === 'folder') {
        const folder = folderById(catalog, id);
        return folder ? folder.node.name : undefined;
    }
    return catalog.tables[entity].has(id) ? catalog.tables[entity].nameOf(id) : undefined;
}

// The ids of the entities of a file (what the lists of its artist, album and genre are filtered by).
function idsOfFile(volumeName, file) {
    const song = catalogOf(volumeName).songs.find((entry) => entry.file === file);
    return song ? { artist: song.artist, album: song.album, genre: song.genre } : undefined;
}

// The id of an album, artist or genre by name (the first one with that name), or undefined.
function idOfName(volumeName, entity, name) {
    const entry = catalogOf(volumeName)
        .tables[entity].entries()
        .find((candidate) => candidate.name === name);
    return entry ? entry.id : undefined;
}

module.exports = {
    FILTER,
    SORT,
    ITEM,
    OBJECT_ID_INVALID,
    ROOT_FOLDER_ID,
    LEVELS,
    browse,
    alphabet,
    folderInfo,
    itemsOf,
    queueFor,
    listIndexOf,
    nameOf,
    idsOfFile,
    idOfName,
    compareNames
};
