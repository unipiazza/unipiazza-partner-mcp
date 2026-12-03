# Unipiazza MCP

Collega i dati del programma fedeltà [Unipiazza](https://www.unipiazza.it) a Claude, ChatGPT e agli altri assistenti AI compatibili con il [Model Context Protocol](https://modelcontextprotocol.io). Il server è in sola lettura e serve ai partner Unipiazza (i locali), non ai loro clienti finali.

**Indirizzo del server:** `https://mcp.unipiazza.it/mcp`

Gli strumenti e i prompt disponibili, sempre aggiornati, sono elencati su **[mcp.unipiazza.it](https://mcp.unipiazza.it)**.

## Come collegarsi

L'accesso avviene via OAuth con lo stesso account del pannello partner: al primo utilizzo si apre la pagina di login di Unipiazza, si autorizza il collegamento e l'assistente vede solo i locali di quell'account.

- **Claude** (web, desktop, mobile): Impostazioni → Connettori → Aggiungi connettore personalizzato → `https://mcp.unipiazza.it/mcp`.
- **ChatGPT**: nelle impostazioni delle app aggiungi un connettore personalizzato con lo stesso indirizzo e autenticazione OAuth (serve un piano che consente i connettori personalizzati e, a seconda del piano, la modalità sviluppatore).
- **Claude Code**:
  ```bash
  claude mcp add --transport http unipiazza https://mcp.unipiazza.it/mcp
  ```
  poi `/mcp` per completare l'accesso.
- **Altri client** (Cursor, VS Code, opencode…): aggiungi un server MCP remoto con l'indirizzo sopra.

## Cosa può fare

- Leggere clienti, visite, statistiche per periodo e per fascia oraria, compleanni, liste clienti.
- Leggere campagne marketing e WhatsApp, destinatari, automazioni (Autopromo) e le loro metriche.
- Leggere premi, Booster, abbonamenti, wallet e gift card.
- Consultare la guida d'uso di Unipiazza e il calendario marketing.
- Avviare i prompt suggeriti (per esempio "Com'è andata questa settimana?") nei client che supportano i prompt MCP.

Si parte da `list_shops`: gli altri strumenti accettano `shop_ids`, e più locali si interrogano insieme solo se condividono la stessa catena gettoni.

## Dati

- Sola lettura: il server non modifica nulla.
- Ogni richiesta è eseguita dal backend Unipiazza con i permessi dell'account collegato.
- I risultati vanno all'assistente AI scelto dal partner, che li tratta secondo il contratto tra il partner e quel fornitore. Unipiazza non conserva i risultati: registra solo quale strumento è stato chiamato, quando e da quale account.
- L'accesso si revoca scollegando il connettore dall'assistente.

## Come funziona

Il server è un ponte sottile verso il backend Unipiazza, che è l'unica fonte di strumenti, prompt e regole di accesso: gli stessi dell'assistente integrato nel pannello partner.

```text
client MCP ──OAuth──▶ mcp.unipiazza.it ──▶ api.unipiazza.it
                      (questo repo)         GET  /api/partner/mcp/tools        catalogo strumenti e prompt (pubblico)
                                            POST /api/partner/mcp/tools/:name  esecuzione con la chiave del partner
```

- `tools/list` e `prompts/list` leggono il catalogo del backend (in cache per 5 minuti): un nuovo strumento del backend arriva ai client senza modificare questo repo.
- `tools/call` inoltra gli argomenti al backend con la chiave del partner collegato e restituisce il risultato come JSON.
- Il trasporto HTTP è *stateless*: nessuna sessione MCP, ogni richiesta è indipendente e un riavvio non disconnette i client.
- Il server OAuth inoltra il login al flusso del pannello partner (`auth/init` → pagina `/mcp-auth` → `auth/poll`) e associa i propri token alla chiave partner ottenuta.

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

Variabili principali: `PUBLIC_BASE_URL` (URL pubblico usato da OAuth, in produzione HTTPS), `ALLOWED_HOSTS` (host accettati), `TRUST_PROXY` (dietro Nginx o Cloudflare), `OAUTH_STORE=redis` con `REDIS_URL` per non perdere i login al riavvio. Dettagli su Redis in [docs/redis-oauth.md](docs/redis-oauth.md).

### Modalità stdio (sviluppo)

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
