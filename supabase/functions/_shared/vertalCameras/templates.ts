// Vertal Câmeras · modelos de uso (Restaurante, Padaria, …) e o checklist de LGPD de cada um. Módulo puro.

export type TemplateId = "restaurante" | "padaria" | "lanchonete" | "supermercado" | "residencia" | "cidade";
export const TEMPLATE_IDS: TemplateId[] = ["restaurante", "padaria", "lanchonete", "supermercado", "residencia", "cidade"];

export type ConsentItemId =
  | "visible_notice" // aviso visível de câmera no local
  | "purpose" // finalidade definida (segurança, operação)
  | "no_private_areas" // nada de banheiro, vestiário, quarto de funcionário
  | "staff_informed" // funcionários informados por escrito
  | "household_informed" // quem mora/visita a casa sabe
  | "public_authority" // Cidade: órgão público, base legal própria
  | "retention_ok"; // concorda com o prazo de guarda

export interface ConsentItem {
  id: ConsentItemId;
  pt: string;
  en: string;
}

export const CONSENT_ITEMS: Record<ConsentItemId, ConsentItem> = {
  visible_notice: {
    id: "visible_notice",
    pt: "Há um aviso visível de câmera no local (ex.: \"Ambiente monitorado por câmeras\").",
    en: "There is a visible camera notice on site (e.g. \"This area is monitored by cameras\").",
  },
  purpose: {
    id: "purpose",
    pt: "Uso as câmeras só para segurança e operação do local, não para vigiar a vida de ninguém.",
    en: "I use the cameras only for safety and running the place, not to spy on anyone's life.",
  },
  no_private_areas: {
    id: "no_private_areas",
    pt: "Nenhuma câmera aponta para banheiro, vestiário, quarto ou área íntima.",
    en: "No camera points at a bathroom, changing room, bedroom or other private area.",
  },
  staff_informed: {
    id: "staff_informed",
    pt: "Os funcionários foram informados por escrito sobre as câmeras e para que servem.",
    en: "Staff were told in writing about the cameras and what they are for.",
  },
  household_informed: {
    id: "household_informed",
    pt: "Quem mora ou trabalha na casa (inclusive diaristas e babás) sabe das câmeras.",
    en: "Everyone who lives or works in the home (including cleaners and nannies) knows about the cameras.",
  },
  public_authority: {
    id: "public_authority",
    pt: "Uso municipal: sou do órgão público responsável e a prefeitura tem base legal própria (lei/decreto e o encarregado de dados dela) para videomonitoramento.",
    en: "Municipal use: I act for the responsible public body and the city has its own legal basis (law/decree and its data protection officer) for video monitoring.",
  },
  retention_ok: {
    id: "retention_ok",
    pt: "Concordo em guardar gravações só pelo prazo escolhido e apagar depois.",
    en: "I agree to keep recordings only for the chosen period and delete them afterwards.",
  },
};

export interface CameraTemplate {
  id: TemplateId;
  pt: { name: string; blurb: string };
  en: { name: string; blurb: string };
  /** O que o modelo liga por padrão (o dono muda). Áudio nunca vem ligado. */
  defaults: { map: boolean; record: "none" | "video"; retentionDays: number };
  consent: ConsentItemId[];
  /** Abre outra ferramenta com esta câmera (Restaurante → Vigia de Mesas). */
  opens?: "vigia-mesas";
  /** Aviso jurídico extra mostrado no modelo. */
  legalNote?: { pt: string; en: string };
  /** Sugestões de regra (texto que o dono confirma). */
  ruleIdeas: { pt: string; en: string }[];
}

const COMMERCE: ConsentItemId[] = ["visible_notice", "purpose", "no_private_areas", "staff_informed", "retention_ok"];

export const CAMERA_TEMPLATES: Record<TemplateId, CameraTemplate> = {
  restaurante: {
    id: "restaurante",
    pt: { name: "Restaurante", blurb: "Salão e entrada. Abre o Vigia de Mesas com esta câmera." },
    en: { name: "Restaurant", blurb: "Dining room and entrance. Opens Table Watch with this camera." },
    defaults: { map: true, record: "none", retentionDays: 7 },
    consent: COMMERCE,
    opens: "vigia-mesas",
    ruleIdeas: [
      { pt: "Avisar quando houver gente na entrada depois das 23h", en: "Alert when someone is at the entrance after 11pm" },
    ],
  },
  padaria: {
    id: "padaria",
    pt: { name: "Padaria", blurb: "Balcão, caixa e fila da manhã." },
    en: { name: "Bakery", blurb: "Counter, till and the morning queue." },
    defaults: { map: true, record: "video", retentionDays: 7 },
    consent: COMMERCE,
    ruleIdeas: [
      { pt: "Avisar quando alguém entrar entre 22h e 5h", en: "Alert when someone enters between 10pm and 5am" },
      { pt: "Mandar por e-mail um resumo do movimento a cada hora", en: "Email a summary of activity every hour" },
    ],
  },
  lanchonete: {
    id: "lanchonete",
    pt: { name: "Lanchonete", blurb: "Balcão e mesas, picos de movimento." },
    en: { name: "Snack bar", blurb: "Counter and tables, busy peaks." },
    defaults: { map: true, record: "none", retentionDays: 7 },
    consent: COMMERCE,
    ruleIdeas: [{ pt: "Avisar quando houver mais de 5 pessoas no balcão", en: "Alert when more than 5 people are at the counter" }],
  },
  supermercado: {
    id: "supermercado",
    pt: { name: "Supermercado", blurb: "Corredores, caixas e estoque." },
    en: { name: "Supermarket", blurb: "Aisles, tills and stock room." },
    defaults: { map: true, record: "video", retentionDays: 15 },
    consent: COMMERCE,
    ruleIdeas: [{ pt: "Avisar quando alguém entrar no estoque depois das 22h", en: "Alert when someone enters the stock room after 10pm" }],
  },
  residencia: {
    id: "residencia",
    pt: { name: "Residência", blurb: "Portão, garagem e áreas comuns da casa." },
    en: { name: "Home", blurb: "Gate, garage and shared areas of the home." },
    defaults: { map: true, record: "none", retentionDays: 7 },
    consent: ["visible_notice", "purpose", "no_private_areas", "household_informed", "retention_ok"],
    ruleIdeas: [{ pt: "Avisar quando alguém entrar depois das 22h", en: "Alert when someone enters after 10pm" }],
  },
  cidade: {
    id: "cidade",
    pt: { name: "Cidade / Prefeitura", blurb: "Praças, entradas da cidade e prédios públicos." },
    en: { name: "City / Town hall", blurb: "Squares, town entrances and public buildings." },
    defaults: { map: true, record: "video", retentionDays: 30 },
    consent: ["visible_notice", "purpose", "no_private_areas", "public_authority", "retention_ok"],
    legalNote: {
      pt: "Para uso municipal, sob autoridade pública. Quem instala é o órgão da prefeitura, com a base legal da própria cidade (lei ou decreto de videomonitoramento) e o encarregado de dados dela. A Vertal fornece a ferramenta; não substitui essa base legal. Sem reconhecimento facial e sem identificar pessoas.",
      en: "For municipal use under public authority. The installer is the city body, under the city's own legal basis (video monitoring law or decree) and its data protection officer. Vertal provides the tool; it does not replace that legal basis. No facial recognition and no identification of people.",
    },
    ruleIdeas: [{ pt: "Contar pessoas na praça por hora e mandar o resumo por e-mail", en: "Count people in the square per hour and email the summary" }],
  },
};

export const isTemplateId = (v: unknown): v is TemplateId => typeof v === "string" && (TEMPLATE_IDS as string[]).includes(v);
