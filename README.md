# Duck Store

A warehouse manager and a read-only order pricing API. One Node process serves the React application and the Express API. SQLite persists stock on disk.

## Design constraints

- Color, size and unit price identify an active stock line. The database owns this invariant.
- Quotes select one stocked price and never reserve or decrement inventory.
- All money calculations use integer cents. Each adjustment is rounded once before summation.
