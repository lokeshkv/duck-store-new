# Duck Store

The React warehouse manages stock. The Store module exposes one endpoint, `POST /api/quotes`, which returns packaging, protection and an itemized USD total. Express serves the UI and API on the same port. Both use the same MySQL inventory.

[Run locally](#run-locally) · [Try a quote](#try-a-quote) · [Design decisions](#design-decisions) · [Verification](#verification) · [Hosted review](#optional-hosted-review)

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

For a fuller walkthrough, import the [Postman collection](docs/Duck_Store.postman_collection.json) and run it in order on fresh demo stock. It compares stock before and after the quotes. The 400 and 409 responses in the rejection cases are expected. If you changed the port, edit the collection variable `baseUrl`.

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

![Warehouse writes, quote reads and an example receipt](docs/architecture.svg)

[Edit this diagram in draw.io](docs/architecture.drawio)

The two modules share one TypeScript service. A quote needs one inventory lookup. A second service would add a network dependency to that lookup. The `mysql2` calls keep the unique index, transaction and conditional updates visible in SQL. The pricing functions take an order and a unit price, so they can run independently of Express and MySQL.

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
- **Rates.** Wood adds 5%, plastic adds 10% and cardboard deducts 1%. The destination adds 18% for USA, 13% for Bolivia, 19% for India and 15% elsewhere. Sea costs $400 per order, land $10 per unit and air $30 per unit.
- **Thresholds.** The 20% volume discount begins at 101 units. At 1,001 units the 15% air discount applies only to freight and appears on its own line.

### Limits of the demo

- A quote reflects stock at the instant of the lookup. A checkout would need to reserve or revalidate stock before taking payment.
- A lost response to a delivery is ambiguous. Checking the current quantity helps a human reconcile it, but cannot prove which client added stock. An automated delivery client would need a unique delivery ID stored in the same transaction before it could retry safely.
- The warehouse loads all active rows and filters in the browser. This keeps the small demo simple. A much larger catalog would need server-side filtering and pagination.
- The hosted login is shared. Anyone with access can change the same inventory. Use sample data only.

## Verification

Start the local test database first. You can stop the web server during these checks. Integration and UI tests create randomly named tables and drop only their own tables. Never point the tests at a hosted review database.

```sh
npm run check
npx playwright install chromium
npm run test:ui
npm audit --audit-level=high
```

`npm run check` runs ESLint, Prettier, TypeScript, the Vite build and the Node tests. Use `npm test` for just the Node suite, or `npm run test:pricing` without a database. Playwright starts its own server on a free loopback port and uses the built UI. Set `CHROMIUM_PATH` to use an existing Chromium executable.

| Behavior | What the tests establish |
| --- | --- |
| [Warehouse form](tests/ui/warehouse.spec.ts) | Desktop and mobile users can add, merge, filter, edit and cancel or confirm deletion. An editor sees a warning when a delivery changes the open row. |
| [Concurrent requests](tests/api.test.ts) | Two Express servers with separate MySQL pools receive 40 deliveries for the same variant. One row holds 200 units, with versions 1 through 40 returned exactly once. Racing an edit or deletion with a delivery cannot erase that delivery when using `If-Match`. |
| [Inventory](tests/inventory.test.ts) | Deleted rows remain in MySQL and disappear from listings and quotes. Price collisions and quantity overflow leave existing stock intact. Equal quantities sort by ID. |
| [Pricing and packaging](tests/pricing.test.ts) | All 15 size and shipping pairs, destination rates, 100/101 and 1,000/1,001 thresholds, half-cent rounding and the largest valid order are checked. |
| [Quote API](tests/api.test.ts) | A client cannot supply its own price. The cheapest sufficient line wins, split orders fail, and a quote leaves stock unchanged. |
| [Hosted access and readiness](tests/service.test.ts) | Public bindings require a password. The login protects static files and API routes. Removing the test table produces 503 and restoring it recovers 200. |

## Code map

- `src/warehouse/database.ts` defines the schema, connection pool and transaction boundaries.
- `src/warehouse/inventory.ts` owns persistence and stock selection.
- `src/store/` contains pure packaging and pricing functions.
- `src/app.ts` and `src/validation.ts` handle HTTP, validation and error mapping.
- `web/` contains the React UI and its typed API client.

## Optional hosted review

The app starts locally without a login on loopback. A public host requires a unique `DEMO_PASSWORD` in the deployment settings. The username is `reviewer`. The login covers the UI, assets and API. Only `GET /healthz` is open. It checks that the warehouse table is readable and returns 200 or a generic 503 within a 2.5-second timeout. Use HTTPS. All reviewers share the same stock. Keep credentials out of Git and remove the demo when the review ends.

### Railway with a private MySQL service

1. Create a MySQL service and an app service in the same Railway project and environment. Connect the app to this repository. Keep database traffic on the private network.
2. On the **app service**, set `MYSQL_URL` to `${{MySQL.MYSQL_URL}}`, using the actual MySQL service name. A variable on the database alone does not reach the app. Set `HOST` to `::`, select Node 24 and store a random `DEMO_PASSWORD` privately.
3. The hosted review uses these settings. Explicitly select Railpack if the root Dockerfile is detected.

| Railway setting | Value |
| --- | --- |
| Builder | Railpack |
| Build command | `npm ci --include=dev && npm run build` |
| Pre-deploy command | `npm run seed` |
| Start command | `npm start` |
| Health path and timeout | `/healthz`, 120 seconds |

Generate a public domain for the app and use HTTPS. If a deployment fails before Express starts, check the pre-deploy logs first. A missing or unresolved MySQL reference prevents seeding. Re-running the seed on a nonempty database preserves stock, including logical deletions.

The [Dockerfile](Dockerfile) is an alternative to Railpack. Its entrypoint runs the seed and server itself. The optional [Render blueprint](render.yaml) needs a separate MySQL database.

### Check a hosted quote

Replace the host with the deployed app's domain. Curl prompts for the reviewer password.

```sh
curl -u reviewer -H "Content-Type: application/json" --data-binary "@docs/quote.json" https://YOUR-APP-HOST/api/quotes
```

OpenAI Codex assisted with implementation and testing. The Git history preserves the original development commits and the migration to MySQL.
