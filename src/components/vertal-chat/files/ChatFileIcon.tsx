// Ícone por categoria do catálogo (supabase/functions/_shared/chatFiles/catalog.ts).
import {
  Archive, BookOpen, Box, Code2, Database, File, FileSpreadsheet, FileText, Film, Image as ImageIcon, Mail, Music, Palette, Presentation, ShieldAlert, Type,
} from 'lucide-react';

const ICONS: Record<string, typeof File> = {
  pdf: FileText, document: FileText, spreadsheet: FileSpreadsheet, presentation: Presentation, text: FileText, code: Code2, data: Database,
  image: ImageIcon, audio: Music, video: Film, archive: Archive, ebook: BookOpen, email: Mail, font: Type, design: Palette, model3d: Box,
  executable: ShieldAlert, other: File,
};

export function ChatFileIcon({ cat, className }: { cat: string; className?: string }) {
  const Icon = ICONS[cat] ?? File;
  return <Icon className={className} aria-hidden />;
}
