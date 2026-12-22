/**
 * Interpretação do pedido (UNIVERSAL_INPUT). A lógica mora em supabase/functions/_shared/universalInput/interpret.ts,
 * a fonte única usada também pelo agente da Vertal AI no Vertal Chat e no Vibe Code (UNIVERSAL_INPUT_AGENT): a tela
 * do Input Universal e o agente entendem o mesmo pedido do mesmo jeito.
 */
export { detectLang, interpret, normalize } from '../../../supabase/functions/_shared/universalInput/interpret';
