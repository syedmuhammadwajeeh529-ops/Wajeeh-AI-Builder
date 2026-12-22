# Wajeeh Codes SDK

The JavaScript SDK connects a generated application to its Wajeeh Codes project data API.

## Configure

```js
import { createClient } from "./wajeeh-sdk.js";

const client = createClient({
  baseUrl: "/api/sdk",
  projectId: "YOUR_WAJEEH_PROJECT_ID",
});
const products = client.entities.of("Product");
```

The project must belong to the signed-in account, and the entity definition must already exist for that project. Define entities through the authenticated project entity-definition API before creating records.

## Persistent entity records

```js
const product = await products.create({ title: "Tea", price: 3.5 });
const allProducts = await products.list();
const sameProduct = await products.get(product.id);
await products.update(product.id, { price: 4 });
await products.delete(product.id);
```

- `list({ limit })` returns `{ items }`; the default limit is 100 and the maximum is 200.
- `create(data)` validates data against the project's entity definition.
- `update(id, data)` applies a partial update and validates the complete resulting record.
- `get(id)` and `delete(id)` are restricted to the configured project and signed-in owner.
- Requests include browser credentials. The API requires a valid Wajeeh Codes session.

Records are stored in the platform's MySQL database and remain available across application restarts. This API is same-origin and is not a public cross-origin database service. Never put server credentials in generated browser code.

The package is currently private and unpublished. The generator and export pipeline are not yet wired to include it automatically.
