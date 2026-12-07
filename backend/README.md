# Wajeeh AI Builder API

Independent Node.js + Express backend for Wajeeh AI Builder. This service is being introduced to replace Base44-managed backend functionality in controlled migration steps.

## Requirements

- Node.js 20 or newer
- MySQL 8.0 or newer

## Local setup

1. Open MySQL Workbench or the MySQL command line.
2. Create the development database:

   ```sql
   CREATE DATABASE wajeeh_ai_builder
     CHARACTER SET utf8mb4
     COLLATE utf8mb4_0900_ai_ci;
   ```

3. In this directory, copy `.env.example` to `.env`.
4. Set the local MySQL username and password in `.env`.
5. Install dependencies and start the API:

   ```bash
   npm install
   npm run dev
   ```

The API listens on `http://127.0.0.1:4000` by default.

## Health checks

- `GET /` API identity and version.
- `GET /api/health` API liveness.
- `GET /api/health/database` checks an actual MySQL connection.

The database health route never returns credentials or raw database errors.

## Security notes

- Keep `.env` private. It is ignored by Git.
- Never put database credentials in frontend `VITE_*` variables.
- The API binds to localhost by default for development.
- Authentication, authorization, migrations and application data routes will be added in separate tested steps. Do not remove the remaining Base44 auth/data integration until those replacements are complete.
