// Projetos do usuário para as abas Início e Projetos (mesma consulta do painel antigo; RLS limita ao dono).
import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';

export interface ShellProject {
  id: string;
  title: string;
  description: string | null;
  updated_at: string;
  is_published: boolean;
}

export function useShellProjects() {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [projects, setProjects] = useState<ShellProject[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!userId) return;
    let alive = true;
    void supabase
      .from('projects')
      .select('id, title, description, updated_at, is_published')
      .order('updated_at', { ascending: false })
      .then(({ data, error }) => {
        if (!alive) return;
        if (error) setFailed(true);
        else setProjects((data as ShellProject[] | null) ?? []);
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [userId]);
  return { projects, loading, failed };
}

export function formatUpdated(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const days = Math.floor((now.getTime() - d.getTime()) / 86_400_000);
  if (days <= 0) return 'Hoje';
  if (days === 1) return 'Ontem';
  if (days < 7) return `Há ${days} dias`;
  return d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
}
