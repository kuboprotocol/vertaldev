import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync('supabase/migrations/20261207224500_revoke_anon_security_definer.sql', 'utf8').toLowerCase();

const ELEVEN = [
  'crm_can_read(uuid)',
  'crm_can_read_path(text)',
  'crm_can_write(uuid)',
  'crm_can_write_path(text)',
  'crm_is_admin(uuid)',
  'crm_is_admin_path(text)',
  'crm_role(uuid)',
  'gitmoon_sync_enqueue()',
  'vertal_first_app_enqueue()',
  'record_affiliate_event(text, text, inet, text, text, uuid, jsonb)',
  'record_shortlink_view(uuid, inet, text)',
];

describe('migração: anon sem EXECUTE nas 11 funções SECURITY DEFINER', () => {
  it.each(ELEVEN)('revoga de public e anon: %s', (fn) => {
    const re = new RegExp(`revoke execute on function public\\.${fn.replace(/[()]/g, '\\$&')} from public, anon`);
    expect(sql).toMatch(re);
  });

  it('as funções usadas pelas políticas RLS do CRM continuam para authenticated', () => {
    for (const fn of ELEVEN.filter((f) => f.startsWith('crm_'))) {
      expect(sql).toContain(`grant execute on function public.${fn} to authenticated, service_role`);
    }
  });

  it('nunca concede nada ao anon', () => {
    expect(sql).not.toMatch(/grant[^;]*\bto\b[^;]*\banon\b/);
  });
});
