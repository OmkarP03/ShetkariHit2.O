# Daily cotton forecasting

This Node.js package provides market-and-variety forecasts for 1, 7 and 30 calendar days. It ships with a portable JSON model and a verified observations archive. The seven-day strategy uses the last observed price.

## Add verified market data

Run `npm run fetch:recent` to refresh the app's separate 30-day Maharashtra cotton snapshot. The job requests each calendar date from [India API's keyless AGMARKNET feed](https://api.dharun.dev/docs/mandi) and keeps the previous snapshot if a request fails. The browser also checks the latest available day when loading the market catalog, using the bundled snapshot when the feed is unavailable. Recent reports are used as dated inference inputs and do not change the training CSV or model. Reports with conflicting prices for the same market, variety and day need a grade-level review. Price-only reports use the latest price when the one-day model's arrivals and rainfall features are unavailable.

The optional [data.gov.in market API](https://data.gov.in/apis/9ef84268-d588-465a-a308-a864a43d0070) requires an `AGMARKNET_API_KEY` environment variable in the operator's terminal. Run `npm run fetch:market` to stage up to 100 recent Maharashtra cotton reports under `data/pending`. No key is needed to use the bundled archive or run the model.

Use `npm run fetch:market -- --check` to test access with a one-row request and skip staging. If data.gov.in returns HTTP 403, copy your personal key from **My Account** and load it again in the same terminal. A 403 without a key-specific response can also indicate that the service is refusing access to your request. The importer prints a short diagnosis and keeps the key out of its output.

Compare district, market, variety, grade, units and date against the source before promoting a report. If multiple grades are available, resolve them using your approved aggregation policy. The daily dataset expects one observation per canonical market and variety on a given date. Only pass `--verified true` once a report is approved. Provide arrivals and rainfall when available; missing numeric inputs use zero in the current model.

```powershell
npm run ingest -- --date 2026-10-21 --district Akola --market "APMC Akola" --variety Desi --min-price 7800 --max-price 8300 --modal-price 8100 --arrivals-tonnes 125 --source verified_market_report --verified true
```

Omitting `--verified true` stages the submission for review. Verified ingestion rejects duplicate, invalid and inconsistent reports. Keep the underlying market report for provenance.

## Retrain and publish

```powershell
npm test
npm run daily
npm run audit
npm run publish:frontend
npm run verify -- --frontend
```

`daily` retrains the candidate on the verified CSV and checks the artifact and its thresholds. Review the audit metrics and the data cutoff before using `publish:frontend` to copy the model, metrics and input CSV into the frontend. Rebuild the frontend after publishing. Keep the previously deployed bundle for rollback.

`prepare` rebuilds the archive from `../cleaning/cotton_cleaned_stage1.csv`. Use it only for an intentional historical rebuild because it replaces the verified archive.

## Query an estimate

```powershell
npm run predict -- --district Buldhana --market "Acf Agro Marketing, Malkapur, Dist Buldhana" --variety Other --as-of 2026-10-02
```

A series needs at least two verified observations at the requested date. If the latest price is up to 30 days old, the model can use it with a wider range and a freshness label. The runtime rejects older inputs. Omitting the CLI's `--as-of` uses the selected series’ last observation for a historical reconstruction. The browser's current mode uses today's date in Maharashtra.

The bundled validation evaluates strategy candidates using the most recent 365 days. The separate `audit` command fits on earlier data and evaluates the final 120 days against the last-price baseline. Each target uses the first reported price within the horizon's allowed trading-day tolerance.
