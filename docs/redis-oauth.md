# Redis per i login OAuth

Con `OAUTH_STORE=memory` (default) i login dei client si perdono a ogni riavvio del server e gli utenti devono rifare l'accesso. In produzione usa Redis:

```dotenv
OAUTH_STORE=redis
REDIS_URL=redis://127.0.0.1:6379/0
OAUTH_REDIS_PREFIX=mcp_oauth
# Redis su TLS con CA privata
# REDIS_TLS_CA_FILE=/path/to/redis-ca.pem
# REDIS_TLS_INSECURE=true   # solo se accettabile: salta la verifica del certificato
```

Chiavi salvate, con la loro durata:

| Chiave | Durata |
| --- | --- |
| `mcp_oauth:client:*` (client registrati) | 365 giorni |
| `mcp_oauth:pending:*` (login in corso) | 10 minuti |
| `mcp_oauth:auth_code:*` | 2 minuti |
| `mcp_oauth:access_token:*` | 1 ora |
| `mcp_oauth:refresh_token:*` | 90 giorni, rinnovati a ogni refresh |

Requisiti minimi:

- persistenza attiva (`appendonly yes`), altrimenti un riavvio di Redis disconnette tutti;
- Redis non esposto pubblicamente;
- prefisso dedicato (o un DB index dedicato) se l'istanza è condivisa con la cache.

Ogni token contiene la chiave partner a cui corrisponde: trattali come credenziali e non loggarli.
