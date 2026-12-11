/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

// Was ein Brandabschnitt im IFC trägt. Eine Stelle für alle Merkmale, damit
// Anpassungen am SwissDD-Template «brandschutz» nur hier nachgeführt werden.
//
// Quelle: SwissDD-Template brandschutz (uc1, egov), data-dictionary.ch, und
// Präsentation «Anforderungsmodell Brandschutz», IG BIM&BS, 30.10.2024.

export type Abschnittsart = 'brandabschnitt' | 'fluchtweg-horizontal' | 'fluchtweg-vertikal';

export const ARTEN: Record<Abschnittsart, { label: string; praefix: string; fluchtweg?: 'HORIZONTAL' | 'VERTICAL' }> = {
  brandabschnitt: { label: 'Brandabschnitt', praefix: 'F' },
  'fluchtweg-horizontal': { label: 'Fluchtweg horizontal (Korridor)', praefix: 'FK', fluchtweg: 'HORIZONTAL' },
  'fluchtweg-vertikal': { label: 'Fluchtweg vertikal (Treppenhaus)', praefix: 'FT', fluchtweg: 'VERTICAL' },
};

export interface Merkmal {
  pset: string;
  name: string;
  label: string;
  hilfe?: string;
  vorschlaege: string[];
}

const EI = ['EI30', 'EI60', 'EI90', 'EI120'];
const R = ['R30', 'R60', 'R90', 'R120'];

/** In der Reihenfolge, in der sie im Formular stehen. */
export const MERKMALE: Merkmal[] = [
  {
    pset: 'CHIBB_SpatialZoneCommon',
    name: 'FireRatingReq',
    label: 'Feuerwiderstand Abschnitt',
    hilfe: 'Anforderung an die brandabschnittsbildenden Bauteile, z. B. EI30',
    vorschlaege: EI,
  },
  {
    pset: 'CHIBB_SpatialZoneCommon',
    name: 'FireRatingLoadBearing',
    label: 'Feuerwiderstand Tragwerk',
    hilfe: 'In uc1 verlangt',
    vorschlaege: R,
  },
  {
    pset: 'CHIBB_FireCompartmentRequirements',
    name: 'FireRatingWalls',
    label: 'Wände',
    hilfe: 'Brandabschnittsbildende Wände',
    vorschlaege: EI,
  },
  {
    pset: 'CHIBB_FireCompartmentRequirements',
    name: 'FireRatingSlabs',
    label: 'Decken',
    hilfe: 'Brandabschnittsbildende Geschossdecken',
    vorschlaege: [...EI, 'REI30', 'REI60', 'REI90'],
  },
  {
    pset: 'CHIBB_FireCompartmentRequirements',
    name: 'FireRatingOpenings',
    label: 'Türen und Fenster',
    hilfe: 'Öffnungen in brandabschnittsbildenden Wänden',
    vorschlaege: ['EI30', 'EI30-C', 'EI60', 'E30', 'E30-C'],
  },
  {
    pset: 'CHIBB_FireCompartmentRequirements',
    name: 'FireRatingConstruction',
    label: 'Tragwerk (Abschnitt)',
    hilfe: 'In eGov verlangt',
    vorschlaege: R,
  },
  {
    pset: 'Pset_SpaceOccupancyRequirements',
    name: 'OccupancyType',
    label: 'Nutzung',
    hilfe: 'Optional',
    vorschlaege: [],
  },
];

/** Wird aus der Abschnittsart gesetzt, nicht im Formular. */
export const FLUCHTWEG = { pset: 'CHIBB_FireCompartmentRequirements', name: 'EscapeRouteType' } as const;

/** Merkmalgruppen, die das Werkzeug verwaltet (beim erneuten Export ersetzt). */
export const EIGENE_PSETS = new Set([...MERKMALE.map((m) => m.pset), FLUCHTWEG.pset]);

/** Farben für die Abschnitte, gut unterscheidbar und nicht zu grell. */
export const PALETTE: [number, number, number][] = [
  [0.89, 0.29, 0.2],
  [0.2, 0.5, 0.85],
  [0.95, 0.65, 0.1],
  [0.3, 0.68, 0.35],
  [0.6, 0.35, 0.75],
  [0.1, 0.65, 0.7],
  [0.85, 0.4, 0.6],
  [0.55, 0.45, 0.25],
  [0.45, 0.55, 0.15],
  [0.3, 0.3, 0.6],
];
