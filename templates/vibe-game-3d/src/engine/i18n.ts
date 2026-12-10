// Vertal Game Kit 3D · interface language (engine file, do not edit). v3.2: pt-BR / English / Spanish.
// config.lang picks it (the language the story is written in); without it, English. The story text itself is the game's.
export type Lang = "en" | "pt" | "es";
let LANG: Lang = "en";
export function setLang(l: string | undefined) { const b = (l ?? "").toLowerCase().split(/[-_]/)[0]; LANG = b === "pt" || b === "es" ? b : "en"; document.documentElement.lang = LANG === "pt" ? "pt-BR" : LANG; }
export function lang(): Lang { return LANG; }

const PT: Record<string, string> = {
  "Quiet": "Silêncio", "Noise": "Barulho", "Freeze…": "Fique parado…", "Move": "Andar", "Camera": "Câmera", "Interact": "Interagir", "Sneak": "Agachar",
  "Run": "Correr", "View": "Visão", "Switch": "Trocar", "Pause": "Pausa", "Drag": "Arrastar", "Tap": "Toque", "Your choice": "Sua escolha",
  "Chapter": "Capítulo", "Press {k} to begin": "Aperte {k} para começar", "Let's talk?": "Vamos conversar?",
  "There are no wrong answers. Talk about it with someone at home, then continue.": "Não existe resposta errada. Converse sobre isso com alguém de casa e depois continue.",
  "Continue": "Continuar", "The end": "Fim", "Credits": "Créditos", "Back to title": "Voltar ao início", "Engine": "Motor", "Licenses": "Licenças",
  "Music and sound are generated live in your browser. Fonts: Fraunces and Nunito (SIL Open Font License).": "Música e sons são gerados ao vivo no seu navegador. Fontes: Fraunces e Nunito (SIL Open Font License).",
  "Back": "Voltar", "Settings": "Configurações", "Master volume": "Volume geral", "Music": "Música", "Sound effects": "Efeitos sonoros",
  "Camera sensitivity": "Sensibilidade da câmera", "Field of view": "Campo de visão", "Text speed": "Velocidade do texto", "Text size": "Tamanho do texto",
  "Small": "Pequeno", "Normal": "Normal", "Large": "Grande", "Bold, high-contrast text": "Texto em negrito e alto contraste", "Invert camera Y": "Inverter câmera (Y)",
  "Graphics": "Gráficos", "Low (fast)": "Baixo (rápido)", "Medium": "Médio", "High": "Alto", "Cinematic": "Cinema", "Show FPS": "Mostrar FPS",
  "Begin the story": "Começar a história", "New game": "Novo jogo", "Chapters": "Capítulos", "Replay any chapter you have reached.": "Jogue de novo qualquer capítulo que você já alcançou.",
  "Graphics updated.": "Gráficos atualizados.", "Voices": "Vozes", "Original": "Original", "Paused": "Pausado", "Resume": "Continuar", "Restart chapter": "Recomeçar capítulo", "Save and quit to title": "Salvar e voltar ao início",
  "Played for {m} min · {n} choices that shaped your story.": "Jogou por {m} min · {n} escolhas que mudaram a sua história.",
  "Graphics adjusted for smoother play.": "Gráficos ajustados para o jogo ficar mais suave.", "First-person view": "Visão em primeira pessoa", "Third-person view": "Visão em terceira pessoa",
  "Talk to {name}": "Falar com {name}", "Look": "Olhar", "Found: {name}": "Achou: {name}", "{name} stirs in his sleep… stand still.": "{name} se mexe dormindo… fique parado.",
  "Too loud… stand still.": "Barulho demais… fique parado.", "Wait…": "Espere…", "Take it": "Pegar", "Pick up": "Pegar", "Put it down": "Colocar no chão",
  "No friend to switch to here.": "Nenhum amigo para trocar aqui.", "Now playing as {name}": "Agora você é {name}",
  "Press {k1} / {k2} / tap when the marker is in the green.": "Aperte {k1} / {k2} / toque quando o marcador estiver no verde.",
  "Patience… the glue starts again. Hands off!": "Paciência… a cola começa de novo. Mãos para trás!", "Don't press anything. Just wait.": "Não aperte nada. Só espere.",
  "Coins left": "Moedas restantes", "key {n}": "tecla {n}", "Press 1, 2, 3 (or tap a jar) to drop a coin. Share it so every jar gets its part.": "Aperte 1, 2, 3 (ou toque num pote) para pôr uma moeda. Divida para cada pote ter a sua parte.",
  "Well done": "Muito bem", "Done": "Pronto", "Careful hands make good work.": "Mãos cuidadosas fazem um bom trabalho.", "Next time, try to balance it a bit more.": "Na próxima, tente equilibrar um pouco mais.",
  "Achievements": "Conquistas", "Achievement unlocked": "Conquista desbloqueada", "Locked": "Bloqueada", "{a} of {b} unlocked": "{a} de {b} desbloqueadas",
  "Leaderboard": "Placar", "You": "Você", "No scores yet. You could be the first!": "Ainda não tem pontos. Você pode ser o primeiro!", "Loading…": "Carregando…",
  "Offline: the leaderboard comes back when you are online.": "Sem internet: o placar volta quando você estiver online.",
  "Help make this game better?": "Quer ajudar a melhorar este jogo?",
  "Share anonymous play stats (which chapters are played, how long they take). No names, no personal data. You can change this in Settings.": "Enviar estatísticas anônimas (quais capítulos são jogados e quanto tempo levam). Sem nomes, sem dados pessoais. Dá para mudar em Configurações.",
  "Yes, share stats": "Sim, enviar", "No, thanks": "Não, obrigado", "Share anonymous play stats": "Enviar estatísticas anônimas", "Cloud save": "Salvamento na nuvem",
  "Your player name": "Seu nome de jogador", "Language": "Idioma", "Time": "Tempo", "Choices": "Escolhas", "Score": "Pontos",
};
const ES: Record<string, string> = {
  "Quiet": "Silencio", "Noise": "Ruido", "Freeze…": "Quieto…", "Move": "Moverse", "Camera": "Cámara", "Interact": "Interactuar", "Sneak": "Agacharse",
  "Run": "Correr", "View": "Vista", "Switch": "Cambiar", "Pause": "Pausa", "Drag": "Arrastrar", "Tap": "Toca", "Your choice": "Tu elección",
  "Chapter": "Capítulo", "Press {k} to begin": "Pulsa {k} para empezar", "Let's talk?": "¿Hablamos?",
  "There are no wrong answers. Talk about it with someone at home, then continue.": "No hay respuestas incorrectas. Háblalo con alguien en casa y luego sigue.",
  "Continue": "Continuar", "The end": "Fin", "Credits": "Créditos", "Back to title": "Volver al inicio", "Engine": "Motor", "Licenses": "Licencias",
  "Music and sound are generated live in your browser. Fonts: Fraunces and Nunito (SIL Open Font License).": "La música y los sonidos se generan en vivo en tu navegador. Fuentes: Fraunces y Nunito (SIL Open Font License).",
  "Back": "Volver", "Settings": "Ajustes", "Master volume": "Volumen general", "Music": "Música", "Sound effects": "Efectos de sonido",
  "Camera sensitivity": "Sensibilidad de cámara", "Field of view": "Campo de visión", "Text speed": "Velocidad del texto", "Text size": "Tamaño del texto",
  "Small": "Pequeño", "Normal": "Normal", "Large": "Grande", "Bold, high-contrast text": "Texto en negrita y alto contraste", "Invert camera Y": "Invertir cámara (Y)",
  "Graphics": "Gráficos", "Low (fast)": "Bajo (rápido)", "Medium": "Medio", "High": "Alto", "Cinematic": "Cine", "Show FPS": "Mostrar FPS",
  "Begin the story": "Empezar la historia", "New game": "Nueva partida", "Chapters": "Capítulos", "Replay any chapter you have reached.": "Vuelve a jugar cualquier capítulo que ya alcanzaste.",
  "Graphics updated.": "Gráficos actualizados.", "Voices": "Voces", "Original": "Original", "Paused": "En pausa", "Resume": "Seguir", "Restart chapter": "Reiniciar capítulo", "Save and quit to title": "Guardar y volver al inicio",
  "Played for {m} min · {n} choices that shaped your story.": "Jugaste {m} min · {n} decisiones que cambiaron tu historia.",
  "Graphics adjusted for smoother play.": "Gráficos ajustados para jugar más fluido.", "First-person view": "Vista en primera persona", "Third-person view": "Vista en tercera persona",
  "Talk to {name}": "Hablar con {name}", "Look": "Mirar", "Found: {name}": "Encontraste: {name}", "{name} stirs in his sleep… stand still.": "{name} se mueve dormido… quédate quieto.",
  "Too loud… stand still.": "Demasiado ruido… quédate quieto.", "Wait…": "Espera…", "Take it": "Tomarlo", "Pick up": "Recoger", "Put it down": "Dejarlo",
  "No friend to switch to here.": "No hay ningún amigo para cambiar aquí.", "Now playing as {name}": "Ahora juegas como {name}",
  "Press {k1} / {k2} / tap when the marker is in the green.": "Pulsa {k1} / {k2} / toca cuando el marcador esté en lo verde.",
  "Patience… the glue starts again. Hands off!": "Paciencia… el pegamento empieza otra vez. ¡Manos quietas!", "Don't press anything. Just wait.": "No pulses nada. Solo espera.",
  "Coins left": "Monedas restantes", "key {n}": "tecla {n}", "Press 1, 2, 3 (or tap a jar) to drop a coin. Share it so every jar gets its part.": "Pulsa 1, 2, 3 (o toca un frasco) para echar una moneda. Repártelas para que cada frasco tenga su parte.",
  "Well done": "¡Bien hecho!", "Done": "Listo", "Careful hands make good work.": "Las manos cuidadosas hacen buen trabajo.", "Next time, try to balance it a bit more.": "La próxima vez, intenta repartir un poco mejor.",
  "Achievements": "Logros", "Achievement unlocked": "Logro desbloqueado", "Locked": "Bloqueado", "{a} of {b} unlocked": "{a} de {b} desbloqueados",
  "Leaderboard": "Clasificación", "You": "Tú", "No scores yet. You could be the first!": "Aún no hay puntuaciones. ¡Puedes ser el primero!", "Loading…": "Cargando…",
  "Offline: the leaderboard comes back when you are online.": "Sin conexión: la clasificación vuelve cuando estés en línea.",
  "Help make this game better?": "¿Nos ayudas a mejorar este juego?",
  "Share anonymous play stats (which chapters are played, how long they take). No names, no personal data. You can change this in Settings.": "Enviar estadísticas anónimas (qué capítulos se juegan y cuánto duran). Sin nombres ni datos personales. Puedes cambiarlo en Ajustes.",
  "Yes, share stats": "Sí, enviar", "No, thanks": "No, gracias", "Share anonymous play stats": "Enviar estadísticas anónimas", "Cloud save": "Guardado en la nube",
  "Your player name": "Tu nombre de jugador", "Language": "Idioma", "Time": "Tiempo", "Choices": "Decisiones", "Score": "Puntos",
};
const TABLE: Record<Lang, Record<string, string> | null> = { en: null, pt: PT, es: ES };

/** Translates an English interface string (the key) into the game's language; {x} placeholders are filled from vars. */
export function t(s: string, vars?: Record<string, string | number>): string {
  let out = TABLE[LANG]?.[s] ?? s;
  if (vars) for (const [k, v] of Object.entries(vars)) out = out.split(`{${k}}`).join(String(v));
  return out;
}
/** Every interface key (tests check that pt and es cover them all). */
export const I18N_KEYS = Object.keys(PT);
export const I18N_TABLES = { pt: PT, es: ES };
