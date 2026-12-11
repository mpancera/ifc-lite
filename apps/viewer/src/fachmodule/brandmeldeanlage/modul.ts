/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { Cable, Radio, Shapes } from 'lucide-react';
import { SymbolCatalogPanel } from '@/components/viewer/SymbolCatalogPanel';
import { ADD_ELEMENT, PRODUCT_LIBRARY, roleGroup } from '@/components/viewer/disciplines/definitions';
import type { FachmodulDefinition } from '../types';

/** Brandmeldeanlage: the fire detection installation, from role to plan symbol. */
export const BRANDMELDEANLAGE: FachmodulDefinition = {
  id: 'brandmeldeanlage',
  groups: [
    roleGroup('fire'),
    { label: 'Devices', items: [ADD_ELEMENT, PRODUCT_LIBRARY] },
    {
      label: 'Detection',
      items: [
        {
          id: 'wiring',
          kind: 'panel',
          panel: 'wiring',
          label: 'Verkabeln',
          tooltip: 'Melder der Reihe nach anklicken, wie das Kabel läuft — legt Anschlüsse, Verbindungen und den Melderkreis an',
          icon: Cable,
          needsModel: true,
        },
        {
          id: 'detectorGroups',
          kind: 'panel',
          panel: 'detectorGroups',
          label: 'Meldergruppen',
          ribbonLabel: 'Melder­gruppen',
          tooltip: 'Je Auslösezone einen Melderkreis bilden und die Melder mit ihrem Kennzeichen beschriften',
          icon: Radio,
          needsModel: true,
        },
      ],
    },
    {
      label: 'Symbols',
      items: [
        {
          id: 'symbolCatalog',
          kind: 'dialog',
          Dialog: SymbolCatalogPanel,
          label: 'Symbolkatalog',
          ribbonLabel: 'Symbol­katalog',
          tooltip: 'Die Plansymbole abgleichen, die eine Fachklasse auf der Zeichnung bekommt',
          icon: Shapes,
        },
      ],
    },
  ],
};
