import { wallTimeAt } from './wallTimeAt.js';
import { zonedTimeToEpoch } from './zonedTimeToEpoch.js';

/**
 * The midnight that starts the day an instant falls on in an IANA time zone.
 * @util
 * @__NO_SIDE_EFFECTS__
 */
export function startOfDay(epochMs: number, timeZone: string): number {
    const wall = wallTimeAt(epochMs, timeZone);
    return zonedTimeToEpoch({ ...wall, hour: 0, minute: 0, second: 0 }, timeZone);
}
