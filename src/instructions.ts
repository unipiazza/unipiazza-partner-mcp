// Server instructions: sent to every client when it connects (ChatGPT, Codex
// and Claude Code read them). Guidance the tool descriptions cannot give: call
// order, how to read the numbers, where to go for changes. Keep the essentials
// in the first 512 characters (OpenAI guidance) and the whole text under 4096
// (Claude Code cuts beyond that). Tool names come from the backend catalog:
// REFERENCED_TOOLS is checked against it, see warnOnMissingTools().
export const SERVER_INSTRUCTIONS = `Dati del programma fedeltà Unipiazza dei locali dell'account collegato, in sola lettura. Chiama list_shops all'inizio e passa sempre shop_ids: più locali insieme solo se hanno la stessa catena gettoni. Per numeri, clienti e configurazioni usa sempre i tool, non stimare. Per funzioni e procedure di Unipiazza consulta prima la guida (find_kb_candidates, poi get_kb_article o get_kb_section_overview) e non inventare passaggi che non trovi.

Lettura dei dati:
- Accompagna ogni numero con il suo perimetro: periodo, locali, clienti considerati.
- L'incasso riportato per campagne, Autopromo e Booster è associato all'iniziativa: non prova che l'abbia causato e non è un guadagno netto.
- Prima di parlare di andamento per giorno della settimana, controlla gli orari di apertura con get_shop_details.
- Per confrontare periodi usa get_stats_partial con comparison_period, non due stime a occhio.
- Se un tool dà errore, correggi l'input: non ripetere la stessa chiamata più di una volta.
- I dati dei clienti finali sono personali: mostrali solo quando servono alla richiesta.

Questo collegamento non modifica nulla: per creare campagne, Booster, abbonamenti o cambiare il locale indica il Gestionale Partner (partner.unipiazza.it), dove c'è anche l'assistente Olivia che può preparare le proposte.

Assistenza: chat del Gestionale (pulsante in basso a destra) o WhatsApp https://api.whatsapp.com/send/?phone=393888665987. Per ripensare il programma fedeltà: consulenza gratuita di 30 minuti https://cal.com/roberta-pignatelli-a74mds/30min`;

export const REFERENCED_TOOLS = [
  "list_shops",
  "find_kb_candidates",
  "get_kb_article",
  "get_kb_section_overview",
  "get_shop_details",
  "get_stats_partial",
];

// Instructions that name a tool the backend no longer offers mislead the
// model: log it so the text gets updated together with the backend
export function warnOnMissingTools(toolNames: string[]) {
  const missing = REFERENCED_TOOLS.filter((name) => !toolNames.includes(name));
  if (missing.length) {
    console.error(
      JSON.stringify({
        level: "warn",
        message: "server_instructions_reference_missing_tools",
        missing,
      }),
    );
  }
  return missing;
}
