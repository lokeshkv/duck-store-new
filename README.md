# Duck Store

Manage rubber duck inventory and request itemized USD quotes. Express serves the React frontend and the REST API on one port. MySQL 8.4 with InnoDB stores inventory. The backend uses TypeScript and the `mysql2` promise API.

## Run locally

Use **Node.js 24**, npm and **Docker with Compose v2** for the database. If you already have MySQL, use the alternative below. Open a terminal in the folder containing `package.json`, `package-lock.json` and `compose.yaml`. On Windows, open that folder in Explorer, type `cmd` in the address bar and press Enter.

```sh
npm ci
npm run db:up
npm run demo
```

Open **http://127.0.0.1:3000**. Leave the terminal running. You can check [the inventory API](http://127.0.0.1:3000/api/ducks) in a browser.

1. `db:up` generates a random local password in the ignored `.env` file, runs MySQL in Docker and waits for it to accept connections. It binds only to 127.0.0.1 on port 3307. The named volume keeps stock across restarts. Keep the local `.env` file with the volume.
2. `demo` type-checks the app, builds React with Vite, initializes the database table and seeds eight stock lines if there are no records, including deleted ones. It then starts Express.
3. Press Ctrl+C to stop Express. `npm run db:stop` stops the database and keeps its volume. Restart it with `npm run db:up`. To change the host-side database port, edit `MYSQL_PORT` in `.env` and rerun `npm run db:up`.

### Existing MySQL server

Create an empty database for the app and a dedicated database user with SELECT, INSERT, UPDATE and CREATE privileges on that database. Automated tests also require DROP for their own temporary tables. Use a development database for tests. In the project root, create an untracked `.env` using your actual settings.

```dotenv
MYSQL_HOST=127.0.0.1
MYSQL_PORT=3306
MYSQL_DATABASE=duck_store
MYSQL_USER=ducks
MYSQL_PASSWORD=replace_with_your_own_password
```

Run `npm ci` and `npm run demo`. Skip `db:up` and `db:stop`. A `MYSQL_URL` connection string overrides these settings. Use a percent-encoded password when using a URL. Public database endpoints require a trusted TLS certificate matching their hostname. If the provider issues a private CA certificate, supply its PEM text as `MYSQL_CA_CERT`. Localhost and Railway private hosts use the trusted private connection by default.

![Warehouse with sample stock](docs/warehouse.png)

- To start with an empty warehouse, use `npm run build` then `npm start` against an empty database. The table and index are created at startup.
- For development, run `npm run dev`. This starts the API and Vite together. Run `npm run seed` separately if you want example inventory.
- Run `npm start` to reuse an existing build. Press Ctrl+C to stop. Rebuild after frontend changes.
- Set `PORT` to change the HTTP port. Use a new database for a fresh demo. Existing data is never reset at startup.

## Try a quote

Open a second terminal in the same project folder. The [example order](docs/quote.json) requests 101 yellow medium ducks by sea to India. The server looks up the price from inventory.

Run this from Windows Command Prompt or Bash with curl installed.

```sh
curl -H "Content-Type: application/json" --data-binary "@docs/quote.json" http://127.0.0.1:3000/api/quotes
```

The sample stock includes 1,250 yellow medium ducks at $10 each. The expected response is below.

```json
{
  "packageType": "Cardboard",
  "protectionTypes": ["Moisture-absorbing beads", "Bubble-wrap bags"],
  "currency": "USD",
  "unitPrice": 10,
  "quantity": 101,
  "breakdown": [
    { "label": "Merchandise", "amount": 1010 },
    { "label": "Volume discount (-20%)", "amount": -202 },
    { "label": "Cardboard (-1%)", "amount": -10.10 },
    { "label": "Destination (19%)", "amount": 191.90 },
    { "label": "Sea freight", "amount": 400 }
  ],
  "totalToPay": 1389.80
}
```

## API

Use JSON for POST and PATCH requests. The warehouse UI uses the same routes.

| Method | Path | Input and behavior |
| --- | --- | --- |
| GET | `/api/ducks` | List active stock by descending quantity, then ascending ID. |
| POST | `/api/ducks` | `{"color":"Green","size":"Small","price":"8.50","quantity":4}` adds a new line (201) or increments a matching line (200). |
| PATCH | `/api/ducks/:id` | `{"price":9.75,"quantity":20}` replaces either or both values. Color and size are immutable. |
| DELETE | `/api/ducks/:id` | Mark the line as deleted (204). The UI asks for confirmation. |
| POST | `/api/quotes` | Return a quote for one color, size, quantity, destination country and shipping mode. |

Colors are Red, Green, Yellow and Black. Sizes are XLarge, Large, Medium, Small and XSmall. Shipping modes are Air, Land and Sea. Use the exact spelling and case for these enums. Country names are case-insensitive. USA, Bolivia and India also accept their two- and three-letter codes. Other destinations use the default rate.

Stock IDs are stable integers. A price is a USD number or decimal string from 0.01 through 999999.99 with up to two fractional digits. Add and quote quantities are whole numbers between 1 and 1,000,000. Edits may set stock to zero. Extra fields, including a price on a quote, are rejected.

Errors contain `code` and `message`, plus field-level `issues` for validation failures. Status codes include 400 for invalid input, 404 for missing records, 409 for stock conflicts, 412 for stale versions, 413 for oversized bodies, 415 for unsupported content types and 503 for a busy database.

## Design decisions

### Inventory

- **Concurrent adds.** A unique InnoDB index covers color, size, price in cents and a generated column. That column is 1 for active records and NULL for deleted ones. This allows any number of historical rows and just one active match. One `INSERT ... ON DUPLICATE KEY UPDATE` increments quantity and version. Each POST represents a separate delivery, so submitting the same request twice adds both quantities. A client that loses a response should check stock before retrying. An increment beyond the limit fails with 409 and leaves the row untouched.
- **Deletion.** A deleted row remains in the database. A later add creates a fresh ID. Neither listing nor price lookup considers deleted rows.
- **Edits.** A price change that collides with another active row returns 409. Automatically merging a replacement quantity into a different row would make the intended stock ambiguous. The UI sends the row version in an `If-Match` header such as `"3"` when editing or deleting. A concurrent restock invalidates that version. API callers can omit this check for unconditional writes.
- **Transactions.** Each write and its follow-up read use the same pooled connection. The write lock stays in place until the response row has been read. This gives each successful request its own correct version, even during concurrent updates. An InnoDB deadlock victim can retry up to twice. An uncertain commit is never automatically replayed.
- **Stable IDs.** MySQL may reserve auto-increment IDs during a merge. Gaps are expected. A merge retains the existing row ID.

### Order pricing

- **Stock policy.** A quote is read-only. It never reserves or deducts units. Select the lowest price with sufficient stock for the whole order. If fulfilling the order would require splitting across prices, return 409. For example, if six units cost $8 each and ten cost $9 each, an order for seven uses $9. An order for eleven returns 409 because no single line covers it.
- **Packaging and shipping.** The size table selects the material. Shipping strategies choose protection and calculate freight. They have no database or HTTP dependencies.
- **Money.** Parse each unit price into integer cents. Calculate the bulk, package and country percentages independently against the merchandise subtotal. Round each signed adjustment to the nearest cent, with ties away from zero. Sum the rounded lines so the receipt always reconciles. Input bounds keep intermediate integer arithmetic within the safe range. USD numbers are serialized only at the API boundary.
- **Thresholds.** The volume discount begins at 101 units. At 1,001 units the air discount applies only to freight and appears on its own line.

## Verification

```sh
npm test
npm run build
```

The Node test suite exercises the full packaging matrix, percentage bases, threshold boundaries, half-cent rounding, stock selection, deletion, validation and stale writes. One integration test races 40 HTTP requests against two independent Express servers using independent connection pools against the same MySQL table. It checks that one row holds all 200 units and all 40 versions were returned exactly once. Tests create and drop randomly named test tables. They leave the warehouse table alone. To run only the pure pricing and packaging tests without MySQL, use `npm run test:pricing`.

For optional browser coverage, build first, then run the following.

```sh
npx playwright install chromium
npm run test:ui
```

Playwright starts an isolated app on an available loopback port with a fresh MySQL test table per test. It exercises the [shared form](docs/add-duck.png), merge behavior, filtering, edits and delete confirmation on desktop and mobile. Set `CHROMIUM_PATH` to use a local Chromium executable.

## Code map

- `src/warehouse/database.ts` defines the schema, connection pool and transaction boundaries.
- `src/warehouse/inventory.ts` owns persistence and stock selection.
- `src/store/` contains pure packaging and pricing functions.
- `src/app.ts` and `src/validation.ts` handle HTTP, validation and error mapping.
- `web/` contains the React UI and its typed API client.

## Optional hosted review

The app starts locally without a login on loopback. A public host requires a unique `DEMO_PASSWORD` in the deployment settings. The username is `reviewer`. The login covers the UI, assets and API. Only `/healthz` is open. Use HTTPS. All reviewers share the same stock. Keep credentials out of Git and remove the demo when the review ends.

### Railway with a private MySQL service

1. Push the repository to GitHub with its Git history intact. In one Railway project, [add MySQL](https://docs.railway.com/databases/mysql) and wait for it to be ready. Keep MySQL private.
2. Add the GitHub repository as a second service in that project. The root Dockerfile builds and runs the Node app. Set these **app service** variables before deployment. Use the actual database service name if it differs from `MySQL`.
   - `MYSQL_URL` = `${{MySQL.MYSQL_URL}}` (reference to the database service)
   - `DEMO_PASSWORD` = a unique random password for the reviewers
   - `HOST` = `0.0.0.0`
3. Deploy the app and select **Settings → Networking → Generate Domain** on the app service. Use the assigned HTTPS URL in a private window. Check [plan limits](https://docs.railway.com/pricing/free-plan) in the dashboard. Both services consume usage credits.

### Render with an external MySQL provider

Connect the repository under **New → Blueprint** using [render.yaml](render.yaml). Set `MYSQL_URL` to the MySQL provider's external TLS connection string and set `DEMO_PASSWORD` separately. The Render web service does not provision MySQL. The database must be reachable from Render. The [free web service](https://render.com/docs/free) can sleep. Inventory remains in the separate MySQL database as long as that database is retained.

### Check a hosted quote

Replace the host with the deployed app's domain. Curl prompts for the reviewer password.

```sh
curl -u reviewer -H "Content-Type: application/json" --data-binary "@docs/quote.json" https://YOUR-APP-HOST/api/quotes
```

OpenAI Codex assisted with implementation and testing. The Git history preserves the original development commits and the migration to MySQL.
