# Duck Store

Manage rubber duck inventory in a React warehouse and get itemized USD quotes from a single REST endpoint. Express serves the built UI and API from one origin. SQLite stores inventory on disk.

## Run locally

Use **Node.js 24** with npm. From the repository root, run the following commands.

```sh
npm ci
npm run demo
```

Open **http://127.0.0.1:3000**. The demo type-checks TypeScript, builds the UI, inserts eight sample variants into a new database and starts the server. Seeding skips any database that has records, including deleted records. No accounts, credentials or database service are required.

![Warehouse with sample stock](docs/warehouse.png)

- To start with an empty warehouse, use `npm run build` then `npm start` on a fresh checkout. The table and index are created at startup.
- For development, run `npm run dev`. This starts the API and Vite together. Run `npm run seed` separately if you want example inventory.
- Run `npm start` to reuse an existing build. Press Ctrl+C to stop. Rebuild after frontend changes.
- The database defaults to `data/warehouse.sqlite`. Set `DUCK_DB` to a new file path for a separate warehouse. Set `PORT` to change the port.

## Try a quote

With the demo running, open a second terminal. An order carries no price. The API finds the cheapest active stock line that can supply the full quantity.

```sh
curl -X POST http://127.0.0.1:3000/api/quotes \\
  -H 'Content-Type: application/json' \\
  -d '{"color":"Yellow","size":"Medium","quantity":101,"country":"India","shippingMode":"Sea"}'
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

- **Concurrent adds.** The partial unique index covers active rows by color, size and price in cents. One SQLite upsert increments the stored quantity and version. There is no separate read before adding. An increment beyond the limit fails with 409 and leaves the row untouched.
- **Deletion.** A deleted row remains in the database. A later add creates a fresh ID. Neither listing nor price lookup considers deleted rows.
- **Edits.** A price change that collides with another active row returns 409. Automatically merging a replacement quantity into a different row would make the intended stock ambiguous. The UI sends the row version in an `If-Match` header such as `"3"` when editing or deleting. A concurrent restock invalidates that version. API callers can omit this check for unconditional writes.
- **Persistence.** A file-backed SQLite database keeps local setup small and enforces uniqueness across processes on the same host. WAL allows concurrent readers and the busy timeout gives a writer up to five seconds to acquire its lock. Synchronous writes can block the Node event loop during contention. For sustained write load across hosts, move the inventory adapter to a shared transactional database.

### Order pricing

- **Stock policy.** A quote is read-only. It never reserves or deducts units. Select the lowest price with sufficient stock for the whole order. If fulfilling the order would require splitting across prices, return 409. A single price keeps the quote easy to reproduce.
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

The server binds to loopback by default. This local exercise has no authentication and should stay private. OpenAI Codex assisted with the implementation and tests. The repository retains the original development history.
