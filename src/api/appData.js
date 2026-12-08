import { legacyBase44 } from "@/api/legacyBase44Client";
import { dataClient } from "@/api/dataClient";

// Keep the current app working until MySQL has been provisioned and the
// one-time per-user legacy import can complete successfully.
const usesMysql = import.meta.env.VITE_DATA_BACKEND === "mysql";

export const appData = {
  backend: usesMysql ? "mysql" : "legacy",
  usesMysql,
  entities: usesMysql ? dataClient.entities : legacyBase44.entities,
};
