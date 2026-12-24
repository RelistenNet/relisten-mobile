/* global module, require, __dirname */
// Loaded only from a disposable copy of the app. Keep the real playback
// engine and the production Play On components. Substitute their room data.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- Metro loads its config as CommonJS.
const path = require('node:path');

module.exports = function withSampleRooms(config) {
  const original = config.resolver.resolveRequest;
  const player = path.resolve(__dirname, '../../../relisten/player/ui');
  config.resolver.resolveRequest = (context, name, platform) => {
    if (
      path.dirname(context.originModulePath) === player &&
      ['sonos_room_store', 'use_sonos_output'].includes(path.basename(name))
    ) {
      return {
        type: 'sourceFile',
        filePath: path.join(__dirname, 'household.ts'),
      };
    }
    return (original ?? context.resolveRequest)(context, name, platform);
  };
  return config;
};
