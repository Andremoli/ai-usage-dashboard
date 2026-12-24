# Dashboard consumi

Dashboard locale per Windows che mostra quanti token usi con Claude Code e quanto costerebbero a prezzi API. Si aggiorna ogni volta che la apri.

![Pagina Home con dati di esempio](immagini/home.png)

*Le immagini usano dati inventati.*

## Cosa mostra

- **Home:** totale del periodo, confronto con quello precedente, grafico giornaliero, progetti e modelli. Clicca una barra per vedere le ore di quel giorno.
- **Sessioni:** classifica delle chat con costo, tempo attivo, contesto medio e subagenti.
- **Orari:** mappa dei consumi per giorno della settimana e ora.
- **Efficienza:** uso della cache, contesto medio per richiesta e subagenti.
- **Budget:** consumo del mese, valore rispetto al canone e soglia giornaliera.

Il costo delle pause e la previsione di fine mese sono stime, quindi stanno in sezioni separate.

![Pagina Sessioni con dati di esempio](immagini/sessioni.png)

## Requisiti

- Windows
- [Node.js](https://nodejs.org) LTS
- Claude Code già usato sul PC

## Come si usa

1. Scarica il progetto con **Code → Download ZIP** ed estrai tutta la cartella.
2. Fai doppio clic su `Dashboard consumi.cmd`.

La prima volta serve internet per scaricare ccusage. Per aggiornare i dati riapri `Dashboard consumi.cmd`: ricaricare la pagina non basta.

## Privacy

I consumi restano sul tuo PC. Lo script si collega a internet solo per scaricare [ccusage](https://github.com/ryoppippi/ccusage) e i prezzi dei modelli da [LiteLLM](https://github.com/BerriAI/litellm), e disattiva la telemetria di ccusage.

`file/dati.js` contiene costi, nomi dei progetti e titoli delle chat. È escluso da Git: non condividerlo.

## Raggruppare i progetti

Per riunire più cartelle sotto un solo nome, copia `file/impostazioni.esempio.json` in `file/impostazioni.json` e modificalo. A sinistra c'è il nome da mostrare, a destra il testo da cercare nel nome della cartella.

## Limiti

- I costi sono stime a prezzi API, non la spesa di un abbonamento.
- Contano solo i log ancora presenti sul PC. Claude Code di norma elimina quelli più vecchi di 30 giorni.
- Le chat nel browser non sono incluse.
- Altri strumenti compaiono se ccusage li riconosce. Finora è stato provato solo Antigravity.

## Licenza

[MIT](LICENSE). I dati giornalieri e i costi arrivano da ccusage, un progetto indipendente. Questo progetto non è affiliato ad Anthropic.
