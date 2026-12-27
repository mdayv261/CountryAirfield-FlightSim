// Gravel taxiways like Tyabb's, from the apron to every threshold, at the all-grass airfields.
// Mapped taxiways are kept; these fill the gaps. Positions are estimates. Sim axes: +x east, +z south, m.

import type { RegionAirfield } from './regionAirfields';

type Point = [number, number];

const LINKS: Record<string, Point[][]> = {
  'Riddells Creek': [
    // Join the separate mapped pieces south of the apron.
    [[-41128, -87375], [-41114, -87361], [-41084, -87361]],
    [[-41068, -87392], [-41044, -87367]],
    // Apron to the north end of 15/33.
    [[-41168, -87152], [-41180, -87080]],
    // East of 15/33 to the 24 and 33 ends.
    [[-41180, -87080], [-41151, -87088], [-41058, -86752], [-41012, -86793], [-41003, -86764]],
    [[-41058, -86752], [-41044, -86701], [-41073, -86693]],
    // West to the 06 end.
    [[-41180, -87080], [-41471, -86656], [-41462, -86627]],
  ],
  Tooradin: [
    // North-east end of 04/22, then the north-west end of 14/32.
    [[21571, -6291], [21594, -6252]],
    [[21400, -6172], [21444, -6114]],
  ],
};

/** Points every few metres, so lines that cross or branch are joined for the taxiing aircraft. */
export function densify(line: Point[], step = 6): Point[] {
  return line.slice(1).reduce<Point[]>((out, b) => {
    const a = out[out.length - 1];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
    for (let i = 1; i <= n; i++) out.push([a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);
    return out;
  }, [line[0]]);
}

export function withGrassTaxiways(f: RegionAirfield): RegionAirfield {
  const links = LINKS[f.name];
  if (!links) return f;
  return {
    ...f,
    taxiways: [...f.taxiways, ...links].map((l) => densify(l)),
    paved: { concreteAprons: false, gravelTaxiways: true },
  };
}
