# Vertal Clock · despertador

O despertador do Vertal Clock (painel "Relógio" do Vertal Chat, widget `<vertal-clock>` e o
aviso de alarme que aparece em qualquer tela do Vertal) toca alto, toca no mínimo 35 segundos
por vez e pode repetir quantas vezes o cliente quiser, ou até ele desligar.

## Como toca

| O que | Como funciona |
|---|---|
| Volume | Cada toque embutido foi medido (EBU R128, tabela `BUILTIN_LOUDNESS_LUFS` em `src/lib/clock/sound.ts`) e sobe até o mesmo nível alto (`ALARM_TARGET_LUFS` = -9 LUFS, até +15 dB). A música enviada pelo cliente é medida ao carregar e sobe do mesmo jeito; música que já é alta não é abaixada. Depois do ganho há um limitador (DynamicsCompressor), para o som ficar alto sem estourar. |
| Duração | Cada vez dura no mínimo 35 s (`ALARM_MIN_SECONDS`). A gravação, ou a música do cliente, repete inteira (sem cortar no meio) até o som passar de 35 s. Ex.: galo = 9 cantos (~39 s); despertador mecânico = 3 toques (~45 s); música de 3 min = toca inteira. |
| Vezes | 1, 2, 3, 4, 5, 10, 15, 20 ou 30 vezes (`RING_TIMES`), escolhidas no campo "Vezes" do alarme (pelo chat, por enquanto, 1 a 10; ver abaixo). |
| Até desligar | Opção "Até desligar" (`RING_FOREVER` = 0): o toque ou a música do cliente repete sem parar até a pessoa tocar em Parar ou Soneca. Por segurança (bateria, aparelho esquecido), para sozinho depois de 60 min (`FOREVER_CAP_MS`); o aviso continua na tela. |
| Amostra ("Ouvir") | Continua com 15 s (`CLIP_SECONDS`), já no volume novo, para a pessoa ouvir como vai tocar. |
| Sem rede / formato não suportado | Cai no bipe de reserva, agora mais forte, repetindo até Parar ou até o fim do alarme. |

O som toca em laço no próprio Web Audio (um só `AudioBufferSourceNode` com `loop`), então
continua com a aba em segundo plano, sem depender de timer do navegador.

## Pelo chat

Quem agenda pelo código (`scheduleChatAlarm`, usado pela ação `schedule_alarm` do Vertal Chat)
pode passar `ringTimes` 1, 2, 3, 4, 5, 10, 15, 20, 30 ou 0 (até desligar); texto como "infinito",
"sem parar" ou "até desligar" também vira 0. O contrato do agente (`supabase/functions/_shared/chatAgent.ts`)
continua aceitando 1, 2, 3, 4, 5 ou 10: esse arquivo é protegido pelo engine guard e pela linha de base
do prompt, então liberar 15, 20, 30 e "até desligar" pelo chat fica para uma mudança à parte.
Pela tela do relógio, todas as opções já funcionam.

## Limites do navegador e do aparelho

- O alarme toca enquanto o Vertal (ou a página com o widget) estiver aberto no aparelho, mesmo
  em outra aba. Um site não acorda um aparelho desligado ou um app fechado.
- O volume final ainda depende do volume de mídia do aparelho: o Vertal toca no máximo que o
  navegador permite, mas não muda o volume do celular.
- O navegador só libera som depois do primeiro toque na página; antes disso o alarme aparece
  na tela e na notificação.
- iPhone (Safari 17 ou mais novo): o Vertal pede a sessão de áudio de reprodução, que toca mesmo
  com a chave de silencioso ligada. Em versões mais antigas, a chave de silencioso pode calar o som.
- App Android (Capacitor): hoje usa o mesmo despertador da web; ainda não há alarme nativo do
  sistema (que tocaria com o app fechado).

## Arquivos

- `src/lib/clock/sound.ts`: volume, limitador, duração mínima, laço e "Até desligar".
- `src/lib/clock/alarms.ts`: `RING_TIMES`, `RING_FOREVER`, `RING_CHOICES`, `ALARM_MIN_SECONDS`, `parseRingTimes`, `describeRingTimes`.
- `src/lib/clock/engine.ts`: leva a escolha (inclusive "Até desligar") do alarme para o toque.
- `src/embed/clock/element.ts` e `strings.ts`: campo "Vezes" com "Até desligar" e a explicação dos 35 s.
- Testes: `src/test/alarm-loud-35s.test.ts` (novo) e `src/test/alarm-repeat.test.ts`.
