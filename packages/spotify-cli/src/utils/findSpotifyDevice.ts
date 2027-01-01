import { UsageError } from '@nzyme/cli-core';

import type { SpotifyDevice } from '../SpotifyTypes.js';

/**
 * The device a person means: by id, by its name in any case, or by a part of the name only one device
 * has. None, several, or one that refuses remote control is a `UsageError` naming the devices there are.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function findSpotifyDevice(devices: SpotifyDevice[], wanted: string): SpotifyDevice {
    const name = wanted.trim().toLowerCase();
    const exact = devices.filter(device => device.id === wanted.trim() || device.name.toLowerCase() === name);
    const matches = exact.length ? exact : devices.filter(device => device.name.toLowerCase().includes(name));
    const [device] = matches;
    if (!device || !name) {
        const seen = devices.length ? `Spotify sees: ${listNames(devices)}.` : 'Spotify sees no device.';
        throw new UsageError(`No device "${wanted}". ${seen} Wake the speaker or open the app on it, then retry.`);
    }

    if (matches.length > 1) {
        throw new UsageError(`"${wanted}" matches several devices, pass the id: ${listNames(matches)}.`);
    }

    if (device.restricted) {
        throw new UsageError(`${device.name} does not accept remote control through the Spotify API.`);
    }

    return device;
}

function listNames(devices: SpotifyDevice[]) {
    return devices.map(device => `${device.name} (${device.id})`).join(', ');
}
