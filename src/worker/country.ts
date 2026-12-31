// tzdata's zone.tab by the names browsers report, taken from Stub (src/sources/zone-countries.json).
import ZONE_COUNTRIES from './zone-countries.json' with { type: 'json' }

const zones: Readonly<Record<string, string | undefined>> = ZONE_COUNTRIES

/** The country this device's time zone is in, ISO 3166, or the US for a zone that names none. Nobody is asked for it. */
export const viewerCountry = (timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone) => zones[timeZone] ?? 'US'
