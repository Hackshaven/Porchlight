// Stands in for NOAA and FEMA when a test runs scripts/weather.ts: load it first, with --import.
// Addresses that match DOWN fail the way an unreachable server does. Every station is made up.

import { days } from '../../src/weather-facts.ts';

const down = process.env.DOWN ? new RegExp(process.env.DOWN) : null;
const year = new Date().getUTCFullYear();
const today = new Date().toISOString().slice(0, 10);
const flat = (day: string) => day.replaceAll('-', '');

const GAUGES = ['US1XXAA0001', 'US1XXAA0002', 'US1XXAA0003'];
const AIRPORT = 'USW00000001';
const place = (id: string, i: number) => `${id}  39.0${i}00 -103.0000 1600.0 CO EXAMPLE CITY ${i}.0 N`;

/** Three inches of snow each January 9, a wet day each week, and hot summers. */
const records = (id: string): string => [...days(`${year - 8}-01-01`, today)].flatMap((d) => {
  const warm = d.slice(5) > '06' && d.slice(5) < '09';
  return id === AIRPORT
    ? [`${id},${flat(d)},TMAX,${warm ? 350 : 150},,,N,`, `${id},${flat(d)},TMIN,${warm ? 180 : -30},,,N,`]
    : [`${id},${flat(d)},PRCP,${Number(d.slice(8)) % 7 ? 0 : 127},,,N,`, `${id},${flat(d)},SNOW,${d.endsWith('-01-09') ? 76 : 0},,,N,`];
}).join('\n');

const NORMALS = ['STATION', 'ANN-TMIN-PRBFST-T28FP10', 'ANN-TMIN-PRBFST-T28FP50', 'ANN-TMIN-PRBFST-T28FP90', 'ANN-TMIN-PRBLST-T28FP10', 'ANN-TMIN-PRBLST-T28FP50', 'ANN-TMIN-PRBLST-T28FP90', 'ANN-TMIN-PRBLST-T32FP50', 'ANN-TMAX-AVGNDS-GRTH090'];
const quoted = (list: string[]) => list.map((v) => `"${v}"`).join(',');

/** Each year has hail on June 17. A second version of its file, asked for with STORMS=2, has it on June 18 as well. */
const storms = (y: string) => ['BEGIN_YEARMONTH,BEGIN_DAY,EVENT_TYPE,SOURCE,MAGNITUDE,BEGIN_LOCATION,BEGIN_LAT,BEGIN_LON,END_LAT,END_LON,EVENT_NARRATIVE',
  ...['17', ...(process.env.STORMS === '2' ? ['18'] : [])].map((d) => `${y}06,${d},"Hail","Public",1.00,"SAMPLETON",39.01,-103.0,39.01,-103.0,""`)].join('\n');

function answer(url: string): string | null {
  if (url.endsWith('/ghcnd-stations.txt')) return [...GAUGES, AIRPORT].map(place).join('\n');
  if (url.endsWith('/ghcnd-inventory.txt')) return [...GAUGES.flatMap((id) => [`${id} PRCP`, `${id} SNOW`]), `${AIRPORT} TMAX`, `${AIRPORT} TMIN`].map((l) => `${l.replace(' ', '  39.0000 -103.0000 ')} 2001 ${year}`).join('\n');
  const station = /by_station\/(\w+)\.csv\.gz$/.exec(url);
  if (station) return records(station[1]);
  if (url.includes('normals')) return [NORMALS, ['X', '09/30', '10/15', '10/30', '05/10', '04/27', '04/10', '05/06', '33.1']].map(quoted).join('\n');
  if (url.endsWith('/ghcnh-station-list.csv')) return `${AIRPORT},39.05,-103.0,1500,CO,EXAMPLE CITY MUNI AP,,,,KXXX`;
  if (url.endsWith('/csvfiles/')) return [year - 2, year - 1].map((y) => `<a href="StormEvents_details-ftp_v1.0_d${y}_c${year}010${process.env.STORMS || '1'}.csv.gz">`).join('\n');
  const file = /_d(\d{4})_c\d{8}\.csv\.gz$/.exec(url);
  if (file) return storms(file[1]);
  if (url.includes('/28/query')) return JSON.stringify({ features: [{ attributes: { FLD_ZONE: 'X', ZONE_SUBTY: 'AREA OF MINIMAL FLOOD HAZARD', SFHA_TF: 'F' } }] });
  if (url.includes('/3/query')) return JSON.stringify({ features: [] });
  return null;
}

globalThis.fetch = async (input) => {
  const url = String(input);
  if (down?.test(url)) throw new Error('the server hung up');
  const text = answer(url);
  return new Response(text ?? '', { status: text === null ? 404 : 200 });
};
// Waits between tries pass at once.
globalThis.setTimeout = ((work: () => void) => setImmediate(work)) as unknown as typeof setTimeout;
