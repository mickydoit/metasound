// Fixtures written AGAINST the reference board, not against the maths.
const P = { attraction: 0.55, fusion: 0.9, joinFlow: 0.8, minNeck: 6 };
const par = (o = {}) => ({ ...P, ...o });

export const REF = {
  'A simple teardrop': {
    flows: [{ id: 'f', spine: [[-60, -120], [30, -20], [70, 150]], r0: 92, r1: 11, profile: 'slow' }],
    params: par(),
  },
  'B broad two-lobe fusion': {
    lobes: [{ id: 'A', x: -95, y: -10, r: 100 }, { id: 'B', x: 95, y: 25, r: 88 }],
    links: [{ a: 'A', b: 'B', mode: 'forced', fusion: 1 }],
    params: par({ joinFlow: 2.6 }),          // large fillet = long shallow sweep
  },
  'C narrow intentional taper': {
    flows: [{ id: 'f', spine: [[-190, -80], [-20, 40], [190, -30]], r0: 78, r1: 20, profile: 'fast' }],
    params: par(),
  },
  'D three-way cluster': {
    lobes: [{ id: 'A', x: 0, y: -95, r: 82 }, { id: 'B', x: -110, y: 70, r: 70 },
            { id: 'C', x: 115, y: 65, r: 64 }],
    links: [{ a: 'A', b: 'B', mode: 'forced' }, { a: 'A', b: 'C', mode: 'forced' },
            { a: 'B', b: 'C', mode: 'forced' }],
    params: par({ joinFlow: 1.4 }),
  },
  'E negative-space sweep': {
    lobes: [{ id: 'A', x: -80, y: -40, r: 130 }, { id: 'B', x: 110, y: 60, r: 95 }],
    links: [{ a: 'A', b: 'B', mode: 'forced', fusion: 1 }],
    carvers: [{ type: 'flow', spine: [[-230, 120], [0, 30], [230, -110]], r0: 40, r1: 62, profile: 'ease' }],
    params: par({ joinFlow: 1.8 }),
  },
  'F satellite': {
    lobes: [{ id: 'A', x: -70, y: -20, r: 92 }, { id: 'B', x: 70, y: 55, r: 66 },
            { id: 'C', x: 165, y: -75, r: 30 }, { id: 'S', x: -185, y: 120, r: 24 }],
    links: [{ a: 'A', b: 'B', mode: 'forced' }, { a: 'B', b: 'C', mode: 'auto' },
            { a: 'A', b: 'S', mode: 'forbidden' }],
    params: par({ joinFlow: 1.2 }),
  },
};

// Same endpoints, four constructions — the teardrop question.
const HEAD = [-55, -110], TAIL = [70, 145], R0 = 90, R1 = 12;
export const TEARDROP = {
  '1 hull only (straight)': {
    lobes: [{ id: 'h', x: HEAD[0], y: HEAD[1], r: R0 }, { id: 't', x: TAIL[0], y: TAIL[1], r: R1 }],
    links: [{ a: 'h', b: 't', mode: 'forced', fusion: 1, joinFlow: 0 }],
    params: par({ joinFlow: 0 }),
  },
  '2 hull + carvers': {
    lobes: [{ id: 'h', x: HEAD[0], y: HEAD[1], r: R0 }, { id: 't', x: TAIL[0], y: TAIL[1], r: R1 }],
    links: [{ a: 'h', b: 't', mode: 'forced', fusion: 1 }],
    params: par({ joinFlow: 3.2 }),
  },
  '3 flow, linear profile': {
    flows: [{ id: 'f', spine: [HEAD, [15, 10], TAIL], r0: R0, r1: R1, profile: 'linear' }],
    params: par(),
  },
  '4 flow, slow profile': {
    flows: [{ id: 'f', spine: [HEAD, [15, 10], TAIL], r0: R0, r1: R1, profile: 'slow' }],
    params: par(),
  },
};
