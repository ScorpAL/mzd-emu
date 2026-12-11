const tuner = require('../mmui/services/tuner');

// The "radio" DBAPI plugin (libdbapiradio.so): the station lists and the metadata of the station that
// plays. The fixture stations are fake (server/fixtures/fm-stations.json). The keys of the replies are
// the ones the GUI reads (server/testing/guiContract.js, CONTRACT.dbapi); eCode and eStr are in every
// reply of the real plugin, the GUI reads eCode only.
//
// The texts of the errors are the ones of the plugin's strings. Its error codes are not known, so
// every error is eCode 1 (emulator choice, EC 8); a success is eCode 0 with an empty eStr (EC 8).

const OK = { eCode: 0, eStr: '' };

function failure(eStr) {
    return { eCode: 1, eStr };
}

// The plugin refuses a request without its mandatory parameters ("No mandatory parameter region in
// method call.", "Index is not an integer value.", "Index is a negative integer." ...).
function problemWith(params, specs) {
    for (const [name, kind] of specs) {
        const value = params ? params[name] : undefined;
        if (value === undefined) {
            return `No mandatory parameter ${name} in method call.`;
        }
        if (kind === 'string' && typeof value !== 'string') {
            return `${name} is not a string value.`;
        }
        if (kind === 'count' && !Number.isInteger(value)) {
            return `${name} is not an integer value.`;
        }
        if (kind === 'count' && value < 0) {
            return `${name} is a negative integer.`;
        }
    }
    return null;
}

// FmStationList { genre, region, index, limit }: one page of the stations, by frequency. The genre
// "ALL" is every station; any other value is the RDS name of a genre (the GUI's genre list).
function fmStationList(params) {
    const problem = problemWith(params, [
        ['region', 'string'],
        ['genre', 'string'],
        ['index', 'count'],
        ['limit', 'count']
    ]);
    if (problem) {
        return failure(problem);
    }
    const all = tuner.stations().filter((s) => params.genre === 'ALL' || s.genre === params.genre);
    if (all.length === 0) {
        return failure('There are no FM stations stored in the DB.');
    }
    if (params.index >= all.length) {
        return failure('Parameter index is bigger than the total count of stations in the DB.');
    }
    const page = all.slice(params.index, params.index + params.limit);
    return {
        ...OK,
        totalCount: all.length,
        count: page.length,
        stationList: page.map(({ stationName, frequency, piCode, genre }) => ({
            stationName,
            frequency,
            piCode,
            genre
        }))
    };
}

// FmNowPlayingMetadata { region }: the radio text and the genre of the station that is received. The
// rest of the metadata (a track, album art, a logo) is empty: the stations have none.
function fmNowPlayingMetadata(params) {
    const problem = problemWith(params, [['region', 'string']]);
    if (problem) {
        return failure(problem);
    }
    const station = tuner.currentStation();
    return {
        ...OK,
        trackTitle: '',
        albumName: '',
        artistName: '',
        genre: station ? station.genre : '',
        radioText: station ? station.radioText : '',
        sisData: '',
        albumArtPath: '',
        stationLogoPath: ''
    };
}

// The error codes of the plugin (dbapi_radio_ReturnError in libdbapiradio.so): the code goes to
// eCode and its text to eStr. The AM replies use them (the FM replies above keep EC 8).
const ERRORS = {
    CANNOT_BE_PERFORMED: { eCode: -9998, eStr: 'The operation cannot be performed!' }
};

// AmAutoMemoryList {}: the stations of the AM Auto Memory (jci/radio database, table AutoM), by
// frequency, all at once. With no stations (the list was never updated) the plugin answers with the
// error -9998 ("There are no stations in the %s." is only its log line). The European AM stations
// have no name and no PI code, and no relay name.
function amAutoMemoryList() {
    const list = tuner.getState().autoMemory.list;
    if (list.length === 0) {
        return { ...ERRORS.CANNOT_BE_PERFORMED };
    }
    return {
        ...OK,
        totalCount: list.length,
        autoMemoryList: list.map((frequency) => ({
            frequency,
            stationName: '',
            piCode: 0,
            relayName: ''
        }))
    };
}

// AmNowPlayingMetadata { region }: the European AM band carries no metadata, so every text is empty.
function amNowPlayingMetadata(params) {
    const problem = problemWith(params, [['region', 'string']]);
    if (problem) {
        return failure(problem);
    }
    return {
        ...OK,
        trackTitle: '',
        albumName: '',
        artistName: '',
        sisData: '',
        albumArtPath: ''
    };
}

module.exports = {
    FmStationList: fmStationList,
    FmNowPlayingMetadata: fmNowPlayingMetadata,
    AmAutoMemoryList: amAutoMemoryList,
    AmNowPlayingMetadata: amNowPlayingMetadata
};
