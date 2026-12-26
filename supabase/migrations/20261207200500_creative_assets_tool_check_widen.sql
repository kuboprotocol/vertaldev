-- Aditivo (2026-12-07): amplia creative_assets_tool_check com as ferramentas que já gravam assets mas eram
-- recusadas pelo CHECK (o insert falhava em silêncio e o item nunca aparecia no histórico):
--   design (Estúdio de Design), emo (emo-animate), groq_transcribe / groq_chat (creative-groq),
--   transcribe_audio (transcribe-audio) e image_editor (reserva para o Editor de imagem).
-- Só acrescenta valores: todas as linhas existentes continuam válidas. Nenhum dado é alterado.
ALTER TABLE public.creative_assets DROP CONSTRAINT IF EXISTS creative_assets_tool_check;
ALTER TABLE public.creative_assets
  ADD CONSTRAINT creative_assets_tool_check CHECK (tool = ANY (ARRAY[
    'chat'::text, 'nano_banana'::text, 'downloader'::text, 'clips'::text, 'avatar'::text, 'shorts'::text,
    'music'::text, 'ebook'::text, 'video_studio'::text,
    'design'::text, 'emo'::text, 'groq_transcribe'::text, 'groq_chat'::text, 'transcribe_audio'::text,
    'image_editor'::text
  ])) NOT VALID;
ALTER TABLE public.creative_assets VALIDATE CONSTRAINT creative_assets_tool_check;
