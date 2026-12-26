// Avatar do usuário (foto do login ou a inicial) e o nome exibido, usados no layout novo (VERTAL_APP_SHELL).
import { useShellUser } from '@/lib/vertalShell/user';
import { cn } from '@/lib/utils';

export function ShellAvatar({ size = 'sm' }: { size?: 'sm' | 'lg' }) {
  const { name, avatar } = useShellUser();
  const box = size === 'lg' ? 'h-16 w-16 text-2xl' : 'h-10 w-10 text-base';
  if (avatar) {
    return <img src={avatar} alt="" referrerPolicy="no-referrer" className={cn('rounded-full object-cover', box)} />;
  }
  return (
    <span aria-hidden className={cn('inline-flex items-center justify-center rounded-full bg-gradient-to-br from-primary/90 to-primary/50 font-semibold text-primary-foreground', box)}>
      {(name.trim()[0] ?? 'V').toUpperCase()}
    </span>
  );
}
