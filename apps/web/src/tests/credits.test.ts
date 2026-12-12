/**
 * The in-game Credits screen must match what the asset build recorded: every CC BY asset in any
 * character's provenance (licence read from the asset's own header and from its pack) appears in
 * the credits with the same author and source, nothing is listed that no character uses, and the
 * licence text shown is the one the asset header states. docs/ASSET_LICENSES.md must carry the
 * same credit line.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ATTRIBUTED_ASSETS, CREDIT_LINE } from '../ui/credits';

interface ProvenanceEntry {
  asset: string;
  header?: { author?: string; license?: string };
  pack?: { author?: string; license?: string; source?: string } | null;
}

const CHARACTERS = { ah_kit: 'Ah Kit', uncle_wah: 'Uncle Wah', madam_lin: 'Madam Lin', mr_cheung: 'Mr. Cheung' } as const;
const repo = (p: string) => fileURLToPath(new URL(`../../../../${p}`, import.meta.url));
const isCcBy = (l?: string) => !!l && /^cc[\s_-]?by\b/i.test(l.trim());

function provenance(id: string): ProvenanceEntry[] {
  const raw = JSON.parse(readFileSync(repo(`tools/asset-pipeline/build/${id}/provenance.json`), 'utf8')) as { assets?: ProvenanceEntry[] } | ProvenanceEntry[];
  return Array.isArray(raw) ? raw : (raw.assets ?? []);
}

const required = Object.entries(CHARACTERS).flatMap(([id, name]) =>
  provenance(id)
    .filter((e) => isCcBy(e.header?.license) || isCcBy(e.pack?.license))
    .map((e) => ({ ...e, usedFor: name })),
);

describe('credits screen matches the asset provenance', () => {
  it('finds the CC BY assets in the build provenance', () => {
    expect(required.length).toBe(6);
  });

  it('lists every CC BY asset with the recorded author, licence text, source and character', () => {
    for (const r of required) {
      const c = ATTRIBUTED_ASSETS.find((a) => a.asset === r.asset);
      expect(c, `${r.asset} missing from credits`).toBeDefined();
      expect(c!.usedFor).toBe(r.usedFor);
      expect(c!.licenceAsStated).toBe(r.header?.license);
      expect(c!.source).toBe(r.pack?.source);
      const headerAuthor = r.header?.author ?? '';
      expect(c!.author === headerAuthor || c!.author.startsWith(r.pack?.author ?? '\u0000'), `${r.asset} author`).toBe(true);
      // Only the authors who state a version get a versioned licence link.
      if (/4\.0/.test(r.header?.license ?? '')) expect(c!.licence.label).toBe('CC BY 4.0');
      else expect(c!.licence.label).toMatch(/no version stated/);
    }
  });

  it('lists nothing that no character uses', () => {
    for (const c of ATTRIBUTED_ASSETS) expect(required.some((r) => r.asset === c.asset), `${c.asset} is not in any provenance`).toBe(true);
  });

  it('shows the same credit line as docs/ASSET_LICENSES.md', () => {
    const doc = readFileSync(repo('docs/ASSET_LICENSES.md'), 'utf8').replace(/\s+/g, ' ');
    expect(doc).toContain(CREDIT_LINE);
  });
});
