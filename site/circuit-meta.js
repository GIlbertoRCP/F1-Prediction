// Real-world Formula 1 Circuit Strategy & Corner Metadata (all 26 circuits in circuits.json):
// Accurate pit-lane time loss under Green Flag vs. Safety Car / VSC (seconds),
// plus signature famous corners for the Tactical Live Race Watch map.

export const CIRCUIT_META = {
  albert_park:   { pitGreen: 21.5, pitSC: 12.5, lapRef: 79, namedCorners: { 1: "T1 Jones", 3: "T3", 9: "T9 Fast", 11: "T11" } },
  shanghai:      { pitGreen: 23.0, pitSC: 13.5, lapRef: 95, namedCorners: { 1: "T1 Snail", 6: "T6 Hairpin", 14: "T14 Hairpin" } },
  suzuka:        { pitGreen: 23.5, pitSC: 14.0, lapRef: 90, namedCorners: { 1: "T1-2", 4: "Esses", 8: "Degner", 11: "Hairpin", 13: "Spoon", 15: "130R" } },
  bahrain:       { pitGreen: 23.5, pitSC: 14.0, lapRef: 92, namedCorners: { 1: "T1", 4: "T4", 10: "T10 Lockup", 14: "T14" } },
  jeddah:        { pitGreen: 20.5, pitSC: 12.0, lapRef: 89, namedCorners: { 1: "T1 Chicane", 13: "T13 Banked", 22: "T22 Sweep", 27: "T27 Hairpin" } },
  miami:         { pitGreen: 21.5, pitSC: 12.5, lapRef: 89, namedCorners: { 1: "T1", 11: "T11", 14: "T14 Chicane", 17: "T17 Hairpin" } },
  imola:         { pitGreen: 28.0, pitSC: 17.0, lapRef: 77, namedCorners: { 2: "Tamburello", 5: "Villeneuve", 7: "Tosa", 9: "Piratella", 12: "Acque Min.", 14: "Variante Alta", 17: "Rivazza" } },
  monaco:        { pitGreen: 19.5, pitSC: 11.5, lapRef: 73, namedCorners: { 1: "Ste Devote", 4: "Casino", 6: "Fairmont", 10: "Nouvelle", 12: "Tabac", 15: "Swimming Pool", 18: "Rascasse" } },
  catalunya:     { pitGreen: 22.0, pitSC: 13.0, lapRef: 75, namedCorners: { 1: "Elf T1", 3: "T3 Renault", 5: "T5", 10: "La Caixa", 14: "T14" } },
  madring:       { pitGreen: 22.5, pitSC: 13.5, lapRef: 86, namedCorners: { 1: "T1", 5: "La Monumental", 9: "T9", 14: "T14" } },
  villeneuve:    { pitGreen: 18.5, pitSC: 11.0, lapRef: 74, namedCorners: { 1: "T1-2 Senna", 6: "T6", 10: "Hairpin", 14: "Wall of Champs" } },
  red_bull_ring: { pitGreen: 20.5, pitSC: 12.0, lapRef: 66, namedCorners: { 1: "T1 Niki Lauda", 3: "T3 Remus", 4: "T4 Schlossgold", 9: "T9 Rindt" } },
  silverstone:   { pitGreen: 21.0, pitSC: 12.5, lapRef: 88, namedCorners: { 1: "Abbey", 3: "Village", 6: "Brooklands", 9: "Copse", 10: "Maggotts", 13: "Becketts", 15: "Stowe", 16: "Club" } },
  spa:           { pitGreen: 22.0, pitSC: 13.0, lapRef: 105, namedCorners: { 1: "La Source", 3: "Eau Rouge", 5: "Les Combes", 10: "Pouhon", 14: "Stavelot", 17: "Blanchimont", 18: "Bus Stop" } },
  hungaroring:   { pitGreen: 21.5, pitSC: 12.5, lapRef: 78, namedCorners: { 1: "T1", 4: "Mansell T4", 6: "Chicane", 11: "T11", 14: "T14" } },
  monza:         { pitGreen: 24.5, pitSC: 14.5, lapRef: 81, namedCorners: { 1: "Rettifilo", 4: "Roggia", 6: "Lesmo 1", 7: "Lesmo 2", 8: "Ascari", 11: "Parabolica" } },
  baku:          { pitGreen: 20.5, pitSC: 12.0, lapRef: 103, namedCorners: { 1: "T1", 3: "T3", 8: "Castle", 15: "T15", 16: "T16" } },
  americas:      { pitGreen: 21.0, pitSC: 12.5, lapRef: 95, namedCorners: { 1: "T1 Big Red", 3: "Esses", 11: "T11 Hairpin", 12: "T12", 16: "T16-18", 20: "T20" } },
  rodriguez:     { pitGreen: 22.0, pitSC: 13.0, lapRef: 78, namedCorners: { 1: "T1-3", 4: "T4", 7: "Esses", 12: "Foro Sol", 17: "Peraltada" } },
  interlagos:    { pitGreen: 21.0, pitSC: 12.5, lapRef: 71, namedCorners: { 1: "Senna S", 4: "Descida", 6: "Ferradura", 8: "Laranjinha", 10: "Bico de Pato", 12: "Juncao" } },
  vegas:         { pitGreen: 20.5, pitSC: 12.0, lapRef: 94, namedCorners: { 1: "T1", 5: "Sphere T5", 7: "T7-9", 12: "Strip Entry", 14: "T14 Chicane" } },
  losail:        { pitGreen: 26.5, pitSC: 15.5, lapRef: 83, namedCorners: { 1: "T1", 6: "T6 Hairpin", 10: "T10", 12: "T12-14 Triple", 16: "T16" } },
  yas_marina:    { pitGreen: 22.0, pitSC: 13.0, lapRef: 85, namedCorners: { 1: "T1", 5: "Hairpin", 6: "Chicane", 9: "Mars T9", 12: "Hotel" } },
  hockenheimring:{ pitGreen: 20.5, pitSC: 12.0, lapRef: 74, namedCorners: { 1: "Nordkurve", 6: "Hairpin", 12: "Sachs" } },
  istanbul:      { pitGreen: 22.0, pitSC: 13.0, lapRef: 85, namedCorners: { 1: "T1", 8: "Diabolica T8", 12: "T12" } },
  sepang:        { pitGreen: 23.0, pitSC: 13.5, lapRef: 93, namedCorners: { 1: "T1-2", 9: "Hairpin", 15: "T15" } },
};

export function getCircuitMeta(circuitId) {
  return CIRCUIT_META[circuitId] || { pitGreen: 22.0, pitSC: 13.0, lapRef: 90, namedCorners: {} };
}
