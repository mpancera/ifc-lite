/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Rundlauf Fachmodell Brandschutz: lesen, schreiben, exportieren, neu lesen,
 * ändern, löschen. Mit einem kleinen Modell (zwei Geschosse, drei Räume).
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { IfcParser, extractPropertiesOnDemand, type IfcDataStore } from '@ifc-lite/parser';
import { StepExporter } from '@ifc-lite/export';
import { MutablePropertyView, StoreEditor } from '@ifc-lite/mutations';
import { lies, schreibe, merkmalSchluessel, type Abschnitt, type Schreibzugriff } from './modell.js';

const IFC = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION((''),'2;1');
FILE_NAME('bs','',(''),(''),'','','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCPROJECT('0Project0000000000000a',#4,'P',$,$,$,$,(#5),#6);
#2=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);
#4=IFCOWNERHISTORY($,$,$,.NOCHANGE.,$,$,$,0);
#6=IFCUNITASSIGNMENT((#2));
#7=IFCCARTESIANPOINT((0.,0.,0.));
#8=IFCAXIS2PLACEMENT3D(#7,$,$);
#5=IFCGEOMETRICREPRESENTATIONCONTEXT($,'Model',3,1.E-05,#8,$);
#20=IFCLOCALPLACEMENT($,#8);
#10=IFCSITE('0Site000000000000000aa',#4,'Site',$,$,#20,$,$,.ELEMENT.,$,$,$,$,$);
#11=IFCBUILDING('0Building00000000000aa',#4,'Haus',$,$,#20,$,$,.ELEMENT.,$,$,$);
#30=IFCBUILDINGSTOREY('0Storey00000000000000a',#4,'EG',$,$,#20,$,$,.ELEMENT.,0.);
#31=IFCBUILDINGSTOREY('0Storey00000000000000b',#4,'OG',$,$,#20,$,$,.ELEMENT.,3.);
#40=IFCSPACE('0Space000000000000000a',#4,'E.01',$,$,#20,$,'B\\X2\\00FC\\X0\\ro',.ELEMENT.,$,$);
#41=IFCSPACE('0Space000000000000000b',#4,'E.02',$,$,#20,$,'Korridor',.ELEMENT.,$,$);
#42=IFCSPACE('0Space000000000000000c',#4,'O.01',$,$,#20,$,'Treppe',.ELEMENT.,$,$);
#50=IFCRELAGGREGATES('0Agg00000000000000000a',#4,$,$,#1,(#10));
#51=IFCRELAGGREGATES('0Agg00000000000000000b',#4,$,$,#10,(#11));
#52=IFCRELAGGREGATES('0Agg00000000000000000c',#4,$,$,#11,(#30,#31));
#53=IFCRELAGGREGATES('0Agg00000000000000000d',#4,$,$,#30,(#40,#41));
#54=IFCRELAGGREGATES('0Agg00000000000000000e',#4,$,$,#31,(#42));
ENDSEC;
END-ISO-10303-21;
`;

async function parse(ifc: string): Promise<IfcDataStore> {
  const bytes = new TextEncoder().encode(ifc);
  return new IfcParser().parseColumnar(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
}

function zugriff(store: IfcDataStore): Schreibzugriff {
  const view = new MutablePropertyView(store.properties || null, 'm1');
  view.setOnDemandExtractor((id: number) => extractPropertiesOnDemand(store, id));
  return { store, view, editor: new StoreEditor(store, view) };
}

function exportiere(z: Schreibzugriff): string {
  const r = new StepExporter(z.store, z.view as never).export({ schema: 'IFC4', applyMutations: true });
  return typeof r.content === 'string' ? r.content : new TextDecoder().decode(r.content as Uint8Array);
}

const geschossVon = (m: ReturnType<typeof lies>) => new Map(m.raeume.map((r) => [r.id, r.geschossId]));

describe('Fachmodell Brandschutz', () => {
  it('liest Räume mit Geschoss und Langname', async () => {
    const m = lies(zugriff(await parse(IFC)));
    assert.deepEqual(m.geschosse.map((g) => g.name), ['EG', 'OG']);
    assert.deepEqual(m.raeume.map((r) => [r.name, r.langname, r.geschossId]), [
      ['E.01', 'Büro', 30],
      ['E.02', 'Korridor', 30],
      ['O.01', 'Treppe', 31],
    ]);
    assert.equal(m.abschnitte.length, 0);
  });

  it('schreibt Zonen, Beziehungen und Merkmale und liest sie nach dem Export wieder', async () => {
    const z = zugriff(await parse(IFC));
    const m = lies(z);
    const neu: Abschnitt[] = [
      {
        schluessel: 'a', name: 'F01', langname: 'Büros', beschreibung: '', art: 'brandabschnitt',
        merkmale: { [merkmalSchluessel('CHIBB_SpatialZoneCommon', 'FireRatingReq')]: 'EI30', [merkmalSchluessel('CHIBB_SpatialZoneCommon', 'FireRatingLoadBearing')]: 'R60' },
        raeume: [40], farbe: 0,
      },
      {
        schluessel: 'b', name: 'FK1', langname: '', beschreibung: '', art: 'fluchtweg-horizontal',
        merkmale: { [merkmalSchluessel('CHIBB_FireCompartmentRequirements', 'FireRatingWalls')]: 'EI60' },
        raeume: [41, 42], farbe: 1,
      },
    ];
    const { abschnitte, ergebnis } = schreibe(z, m.abschnitte, neu, geschossVon(m));
    assert.equal(ergebnis.angelegt, 2);
    assert.ok(abschnitte.every((a) => a.zoneId !== undefined));

    // Im selben Durchgang wieder lesbar.
    const imSpeicher = lies(z);
    assert.deepEqual(imSpeicher.abschnitte.map((a) => [a.name, a.art, a.raeume.sort()]), [
      ['F01', 'brandabschnitt', [40]],
      ['FK1', 'fluchtweg-horizontal', [41, 42]],
    ]);

    const step = exportiere(z);
    assert.match(step, /IFCSPATIALZONE\('[^']{22}',#4,'F01',\$,\$,\$,\$,'B\\X2\\00FC\\X0\\ros',\.FIRESAFETY\.\)/);
    assert.match(step, /'CHIBB_SpatialZoneCommon'/);
    assert.match(step, /'EscapeRouteType'/);
    assert.match(step, /IFCRELREFERENCEDINSPATIALSTRUCTURE\([^;]*\(#40\),#\d+\)/);

    const zwei = lies(zugriff(await parse(step)));
    const f01 = zwei.abschnitte.find((a) => a.name === 'F01')!;
    const fk1 = zwei.abschnitte.find((a) => a.name === 'FK1')!;
    assert.equal(f01.langname, 'Büros');
    assert.equal(f01.merkmale['CHIBB_SpatialZoneCommon.FireRatingReq'], 'EI30');
    assert.equal(fk1.art, 'fluchtweg-horizontal');
    assert.equal(fk1.raeume.length, 2);
  });

  it('ändert und löscht Abschnitte aus der Datei ohne verwaiste Verweise', async () => {
    const z1 = zugriff(await parse(IFC));
    const m1 = lies(z1);
    schreibe(z1, [], [
      { schluessel: 'a', name: 'F01', langname: '', beschreibung: '', art: 'brandabschnitt', merkmale: { 'CHIBB_SpatialZoneCommon.FireRatingReq': 'EI30' }, raeume: [40, 41], farbe: 0 },
      { schluessel: 'b', name: 'FT1', langname: '', beschreibung: '', art: 'fluchtweg-vertikal', merkmale: {}, raeume: [42], farbe: 1 },
    ], geschossVon(m1));
    const step1 = exportiere(z1);

    const z2 = zugriff(await parse(step1));
    const m2 = lies(z2);
    const f01 = { ...m2.abschnitte.find((a) => a.name === 'F01')! };
    f01.merkmale = { 'CHIBB_SpatialZoneCommon.FireRatingReq': 'EI60' };
    f01.raeume = [40];
    f01.langname = 'Nur Büro';
    schreibe(z2, m2.abschnitte, [f01], geschossVon(m2));
    const step2 = exportiere(z2);

    const m3 = lies(zugriff(await parse(step2)));
    assert.deepEqual(m3.abschnitte.map((a) => [a.name, a.langname, a.raeume, a.merkmale['CHIBB_SpatialZoneCommon.FireRatingReq']]), [
      ['F01', 'Nur Büro', [40], 'EI60'],
    ]);
    assert.equal((step2.match(/IFCSPATIALZONE\(/g) ?? []).length, 1);
    assert.doesNotMatch(step2, /'EI30'/);
    const definiert = new Set([...step2.matchAll(/^#(\d+)\s*=/gm)].map((x) => x[1]));
    const fehlend = [...step2.split('DATA;')[1].matchAll(/#(\d+)(?!\d|\s*=)/g)].map((x) => x[1]).filter((x) => !definiert.has(x));
    assert.deepEqual([...new Set(fehlend)], []);
  });
});
