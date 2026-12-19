# Duck Store

Manage rubber duck inventory in a React warehouse and get itemized USD quotes from a single REST endpoint. Express serves the built UI and API from one origin. SQLite stores inventory on disk.

## Run locally

Use **Node.js 24** with npm. Open a terminal in the project folder containing both `package.json` and `package-lock.json`. On Windows, you can open that folder in File Explorer, type `cmd` in the address bar and press Enter.

```sh
npm ci
npm run demo
```

Open **http://127.0.0.1:3000** and leave the terminal running. The demo handles all three layers in one command.

1. **Frontend** — TypeScript checks the project, then Vite builds the React warehouse into `dist/`.
2. **Database** — Node's built-in SQLite driver creates the table and index in `data/warehouse.sqlite`. The seed adds eight variants only if the table has never held stock. Even deleted rows prevent reseeding.
3. **Backend** — Express serves the UI and `/api` routes on the same port. Open [the inventory endpoint](http://127.0.0.1:3000/api/ducks) to check that the API can read stock.

No separate database service, accounts or credentials are required.

![Warehouse with sample stock](docs/warehouse.png)

- To start with an empty warehouse, use `npm run build` then `npm start` on a fresh checkout. The table and index are created at startup.
- For development, run `npm run dev`. This starts the API and Vite together. Run `npm run seed` separately if you want example inventory.
- Run `npm start` to reuse an existing build. Press Ctrl+C to stop. Rebuild after frontend changes.
- The database defaults to `data/warehouse.sqlite`. Set `DUCK_DB` to a new file path for a separate warehouse. Set `PORT` to change the port.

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

- **Concurrent adds.** The partial unique index covers active rows by color, size and price in cents. One SQLite upsert increments the stored quantity and version. Each POST represents a separate delivery, so submitting the same request twice adds both quantities. A client that loses a response should check stock before retrying. An increment beyond the limit fails with 409 and leaves the row untouched.
- **Deletion.** A deleted row remains in the database. A later add creates a fresh ID. Neither listing nor price lookup considers deleted rows.
- **Edits.** A price change that collides with another active row returns 409. Automatically merging a replacement quantity into a different row would make the intended stock ambiguous. The UI sends the row version in an `If-Match` header such as `"3"` when editing or deleting. A concurrent restock invalidates that version. API callers can omit this check for unconditional writes.
- **Persistence.** A file-backed SQLite database keeps local setup small and enforces uniqueness across processes on the same host. WAL allows concurrent readers and the busy timeout gives a writer up to five seconds to acquire its lock. Synchronous writes can block the Node event loop during contention. For sustained write load across hosts, move the inventory adapter to a shared transactional database.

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

The Node test suite exercises the full packaging matrix, percentage bases, threshold boundaries, half-cent rounding, stock selection, deletion, validation and stale writes. One integration test races 40 HTTP requests against two independent Express servers connected to the same temporary SQLite file. It checks that exactly one row holds all 200 units.

For optional browser coverage, build first, then run the following.

```sh
npx playwright install chromium
npm run test:ui
```

Playwright starts an isolated app on port 4319 with an in-memory database. It exercises the [shared form](docs/add-duck.png), merge behavior, filtering, edits and delete confirmation on desktop and mobile. Set `CHROMIUM_PATH` to use a local Chromium executable.

## Code map

- `src/warehouse/inventory.ts` owns persistence and stock selection.
- `src/store/` contains pure packaging and pricing functions.
- `src/app.ts` and `src/validation.ts` handle HTTP, validation and error mapping.
- `web/` contains the React UI and its typed API client.

## Optional hosted review

The default local server binds to loopback and needs no login. The included [Render Blueprint](render.yaml) runs the same build as one free Node web service. The reviewer login covers the UI, static files and API. Only the health check at `/healthz` is open.

1. Push this repository to GitHub with its history intact. Keep `render.yaml` and `package.json` at the repository root.
2. In the [Render dashboard](https://dashboard.render.com/), select **New → Blueprint**, connect the repository and select the branch to deploy.
3. Verify the plan shows one free web service. Set `DEMO_PASSWORD` to a unique random password, ideally 20 or more ASCII letters and digits. Set it in Render only. Deploy the Blueprint.
4. Test the assigned HTTPS URL in a private window with username `reviewer` and the password from step 3. The same credentials apply to API requests. For example, replace the host below and let curl prompt for the password.

```sh
curl -u reviewer -H "Content-Type: application/json" --data-binary "@docs/quote.json" https://YOUR-SERVICE.onrender.com/api/quotes
```

Use sample data only. All reviewers can modify the shared inventory. The [free service](https://render.com/docs/free) sleeps after inactivity and the first request can take about a minute. Local SQLite changes are lost when the instance sleeps, restarts or redeploys. The startup command seeds a fresh database each time the file is lost. Use a local checkout to test durable persistence. Remove the demo after the review.

OpenAI Codex generated the initial implementation and tests. The Git history preserves those commits and subsequent changes.
