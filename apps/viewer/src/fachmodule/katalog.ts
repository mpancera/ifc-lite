/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Fork: the discipline modules (Fachmodule) this viewer ships, as pure data.
 *
 * Each module is one ribbon tab after the base tabs, and one feature a
 * deployment can switch on or off in its `viewer-config.json`
 * (`modul.<id>`, see `lib/features/catalogue.ts`). What a tab holds lives in
 * the module's own folder, `fachmodule/<id>/modul.ts`; this file only names
 * the modules, in tab order.
 *
 * Pure data with no imports, like the feature catalogue: `vite.config.ts`
 * loads the catalogue (and through it this file) in Node to emit
 * `features.json`.
 *
 * A module id is a compatibility contract once shipped, because deployment
 * configs name it: never rename or reuse one.
 */

export const FACHMODUL_IDS = [
  'architektur',
  'innenausbau',
  'brandschutzkonzept',
  'brandmeldeanlage',
  'sicherheitstechnik',
  'automation',
] as const;

export type FachmodulId = (typeof FACHMODUL_IDS)[number];

export interface FachmodulInfo {
  readonly id: FachmodulId;
  /** The tab's name. */
  readonly label: string;
  /** One sentence for the tab, so it reads without prior knowledge. */
  readonly intro: string;
}

export const FACHMODULE: readonly FachmodulInfo[] = [
  { id: 'architektur', label: 'Architektur',
    intro: 'Das Gebäude selbst: der Grundriss als Arbeitsfläche, Räume und Zonen, Geschosse und Höhen.' },
  { id: 'innenausbau', label: 'Innenausbau',
    intro: 'Innenausbau je Raum: Küche, Hauswirtschaft und Bad aus den Räumen des Architekturmodells planen.' },
  { id: 'brandschutzkonzept', label: 'Brandschutzkonzept',
    intro: 'Brandschutzkonzept: Brandabschnitte, Fluchtwege und ihre Anforderungen.' },
  { id: 'brandmeldeanlage', label: 'Brandmeldeanlage',
    intro: 'Brandmeldeanlage: die Anlage wählen, Melder setzen, verkabeln, Meldergruppen bilden und die Plansymbole abgleichen.' },
  { id: 'sicherheitstechnik', label: 'Sicherheitstechnik',
    intro: 'Sicherheitstechnik: Zutritt, Video, Einbruch und Ortung — die Anlage wählen, Geräte setzen, Zonen ziehen.' },
  { id: 'automation', label: 'Automation',
    intro: 'Gebäudeautomation: Primäranlagen und Raumautomation — die Anlage wählen und ihre Geräte setzen.' },
];

/** The feature id that switches a module on or off. */
export function fachmodulFeatureId(id: FachmodulId): `modul.${FachmodulId}` {
  return `modul.${id}`;
}

/* ── Feature catalogue entries ──
   Spread into `FEATURE_CATALOGUE` and `FEATURE_CATALOGUE_DE`. Written out
   rather than mapped from FACHMODULE so the ids stay literal types. */

export const FACHMODUL_FEATURE_GROUP = { id: 'modul', label: 'Discipline modules' } as const;
export const FACHMODUL_FEATURE_GROUP_DE = 'Fachmodule';

export const FACHMODUL_FEATURES = [
  { id: 'modul.architektur', group: 'modul', label: 'Architecture',
    description: 'The Architektur tab: the floor plan as a workspace, zones, room and door numbering, levels and heights.' },
  { id: 'modul.innenausbau', group: 'modul', label: 'Interior fit-out',
    description: 'The Innenausbau tab: planning kitchens, utility rooms and bathrooms from the rooms of the architectural model.' },
  { id: 'modul.brandschutzkonzept', group: 'modul', label: 'Fire safety concept',
    description: 'The Brandschutzkonzept tab: fire compartments, escape routes and their requirements.' },
  { id: 'modul.brandmeldeanlage', group: 'modul', label: 'Fire alarm system',
    description: 'The Brandmeldeanlage tab: detection roles, placing detectors, wiring, detector groups and plan symbols.' },
  { id: 'modul.sicherheitstechnik', group: 'modul', label: 'Security systems',
    description: 'The Sicherheitstechnik tab: access control, video, intrusion and tracking roles, devices and zones.' },
  { id: 'modul.automation', group: 'modul', label: 'Building automation',
    description: 'The Automation tab: primary plant and room automation roles and their devices.' },
] as const;

export const FACHMODUL_FEATURES_DE: Readonly<Record<(typeof FACHMODUL_FEATURES)[number]['id'], { readonly label: string; readonly description: string }>> = {
  'modul.architektur': { label: 'Architektur',
    description: 'Der Reiter Architektur: der Grundriss als Arbeitsfläche, Zonen, Raum- und Türnummern, Geschosse und Höhen.' },
  'modul.innenausbau': { label: 'Innenausbau',
    description: 'Der Reiter Innenausbau: Küche, Hauswirtschaft und Bad aus den Räumen des Architekturmodells planen.' },
  'modul.brandschutzkonzept': { label: 'Brandschutzkonzept',
    description: 'Der Reiter Brandschutzkonzept: Brandabschnitte, Fluchtwege und ihre Anforderungen.' },
  'modul.brandmeldeanlage': { label: 'Brandmeldeanlage',
    description: 'Der Reiter Brandmeldeanlage: Detektionsrollen, Melder setzen, Verkabeln, Meldergruppen und Plansymbole.' },
  'modul.sicherheitstechnik': { label: 'Sicherheitstechnik',
    description: 'Der Reiter Sicherheitstechnik: Rollen für Zutritt, Video, Einbruch und Ortung, ihre Geräte und Zonen.' },
  'modul.automation': { label: 'Automation',
    description: 'Der Reiter Automation: Rollen für Primäranlagen und Raumautomation und ihre Geräte.' },
};
