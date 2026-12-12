# ShetkariHit Cotton

ShetkariHit helps farmers in Maharashtra compare cotton prices, explore price estimates, check weather and find government scheme portals. The public tools open in Marathi by default and can be switched to English.

## Run locally

Use Node.js 20 or later. From the project root:

```powershell
cd frontend
npm ci
npm run dev
```

Open [ShetkariHit](http://localhost:5173). The dashboard, bundled cotton archive, historical forecast, weather and official scheme links work as public tools.

## Data and services

| Feature | Source | Setup |
|---|---|---|
| Cotton market directory | Bundled archive of verified observations | Included. Every quote shows its observation date. |
| Cotton forecast | Browser-based 1-, 7- and 30-day statistical model | Included. A current estimate needs a market-and-variety observation within 30 days. |
| Weather | [Open-Meteo](https://open-meteo.com/en/docs) | Free for non-commercial use without a key. Choose a city or explicitly request the browser's location. |
| Scheme portals | [PM-KISAN](https://pmkisan.gov.in/) and [MahaDBT Farmer](https://mahadbt.maharashtra.gov.in/Farmer) | Included. These portals publish current eligibility and application information. |
| Updated mandi data | [AGMARKNET on data.gov.in](https://data.gov.in/apis/9ef84268-d588-465a-a308-a864a43d0070) | A data.gov.in key is required for the optional operator fetch command. Reports are staged for review. |
| Accounts, farms, plots, saved advisories and scheme matches | Existing Supabase project | Requires a reachable Supabase project and the migrations below. |

The Ask screen routes English or Marathi questions to the appropriate data source and reads saved advisory records for the selected field. Voice transcription depends on browser support. Scheduled ingestion, a crop diagnosis engine, automatic advisory generation, and a soybean forecast are outside the current release.

### Farm Advisor

Open **Market Prices → Farm advisor** or follow the link from **Ask**. The cotton advisor uses the app's existing reported prices, observation dates, and 1-, 7-, and 30-day forecasts. Chats are saved in the current browser. The cotton mode requires no Gemini key.

Choose the spoken language in **Farm Advisor**, then use **Use microphone** or **Transcribe an audio file**. Marathi uses [AI4Bharat IndicConformer, exported for ONNX](https://huggingface.co/parismitaglobalsolutions/indicconformer-sherpa-onnx) and English uses Whisper Tiny. The browser downloads the selected model on first use and processes the audio locally. Review the editable transcript before sending.

For general farming questions, apply migration 005 in Supabase, set `GEMINI_API_KEY` as an Edge Function secret, and deploy `supabase/functions/farm-advisor`. When using the linked Supabase CLI, deploy with `supabase functions deploy farm-advisor --no-verify-jwt`. The function validates the signed-in session with Supabase Auth before generating an answer. It applies a rolling limit of ten successful Gemini answers per hour and sends only the question, optional district, and up to six recent general-chat messages to Gemini. Deploying the function does not change existing account or marketplace tables.

Open **Compare mandis** from the market tools navigation to compare two markets quoting the same cotton variety. The page shows the date of each quote, an estimate based on your transport and commission costs, and dated market history with an Excel-compatible CSV download. The comparison works without an account.

Open **Market charts** to select a district, APMC, cotton variety and date range. The page requests dated AGMARKNET prices through India API for the overlapping recent 30-day window and fills available gaps from saved AGMARKNET reports. The line and bar charts show modal prices in rupees per quintal. The pie chart shows the share of reports in each price band. Open the record table to see each observation and its source.

Open **Cotton lots and offers** from the market tools navigation to publish a lot or offer a price for an entire open lot. Sellers can accept one offer or decline it. Buyers can withdraw pending offers. Sign-in and Supabase migration 003 are required. Accepting an offer records the parties' decision in the app. Settlement is arranged separately.

From **Cotton lots and offers**, open **Buyer demand and orders**. Buyers can post a minimum and maximum lot size and a price ceiling, with optional district, variety and grade filters. Matching compares open, whole cotton lots against those criteria and excludes a user's own listings. Sellers can check matching buyer demand for their open lots. Buyers can open a matched listing and use the existing offer form. Accepted offers are visible to both parties under **Orders**, with the quantity, accepted price and offer reference. Buyer requests and matching require migration 004. Orders use the accepted offers already recorded by migration 003.

### Connect the existing Supabase project

1. Copy `frontend/.env.example` to `frontend/.env.local`. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` with the project URL and public key. Keep the service role key out of the frontend.
2. Apply any pending migrations in `supabase/migrations` in numeric order. Migration 002 adds the atomic plot-and-crop operation. Migration 003 adds cotton lots and offers with seller and buyer permissions. Migration 004 adds buyer requests and two-way cotton lot matching. The earlier migrations assume the existing ShetkariHit tables and profile trigger.
3. Configure the Auth site URL and allowed redirects for `/today` and `/reset-password` on the deployed origin and any authorized development origin. Google requires an enabled OAuth provider. Mobile password recovery requires a configured SMS provider and a verified phone identity in Supabase Auth.
4. Seed active crop categories for plot creation. The scheme directory and advisory screens use records from this database when available.

### Phone OTP sign-in

In Supabase, open **Authentication → Sign In / Providers → Phone**, enable the provider and phone confirmation, then configure a supported SMS provider. Sign in with email or Google once, open **My Account → Phone sign-in**, and verify your Indian mobile number. On future visits, choose **Phone OTP** on the login page. The phone flow uses the existing account and its farm data.

For a test project, [Supabase test phone numbers](https://supabase.com/docs/guides/auth/testing-auth-flows#test-phone-sign-in-with-test-numbers) can use a fixed code without sending an SMS. Supabase requires a configured provider even for this test option. Use dedicated test accounts. Real delivery needs a provider account and is subject to its pricing. Keep all provider credentials in Supabase.

## Cotton model verification

The shipped archive contains **25,261 observations through 2 October 2026**. The forecast page compares a current estimate based on market reports with a historical reconstruction based on the last observation in the verified dataset for that market and variety. Each estimate shows its own data date and target date. For refresh and publishing commands, see [daily forecasting](models/cotton/daily_forecasting/README.md).

The India API feed can lag behind the [official AGMARKNET report](https://agmarknet.gov.in/). The frontend also bundles observations checked against that report in `frontend/src/services/agmarknetReportCorrections.json`. The APMC Akhadabalapur entries for 9 and 10 December 2026 come from the official report screenshot supplied for this fix. These entries stay separate from the refreshable feed and model training files.

| Horizon | Bundled validation MAPE | Independent final 120-day audit MAPE | Audit last-price baseline |
|---|---:|---:|---:|
| 1 day | 1.23% | 1.98% | 1.98% |
| 7 days | 2.09% | 3.08% | 3.08% |
| 30 days | 4.64% | 3.34% | 4.12% |

The bundled validation window was used to choose the model strategies. The separate audit trains before the holdout and tests on the last 120 days of the archive. The 30-day holdout has 29 matched outcomes. Observed coverage for the nominal 80% ranges was 76%, 75%, and 97% across the three horizons. Price ranges express uncertainty and actual outcomes may fall outside them.

The legacy monthly XGBoost workbook reports 5.57% MAPE and negative R². It uses historical price aggregates that include the target rows during training and same-month covariates that may arrive after a real forecast date. That experiment is archived under `models/cotton/Model_Training`. The app runs the daily JSON model.

## Verify and build

```powershell
cd frontend
npm test
npm run build
cd ../models/cotton/daily_forecasting
npm test
npm run verify -- --frontend
npm run audit
```

The build output is `frontend/dist`. Configure production hosting to serve `index.html` for client-side routes. The PWA keeps the shell and the bundled public archive available after a successful initial load. Weather and private account data use the network.

### Deploy ShetkariHit2.O

On Vercel, import the repository, choose `frontend` as the root directory, and use the Vite preset. Add `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from `frontend/.env.example` to the project environment. The Vercel configuration handles direct links to app routes. After deploying, allow the production domain's `/today` and `/reset-password` URLs in the existing Supabase Auth URL settings.

The GitHub Pages workflow builds the web app and its verified forecast assets, then publishes them at [ShetkariHit2.O](https://omkarp03.github.io/ShetkariHit2.O/). In GitHub **Settings → Pages**, choose **GitHub Actions** as the source. Push to `main` or run **Deploy ShetkariHit to GitHub Pages** from the Actions tab.

In the existing Supabase project's **Authentication → URL Configuration**, allow `https://omkarp03.github.io/ShetkariHit2.O/today` and `https://omkarp03.github.io/ShetkariHit2.O/reset-password`. Keep the existing allowed URLs for any other active deployments. Set the Site URL to the Pages address if this is the primary production site. The workflow uses the public Supabase configuration in `frontend/.env.example`. Keep the Gemini secret in the existing Supabase Edge Function environment.

The web app reads recent prices when available. Follow the [documented review and publish steps](models/cotton/daily_forecasting/README.md#retrain-and-publish) to update the bundled model.
