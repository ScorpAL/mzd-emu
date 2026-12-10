// The DBAPI plugins the emulator answers, by api name, each an object of methods (see
// dbapiServer.js). A request for a plugin or a method that is not here gets the "unknown method"
// reply. The radio plugin has the FM methods; the AM and Auto Memory ones come with their lists.
module.exports = {
    radio: require('./radioPlugin')
};
