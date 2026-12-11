/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Fachmodell Brandschutz der IG BIM & Brandschutz: Brandabschnitte lesen und
 * ins Modell schreiben.
 *
 * Abbildung (Präsentation «Anforderungsmodell Brandschutz», Folie 8, und
 * SwissDD-Template `brandschutz`):
 *
 *   IfcSpatialZone            Name = F01, LongName, PredefinedType = FIRESAFETY
 *   IfcRelReferencedInSpatialStructure   Zone → Räume (Zone ist RelatingStructure)
 *   IfcRelReferencedInSpatialStructure   Geschoss → Zonen (Zone erscheint unter dem Geschoss)
 *   Merkmale                  CHIBB_SpatialZoneCommon, CHIBB_FireCompartmentRequirements, …
 *
 * # Ganzer Stand statt einzelner Schritte
 * Das Panel hält die Abschnitte als eigenen Zustand und schreibt ihn mit
 * «Übernehmen» als Ganzes: Beziehungen der verwalteten Zonen werden entfernt
 * und neu angelegt, die Zonen selbst behalten ihre expressId und GlobalId.
 * Das ist robuster als einzelne Listen nachzuführen, weil eine Beziehung aus
 * der Datei und eine aus dieser Sitzung gleich behandelt werden.
 *
 * Verwaltet werden nur Zonen mit PredefinedType FIRESAFETY. Andere Zonen
 * (Takt-Bereiche, Nutzungszonen) bleiben unberührt.
 */

import type { IfcDataStore } from '@ifc-lite/parser';
import { PropertyValueType, type SpatialNode } from '@ifc-lite/data';
import { IfcTypeEnum } from '@ifc-lite/data';
import type { MutablePropertyView, StoreEditor } from '@ifc-lite/mutations';
import { generateIfcGuid } from '@ifc-lite/encoding';
import { ARTEN, EIGENE_PSETS, FLUCHTWEG, MERKMALE, type Abschnittsart } from './merkmale';

export interface Geschoss {
  id: number;
  name: string;
}

export interface Raum {
  id: number;
  globalId: string;
  name: string;
  langname: string;
  geschossId?: number;
}

export interface Abschnitt {
  /** Lokaler Schlüssel für die Oberfläche. */
  schluessel: string;
  /** expressId, sobald die Zone im Modell steht. */
  zoneId?: number;
  name: string;
  langname: string;
  beschreibung: string;
  art: Abschnittsart;
  /** `Pset.Merkmal` → Wert. Leere Werte werden nicht geschrieben. */
  merkmale: Record<string, string>;
  /** expressIds der Räume. */
  raeume: number[];
  farbe: number;
}

export interface Brandschutzmodell {
  geschosse: Geschoss[];
  raeume: Raum[];
  abschnitte: Abschnitt[];
}

export const merkmalSchluessel = (pset: string, name: string) => `${pset}.${name}`;

/** Die Teile von StoreEditor und MutablePropertyView, die hier gebraucht werden. */
export interface Schreibzugriff {
  store: IfcDataStore;
  view: MutablePropertyView;
  editor: StoreEditor;
}

// IfcRoot-Attribute
const NAME = 2;
const DESCRIPTION = 3;
const LONG_NAME = 7;
const PREDEFINED_TYPE = 8;
// IfcRelReferencedInSpatialStructure
const RELATED_ELEMENTS = 4;
const RELATING_STRUCTURE = 5;

type Attribut = unknown;

function text(value: Attribut): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'object' && value !== null && 'typed' in value) return text((value as { typed: { value: unknown } }).typed.value);
  const s = String(value).trim();
  return s === '$' || s === '*' ? '' : s;
}

function enumText(value: Attribut): string {
  return text(value).replace(/^\.|\.$/g, '').toUpperCase();
}

/** `#12`, `12` oder eine Liste davon → expressIds. */
function refs(value: Attribut): number[] {
  if (Array.isArray(value)) return value.flatMap(refs);
  if (typeof value === 'number' && Number.isInteger(value)) return [value];
  if (typeof value === 'string' && /^#\d+$/.test(value.trim())) return [Number(value.trim().slice(1))];
  return [];
}

/** Attribute eines Eintrags, wie sie jetzt gelten: neu angelegt, in der Datei, mit Änderungen. */
function attribute(z: Pick<Schreibzugriff, 'store' | 'view'>, id: number): Attribut[] | null {
  if (z.view.isDeleted?.(id)) return null;
  const neu = z.view.readNewEntity?.(id) ?? z.view.getNewEntity(id);
  let attrs: Attribut[] | null = neu ? [...neu.attributes] : null;
  if (!attrs) {
    const e = z.store.getEntity?.(id);
    if (!e) return null;
    attrs = [...e.attributes];
  }
  const positional = z.view.getPositionalMutationsForEntity?.(id);
  if (positional) for (const [index, value] of positional) attrs[index] = value;
  for (const m of z.view.getAttributeMutationsForEntity?.(id) ?? []) {
    if (m.name === 'Name') attrs[NAME] = m.value;
    else if (m.name === 'Description') attrs[DESCRIPTION] = m.value;
    else if (m.name === 'LongName') attrs[LONG_NAME] = m.value;
  }
  return attrs;
}

/** expressIds eines Typs aus Datei und Sitzung, ohne gelöschte. */
function idsVonTyp(z: Pick<Schreibzugriff, 'store' | 'view'>, typ: string): number[] {
  const out = new Set<number>(z.store.entityIndex?.byType?.get(typ.toUpperCase()) ?? []);
  for (const e of z.view.getNewEntities()) if (e.type.toUpperCase() === typ.toUpperCase()) out.add(e.expressId);
  return [...out].filter((id) => !z.view.isDeleted?.(id));
}

function raeumeNachGeschoss(root: SpatialNode | undefined): { geschosse: Geschoss[]; paare: Array<{ geschoss: SpatialNode; raum: SpatialNode }> } {
  const geschosse: Geschoss[] = [];
  const paare: Array<{ geschoss: SpatialNode; raum: SpatialNode }> = [];
  const sammle = (node: SpatialNode, geschoss: SpatialNode) => {
    if (node.type === IfcTypeEnum.IfcSpace) paare.push({ geschoss, raum: node });
    for (const kind of node.children) sammle(kind, geschoss);
  };
  const gehe = (node: SpatialNode) => {
    if (node.type === IfcTypeEnum.IfcBuildingStorey) {
      geschosse.push({ id: node.expressId, name: text(node.name) || `Geschoss #${node.expressId}` });
      for (const kind of node.children) sammle(kind, node);
      return;
    }
    for (const kind of node.children) gehe(kind);
  };
  if (root) gehe(root);
  return { geschosse, paare };
}

/** Räume, Geschosse und die Brandabschnitte (FIRESAFETY), wie sie jetzt im Modell stehen. */
export function lies(z: Pick<Schreibzugriff, 'store' | 'view'>): Brandschutzmodell {
  const { geschosse, paare } = raeumeNachGeschoss(z.store.spatialHierarchy?.project);
  const raeume: Raum[] = [];
  for (const { geschoss, raum } of paare) {
    if (z.view.isDeleted?.(raum.expressId)) continue;
    const a = attribute(z, raum.expressId);
    raeume.push({
      id: raum.expressId,
      globalId: text(a?.[0]),
      name: text(a?.[NAME]) || text(raum.name),
      langname: text(a?.[LONG_NAME]) || text((raum as { longName?: string }).longName),
      geschossId: geschoss.expressId,
    });
  }
  raeume.sort((x, y) => x.name.localeCompare(y.name, 'de-CH', { numeric: true }));
  const raumIds = new Set(raeume.map((r) => r.id));

  const abschnitte: Abschnitt[] = [];
  const nachZone = new Map<number, Abschnitt>();
  for (const id of idsVonTyp(z, 'IfcSpatialZone')) {
    const a = attribute(z, id);
    if (!a || enumText(a[PREDEFINED_TYPE]) !== 'FIRESAFETY') continue;
    const abschnitt: Abschnitt = {
      schluessel: `zone-${id}`,
      zoneId: id,
      name: text(a[NAME]),
      langname: text(a[LONG_NAME]),
      beschreibung: text(a[DESCRIPTION]),
      art: 'brandabschnitt',
      merkmale: {},
      raeume: [],
      farbe: abschnitte.length,
    };
    abschnitte.push(abschnitt);
    nachZone.set(id, abschnitt);
  }

  if (nachZone.size) {
    for (const id of idsVonTyp(z, 'IfcRelReferencedInSpatialStructure')) {
      const a = attribute(z, id);
      const zone = nachZone.get(refs(a?.[RELATING_STRUCTURE])[0] ?? -1);
      if (zone) zone.raeume.push(...refs(a?.[RELATED_ELEMENTS]).filter((r) => raumIds.has(r) && !zone.raeume.includes(r)));
    }
    for (const abschnitt of abschnitte) {
      for (const pset of z.view.getForEntity(abschnitt.zoneId!)) {
        if (!EIGENE_PSETS.has(pset.name)) continue;
        for (const p of pset.properties) {
          const wert = text(p.value);
          if (!wert) continue;
          if (pset.name === FLUCHTWEG.pset && p.name === FLUCHTWEG.name) {
            if (wert === 'HORIZONTAL') abschnitt.art = 'fluchtweg-horizontal';
            else if (wert === 'VERTICAL') abschnitt.art = 'fluchtweg-vertikal';
          } else abschnitt.merkmale[merkmalSchluessel(pset.name, p.name)] = wert;
        }
      }
    }
  }
  abschnitte.sort((x, y) => x.name.localeCompare(y.name, 'de-CH', { numeric: true }));
  abschnitte.forEach((a, i) => (a.farbe = i));
  return { geschosse, raeume, abschnitte };
}

export interface Schreibergebnis {
  angelegt: number;
  geaendert: number;
  geloescht: number;
}

/**
 * Den Stand `abschnitte` ins Modell schreiben. `vorher` ist der Stand, wie er
 * zuletzt gelesen wurde; Zonen, die dort stehen und jetzt fehlen, werden gelöscht.
 * Gibt die Abschnitte mit gesetzter `zoneId` zurück.
 */
export function schreibe(
  z: Schreibzugriff,
  vorher: readonly Abschnitt[],
  abschnitte: readonly Abschnitt[],
  geschossVonRaum: ReadonlyMap<number, number | undefined>,
): { abschnitte: Abschnitt[]; ergebnis: Schreibergebnis } {
  const ergebnis: Schreibergebnis = { angelegt: 0, geaendert: 0, geloescht: 0 };
  const besitz = idsVonTyp(z, 'IfcOwnerHistory')[0];
  const besitzRef = besitz !== undefined ? `#${besitz}` : null;

  const bleibende = new Set(abschnitte.map((a) => a.zoneId).filter((x): x is number => x !== undefined));
  const verwaltete = new Set<number>([...bleibende, ...vorher.map((a) => a.zoneId).filter((x): x is number => x !== undefined)]);

  // 1. Beziehungen der verwalteten Zonen entfernen bzw. kürzen.
  for (const id of idsVonTyp(z, 'IfcRelReferencedInSpatialStructure')) {
    const a = attribute(z, id);
    if (!a) continue;
    const bezug = refs(a[RELATING_STRUCTURE])[0];
    const teile = refs(a[RELATED_ELEMENTS]);
    if (bezug !== undefined && verwaltete.has(bezug)) {
      z.editor.removeEntity(id);
    } else if (teile.some((t) => verwaltete.has(t))) {
      const rest = teile.filter((t) => !verwaltete.has(t));
      if (rest.length === 0) z.editor.removeEntity(id);
      else z.editor.setPositionalAttribute(id, RELATED_ELEMENTS, rest.map((r) => `#${r}`));
    }
  }

  // 2. Gelöschte Abschnitte entfernen.
  for (const alt of vorher) {
    if (alt.zoneId === undefined || bleibende.has(alt.zoneId)) continue;
    for (const pset of EIGENE_PSETS) if (hatPset(z, alt.zoneId, pset)) z.view.deletePropertySet(alt.zoneId, pset);
    z.editor.removeEntity(alt.zoneId);
    ergebnis.geloescht++;
  }

  // 3. Zonen anlegen oder nachführen, Merkmale und Beziehungen neu schreiben.
  const zonenProGeschoss = new Map<number, number[]>();
  const gebaeude = idsVonTyp(z, 'IfcBuilding')[0];
  const aus: Abschnitt[] = [];
  for (const abschnitt of abschnitte) {
    let zoneId = abschnitt.zoneId;
    if (zoneId === undefined) {
      zoneId = z.editor.addEntity('IfcSpatialZone', [
        generateIfcGuid(),
        besitzRef,
        abschnitt.name || null,
        abschnitt.beschreibung || null,
        null,
        null,
        null,
        abschnitt.langname || null,
        '.FIRESAFETY.',
      ] as Parameters<StoreEditor['addEntity']>[1]).expressId;
      ergebnis.angelegt++;
    } else {
      const a = attribute(z, zoneId);
      const setze = (index: number, wert: string) => {
        if (text(a?.[index]) !== wert) z.editor.setPositionalAttribute(zoneId!, index, wert || null);
      };
      setze(NAME, abschnitt.name);
      setze(DESCRIPTION, abschnitt.beschreibung);
      setze(LONG_NAME, abschnitt.langname);
      ergebnis.geaendert++;
    }

    // Merkmale: eigene Gruppen ersetzen.
    const gruppen = new Map<string, Array<{ name: string; value: string; type: PropertyValueType }>>();
    const neu = (pset: string, name: string, value: string) => {
      const liste = gruppen.get(pset) ?? [];
      liste.push({ name, value, type: PropertyValueType.Label });
      gruppen.set(pset, liste);
    };
    for (const m of MERKMALE) {
      const w = abschnitt.merkmale[merkmalSchluessel(m.pset, m.name)]?.trim();
      if (w) neu(m.pset, m.name, w);
    }
    const fluchtweg = ARTEN[abschnitt.art].fluchtweg;
    if (fluchtweg) neu(FLUCHTWEG.pset, FLUCHTWEG.name, fluchtweg);
    for (const pset of EIGENE_PSETS) {
      if (hatPset(z, zoneId, pset)) z.view.deletePropertySet(zoneId, pset);
    }
    for (const [pset, werte] of gruppen) z.view.createPropertySet(zoneId, pset, werte);

    const raeume = [...new Set(abschnitt.raeume)];
    if (raeume.length) {
      z.editor.addEntity('IfcRelReferencedInSpatialStructure', [
        generateIfcGuid(),
        besitzRef,
        null,
        null,
        raeume.map((r) => `#${r}`),
        `#${zoneId}`,
      ] as Parameters<StoreEditor['addEntity']>[1]);
    }
    const geschosse = new Set(raeume.map((r) => geschossVonRaum.get(r)).filter((g): g is number => g !== undefined));
    if (!geschosse.size && gebaeude !== undefined) geschosse.add(gebaeude);
    for (const g of geschosse) zonenProGeschoss.set(g, [...(zonenProGeschoss.get(g) ?? []), zoneId]);

    aus.push({ ...abschnitt, zoneId, raeume });
  }
  for (const [g, zonen] of zonenProGeschoss) {
    z.editor.addEntity('IfcRelReferencedInSpatialStructure', [
      generateIfcGuid(),
      besitzRef,
      null,
      null,
      zonen.map((id) => `#${id}`),
      `#${g}`,
    ] as Parameters<StoreEditor['addEntity']>[1]);
  }
  return { abschnitte: aus, ergebnis };
}

function hatPset(z: Pick<Schreibzugriff, 'view'>, id: number, pset: string): boolean {
  return z.view.getForEntity(id).some((p) => p.name === pset);
}

/** Nächster freier Name für eine Art: F01, F02 … / FK1 … / FT1 … */
export function naechsterName(art: Abschnittsart, abschnitte: readonly Abschnitt[]): string {
  const p = ARTEN[art].praefix;
  const re = new RegExp(`^${p}(\\d+)$`);
  const max = Math.max(0, ...abschnitte.map((a) => Number(re.exec(a.name)?.[1] ?? 0)));
  return `${p}${String(max + 1).padStart(art === 'brandabschnitt' ? 2 : 1, '0')}`;
}

/** Wie zwei Stände sich unterscheiden (für «nicht übernommen»). */
export function gleich(a: readonly Abschnitt[], b: readonly Abschnitt[]): boolean {
  const norm = (x: readonly Abschnitt[]) =>
    JSON.stringify(
      x.map((s) => ({ ...s, farbe: 0, raeume: [...s.raeume].sort((p, q) => p - q), merkmale: Object.fromEntries(Object.entries(s.merkmale).filter(([, v]) => v.trim()).sort()) })),
    );
  return norm(a) === norm(b);
}
