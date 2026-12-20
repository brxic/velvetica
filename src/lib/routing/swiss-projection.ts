import type { Coordinate } from '../domain'

/** Official approximate WGS84 -> LV95 transformation, sufficient for metre-scale matching. */
export function wgs84ToLv95([longitude, latitude]: Coordinate): Coordinate {
  const a = (latitude * 3600 - 169028.66) / 10000
  const b = (longitude * 3600 - 26782.5) / 10000
  return [2600072.37 + 211455.93 * b - 10938.51 * b * a - .36 * b * a ** 2 - 44.54 * b ** 3,
    1200147.07 + 308807.95 * a + 3745.25 * b ** 2 + 76.63 * a ** 2 - 194.56 * b ** 2 * a + 119.79 * a ** 3]
}

export function lv95ToWgs84([easting, northing]: Coordinate): Coordinate {
  const y = (easting - 2600000) / 1000000
  const x = (northing - 1200000) / 1000000
  return [(2.6779094 + 4.728982*y + .791484*y*x + .1306*y*x*x - .0436*y*y*y) * 100/36,
    (16.9023892 + 3.238272*x - .270978*y*y - .002528*x*x - .0447*y*y*x - .0140*x*x*x) * 100/36]
}
