import type { SpotifyApi } from '../createSpotifyApi.js';
import { SpotifyError } from '../SpotifyError.js';
import type { SpotifyDevice } from '../SpotifyTypes.js';

/**
 * Lists the Spotify Connect devices of the account (`GET /me/player/devices`). Only devices Spotify sees
 * right now: a speaker asleep or an app not opened lately is missing. One without an id cannot be
 * targeted and is left out.
 */
export async function spotifyDevicesList(api: SpotifyApi): Promise<SpotifyDevice[]> {
    const result = await api({ method: 'GET', path: '/me/player/devices' });
    switch (result.status) {
        case 200:
            break;
        default:
            throw new SpotifyError({ operation: 'devices read', status: result.status });
    }

    const devices: SpotifyDevice[] = [];
    for (const device of result.data.devices ?? []) {
        if (device.id) {
            devices.push({
                id: device.id,
                name: device.name ?? '',
                type: device.type ?? '',
                active: device.is_active ?? false,
                restricted: device.is_restricted ?? false,
                volume: device.volume_percent ?? undefined,
            });
        }
    }

    return devices;
}
