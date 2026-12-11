/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Status-bar credits of a branded build (`VITE_BRAND`, see `lib/brand.ts`).
 *
 * The deployment carries its own name, and says plainly what it is built on:
 * IFClite, its original project, and the source of this version (MPL-2.0
 * asks that the source of a distributed build stays reachable).
 */

import { useEffect } from 'react';
import { BRAND } from '@/lib/brand';

const LINK = 'hover:text-primary transition-colors underline-offset-2 hover:underline';

export function BrandCredits() {
  useEffect(() => {
    if (BRAND === 'igbimbs') document.title = 'IFC-Viewer · IG BIM & Brandschutz';
  }, []);
  if (BRAND !== 'igbimbs') return null;
  return (
    <span className="flex items-center gap-1.5 whitespace-nowrap">
      <a href="https://www.bim-bs.ch" target="_blank" rel="noopener noreferrer" className={`${LINK} font-semibold text-[#df7100]`}>
        IG BIM&nbsp;&amp;&nbsp;Brandschutz
      </a>
      <span aria-hidden="true">·</span>
      <span>
        basiert auf{' '}
        <a href="https://www.ifclite.com" target="_blank" rel="noopener noreferrer" className={LINK} title="IFClite, das Original von LTplus AG">
          IFClite
        </a>
        {' '}(
        <a href="https://github.com/LTplus-AG/ifc-lite" target="_blank" rel="noopener noreferrer" className={LINK} title="Quellcode des Originals">
          Original
        </a>
        ,{' '}
        <a href="https://github.com/mpancera/ifc-lite" target="_blank" rel="noopener noreferrer" className={LINK} title="Quellcode dieser Fassung (MPL-2.0)">
          diese Fassung
        </a>
        , MPL-2.0)
      </span>
    </span>
  );
}
