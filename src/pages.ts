import { getCatalog } from "./backend.js";

const SUPPORT_EMAIL = process.env.SUPPORT_EMAIL || "dev@unipiazza.it";

export const ROBOTS_TXT = "User-agent: *\nAllow: /$\nDisallow: /\n";

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// Public page of the server: how to connect and the live tool and prompt
// catalog of the backend, so the list never drifts from what clients get
export async function renderHomePage(publicBaseUrl: string) {
  const { tools, prompts } = await getCatalog();
  const mcpUrl = escapeHtml(new URL("/mcp", publicBaseUrl).href);

  const toolRows = tools
    .map(
      (tool) => `<li><h3>${escapeHtml(tool.title)} <code>${escapeHtml(tool.name)}</code></h3><p>${escapeHtml(tool.description)}</p></li>`,
    )
    .join("\n");
  const promptRows = prompts
    .map((prompt) => `<li>${escapeHtml(prompt.title)}</li>`)
    .join("\n");

  return `<!doctype html>
<html lang="it">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Unipiazza MCP</title>
<meta name="description" content="Collega i dati del tuo programma fedeltà Unipiazza a Claude, ChatGPT e agli altri assistenti AI compatibili con MCP.">
<style>
:root { --bg: #fff; --fg: #1d1d1f; --muted: #5f6368; --line: #e3e3e3; --code: #f4f4f5; }
@media (prefers-color-scheme: dark) { :root { --bg: #151515; --fg: #ededed; --muted: #a0a0a0; --line: #2c2c2c; --code: #232323; } }
body { margin: 0; background: var(--bg); color: var(--fg); font: 16px/1.55 system-ui, -apple-system, sans-serif; }
main { max-width: 760px; margin: 0 auto; padding: 32px 16px 64px; }
h1 { font-size: 1.8rem; margin: 0 0 4px; }
h2 { margin-top: 40px; border-top: 1px solid var(--line); padding-top: 24px; }
h3 { font-size: 1rem; margin: 0; }
p, li { color: var(--fg); }
.muted, li p { color: var(--muted); }
code, pre { background: var(--code); border-radius: 6px; font-size: .9em; }
code { padding: 1px 5px; }
pre { padding: 12px; overflow-x: auto; }
ul.tools { list-style: none; padding: 0; }
ul.tools li { padding: 12px 0; border-bottom: 1px solid var(--line); }
ul.tools li p { margin: 4px 0 0; font-size: .92rem; }
</style>
</head>
<body>
<main>
<h1>Unipiazza MCP</h1>
<p class="muted">Collega i dati del tuo programma fedeltà Unipiazza a Claude, ChatGPT e agli altri assistenti AI compatibili con il Model Context Protocol. Sola lettura.</p>

<h2>Come collegarsi</h2>
<p>Indirizzo del server:</p>
<pre>${mcpUrl}</pre>
<ul>
<li><strong>Claude</strong> (web, desktop, mobile): Impostazioni → Connettori → Aggiungi connettore personalizzato, incolla l'indirizzo e accedi con il tuo account Unipiazza.</li>
<li><strong>ChatGPT</strong> (web; piani Pro, Business, Enterprise, Edu): Plugins → <strong>+</strong> → <em>Add custom MCP server</em>, incolla l'indirizzo, scegli OAuth, poi <em>Create as a plugin</em> e installalo; in chat lo richiami con <code>@</code>. In Business ed Enterprise lo crea o lo pubblica un amministratore del workspace.</li>
<li><strong>Codex</strong> (app ChatGPT desktop e CLI, anche con piano Plus): Plugin → MCP → Aggiungi, tipo HTTP, indirizzo sopra e token vuoto; da terminale <code>codex mcp add unipiazza --url ${mcpUrl}</code> e poi <code>codex mcp login unipiazza</code>.</li>
<li><strong>Claude Code</strong>: <code>claude mcp add --transport http unipiazza ${mcpUrl}</code>, poi <code>/mcp</code> per accedere.</li>
<li><strong>Altri client MCP</strong> (Cursor, VS Code, opencode…): aggiungi un server MCP remoto con l'indirizzo sopra; l'accesso avviene via OAuth.</li>
</ul>
<p>Al primo utilizzo si apre la pagina di accesso di Unipiazza: entra con lo stesso account che usi sul pannello partner e autorizza il collegamento. L'assistente vedrà solo i locali a cui il tuo account ha accesso.</p>

<h2>Strumenti disponibili (${tools.length})</h2>
<p class="muted">Elenco generato dal backend Unipiazza: è sempre quello che ricevono i client.</p>
<ul class="tools">
${toolRows}
</ul>

<h2>Prompt suggeriti</h2>
<p class="muted">Nei client che supportano i prompt MCP (per esempio Claude e Claude Code) puoi avviarli dal menu del connettore.</p>
<ul>
${promptRows}
</ul>

<h2>Dati</h2>
<ul>
<li>Il server è in sola lettura: non modifica dati del tuo locale.</li>
<li>Ogni richiesta viene eseguita dal backend Unipiazza con i permessi del tuo account, sui soli locali a cui hai accesso.</li>
<li>I risultati vengono inviati all'assistente AI che hai collegato e sono trattati da quel fornitore secondo il tuo contratto con lui. Unipiazza non conserva i risultati: registra solo quale strumento è stato chiamato, quando e da quale account.</li>
<li>Trovi ogni collegamento nel pannello partner, in Integrazione API → Collegamenti AI, e puoi revocarlo all'istante. Un collegamento non usato per 90 giorni scade da solo.</li>
</ul>

<h2>Supporto</h2>
<p>Scrivi a <a href="mailto:${escapeHtml(SUPPORT_EMAIL)}">${escapeHtml(SUPPORT_EMAIL)}</a>. Codice sorgente: <a href="https://github.com/unipiazza/unipiazza-partner-mcp">github.com/unipiazza/unipiazza-partner-mcp</a>.</p>
</main>
</body>
</html>`;
}
