ALTER TABLE app_records
  ADD COLUMN project_file_project_id VARCHAR(128)
    GENERATED ALWAYS AS (
      CASE WHEN entity = 'ProjectFile' THEN project_id ELSE NULL END
    ) STORED,
  ADD COLUMN project_file_path VARCHAR(240)
    CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci
    GENERATED ALWAYS AS (
      CASE WHEN entity = 'ProjectFile'
        THEN JSON_UNQUOTE(JSON_EXTRACT(data, '$.path'))
        ELSE NULL
      END
    ) STORED,
  ADD UNIQUE KEY uq_project_file_owner_path
    (owner_id, project_file_project_id, project_file_path);
