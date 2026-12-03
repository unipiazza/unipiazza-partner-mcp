# Unipiazza MCP

Collega i dati del programma fedeltà [Unipiazza](https://www.unipiazza.it) a Claude, ChatGPT e agli altri assistenti AI compatibili con il [Model Context Protocol](https://modelcontextprotocol.io). Il server è in sola lettura e serve ai partner Unipiazza (i locali), non ai loro clienti finali.

**Indirizzo del server:** `https://mcp.unipiazza.it/mcp`

Gli strumenti e i prompt disponibili, sempre aggiornati, sono elencati su **[mcp.unipiazza.it](https://mcp.unipiazza.it)**.

## Come collegarsi

L'accesso avviene via OAuth con lo stesso account del pannello partner: al primo utilizzo si apre la pagina di login di Unipiazza, si autorizza il collegamento e l'assistente vede solo i locali di quell'account.

- **Claude** (web, desktop, mobile): Impostazioni → Connettori → Aggiungi connettore personalizzato → `https://mcp.unipiazza.it/mcp`.
- **ChatGPT** (web; piani Pro, Business, Enterprise, Edu): Plugins → **+** → *Add custom MCP server*, incolla l'indirizzo, scegli OAuth, poi *Create as a plugin* e installalo; in chat lo richiami con `@`. In Business ed Enterprise lo crea o lo pubblica un amministratore del workspace.
- **Codex** (app ChatGPT desktop e CLI, anche con piano Plus): nell'app Plugin → MCP → Aggiungi, tipo *HTTP*, URL sopra, lascia vuoto il token; da terminale:
  ```bash
  codex mcp add unipiazza --url https://mcp.unipiazza.it/mcp
  codex mcp login unipiazza
  ```
- **Claude Code**:
  ```bash
  claude mcp add --transport http unipiazza https://mcp.unipiazza.it/mcp
  ```
  poi `/mcp` per completare l'accesso.
- **Altri client** (Cursor, VS Code, opencode…): aggiungi un server MCP remoto con l'indirizzo sopra.

## Cosa può fare

Legge clienti, visite e statistiche, campagne e automazioni, premi, Booster, abbonamenti, wallet e gift card, e consulta la guida d'uso di Unipiazza. Offre anche i prompt suggeriti dell'assistente (per esempio "Com'è andata questa settimana?") ai client che supportano i prompt MCP. L'elenco completo è su [mcp.unipiazza.it](https://mcp.unipiazza.it).

## Dati

- Sola lettura: il server non modifica nulla.
- Ogni richiesta è eseguita dal backend Unipiazza con i permessi dell'account collegato.
- I risultati vanno all'assistente AI scelto dal partner, che li tratta secondo il contratto tra il partner e quel fornitore. Unipiazza non conserva i risultati: registra solo quale strumento è stato chiamato, quando e da quale account.
- Ogni collegamento è elencato nel pannello partner (Integrazione API → Collegamenti AI), da cui si revoca all'istante. Un collegamento non usato per 90 giorni scade da solo.

## Come funziona

Il server è un ponte sottile verso il backend Unipiazza, che è l'unica fonte di strumenti, prompt e regole di accesso: gli stessi dell'assistente integrato nel pannello partner.

```text
client MCP ──OAuth──▶ mcp.unipiazza.it ──▶ api.unipiazza.it
                      (questo repo)         GET  /api/partner/mcp/tools        catalogo strumenti e prompt (pubblico)
                                            POST /api/partner/mcp/tools/:name  esecuzione con la chiave del partner
```

Un nuovo strumento del backend arriva quindi ai client senza modificare questo repo (il catalogo resta in cache 5 minuti). Il trasporto HTTP non usa sessioni: un riavvio non disconnette i client. Il login OAuth passa dalla pagina `/mcp-auth` del pannello partner e ogni token corrisponde a una chiave partner.

## Sviluppo

Richiede Node.js 22.9 o successivo.

```bash
npm install
npm test        # Vitest
npm run build   # compila src/ in build/
```

### Server HTTP in locale

```bash
cp .env.example .env    # API_BASE_URL punta al backend da usare
npm run build
npm run start:http      # http://localhost:3001, pagina pubblica su /
```

Le variabili sono descritte in [.env.example](.env.example); per conservare i login tra i riavvii serve Redis, vedi [docs/redis-oauth.md](docs/redis-oauth.md).

### Modalità stdio

Per i client che avviano un comando locale:

```bash
npm run setup   # login nel browser, salva PARTNER_API_KEY in .env
npm start
```

### Deploy

Ogni push su `master` esegue test e build su GitHub Actions e pubblica la release sul server ([.github/workflows/deploy.yml](.github/workflows/deploy.yml)). Host e chiavi sono secret del repository.

## Sicurezza

Le vulnerabilità vanno segnalate in privato, vedi [SECURITY.md](SECURITY.md).

## Licenza

Apache-2.0, vedi [LICENSE](LICENSE).
