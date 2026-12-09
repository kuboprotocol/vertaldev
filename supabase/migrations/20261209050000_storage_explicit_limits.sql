-- Publicar jogo · versões de PC (Electron, ~100 MB por sistema) precisam de mais que o limite global de 50 MB do Storage.
-- Antes de subir o limite global do projeto para 200 MB (configuração do projeto, fora das migrations), os buckets que
-- hoje não têm limite próprio (e portanto usam o global de 50 MB) recebem 50 MB explícitos: nada muda para eles.
-- Aditiva: só preenche file_size_limit onde está vazio. game-publish já tem 200 MB próprio (20261209010000).
update storage.buckets
   set file_size_limit = 52428800
 where file_size_limit is null
   and id <> 'game-publish';
