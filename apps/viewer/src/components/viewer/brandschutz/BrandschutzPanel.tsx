/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Fachmodell Brandschutz (IG BIM & Brandschutz): Brandabschnitte und
 * Fluchtwege als IfcSpatialZone (FIRESAFETY) anlegen, Räume zuordnen,
 * Anforderungen erfassen.
 *
 * Das Panel hält einen Entwurf und schreibt ihn mit «Übernehmen» ins Modell
 * (`lib/brandschutz/modell.ts`). Gespeichert wird danach über den normalen
 * IFC-Export, der die Änderungen mitnimmt.
 *
 * Räume werden nach Abschnitt eingefärbt. Mit «Zuordnen per Klick» schaltet
 * ein Klick auf einen Raum im Modell ihn in den gewählten Abschnitt hinein
 * oder wieder heraus.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Flame, Plus, Trash2, X, Check, MousePointerClick } from 'lucide-react';
import type { IfcDataStore } from '@ifc-lite/parser';
import { StoreEditor } from '@ifc-lite/mutations';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ScrollArea } from '@/components/ui/scroll-area';
import { toast } from '@/components/ui/toast';
import { useViewerStore } from '@/store';
import { toGlobalIdFromModels } from '@/store/globalId';
import { resolveEntityRef } from '@/store/resolveEntityRef';
import { dataMutationPermission, mutationDenialMessage } from '@/store/mutation-permission';
import { createModelMutationView } from '@/utils/model-mutation-view';
import { ARTEN, MERKMALE, PALETTE, type Abschnittsart } from '@/lib/brandschutz/merkmale';
import {
  gleich, lies, merkmalSchluessel, naechsterName, schreibe,
  type Abschnitt, type Brandschutzmodell, type Schreibzugriff,
} from '@/lib/brandschutz/modell';

export interface BrandschutzPanelProps {
  onClose: () => void;
}

const LEER: Brandschutzmodell = { geschosse: [], raeume: [], abschnitte: [] };
const css = ([r, g, b]: readonly number[]) => `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)})`;
const farbeVon = (a: Abschnitt) => PALETTE[a.farbe % PALETTE.length];

/** Lese- und Schreibzugriff auf ein Modell, wie die übrigen Schreibwege ihn holen. */
function zugriffFuer(modelId: string): Schreibzugriff | null {
  const state = useViewerStore.getState();
  const store = state.models.get(modelId)?.ifcDataStore as IfcDataStore | null | undefined;
  if (!store) return null;
  let view = state.getMutationView(modelId);
  if (!view) {
    view = createModelMutationView(store, modelId);
    state.registerMutationView(modelId, view);
  }
  let editor = state.storeEditors.get(modelId);
  if (!editor) {
    editor = new StoreEditor(store, view);
    state.storeEditors.set(modelId, editor);
  }
  return { store, view, editor };
}

export function BrandschutzPanel({ onClose }: BrandschutzPanelProps): React.ReactElement {
  const models = useViewerStore((s) => s.models);
  const activeModelId = useViewerStore((s) => s.activeModelId);
  const modelId = useMemo(
    () => (activeModelId && models.has(activeModelId) ? activeModelId : [...models.keys()][0] ?? null),
    [models, activeModelId],
  );

  const [basis, setBasis] = useState<Brandschutzmodell>(LEER);
  const [entwurf, setEntwurf] = useState<Abschnitt[]>([]);
  const [aktiv, setAktiv] = useState<string | null>(null);
  const [klick, setKlick] = useState(true);
  const [suche, setSuche] = useState('');

  // Einlesen, sobald ein Modell da ist (und nach dem Übernehmen).
  const neuLesen = useCallback((behalteAktiv?: string | null) => {
    if (!modelId) {
      setBasis(LEER);
      setEntwurf([]);
      return;
    }
    const z = zugriffFuer(modelId);
    if (!z) return;
    const m = lies(z);
    setBasis(m);
    setEntwurf(m.abschnitte);
    setAktiv((alt) => {
      const wunsch = behalteAktiv ?? alt;
      const name = entwurfRef.current.find((a) => a.schluessel === wunsch)?.name;
      return m.abschnitte.find((a) => a.schluessel === wunsch || (name && a.name === name))?.schluessel
        ?? m.abschnitte[0]?.schluessel ?? null;
    });
  }, [modelId]);
  const entwurfRef = useRef(entwurf);
  entwurfRef.current = entwurf;
  useEffect(() => neuLesen(), [neuLesen]);

  const raumNachId = useMemo(() => new Map(basis.raeume.map((r) => [r.id, r])), [basis]);
  const geschossVon = useMemo(() => new Map(basis.raeume.map((r) => [r.id, r.geschossId])), [basis]);
  const zuordnung = useMemo(() => {
    const m = new Map<number, Abschnitt>();
    for (const a of entwurf) for (const r of a.raeume) m.set(r, a);
    return m;
  }, [entwurf]);
  const aktuell = entwurf.find((a) => a.schluessel === aktiv) ?? null;
  const offen = !gleich(basis.abschnitte, entwurf);

  /* ── Änderungen am Entwurf ── */

  const aendere = (schluessel: string, f: (a: Abschnitt) => Abschnitt) =>
    setEntwurf((alle) => alle.map((a) => (a.schluessel === schluessel ? f(a) : a)));

  const neuerAbschnitt = (art: Abschnittsart = 'brandabschnitt'): Abschnitt => {
    const belegt = new Set(entwurfRef.current.map((a) => a.farbe % PALETTE.length));
    let farbe = entwurfRef.current.length;
    for (let i = 0; i < PALETTE.length; i++) if (!belegt.has(i)) { farbe = i; break; }
    const a: Abschnitt = {
      schluessel: `neu-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: naechsterName(art, entwurfRef.current),
      langname: '', beschreibung: '', art, merkmale: {}, raeume: [], farbe,
    };
    setEntwurf((alle) => [...alle, a]);
    setAktiv(a.schluessel);
    return a;
  };

  /** Raum dem aktiven Abschnitt zuordnen oder herausnehmen. Ein Raum gehört zu genau einem Abschnitt. */
  const umschalten = useCallback((raumId: number, ziel?: string) => {
    const zielSchluessel = ziel ?? aktivRef.current;
    if (!zielSchluessel) {
      toast.info('Zuerst einen Abschnitt wählen oder mit «Neu» anlegen.');
      return;
    }
    setEntwurf((alle) => {
      const drin = alle.find((a) => a.schluessel === zielSchluessel)?.raeume.includes(raumId);
      return alle.map((a) => {
        if (a.schluessel === zielSchluessel) {
          return { ...a, raeume: drin ? a.raeume.filter((r) => r !== raumId) : [...a.raeume, raumId] };
        }
        return a.raeume.includes(raumId) && !drin ? { ...a, raeume: a.raeume.filter((r) => r !== raumId) } : a;
      });
    });
  }, []);
  const aktivRef = useRef(aktiv);
  aktivRef.current = aktiv;

  const auswahlZuordnen = () => {
    if (!modelId || !aktuell) return;
    const ids = [...useViewerStore.getState().selectedEntityIds]
      .map((g) => resolveEntityRef(g))
      .filter((ref) => ref.modelId === modelId && raumNachId.has(ref.expressId))
      .map((ref) => ref.expressId);
    if (!ids.length) {
      toast.info('In der Auswahl ist kein Raum.');
      return;
    }
    for (const id of ids) if (!aktuell.raeume.includes(id)) umschalten(id, aktuell.schluessel);
  };

  /* ── Klick im Modell ── */

  useEffect(() => {
    if (!klick || !modelId) return;
    let letzte = useViewerStore.getState().selectedEntityId;
    return useViewerStore.subscribe((state) => {
      const id = state.selectedEntityId;
      if (id === letzte) return;
      letzte = id;
      if (id === null || id === undefined) return;
      const ref = resolveEntityRef(id);
      if (ref.modelId !== modelId || !raumNachIdRef.current.has(ref.expressId)) return;
      umschalten(ref.expressId);
    });
  }, [klick, modelId, umschalten]);
  const raumNachIdRef = useRef(raumNachId);
  raumNachIdRef.current = raumNachId;

  /* ── Räume sichtbar und eingefärbt ── */

  useEffect(() => {
    const state = useViewerStore.getState();
    if (!state.typeVisibility.spaces) state.toggleTypeVisibility('spaces');
    return () => useViewerStore.getState().resetMeshColors();
  }, []);

  useEffect(() => {
    if (!modelId) return;
    const state = useViewerStore.getState();
    // `models` wird hier gelesen, nicht abonniert: das Einfärben ändert den
    // Store, und ein Abo würde diesen Effekt endlos neu auslösen.
    const models = state.models;
    const farben = new Map<number, [number, number, number, number]>();
    for (const r of basis.raeume) {
      const a = zuordnung.get(r.id);
      const g = toGlobalIdFromModels(models, modelId, r.id);
      if (!a) farben.set(g, [0.82, 0.82, 0.82, 0.35]);
      else {
        const [cr, cg, cb] = farbeVon(a);
        farben.set(g, [cr, cg, cb, a.schluessel === aktiv ? 0.9 : 0.6]);
      }
    }
    state.resetMeshColors();
    if (farben.size) state.updateMeshColors(farben, { override: true });
  }, [basis, zuordnung, aktiv, modelId]);

  /* ── Übernehmen ── */

  const uebernehmen = () => {
    if (!modelId) return;
    const ohneName = entwurf.find((a) => !a.name.trim());
    if (ohneName) {
      toast.error('Jeder Abschnitt braucht einen Namen, z. B. F01.');
      setAktiv(ohneName.schluessel);
      return;
    }
    const permission = dataMutationPermission(useViewerStore.getState(), modelId);
    if (!permission.allowed) {
      toast.error(`Nicht übernommen: ${mutationDenialMessage(permission.reason)}.`);
      return;
    }
    const z = zugriffFuer(modelId);
    if (!z) return;
    try {
      const { ergebnis } = schreibe(z, basis.abschnitte, entwurf, geschossVon);
      useViewerStore.getState().markModelsDirty([modelId]);
      neuLesen(aktiv);
      const teile = [
        ergebnis.angelegt && `${ergebnis.angelegt} neu`,
        ergebnis.geaendert && `${ergebnis.geaendert} nachgeführt`,
        ergebnis.geloescht && `${ergebnis.geloescht} gelöscht`,
      ].filter(Boolean);
      toast.success(`Brandabschnitte übernommen (${teile.join(', ') || 'keine'}). Speichern mit Export › IFC.`);
    } catch (e) {
      toast.error(`Nicht übernommen: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  /* ── Darstellung ── */

  const q = suche.trim().toLowerCase();
  const gruppen = useMemo(() => {
    const passt = (name: string, lang: string) => !q || `${name} ${lang}`.toLowerCase().includes(q);
    const alle = [...basis.geschosse.map((g) => ({ id: g.id as number | undefined, name: g.name })), { id: undefined, name: 'Ohne Geschoss' }];
    return alle
      .map((g) => ({ ...g, raeume: basis.raeume.filter((r) => r.geschossId === g.id && passt(r.name, r.langname)) }))
      .filter((g) => g.raeume.length > 0);
  }, [basis, q]);
  const zugeordnet = zuordnung.size;

  return (
    <div className="flex h-full flex-col text-xs">
      <div className="flex items-center gap-2 border-b px-2 py-1.5">
        <Flame className="h-4 w-4 text-orange-600" />
        <span className="text-sm font-medium">Brandabschnitte</span>
        <Button size="sm" variant="ghost" className="ml-auto h-6 w-6 p-0" onClick={onClose} aria-label="Schliessen">
          <X className="h-3.5 w-3.5" />
        </Button>
      </div>

      {!modelId && <p className="p-4 text-center text-muted-foreground">Kein Modell geladen.</p>}
      {modelId && basis.raeume.length === 0 && (
        <p className="p-4 text-center text-muted-foreground">
          Das Modell enthält keine Räume (IfcSpace). Brandabschnitte werden aus Räumen gebildet.
        </p>
      )}

      {modelId && basis.raeume.length > 0 && (
        <ScrollArea className="flex-1">
          <div className="space-y-3 p-2">
            {/* Abschnitte */}
            <section>
              <div className="mb-1 flex items-center gap-1">
                <span className="font-medium">Abschnitte</span>
                <span className="text-muted-foreground">{entwurf.length}</span>
                <Button size="sm" variant="outline" className="ml-auto h-6 gap-1 px-2" onClick={() => neuerAbschnitt()}>
                  <Plus className="h-3 w-3" /> Neu
                </Button>
              </div>
              {entwurf.length === 0 && (
                <p className="text-muted-foreground">Noch keine Abschnitte. «Neu» legt F01 an.</p>
              )}
              <ul className="space-y-0.5">
                {entwurf.map((a) => (
                  <li key={a.schluessel}>
                    <button
                      type="button"
                      onClick={() => setAktiv(a.schluessel)}
                      className={`flex w-full items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-muted ${a.schluessel === aktiv ? 'bg-orange-50 ring-1 ring-orange-500 dark:bg-orange-950' : ''}`}
                    >
                      <i className="h-3 w-3 shrink-0 rounded-sm" style={{ background: css(farbeVon(a)) }} />
                      <span className="font-semibold">{a.name || '(ohne Name)'}</span>
                      <span className="truncate text-muted-foreground">{a.langname || ARTEN[a.art].label}</span>
                      <span className="ml-auto shrink-0 text-muted-foreground">{a.raeume.length} R.</span>
                      <span className="w-10 shrink-0 text-right font-semibold text-red-700">
                        {a.merkmale[merkmalSchluessel('CHIBB_SpatialZoneCommon', 'FireRatingReq')] ?? ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>

            {/* Formular */}
            {aktuell && (
              <section className="space-y-1.5 rounded border p-2">
                <div className="flex items-center gap-1">
                  <span className="font-medium">{aktuell.name || 'Abschnitt'}</span>
                  <Button
                    size="sm" variant="ghost" className="ml-auto h-6 gap-1 px-2 text-red-700"
                    onClick={() => {
                      setEntwurf((alle) => alle.filter((x) => x.schluessel !== aktuell.schluessel));
                      setAktiv(entwurf.find((x) => x.schluessel !== aktuell.schluessel)?.schluessel ?? null);
                    }}
                  >
                    <Trash2 className="h-3 w-3" /> Löschen
                  </Button>
                </div>
                <label className="block">
                  <span className="text-muted-foreground">Art</span>
                  <select
                    className="mt-0.5 block h-7 w-full rounded border bg-background px-1.5"
                    value={aktuell.art}
                    onChange={(e) => {
                      const art = e.target.value as Abschnittsart;
                      aendere(aktuell.schluessel, (a) => {
                        const vorschlag = new RegExp(`^${ARTEN[a.art].praefix}\\d+$`).test(a.name);
                        const rest = entwurf.filter((x) => x.schluessel !== a.schluessel);
                        return { ...a, art, name: vorschlag ? naechsterName(art, rest) : a.name };
                      });
                    }}
                  >
                    {Object.entries(ARTEN).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                  </select>
                </label>
                <div className="grid grid-cols-[5rem_1fr] gap-1.5">
                  <label className="block">
                    <span className="text-muted-foreground">Name</span>
                    <Input className="mt-0.5 h-7 text-xs" value={aktuell.name}
                      onChange={(e) => aendere(aktuell.schluessel, (a) => ({ ...a, name: e.target.value }))} />
                  </label>
                  <label className="block">
                    <span className="text-muted-foreground">Langname</span>
                    <Input className="mt-0.5 h-7 text-xs" value={aktuell.langname} placeholder="z. B. Büros Ost"
                      onChange={(e) => aendere(aktuell.schluessel, (a) => ({ ...a, langname: e.target.value }))} />
                  </label>
                </div>
                <div className="pt-1 font-medium">Anforderungen</div>
                {MERKMALE.map((m) => {
                  const k = merkmalSchluessel(m.pset, m.name);
                  const listId = `bs-vorschlag-${m.name}`;
                  return (
                    <label key={k} className="block" title={`${m.pset}.${m.name}${m.hilfe ? ` · ${m.hilfe}` : ''}`}>
                      <span className="text-muted-foreground">{m.label}</span>
                      <Input
                        className="mt-0.5 h-7 text-xs" list={listId} placeholder={m.vorschlaege[0] ? `z. B. ${m.vorschlaege[0]}` : ''}
                        value={aktuell.merkmale[k] ?? ''}
                        onChange={(e) => aendere(aktuell.schluessel, (a) => {
                          const merkmale = { ...a.merkmale };
                          if (e.target.value.trim()) merkmale[k] = e.target.value;
                          else delete merkmale[k];
                          return { ...a, merkmale };
                        })}
                      />
                      <datalist id={listId}>{m.vorschlaege.map((v) => <option key={v} value={v} />)}</datalist>
                    </label>
                  );
                })}
              </section>
            )}

            {/* Räume */}
            <section>
              <div className="mb-1 flex items-center gap-1">
                <span className="font-medium">Räume</span>
                <span className="text-muted-foreground">{zugeordnet} von {basis.raeume.length} zugeordnet</span>
              </div>
              <div className="mb-1.5 flex items-center gap-1">
                <Button size="sm" variant={klick ? 'default' : 'outline'} className="h-6 gap-1 px-2" onClick={() => setKlick(!klick)}
                  title="Ein Klick auf einen Raum im Modell ordnet ihn dem gewählten Abschnitt zu oder nimmt ihn heraus">
                  <MousePointerClick className="h-3 w-3" /> Zuordnen per Klick
                </Button>
                <Button size="sm" variant="outline" className="h-6 px-2" disabled={!aktuell} onClick={auswahlZuordnen}>
                  Auswahl zuordnen
                </Button>
              </div>
              <Input className="mb-1.5 h-7 text-xs" placeholder="Raum suchen …" value={suche} onChange={(e) => setSuche(e.target.value)} />
              {gruppen.map((g) => (
                <div key={g.id ?? 'ohne'} className="mb-1.5">
                  <div className="flex items-center gap-1 py-0.5 text-[11px] font-semibold uppercase tracking-wide">
                    {g.name} <span className="font-normal text-muted-foreground">{g.raeume.length}</span>
                    {aktuell && (
                      <button type="button" className="ml-auto font-normal normal-case text-blue-600 hover:underline"
                        onClick={() => g.raeume.forEach((r) => { if (!aktuell.raeume.includes(r.id)) umschalten(r.id, aktuell.schluessel); })}>
                        alle zu {aktuell.name || 'Abschnitt'}
                      </button>
                    )}
                  </div>
                  {g.raeume.map((r) => {
                    const a = zuordnung.get(r.id);
                    const drin = !!aktuell && a?.schluessel === aktuell.schluessel;
                    return (
                      <label key={r.id} className={`flex cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 hover:bg-muted ${drin ? 'bg-orange-50 dark:bg-orange-950' : ''}`}>
                        <input type="checkbox" checked={drin} onChange={() => umschalten(r.id)} />
                        <span className="font-semibold">{r.name || `#${r.id}`}</span>
                        <span className="truncate text-muted-foreground">{r.langname}</span>
                        {a && (
                          <span className="ml-auto shrink-0 rounded px-1 text-[10px] font-bold text-white" style={{ background: css(farbeVon(a)) }}>
                            {a.name}
                          </span>
                        )}
                      </label>
                    );
                  })}
                </div>
              ))}
            </section>
          </div>
        </ScrollArea>
      )}

      {modelId && basis.raeume.length > 0 && (
        <div className="flex items-center gap-2 border-t px-2 py-1.5">
          <span className="text-muted-foreground">{offen ? 'Nicht übernommen' : 'Im Modell'}</span>
          {offen && (
            <Button size="sm" variant="ghost" className="h-6 px-2" onClick={() => neuLesen()}>Verwerfen</Button>
          )}
          <Button size="sm" className="ml-auto h-6 gap-1 px-2" disabled={!offen} onClick={uebernehmen}>
            <Check className="h-3 w-3" /> Übernehmen
          </Button>
        </div>
      )}
    </div>
  );
}

export default BrandschutzPanel;
