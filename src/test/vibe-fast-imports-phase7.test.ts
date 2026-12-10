// @vitest-environment node
// Fase 7 (10/12/2026, run 3 ao vivo): App.tsx completado pela rodada de imports usava `import AddItemForm from`
// enquanto o componente só tinha `export function AddItemForm` → o app não compilava.
import { describe, expect, it } from 'vitest';
import { exportSignatures, fastMissingImportInstruction, fixDefaultNamedImports, type FastPlan } from '../../supabase/functions/_shared/vibeFastBuild';

const map = (o: Record<string, string>) => new Map(Object.entries(o).map(([p, c]) => [p, { content: c }]));

describe('fixDefaultNamedImports', () => {
  it('default import of a named-only export becomes a named import', () => {
    const files = map({
      'src/App.tsx': 'import AddItemForm from "./components/AddItemForm";\nimport Onboarding from "./components/Onboarding";\nimport React from "react";\n',
      'src/components/AddItemForm.tsx': 'export function AddItemForm() { return null; }\n',
      'src/components/Onboarding.tsx': 'export default function Onboarding() { return null; }\n',
    });
    const fixed = fixDefaultNamedImports(files);
    expect(fixed).toHaveLength(1);
    const app = files.get('src/App.tsx')!.content;
    expect(app).toContain('import { AddItemForm } from "./components/AddItemForm";');
    expect(app).toContain('import Onboarding from "./components/Onboarding";');
    expect(app).toContain('import React from "react";');
  });
  it('named import of a default-only export becomes a default import', () => {
    const files = map({
      'src/App.tsx': "import { ItemRow } from '@/components/ItemRow';\n",
      'src/components/ItemRow.tsx': 'function ItemRow() { return null; }\nexport default ItemRow;\n',
    });
    expect(fixDefaultNamedImports(files)).toHaveLength(1);
    expect(files.get('src/App.tsx')!.content).toContain("import ItemRow from '@/components/ItemRow';");
  });
  it('leaves matching imports, both exports, and unknown names alone', () => {
    const src = {
      'src/App.tsx': 'import Btn from "./Btn";\nimport { Other } from "./Row";\nimport Thing from "./Both";\n',
      'src/Btn.tsx': 'export default function Btn() {}\n',
      'src/Row.tsx': 'export function Row() {}\n',
      'src/Both.tsx': 'export function Thing() {}\nexport default Thing;\n',
    };
    const files = map(src);
    expect(fixDefaultNamedImports(files)).toEqual([]);
    expect(files.get('src/App.tsx')!.content).toBe(src['src/App.tsx']);
  });
});

describe('fastMissingImportInstruction with sibling exports', () => {
  const plan = { files: [{ path: 'src/main.tsx', purpose: 'x', size: 's' }], contract: '' } as unknown as FastPlan;
  it('shows existing exports and props interfaces to the import filler', () => {
    const btn = 'import { x } from "y";\ninterface ReadAloudButtonProps {\n  items: string[];\n  lang: string;\n}\nexport function ReadAloudButton({ items }: ReadAloudButtonProps) {\n  return null;\n}\nexport default ReadAloudButton;\n';
    const sig = exportSignatures(btn);
    expect(sig).toContain('interface ReadAloudButtonProps {');
    expect(sig).toContain('items: string[];');
    expect(sig).toContain('export function ReadAloudButton({ items }: ReadAloudButtonProps)');
    expect(sig).not.toContain('return null');
    const txt = fastMissingImportInstruction(plan, { path: 'src/App.tsx', purpose: 'p', size: 'm' } as never, { path: 'src/main.tsx', content: 'import App from "./App";' }, [
      { path: 'src/components/ReadAloudButton.tsx', content: btn }, { path: 'src/index.css', content: 'body{}' },
    ]);
    expect(txt).toContain('// src/components/ReadAloudButton.tsx');
    expect(txt).toContain('default só onde há "export default"');
    expect(txt).not.toContain('src/index.css');
  });
  it('is unchanged without siblings (old callers)', () => {
    const txt = fastMissingImportInstruction(plan, { path: 'src/App.tsx', purpose: 'p', size: 'm' } as never, { path: 'src/main.tsx', content: '' });
    expect(txt).not.toContain('Exports e props');
  });
});
