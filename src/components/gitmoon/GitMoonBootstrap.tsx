// Garante a conta GitMoon gratuita do usuário logado no primeiro acesso.
// Não renderiza nada e não bloqueia a tela: se falhar, tenta de novo na próxima sessão.
import { useEffect } from 'react'
import { useAuth } from '@/hooks/useAuth'
import { ensureGitMoonAccount, fillProfileLang } from '@/lib/gitmoon/client'

export function GitMoonBootstrap() {
  const { user } = useAuth()
  const userId = user?.id
  useEffect(() => {
    if (userId) {
      void ensureGitMoonAccount(userId)
      void fillProfileLang(userId)
    }
  }, [userId])
  return null
}
