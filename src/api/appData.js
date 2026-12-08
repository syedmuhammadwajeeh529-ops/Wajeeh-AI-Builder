import { dataClient } from "@/api/dataClient";

// Application records are stored in MySQL behind the Express data API.
export const appData = { entities: dataClient.entities };
