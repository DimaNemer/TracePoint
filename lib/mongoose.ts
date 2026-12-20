import "server-only";

import {
  connectDatabase,
} from "./database/connection";

export async function connectDB() {
  return connectDatabase();
}